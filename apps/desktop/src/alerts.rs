use serde_json::Value;
use std::{
    env, fs,
    io::{self, Write},
    path::PathBuf,
};

fn file() -> Option<PathBuf> {
    let dir = env::var_os("STUDIO_STATE")
        .filter(|p| !p.is_empty())
        .map(PathBuf::from)
        .or_else(|| env::home_dir().map(|p| p.join(".agent-memory-studio")))?;
    dir.is_absolute().then(|| dir.join("desktop-alerts.json"))
}

const LIMIT: usize = 65536;
pub fn init() -> String {
    let stored = file()
        .filter(|p| {
            p.symlink_metadata()
                .is_ok_and(|m| m.is_file() && m.len() <= LIMIT as u64)
        })
        .and_then(|p| fs::read_to_string(p).ok())
        .unwrap_or_default();
    // Pass data as an encoded string, never as executable JavaScript.
    format!("window.studioAlerts={};", serde_json::Value::String(stored))
}

fn store(data: &str) -> io::Result<()> {
    let Some(path) = file() else { return Ok(()) };
    if data.len() > LIMIT || !serde_json::from_str::<Value>(data).is_ok_and(|v| v.is_object()) {
        return Ok(());
    }
    fs::create_dir_all(path.parent().unwrap())?;
    let tmp = path.with_extension(format!("{}.tmp", std::process::id()));
    let mut options = fs::OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let _ = fs::remove_file(&tmp);
    options.open(&tmp)?.write_all(data.as_bytes())?;
    fs::rename(tmp, path)
}

pub fn handle(message: &str) {
    if let Some(data) = message.strip_prefix("save:") {
        if store(data).is_err() {
            eprintln!("Could not save local notification preferences");
        }
        return;
    }
    let body = match message {
        "alert:failure" => "Hay nuevos fallos. Revisa las notificaciones de Studio.",
        "alert:warning" => "Hay nuevos avisos. Revisa las notificaciones de Studio.",
        _ => return,
    };
    std::thread::spawn(move || {
        if notify_rust::Notification::new()
            .summary("Agent Memory Studio")
            .body(body)
            .show()
            .is_err()
        {
            eprintln!("System notification unavailable");
        }
    });
}
