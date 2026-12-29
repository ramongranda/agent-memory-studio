//! Offline mobile contract. Never forward a raw dashboard snapshot.
use super::{portable_report, read, repositories};
use serde_json::{json, Value};

fn item(label: &str, detail: impl AsRef<str>, percent: Option<u64>) -> Value {
    json!({"label":label,"detail":detail.as_ref(),"percent":percent})
}
fn section(id: &str, title: &str, source: &str, rows: Vec<Value>) -> Value {
    json!({"id":id,"title":title,"source":source,"rows":rows})
}
fn median(mut v: Vec<f64>) -> f64 {
    v.sort_by(f64::total_cmp);
    (v[v.len() / 2] + v[(v.len() - 1) / 2]) / 2.
}

pub fn export(data: &Value) -> Value {
    let mut skills = Vec::new();
    for skill in data["skills"].as_array().into_iter().flatten() {
        if let (Some(name), Some(description)) =
            (skill["name"].as_str(), skill["description"].as_str())
        {
            if name.starts_with("amk-") || name.starts_with("skyvektor-") {
                skills.push(item(name, description, None));
            }
        }
    }
    let report = portable_report(&data["report"]);
    let mut total = 0;
    let mut passed = 0;
    let mut agents = vec![];
    for (id, name) in [
        ("codex", "Codex"),
        ("copilot", "Copilot"),
        ("opencode", "OpenCode"),
    ] {
        let r = &report["clients"][id];
        if let (Some(p), Some(n)) = (r["passed"].as_u64(), r["total"].as_u64()) {
            passed += p;
            total += n;
            agents.push(item(
                name,
                format!("{p} de {n} pruebas superadas"),
                Some(100 * p / n),
            ));
        } else {
            agents.push(item(
                name,
                if r.is_null() {
                    "Sin medición"
                } else {
                    "Medición caducada"
                },
                None,
            ))
        }
    }
    let mut memory = vec![];
    for n in [100, 1000, 10000] {
        let p = repositories()
            .amk
            .join(format!("eval/reports/heldout-{n}.json"));
        if let Some(record) = read(&p).and_then(|s| serde_json::from_str::<Value>(&s).ok()) {
            if let (Some(p50), Some(p95)) = (record["p50_ms"].as_f64(), record["p95_ms"].as_f64()) {
                memory.push(item(
                    &format!("{n} notas"),
                    format!("Mediana {p50:.1} ms · Percentil 95 de {p95:.1} ms"),
                    None,
                ));
            }
        }
    }
    let runs = data["runs"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or_default();
    let mut sky = vec![];
    for (arm, title) in [
        ("A", "A · Sin evidencia"),
        ("B", "B · Con evidencia"),
        ("C", "C · Con verificación"),
    ] {
        let group: Vec<_> = runs.iter().filter(|r| r["arm"] == arm).collect();
        let n = group.len();
        if n > 0 {
            let ok = group.iter().filter(|r| r["ok"] == true).count();
            let ms = median(
                group
                    .iter()
                    .map(|r| r["ms"].as_f64().unwrap_or_default())
                    .collect(),
            );
            sky.push(item(
                title,
                format!("{ok} de {n} aciertos · Mediana {ms:.1} ms"),
                Some((100 * ok / n) as u64),
            ));
        }
    }
    let mut eval = vec![];
    for (i, label) in ["Referencia", "Candidata"].iter().enumerate() {
        let samples: Vec<_> = data["latency"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|row| row[i].as_f64())
            .collect();
        if !samples.is_empty() {
            eval.push(item(
                label,
                format!(
                    "{} consultas · Mediana {:.1} ms",
                    samples.len(),
                    median(samples)
                ),
                None,
            ));
        }
    }
    let findings = data["report"]["findings"]
        .as_array()
        .map(|r| format!("{} hallazgos", r.len()))
        .unwrap_or("Sin informe".into());
    let summary = vec![
        item("Skills", format!("{} en el catálogo", skills.len()), None),
        item(
            "Pruebas",
            if total > 0 {
                format!("{passed} de {total} superadas")
            } else {
                "Sin medición".into()
            },
            (total > 0).then(|| 100 * passed / total),
        ),
        item(
            "SkyVektor",
            if runs.is_empty() {
                "Sin simulaciones".into()
            } else {
                format!("{} simulaciones", runs.len())
            },
            None,
        ),
    ];
    let sections=vec![
        section("overview","Resumen","Instantánea local de AMK y SkyVektor",summary),
        section("memory","Memoria","Pruebas históricas de recuperación con notas sintéticas",memory),
        section("skills","Skills","Descripciones del catálogo en su idioma original",skills),
        section("learning","Aprendizaje","Política de revisión de AMK",vec![
            item("Detección","Tres fuentes independientes con pasos compatibles permiten proponer una skill.",None),
            item("Revisión privada","Consulta los patrones en el equipo de origen. El móvil no recibe notas ni propuestas privadas.",None)]),
        section("agents","Agentes","Último informe local de pruebas sintéticas",agents),
        section("sky","SkyVektor","Matriz simulada. No se realizan acciones de escritorio.",sky),
        section("eval","Evaluaciones","Comparación histórica de tiempos de respuesta",eval),
        section("governance","Gobernanza","Auditoría de skills",vec![
            item("Revisión",findings,None),
            item("Solo lectura","Los cambios y las aprobaciones se gestionan en el equipo de origen.",None)]),
    ];
    json!({"schema":"amk.mobile.v1","at":data["at"],"sections":sections})
}

#[test]
fn mobile_allowlist() {
    let output = export(
        &json!({"at":1,"notes":["secret"],"counts":{"secret":3},"report":{"findings":["secret"],"clients":{"codex":{"status":"measured","passed":1,"total":2}}}}),
    );
    assert_eq!(output["sections"].as_array().unwrap().len(), 8);
    assert_eq!(output["sections"][0]["rows"][1]["percent"], 50);
    assert!(!output.to_string().contains("secret"));
}
