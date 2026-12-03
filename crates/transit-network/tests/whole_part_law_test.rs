//! The whole-part edits (cap-author/OPS.md, "Whole entities" and "The feed's
//! records"), over the committed planner network (testdata/network.json).
//!
//! 1. Reach: whole-part edits take a network to one that differs in every
//!    part they write (an alignment with published distances, an operator
//!    under a new id, the publisher, the fares), and the answer equals that
//!    network exactly.
//! 2. `upsert_alignment` keeps each point's distance, and changes nothing
//!    else: the patterns on the alignment keep `distance_published`.
//! 3. `remove_alignment` and `remove_operator` are refused while something
//!    names the entity, and an unknown id is named.
//! 4. `set_publisher` with null, and `set_fares` with no fares, clear them.
//! 5. A trip that moves to another pattern-trips row keeps its block: removing
//!    the old row is refused only for a trip that the block would lose.

use serde_json::json;
use transit_network::{
    apply_edits, fares::Fares, operators::Operator, operators::Publisher, validation_issues,
    Alignment, Network, NetworkEdit,
};

fn network() -> Network {
    serde_json::from_str(include_str!("../../../testdata/network.json"))
        .expect("testdata network parses")
}

fn alignment(points: serde_json::Value) -> Alignment {
    serde_json::from_value(json!({ "points": points })).unwrap()
}

fn operator(name: &str) -> Operator {
    serde_json::from_value(json!({
        "name": name, "url": "https://example.org", "timezone": "America/Los_Angeles"
    }))
    .unwrap()
}

fn publisher() -> Publisher {
    serde_json::from_value(json!({
        "name": "Agency", "url": "https://example.org", "language": "en",
        "start_date": "20260913", "end_date": "20270109",
        "version": "20260913-20270109", "contact_email": "gtfs@example.org"
    }))
    .unwrap()
}

fn fares() -> Fares {
    serde_json::from_value(json!({ "networks": { "LOCAL": { "name": "Local" } } })).unwrap()
}

/// The testdata network with pattern 10-inbound on an alignment that has no
/// published distances, and one operator under the id `operator`.
fn start() -> Network {
    let mut net = network();
    net.alignments.insert(
        "old".into(),
        alignment(json!([{ "lat": 45.60, "lon": -122.60 }, { "lat": 45.61, "lon": -122.61 }])),
    );
    net.patterns.get_mut("10-inbound").unwrap().alignment = Some("old".into());
    net.operators.insert("operator".into(), operator("Agency"));
    net
}

fn published_line() -> Alignment {
    alignment(json!([
        { "lat": 45.60, "lon": -122.60, "distance": 0.0 },
        { "lat": 45.605, "lon": -122.605, "distance": 600.0 },
        { "lat": 45.61, "lon": -122.61, "distance": 1200.0 }
    ]))
}

#[test]
fn whole_part_edits_reach_every_part_they_write() {
    let from = start();
    let mut target = from.clone();
    target.alignments.remove("old");
    target.alignments.insert("main".into(), published_line());
    let pattern = target.patterns.get_mut("10-inbound").unwrap();
    pattern.alignment = Some("main".into());
    for stop in &mut pattern.stops {
        stop.distance_published = true;
    }
    target.operators.remove("operator");
    target.operators.insert("C-TRAN".into(), operator("Agency"));
    let route = target.routes.get_mut("10").unwrap();
    route.operator = Some("C-TRAN".into());
    route.fare_network = Some("LOCAL".into());
    target.publisher = Some(publisher());
    target.fares = fares();

    let edits = vec![
        NetworkEdit::UpsertAlignment {
            id: "main".into(),
            alignment: published_line(),
        },
        NetworkEdit::UpsertOperator {
            id: "C-TRAN".into(),
            operator: operator("Agency"),
        },
        NetworkEdit::SetFares { fares: fares() },
        NetworkEdit::UpsertRoute {
            id: "10".into(),
            route: target.routes["10"].clone(),
        },
        NetworkEdit::UpsertPattern {
            id: "10-inbound".into(),
            pattern: target.patterns["10-inbound"].clone(),
        },
        NetworkEdit::RemoveAlignment { id: "old".into() },
        NetworkEdit::RemoveOperator {
            id: "operator".into(),
        },
        NetworkEdit::SetPublisher {
            publisher: Some(publisher()),
        },
    ];
    let next = apply_edits(&from, &edits).unwrap();
    assert_eq!(next, target);
    assert!(
        validation_issues(&next).is_empty(),
        "{:?}",
        validation_issues(&next)
    );
}

#[test]
fn an_upserted_alignment_keeps_its_distances_and_touches_nothing_else() {
    let mut from = start();
    for stop in &mut from.patterns.get_mut("10-inbound").unwrap().stops {
        stop.distance_published = true;
    }
    let next = apply_edits(
        &from,
        &[NetworkEdit::UpsertAlignment {
            id: "old".into(),
            alignment: published_line(),
        }],
    )
    .unwrap();
    assert_eq!(next.alignments["old"], published_line());
    let mut expected = from.clone();
    expected.alignments.insert("old".into(), published_line());
    assert_eq!(next, expected, "only the alignment changes");
}

#[test]
fn removal_is_refused_while_named() {
    let from = start();
    let refused = |edit: NetworkEdit, needle: &str| {
        let err = apply_edits(&from, &[edit]).unwrap_err();
        assert!(err.reason.contains(needle), "{err}");
    };
    refused(
        NetworkEdit::RemoveAlignment { id: "old".into() },
        "alignment old is run by pattern 10-inbound",
    );
    refused(
        NetworkEdit::RemoveAlignment { id: "ghost".into() },
        "unknown alignment ghost",
    );
    refused(
        NetworkEdit::RemoveOperator { id: "ghost".into() },
        "unknown operator ghost",
    );

    let mut named = from.clone();
    named.routes.get_mut("10").unwrap().operator = Some("operator".into());
    let err = apply_edits(
        &named,
        &[NetworkEdit::RemoveOperator {
            id: "operator".into(),
        }],
    )
    .unwrap_err();
    assert!(
        err.reason.contains("operator operator runs route 10"),
        "{err}"
    );

    let unused = apply_edits(
        &from,
        &[NetworkEdit::RemoveOperator {
            id: "operator".into(),
        }],
    )
    .unwrap();
    assert!(unused.operators.is_empty());
}

#[test]
fn the_feed_records_clear() {
    let mut from = start();
    from.publisher = Some(publisher());
    from.fares = fares();
    let next = apply_edits(
        &from,
        &[
            NetworkEdit::SetPublisher { publisher: None },
            NetworkEdit::SetFares {
                fares: Fares::default(),
            },
        ],
    )
    .unwrap();
    assert_eq!(next.publisher, None);
    assert!(next.fares.is_empty());
}

#[test]
fn a_trip_that_moves_rows_keeps_its_block() {
    let net = network();
    let moved = net.pattern_trips["10-weekday"].clone();
    let next = apply_edits(
        &net,
        &[
            NetworkEdit::UpsertPatternTrips {
                id: "10-weekday-moved".into(),
                pattern_trips: moved.clone(),
            },
            NetworkEdit::RemovePatternTrips {
                id: "10-weekday".into(),
            },
        ],
    )
    .unwrap();
    assert_eq!(next.blocks, net.blocks, "the block is untouched");
    assert!(
        validation_issues(&next).is_empty(),
        "{:?}",
        validation_issues(&next)
    );

    let mut partial = moved;
    partial.trips.remove(0);
    let err = apply_edits(
        &net,
        &[
            NetworkEdit::UpsertPatternTrips {
                id: "10-weekday-moved".into(),
                pattern_trips: partial,
            },
            NetworkEdit::RemovePatternTrips {
                id: "10-weekday".into(),
            },
        ],
    )
    .unwrap_err();
    assert!(
        err.reason.contains("trips in block 400"),
        "a trip that the block would lose still refuses: {err}"
    );
}
