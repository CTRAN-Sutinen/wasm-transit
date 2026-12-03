//! Stop times between timepoints follow stop distance (cap-author/OPS.md,
//! "Trips"): the visit takes the time its distance gives between its two
//! timepoints, floored to the minute and never below the earlier one. Trip
//! times are offsets from the trip's start, so the minute is the offset's.
//! Expected times are recomputed here in whole meters and seconds.

use proptest::prelude::*;
use transit_date::Date;
use transit_network::{
    apply_edits, materialize_service, CalendarRule, DateRange, Departs, HeadwayBand, Mode,
    Network, NetworkEdit, Pattern, PatternStop, PatternTrips, Route, ServiceType, Stop,
    StopOffset, Trip, WeekdaySet,
};

fn network(stops: &[(f64, bool)], trips: Vec<Trip>) -> Network {
    let mut net = Network {
        name: "Generated".into(),
        ..Default::default()
    };
    net.routes.insert(
        "r0".into(),
        Route {
            mode: Mode::Bus,
            ..Default::default()
        },
    );
    for i in 0..stops.len() {
        net.stops.insert(
            format!("s{i}"),
            Stop {
                name: format!("Stop {i}"),
                lat: 45.5 + i as f64 * 0.01,
                lon: -122.6,
                ..Default::default()
            },
        );
    }
    net.patterns.insert(
        "p0".into(),
        Pattern {
            route: "r0".into(),
            name: "Pattern 0".into(),
            stops: stops
                .iter()
                .enumerate()
                .map(|(i, &(distance_m, timepoint))| PatternStop {
                    stop: format!("s{i}"),
                    timepoint,
                    distance_m,
                    ..Default::default()
                })
                .collect(),
            ..Default::default()
        },
    );
    let range = DateRange {
        start: Date::from_ymd_opt(2026, 1, 1).unwrap(),
        end: Date::from_ymd_opt(2026, 12, 31).unwrap(),
        extra: Default::default(),
    };
    net.service_types.insert(
        "wk".into(),
        ServiceType {
            name: "wk".into(),
            rule: CalendarRule {
                days: WeekdaySet::weekdays(),
                ranges: vec![range],
                exceptions: vec![],
                extra: Default::default(),
            },
            extra: Default::default(),
        },
    );
    net.pattern_trips.insert(
        "wk:p0".into(),
        PatternTrips {
            pattern: "p0".into(),
            service_type: "wk".into(),
            trips,
            extra: Default::default(),
        },
    );
    net
}

fn at(start_secs: u32, times: Vec<(Option<u32>, Option<u32>)>, id: &str) -> Trip {
    Trip {
        id: id.into(),
        departs: Departs::At { start_secs },
        times: times
            .into_iter()
            .map(|(arrival_secs, departure_secs)| StopOffset {
                arrival_secs,
                departure_secs,
            })
            .collect(),
        ..Default::default()
    }
}

fn interpolate(net: &Network, pattern: &str, round_secs: Option<u32>) -> Result<Network, String> {
    apply_edits(
        net,
        &[NetworkEdit::InterpolateStopTimes {
            pattern: pattern.into(),
            round_secs,
        }],
    )
    .map_err(|e| e.reason)
}

fn trips(net: &Network) -> Vec<&Trip> {
    net.pattern_trips
        .values()
        .flat_map(|pt| pt.trips.iter())
        .collect()
}

/// The time a visit carries: its arrival, or its departure when it has none.
fn time(o: &StopOffset) -> u32 {
    o.arrival_secs.or(o.departure_secs).expect("scheduled")
}

#[derive(Clone, Debug)]
struct Spec {
    /// Meters between consecutive stops, so distances strictly increase.
    steps: Vec<u32>,
    /// Interior timepoint flags. The first and last stops are timepoints.
    flags: Vec<bool>,
    trips: Vec<TripSpec>,
}

#[derive(Clone, Debug)]
struct TripSpec {
    start: u32,
    frequency: bool,
    /// Minutes of running time to each stop after the first.
    legs: Vec<u32>,
    /// Per stop: which times are scheduled (0 both, 1 arrival, 2 departure,
    /// 3 neither), a stray time, and a dwell.
    rows: Vec<(u8, u32, u32)>,
}

fn trip_spec(n: usize) -> impl Strategy<Value = TripSpec> {
    (
        5u32 * 3600..10 * 3600,
        any::<bool>(),
        proptest::collection::vec(0u32..=15, n - 1),
        proptest::collection::vec((0u8..4, 0u32..20_000, 0u32..180), n),
    )
        .prop_map(|(start, frequency, legs, rows)| TripSpec {
            start,
            frequency,
            legs,
            rows,
        })
}

fn spec() -> impl Strategy<Value = Spec> {
    (3usize..=6).prop_flat_map(|n| {
        (
            proptest::collection::vec(1u32..=900, n - 1),
            proptest::collection::vec(any::<bool>(), n),
            proptest::collection::vec(trip_spec(n), 0..=4),
        )
            .prop_map(|(steps, flags, trips)| Spec {
                steps,
                flags,
                trips,
            })
    })
}

fn build(spec: &Spec) -> Network {
    let n = spec.flags.len();
    let mut distance = 0.0;
    let stops: Vec<(f64, bool)> = (0..n)
        .map(|i| {
            if i > 0 {
                distance += spec.steps[i - 1] as f64;
            }
            (distance, i == 0 || i == n - 1 || spec.flags[i])
        })
        .collect();
    let trips = spec
        .trips
        .iter()
        .enumerate()
        .map(|(k, t)| {
            let mut cum = 0;
            let times: Vec<(Option<u32>, Option<u32>)> = (0..n)
                .map(|i| {
                    if i > 0 {
                        cum += t.legs[i - 1] * 60;
                    }
                    let (kind, stray, dwell) = t.rows[i];
                    if stops[i].1 {
                        (Some(cum), Some(cum))
                    } else {
                        match kind {
                            0 => (Some(stray), Some(stray + dwell)),
                            1 => (Some(stray), None),
                            2 => (None, Some(stray)),
                            _ => (None, None),
                        }
                    }
                })
                .collect();
            let id = format!("t{k}");
            if t.frequency {
                Trip {
                    id,
                    departs: Departs::Every {
                        bands: vec![HeadwayBand {
                            start_secs: t.start,
                            end_secs: t.start + 3600,
                            headway_secs: 600,
                            extra: Default::default(),
                        }],
                        exact: false,
                    },
                    times: times
                        .into_iter()
                        .map(|(arrival_secs, departure_secs)| StopOffset {
                            arrival_secs,
                            departure_secs,
                        })
                        .collect(),
                    ..Default::default()
                }
            } else {
                at(t.start, times, &id)
            }
        })
        .collect();
    network(&stops, trips)
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(256))]

    /// A timepoint keeps its time on every trip.
    #[test]
    fn timepoint_times_do_not_change(spec in spec()) {
        let net = build(&spec);
        let next = interpolate(&net, "p0", None).expect("the edit applies");
        let pattern = &net.patterns["p0"];
        for (before, after) in trips(&net).into_iter().zip(trips(&next)) {
            for i in pattern.timepoint_positions() {
                prop_assert_eq!(&after.times[i], &before.times[i], "{}: timepoint {}", before.id, i);
            }
        }
    }

    /// A re-timed visit lies between its two timepoints, and the times along
    /// a trip never decrease.
    #[test]
    fn visits_fall_between_timepoints_and_run_forward(spec in spec()) {
        let net = build(&spec);
        let next = interpolate(&net, "p0", None).expect("the edit applies");
        let tps = net.patterns["p0"].timepoint_positions();
        for (before, after) in trips(&net).into_iter().zip(trips(&next)) {
            for pair in tps.windows(2) {
                let (a, b) = (pair[0], pair[1]);
                let lo = before.times[a].departure_secs.expect("timepoint");
                let hi = before.times[b].arrival_secs.expect("timepoint");
                for i in a + 1..b {
                    let t = time(&after.times[i]);
                    prop_assert!(lo <= t && t <= hi, "{}: stop {} at {} outside {}..={}", before.id, i, t, lo, hi);
                }
            }
            let seq: Vec<u32> = after.times.iter().map(time).collect();
            prop_assert!(seq.windows(2).all(|w| w[0] <= w[1]), "{}: runs forward {:?}", before.id, seq);
        }
    }

    /// Each re-timed visit takes the time that its distance gives, floored to
    /// the minute, computed in whole meters and seconds.
    #[test]
    fn visits_take_the_distance_time_floored_to_the_minute(spec in spec()) {
        let net = build(&spec);
        let next = interpolate(&net, "p0", None).expect("the edit applies");
        let pattern = &net.patterns["p0"];
        let tps = pattern.timepoint_positions();
        for (before, after) in trips(&net).into_iter().zip(trips(&next)) {
            for pair in tps.windows(2) {
                let (a, b) = (pair[0], pair[1]);
                let lo = before.times[a].departure_secs.expect("timepoint");
                let hi = before.times[b].arrival_secs.expect("timepoint");
                let (da, db) = (pattern.stops[a].distance_m as u64, pattern.stops[b].distance_m as u64);
                for i in a + 1..b {
                    let di = pattern.stops[i].distance_m as u64;
                    let raw = lo as u64 + (hi - lo) as u64 * (di - da) / (db - da);
                    let expected = ((raw / 60) * 60).max(lo as u64) as u32;
                    prop_assert_eq!(time(&after.times[i]), expected, "{}: stop {}", before.id, i);
                    prop_assert_eq!(expected % 60, 0);
                }
            }
        }
    }

    /// Applying the edit again changes nothing.
    #[test]
    fn applying_twice_is_applying_once(spec in spec()) {
        let net = build(&spec);
        let once = interpolate(&net, "p0", None).expect("the edit applies");
        let twice = interpolate(&once, "p0", None).expect("the edit applies");
        prop_assert_eq!(&twice.pattern_trips, &once.pattern_trips);
    }

    /// A dwell at a re-timed visit keeps its length, and a one-sided time
    /// keeps its side.
    #[test]
    fn dwells_and_sides_are_kept(spec in spec()) {
        let net = build(&spec);
        let next = interpolate(&net, "p0", None).expect("the edit applies");
        for (before, after) in trips(&net).into_iter().zip(trips(&next)) {
            for (b, a) in before.times.iter().zip(&after.times) {
                match (b.arrival_secs, b.departure_secs) {
                    (Some(x), Some(y)) => {
                        prop_assert_eq!(a.departure_secs.unwrap() - a.arrival_secs.unwrap(), y - x);
                    }
                    (Some(_), None) => prop_assert!(a.arrival_secs.is_some() && a.departure_secs.is_none()),
                    (None, Some(_)) => prop_assert!(a.arrival_secs.is_none() && a.departure_secs.is_some()),
                    (None, None) => prop_assert_eq!(a.arrival_secs, a.departure_secs),
                }
            }
        }
    }
}

/// Timepoints at 0 m and 1000 m, 08:00:00 and 08:10:00: the stop at 250 m is
/// 08:02:30 and floors to 08:02:00, and the stop at 990 m is 08:09:54 and
/// floors to 08:09:00.
#[test]
fn a_stop_between_timepoints_floors_to_the_minute() {
    let net = network(
        &[(0.0, true), (250.0, false), (990.0, false), (1000.0, true)],
        vec![at(
            8 * 3600,
            vec![
                (Some(0), Some(0)),
                (None, None),
                (None, None),
                (Some(600), Some(600)),
            ],
            "t0",
        )],
    );
    let next = interpolate(&net, "p0", None).expect("the edit applies");
    let times = &next.pattern_trips["wk:p0"].trips[0].times;
    assert_eq!(times[1], StopOffset { arrival_secs: Some(120), departure_secs: Some(120) });
    assert_eq!(times[2], StopOffset { arrival_secs: Some(540), departure_secs: Some(540) });
    let served = materialize_service(&next, "wk:p0").expect("materializes");
    assert_eq!(served[0].stop_times[1].arrival_secs, 8 * 3600 + 120);
    assert_eq!(served[0].stop_times[2].arrival_secs, 8 * 3600 + 540);
}

#[test]
fn zero_round_keeps_the_seconds() {
    let net = network(
        &[(0.0, true), (250.0, false), (1000.0, true)],
        vec![at(
            8 * 3600,
            vec![(Some(0), Some(0)), (None, None), (Some(600), Some(600))],
            "t0",
        )],
    );
    let next = interpolate(&net, "p0", Some(0)).expect("the edit applies");
    assert_eq!(
        next.pattern_trips["wk:p0"].trips[0].times[1],
        StopOffset { arrival_secs: Some(150), departure_secs: Some(150) }
    );
}

#[test]
fn an_unknown_pattern_is_refused() {
    let net = network(&[(0.0, true), (1000.0, true)], vec![]);
    let reason = interpolate(&net, "nope", None).expect_err("refused");
    assert!(reason.contains("nope"), "{reason}");
}

#[test]
fn equal_distances_with_a_stop_between_are_refused() {
    let net = network(
        &[(0.0, true), (500.0, true), (500.0, false), (500.0, true)],
        vec![at(
            8 * 3600,
            vec![
                (Some(0), Some(0)),
                (Some(300), Some(300)),
                (None, None),
                (Some(600), Some(600)),
            ],
            "t0",
        )],
    );
    let reason = interpolate(&net, "p0", None).expect_err("refused");
    assert!(reason.contains("p0") && reason.contains("s2"), "{reason}");
}

#[test]
fn a_missing_distance_is_refused() {
    let net = network(
        &[(0.0, true), (f64::NAN, false), (1000.0, true)],
        vec![at(
            8 * 3600,
            vec![(Some(0), Some(0)), (None, None), (Some(600), Some(600))],
            "t0",
        )],
    );
    let reason = interpolate(&net, "p0", None).expect_err("refused");
    assert!(reason.contains("p0") && reason.contains("s1"), "{reason}");
}
