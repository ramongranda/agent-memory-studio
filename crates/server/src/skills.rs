use super::{read, repositories};
use serde_json::{json, Value};
use std::{fs, path::PathBuf};

fn root(key: &str, default: PathBuf) -> PathBuf {
    std::env::var_os(key)
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or(default)
}

pub fn catalog() -> Value {
    let Some(home) = std::env::home_dir() else {
        return json!([]);
    };
    let repos = repositories();
    let clients = [
        ("Codex", root("CODEX_HOME", home.join(".codex"))),
        ("Copilot", root("COPILOT_HOME", home.join(".copilot"))),
        ("Claude", root("CLAUDE_CONFIG_DIR", home.join(".claude"))),
        (
            "OpenCode",
            root("XDG_CONFIG_HOME", home.join(".config")).join("opencode"),
        ),
    ];
    let mut list = Vec::new();
    for (project, dir) in [
        ("AMK", repos.amk.clone()),
        ("SkyVektor", repos.sky.clone()),
        ("ECC", root("ECC_REPO", home.join("workspaces/ECC"))),
        (
            "Studio",
            root("STUDIO_REPO", home.join("workspaces/agent-memory-studio")),
        ),
    ] {
        let Ok(dir) = dir.join("skills").canonicalize() else {
            continue;
        };
        for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if !name
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"_-.".contains(&c))
            {
                continue;
            }
            let Some(text) = read(&entry.path().join("SKILL.md")) else {
                continue;
            };
            let Some(desc) = text.lines().find_map(|s| s.strip_prefix("description: ")) else {
                continue;
            };
            let installed: Vec<_> = clients
                .iter()
                .filter_map(|(client, base)| {
                    let path = base.join("skills").join(&name).join("SKILL.md");
                    let local = path.canonicalize().ok()?;
                    if !local.starts_with(base.canonicalize().ok()?) {
                        return None;
                    }
                    Some(json!({"client":client,"matches":read(&local).as_ref()==Some(&text)}))
                })
                .collect();
            list.push(json!({"name":name,"project":project,"description":desc.trim_matches('"'),"copies":installed}));
        }
    }
    list.sort_by_key(|s| s["name"].as_str().unwrap_or_default().to_owned());
    Value::Array(list)
}
