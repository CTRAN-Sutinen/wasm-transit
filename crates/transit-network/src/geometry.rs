//! Every view that draws a pattern calls [`pattern_alignment`], so every
//! host draws the same line.

use serde::{Deserialize, Serialize};
#[cfg(feature = "bindings")]
use ts_rs::TS;

use crate::model::{Coord, Network};

pub fn pattern_alignment(network: &Network, pattern: &str) -> Vec<Coord> {
    let Some(p) = network.patterns.get(pattern) else {
        return Vec::new();
    };
    authored_alignment(network, pattern)
        .unwrap_or_else(|| stops_line(network, p.stops.iter().map(|ps| ps.stop.as_str())))
}

pub fn authored_alignment(network: &Network, pattern: &str) -> Option<Vec<Coord>> {
    let id = network.patterns.get(pattern)?.alignment.as_ref()?;
    let points = &network.alignments.get(id)?.points;
    (points.len() >= 2).then(|| {
        points
            .iter()
            .map(|p| Coord {
                lat: p.lat,
                lon: p.lon,
            })
            .collect()
    })
}

pub fn pattern_stop_points(network: &Network, pattern: &str) -> Vec<Coord> {
    network
        .patterns
        .get(pattern)
        .map(|p| {
            p.stops
                .iter()
                .filter_map(|ps| stop_point(network, &ps.stop))
                .collect()
        })
        .unwrap_or_default()
}

pub fn stop_point(network: &Network, stop: &str) -> Option<Coord> {
    network.stops.get(stop).map(|s| Coord {
        lat: s.lat,
        lon: s.lon,
    })
}

pub fn stops_line<'a>(network: &Network, stops: impl IntoIterator<Item = &'a str>) -> Vec<Coord> {
    let mut out: Vec<Coord> = Vec::new();
    for stop in stops {
        let Some(c) = stop_point(network, stop) else {
            continue;
        };
        if out.last().is_some_and(|l| l.lat == c.lat && l.lon == c.lon) {
            continue;
        }
        out.push(c);
    }
    if out.len() < 2 {
        out.clear();
    }
    out
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
#[serde(rename_all = "snake_case")]
pub enum EntityKind {
    Stop,
    Route,
    Pattern,
    PatternTrips,
    ServiceType,
    Block,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct EntityFocus {
    pub lines: Vec<Vec<Coord>>,
    pub points: Vec<Coord>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct RouteLines {
    pub route_id: String,
    pub name: String,
    pub color: Option<String>,
    pub lines: Vec<Vec<Coord>>,
}

/// `members` names service types. When it is given, only the patterns that
/// run trips under one of them draw. [`entity_focus`] frames the same lines.
pub fn route_lines(network: &Network, members: Option<&[String]>) -> Vec<RouteLines> {
    let runs = |pattern: &str| {
        members.map_or(true, |m| {
            network.pattern_trips.values().any(|pt| {
                pt.pattern == pattern && !pt.trips.is_empty() && m.contains(&pt.service_type)
            })
        })
    };
    let mut out = Vec::new();
    for (route_id, route) in &network.routes {
        let mut lines: Vec<Vec<Coord>> = Vec::new();
        for (pattern_id, pattern) in &network.patterns {
            if pattern.route != *route_id || !runs(pattern_id) {
                continue;
            }
            let line = pattern_alignment(network, pattern_id);
            if !line.is_empty() && !lines.contains(&line) {
                lines.push(line);
            }
        }
        if !lines.is_empty() {
            out.push(RouteLines {
                route_id: route_id.clone(),
                name: route.name.clone(),
                color: route.color.clone(),
                lines,
            });
        }
    }
    out
}

/// One pattern of a direction on the Route stage's map.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct MapPattern {
    pub pattern: String,
    pub name: String,
    pub line: Vec<Coord>,
    /// The line's length along it, in meters.
    pub length_m: f64,
    pub stops: Vec<MapStop>,
    /// Each visit whose stop is past [`crate::FAR_FROM_LINE_M`] from the line.
    pub far: Vec<FarVisit>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct FarVisit {
    pub stop: String,
    /// 0-based.
    pub index: u32,
    pub off_m: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct MapStop {
    pub stop: String,
    pub name: String,
    pub lat: f64,
    pub lon: f64,
}

/// A stop the direction does not serve everywhere that `serve_stop` would
/// place on `patterns`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct MapNearStop {
    pub stop: String,
    pub name: String,
    pub lat: f64,
    pub lon: f64,
    pub patterns: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct DirectionMap {
    pub patterns: Vec<MapPattern>,
    pub nearby: Vec<MapNearStop>,
}

/// The direction's patterns (`None`: the route's patterns in no direction),
/// each with its line and the stops it visits in order, and every stop that
/// `serve_stop` would place on one of them, with those patterns. `None` for
/// an unknown route.
pub fn direction_map(network: &Network, route: &str, direction: Option<&str>) -> Option<DirectionMap> {
    network.routes.get(route)?;
    let ids: Vec<&String> = network
        .patterns
        .iter()
        .filter(|(_, p)| p.route == route && p.direction.as_deref() == direction)
        .map(|(id, _)| id)
        .collect();
    let map_stop = |id: &str| {
        network.stops.get(id).map(|s| MapStop {
            stop: id.to_string(),
            name: s.name.clone(),
            lat: s.lat,
            lon: s.lon,
        })
    };
    let patterns: Vec<MapPattern> = ids
        .iter()
        .map(|id| {
            let p = &network.patterns[*id];
            let line = pattern_alignment(network, id);
            let at: Vec<Option<Coord>> = p
                .stops
                .iter()
                .map(|v| network.stops.get(&v.stop).map(|s| Coord { lat: s.lat, lon: s.lon }))
                .collect();
            let far = crate::measure::along_line(&line, &at)
                .into_iter()
                .enumerate()
                .filter_map(|(k, a)| {
                    let (_, off) = a?;
                    (off > crate::measure::FAR_FROM_LINE_M).then(|| FarVisit {
                        stop: p.stops[k].stop.clone(),
                        index: k as u32,
                        off_m: off.round(),
                    })
                })
                .collect();
            MapPattern {
                pattern: id.to_string(),
                name: p.name.clone(),
                length_m: line
                    .windows(2)
                    .map(|w| transit_geo::distance_m(w[0].lat, w[0].lon, w[1].lat, w[1].lon))
                    .sum::<f64>()
                    .round(),
                line,
                stops: p.stops.iter().filter_map(|v| map_stop(&v.stop)).collect(),
                far,
            }
        })
        .collect();
    // A stop past this box around every line is farther than the bound.
    let margin = crate::measure::FAR_FROM_LINE_M / transit_geo::METERS_PER_DEGREE * 2.0;
    let all: Vec<&Coord> = patterns.iter().flat_map(|p| &p.line).collect();
    let (s, n) = all.iter().fold((f64::MAX, f64::MIN), |(lo, hi), c| (lo.min(c.lat), hi.max(c.lat)));
    let (w, e) = all.iter().fold((f64::MAX, f64::MIN), |(lo, hi), c| (lo.min(c.lon), hi.max(c.lon)));
    let k = 1.0 / s.to_radians().cos().max(n.to_radians().cos()).max(0.01);
    let mut nearby = Vec::new();
    for (sid, stop) in &network.stops {
        if stop.lat < s - margin || stop.lat > n + margin || stop.lon < w - margin * k || stop.lon > e + margin * k {
            continue;
        }
        let takes: Vec<String> = ids
            .iter()
            .filter(|pid| crate::measure::place_along(network, pid, sid).is_ok())
            .map(|pid| pid.to_string())
            .collect();
        if !takes.is_empty() {
            nearby.push(MapNearStop {
                stop: sid.clone(),
                name: stop.name.clone(),
                lat: stop.lat,
                lon: stop.lon,
                patterns: takes,
            });
        }
    }
    Some(DirectionMap { patterns, nearby })
}

pub fn entity_focus(network: &Network, kind: EntityKind, id: &str) -> Option<EntityFocus> {
    let patterns: Vec<&str> = match kind {
        EntityKind::Stop => {
            return stop_point(network, id).map(|c| EntityFocus {
                lines: vec![],
                points: vec![c],
            });
        }
        EntityKind::Pattern => network
            .patterns
            .get_key_value(id)
            .map(|(k, _)| vec![k.as_str()])?,
        EntityKind::PatternTrips => vec![network.pattern_trips.get(id)?.pattern.as_str()],
        EntityKind::Route => {
            network.routes.get(id)?;
            network
                .patterns
                .iter()
                .filter(|(_, p)| p.route == id)
                .map(|(k, _)| k.as_str())
                .collect()
        }
        EntityKind::ServiceType => {
            network.service_types.get(id)?;
            let mut ids: Vec<&str> = network
                .pattern_trips
                .values()
                .filter(|s| s.service_type == id)
                .map(|s| s.pattern.as_str())
                .collect();
            ids.sort();
            ids.dedup();
            ids
        }
        EntityKind::Block => {
            let block = network.blocks.get(id)?;
            let mut ids: Vec<&str> = block
                .trips
                .iter()
                .filter_map(|t| network.trip(&t.trip).map(|(_, pt, _)| pt.pattern.as_str()))
                .collect();
            ids.sort();
            ids.dedup();
            ids
        }
    };
    let mut focus = EntityFocus::default();
    for p in patterns {
        let line = pattern_alignment(network, p);
        if !line.is_empty() {
            focus.lines.push(line);
        }
        focus.points.extend(pattern_stop_points(network, p));
    }
    Some(focus)
}
