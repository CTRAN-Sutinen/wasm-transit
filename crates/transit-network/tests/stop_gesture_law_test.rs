//! `replace_stop` and `withdraw_stop` (cap-author/OPS.md): a stop's service
//! changed on every pattern in one edit. The expected networks are rebuilt
//! from the input visit by visit.
//!
//! 1. `replace_stop {from, to}`: each pattern visits `to` wherever it visited
//!    `from`, with the same times and timepoints, and every layover at `from`
//!    is at `to`. The patterns and blocks it changed are touched. It is
//!    refused, naming why, when no pattern visits `from`, `from` is `to`, or
//!    a pattern would visit `to` twice in a row.
//! 2. `withdraw_stop {stop}`: no pattern visits `stop`; each trip and each
//!    timing profile drops exactly that visit's entries. It is refused while
//!    the stop ends a pattern, or when no pattern visits it.
//! 3. Neither edit changes a stop record, or a pattern that does not visit
//!    the stop.

use proptest::prelude::*;
use transit_network::{
    apply_edits_reporting, Block, Departs, Layover, Mode, Network, NetworkEdit, Pattern,
    PatternStop, PatternTrips, Route, Stop, StopOffset, TimingProfile, Trip, TripRef,
};

const STOPS: usize = 5;

fn stop(i: usize) -> String {
    format!("s{i}")
}

fn visits() -> impl Strategy<Value = Vec<(usize, bool)>> {
    proptest::collection::vec((0..STOPS, any::<bool>()), 2..7).prop_filter(
        "no stop twice in a row",
        |v| v.windows(2).all(|w| w[0].0 != w[1].0),
    )
}

fn build(patterns: &[Vec<(usize, bool)>], layover_at: Option<usize>) -> Network {
    let mut net = Network {
        name: "Generated".into(),
        ..Default::default()
    };
    for i in 0..STOPS {
        net.stops.insert(
            stop(i),
            Stop {
                name: format!("Stop {i}"),
                lat: 45.6 + i as f64 * 0.002,
                lon: -122.6,
                ..Default::default()
            },
        );
    }
    net.routes.insert(
        "r".into(),
        Route {
            name: "R".into(),
            mode: Mode::Bus,
            ..Default::default()
        },
    );
    for (n, seq) in patterns.iter().enumerate() {
        let pid = format!("p{n}");
        let last = seq.len() - 1;
        let stops: Vec<PatternStop> = seq
            .iter()
            .enumerate()
            .map(|(k, &(s, tp))| PatternStop {
                stop: stop(s),
                timepoint: tp || k == 0 || k == last,
                distance_m: k as f64 * 200.0,
                ..Default::default()
            })
            .collect();
        let timepoints = stops.iter().filter(|v| v.timepoint).count();
        net.patterns.insert(
            pid.clone(),
            Pattern {
                route: "r".into(),
                name: pid.clone(),
                timing: vec![TimingProfile {
                    start_secs: 0,
                    end_secs: 86_400,
                    at_timepoints: (0..timepoints as u32).map(|k| k * 60).collect(),
                    extra: Default::default(),
                }],
                stops,
                ..Default::default()
            },
        );
        net.pattern_trips.insert(
            format!("pt{n}"),
            PatternTrips {
                pattern: pid,
                service_type: "wk".into(),
                trips: vec![Trip {
                    id: format!("t{n}"),
                    departs: Departs::At {
                        start_secs: 28_800 + n as u32 * 600,
                    },
                    times: (0..seq.len() as u32)
                        .map(|k| StopOffset {
                            arrival_secs: Some(k * 60),
                            departure_secs: Some(k * 60 + 5),
                        })
                        .collect(),
                    ..Default::default()
                }],
                extra: Default::default(),
            },
        );
    }
    if patterns.len() >= 2 {
        net.blocks.insert(
            "b".into(),
            Block {
                trips: vec![
                    TripRef {
                        trip: "t0".into(),
                        extra: Default::default(),
                    },
                    TripRef {
                        trip: "t1".into(),
                        extra: Default::default(),
                    },
                ],
                layovers: vec![Layover {
                    after_trip: 0,
                    secs: 300,
                    at: layover_at.map(stop),
                    extra: Default::default(),
                }],
                extra: Default::default(),
            },
        );
    }
    net
}

fn spec() -> impl Strategy<Value = (Vec<Vec<(usize, bool)>>, Option<usize>, usize, usize)> {
    (
        proptest::collection::vec(visits(), 1..4),
        proptest::option::of(0..STOPS),
        0..STOPS,
        0..STOPS,
    )
}

fn touched(applied: &transit_network::Applied, kind: &str) -> Vec<String> {
    let mut ids: Vec<String> = applied
        .touched
        .iter()
        .filter(|t| t.kind == kind)
        .map(|t| t.id.clone())
        .collect();
    ids.sort();
    ids
}

proptest! {
    #[test]
    fn replacing_a_stop_moves_every_visit_and_layover_to_the_other(
        (patterns, layover_at, f, t) in spec()
    ) {
        let net = build(&patterns, layover_at);
        let (from, to) = (stop(f), stop(t));
        let visiting: Vec<String> = net
            .patterns
            .iter()
            .filter(|(_, p)| p.stops.iter().any(|v| v.stop == from))
            .map(|(id, _)| id.clone())
            .collect();
        let twice = visiting.iter().any(|pid| {
            let named: Vec<&str> = net.patterns[pid]
                .stops
                .iter()
                .map(|v| if v.stop == from { to.as_str() } else { v.stop.as_str() })
                .collect();
            named.windows(2).any(|w| w[0] == w[1])
        });
        let got = apply_edits_reporting(
            &net,
            &[NetworkEdit::ReplaceStop { from: from.clone(), to: to.clone() }],
        );
        if visiting.is_empty() || f == t || twice {
            let err = got.expect_err("refused");
            prop_assert!(err.reason.contains(&from) || err.reason.contains(&to), "{}", err.reason);
            return Ok(());
        }
        let applied = got.expect("applies");
        let next = &applied.network;
        prop_assert_eq!(&next.stops, &net.stops);
        prop_assert_eq!(&next.pattern_trips, &net.pattern_trips);
        for (pid, p) in &net.patterns {
            let q = &next.patterns[pid];
            prop_assert_eq!(&q.timing, &p.timing);
            prop_assert_eq!(q.stops.len(), p.stops.len());
            for (a, b) in p.stops.iter().zip(&q.stops) {
                if a.stop == from {
                    prop_assert_eq!(&b.stop, &to);
                    prop_assert_eq!(a.timepoint, b.timepoint);
                } else {
                    prop_assert_eq!(a, b, "{}: only {}'s visits change", pid, from);
                }
            }
        }
        prop_assert_eq!(touched(&applied, "pattern"), visiting);
        let at_from = net
            .blocks
            .get("b")
            .is_some_and(|b| b.layovers[0].at.as_deref() == Some(from.as_str()));
        if let Some(b) = next.blocks.get("b") {
            let want = if at_from { Some(to.as_str()) } else { net.blocks["b"].layovers[0].at.as_deref() };
            prop_assert_eq!(b.layovers[0].at.as_deref(), want);
        }
        prop_assert_eq!(touched(&applied, "block"), if at_from { vec!["b".to_string()] } else { vec![] });
    }

    #[test]
    fn withdrawing_a_stop_drops_its_visits_from_every_pattern(
        (patterns, layover_at, s, _) in spec()
    ) {
        let net = build(&patterns, layover_at);
        let id = stop(s);
        let visiting: Vec<String> = net
            .patterns
            .iter()
            .filter(|(_, p)| p.stops.iter().any(|v| v.stop == id))
            .map(|(pid, _)| pid.clone())
            .collect();
        let ends = net.patterns.values().any(|p| {
            p.stops.first().is_some_and(|v| v.stop == id) || p.stops.last().is_some_and(|v| v.stop == id)
        });
        let got = apply_edits_reporting(&net, &[NetworkEdit::WithdrawStop { stop: id.clone() }]);
        if visiting.is_empty() || ends {
            let err = got.expect_err("refused");
            prop_assert!(err.reason.contains(&id), "{}", err.reason);
            return Ok(());
        }
        let applied = got.expect("applies");
        let next = &applied.network;
        prop_assert_eq!(&next.stops, &net.stops);
        for (pid, p) in &net.patterns {
            let keep: Vec<usize> = (0..p.stops.len()).filter(|&k| p.stops[k].stop != id).collect();
            let q = &next.patterns[pid];
            let want: Vec<&PatternStop> = keep.iter().map(|&k| &p.stops[k]).collect();
            prop_assert_eq!(q.stops.iter().collect::<Vec<_>>(), want);
            let tps: Vec<u32> = keep
                .iter()
                .filter(|&&k| p.stops[k].timepoint)
                .map(|&k| p.stops[..k].iter().filter(|v| v.timepoint).count())
                .map(|i| p.timing[0].at_timepoints[i])
                .collect();
            prop_assert_eq!(&q.timing[0].at_timepoints, &tps);
            let n = pid.trim_start_matches('p');
            let (was, now) = (&net.pattern_trips[&format!("pt{n}")].trips[0], &next.pattern_trips[&format!("pt{n}")].trips[0]);
            let times: Vec<&StopOffset> = keep.iter().map(|&k| &was.times[k]).collect();
            prop_assert_eq!(now.times.iter().collect::<Vec<_>>(), times);
        }
        prop_assert_eq!(touched(&applied, "pattern"), visiting);
    }
}
