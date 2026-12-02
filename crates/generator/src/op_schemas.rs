//! The op schemas (docs/architecture/bus.md, "The op schemas"). Each
//! capability that declares its answers keeps two files beside its
//! `OPS.md`, both written by `gen-manifest --ops` before any module builds:
//! `ops.schema.json`, the schemas of its requests, its answers, and its
//! log's intents, as schemars writes them; and `ops.digest`, the content
//! hash of that file, which the module's `about` answers. The registry
//! publishes one schema for each op's request and one for its answer
//! ([`split`]), and the Go client is written from the same file
//! (`crate::go_client`).

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;

use serde_json::{json, Value};

use crate::Linked;

pub struct CapSchemas {
    pub id: &'static str,
    /// `{ "requests": …, "answers": …, "intents": … }`, each a root schema.
    pub document: Value,
    pub text: String,
    pub digest: String,
}

pub fn of(caps: &[Linked]) -> Vec<CapSchemas> {
    caps.iter()
        .filter_map(|linked| {
            let made = (linked.declared.schemas?)();
            let mut document = json!({
                "capability": linked.declared.id,
                "requests": made.requests,
                "answers": made.answers,
            });
            if let Some(intents) = made.intents {
                document["intents"] = intents;
            }
            let text = serde_json::to_string_pretty(&document).expect("a schema serializes") + "\n";
            let digest = cap_abi::content_hash(text.as_bytes());
            Some(CapSchemas {
                id: linked.declared.id,
                document,
                text,
                digest,
            })
        })
        .collect()
}

/// Writes each capability's two files where they differ.
pub fn write(root: &Path, schemas: &[CapSchemas]) {
    for cap in schemas {
        let dir = root.join("crates").join(format!("cap-{}", cap.id));
        for (file, text) in [
            ("ops.schema.json", cap.text.clone()),
            ("ops.digest", format!("{}\n", cap.digest)),
        ] {
            let path = dir.join(file);
            if fs::read_to_string(&path).ok().as_deref() != Some(text.as_str()) {
                fs::write(&path, text).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
                println!("op schemas: crates/cap-{}/{file}", cap.id);
            }
        }
    }
}

/// One op's request or answer, or one intent: its variant of the section's
/// tagged enum, with the definitions it reaches.
pub struct OpSchema {
    pub op: String,
    pub schema: Value,
}

pub fn split(section: &Value) -> Vec<OpSchema> {
    let defs = section.get("$defs").cloned().unwrap_or_else(|| json!({}));
    variants(section)
        .into_iter()
        .map(|variant| {
            let op = tag(variant).unwrap_or_else(|| panic!("a variant without its op: {variant}"));
            let mut reached = BTreeSet::new();
            reach(variant, &defs, &mut reached);
            let mut schema = variant.clone();
            schema["$schema"] = section["$schema"].clone();
            if !reached.is_empty() {
                schema["$defs"] = reached
                    .iter()
                    .map(|name| (name.clone(), defs[name].clone()))
                    .collect::<serde_json::Map<_, _>>()
                    .into();
            }
            OpSchema { op, schema }
        })
        .collect()
}

pub fn variants(section: &Value) -> Vec<&Value> {
    section
        .get("oneOf")
        .or_else(|| section.get("anyOf"))
        .and_then(Value::as_array)
        .map(|v| v.iter().collect())
        .unwrap_or_else(|| vec![section])
}

/// The variant's `op`.
pub fn tag(variant: &Value) -> Option<String> {
    let op = &variant["properties"]["op"];
    op.get("const")
        .or_else(|| op["enum"].get(0))
        .and_then(Value::as_str)
        .map(str::to_string)
}

fn reach(schema: &Value, defs: &Value, reached: &mut BTreeSet<String>) {
    match schema {
        Value::Object(map) => {
            if let Some(name) = map
                .get("$ref")
                .and_then(Value::as_str)
                .and_then(|r| r.strip_prefix("#/$defs/"))
            {
                if reached.insert(name.to_string()) {
                    reach(&defs[name], defs, reached);
                }
            }
            for value in map.values() {
                reach(value, defs, reached);
            }
        }
        Value::Array(items) => items.iter().for_each(|v| reach(v, defs, reached)),
        _ => {}
    }
}

/// Every op of the `Request` enum has one answer variant of the same op.
pub fn check_pairs(cap: &CapSchemas) -> Result<BTreeMap<String, (Value, Value)>, String> {
    let requests = split(&cap.document["requests"]);
    let answers: BTreeMap<String, Value> = split(&cap.document["answers"])
        .into_iter()
        .map(|s| (s.op, s.schema))
        .collect();
    let mut out = BTreeMap::new();
    for request in requests {
        let answer = answers.get(&request.op).ok_or_else(|| {
            format!(
                "cap-{}: the op {} has no variant in its Response",
                cap.id, request.op
            )
        })?;
        out.insert(request.op, (request.schema, answer.clone()));
    }
    if let Some(extra) = answers.keys().find(|op| !out.contains_key(*op)) {
        return Err(format!(
            "cap-{}: the Response variant {extra} answers no op of its Request",
            cap.id
        ));
    }
    Ok(out)
}
