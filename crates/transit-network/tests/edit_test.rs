//! `apply_edits` over the committed planner network (testdata/network.json).
//! The edit semantics are in cap-author/OPS.md.

use transit_date::Date;
use transit_network::{
    apply_edits, materialize, validation_issues, Departs, Network, NetworkEdit, PlanMeta,
};

fn network() -> Network {
    serde_json::from_str(include_str!("../../../testdata/network.json"))
        .expect("testdata network parses")
}

fn tuesday() -> Date {
    Date::from_ymd_opt(2026, 10, 27).unwrap()
}

fn remove(edit: fn(String) -> NetworkEdit, id: &str) -> NetworkEdit {
    edit(id.to_string())
}

#[test]
fn the_input_is_never_mutated() {
    let net = network();
    let before = net.clone();
    let next = apply_edits(
        &net,
        &[NetworkEdit::SetName {
            name: "renamed".into(),
        }],
    )
    .unwrap();
    assert_eq!(net, before, "the last document is untouched");
    assert_eq!(next.name, "renamed");
    assert_eq!(
        apply_edits(&net, &[]).unwrap(),
        net,
        "no edits answer the same document"
    );
}

#[test]
fn a_change_is_atomic() {
    let net = network();
    let edits = [
        NetworkEdit::SetName {
            name: "half-applied".into(),
        },
        remove(|id| NetworkEdit::RemoveRoute { id }, "ghost"),
    ];
    let err = apply_edits(&net, &edits).unwrap_err();
    assert_eq!(err.index, 1, "the failing edit is named by position");
    assert!(err.reason.contains("unknown route ghost"), "{err}");
    assert_eq!(net.name, "Planner Network");
}

#[test]
fn retiring_a_route_takes_its_trips_patterns_and_blocks_and_reports_it() {
    let net = network();
    let applied = transit_network::apply_edits_reporting(
        &net,
        &[NetworkEdit::RetireRoute { route: "10".into() }],
    )
    .expect("the route is retired");
    let next = applied.network;
    assert_eq!(
        applied.touched,
        [transit_network::edit::TouchedEntity {
            kind: "route".into(),
            id: "10".into(),
        }]
    );
    assert!(!next.routes.contains_key("10"));
    assert!(next.patterns.values().all(|p| p.route != "10"));
    let route_trips: Vec<&str> = net
        .pattern_trips
        .values()
        .filter(|pt| net.patterns[&pt.pattern].route == "10")
        .flat_map(|pt| pt.trips.iter().map(|t| t.id.as_str()))
        .collect();
    assert!(!route_trips.is_empty());
    assert!(next
        .pattern_trips
        .values()
        .all(|pt| next.patterns.get(&pt.pattern).is_some()));
    assert!(next
        .pattern_trips
        .values()
        .flat_map(|pt| pt.trips.iter())
        .all(|t| !route_trips.contains(&t.id.as_str())));
    assert!(next
        .blocks
        .values()
        .flat_map(|b| b.trips.iter())
        .all(|r| !route_trips.contains(&r.trip.as_str())));
    assert!(
        validation_issues(&next).is_empty(),
        "{:?}",
        validation_issues(&next)
    );
}

#[test]
fn retiring_a_route_refuses_while_a_fare_rule_attribution_or_translation_names_it() {
    let refused = |net: &Network| {
        apply_edits(net, &[NetworkEdit::RetireRoute { route: "10".into() }])
            .expect_err("the route is named")
            .reason
    };
    let mut fare = network();
    fare.fares
        .zone_fare_rules
        .push(transit_network::fares::ZoneFareRule {
            fare: "local".into(),
            route: Some("10".into()),
            ..Default::default()
        });
    assert_eq!(
        refused(&fare),
        "route 10 is named by a zone fare rule for fare local"
    );
    let mut attributed = network();
    attributed
        .attributions
        .push(transit_network::operators::Attribution {
            scope: Some(transit_network::operators::AttributionScope::Route(
                "10".into(),
            )),
            ..Default::default()
        });
    assert_eq!(refused(&attributed), "route 10 is named by an attribution");
    let mut translated = network();
    translated
        .translations
        .push(transit_network::operators::Translation {
            table: "routes".into(),
            field: "route_long_name".into(),
            language: "fr".into(),
            text: "Dix".into(),
            record: Some("10".into()),
            ..Default::default()
        });
    assert_eq!(refused(&translated), "route 10 has a translation");
}

#[test]
fn removal_refuses_while_referenced() {
    let net = network();
    let refused = |edit: NetworkEdit, needle: &str| {
        let err = apply_edits(&net, &[edit]).unwrap_err();
        assert!(err.reason.contains(needle), "{err}");
    };
    refused(
        remove(|id| NetworkEdit::RemoveStop { id }, "A"),
        "visited by pattern 10-inbound",
    );
    refused(
        remove(|id| NetworkEdit::RemoveRoute { id }, "10"),
        "carries pattern 10-inbound",
    );
    refused(
        remove(|id| NetworkEdit::RemovePattern { id }, "10-inbound"),
        "run by pattern trips 10-weekday",
    );
    refused(
        remove(|id| NetworkEdit::RemoveServiceType { id }, "weekday"),
        "governs pattern trips 10-weekday",
    );
    refused(
        remove(|id| NetworkEdit::RemovePatternTrips { id }, "10-weekday"),
        "trips in block 400",
    );

    let teardown: Vec<NetworkEdit> = vec![
        remove(|id| NetworkEdit::RemoveBlock { id }, "400"),
        remove(|id| NetworkEdit::RemovePatternTrips { id }, "10-weekday"),
        remove(|id| NetworkEdit::RemovePattern { id }, "10-inbound"),
        remove(|id| NetworkEdit::RemoveRoute { id }, "10"),
        remove(|id| NetworkEdit::RemoveServiceType { id }, "weekday"),
        remove(|id| NetworkEdit::RemoveStop { id }, "B"),
    ];
    let empty = apply_edits(&net, &teardown).unwrap();
    assert!(empty.routes.is_empty() && empty.pattern_trips.is_empty());
    assert_eq!(empty.stops.len(), 2);
    assert!(
        validation_issues(&empty).is_empty(),
        "{:?}",
        validation_issues(&empty)
    );
}

#[test]
fn upserts_are_the_planners_verbs() {
    let net = network();
    let mut pattern_trips = net.pattern_trips["10-weekday"].clone();
    let mut midday = pattern_trips.trips[0].clone();
    midday.id = "midday".into();
    midday.departs = Departs::At { start_secs: 43_200 };
    pattern_trips.trips.push(midday);
    let next = apply_edits(
        &net,
        &[
            NetworkEdit::UpsertPatternTrips {
                id: "10-weekday".into(),
                pattern_trips,
            },
            NetworkEdit::SetPlan {
                plan: PlanMeta {
                    id: "spring".into(),
                    name: "Spring".into(),
                    effective_from: Some(tuesday()),
                    extra: Default::default(),
                },
                through: None,
            },
        ],
    )
    .unwrap();
    assert_eq!(materialize(&net, tuesday()).unwrap().len(), 3);
    assert_eq!(
        materialize(&next, tuesday()).unwrap().len(),
        4,
        "the added trip materializes"
    );
    assert_eq!(next.plan.id, "spring", "the pick frame is stamped");
    assert!(validation_issues(&next).is_empty());

    // A document may be invalid mid-edit, so the edit applies and validation
    // names the break.
    let mut stranded = net.pattern_trips["10-weekday"].clone();
    stranded.trips.remove(0);
    let broken = apply_edits(
        &net,
        &[NetworkEdit::UpsertPatternTrips {
            id: "10-weekday".into(),
            pattern_trips: stranded,
        }],
    )
    .unwrap();
    assert!(
        validation_issues(&broken)
            .iter()
            .any(|i| matches!(i, transit_network::NetworkError::UnknownBlockTrip { trip, .. } if trip == "10-weekday@28800")),
        "the stranded block trip is reported"
    );
}

#[test]
fn a_retime_keeps_the_trip_and_its_runcut() {
    let net = network();
    let next = apply_edits(
        &net,
        &[NetworkEdit::RetimeTrip {
            trip: "10-weekday@28800".into(),
            to_secs: 29_100,
        }],
    )
    .unwrap();
    let (_, _, moved) = next.trip("10-weekday@28800").expect("same id");
    assert_eq!(moved.departs, Departs::At { start_secs: 29_100 });
    assert_eq!(next.blocks, net.blocks);
    assert!(
        validation_issues(&next).is_empty(),
        "{:?}",
        validation_issues(&next)
    );
    let late = apply_edits(
        &net,
        &[NetworkEdit::RetimeTrip {
            trip: "10-weekday@28800".into(),
            to_secs: 30_300,
        }],
    )
    .unwrap();
    assert!(!validation_issues(&late).is_empty());

    let refuse = |edit: NetworkEdit, needle: &str| {
        let err = apply_edits(&net, &[edit]).unwrap_err();
        assert!(err.reason.contains(needle), "{err}");
    };
    refuse(
        NetworkEdit::RetimeTrip {
            trip: "ghost".into(),
            to_secs: 2,
        },
        "unknown trip ghost",
    );
}

#[test]
fn trips_are_added_and_removed_by_id() {
    let net = network();
    let next = apply_edits(
        &net,
        &[NetworkEdit::AddTrip {
            pattern_trips: "10-weekday".into(),
            id: None,
            start_secs: 43_200,
        }],
    )
    .unwrap();
    let (_, _, added) = next.trip("10-weekday@43200").expect("the minted id");
    assert_eq!(added.times.len(), 3, "timed at every stop like its nearest trip");
    assert_eq!(added.run_secs(), Some(600));
    assert!(validation_issues(&next).is_empty());
    let refused = apply_edits(
        &net,
        &[NetworkEdit::AddTrip {
            pattern_trips: "10-weekday".into(),
            id: Some("10-weekday@28800".into()),
            start_secs: 1,
        }],
    )
    .unwrap_err();
    assert!(refused.reason.contains("already exists"), "{refused}");

    let next = apply_edits(
        &net,
        &[NetworkEdit::RemoveTrip {
            trip: "10-weekday@28800".into(),
        }],
    )
    .unwrap();
    assert!(next.trip("10-weekday@28800").is_none());
    assert_eq!(next.blocks["400"].trips.len(), 1);
    assert!(next.blocks["400"].layovers.is_empty());
    assert!(
        validation_issues(&next).is_empty(),
        "{:?}",
        validation_issues(&next)
    );
}
