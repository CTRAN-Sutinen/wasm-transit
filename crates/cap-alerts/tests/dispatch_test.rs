//! The cap-alerts contract over native dispatch (OPS.md): `validate` and the
//! kernel's load agree on one identity, and the documents round trip through
//! the log. The documents' own properties are tested in transit-alerts.

use serde_json::{json, Value};

fn run(request: Value) -> Value {
    serde_json::from_str(&cap_alerts::invoke(&request.to_string())).unwrap()
}

fn ok(request: Value) -> Value {
    let answer = run(request.clone());
    answer
        .get("ok")
        .cloned()
        .unwrap_or_else(|| panic!("{request} answered {answer}"))
}

fn err(request: Value) -> String {
    let answer = run(request.clone());
    answer
        .get("error")
        .and_then(|e| e.get("message"))
        .and_then(Value::as_str)
        .unwrap_or_else(|| panic!("{request} answered {answer}"))
        .to_string()
}

fn sample() -> Value {
    json!({
        "kind": "service_alerts", "schema_version": 2,
        "alerts": {
            "a1": { "status": "published", "effect": "detour", "header": [{ "text": "Route 10 detour" }],
                    "informed": [{ "route": "10" }], "explains": [{ "kind": "edit", "id": "r1" }] },
            "a2": { "status": "draft", "header": [{ "text": "Stop B closed" }], "informed": [{ "stop": "B" }],
                    "communication": [{ "start": 1000, "end": null }] }
        }
    })
}

fn network_hash() -> Value {
    let text = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../web/public/caps/sample-network-load.json"
    ))
    .unwrap();
    ok(serde_json::from_str(&text).unwrap())["network_hash"].clone()
}

#[test]
fn validate_and_the_load_agree_on_one_identity() {
    let v = ok(json!({ "op": "validate", "alerts": sample() }));
    let l = ok(json!({ "op": "load_service_alerts", "alerts": sample() }));
    assert_eq!(v["document_hash"], l["alerts_hash"]);
    assert_eq!(l["alerts"], 2);
}

#[test]
fn a_refused_document_names_each_reason_and_never_registers() {
    let mut bad = sample();
    bad["alerts"]["a1"]["informed"] = json!([]);
    let v = ok(json!({ "op": "validate", "alerts": bad }));
    assert_eq!(
        v["refusals"][0],
        json!({ "alert": "a1", "problem": { "kind": "no_entity" } })
    );
    assert!(v["document"].is_null());
    assert!(
        run(json!({ "op": "load_service_alerts", "alerts": bad }))["error"]["message"]
            .as_str()
            .unwrap()
            .contains("a1")
    );
}

#[test]
fn put_begins_and_changes_the_document_and_end_closes_an_alert() {
    let first = ok(json!({ "op": "put", "id": "a1", "alert": sample()["alerts"]["a1"] }));
    assert_eq!(first["refusals"], json!([]));
    let refused = ok(
        json!({ "op": "put", "alerts_hash": first["alerts_hash"], "id": "a2",
        "alert": { "status": "published", "header": [], "informed": [{ "route": "10" }] } }),
    );
    assert_eq!(refused["refusals"][0]["problem"]["kind"], "no_header");
    assert!(refused["alerts_hash"].is_null());
    let ended =
        ok(json!({ "op": "end", "alerts_hash": first["alerts_hash"], "id": "a1", "at": 5000 }));
    assert_eq!(
        ended["alerts"]["alerts"]["a1"]["communication"],
        json!([{ "start": null, "end": 5000 }])
    );
    assert!(err(
        json!({ "op": "end", "alerts_hash": first["alerts_hash"], "id": "nope", "at": 5000 })
    )
    .contains("nope"));
}

#[test]
fn the_list_and_the_notices_answer_over_a_registered_document() {
    let alerts_hash =
        ok(json!({ "op": "load_service_alerts", "alerts": sample() }))["alerts_hash"].clone();
    let list = ok(json!({ "op": "list", "alerts_hash": alerts_hash, "now": 2000 }));
    assert_eq!(list["in_force"][0]["id"], "a1");
    assert_eq!(list["drafts"][0]["id"], "a2");
    let flags = ok(
        json!({ "op": "flags", "alerts_hash": alerts_hash, "network_hash": network_hash(), "languages": ["en", "es"] }),
    );
    assert_eq!(
        flags["flags"][0],
        json!({ "alert": "a1", "notice": { "kind": "missing_translation", "field": "header", "lang": "en" } })
    );
    assert_eq!(ok(json!({ "op": "list", "now": 0 }))["in_force"], json!([]));
}

#[test]
fn a_template_is_checked_and_filled() {
    let templates = json!({ "kind": "alert_templates", "schema_version": 1, "templates": {
        "closure": { "name": "Stop closure", "effect": "no_service", "header": [{ "text": "The stop at {stop} is closed starting {start date}" }] }
    }});
    let v = ok(json!({ "op": "validate_templates", "templates": templates }));
    assert_eq!(v["refusals"], json!([]));
    let templates_hash = ok(json!({ "op": "load_alert_templates", "templates": templates }))
        ["templates_hash"]
        .clone();
    assert_eq!(templates_hash, v["document_hash"]);
    let menu = ok(json!({ "op": "templates", "templates_hash": templates_hash }));
    assert_eq!(menu["templates"][0]["id"], "closure");
    assert_eq!(menu["templates"][0]["name"], "Stop closure");
    assert_eq!(ok(json!({ "op": "templates" }))["templates"], json!([]));
    let filled = ok(
        json!({ "op": "fill", "templates_hash": templates_hash, "template": "closure", "network_hash": network_hash(),
        "input": { "stops": ["A"], "start_date": "2026-08-17" } }),
    );
    assert_eq!(
        filled["filled"]["header"][0]["text"],
        "The stop at Main & 1st is closed starting Monday, August 17"
    );
    let informed = ok(
        json!({ "op": "fill", "templates_hash": templates_hash, "template": "closure", "network_hash": network_hash(),
        "input": { "informed": [{ "stop": "A" }, { "route": "10", "stop": "A" }], "start_date": "2026-08-17" } }),
    );
    assert_eq!(
        informed["filled"]["header"][0]["text"],
        filled["filled"]["header"][0]["text"]
    );
    let bad = ok(
        json!({ "op": "put_template", "templates_hash": templates_hash, "id": "x", "template": { "name": "X", "header": [{ "text": "{oops}" }] } }),
    );
    assert_eq!(
        bad["refusals"][0]["problem"],
        json!({ "kind": "unknown_blank", "blank": "oops" })
    );
    assert!(err(json!({ "op": "fill", "templates_hash": templates_hash, "template": "nope", "network_hash": network_hash(), "input": {} })).contains("nope"));
}

#[test]
fn garbage_is_an_error_not_a_panic() {
    assert!(run(json!({ "op": "no_such_op" }))["error"]["message"].is_string());
    assert!(
        err(json!({ "op": "list", "alerts_hash": "sha256:none", "now": 0 }))
            .contains("load_service_alerts")
    );
}

#[test]
fn the_documents_round_trip_through_the_log_records() {
    let alerts_hash =
        ok(json!({ "op": "load_service_alerts", "alerts": sample() }))["alerts_hash"].clone();
    let next = ok(json!({ "op": "log_records", "alerts_hash": alerts_hash }))["next"].clone();
    let kinds: Vec<&str> = next
        .as_array()
        .unwrap()
        .iter()
        .map(|k| k["kind"].as_str().unwrap())
        .collect();
    assert_eq!(kinds, ["service_alert", "service_alerts"]);
    let held = |kind: &Value| -> Value {
        let version = kind["version"].clone();
        Value::Object(
            kind["records"]
                .as_object()
                .unwrap()
                .iter()
                .map(|(id, v)| (id.clone(), json!({ "version": version, "value": v })))
                .collect(),
        )
    };
    let records = held(&next[0]);
    let document = held(&next[1])["document"].clone();
    let back = ok(
        json!({ "op": "log_document", "kind": "service_alerts", "records": records, "document": document }),
    );
    assert_eq!(back["document_hash"], alerts_hash);
    assert!(err(json!({ "op": "log_document", "kind": "stops", "records": {} })).contains("stops"));
}

/// A log written at v1 assembles as the v2 document.
#[test]
fn records_stored_at_version_1_assemble_as_version_2() {
    let mut v1 = sample();
    v1["schema_version"] = json!(1);
    let records: Value = Value::Object(
        v1["alerts"]
            .as_object()
            .unwrap()
            .iter()
            .map(|(id, a)| (id.clone(), json!({ "version": 1, "value": a })))
            .collect(),
    );
    let document = json!({ "version": 1, "value": { "kind": "service_alerts", "schema_version": 1, "alerts": {} } });
    let back = ok(
        json!({ "op": "log_document", "kind": "service_alerts", "records": records, "document": document }),
    );
    let want =
        ok(json!({ "op": "load_service_alerts", "alerts": sample() }))["alerts_hash"].clone();
    assert_eq!(back["document_hash"], want);
    let newer = json!({ "a1": { "version": 3, "value": sample()["alerts"]["a1"] } });
    assert!(
        err(json!({ "op": "log_document", "kind": "service_alerts", "records": newer }))
            .contains("v3")
    );
}

fn header(seq: u64) -> Value {
    json!({ "log": "alerts", "seq": seq, "writer": "j.tran", "at_ms": 7_000_000, "module": "cap-alerts@test", "intent": { "op": "POST /logs/alerts" } })
}

fn alerts_op(op: &str, args: Value) -> Value {
    json!({ "cap": "alerts", "op": op, "args": args })
}

fn entry_of(got: &Value) -> Value {
    serde_json::from_str(
        got["entry"]
            .as_str()
            .unwrap_or_else(|| panic!("no entry: {got}")),
    )
    .unwrap()
}

#[test]
fn receive_puts_and_ends_an_alert_at_the_header_s_clock_in_one_entry() {
    let ops = [
        alerts_op(
            "put",
            json!({ "id": "a1", "alert": sample()["alerts"]["a1"] }),
        ),
        alerts_op("end", json!({ "id": "a1" })),
    ];
    let got = ok(json!({ "op": "receive", "write": { "header": header(1) }, "ops": ops }));
    let entry = entry_of(&got);
    let alert = entry["changes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["kind"] == "service_alert")
        .expect("the alert changes");
    assert_eq!(
        alert["after"]["communication"],
        json!([{ "start": null, "end": 7000 }]),
        "ended at the header's clock"
    );
    let named = ok(json!({ "op": "receive", "write": { "header": header(1) },
        "ops": [ops[0].clone(), alerts_op("end", json!({ "id": "a1", "at": 5000 }))] }));
    let alert = entry_of(&named)["changes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["kind"] == "service_alert")
        .cloned()
        .unwrap();
    assert_eq!(
        alert["after"]["communication"],
        json!([{ "start": null, "end": 5000 }]),
        "ended when the person ended it"
    );
    assert!(got["heads"]["service_alerts"].is_string());
    assert!(
        got["heads"].get("alert_templates").is_none(),
        "heads name only the documents the ops wrote: {got}"
    );
}

#[test]
fn receive_writes_a_whole_document_over_the_head_it_read_and_answers_moved_otherwise() {
    let got = ok(
        json!({ "op": "receive", "write": { "header": header(1) }, "ops": [alerts_op("validate", json!({ "alerts": sample() }))] }),
    );
    let head = got["heads"]["service_alerts"].as_str().unwrap().to_string();
    assert_eq!(
        head,
        ok(json!({ "op": "validate", "alerts": sample() }))["document_hash"],
        "the canonical document's identity"
    );
    let moved = ok(
        json!({ "op": "receive", "heads": { "service_alerts": head }, "write": { "header": header(1) },
        "ops": [alerts_op("validate", json!({ "alerts": sample(), "from": "sha256:0" }))] }),
    );
    assert_eq!(moved["moved"]["current"], head, "{moved}");
    assert!(moved.get("entry").is_none());
}

#[test]
fn receive_brings_an_older_document_forward_and_names_unknown_fields() {
    let mut v1 = sample();
    v1["schema_version"] = json!(1);
    v1["alerts"]["a2"]["explains"] = json!([]);
    for a in ["a1", "a2"] {
        v1["alerts"][a]["unheard_of"] = json!(true);
    }
    v1["alerts"]["a1"]["explains"] = json!([{ "kind": "edit", "id": "r1" }]);
    let got = ok(
        json!({ "op": "receive", "write": { "header": header(1) }, "ops": [alerts_op("validate", json!({ "alerts": v1 }))] }),
    );
    let doc = entry_of(&got)["changes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["kind"] == "service_alerts")
        .cloned()
        .expect("the document's own record");
    assert_eq!(doc["version"], 2, "written in the current version: {doc}");
    assert_eq!(got["unknown_fields"], json!(["unheard_of"]), "{got}");
}

#[test]
fn receive_reads_a_document_with_no_version_as_version_1() {
    let mut bare = sample();
    bare.as_object_mut().unwrap().remove("schema_version");
    bare.as_object_mut().unwrap().remove("kind");
    for a in ["a1", "a2"] {
        bare["alerts"][a]
            .as_object_mut()
            .unwrap()
            .remove("explains");
    }
    let got = ok(
        json!({ "op": "receive", "write": { "header": header(1) }, "ops": [alerts_op("validate", json!({ "alerts": bare }))] }),
    );
    assert!(got["entry"].is_string(), "{got}");
}

#[test]
fn receive_answers_a_refused_template_with_no_entry() {
    let got = ok(json!({ "op": "receive", "write": { "header": header(1) },
        "ops": [alerts_op("put_template", json!({ "id": "t1", "template": { "name": "", "header": [] } }))] }));
    assert_eq!(got["refused"]["op"], 0, "{got}");
    assert!(got.get("entry").is_none());
}

/// `flags` with an `alert` is the flags of that alert alone, in the order of
/// all the flags (`OPS.md` "flags").
#[test]
fn flags_of_one_alert_are_that_alerts_flags() {
    let alerts_hash =
        ok(json!({ "op": "load_service_alerts", "alerts": sample() }))["alerts_hash"].clone();
    let all = ok(json!({ "op": "flags", "alerts_hash": alerts_hash, "network_hash": network_hash(), "languages": ["en", "es"] }));
    let all = all["flags"].as_array().expect("flags");
    assert!(all.iter().any(|f| f["alert"] == "a1"), "the sample flags a1");
    for id in ["a1", "a2", "nope"] {
        let one = ok(json!({ "op": "flags", "alerts_hash": alerts_hash, "network_hash": network_hash(), "languages": ["en", "es"], "alert": id }));
        let want: Vec<_> = all.iter().filter(|f| f["alert"] == id).cloned().collect();
        assert_eq!(one["flags"].as_array().expect("flags"), &want, "{id}");
    }
}
