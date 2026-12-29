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

pub fn edges(inv: &Value) -> Value {
    let Some(vault) = std::env::var_os("STUDIO_VAULT")
        .filter(|p| !p.is_empty())
        .and_then(|p| Path::new(&p).canonicalize().ok())
    else {
        return Value::Null;
    };
    build(inv, &vault)
}

fn build(inv: &Value, vault: &Path) -> Value {
    let Some(scope) = inv["scope"].as_str() else {
        return Value::Null;
    };
    if inv["status"] != "ok"
        || scope.is_empty()
        || !scope
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Value::Null;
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
            return Value::Null;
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
            remaining = remaining.saturating_sub(text.len() as u64);
            for to in links(&text, &known) {
                if from != to {
                    graph.push([from, to]);
                }
            }
        }
    }
    json!(graph)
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
        assert!(build(&inv, Path::new(".")).is_null());
    }
}
