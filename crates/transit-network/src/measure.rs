//! Where a stop falls along each line that visits it. Hosts call
//! [`measure_visits`] after a stop's point changes, so every pattern that
//! visits the stop places it where its line now passes it.

use std::collections::BTreeMap;

use crate::error::NetworkWarning;
use crate::geometry::{authored_alignment, pattern_alignment};
use crate::model::{Coord, Network};

/// The MobilityData GTFS validator's `stop_too_far_from_shape` threshold.
pub const FAR_FROM_LINE_M: f64 = 100.0;

/// The point of `line` nearest `at`, no earlier than `from` meters along
/// it: its meters along the line, and its meters from `at`.
pub fn nearest_along(line: &[Coord], at: Coord, from: f64) -> Option<(f64, f64)> {
    let mut best: Option<(f64, f64)> = None;
    let mut start = 0.0;
    for w in line.windows(2) {
        let (a, b) = (w[0], w[1]);
        let leg = transit_geo::distance_m(a.lat, a.lon, b.lat, b.lon);
        if start + leg >= from {
            let kx = transit_geo::meters_per_degree_lon(a.lat);
            let ky = transit_geo::METERS_PER_DEGREE;
            let (dx, dy) = ((b.lon - a.lon) * kx, (b.lat - a.lat) * ky);
            let (px, py) = ((at.lon - a.lon) * kx, (at.lat - a.lat) * ky);
            let len2 = dx * dx + dy * dy;
            let mut t = if len2 > 0.0 { ((px * dx + py * dy) / len2).clamp(0.0, 1.0) } else { 0.0 };
            if leg > 0.0 && start + t * leg < from {
                t = ((from - start) / leg).clamp(0.0, 1.0);
            }
            let foot = Coord {
                lat: a.lat + t * (b.lat - a.lat),
                lon: a.lon + t * (b.lon - a.lon),
            };
            let off = transit_geo::distance_m(at.lat, at.lon, foot.lat, foot.lon);
            if best.is_none_or(|(_, o)| off < o) {
                best = Some((start + t * leg, off));
            }
        }
        start += leg;
    }
    best
}

/// Each visit searched along `line` no earlier than the visit before it:
/// its meters along the line and its meters from it.
pub(crate) fn along_line(line: &[Coord], points: &[Option<Coord>]) -> Vec<Option<(f64, f64)>> {
    let mut from = 0.0;
    points
        .iter()
        .map(|at| {
            let m = at.and_then(|at| nearest_along(line, at, from));
            if let Some((m, _)) = m {
                from = m;
            }
            m
        })
        .collect()
}

/// Re-measures every visit to a stop in `before` (each moved stop's point
/// before it moved), on every pattern that visits it, as
/// [`remeasure_pattern`] does.
pub fn measure_visits(
    network: &mut Network,
    before: &BTreeMap<String, Coord>,
) -> Vec<NetworkWarning> {
    let moved: BTreeMap<&String, Coord> = before
        .iter()
        .filter(|(id, old)| point(network, id).is_some_and(|now| now != **old))
        .map(|(id, old)| (id, *old))
        .collect();
    let ids: Vec<String> = network
        .patterns
        .iter()
        .filter(|(_, p)| p.stops.iter().any(|ps| moved.contains_key(&ps.stop)))
        .map(|(id, _)| id.clone())
        .collect();
    let mut warnings = Vec::new();
    for pid in ids {
        let was: Vec<Option<Coord>> = network.patterns[&pid]
            .stops
            .iter()
            .map(|ps| moved.get(&ps.stop).copied())
            .collect();
        warnings.extend(remeasure_pattern(network, &pid, &was));
    }
    warnings
}

fn point(net: &Network, id: &str) -> Option<Coord> {
    net.stops.get(id).map(|s| Coord { lat: s.lat, lon: s.lon })
}

/// Re-measures each visit `k` of `pattern` that has a point `was[k]` (where
/// its stop stood before), along the line the pattern draws. Its distance
/// moves by as far as the stop moved along the line, and stays between its
/// neighbours' distances, never below 0. The line before is the pattern's
/// alignment, else the line through the points before. Each visit is
/// searched no earlier on the line than the visit before it. A re-measured
/// distance is not published. Each re-measured visit farther than
/// [`FAR_FROM_LINE_M`] from its line is warned.
pub fn remeasure_pattern(
    network: &mut Network,
    pattern: &str,
    was: &[Option<Coord>],
) -> Vec<NetworkWarning> {
    let Some(p) = network.patterns.get(pattern) else {
        return Vec::new();
    };
    let now: Vec<Option<Coord>> = p.stops.iter().map(|ps| point(network, &ps.stop)).collect();
    let then: Vec<Option<Coord>> = now
        .iter()
        .enumerate()
        .map(|(k, at)| was.get(k).copied().flatten().or(*at))
        .collect();
    let line = pattern_alignment(network, pattern);
    let old_line = authored_alignment(network, pattern)
        .unwrap_or_else(|| then.iter().flatten().copied().collect());
    let (along, before) = (along_line(&line, &now), along_line(&old_line, &then));
    let p = network.patterns.get_mut(pattern).expect("checked");
    let hit: Vec<bool> = (0..p.stops.len())
        .map(|k| was.get(k).copied().flatten().is_some())
        .collect();
    let mut warnings = Vec::new();
    for k in (0..p.stops.len()).filter(|&k| hit[k]) {
        let (Some((mk, off)), Some((wk, _))) = (along[k], before[k]) else { continue };
        let lo = if k > 0 { p.stops[k - 1].distance_m } else { 0.0 };
        let hi = (k + 1..p.stops.len())
            .find(|&n| !hit[n])
            .map_or(f64::INFINITY, |n| p.stops[n].distance_m);
        let d = p.stops[k].distance_m + mk - wk;
        let v = &mut p.stops[k];
        v.distance_m = if lo <= hi { d.clamp(lo, hi) } else { lo };
        v.distance_published = false;
        if off > FAR_FROM_LINE_M {
            warnings.push(NetworkWarning::StopFarFromLine {
                stop: v.stop.clone(),
                pattern: pattern.to_string(),
                index: k as u32,
                off_m: off.round(),
            });
        }
    }
    warnings
}

/// Where `serve_stop` puts `stop` in `pattern`: the index of the new visit
/// and its distance. It is refused for a station (GTFS: no trip visits
/// one), when the pattern already visits the stop,
/// its line passes farther than [`FAR_FROM_LINE_M`] from it, or the stop
/// falls before the pattern's first visit or after its last.
pub fn place_along(net: &Network, pattern: &str, stop: &str) -> Result<(usize, f64), String> {
    let p = net
        .patterns
        .get(pattern)
        .ok_or_else(|| format!("unknown pattern {pattern}"))?;
    let at = point(net, stop).ok_or_else(|| format!("unknown stop {stop}"))?;
    if !net.stops[stop].kind.is_stop() {
        return Err(format!("{stop} is a station: a bus visits its stops"));
    }
    if p.stops.iter().any(|v| v.stop == stop) {
        return Err(format!("pattern {pattern} already visits {stop}"));
    }
    let line = pattern_alignment(net, pattern);
    let (m, off) =
        nearest_along(&line, at, 0.0).ok_or_else(|| format!("pattern {pattern} has no line"))?;
    if off > FAR_FROM_LINE_M {
        return Err(format!(
            "stop {stop} is {} m from the line of pattern {pattern}",
            off.round()
        ));
    }
    let points: Vec<Option<Coord>> = p.stops.iter().map(|v| point(net, &v.stop)).collect();
    let along = along_line(&line, &points);
    let before = along
        .iter()
        .rposition(|a| a.is_some_and(|(x, _)| x <= m))
        .filter(|&k| k + 1 < p.stops.len())
        .ok_or_else(|| format!("stop {stop} falls outside the ends of pattern {pattern}"))?;
    let (lo, hi) = (p.stops[before].distance_m, p.stops[before + 1].distance_m);
    let d = lo + m - along[before].expect("found").0;
    Ok((before + 1, d.clamp(lo, hi.max(lo))))
}

/// Measures every visit of `pattern` afresh along its line, for a line that
/// was just redrawn: each visit's distance is its place on the line less the
/// first visit's, never below the visit before it, and not published. Each
/// visit farther than [`FAR_FROM_LINE_M`] from the line is warned.
pub fn measure_pattern(network: &mut Network, pattern: &str) -> Vec<NetworkWarning> {
    let Some(p) = network.patterns.get(pattern) else {
        return Vec::new();
    };
    let points: Vec<Option<Coord>> = p.stops.iter().map(|v| point(network, &v.stop)).collect();
    let along = along_line(&pattern_alignment(network, pattern), &points);
    let base = along.iter().flatten().next().map_or(0.0, |a| a.0);
    let p = network.patterns.get_mut(pattern).expect("checked");
    let mut warnings = Vec::new();
    let mut last = 0.0;
    for (k, v) in p.stops.iter_mut().enumerate() {
        if let Some((m, off)) = along[k] {
            v.distance_m = (m - base).max(last);
            if off > FAR_FROM_LINE_M {
                warnings.push(NetworkWarning::StopFarFromLine {
                    stop: v.stop.clone(),
                    pattern: pattern.to_string(),
                    index: k as u32,
                    off_m: off.round(),
                });
            }
        } else {
            v.distance_m = v.distance_m.max(last);
        }
        v.distance_published = false;
        last = v.distance_m;
    }
    warnings
}
