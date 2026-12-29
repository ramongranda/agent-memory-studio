use serde_json::{json, Value};
use std::{
    env, fs,
    io::{self, Write},
    path::{Path, PathBuf},
};

fn root(key: &str, fallback: PathBuf) -> PathBuf {
    env::var_os(key)
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or(fallback)
}

pub(crate) fn config(client: &str, home: &Path, binary: &str) -> io::Result<(PathBuf, String)> {
    let (path, events): (_, &[(&str, &str)]) = match client {
        "codex" => (
            root("CODEX_HOME", home.join(".codex")).join("hooks.json"),
            &[
                ("UserPromptSubmit", "start"),
                ("PostToolUse", "pulse"),
                ("Stop", "stop"),
                ("Interrupt", "interrupt"),
                ("SessionEnd", "interrupt"),
            ],
        ),
        "claude" => (
            root("CLAUDE_CONFIG_DIR", home.join(".claude")).join("settings.json"),
            &[
                ("UserPromptSubmit", "start"),
                ("PostToolUse", "pulse"),
                ("Stop", "stop"),
                ("StopFailure", "fail"),
                ("Interrupt", "interrupt"),
                ("SessionEnd", "interrupt"),
            ],
        ),
        "copilot" => (
            root("COPILOT_HOME", home.join(".copilot")).join("hooks/agent-memory-studio.json"),
            &[
                ("userPromptSubmitted", "start"),
                ("postToolUse", "pulse"),
                ("agentStop", "stop"),
                ("sessionEnd", "interrupt"),
            ],
        ),
        "opencode" => {
            let dir = root(
                "OPENCODE_CONFIG_DIR",
                root("XDG_CONFIG_HOME", home.join(".config")).join("opencode"),
            );
            return Ok((
                dir.join("plugins/agent-memory-studio.js"),
                include_str!("../hooks/opencode.js")
                    .replace("__STUDIO_BINARY__", &json!(binary).to_string()),
            ));
        }
        _ => {
            return Err(io::Error::other(
                "Choose codex, claude, copilot or opencode",
            ))
        }
    };
    let mut hooks = json!({});
    for (name, action) in events {
        let args = format!("event {client} {action}");
        let sh = format!("'{}' {args} || true", binary.replace('\'', "'\"'\"'"));
        let ps = format!("& '{}' {args}", binary.replace('\'', "''"));
        let command = if cfg!(windows) {
            format!("\"{binary}\" {args}")
        } else {
            sh.clone()
        };
        let mut handler = if client == "copilot" {
            json!({"type":"command","bash":sh,"powershell":ps,"timeoutSec":2})
        } else {
            json!({"type":"command","command":command,"timeout":2})
        };
        if client != "copilot" {
            handler = json!({"hooks":[handler]});
            if *name == "PostToolUse" {
                handler["matcher"] = Value::from(".*");
            }
        }
        hooks[*name] = json!([handler]);
    }
    let mut doc = json!({"hooks":hooks});
    if client == "copilot" {
        doc["version"] = json!(1)
    }
    Ok((path, serde_json::to_string_pretty(&doc)? + "\n"))
}

pub(crate) fn read_settings(path: &Path) -> io::Result<Option<String>> {
    if !path.is_absolute() {
        return Err(io::Error::other("Client directory must be absolute"));
    }
    let current = match path.symlink_metadata() {
        Ok(meta) if meta.is_file() && meta.len() < 1_048_576 => Some(fs::read_to_string(path)?),
        Ok(_) => {
            return Err(io::Error::other(
                "Refusing link, special or oversized settings file",
            ))
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => None,
        Err(e) => return Err(e),
    };
    Ok(current)
}

pub fn manage(args: &[String]) -> io::Result<()> {
    let [action, client] = args else {
        return Err(io::Error::other(
            "Usage: amk-dashboard hooks install|status|print|remove CLIENT",
        ));
    };
    let home = env::home_dir().ok_or_else(|| io::Error::other("No home directory"))?;
    let binary = env::current_exe()?;
    let binary = binary
        .to_str()
        .ok_or_else(|| io::Error::other("Executable path must be UTF-8"))?;
    let (path, content) = config(client, &home, binary)?;
    if action == "print" {
        print!("{content}");
        return Ok(());
    }
    let current = read_settings(&path)?;
    let owned = current.as_ref() == Some(&content);
    let status = match action.as_str() {
        "status" if owned => "configured",
        "status" if current.is_some() => "different configuration",
        "status" => "absent",
        "install" if owned => "already configured",
        "install" if current.is_none() => {
            fs::create_dir_all(path.parent().unwrap())?;
            let mut opts = fs::OpenOptions::new();
            opts.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }
            opts.open(&path)?.write_all(content.as_bytes())?;
            "configured"
        }
        "remove" if owned => {
            fs::remove_file(&path)?;
            "removed"
        }
        "remove" if current.is_none() => "absent",
        "install" | "remove" => return Err(io::Error::other(
            "Existing client settings preserved. Use hooks print to inspect the Studio fragment.",
        )),
        _ => return Err(io::Error::other("Choose install, status, print or remove")),
    };
    println!("{client}: {status} ({})", path.display());
    Ok(())
}
