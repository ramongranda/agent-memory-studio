use serde_json::Value;
use std::{path::Path, process::Stdio, time::Duration};
use tokio::process::Command;

pub async fn query(root: &Path, args: &[&str]) -> Value {
    if !root.is_dir() {
        return Value::Null;
    }
    let mut c = Command::new("amk");
    #[cfg(windows)]
    c.creation_flags(0x08000000); // CREATE_NO_WINDOW for desktop launches
    c.arg("--repo")
        .arg(root)
        .args(args)
        .stdin(Stdio::null())
        .kill_on_drop(true);
    if let Ok(Ok(out)) = tokio::time::timeout(Duration::from_secs(40), c.output()).await {
        if out.status.success() {
            return serde_json::from_slice(&out.stdout).unwrap_or_default();
        }
    }
    Value::Null
}
