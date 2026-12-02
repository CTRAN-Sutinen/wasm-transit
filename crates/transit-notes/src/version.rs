//! The chain is kept forever. Notes v1 to v2 added a route, a block, and the
//! day as targets. The notes log keeps each record in the version it was
//! written in, and [`record_forward`] brings one to the current version.

use serde::{Deserialize, Serialize};
use serde_json::Value;
#[cfg(feature = "bindings")]
use ts_rs::TS;

use crate::SCHEMA_VERSION;

pub const KIND: &str = "notes";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export, export_to = "transit_notes/"))]
pub struct MigrationNote {
    pub from: u32,
    pub kind: String,
    pub field: String,
    pub count: u32,
}

pub fn schema_version_of(doc: &Value) -> Result<u32, String> {
    let root = doc.as_object().ok_or("a notes document is a JSON object")?;
    if let Some(kind) = root.get("kind") {
        if kind.as_str() != Some(KIND) {
            return Err(format!("a {kind} document is not a notes document"));
        }
    }
    match root.get("schema_version") {
        None => Ok(1),
        Some(v) => v
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .filter(|&n| n >= 1)
            .ok_or_else(|| format!("schema_version {v} is not a version")),
    }
}

pub fn migrate_step(doc: Value, from: u32) -> Result<(Value, Vec<MigrationNote>), String> {
    let found = schema_version_of(&doc)?;
    if found != from {
        return Err(format!("the notes v{from} step was given a v{found} document"));
    }
    match from {
        1 => {
            let mut doc = doc;
            doc["schema_version"] = 2.into();
            Ok((doc, Vec::new()))
        }
        n => Err(format!(
            "no notes step from v{n} (this build reads up to v{SCHEMA_VERSION})"
        )),
    }
}

pub fn migrate_to(doc: Value, to: u32) -> Result<(Value, Vec<MigrationNote>), String> {
    let from = schema_version_of(&doc)?;
    if to > SCHEMA_VERSION {
        return Err(format!(
            "notes v{to} is newer than this build (it reads up to v{SCHEMA_VERSION})"
        ));
    }
    if from >= to {
        return Err(format!("notes v{from} is not older than v{to}: nothing to migrate"));
    }
    let mut doc = doc;
    let mut notes = Vec::new();
    for step in from..to {
        let (next, lost) = migrate_step(doc, step)?;
        doc = next;
        notes.extend(lost);
    }
    Ok((doc, notes))
}

pub fn record_forward(kind: &str, value: Value, version: u32) -> Result<Value, String> {
    if version > SCHEMA_VERSION {
        return Err(format!(
            "a {kind} record in v{version} is newer than this build (it reads up to v{SCHEMA_VERSION})"
        ));
    }
    match kind {
        "note" => Ok(value),
        KIND if version < SCHEMA_VERSION => migrate_to(value, SCHEMA_VERSION).map(|(doc, _)| doc),
        KIND => Ok(value),
        other => Err(format!("{other:?} is not a notes record")),
    }
}
