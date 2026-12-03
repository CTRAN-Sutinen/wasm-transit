//! Hand-computed examples for the network model, and one rejection test per
//! validation invariant. `prop_test.rs` generalizes them.

use transit_date::Date;
use transit_network::{
    validation_issues, Anchor, Block, CalendarException, CalendarRule, DateRange, DayState,
    Departs, HeadwayBand, Layover, Mode, Network, NetworkError, Pattern, PatternStop, PatternTrips,
    Route, ServiceType, StopOffset, TimingProfile, Trip, TripRef, WeekdaySet,
};

fn date(y: i32, m: u32, d: u32) -> Date {
    Date::from_ymd_opt(y, m, d).unwrap()
}

fn stop(id: &str, lat: f64, lon: f64) -> (String, transit_network::Stop) {
    use transit_network::Stop;
    (
        id.into(),
        Stop {
            name: format!("Stop {id}"),
            lat,
            lon,
            parent: None,
            transfer: false,
            ..Default::default()
        },
    )
}

fn at(t: u32) -> StopOffset {
    StopOffset {
        arrival_secs: Some(t),
        departure_secs: Some(t),
    }
}

fn trip(id: &str, start_secs: u32) -> Trip {
    Trip {
        id: id.into(),
        departs: Departs::At { start_secs },
        times: vec![at(0), StopOffset::default(), at(1200)],
        ..Default::default()
    }
}

fn trip_ref(id: &str) -> TripRef {
    TripRef {
        trip: id.into(),
        extra: Default::default(),
    }
}

pub(crate) fn valid_network() -> Network {
    let net = Network {
        name: "Test Transit".into(),
        plan: Default::default(),
        anchor: Anchor::NoonMinusTwelve,
        stops: [
            stop("A", 45.0, -122.7),
            stop("B", 45.01, -122.7),
            stop("C", 45.02, -122.7),
        ]
        .into_iter()
        .collect(),
        routes: [(
            "5".into(),
            Route {
                directions: Default::default(),
                name: "5-K Ave".into(),
                mode: Mode::Bus,
                color: None,
                ..Default::default()
            },
        )]
        .into_iter()
        .collect(),
        alignments: Default::default(),
        patterns: [(
            "5-inbound".into(),
            Pattern {
                direction: None,
                route: "5".into(),
                name: "5 inbound".into(),
                alignment: None,
                stops: vec![
                    PatternStop {
                        stop: "A".into(),
                        timepoint: true,
                        distance_m: 0.0,
                        ..Default::default()
                    },
                    PatternStop {
                        stop: "B".into(),
                        timepoint: false,
                        distance_m: 1000.0,
                        ..Default::default()
                    },
                    PatternStop {
                        stop: "C".into(),
                        timepoint: true,
                        distance_m: 2000.0,
                        ..Default::default()
                    },
                ],
                timing: vec![TimingProfile {
                    start_secs: 0,
                    end_secs: 30 * 3600,
                    at_timepoints: vec![0, 1200],
                    extra: Default::default(),
                }],
                extra: Default::default(),
            },
        )]
        .into_iter()
        .collect(),
        service_types: [(
            "weekday".into(),
            ServiceType {
                name: "Weekday".into(),
                rule: CalendarRule {
                    days: WeekdaySet::weekdays(),
                    ranges: vec![DateRange {
                        start: date(2026, 1, 1),
                        end: date(2026, 12, 31),
                        extra: Default::default(),
                    }],
                    exceptions: vec![],
                    extra: Default::default(),
                },
                extra: Default::default(),
            },
        )]
        .into_iter()
        .collect(),
        pattern_trips: [(
            "5-weekday".into(),
            PatternTrips {
                pattern: "5-inbound".into(),
                service_type: "weekday".into(),
                trips: vec![
                    trip("t0700", 7 * 3600),
                    trip("t0800", 8 * 3600),
                    trip("t2530", 25 * 3600 + 1800),
                ],
                extra: Default::default(),
            },
        )]
        .into_iter()
        .collect(),
        blocks: [(
            "b1".into(),
            Block {
                trips: vec![trip_ref("t0700"), trip_ref("t0800")],
                layovers: vec![Layover {
                    after_trip: 0,
                    secs: 1800,
                    at: Some("C".into()),
                    extra: Default::default(),
                }],
                extra: Default::default(),
            },
        )]
        .into_iter()
        .collect(),
        ..Default::default()
    };
    net.validate().expect("fixture must be valid");
    net
}

#[test]
fn fixture_validates_and_serializes_as_expected() {
    let net = valid_network();
    let json = serde_json::to_string(&net).unwrap();
    assert!(json.contains("\"anchor\":\"noon_minus_twelve\""), "{json}");
    assert!(json.contains("\"mode\":\"bus\""), "{json}");
    assert!(json.contains("\"kind\":\"at\""), "{json}");
    assert!(json.contains("\"start\":\"2026-01-01\""), "{json}");
    assert!(!json.contains("null"), "no nulls: {json}");

    let back: Network = serde_json::from_str(&json).unwrap();
    assert_eq!(back, net);
}

#[test]
fn serialization_is_canonical_regardless_of_insertion_order() {
    let a = valid_network();
    // Maps rebuilt in reverse insertion order must serialize to identical
    // bytes, so that the document hash is stable.
    let mut b = a.clone();
    b.stops = a
        .stops
        .iter()
        .rev()
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    b.patterns = a
        .patterns
        .iter()
        .rev()
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    b.blocks = a
        .blocks
        .iter()
        .rev()
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    assert_eq!(
        serde_json::to_string(&a).unwrap(),
        serde_json::to_string(&b).unwrap()
    );
}

#[test]
fn materializes_expected_stop_times_including_interpolation() {
    let net = valid_network();
    let friday = date(2026, 10, 23);
    let trips = transit_network::materialize(&net, friday).unwrap();

    assert_eq!(trips.len(), 3, "three trips");
    assert_eq!(trips[0].trip, "t0700");
    assert_eq!(trips[0].start_secs, 7 * 3600);
    assert_eq!(trips[0].stop_times[0].stop, "A");
    assert_eq!(trips[0].stop_times[0].departure_secs, 7 * 3600);
    // B is unscheduled: halfway (1000m of 2000m) into the 1200s run.
    assert_eq!(trips[0].stop_times[1].arrival_secs, 7 * 3600 + 600);
    assert_eq!(trips[0].stop_times[1].departure_secs, 7 * 3600 + 600);
    assert_eq!(trips[0].stop_times[2].arrival_secs, 7 * 3600 + 1200);
    assert_eq!(trips[2].start_secs, 25 * 3600 + 1800);
    assert_eq!(trips[2].stop_times[2].arrival_secs, 25 * 3600 + 1800 + 1200);
    assert!(trips.windows(2).all(|w| w[0].start_secs <= w[1].start_secs));

    let saturday = date(2026, 10, 24);
    assert!(transit_network::materialize(&net, saturday)
        .unwrap()
        .is_empty());
    let out_of_range = date(2027, 1, 1);
    assert!(transit_network::materialize(&net, out_of_range)
        .unwrap()
        .is_empty());
}

#[test]
fn calendar_rules_weekdays_ranges_and_exceptions() {
    let rule = CalendarRule {
        days: WeekdaySet::weekdays(),
        ranges: vec![DateRange {
            start: date(2026, 10, 1),
            end: date(2026, 10, 31),
            extra: Default::default(),
        }],
        exceptions: vec![
            CalendarException {
                date: date(2026, 10, 23),
                state: DayState::Removed,
                extra: Default::default(),
            },
            CalendarException {
                date: date(2026, 10, 25),
                state: DayState::Added,
                extra: Default::default(),
            },
        ],
        extra: Default::default(),
    };
    assert!(
        !rule.runs_on(date(2026, 10, 23)),
        "exception removes a Friday"
    );
    assert!(rule.runs_on(date(2026, 10, 22)), "regular Thursday");
    assert!(!rule.runs_on(date(2026, 10, 24)), "regular Saturday");
    assert!(rule.runs_on(date(2026, 10, 25)), "exception adds a Sunday");
    assert!(
        !rule.runs_on(date(2026, 11, 6)),
        "a Friday outside the range"
    );
}

fn first_issue(net: &Network) -> NetworkError {
    validation_issues(net).into_iter().next().unwrap()
}

fn defect<F>(mutate: F) -> NetworkError
where
    F: FnOnce(&mut Network),
{
    let mut net = valid_network();
    mutate(&mut net);
    first_issue(&net)
}

#[test]
fn rejects_broken_references() {
    assert!(matches!(
        defect(|n| n.stops.get_mut("A").unwrap().parent = Some("ghost".into())),
        NetworkError::UnknownParentStop { .. }
    ));
    assert!(matches!(
        defect(|n| n.patterns.get_mut("5-inbound").unwrap().stops[1].stop = "ghost".into()),
        NetworkError::UnknownStop { .. }
    ));
    assert!(matches!(
        defect(|n| n.patterns.get_mut("5-inbound").unwrap().route = "ghost".into()),
        NetworkError::UnknownRoute { .. }
    ));
    assert!(matches!(
        defect(|n| n.pattern_trips.get_mut("5-weekday").unwrap().pattern = "ghost".into()),
        NetworkError::UnknownPattern { .. }
    ));
    assert!(matches!(
        defect(|n| n.pattern_trips.get_mut("5-weekday").unwrap().service_type = "ghost".into()),
        NetworkError::UnknownServiceType { .. }
    ));
    assert!(matches!(
        defect(|n| n.blocks.get_mut("b1").unwrap().trips[0].trip = "ghost".into()),
        NetworkError::UnknownBlockTrip { .. }
    ));
    assert!(matches!(
        defect(|n| n.blocks.get_mut("b1").unwrap().layovers[0].at = Some("ghost".into())),
        NetworkError::UnknownLayoverStop { .. }
    ));
}

#[test]
fn rejects_broken_pattern_structure() {
    use NetworkError::*;
    assert!(matches!(
        defect(|n| {
            let only = n.patterns["5-inbound"].stops[0].clone();
            n.patterns.get_mut("5-inbound").unwrap().stops = vec![only];
        }),
        PatternTooShort { .. }
    ));
    assert!(matches!(
        defect(|n| {
            n.patterns.get_mut("5-inbound").unwrap().timing[0].end_secs = 0;
        }),
        EmptyTimingProfile { .. }
    ));
    assert!(matches!(
        defect(|n| {
            n.patterns.get_mut("5-inbound").unwrap().timing[0].at_timepoints = vec![0];
        }),
        TimepointCountMismatch { .. }
    ));
    assert!(matches!(
        defect(|n| {
            n.patterns.get_mut("5-inbound").unwrap().timing[0].at_timepoints = vec![1, 1200];
        }),
        FirstTimepointNotZero { .. }
    ));
    assert!(matches!(
        defect(|n| {
            n.patterns.get_mut("5-inbound").unwrap().timing[0].at_timepoints = vec![0, 900, 1200];
        }),
        TimepointCountMismatch { .. }
    ));
    assert!(matches!(
        defect(|n| {
            let p = n.patterns.get_mut("5-inbound").unwrap();
            p.stops[1].timepoint = true;
            p.timing[0].at_timepoints = vec![0, 1200, 900];
        }),
        NonMonotonicTimes { .. }
    ));
    assert!(matches!(
        defect(|n| {
            let p = n.patterns.get_mut("5-inbound").unwrap();
            p.timing.push(TimingProfile {
                start_secs: 1800,
                end_secs: 7200,
                at_timepoints: vec![0, 1200],
                extra: Default::default(),
            });
        }),
        OverlappingTimingProfiles { .. }
    ));
    assert!(matches!(
        defect(|n| {
            n.patterns.get_mut("5-inbound").unwrap().stops[1].distance_m = 3000.0;
        }),
        DecreasingDistances { .. }
    ));
}

#[test]
fn rejects_broken_service_structure() {
    use NetworkError::*;
    assert!(matches!(
        defect(|n| {
            n.pattern_trips.get_mut("5-weekday").unwrap().trips = vec![];
        }),
        EmptyPatternTrips { .. }
    ));
    let every = |bands: Vec<HeadwayBand>| {
        move |n: &mut Network| {
            n.blocks.clear();
            n.pattern_trips.get_mut("5-weekday").unwrap().trips[0].departs =
                Departs::Every { bands, exact: true };
        }
    };
    assert!(matches!(
        defect(every(vec![HeadwayBand {
            start_secs: 0,
            end_secs: 3600,
            headway_secs: 0,
            extra: Default::default()
        }])),
        ZeroHeadway { .. }
    ));
    assert!(matches!(
        defect(every(vec![HeadwayBand {
            start_secs: 3600,
            end_secs: 3600,
            headway_secs: 300,
            extra: Default::default()
        }])),
        EmptyHeadwayBand { .. }
    ));
    assert!(matches!(
        defect(every(vec![
            HeadwayBand {
                start_secs: 0,
                end_secs: 3600,
                headway_secs: 300,
                extra: Default::default()
            },
            HeadwayBand {
                start_secs: 1800,
                end_secs: 7200,
                headway_secs: 300,
                extra: Default::default()
            },
        ])),
        OverlappingHeadwayBands { .. }
    ));
    assert!(matches!(
        defect(|n| {
            n.service_types.get_mut("weekday").unwrap().rule.ranges[0].start = date(2027, 1, 1);
        }),
        BadDateRange { .. }
    ));
}

#[test]
fn rejects_broken_trips() {
    use NetworkError::*;
    let first = |f: fn(&mut Trip)| {
        move |n: &mut Network| f(&mut n.pattern_trips.get_mut("5-weekday").unwrap().trips[0])
    };
    assert!(matches!(
        defect(|n| {
            let copy = n.pattern_trips["5-weekday"].trips[2].clone();
            n.pattern_trips
                .get_mut("5-weekday")
                .unwrap()
                .trips
                .push(copy);
        }),
        DuplicateTripId { .. }
    ));
    assert!(matches!(
        defect(first(|t| {
            t.times.pop();
        })),
        TripTimesMismatch { .. }
    ));
    assert!(matches!(
        defect(first(|t| t.times[2].departure_secs = None)),
        TripEndpointUnscheduled { .. }
    ));
    assert!(matches!(
        defect(first(|t| t.times[0] = StopOffset::default())),
        TripEndpointUnscheduled { .. }
    ));
    assert!(matches!(
        defect(first(|t| t.times[0] = at(60))),
        FirstOffsetNotZero { .. }
    ));
    assert!(matches!(
        defect(first(|t| t.times[1] = at(1500))),
        TripTimesBackwards { .. }
    ));
    assert!(matches!(
        defect(|n| {
            let p = n.patterns.get_mut("5-inbound").unwrap();
            p.stops[1].timepoint = true;
            p.timing[0].at_timepoints = vec![0, 600, 1200];
        }),
        TimepointUnscheduled { index: 1, .. }
    ));
    let mut net = valid_network();
    net.patterns.get_mut("5-inbound").unwrap().timing.clear();
    assert!(net.validate().is_ok(), "{:?}", validation_issues(&net));
}

#[test]
fn rejects_broken_runcut() {
    use NetworkError::*;
    assert!(matches!(
        defect(|n| {
            n.blocks.get_mut("b1").unwrap().trips = vec![];
        }),
        EmptyBlock { .. }
    ));
    assert!(matches!(
        defect(|n| {
            let b = n.blocks.get_mut("b1").unwrap();
            b.trips.swap(0, 1);
        }),
        BlockOutOfOrder { .. }
    ));
    assert!(matches!(
        defect(|n| {
            n.blocks.get_mut("b1").unwrap().layovers[0].after_trip = 1;
        }),
        LayoverAfterLastTrip { .. }
    ));
    // The second trip departs before the first arrives (7:20).
    assert!(matches!(
        defect(|n| {
            n.pattern_trips.get_mut("5-weekday").unwrap().trips[1].departs = Departs::At {
                start_secs: 7 * 3600 + 60,
            };
        }),
        BlockInfeasible { .. }
    ));
    // The runcut and the published schedule would disagree.
    assert!(matches!(defect(|n| {
        n.blocks.get_mut("b1").unwrap().trips[1].trip = "t0900".into();
    }), UnknownBlockTrip { trip, .. } if trip == "t0900"));
    // The wait is under the 3 h recovery that the terminal's floor requires
    // (the only layover there).
    assert!(matches!(
        defect(|n| {
            n.blocks.get_mut("b1").unwrap().layovers[0].secs = 3 * 3600;
        }),
        LayoverInfeasible { .. }
    ));
    assert!(matches!(
        defect(|n| {
            n.blocks.insert(
                "b2".into(),
                Block {
                    trips: vec![trip_ref("t0800")],
                    layovers: vec![],
                    extra: Default::default(),
                },
            );
        }),
        DuplicateBlockTrip { .. }
    ));
    // A 10-minute headway on a 20-minute run cannot be one vehicle.
    assert!(matches!(
        defect(|n| {
            n.pattern_trips.get_mut("5-weekday").unwrap().trips[2].departs = Departs::Every {
                bands: vec![HeadwayBand {
                    start_secs: 10 * 3600,
                    end_secs: 11 * 3600,
                    headway_secs: 600,
                    extra: Default::default(),
                }],
                exact: true,
            };
            n.blocks
                .get_mut("b1")
                .unwrap()
                .trips
                .push(trip_ref("t2530"));
        }),
        BlockInfeasible { .. }
    ));
}

fn route_of_trip(net: &Network, trip: &str) -> String {
    let pt = net
        .pattern_trips
        .values()
        .find(|pt| pt.trips.iter().any(|t| t.id == trip))
        .unwrap();
    net.patterns[&pt.pattern].route.to_string()
}

#[test]
fn block_issues_name_the_route_and_the_trip_after_the_wait() {
    use NetworkError::*;
    let net = valid_network();
    let next = net.blocks["b1"].trips[1].trip.clone();
    let mut bad = valid_network();
    bad.pattern_trips.get_mut("5-weekday").unwrap().trips[1].departs = Departs::At {
        start_secs: 7 * 3600 + 60,
    };
    match first_issue(&bad) {
        BlockInfeasible { route, next: n, .. } => {
            assert_eq!(n, next);
            assert_eq!(route, route_of_trip(&net, &next));
        }
        other => panic!("expected BlockInfeasible, got {other:?}"),
    }

    let mut short = valid_network();
    short.blocks.get_mut("b1").unwrap().layovers[0].secs = 3 * 3600;
    match first_issue(&short) {
        LayoverInfeasible {
            next: n,
            start_secs,
            route,
            ..
        } => {
            assert_eq!(n, next);
            assert_eq!(route, route_of_trip(&net, &next));
            let starts: Vec<u32> = net.pattern_trips["5-weekday"]
                .trips
                .iter()
                .find(|t| t.id == next)
                .unwrap()
                .departs
                .instances();
            assert!(starts.contains(&start_secs), "{start_secs} not in {starts:?}");
        }
        other => panic!("expected LayoverInfeasible, got {other:?}"),
    }
}

/// A block is a block id plus a service day (GTFS). Trips of service types
/// that never share a day may overlap in time.
#[test]
fn a_block_runs_day_by_day() {
    let mut net = valid_network();
    net.service_types.insert(
        "saturday".into(),
        ServiceType {
            name: "Saturday".into(),
            rule: CalendarRule {
                days: WeekdaySet {
                    sat: true,
                    ..WeekdaySet::none()
                },
                ranges: net.service_types["weekday"].rule.ranges.clone(),
                exceptions: vec![],
                extra: Default::default(),
            },
            extra: Default::default(),
        },
    );
    net.pattern_trips.insert(
        "5-saturday".into(),
        PatternTrips {
            pattern: "5-inbound".into(),
            service_type: "saturday".into(),
            trips: vec![trip("s0700", 7 * 3600)],
            extra: Default::default(),
        },
    );
    net.blocks
        .get_mut("b1")
        .unwrap()
        .trips
        .push(trip_ref("s0700"));
    assert!(net.validate().is_ok(), "{:?}", validation_issues(&net));

    net.service_types
        .get_mut("saturday")
        .unwrap()
        .rule
        .exceptions
        .push(CalendarException {
            date: date(2026, 10, 23),
            state: DayState::Added,
            extra: Default::default(),
        });
    assert!(!validation_issues(&net).is_empty());
}

#[test]
fn materialization_is_total_on_invalid_networks() {
    // The wasm module must never trap on a document that failed validation.
    let mut net = valid_network();
    net.pattern_trips.get_mut("5-weekday").unwrap().trips[0]
        .times
        .pop();
    assert!(transit_network::materialize(&net, date(2026, 10, 23)).is_err());

    let mut net = valid_network();
    net.pattern_trips.get_mut("5-weekday").unwrap().service_type = "ghost".into();
    assert!(matches!(
        transit_network::materialize(&net, date(2026, 10, 23)),
        Err(NetworkError::UnknownServiceType { .. })
    ));

    let mut net = valid_network();
    net.blocks.insert(
        "b".into(),
        Block {
            trips: vec![trip_ref("ghost")],
            layovers: vec![],
            extra: Default::default(),
        },
    );
    assert!(transit_network::validation_issues(&net)
        .iter()
        .any(|e| matches!(e, NetworkError::UnknownBlockTrip { .. })));
}

#[test]
fn transfer_point_requires_two_routes_across_its_walking_group() {
    // A transfer flag on a stop whose group one route serves is meaningless.
    let mut net = valid_network();
    net.stops.get_mut("B").unwrap().transfer = true;
    assert!(matches!(
        net.validate(),
        Err(NetworkError::TransferPointWithoutConnections { stop }) if stop == "B"
    ));

    // A sibling stop under B's parent station makes the flag meaningful. The
    // walking group is the unit, not the pin.
    let mut net = valid_network();
    net.stops.insert(
        "STN".into(),
        transit_network::Stop {
            name: "Transfer Center".into(),
            lat: 45.01,
            lon: -122.701,
            parent: None,
            transfer: false,
            ..Default::default()
        },
    );
    let b2 = transit_network::Stop {
        name: "Stop B across the street".into(),
        lat: 45.0101,
        lon: -122.701,
        parent: Some("STN".into()),
        transfer: false,
        ..Default::default()
    };
    net.stops.insert("B2".into(), b2.clone());
    let mut b = net.stops.get_mut("B").unwrap();
    b.parent = Some("STN".into());
    b.transfer = true;
    net.routes.insert(
        "7".into(),
        Route {
            directions: Default::default(),
            name: "7-L St".into(),
            mode: Mode::Bus,
            color: None,
            ..Default::default()
        },
    );
    net.patterns.insert(
        "7-inbound".into(),
        Pattern {
            direction: None,
            route: "7".into(),
            name: "7 inbound".into(),
            alignment: None,
            stops: vec![
                PatternStop {
                    stop: "B2".into(),
                    timepoint: true,
                    distance_m: 0.0,
                    ..Default::default()
                },
                PatternStop {
                    stop: "A".into(),
                    timepoint: true,
                    distance_m: 900.0,
                    ..Default::default()
                },
            ],
            timing: vec![TimingProfile {
                start_secs: 0,
                end_secs: 30 * 3600,
                at_timepoints: vec![0, 600],
                extra: Default::default(),
            }],
            extra: Default::default(),
        },
    );
    assert!(
        net.validate().is_ok(),
        "two routes across the walking group compose: {:?}",
        validation_issues(&net)
    );

    let group = transit_network::walking_group(&net, "B");
    assert_eq!(
        group.len(),
        3,
        "walking group: {:?}",
        group.keys().collect::<Vec<_>>()
    );
    let index = transit_network::stop_route_index(&net);
    let meeting = transit_network::routes_meeting_at(&net, &index, "B");
    assert!(
        meeting.contains("5") && meeting.contains("7"),
        "{meeting:?}"
    );
}

#[test]
fn warnings_name_what_validity_lets_through() {
    use transit_network::{validation_warnings, NetworkWarning};
    let net = valid_network();
    assert!(net.validate().is_ok(), "warnings never invalidate");
    assert_eq!(
        validation_warnings(&net),
        vec![NetworkWarning::UnassignedTrips {
            pattern_trips: "5-weekday".into(),
            trips: 1
        }]
    );
    let mut no_blocks = net.clone();
    no_blocks.blocks.clear();
    assert!(validation_warnings(&no_blocks).is_empty());

    // A pick effective after its calendars end governs a period with no
    // service.
    let mut pick = no_blocks.clone();
    pick.plan = transit_network::PlanMeta {
        id: "spring".into(),
        name: "Spring".into(),
        effective_from: Some(date(2030, 1, 7)),
        extra: Default::default(),
    };
    assert_eq!(
        validation_warnings(&pick),
        vec![NetworkWarning::NoServiceInPlanPeriod {
            plan_name: "Spring".into(),
            effective_from: "2030-01-07".into()
        }]
    );
    pick.plan.effective_from = net.service_types["weekday"]
        .rule
        .ranges
        .first()
        .map(|r| r.start);
    assert!(
        validation_warnings(&pick).is_empty(),
        "{:?}",
        validation_warnings(&pick)
    );
}

/// Every other warning publishes, and issues never do.
#[test]
fn a_pick_with_no_service_in_its_period_is_refused_publication() {
    use transit_network::{publish_refusals, validation_warnings, NetworkWarning};
    let net = valid_network();
    assert!(!validation_warnings(&net).is_empty());
    assert!(
        publish_refusals(&net).is_empty(),
        "warnings other than no-service never refuse"
    );

    let mut pick = net.clone();
    pick.blocks.clear();
    pick.plan = transit_network::PlanMeta {
        id: "spring".into(),
        name: "Spring".into(),
        effective_from: Some(date(2030, 1, 7)),
        extra: Default::default(),
    };
    assert_eq!(
        publish_refusals(&pick),
        vec![NetworkWarning::NoServiceInPlanPeriod {
            plan_name: "Spring".into(),
            effective_from: "2030-01-07".into()
        }]
    );
    pick.plan.effective_from = net.service_types["weekday"]
        .rule
        .ranges
        .first()
        .map(|r| r.start);
    assert!(publish_refusals(&pick).is_empty());
}
