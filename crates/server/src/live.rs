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
pub fn snapshot(data: &Value) -> Value {
    let at = now();
    let repos = repositories();
    let file = std::env::var_os("STUDIO_DEVOPS_REPORT")
        .map(PathBuf::from)
        .unwrap_or_else(|| state().join("devops.json"));
    let checks = load(&file).and_then(|v| devops(&v));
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
    let alerts = alerts(&tasks, &signals);
    tasks.truncate(32);
    json!({"schema":"agent.live.v1","at":at,"alerts":alerts,"signals":signals,"tasks":tasks,"sources":{
        "amk":{"available":repos.amk.join("skills").is_dir(),"skills":skills("amk-"),"audit":data["modified"]},
        "sky":{"available":repos.sky.join("skills").is_dir(),"skills":skills("skyvektor-"),"runs":data["runs"].as_array().map_or(0,Vec::len),"modified":modified(&repos.sky.join("target/matrix-scripted.jsonl"))},
        "devops":{"checks":checks,"modified":modified(&file)}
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
}
