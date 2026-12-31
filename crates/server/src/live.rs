use super::{read, repositories};
use serde_json::{json, Value};
use std::{
    fs, io,
    path::{Path, PathBuf},
    process::Command,
    time::Duration,
};

pub(super) fn now() -> i64 {
    time::OffsetDateTime::now_utc().unix_timestamp()
}
pub(super) fn state() -> PathBuf {
    std::env::var_os("STUDIO_STATE")
        .filter(|p| !p.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            std::env::home_dir()
                .expect("Set STUDIO_STATE")
                .join(".agent-memory-studio")
        })
}
fn load(path: &Path) -> Option<Value> {
    let path = path.canonicalize().ok()?;
    serde_json::from_str(&read(&path)?).ok()
}
fn devops(report: &Value) -> Option<Value> {
    let mut counts = json!({"ok":0,"error":0,"skip":0});
    for check in report["checks"].as_array()? {
        let status = check["status"].as_str()?;
        let n = counts.get_mut(status)?;
        *n = json!(n.as_u64()? + 1);
    }
    Some(counts)
}
fn allowed(agent: &str, kind: &str) -> bool {
    matches!(agent, "codex" | "copilot" | "opencode" | "claude" | "local")
        && matches!(
            kind,
            "build" | "test" | "review" | "sync" | "memory-sync" | "deploy" | "analysis"
        )
}
fn task(v: &Value, at: i64) -> Option<Value> {
    let agent = v["agent"].as_str()?;
    let kind = v["kind"].as_str()?;
    let start = v["started"].as_i64()?;
    let updated = v["updated"].as_i64()?;
    if !(allowed(agent, kind)
        || (kind == "turn" && matches!(agent, "codex" | "copilot" | "opencode" | "claude")))
        || start <= 0
        || start > updated
        || !(at - 86400..=at).contains(&updated)
    {
        return None;
    }
    let status = match v["status"].as_str()? {
        "running" if kind == "turn" && at - updated > 120 => "silent",
        "running" if kind != "turn" && at - updated > 15 => "interrupted",
        s @ ("running" | "failed" | "done" | "interrupted") => s,
        _ => return None,
    };
    Some(json!({"agent":agent,"kind":kind,"started":start,"updated":updated,"status":status}))
}
fn tasks(at: i64) -> Vec<Value> {
    let mut rows: Vec<_> = fs::read_dir(state().join("tasks"))
        .into_iter()
        .flatten()
        .flatten()
        .filter(|f| {
            f.path().extension().is_some_and(|ext| ext == "json")
                && f.file_type().is_ok_and(|t| t.is_file())
        })
        .filter_map(|f| task(&load(&f.path())?, at))
        .collect();
    rows.sort_by_key(|r| {
        (
            r["status"] != "running",
            std::cmp::Reverse(r["updated"].as_i64()),
        )
    });
    rows
}
// Aggregate before the visible history is truncated. Input rows are already
// sanitized and ordered by running first, then by most recent update.
fn alerts(tasks: &[Value], signals: &Value) -> Vec<Value> {
    let mut groups = std::collections::BTreeMap::new();
    for row in tasks {
        let agent = row["agent"].as_str().unwrap();
        let kind = row["kind"].as_str().unwrap();
        let status = row["status"].as_str().unwrap();
        match status {
            "failed" => (),
            "interrupted" if kind != "turn" => (),
            "silent" if signals[agent]["status"] == "silent" => (),
            _ => continue,
        }
        let entry = groups.entry((agent, kind, status)).or_insert_with(|| {
            json!({
                "agent": agent, "kind":kind, "status":status, "updated":row["updated"], "count":0
            })
        });
        entry["count"] = json!(entry["count"].as_u64().unwrap() + 1);
    }
    let mut rows: Vec<Value> = groups.into_values().collect();
    rows.sort_by_key(|row| {
        (
            row["status"] != "failed",
            std::cmp::Reverse(row["updated"].as_i64()),
        )
    });
    rows
}

fn modified(path: &Path) -> Option<u64> {
    path.metadata()
        .ok()?
        .modified()
        .ok()?
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
        .map(|t| t.as_secs())
}
fn router(report: &Value) -> Option<Value> {
    if report["schema"].as_str() != Some("agent.router.v1") {
        return None;
    }
    let checks = devops(report)?;
    let providers: Vec<Value> = report["providers"]
        .as_array()?
        .iter()
        .filter_map(|p| {
            Some(json!({
                "id": p["id"].as_str()?,
                "auth_mode": p["auth_mode"].as_str()?,
                "healthy": p["healthy"].as_bool()?,
                "model_count": p["model_count"].as_u64()?
            }))
        })
        .collect();
    let mut tasks = serde_json::Map::new();
    if let Some(obj) = report["tasks"].as_object() {
        for (k, v) in obj.iter().take(32) {
            if k.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
                tasks.insert(
                    k.clone(),
                    v.as_str()
                        .map(|s| Value::String(s.to_string()))
                        .unwrap_or(Value::Null),
                );
            }
        }
    }
    let stats = &report["stats"];
    let mode = report["mode"]
        .as_str()
        .filter(|m| matches!(*m, "economy" | "balanced" | "quality" | "military"))
        .unwrap_or("balanced");
    Some(json!({
        "ok": report["ok"].as_bool().unwrap_or(false),
        "mode": mode,
        "hybrid_ecc": report["hybrid_ecc"].as_bool().unwrap_or(true),
        "amk_memory_connected": report["amk_memory_connected"].as_bool().unwrap_or(false),
        "checks": checks,
        "providers": providers,
        "lanes": {
            "fast": report["lanes"]["fast"].as_str(),
            "balanced": report["lanes"]["balanced"].as_str(),
            "reasoning": report["lanes"]["reasoning"].as_str(),
            "vision": report["lanes"]["vision"].as_str(),
        },
        "tasks": Value::Object(tasks),
        "stats": {
            "requests": stats["requests"].as_u64().unwrap_or(0),
            "cache_pinned": stats["cache_pinned"].as_u64().unwrap_or(0),
            "escalations": stats["escalations"].as_u64().unwrap_or(0),
            "failovers": stats["failovers"].as_u64().unwrap_or(0),
            "estimated_tokens_saved": stats["estimated_tokens_saved"].as_u64().unwrap_or(0),
        }
    }))
}

pub async fn reevaluate_router(mode: &str, benchmark: bool) -> Result<Value, String> {
    if !matches!(mode, "economy" | "balanced" | "quality" | "military") {
        return Err("Modo no válido".to_string());
    }
    let mut cmd = tokio::process::Command::new("amr");
    cmd.args(["evaluate", "--mode", mode, "--publish"]);
    if benchmark {
        cmd.arg("--benchmark");
    } else {
        cmd.arg("--no-benchmark");
    }
    cmd.stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true);
    let out = tokio::time::timeout(Duration::from_secs(25), cmd.status())
        .await
        .map_err(|_| "Tiempo agotado al ejecutar amr".to_string())?
        .map_err(|_| "Binario amr no encontrado en PATH".to_string())?;
    if !out.success() {
        return Err("amr evaluate devolvió un error".to_string());
    }
    let router_file = std::env::var_os("STUDIO_ROUTER_REPORT")
        .map(PathBuf::from)
        .unwrap_or_else(|| state().join("router.json"));
    load(&router_file)
        .and_then(|v| router(&v))
        .ok_or_else(|| "No se pudo leer router.json tras reevaluar".to_string())
}

pub fn snapshot(data: &Value) -> Value {
    let at = now();
    let repos = repositories();
    let file = std::env::var_os("STUDIO_DEVOPS_REPORT")
        .map(PathBuf::from)
        .unwrap_or_else(|| state().join("devops.json"));
    let checks = load(&file).and_then(|v| devops(&v));
    let router_file = std::env::var_os("STUDIO_ROUTER_REPORT")
        .map(PathBuf::from)
        .unwrap_or_else(|| state().join("router.json"));
    let router_report = load(&router_file).and_then(|v| router(&v));
    let skills = |prefix: &str| {
        data["skills"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|s| {
                s["name"]
                    .as_str()
                    .is_some_and(|name| name.starts_with(prefix))
            })
            .count()
    };
    let mut tasks = tasks(at);
    let mut signals = json!({});
    for row in tasks.iter().filter(|row| row["kind"] == "turn") {
        let agent = row["agent"].as_str().unwrap();
        if signals[agent].is_null() {
            signals[agent] = row.clone();
        }
    }
    let mut alerts = alerts(&tasks, &signals);
    if let Some(ref report) = router_report {
        let router_errors = report["checks"]["error"].as_u64().unwrap_or(0);
        let router_failovers = report["stats"]["failovers"].as_u64().unwrap_or(0);
        let count = router_errors + router_failovers;
        if count > 0 {
            alerts.push(json!({
                "agent": "local",
                "kind": "analysis",
                "status": "failed",
                "updated": modified(&router_file).map(|t| t as i64).unwrap_or(at),
                "count": count
            }));
        }
    }
    tasks.truncate(32);
    json!({"schema":"agent.live.v1","at":at,"alerts":alerts,"signals":signals,"tasks":tasks,"sources":{
        "amk":{"available":repos.amk.join("skills").is_dir(),"skills":skills("amk-"),"audit":data["modified"]},
        "sky":{"available":repos.sky.join("skills").is_dir(),"skills":skills("skyvektor-"),"runs":data["runs"].as_array().map_or(0,Vec::len),"modified":modified(&repos.sky.join("target/matrix-scripted.jsonl"))},
        "devops":{"checks":checks,"modified":modified(&file)},
        "router":{"report":router_report,"modified":modified(&router_file)}
    }})
}

pub(super) fn prune(dir: &Path, started: i64) -> io::Result<()> {
    for entry in fs::read_dir(dir)?.flatten() {
        let path = entry.path();
        if path.extension().is_some_and(|ext| ext == "json")
            && path
                .file_stem()
                .and_then(|s| s.to_str())
                .is_some_and(|s| s.starts_with("studio-"))
            && modified(&path).is_some_and(|t| t + 86400 < started as u64)
        {
            let _ = fs::remove_file(path);
        }
    }
    Ok(())
}

pub fn track(args: &[String]) -> io::Result<i32> {
    if args.len() < 4 || args[2] != "--" || !allowed(&args[0], &args[1]) {
        return Err(io::Error::other(
            "Usage: amk-dashboard track AGENT KIND -- COMMAND [ARGS]",
        ));
    }
    let dir = state().join("tasks");
    fs::create_dir_all(&dir)?;
    let started = now();
    prune(&dir, started)?;
    let file = dir.join(format!("studio-{started}-{}.json", std::process::id()));
    let record = |status: &str| -> io::Result<()> {
        let tmp = file.with_extension("tmp");
        fs::write(&tmp,json!({"agent":args[0],"kind":args[1],"started":started,"updated":now(),"status":status}).to_string())?;
        fs::rename(tmp, &file)
    };
    record("running")?;
    let mut child = match Command::new(&args[3]).args(&args[4..]).spawn() {
        Ok(child) => child,
        Err(e) => {
            record("failed")?;
            return Err(e);
        }
    };
    let mut heartbeat = std::time::Instant::now();
    loop {
        if let Some(result) = child.try_wait()? {
            record(if result.success() { "done" } else { "failed" })?;
            return Ok(result.code().unwrap_or(1));
        }
        if heartbeat.elapsed() >= Duration::from_secs(3) {
            if let Err(e) = record("running") {
                eprintln!("Studio heartbeat: {e}")
            }
            heartbeat = std::time::Instant::now();
        }
        std::thread::sleep(Duration::from_millis(150));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_aggregate_diagnostics() {
        let report = json!({"checks":[{"status":"ok","detail":"private"},{"status":"skip"},{"status":"error"}]});
        assert_eq!(devops(&report), Some(json!({"ok":1,"skip":1,"error":1})));
        assert!(devops(&json!({"checks":[{"status":"bad"}]})).is_none());
    }
    #[test]
    fn stale_is_not_running() {
        let mut v = json!({"agent":"codex","kind":"review","started":1,"updated":2,"status":"running","args":"private"});
        assert_eq!(task(&v, 18).unwrap()["status"], "interrupted");
        assert!(!task(&v, 5).unwrap().to_string().contains("private"));
        assert!(task(&v, 90000).is_none());
        v["kind"] = json!("arbitrary");
        assert!(task(&v, 5).is_none());
    }
    #[test]
    fn groups_errors_and_clears_silent_warning_on_recovery() {
        let failed = json!({"agent":"local","kind":"memory-sync","status":"failed","updated":30});
        let silent = json!({"agent":"codex","kind":"turn","status":"silent","updated":20});
        let rows = [failed.clone(), failed, silent.clone()];
        let alerts_before = alerts(&rows, &json!({"codex":silent}));
        assert_eq!(alerts_before.len(), 2);
        assert_eq!(alerts_before[0]["count"], 2);
        assert_eq!(alerts_before[0]["kind"], "memory-sync");
        assert_eq!(
            alerts(&rows, &json!({"codex":{"status":"running"}})).len(),
            1
        );
        assert_eq!(alerts(&rows, &json!({"codex":{"status":"done"}})).len(), 1);
    }
    #[test]
    fn parses_router_report_and_strips_extra_fields() {
        let valid = json!({
            "schema": "agent.router.v1",
            "ok": true,
            "mode": "military",
            "amk_memory_connected": true,
            "secret_field": "should-not-leak",
            "checks": [{"name": "OpenAI", "status": "ok", "detail": "2 models"}],
            "providers": [{"id": "openai", "auth_mode": "keyring", "healthy": true, "model_count": 2}],
            "lanes": {"fast": "openai/gpt-5-mini", "balanced": "openai/gpt-5", "reasoning": "openai/o3", "vision": "openai/gpt-5"},
            "tasks": {"coding": "openai/gpt-5", "atlassian": "openai/gpt-5", "bad-key!": "ignored"},
            "stats": {"requests": 4, "cache_pinned": 2, "escalations": 1, "failovers": 0, "estimated_tokens_saved": 1500}
        });
        let parsed = router(&valid).expect("valid agent.router.v1");
        assert!(!parsed.to_string().contains("should-not-leak"));
        assert_eq!(parsed["mode"], "military");
        assert_eq!(parsed["amk_memory_connected"], true);
        assert_eq!(parsed["tasks"]["atlassian"], "openai/gpt-5");
        assert!(parsed["tasks"].get("bad-key!").is_none());
        assert_eq!(parsed["stats"]["estimated_tokens_saved"], 1500);

        let mut unknown_mode = valid;
        unknown_mode["mode"] = json!("turbo");
        let fallback = router(&unknown_mode).expect("valid report with unknown mode");
        assert_eq!(fallback["mode"], "balanced");
        assert!(router(&json!({"schema": "other"})).is_none());
    }
}
