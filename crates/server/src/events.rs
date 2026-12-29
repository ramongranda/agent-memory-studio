//! Translate local lifecycle notifications without persisting the client payload.
use super::live::{now, prune, state};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use ring::digest::{digest, SHA256};
use serde::Deserialize;
use serde_json::json;
use std::{
    fs,
    io::{self, Read},
    path::Path,
};

#[derive(Deserialize)]
struct Identity {
    #[serde(alias = "sessionId", alias = "sessionID")]
    session_id: String,
    #[serde(default)]
    turn_id: Option<String>,
    #[serde(default, alias = "parentAgentId")]
    parent_agent_id: Option<String>,
    #[serde(default)]
    agent_id: Option<String>,
}

fn archive(dir: &Path, path: &Path) -> io::Result<()> {
    let mut random = [0; 16];
    getrandom::fill(&mut random).map_err(|_| io::Error::other("random source unavailable"))?;
    fs::rename(
        path,
        dir.join(format!(
            "studio-turn-{}.json",
            URL_SAFE_NO_PAD.encode(random)
        )),
    )
}

pub fn receive(args: &[String], input: impl Read) -> io::Result<()> {
    if std::env::var_os("STUDIO_AUTO").is_some_and(|s| s == "0") {
        return Ok(());
    }
    let [agent, event] = args else { return Ok(()) };
    if !matches!(agent.as_str(), "codex" | "copilot" | "claude" | "opencode") {
        return Ok(());
    }
    let mut bytes = Vec::new();
    input.take(1_048_577).read_to_end(&mut bytes)?;
    if bytes.len() > 1_048_576 {
        return Ok(());
    }
    let Ok(identity) = serde_json::from_slice::<Identity>(&bytes) else {
        return Ok(());
    };
    if identity.parent_agent_id.is_some()
        || (agent == "codex" && identity.agent_id.is_some())
        || identity.session_id.trim().is_empty()
        || identity.session_id.len() > 512
    {
        return Ok(());
    }
    let session = URL_SAFE_NO_PAD.encode(digest(&SHA256, identity.session_id.as_bytes()));
    let turn = identity
        .turn_id
        .map(|id| URL_SAFE_NO_PAD.encode(digest(&SHA256, id.as_bytes())));
    process(
        &state().join("tasks"),
        agent,
        &session,
        turn.as_deref(),
        event,
        now(),
    )
}

fn process(
    dir: &Path,
    agent: &str,
    session: &str,
    turn: Option<&str>,
    event: &str,
    at: i64,
) -> io::Result<()> {
    let status = match event {
        "start" | "pulse" | "busy" => "running",
        "stop" => "done",
        "interrupt" => "interrupted",
        "fail" => "failed",
        _ => return Ok(()),
    };
    fs::create_dir_all(dir)?;
    let guard = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join(".events.lock"))?;
    // Serialize short atomic updates. Never stall an agent on a stuck writer.
    let mut attempts = 0;
    while guard.try_lock().is_err() {
        if attempts >= 20 {
            return Ok(());
        }
        attempts += 1;
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    let file = dir.join(format!("studio-active-{agent}-{session}.json"));
    let old = fs::read(&file)
        .ok()
        .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok());
    let previous = old.as_ref().filter(|v| v["status"] == "running");
    let last_turn = previous.and_then(|v| v["turn"].as_str());
    let other = matches!((turn,last_turn),(Some(a),Some(b)) if a!=b);
    if event != "start" && (other || (previous.is_none() && event != "busy")) {
        return Ok(());
    }
    let fresh = previous.is_none() || (event == "start" && (other || turn.is_none()));
    let save = |record: serde_json::Value| -> io::Result<()> {
        let tmp = file.with_extension("tmp");
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        use std::io::Write;
        let _ = fs::remove_file(&tmp);
        options
            .open(&tmp)?
            .write_all(record.to_string().as_bytes())?;
        fs::rename(tmp, &file)
    };
    if fresh {
        prune(dir, at)?;
        if let Some(v) = previous {
            save(
                json!({"agent":agent,"kind":"turn","started":v["started"],"updated":v["updated"],"status":"interrupted"}),
            )?;
            archive(dir, &file)?;
        }
    }
    let started = if fresh {
        at
    } else {
        previous.and_then(|v| v["started"].as_i64()).unwrap_or(at)
    };
    let mut row =
        json!({"agent":agent,"kind":"turn","started":started,"updated":at,"status":status});
    if status == "running" {
        if let Some(id) = turn.or(last_turn) {
            row["turn"] = json!(id)
        }
    }
    save(row)?;
    if status != "running" {
        archive(dir, &file)?
    }
    Ok(())
}
