//! A block cancel from a time on is one trip cancel for each of the block's
//! instances that day at or after the time (D-213). Nothing else changes.

use proptest::prelude::*;
use transit_date::Date;
use transit_dispatch::{cancel_block, day};
use transit_network::{
    Block, CalendarRule, DateRange, Departs, HeadwayBand, Network, Pattern, PatternStop,
    PatternTrips, Route, ServiceType, Stop, StopOffset, TimingProfile, Trip, TripRef, WeekdaySet,
};
use transit_sync::{EditRecord, EditStatus, TripCancel};

const BLOCK: &str = "b1";

fn friday() -> Date {
    Date::from_ymd_opt(2026, 10, 23).unwrap()
}

fn trip(id: &str, departs: Departs) -> Trip {
    Trip {
        id: id.into(),
        departs,
        times: [0, 600, 1200]
            .iter()
            .map(|&t| StopOffset {
                arrival_secs: Some(t),
                departure_secs: Some(t),
            })
            .collect(),
        ..Default::default()
    }
}

fn service(days: WeekdaySet) -> ServiceType {
    ServiceType {
        name: "s".into(),
        rule: CalendarRule {
            days,
            ranges: vec![DateRange {
                start: Date::from_ymd_opt(2026, 1, 1).unwrap(),
                end: Date::from_ymd_opt(2026, 12, 31).unwrap(),
                extra: Default::default(),
            }],
            exceptions: vec![],
            extra: Default::default(),
        },
        extra: Default::default(),
    }
}

fn pattern_trips(service_type: &str, trips: Vec<Trip>) -> PatternTrips {
    PatternTrips {
        pattern: "p10".into(),
        service_type: service_type.into(),
        trips,
        extra: Default::default(),
    }
}

/// Block b1 runs t0800, tfreq (two instances), and t0900 on weekdays,
/// tsat on Saturdays, and an overnight trip past midnight. t1100 is in no block.
fn network() -> Network {
    let mut net = Network {
        name: "Block cancel test".into(),
        ..Default::default()
    };
    for id in ["A", "B", "C"] {
        net.stops.insert(
            id.into(),
            Stop {
                name: id.into(),
                lat: 45.5,
                lon: -122.5,
                ..Default::default()
            },
        );
    }
    net.routes.insert(
        "10".into(),
        Route {
            name: "10".into(),
            mode: transit_network::Mode::Bus,
            ..Default::default()
        },
    );
    net.patterns.insert(
        "p10".into(),
        Pattern {
            route: "10".into(),
            name: "route 10".into(),
            stops: ["A", "B", "C"]
                .iter()
                .enumerate()
                .map(|(i, s)| PatternStop {
                    stop: (*s).into(),
                    timepoint: true,
                    distance_m: i as f64 * 1000.0,
                    ..Default::default()
                })
                .collect(),
            timing: vec![TimingProfile {
                start_secs: 0,
                end_secs: 172_800,
                at_timepoints: vec![0, 600, 1200],
                extra: Default::default(),
            }],
            ..Default::default()
        },
    );
    net.service_types
        .insert("WK".into(), service(WeekdaySet::weekdays()));
    net.service_types
        .insert("SA".into(), service(WeekdaySet { sat: true, ..Default::default() }));
    net.pattern_trips.insert(
        "wk".into(),
        pattern_trips(
            "WK",
            vec![
                trip("t0800", Departs::At { start_secs: 28_800 }),
                trip("t0900", Departs::At { start_secs: 32_400 }),
                trip(
                    "tfreq",
                    Departs::Every {
                        bands: vec![HeadwayBand {
                            start_secs: 36_000,
                            end_secs: 39_600,
                            headway_secs: 1_800,
                            extra: Default::default(),
                        }],
                        exact: true,
                    },
                ),
                trip("t1100", Departs::At { start_secs: 39_600 }),
                trip("tlate", Departs::At { start_secs: 88_200 }),
            ],
        ),
    );
    net.pattern_trips.insert(
        "sa".into(),
        pattern_trips("SA", vec![trip("tsat", Departs::At { start_secs: 30_000 })]),
    );
    net.blocks.insert(
        BLOCK.into(),
        Block {
            trips: ["t0800", "tsat", "t0900", "tfreq", "tlate"]
                .iter()
                .map(|t| TripRef {
                    trip: (*t).into(),
                    extra: Default::default(),
                })
                .collect(),
            layovers: vec![],
            extra: Default::default(),
        },
    );
    net
}

/// The block's instances on a Friday.
const FRIDAY: [(&str, u32); 5] = [
    ("t0800", 28_800),
    ("t0900", 32_400),
    ("tfreq", 36_000),
    ("tfreq", 37_800),
    ("tlate", 88_200),
];

fn held(id: &str, trip: &str, start: Option<u32>, on: Date, status: EditStatus) -> EditRecord {
    EditRecord {
        id: id.into(),
        diversion: None,
        cancel: Some(TripCancel {
            id: format!("c-{id}"),
            trip_id: trip.into(),
            start_secs: start,
            date: on,
            extra: Default::default(),
        }),
        status,
        rev: 3,
        updated_at: 5,
        extra: Default::default(),
    }
}

fn instances(net: &Network, records: &[EditRecord]) -> Vec<(String, u32)> {
    day(net, friday(), records)
        .unwrap()
        .trips
        .iter()
        .map(|t| (t.trip.clone(), t.start_secs))
        .collect()
}

fn any_held() -> impl Strategy<Value = Vec<EditRecord>> {
    let status = prop_oneof![
        Just(EditStatus::Draft),
        Just(EditStatus::Accepted),
        Just(EditStatus::Retired)
    ];
    proptest::collection::vec((0usize..5, any::<bool>(), any::<bool>(), status), 0..4).prop_map(
        |picks| {
            picks
                .into_iter()
                .enumerate()
                .map(|(n, (i, whole, other_day, status))| {
                    let (trip, start) = FRIDAY[i];
                    let on = if other_day {
                        Date::from_ymd_opt(2026, 10, 22).unwrap()
                    } else {
                        friday()
                    };
                    held(&format!("h{n}"), trip, (!whole).then_some(start), on, status)
                })
                .collect()
        },
    )
}

proptest! {
    #[test]
    fn it_takes_away_exactly_the_blocks_instances_from_the_time(
        from in prop_oneof![Just(28_800u32), Just(37_800), Just(88_200), Just(39_600), 0u32..100_000],
        prior in any_held(),
    ) {
        let net = network();
        let before = instances(&net, &prior);
        let wanted: Vec<(String, u32)> = before
            .iter()
            .filter(|(t, s)| !FRIDAY.iter().any(|(bt, bs)| bt == t && bs == s && *s >= from))
            .cloned()
            .collect();
        match cancel_block(&net, &prior, "r1", BLOCK, from, "2026-10-23", 99) {
            Ok(next) => {
                prop_assert!(wanted.len() < before.len(), "an answer takes something away");
                prop_assert_eq!(instances(&net, &next), wanted);
                prop_assert_eq!(&next[..prior.len()], &prior[..], "held records are kept");
                let added = &next[prior.len()..];
                prop_assert_eq!(added.len(), before.len() - instances(&net, &next).len());
                for r in added {
                    let c = r.cancel.as_ref().unwrap();
                    prop_assert_eq!(r.status, EditStatus::Draft);
                    prop_assert_eq!(r.rev, 1);
                    prop_assert_eq!(r.updated_at, 99);
                    prop_assert!(r.diversion.is_none());
                    prop_assert_eq!(c.date, friday());
                    let start = c.start_secs.expect("one instance each");
                    prop_assert!(start >= from);
                    prop_assert_eq!(&r.id, &format!("r1-{}-{start}", c.trip_id));
                }
            }
            Err(_) => prop_assert_eq!(wanted, before, "a refusal is a cancel that takes nothing away"),
        }
    }
}

#[test]
fn trips_outside_the_block_and_before_the_time_still_run() {
    let net = network();
    let next = cancel_block(&net, &[], "r1", BLOCK, 36_000, "2026-10-23", 1).unwrap();
    assert_eq!(
        instances(&net, &next),
        vec![
            ("t0800".to_string(), 28_800),
            ("t0900".to_string(), 32_400),
            ("t1100".to_string(), 39_600),
        ]
    );
    assert_eq!(next.len(), 3, "tfreq's two instances and tlate");
}

#[test]
fn a_saturday_cancels_only_saturday_trips() {
    let net = network();
    let next = cancel_block(&net, &[], "r1", BLOCK, 0, "2026-10-24", 1).unwrap();
    let ids: Vec<&str> = next.iter().map(|r| r.id.as_str()).collect();
    assert_eq!(ids, vec!["r1-tsat-30000"]);
}

#[test]
fn a_block_cancel_that_takes_nothing_away_is_refused() {
    let net = network();
    let sunday = "2026-10-25";
    assert!(cancel_block(&net, &[], "r1", BLOCK, 0, sunday, 1).is_err());
    assert!(cancel_block(&net, &[], "r1", BLOCK, 90_000, "2026-10-23", 1).is_err());
    assert!(cancel_block(&net, &[], "r1", "nope", 0, "2026-10-23", 1).is_err());
    assert!(cancel_block(&net, &[], "r1", BLOCK, 0, "10/23/2026", 1).is_err());
    let once = cancel_block(&net, &[], "r1", BLOCK, 0, "2026-10-23", 1).unwrap();
    assert!(
        cancel_block(&net, &once, "r2", BLOCK, 0, "2026-10-23", 2).is_err(),
        "the second time, every instance is already cancelled"
    );
}

#[test]
fn a_held_record_id_is_reproposed_and_keeps_its_domain_id() {
    let net = network();
    let mut prior = vec![held(
        "r1-t0900-32400",
        "t0900",
        Some(32_400),
        friday(),
        EditStatus::Retired,
    )];
    prior[0].cancel.as_mut().unwrap().id = "kept".into();
    let next = cancel_block(&net, &prior, "r1", BLOCK, 32_400, "2026-10-23", 7).unwrap();
    let r = next.iter().find(|r| r.id == "r1-t0900-32400").unwrap();
    assert_eq!(r.rev, 4);
    assert_eq!(r.status, EditStatus::Draft);
    assert_eq!(r.cancel.as_ref().unwrap().id, "kept");
}
