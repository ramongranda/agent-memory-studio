use serde_json::{json, Value};

pub fn scripted(input: &str) -> Vec<Value> {
    input.lines()
        .filter_map(|line| {
        let r:Value=serde_json::from_str(line).ok()?;
        if r["source"]!="scripted" || !matches!(r["arm"].as_str(),Some("A"|"B"|"C")){return None}
        Some(json!({"arm":r["arm"],"ok":r["correct"].as_bool()?,"ms":r["duration_ns"].as_u64()? as f64/1e6,"checks":r["checks"].as_u64()?}))
    })
    .collect()
}

#[test]
fn excludes_live_and_unknown_arms() {
    let line = r#"{"source":"scripted","arm":"B","correct":true,"duration_ns":1500000,"checks":3}"#;
    assert_eq!(scripted(line)[0]["ms"], 1.5);
    assert!(scripted(&line.replace("scripted", "live")).is_empty());
    assert!(scripted(&line.replace("B", "X")).is_empty());
}
