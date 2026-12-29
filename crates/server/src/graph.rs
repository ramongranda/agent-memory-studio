use super::read;
use serde_json::{json, Value};
use std::{
    collections::{BTreeSet, HashMap},
    path::{Component, Path},
};

fn links(text: &str, known: &HashMap<String, Option<usize>>) -> BTreeSet<usize> {
    text.split("[[")
        .skip(1)
        .filter_map(|segment| {
            let (raw, _) = segment.split_once("]]")?;
            let name = raw.split(['|', '#']).next()?.trim().trim_end_matches(".md");
            known.get(name).copied().flatten()
        })
        .collect()
}

fn merge_markers(text: &str) -> bool {
    let mut lines = text.lines();
    lines.any(|l| l.starts_with("<<<<<<< "))
        && lines.any(|l| l == "=======")
        && lines.any(|l| l.starts_with(">>>>>>> "))
}

pub fn inspect(inv: &Value) -> (Value, Value) {
    let Some(vault) = std::env::var_os("STUDIO_VAULT")
        .filter(|p| !p.is_empty())
        .and_then(|p| Path::new(&p).canonicalize().ok())
    else {
        return (Value::Null, Value::Null);
    };
    build(inv, &vault)
}

fn build(inv: &Value, vault: &Path) -> (Value, Value) {
    let Some(scope) = inv["scope"].as_str() else {
        return (Value::Null, Value::Null);
    };
    if inv["status"] != "ok"
        || scope.is_empty()
        || !scope
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return (Value::Null, Value::Null);
    }
    let paths: Vec<_> = ["managed", "legacy"]
        .into_iter()
        .flat_map(|k| {
            inv[k]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
        })
        .take(500)
        .collect();
    let mut known = HashMap::new();
    for (i, p) in paths.iter().enumerate() {
        let path = Path::new(p);
        if !path.starts_with(Path::new("Projects").join(scope))
            || path
                .components()
                .any(|c| !matches!(c, Component::Normal(_)))
            || path.extension().is_none_or(|x| x != "md")
        {
            return (Value::Null, Value::Null);
        }
        for key in [
            path.with_extension("").to_string_lossy().to_string(),
            path.file_stem()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string(),
        ] {
            known
                .entry(key)
                .and_modify(|previous| *previous = None)
                .or_insert(Some(i));
        }
    }
    let mut graph = Vec::new();
    let mut conflicts = Vec::new();
    let mut scanned = 0;
    let mut remaining = 8_000_000;
    for (from, path) in paths.iter().enumerate() {
        let file = vault.join(path);
        if file
            .symlink_metadata()
            .map_or(true, |m| !m.is_file() || m.len() > remaining)
        {
            continue;
        }
        if let Some(text) = read(&file) {
            scanned += 1;
            if path
                .rsplit('/')
                .next()
                .is_some_and(|name| name.contains(".sync-conflict-"))
                || merge_markers(&text)
            {
                conflicts.push(from);
            }
            remaining = remaining.saturating_sub(text.len() as u64);
            for to in links(&text, &known) {
                if from != to {
                    graph.push([from, to]);
                }
            }
        }
    }
    (json!(graph), json!({"indices":conflicts,"scanned":scanned}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_known_and_unambiguous_links() {
        let known = HashMap::from([("A".into(), Some(1)), ("B".into(), None)]);
        let found = links("text [[A#topic|label]] [[private]] [[B]] [[A.md]]", &known);
        assert_eq!(found, BTreeSet::from([1]));
        let inv = json!({"status":"ok","scope":"scope","managed":["Projects/scope/../secret.md"]});
        assert!(build(&inv, Path::new(".")).0.is_null());
    }

    #[test]
    fn flags_only_scoped_conflict_candidates_by_index() {
        let root = std::env::temp_dir().join(format!("studio-notes-{}", std::process::id()));
        std::fs::create_dir(&root).unwrap();
        let root = root.canonicalize().unwrap();
        let folder = root.join("Projects/demo");
        std::fs::create_dir_all(&folder).unwrap();
        let names = [
            "regular.md",
            "note.sync-conflict-20260101-010101-ABC.md",
            "merge.md",
        ];
        for (name, body) in names.iter().zip([
            "=======\nprivate",
            "private",
            "<<<<<<< HEAD\nprivate\n=======\nother\n>>>>>>> branch",
        ]) {
            std::fs::write(folder.join(name), body).unwrap();
        }
        let inv = json!({"scope":"demo","status":"ok","managed":names.map(|name|format!("Projects/demo/{name}"))});
        let (_, result) = build(&inv, &root);
        std::fs::remove_dir_all(&root).unwrap();
        assert_eq!(result, json!({"indices":[1,2],"scanned":3}));
    }
}
