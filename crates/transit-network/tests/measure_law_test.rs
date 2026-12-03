//! `measure_visits`: a moved stop's visits re-measured along each line that
//! visits it. The line here runs due east along one parallel, so a stop's
//! place along it and its offset from it are known without the function.
//!
//! 1. A moved visit's distance moves by as far as its stop moved along the
//!    line, never below 0, and stops claiming to be published. A distance
//!    that was an estimate stays the estimate plus the move.
//! 2. Every other visit, and every pattern that does not visit a moved stop,
//!    is unchanged. Distances never decrease along a pattern.
//! 3. A visit is warned exactly when its stop is past 100 m from the line.
//! 4. A stop that did not move is not measured: measuring again changes
//!    nothing.
//! 5. A line redrawn with `draw_alignment` re-measures every visit of the
//!    patterns it moved along the new line, and warns each stop past 100 m
//!    from it.

use std::collections::BTreeMap;

use proptest::prelude::*;
use transit_network::{
    measure_visits, Alignment, AlignmentPoint, Coord, Mode, Network, NetworkWarning, Pattern,
    PatternStop, Route, Stop, FAR_FROM_LINE_M,
};

const LAT: f64 = 45.6;
const WEST: f64 = -122.70;
const EAST: f64 = -122.60;

fn east_m(lon: f64) -> f64 {
    transit_geo::distance_m(LAT, WEST, LAT, lon)
}

/// Stops on the line at `lons` (ascending), visited in order by `p0` on the
/// line and by `p1` stop to stop; `q` visits only the last stop and one off
/// the line, so it is untouched unless that stop moves.
fn build(lons: &[f64], published: bool) -> Network {
    let mut net = Network {
        name: "Generated".into(),
        ..Default::default()
    };
    for (i, &lon) in lons.iter().enumerate() {
        net.stops.insert(
            format!("s{i}"),
            Stop {
                name: format!("Stop {i}"),
                lat: LAT,
                lon,
                ..Default::default()
            },
        );
    }
    net.stops.insert(
        "far".into(),
        Stop {
            name: "Far".into(),
            lat: LAT + 0.05,
            lon: WEST,
            ..Default::default()
        },
    );
    net.routes.insert(
        "r".into(),
        Route {
            name: "R".into(),
            mode: Mode::Bus,
            ..Default::default()
        },
    );
    net.alignments.insert(
        "line".into(),
        Alignment {
            points: [WEST, (WEST + EAST) / 2.0, EAST]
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
    let visits = |ids: Vec<String>, base: f64| -> Vec<PatternStop> {
        ids.into_iter()
            .map(|stop| {
                let lon = net.stops[&stop].lon;
                PatternStop {
                    distance_m: (east_m(lon) - base).max(0.0),
                    distance_published: published,
                    timepoint: true,
                    stop,
                    ..Default::default()
                }
            })
            .collect()
    };
    let ids: Vec<String> = (0..lons.len()).map(|i| format!("s{i}")).collect();
    let base = east_m(lons[0]);
    let p0 = visits(ids.clone(), base);
    let p1 = visits(ids, base);
    let mut q = visits(vec![format!("s{}", lons.len() - 1)], 0.0);
    q.insert(
        0,
        PatternStop {
            stop: "far".into(),
            timepoint: true,
            distance_published: published,
            ..Default::default()
        },
    );
    q[1].distance_m = 6000.0;
    for (id, alignment, stops) in [("p0", Some("line"), p0), ("p1", None, p1), ("q", None, q)] {
        net.patterns.insert(
            id.into(),
            Pattern {
                route: "r".into(),
                name: id.into(),
                alignment: alignment.map(String::from),
                stops,
                ..Default::default()
            },
        );
    }
    net
}

#[derive(Clone, Debug)]
struct Case {
    lons: Vec<f64>,
    moved: usize,
    to_lon: f64,
    off_m: f64,
    published: bool,
}

fn case() -> impl Strategy<Value = Case> {
    (3usize..6, any::<bool>())
        .prop_flat_map(|(n, published)| {
            (
                proptest::collection::btree_set(1u32..999, n),
                0..n,
                0.0f64..1.0,
                prop_oneof![0.0f64..90.0, 110.0f64..400.0],
                Just(published),
            )
        })
        .prop_map(|(set, moved, t, off_m, published)| {
            let lons: Vec<f64> = set
                .into_iter()
                .map(|k| WEST + (EAST - WEST) * k as f64 / 1000.0)
                .collect();
            let lo = if moved == 0 { WEST } else { lons[moved - 1] };
            let hi = lons.get(moved + 1).copied().unwrap_or(EAST);
            Case {
                to_lon: lo + t * (hi - lo),
                lons,
                moved,
                off_m,
                published,
            }
        })
}

fn moved(c: &Case) -> (Network, Network, Vec<NetworkWarning>) {
    let before = build(&c.lons, c.published);
    let mut after = before.clone();
    let id = format!("s{}", c.moved);
    let s = after.stops.get_mut(&id).unwrap();
    let was = Coord { lat: s.lat, lon: s.lon };
    s.lon = c.to_lon;
    s.lat = LAT + c.off_m / transit_geo::METERS_PER_DEGREE;
    let warnings = measure_visits(&mut after, &BTreeMap::from([(id, was)]));
    (before, after, warnings)
}

proptest! {
    #[test]
    fn a_moved_visit_moves_by_as_far_as_its_stop_moved_along_the_line(c in case(), estimate in 0.0f64..50.0) {
        let mut c = c;
        c.published = false;
        let (mut before, _, _) = moved(&c);
        // An estimated distance, off the true one by `estimate`, but still
        // between its neighbours.
        let k = c.moved;
        let stops = &mut before.patterns.get_mut("p0").unwrap().stops;
        let room = stops.get(k + 1).map_or(f64::INFINITY, |n| n.distance_m) - stops[k].distance_m;
        stops[k].distance_m += estimate.min(room / 2.0);
        let old = stops[k].distance_m;
        let mut after = before.clone();
        let id = format!("s{k}");
        let s = after.stops.get_mut(&id).unwrap();
        let was = Coord { lat: s.lat, lon: s.lon };
        s.lon = c.to_lon;
        s.lat = LAT + c.off_m / transit_geo::METERS_PER_DEGREE;
        measure_visits(&mut after, &BTreeMap::from([(id, was)]));
        let a = &after.patterns["p0"].stops;
        let lo = if k == 0 { 0.0 } else { a[k - 1].distance_m };
        let hi = a.get(k + 1).map_or(f64::INFINITY, |n| n.distance_m);
        let want = (old + east_m(c.to_lon) - east_m(c.lons[k])).clamp(lo, hi);
        prop_assert!((a[k].distance_m - want).abs() < 1.0,
            "got {} want {}", a[k].distance_m, want);
        prop_assert!(!a[k].distance_published);
    }

    #[test]
    fn nothing_else_moves_and_distances_never_decrease(c in case()) {
        let (before, after, _) = moved(&c);
        let id = format!("s{}", c.moved);
        for (pid, p) in &after.patterns {
            prop_assert!(p.stops.windows(2).all(|w| w[0].distance_m <= w[1].distance_m), "{}", pid);
            for (i, v) in p.stops.iter().enumerate() {
                if v.stop != id {
                    prop_assert_eq!(v, &before.patterns[pid].stops[i]);
                }
            }
        }
        let mut stops = after.stops.clone();
        stops.insert(id.clone(), before.stops[&id].clone());
        prop_assert_eq!(&stops, &before.stops);
    }

    #[test]
    fn a_visit_is_warned_exactly_when_it_is_far_from_its_line(c in case()) {
        let (_, _, warnings) = moved(&c);
        let p0: Vec<f64> = warnings
            .iter()
            .filter_map(|w| match w {
                NetworkWarning::StopFarFromLine { pattern, off_m, .. } if pattern == "p0" => Some(*off_m),
                _ => None,
            })
            .collect();
        if c.off_m > FAR_FROM_LINE_M {
            prop_assert_eq!(p0.len(), 1);
            prop_assert!((p0[0] - c.off_m).abs() < 2.0, "{:?} vs {}", p0, c.off_m);
        } else {
            prop_assert!(p0.is_empty(), "{:?}", warnings);
        }
        // A pattern drawn stop to stop runs through its stops.
        let on_p1 = warnings.iter().any(|w| matches!(w,
            NetworkWarning::StopFarFromLine { pattern, .. } if pattern == "p1"));
        prop_assert!(!on_p1, "{:?}", warnings);
    }

    #[test]
    fn measuring_again_changes_nothing(c in case()) {
        let (_, after, warnings) = moved(&c);
        let id = format!("s{}", c.moved);
        let at = Coord { lat: after.stops[&id].lat, lon: after.stops[&id].lon };
        let mut again = after.clone();
        let second = measure_visits(&mut again, &BTreeMap::from([(id, at)]));
        prop_assert_eq!(&again, &after);
        prop_assert!(second.is_empty(), "a stop that did not move is not measured: {:?} {:?}", second, warnings);
    }
}

#[test]
fn a_pattern_that_visits_no_moved_stop_is_untouched() {
    let before = build(&[-122.69, -122.65, -122.61], true);
    let mut after = before.clone();
    after.stops.get_mut("s1").unwrap().lon = -122.66;
    let was = Coord { lat: LAT, lon: -122.65 };
    let warnings = measure_visits(&mut after, &BTreeMap::from([("s1".to_string(), was)]));
    assert_eq!(after.patterns["q"], before.patterns["q"]);
    assert_ne!(after.patterns["p0"], before.patterns["p0"]);
    assert!(warnings.is_empty());
}

#[test]
fn a_redrawn_line_re_measures_its_visits_and_warns_where_a_stop_is_far() {
    // p1 runs stop to stop; drawn due east along the parallel, its visits
    // fall at their meters east of the first stop. s1 is moved 200 m north
    // first, so the new line passes it far.
    let lons = [-122.69, -122.65, -122.61];
    let mut net = build(&lons, true);
    net.stops.get_mut("s1").unwrap().lat = LAT + 200.0 / transit_geo::METERS_PER_DEGREE;
    let applied = transit_network::apply_edits_reporting(
        &net,
        &[transit_network::NetworkEdit::DrawAlignment {
            pattern: "p1".into(),
            points: vec![Coord { lat: LAT, lon: WEST }, Coord { lat: LAT, lon: EAST }],
            redraw: transit_network::Redraw::One,
            id: None,
        }],
    )
    .unwrap();
    let p = &applied.network.patterns["p1"];
    for (v, lon) in p.stops.iter().zip(lons) {
        assert!((v.distance_m - (east_m(lon) - east_m(lons[0]))).abs() < 1.0, "{v:?}");
        assert!(!v.distance_published);
    }
    let far: Vec<(&str, u32)> = applied
        .warnings
        .iter()
        .filter_map(|w| match w {
            NetworkWarning::StopFarFromLine { stop, index, off_m, .. } => {
                assert!((off_m - 200.0).abs() < 2.0);
                Some((stop.as_str(), *index))
            }
            _ => None,
        })
        .collect();
    assert_eq!(far, [("s1", 1)]);
    assert_eq!(applied.network.patterns["p0"], net.patterns["p0"]);
    // The Route stage's map names the same visit.
    let map = transit_network::direction_map(&applied.network, "r", None).unwrap();
    let p1 = map.patterns.iter().find(|p| p.pattern == "p1").unwrap();
    let named: Vec<(&str, u32)> = p1.far.iter().map(|f| (f.stop.as_str(), f.index)).collect();
    assert_eq!(named, [("s1", 1)]);
}
