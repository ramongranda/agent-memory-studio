use crate::hooks::{config, read_settings};
use serde_json::{json, Value};
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::Command,
};

fn executable(name: &str) -> Option<PathBuf> {
    let names = if cfg!(windows) {
        vec![
            format!("{name}.exe"),
            format!("{name}.cmd"),
            format!("{name}.bat"),
        ]
    } else {
        vec![name.to_owned()]
    };
    for dir in env::split_paths(&env::var_os("PATH")?).filter(|d| d.is_absolute()) {
        for file in &names {
            let path = dir.join(file);
            if let Ok(meta) = fs::metadata(&path) {
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    if meta.permissions().mode() & 0o111 == 0 {
                        continue;
                    }
                }
                if meta.is_file() {
                    return Some(path);
                }
            }
        }
    }
    None
}

// Compare the generated commands, including the path to the CLI. Accept additional
// handlers so that user-maintained settings can coexist with Studio.
fn matches_settings(client: &str, raw: &str, expected: &str) -> bool {
    if raw == expected {
        return true;
    }
    if client == "opencode" {
        return false;
    }
    let Ok(actual) = serde_json::from_str::<Value>(raw) else {
        return false;
    };
    let spec: Value = serde_json::from_str(expected).unwrap();
    if client == "copilot" && actual["version"] != spec["version"] {
        return false;
    }
    spec["hooks"]
        .as_object()
        .unwrap()
        .iter()
        .all(|(event, groups)| {
            actual["hooks"][event].as_array().is_some_and(|items| {
                items.iter().any(|item| {
                    let group = &groups[0];
                    item == group
                        || (client != "copilot"
                            && item["matcher"] == group["matcher"]
                            && item["hooks"]
                                .as_array()
                                .is_some_and(|a| a.contains(&group["hooks"][0])))
                })
            })
        })
}

fn trust(result: &Value, path: &Path, expected: &str) -> Option<&'static str> {
    let hooks = result["data"][0]["hooks"].as_array()?;
    let spec: Value = serde_json::from_str(expected).ok()?;
    let mut status = "trusted";
    for (event, group) in spec["hooks"].as_object()? {
        let name = event[..1].to_lowercase() + &event[1..];
        let hook = hooks.iter().find(|h| {
            h["eventName"] == name
                && h["sourcePath"].as_str() == path.to_str()
                && h["command"] == group[0]["hooks"][0]["command"]
        })?;
        if !hook["enabled"].as_bool()? {
            return Some("disabled");
        }
        match hook["trustStatus"].as_str()? {
            "trusted" | "managed" => (),
            "modified" | "untrusted" => status = "pending",
            _ => return None,
        }
    }
    Some(status)
}

// Only request metadata. Never start a thread or update trust.
async fn codex_status(
    bin: &Path,
    home: &Path,
    path: &Path,
    expected: &str,
) -> Option<&'static str> {
    let mut child = Command::new(bin)
        .arg("app-server")
        .current_dir(home)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .ok()?;
    let mut input = child.stdin.take()?;
    let mut lines = BufReader::new(child.stdout.take()?.take(2_097_152)).lines();
    input.write_all(b"{\"id\":1,\"method\":\"initialize\",\"params\":{\"clientInfo\":{\"name\":\"studio\",\"version\":\"1\"}}}\n").await.ok()?;
    while let Some(line) = lines.next_line().await.ok()? {
        let message: Value = serde_json::from_str(&line).ok()?;
        match message["id"].as_u64(){
            Some(1)=>input.write_all(b"{\"method\":\"initialized\"}\n{\"id\":2,\"method\":\"hooks/list\",\"params\":{\"cwds\":[]}}\n").await.ok()?,
            Some(2)=>return trust(&message["result"],path,expected),
            _=>()
        }
    }
    None
}

pub async fn inspect() -> Value {
    let home = env::home_dir();
    let cli = env::current_exe()
        .ok()
        .map(|p| p.with_file_name(format!("amk-dashboard{}", env::consts::EXE_SUFFIX)));
    let offline = env::args().any(|a| a == "--offline");
    let mut clients = json!({});
    for name in ["codex", "copilot", "claude", "opencode"] {
        let bin = executable(name);
        let mut settings = "unknown";
        let mut permission = "unknown";
        if let (Some(home), Some(cli)) = (&home, cli.as_ref().and_then(|p| p.to_str())) {
            if let Ok((path, expected)) = config(name, home, cli) {
                settings = match read_settings(&path) {
                    Ok(None) => "absent",
                    Ok(Some(raw)) if matches_settings(name, &raw, &expected) => "configured",
                    Ok(Some(_)) => "different",
                    Err(_) => "unknown",
                };
                if name == "codex" && settings == "configured" && !offline {
                    if let Some(bin) = &bin {
                        permission = tokio::time::timeout(
                            Duration::from_secs(5),
                            codex_status(bin, home, &path, &expected),
                        )
                        .await
                        .ok()
                        .flatten()
                        .unwrap_or("unknown");
                    }
                }
            }
        }
        clients[name] =
            json!({"detected":bin.is_some(),"settings":settings,"permission":permission});
    }
    json!({"schema":"agent.diagnostics.v1","clients":clients,"offline":offline})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn permission_requires_complete_matching_metadata() {
        let path = Path::new("hooks.json");
        let expected = r#"{"hooks":{"Stop":[{"hooks":[{"command":"studio"}]}]}}"#;
        let mut reply = json!({"data":[{"hooks":[{"sourcePath":"hooks.json","eventName":"stop","command":"studio","enabled":true,"trustStatus":"trusted"}]}]});
        assert_eq!(trust(&reply, path, expected), Some("trusted"));
        for status in ["untrusted", "modified"] {
            reply["data"][0]["hooks"][0]["trustStatus"] = json!(status);
            assert_eq!(trust(&reply, path, expected), Some("pending"));
        }
        reply["data"][0]["hooks"][0]["enabled"] = json!(false);
        assert_eq!(trust(&reply, path, expected), Some("disabled"));
        reply["data"][0]["hooks"][0]["command"] = json!("other");
        assert_eq!(trust(&reply, path, expected), None);
        assert_eq!(trust(&Value::Null, path, expected), None);
    }

    #[test]
    fn accept_shared_configuration_without_accepting_partial_hooks() {
        let (_, expected) = config("claude", Path::new("/test"), "studio").unwrap();
        let mut actual: Value = serde_json::from_str(&expected).unwrap();
        actual["hooks"]["Stop"][0]["hooks"]
            .as_array_mut()
            .unwrap()
            .push(json!({"command":"ecc"}));
        assert!(matches_settings("claude", &actual.to_string(), &expected));
        actual["hooks"]["Stop"] = json!([]);
        assert!(!matches_settings("claude", &actual.to_string(), &expected));
    }
}
