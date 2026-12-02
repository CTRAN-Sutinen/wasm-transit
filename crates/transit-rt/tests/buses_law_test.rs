//! A route's buses and one bus's trip (cap-rt/OPS.md `route_buses` and
//! `bus_trip`). The feeds are generated as C-TRAN's are: an update drops the
//! stops that its bus passed, and a position names no stop.

use proptest::prelude::*;
use transit_codec::Boundary;
use transit_live::{classify, LiveStatus, OnTimeWindow};
use transit_network::{
    trip_instance, Block, CalendarRule, DateRange, Departs, Mode, Network, Pattern, PatternStop,
    PatternTrips, Route, ServiceType, Stop, StopOffset, Trip, TripRef, WeekdaySet,
};
use transit_rt::{
    bus_trip, live_day, route_buses, Moment, RtOverview, StopUpdateView, TripUpdateView,
    VehicleView,
};

const DATE: &str = "2026-12-02";
const N_STOPS: usize = 6;

#[derive(Clone, Debug)]
struct GenTrip {
    route: usize,
    start: u32,
    /// The update: the first stop it names, its delay at each, which it skips.
    update: Option<(usize, Vec<i32>, Vec<bool>)>,
    /// A bus reports on it, and names a stop (an index) or not.
    bus: Option<Option<usize>>,
    block: Option<u8>,
}

fn gen_trip() -> impl Strategy<Value = GenTrip> {
    (
        0usize..2,
        (6u32 * 60..10 * 60).prop_map(|m| m * 60),
        proptest::option::of((
            0usize..N_STOPS,
            proptest::collection::vec(-120i32..900, N_STOPS),
            proptest::collection::vec(prop::bool::weighted(0.15), N_STOPS),
        )),
        proptest::option::of(proptest::option::of(0usize..N_STOPS)),
        proptest::option::of(0u8..2),
    )
        .prop_map(|(route, start, update, bus, block)| GenTrip {
            route,
            start,
            update,
            bus,
            block,
        })
}

fn spec() -> impl Strategy<Value = (Vec<GenTrip>, u32)> {
    (
        proptest::collection::vec(gen_trip(), 1..=6),
        (6u32 * 60..11 * 60).prop_map(|m| m * 60),
    )
}

const LEG: u32 = 300;

fn network(trips: &[GenTrip]) -> Network {
    let mut net = Network {
        name: "Generated".into(),
        ..Default::default()
    };
    for i in 0..N_STOPS {
        net.stops.insert(
            format!("s{i}"),
            Stop {
                name: format!("Stop {i}"),
                lat: 45.5,
                lon: -122.6 + i as f64 * 0.01,
                ..Default::default()
            },
        );
    }
    for r in ["r0", "r1"] {
        net.routes.insert(
            r.into(),
            Route {
                name: r.to_uppercase(),
                mode: Mode::Bus,
                ..Default::default()
            },
        );
        net.patterns.insert(
            format!("p{r}"),
            Pattern {
                route: r.into(),
                name: r.into(),
                stops: (0..N_STOPS)
                    .map(|k| PatternStop {
                        stop: format!("s{k}"),
                        timepoint: true,
                        distance_m: k as f64 * 300.0,
                        ..Default::default()
                    })
                    .collect(),
                ..Default::default()
            },
        );
    }
    net.service_types.insert(
        "wk".into(),
        ServiceType {
            name: "Weekday".into(),
            rule: CalendarRule {
                days: WeekdaySet::weekdays(),
                ranges: vec![DateRange {
                    start: transit_date::Date::from_ymd_opt(2026, 1, 1).unwrap(),
                    end: transit_date::Date::from_ymd_opt(2026, 12, 31).unwrap(),
                    extra: Default::default(),
                }],
                exceptions: vec![],
                extra: Default::default(),
            },
            extra: Default::default(),
        },
    );
    for r in 0..2 {
        net.pattern_trips.insert(
            format!("wk:r{r}"),
            PatternTrips {
                pattern: format!("pr{r}"),
                service_type: "wk".into(),
                trips: trips
                    .iter()
                    .enumerate()
                    .filter(|(_, t)| t.route == r)
                    .map(|(i, t)| Trip {
                        id: format!("t{i}"),
                        departs: Departs::At {
                            start_secs: t.start,
                        },
                        times: (0..N_STOPS as u32)
                            .map(|k| StopOffset {
                                arrival_secs: Some(k * LEG),
                                departure_secs: Some(k * LEG),
                            })
                            .collect(),
                        ..Default::default()
                    })
                    .collect(),
                extra: Default::default(),
            },
        );
    }
    for b in 0..2u8 {
        let members: Vec<TripRef> = trips
            .iter()
            .enumerate()
            .filter(|(_, t)| t.block == Some(b))
            .map(|(i, _)| TripRef {
                trip: format!("t{i}").into(),
                extra: Default::default(),
            })
            .collect();
        if !members.is_empty() {
            net.blocks.insert(
                format!("b{b}"),
                Block {
                    trips: members,
                    layovers: vec![],
                    extra: Default::default(),
                },
            );
        }
    }
    net
}

fn feed(trips: &[GenTrip]) -> RtOverview {
    let mut rt = RtOverview {
        gtfs_realtime_version: None,
        timestamp: None,
        entities: 0,
        trip_updates: 0,
        vehicles: 0,
        alerts: 0,
        trips: vec![],
        vehicle_positions: vec![],
        service_alerts: vec![],
    };
    for (i, t) in trips.iter().enumerate() {
        if let Some((first, delays, skips)) = &t.update {
            rt.trips.push(TripUpdateView {
                trip_id: Some(format!("t{i}")),
                route_id: None,
                start_time: None,
                start_date: None,
                canceled: false,
                stop_updates: (*first..N_STOPS)
                    .map(|k| StopUpdateView {
                        stop_id: Some(format!("s{k}")),
                        stop_sequence: Some(k as u32 + 1),
                        arrival_delay: Some(delays[k]),
                        departure_delay: Some(delays[k]),
                        skipped: skips[k],
                    })
                    .collect(),
            });
        }
        if let Some(stop) = t.bus {
            rt.vehicle_positions.push(VehicleView {
                entity_id: format!("v{i}"),
                trip_id: Some(format!("t{i}")),
                start_time: None,
                start_date: None,
                route_id: None,
                lat: 45.5,
                lon: -122.6,
                bearing: None,
                stop_id: stop.map(|k| format!("s{k}")),
                vehicle_id: Some(format!("v{i}")),
                label: None,
            });
        }
    }
    rt
}

fn at(now: u32) -> Moment<'static> {
    Moment {
        date: DATE,
        now_secs: now,
        previous: None,
    }
}

proptest! {
    #[test]
    fn a_routes_buses_and_their_trips_agree((trips, now) in spec()) {
        let net = network(&trips);
        let rt = feed(&trips);
        let window = OnTimeWindow::default();
        let live = live_day(&net, &Boundary::default(), Some(&rt), None, None, window);
        for r in 0..2 {
            let route = format!("r{r}");
            let rows = route_buses(&net, &live, &route, at(now));

            // Every bus on the route, once; no bus of another route.
            for v in &live.vehicles {
                let on_route = v.route.as_deref() == Some(route.as_str());
                let rows_of = rows.iter().filter(|b| b.key == v.key).count();
                prop_assert_eq!(rows_of, usize::from(on_route), "bus {}", v.key);
            }
            // Every late trip of the route is a row, so the list agrees with
            // the route's late count.
            for t in live.trips.iter().filter(|t| {
                t.route.as_deref() == Some(route.as_str())
                    && matches!(t.status, LiveStatus::Late | LiveStatus::VeryLate)
            }) {
                prop_assert!(
                    rows.iter().any(|b| b.trip.as_deref() == Some(t.trip.as_str())
                        && b.start_secs == Some(t.start_secs)),
                    "late trip {} has a row", t.trip
                );
            }
            // Latest first, no prediction last.
            for w in rows.windows(2) {
                let rank = |d: Option<i32>| d.map_or(i64::MIN, i64::from);
                prop_assert!(rank(w[0].delay_secs) >= rank(w[1].delay_secs));
            }

            for b in &rows {
                prop_assert_eq!(b.status, classify(b.delay_secs, &window));
                let (Some(trip), Some(start)) = (b.trip.as_deref(), b.start_secs) else {
                    continue;
                };
                let i: usize = trip[1..].parse().unwrap();
                let g = &trips[i];
                let instance = trip_instance(&net, trip, start).unwrap();
                let one = bus_trip(&net, Some(&live), trip, start, DATE, at(now)).unwrap();

                // The row and the trip name the same next stop and delay.
                prop_assert_eq!(&b.next, &one.next);
                prop_assert_eq!(b.delay_secs, one.delay_secs);
                // The trip lists every scheduled visit, in order.
                prop_assert_eq!(one.stops.len(), instance.stop_times.len());
                for (s, v) in one.stops.iter().zip(&instance.stop_times) {
                    prop_assert_eq!(&s.stop.id, &v.stop);
                    prop_assert_eq!(s.scheduled_departure, v.departure_secs);
                }

                let skipped = |k: usize| g.update.as_ref().is_some_and(|(f, _, s)| k >= *f && s[k]);
                let delay = |k: usize| g.update.as_ref().filter(|(f, _, _)| k >= *f).map(|(_, d, _)| d[k]);
                let expected = |k: usize| {
                    let s = instance.stop_times[k].departure_secs;
                    delay(k).map_or(s, |d| (s as i64 + d as i64).max(0) as u32)
                };
                let first = g.update.as_ref().map_or(0, |(f, _, _)| *f);
                let open = |k: usize| !skipped(k) && expected(k) >= now;
                let named = g.bus.flatten().filter(|&k| open(k));
                let want = named.or_else(|| (first..N_STOPS).find(|&k| open(k)));

                prop_assert_eq!(one.next.as_ref().map(|n| n.index as usize), want);
                if let Some(n) = &one.next {
                    let k = n.index as usize;
                    prop_assert!(!one.stops[k].skipped, "the next stop is never skipped");
                    prop_assert!(n.expected_secs >= now, "the next stop has not left");
                    prop_assert_eq!(n.expected_secs, expected(k));
                    prop_assert_eq!(b.delay_secs, delay(k));
                    prop_assert_eq!(n.stop.name.clone(), Some(format!("Stop {k}")));
                }
                // Expected times only where the update predicts.
                for (k, s) in one.stops.iter().enumerate() {
                    let predicted = g.update.is_some() && k >= first;
                    prop_assert_eq!(s.expected_secs.is_some(), predicted && !skipped(k));
                }
            }
        }
    }

    #[test]
    fn without_live_data_a_trip_is_its_schedule((trips, now) in spec()) {
        let net = network(&trips);
        for (i, g) in trips.iter().enumerate() {
            let trip = format!("t{i}");
            let one = bus_trip(&net, None, &trip, g.start, DATE, at(now)).unwrap();
            prop_assert_eq!(one.status, LiveStatus::NoPrediction);
            prop_assert!(one.vehicle.is_none());
            prop_assert!(one.stops.iter().all(|s| s.expected_secs.is_none() && !s.skipped));
            let want = (0..N_STOPS).find(|&k| g.start + k as u32 * LEG >= now);
            prop_assert_eq!(one.next.map(|n| n.index as usize), want);
        }
    }
}

#[test]
fn after_midnight_a_trip_of_the_day_before_counts_from_its_own_anchor() {
    let trips = vec![GenTrip {
        route: 0,
        start: 25 * 3600,
        update: None,
        bus: None,
        block: None,
    }];
    let net = network(&trips);
    let moment = Moment {
        date: DATE,
        now_secs: 3600 + LEG,
        previous: Some(("2026-12-01", 25 * 3600 + LEG)),
    };
    let one = bus_trip(&net, None, "t0", 25 * 3600, "2026-12-01", moment).unwrap();
    assert_eq!(
        one.next.map(|n| n.index),
        Some(1),
        "1:05 AM is past the first stop"
    );
    assert!(bus_trip(&net, None, "t0", 25 * 3600, "2026-11-30", moment).is_none());
}
