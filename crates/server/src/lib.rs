mod diagnostics;
pub mod events;
mod graph;
pub mod hooks;
pub mod live;
mod mobile;
pub mod pair;
mod push;
mod qr;
mod skills;
pub async fn paired_report() -> Value {
    let data = overview(true).await;
    let live = live::snapshot(&data);
    let mut report = mobile::export(&data);
    report["alerts"] = live["alerts"].clone();
    let page = &mut report["sections"][4];
    page["source"] = json!("Actividad registrada · Últimas 24 h y pruebas históricas");
    let mut rows = Vec::new();
    let checks = &live["sources"]["devops"]["checks"];
    if !checks.is_null() {
        rows.push(json!({"label":"DevOps · Último diagnóstico","detail":format!("{} correctas · {} errores · {} omitidas",checks["ok"],checks["error"],checks["skip"]),"percent":null}));
    }
    let router = &live["sources"]["router"]["report"];
    if !router.is_null() {
        let healthy = router["providers"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|p| p["healthy"] == true)
            .count();
        let models: u64 = router["providers"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|p| p["model_count"].as_u64())
            .sum();
        let saved = router["stats"]["estimated_tokens_saved"]
            .as_u64()
            .unwrap_or(0);
        rows.push(json!({
            "label":"Model Router · Evaluación",
            "detail":format!("{healthy} proveedores · {models} modelos · {saved} tokens ahorrados"),
            "percent":null
        }));
    }
    for task in live["tasks"].as_array().into_iter().flatten() {
        let status = match task["status"].as_str() {
            Some("running") => "En ejecución",
            Some("done") => "Terminada",
            Some("failed") => "Fallida",
            Some("silent") => "Sin señal",
            _ => "Interrumpida",
        };
        let kind = match task["kind"].as_str() {
            Some("turn") => "Turno automático",
            Some("memory-sync") => "Sincronización de memoria",
            other => other.unwrap_or_default(),
        };
        let agent = task["agent"].as_str().unwrap_or_default();
        let elapsed = task["updated"].as_i64().unwrap_or_default()
            - task["started"].as_i64().unwrap_or_default();
        rows.push(json!({
            "label":format!("{agent} · {kind}"),
            "detail":format!("{status} · {elapsed} s"),
            "percent":null
        }));
    }
    rows.push(json!({"label":"Pruebas históricas","detail":"Última evaluación sintética por cliente","percent":null}));
    rows.extend(
        page["rows"]
            .take()
            .as_array()
            .into_iter()
            .flatten()
            .cloned(),
    );
    page["rows"] = Value::Array(rows);
    report
}

use axum::{
    extract::{Request, State},
    http::{header, StatusCode},
    middleware::{self, Next},
    response::{Html, Response},
    routing::get,
    Router,
};
use std::{
    path::PathBuf,
    sync::{Arc, OnceLock},
};
use tokio::{net::TcpListener, sync::Semaphore};

async fn guard(
    State(host): State<String>,
    request: Request,
    next: Next,
) -> Result<Response, StatusCode> {
    let h = request.headers();
    if h.get(header::HOST).and_then(|v| v.to_str().ok()) != Some(&host)
        || h.get(header::ORIGIN)
            .is_some_and(|v| v != format!("http://{host}").as_str())
        || (request.uri().path().starts_with("/api/")
            && h.get("x-amk-dashboard").is_none_or(|v| v != "1"))
        || h.get("sec-fetch-site").is_some_and(|v| v == "cross-site")
    {
        return Err(StatusCode::FORBIDDEN);
    }
    let mut res = next.run(request).await;
    res.headers_mut()
        .insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    res.headers_mut().insert(header::CONTENT_SECURITY_POLICY, "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'".parse().unwrap());
    Ok(res)
}

const INDEX: &str = include_str!("../../../apps/web/dist/index.html");

fn portable_report(report: &Value) -> Value {
    let Some(clients) = report["clients"].as_object() else {
        return Value::Null;
    };
    let mut scores = json!({});
    for name in ["codex", "copilot", "opencode"] {
        if let Some(item) = clients.get(name) {
            scores[name] = match (
                item["status"].as_str(),
                item["passed"].as_u64(),
                item["total"].as_u64(),
            ) {
                (Some("measured"), Some(passed), Some(total)) if passed <= total && total > 0 => {
                    json!({"status":"measured","passed":passed,"total":total})
                }
                _ => json!({"status":"stale"}),
            };
        }
    }
    json!({"clients":scores,"findings":[]})
}

async fn page(State(limit): State<Arc<Semaphore>>, req: Request) -> Result<Response, StatusCode> {
    use axum::response::IntoResponse;
    let _permit = limit
        .try_acquire()
        .map_err(|_| StatusCode::TOO_MANY_REQUESTS)?;
    match req.uri().path() {
        "/api/v1/agents" => Ok(axum::Json(diagnostics::inspect().await).into_response()),
        "/api/v1/skills" => Ok(axum::Json(skills::catalog()).into_response()),
        "/api/v1/live" => Ok(axum::Json(live::snapshot(&overview(true).await)).into_response()),
        "/movil.json" => Ok((
            [(
                header::CONTENT_DISPOSITION,
                "attachment; filename=AMK-movil.json",
            )],
            axum::Json(mobile::export(&overview(true).await)),
        )
            .into_response()),
        "/informe.html" => {
            let mut snapshot = overview(true).await;
            snapshot["report"] = portable_report(&snapshot["report"]);
            let data = snapshot
                .to_string()
                .replace('&', "&amp;")
                .replace('"', "&quot;")
                .replace('<', "&lt;")
                .replace('>', "&gt;");
            let page = INDEX.replacen("content=\"local\"", &format!("content=\"{data}\""), 1);
            Ok((
                [(header::CONTENT_DISPOSITION, "attachment; filename=AMK.html")],
                Html(page),
            )
                .into_response())
        }
        "/api/patterns" => Ok(axum::Json(patterns().await).into_response()),
        _ => Ok(axum::Json(overview(false).await).into_response()),
    }
}

async fn reevaluate_router(
    axum::Json(body): axum::Json<Value>,
) -> Result<axum::Json<Value>, (StatusCode, axum::Json<Value>)> {
    let mode = body["mode"].as_str().unwrap_or("balanced");
    let benchmark = body["benchmark"].as_bool().unwrap_or(false);
    match live::reevaluate_router(mode, benchmark).await {
        Ok(report) => Ok(axum::Json(json!({"ok": true, "report": report}))),
        Err(message) => Err((
            StatusCode::SERVICE_UNAVAILABLE,
            axum::Json(json!({"ok": false, "error": message})),
        )),
    }
}

pub async fn start(
    port: u16,
) -> std::io::Result<(String, tokio::task::JoinHandle<std::io::Result<()>>)> {
    let listener = TcpListener::bind(("127.0.0.1", port)).await?;
    let host = listener.local_addr().unwrap().to_string();
    let app = Router::new()
        .route("/", get(|| async { Html(INDEX) }))
        .route("/api/patterns", get(page))
        .route("/api/overview", get(page))
        .route("/api/v1/live", get(page))
        .route("/api/v1/skills", get(page))
        .route("/api/v1/agents", get(page))
        .route("/movil.json", get(page))
        .route("/informe.html", get(page))
        .with_state(Arc::new(Semaphore::new(2)))
        .route(
            "/api/v1/router/reevaluate",
            axum::routing::post(reevaluate_router),
        )
        .merge(qr::routes())
        .layer(middleware::from_fn_with_state(host.clone(), guard));
    Ok((
        format!("http://{host}/"),
        tokio::spawn(async move { axum::serve(listener, app).await }),
    ))
}

use serde_json::{json, Value};
use std::{fs, path::Path};
struct Repositories {
    amk: PathBuf,
    sky: PathBuf,
}
fn repositories() -> &'static Repositories {
    static REPOS: OnceLock<Repositories> = OnceLock::new();
    REPOS.get_or_init(|| {
        let path = |key: &str, name: &str| {
            let path = std::env::var_os(key)
                .filter(|v| !v.is_empty())
                .map(PathBuf::from)
                .unwrap_or_else(|| {
                    std::env::home_dir()
                        .expect("Set AMK_REPO and SKYVEKTOR_REPO")
                        .join("workspaces")
                        .join(name)
                });
            path.canonicalize().unwrap_or(path)
        };
        Repositories {
            amk: path("AMK_REPO", "agent-memory-kit"),
            sky: path("SKYVEKTOR_REPO", "skyvektor"),
        }
    })
}

fn read(path: &Path) -> Option<String> {
    if path.canonicalize().ok()? != path || path.metadata().ok()?.len() > 8_000_000 {
        return None;
    }
    fs::read_to_string(path).ok()
}

async fn amk(args: &[&str]) -> Value {
    if std::env::args().any(|a| a == "--offline") {
        return Value::Null;
    }
    amk_client::query(&repositories().amk, args).await
}

async fn patterns() -> Value {
    let response = amk(&["patterns"]).await;
    response["candidates"].as_array().map(|rows|Value::Array(rows.iter().map(|r|json!({
        "context":r["context"],"steps":r["steps"],"support":r["support"],"review_existing":r["review_existing"]
    })).collect())).unwrap_or_default()
}

async fn overview(export: bool) -> Value {
    let Repositories { amk: base, sky } = repositories();
    let mut skills = Vec::new();
    for dir in [base, sky] {
        for entry in fs::read_dir(dir.join("skills"))
            .into_iter()
            .flatten()
            .flatten()
        {
            if let Some(text) = read(&entry.path().join("SKILL.md")) {
                if let Some(desc) = text.lines().find_map(|s| s.strip_prefix("description: ")) {
                    skills.push(json!({"name":entry.file_name().to_string_lossy(),"description":desc.trim_matches('"')}));
                }
            }
        }
    }
    skills.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
    let file = base.join("target/skill-audit/report.json");
    let report = read(&file).and_then(|s| serde_json::from_str::<Value>(&s).ok());
    let modified = file
        .metadata()
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs());
    let runs =
        sky_client::scripted(&read(&sky.join("target/matrix-scripted.jsonl")).unwrap_or_default());
    let (inv, pilot) = if export {
        (Value::Null, Value::Null)
    } else {
        tokio::join!(amk(&["inventory"]), amk(&["pilot", "status"]))
    };
    let latency = read(&base.join("eval/reports/paired-latency.json"))
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .unwrap_or_default();
    let mut names = vec![];
    for kind in ["managed", "legacy"] {
        for path in inv[kind]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
        {
            names.push(
                json!({"kind":kind,"name":Path::new(path).file_stem().and_then(|s|s.to_str())}),
            );
        }
    }
    let latency_rows: Vec<_> = latency["paired_latency_ms"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|r| {
            Some([
                r["baseline"]["total"].as_f64()?,
                r["current"]["total"].as_f64()?,
            ])
        })
        .collect();
    let (edges, conflicts) = graph::inspect(&inv);
    json!({"latency":latency_rows,"at":time::OffsetDateTime::now_utc().unix_timestamp(),"modified":modified,"skills":skills,"runs":runs,
        "report":report,"edges":edges,"conflicts":conflicts,"notes":if inv["status"]=="ok"{Some(names)}else{None},"counts":pilot["counts"]})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn report_only_exports_known_measurements() {
        let private = json!({"clients":{"codex":{"status":"measured","passed":2,"total":2,"extra":"private"},"private":{}}, "findings":["private"]});
        let clean = portable_report(&private);
        assert!(!clean.to_string().contains("private"));
        assert_eq!(clean["clients"]["codex"]["passed"], 2);
        assert_eq!(portable_report(&Value::Null), Value::Null);
    }
}
