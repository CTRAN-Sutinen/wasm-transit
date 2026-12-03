//! `serve_stop` (cap-author/OPS.md): a nearby stop visited where it
//! falls along each pattern's line. Every line here runs due east along one
//! parallel, so where a stop falls and how far it is from the line are known
//! without the function.
//!
//! 1. By default every pattern of the direction whose line passes within
//!    100 m of the stop, between its first and last visit, visits it right
//!    after the last visit west of it. Its distance is that visit's plus the
//!    meters between them along the line. It is no timepoint, and every trip
//!    has an unscheduled time there.
//! 2. Every other pattern, and every other visit and time, is unchanged. The
//!    patterns that changed are touched.
//! 3. Named, one pattern alone changes. A stop that pattern cannot take is
//!    refused, as is a stop no pattern of the direction can take.
//! 4. `direction_map` draws exactly the direction's patterns, with each
//!    line's length and the visits past 100 m from it, and lists a
//!    stop as nearby for exactly the patterns that `serve_stop` would place
//!    it on, so the map never offers a gesture that is refused.

use proptest::prelude::*;
use transit_network::{
    apply_edits_reporting, direction_map, pattern_alignment, Alignment, AlignmentPoint, Departs, Direction, Mode, Network,
    NetworkEdit, Pattern, PatternStop, PatternTrips, Route, Stop, StopOffset, Trip,
};

const LAT: f64 = 45.6;
const WEST: f64 = -122.70;
const EAST: f64 = -122.60;

fn east_m(lon: f64) -> f64 {
    transit_geo::distance_m(LAT, WEST, LAT, lon)
}

fn lon_at(k: u32) -> f64 {
    WEST + (EAST - WEST) * k as f64 / 100.0
}

/// The full pattern `full` visits stops at 5, 25, 50, 75, 95 hundredths of
/// the line; the short turn `short` the first three; `back` runs in the
/// other direction over the same stops.
fn build() -> Network {
    let mut net = Network {
        name: "Generated".into(),
        ..Default::default()
    };
    for k in [5, 25, 50, 75, 95] {
        net.stops.insert(
            format!("s{k}"),
            Stop {
                name: format!("Stop {k}"),
                lat: LAT,
                lon: lon_at(k),
                ..Default::default()
            },
        );
    }
    let mut route = Route {
        name: "R".into(),
        mode: Mode::Bus,
        ..Default::default()
    };
    for d in ["east", "west"] {
        route.directions.insert(
            d.into(),
            Direction {
                name: d.into(),
                extra: Default::default(),
            },
        );
    }
    net.routes.insert("r".into(), route);
    net.alignments.insert(
        "line".into(),
        Alignment {
            points: [WEST, EAST]
                .into_iter()
                .map(|lon| AlignmentPoint {
                    lat: LAT,
                    lon,
                    distance: None,
                })
                .collect(),
            extra: Default::default(),
        },
    );
    let visits = |ks: &[u32]| -> Vec<PatternStop> {
        ks.iter()
            .map(|&k| PatternStop {
                stop: format!("s{k}"),
                timepoint: true,
                distance_m: east_m(lon_at(k)) - east_m(lon_at(ks[0])),
                distance_published: true,
                ..Default::default()
            })
            .collect()
    };
    for (id, dir, ks, line) in [
        ("full", "east", vec![5, 25, 50, 75, 95], Some("line")),
        ("short", "east", vec![5, 25, 50], Some("line")),
        ("back", "west", vec![95, 50, 5], None),
    ] {
        let n = ks.len() as u32;
        net.patterns.insert(
            id.into(),
            Pattern {
                route: "r".into(),
                direction: Some(dir.into()),
                name: id.into(),
                alignment: line.map(String::from),
                stops: visits(&ks),
                ..Default::default()
            },
        );
        net.pattern_trips.insert(
            format!("wk:{id}"),
            PatternTrips {
                pattern: id.into(),
                service_type: "wk".into(),
                trips: vec![Trip {
                    id: format!("t-{id}"),
                    departs: Departs::At { start_secs: 28_800 },
                    times: (0..n)
                        .map(|k| StopOffset {
                            arrival_secs: Some(k * 120),
                            departure_secs: Some(k * 120),
                        })
                        .collect(),
                    ..Default::default()
                }],
                extra: Default::default(),
            },
        );
    }
    net
}

fn with_stop(k: u32, off_m: f64) -> Network {
    let mut net = build();
    net.stops.insert(
        "new".into(),
        Stop {
            name: "New".into(),
            lat: LAT + off_m / transit_geo::METERS_PER_DEGREE,
            lon: lon_at(k) + 0.0001,
            ..Default::default()
        },
    );
    net
}

/// What `pattern` becomes when it takes the stop at `k`, or `None`.
fn expected(net: &Network, pattern: &str, off_m: f64) -> Option<(Pattern, Trip)> {
    let p = &net.patterns[pattern];
    let lon = net.stops["new"].lon;
    let lons: Vec<f64> = p.stops.iter().map(|v| net.stops[&v.stop].lon).collect();
    if p.alignment.is_none() || off_m > 100.0 || lon <= lons[0] || lon >= *lons.last()? {
        return None;
    }
    let at = lons.iter().rposition(|&l| l <= lon)? + 1;
    let mut q = p.clone();
    q.stops.insert(
        at,
        PatternStop {
            stop: "new".into(),
            timepoint: false,
            distance_m: p.stops[at - 1].distance_m + east_m(lon) - east_m(lons[at - 1]),
            ..Default::default()
        },
    );
    let mut t = net.pattern_trips[&format!("wk:{pattern}")].trips[0].clone();
    t.times.insert(at, StopOffset::default());
    Some((q, t))
}

fn same(a: &Pattern, b: &Pattern) -> Result<(), TestCaseError> {
    prop_assert_eq!(a.stops.len(), b.stops.len());
    for (x, y) in a.stops.iter().zip(&b.stops) {
        prop_assert_eq!(&x.stop, &y.stop);
        prop_assert_eq!(x.timepoint, y.timepoint);
        prop_assert_eq!(x.distance_published, y.distance_published);
        prop_assert!((x.distance_m - y.distance_m).abs() < 1.0, "{} vs {}", x.distance_m, y.distance_m);
    }
    Ok(())
}

proptest! {
    #[test]
    fn the_direction_serves_it_where_each_line_passes_it(
        k in 1u32..99,
        off_m in prop_oneof![0.0f64..90.0, 110.0f64..300.0],
    ) {
        let net = with_stop(k, off_m);
        let got = apply_edits_reporting(&net, &[NetworkEdit::ServeStop {
            route: "r".into(), direction: Some("east".into()), stop: "new".into(), pattern: None,
        }]);
        let want: Vec<(&str, Option<(Pattern, Trip)>)> = ["full", "short"]
            .into_iter()
            .map(|p| (p, expected(&net, p, off_m)))
            .collect();
        if want.iter().all(|(_, w)| w.is_none()) {
            prop_assert!(got.is_err(), "nothing passes it, so it is refused");
            return Ok(());
        }
        let applied = got.expect("applies");
        let next = &applied.network;
        let mut touched = Vec::new();
        for (pid, w) in &want {
            match w {
                Some((pattern, trip)) => {
                    same(&next.patterns[*pid], pattern)?;
                    prop_assert_eq!(&next.pattern_trips[&format!("wk:{pid}")].trips[0], trip);
                    touched.push(pid.to_string());
                }
                None => prop_assert_eq!(&next.patterns[*pid], &net.patterns[*pid]),
            }
        }
        prop_assert_eq!(&next.patterns["back"], &net.patterns["back"]);
        let got: Vec<String> = applied.touched.iter().map(|t| t.id.clone()).collect();
        prop_assert_eq!(got, touched);
    }

    #[test]
    fn a_named_pattern_alone_takes_it(k in 1u32..99, off_m in 0.0f64..90.0, pick in 0usize..2) {
        let pid = ["full", "short"][pick];
        let net = with_stop(k, off_m);
        let got = apply_edits_reporting(&net, &[NetworkEdit::ServeStop {
            route: "r".into(), direction: None, stop: "new".into(), pattern: Some(pid.into()),
        }]);
        match expected(&net, pid, off_m) {
            None => {
                let err = got.expect_err("refused");
                prop_assert!(err.reason.contains(pid), "{}", err.reason);
            }
            Some((pattern, _)) => {
                let next = got.expect("applies").network;
                same(&next.patterns[pid], &pattern)?;
                for other in ["full", "short", "back"].into_iter().filter(|o| *o != pid) {
                    prop_assert_eq!(&next.patterns[other], &net.patterns[other]);
                }
            }
        }
    }
}

proptest! {
    #[test]
    fn the_map_offers_exactly_what_serving_would_take(
        k in 1u32..99,
        off_m in 0.0f64..300.0,
        east in any::<bool>(),
    ) {
        let net = with_stop(k, off_m);
        let dir = if east { "east" } else { "west" };
        let map = direction_map(&net, "r", Some(dir)).expect("a known route");
        let drawn: Vec<&str> = map.patterns.iter().map(|p| p.pattern.as_str()).collect();
        let want: Vec<&str> = if east { vec!["full", "short"] } else { vec!["back"] };
        prop_assert_eq!(drawn, want);
        for p in &map.patterns {
            prop_assert_eq!(&p.line, &pattern_alignment(&net, &p.pattern));
            let length = if p.pattern == "back" {
                east_m(lon_at(95)) - east_m(lon_at(5))
            } else {
                east_m(EAST)
            };
            prop_assert!((p.length_m - length).abs() <= 1.0, "{} vs {}", p.length_m, length);
            // Every stop of these patterns sits on its line.
            prop_assert!(p.far.is_empty(), "{:?}", p.far);
            let stops: Vec<&str> = p.stops.iter().map(|s| s.stop.as_str()).collect();
            let visits: Vec<&str> = net.patterns[&p.pattern].stops.iter().map(|v| v.stop.as_str()).collect();
            prop_assert_eq!(stops, visits);
        }
        for sid in net.stops.keys() {
            let offered: Vec<String> = map
                .nearby
                .iter()
                .find(|n| &n.stop == sid)
                .map_or(vec![], |n| n.patterns.clone());
            let takes: Vec<String> = map
                .patterns
                .iter()
                .filter(|p| apply_edits_reporting(&net, &[NetworkEdit::ServeStop {
                    route: "r".into(), direction: None, stop: sid.clone(), pattern: Some(p.pattern.clone()),
                }]).is_ok())
                .map(|p| p.pattern.clone())
                .collect();
            prop_assert_eq!(offered, takes, "stop {}", sid);
        }
    }
}

/// A trip visits a station's stops, never the station (GTFS stop_times).
#[test]
fn a_station_is_never_served_or_offered() {
    let mut net = with_stop(30, 0.0);
    net.stops.get_mut("new").unwrap().kind = transit_network::places::StopKind::Station;
    for pattern in [None, Some("full".to_string())] {
        let got = apply_edits_reporting(&net, &[NetworkEdit::ServeStop {
            route: "r".into(), direction: Some("east".into()), stop: "new".into(), pattern,
        }]);
        assert!(got.is_err());
    }
    let map = direction_map(&net, "r", Some("east")).unwrap();
    assert!(map.nearby.iter().all(|n| n.stop != "new"));
    let replaced = apply_edits_reporting(&net, &[NetworkEdit::ReplaceStop { from: "s25".into(), to: "new".into() }]);
    assert!(replaced.unwrap_err().reason.contains("station"));
}

#[test]
fn a_stop_already_served_or_on_another_route_is_refused() {
    let net = with_stop(30, 0.0);
    let served = apply_edits_reporting(&net, &[NetworkEdit::ServeStop {
        route: "r".into(),
        direction: None,
        stop: "s25".into(),
        pattern: Some("full".into()),
    }]);
    assert!(served.unwrap_err().reason.contains("already visits"));
    let elsewhere = apply_edits_reporting(&net, &[NetworkEdit::ServeStop {
        route: "x".into(),
        direction: None,
        stop: "new".into(),
        pattern: Some("full".into()),
    }]);
    assert!(elsewhere.unwrap_err().reason.contains("not on route x"));
}
