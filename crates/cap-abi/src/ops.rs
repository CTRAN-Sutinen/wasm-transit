//! The JSON Schemas of a capability's ops: its `Request`, its `Response`,
//! and the intents its log's `receive` takes. A request and an intent are
//! described as the module reads them, an answer as the module writes it.
//! The generator splits them into one schema for each op
//! (docs/architecture/bus.md, "The op schemas").

use serde_json::Value;

#[derive(Debug, Clone)]
pub struct OpSchemas {
    pub requests: Value,
    pub answers: Value,
    pub intents: Option<Value>,
}

#[cfg(feature = "bindings")]
impl OpSchemas {
    pub fn of<Q: schemars::JsonSchema, A: schemars::JsonSchema>(intents: Option<Value>) -> Self {
        OpSchemas {
            requests: read::<Q>(),
            answers: written::<A>(),
            intents,
        }
    }
}

#[cfg(feature = "bindings")]
pub fn intents<T: schemars::JsonSchema>() -> Value {
    read::<T>()
}

#[cfg(feature = "bindings")]
fn read<T: schemars::JsonSchema>() -> Value {
    let schema = schemars::generate::SchemaSettings::draft2020_12()
        .for_deserialize()
        .into_generator()
        .into_root_schema_for::<T>();
    serde_json::to_value(schema).expect("a schema serializes")
}

#[cfg(feature = "bindings")]
fn written<T: schemars::JsonSchema>() -> Value {
    let schema = schemars::generate::SchemaSettings::draft2020_12()
        .for_serialize()
        .into_generator()
        .into_root_schema_for::<T>();
    serde_json::to_value(schema).expect("a schema serializes")
}
