//! A walk allows a one-way street in either direction, because one-way
//! restricts vehicles. The router plans transfers over the walk table
//! ([`WalkTable`]) instead of straight lines.

use serde::{Deserialize, Serialize};
#[cfg(feature = "bindings")]
use ts_rs::TS;

use crate::model::{StreetClass, Streets};
use crate::{StreetNetwork, StreetPoint, StreetPosition};

pub const WALK_SPEED_MPS: f64 = 1.3;
pub const MAX_WALK_SECS: u32 = 600;

pub fn walkable(class: StreetClass) -> bool {
    !matches!(
        class,
        StreetClass::Motorway | StreetClass::Ramp | StreetClass::Unknown
    )
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct Walk {
    pub from: String,
    pub to: String,
    pub walk_secs: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct PointWalk {
    pub stop_id: String,
    pub walk_secs: u32,
    pub path: Vec<StreetPoint>,
}

/// `path` is empty when the walk is given by its seconds alone.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct DirectWalk {
    pub walk_secs: u32,
    #[serde(default)]
    pub path: Vec<StreetPoint>,
}

transit_version::kind_tag!(WalksKind = "walks");

impl transit_version::Versioned for WalkTable {
    const KIND: &'static str = "walks";
    const READS: u32 = 1;
    fn schema_version(&self) -> u32 {
        self.schema_version.0
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct WalkTable {
    #[serde(default)]
    #[cfg_attr(feature = "bindings", ts(type = "\"walks\""))]
    pub kind: WalksKind,
    #[serde(default)]
    #[cfg_attr(feature = "bindings", ts(type = "number"))]
    pub schema_version: transit_version::Version<1>,
    #[cfg_attr(feature = "bindings", schemars(extend("format" = "content-hash", "x-references" = "streets")))]
    pub streets_hash: String,
    #[cfg_attr(feature = "bindings", schemars(extend("format" = "content-hash", "x-references" = "network")))]
    pub network_hash: String,
    pub speed_mps: f64,
    pub max_walk_secs: u32,
    pub walks: Vec<Walk>,
}

/// The walkable streets, every one two-way.
pub struct WalkGraph(StreetNetwork);

impl WalkGraph {
    pub fn new(streets: &Streets) -> WalkGraph {
        let ways = streets
            .ways
            .iter()
            .filter(|w| walkable(w.class))
            .map(|w| crate::Way {
                oneway: false,
                ..w.clone()
            })
            .collect();
        WalkGraph(StreetNetwork::build(&Streets {
            kind: Default::default(),
            schema_version: Default::default(),
            ways,
        }))
    }

    pub fn walks(
        &self,
        stops: &[(String, f64, f64)],
        speed_mps: f64,
        max_walk_secs: u32,
    ) -> Vec<Walk> {
        let net = &self.0;
        let limit_m = max_walk_secs as f64 * speed_mps;
        let snapped: Vec<_> = stops
            .iter()
            .map(|(_, lat, lon)| net.snap(*lat, *lon))
            .collect();
        let mut dist = vec![f64::INFINITY; net.node_count() as usize];
        let mut touched = Vec::new();
        let mut out = Vec::new();
        for (i, from) in snapped.iter().enumerate() {
            let Some(from) = *from else { continue };
            if from.dist_m > limit_m {
                continue;
            }
            net.reach(from, limit_m - from.dist_m, &mut dist, &mut touched);
            // Each pair runs once and gives both directions, so two
            // searches never round the two directions apart.
            for (j, to) in snapped.iter().enumerate().skip(i + 1) {
                let Some(to) = *to else { continue };
                let meters = from.dist_m + net.meters_to(from, &dist, to) + to.dist_m;
                let secs = (meters / speed_mps).ceil();
                if secs <= max_walk_secs as f64 {
                    let walk_secs = secs as u32;
                    out.push(Walk {
                        from: stops[i].0.clone(),
                        to: stops[j].0.clone(),
                        walk_secs,
                    });
                    out.push(Walk {
                        from: stops[j].0.clone(),
                        to: stops[i].0.clone(),
                        walk_secs,
                    });
                }
            }
            for node in touched.drain(..) {
                dist[node as usize] = f64::INFINITY;
            }
        }
        out.sort_by(|a, b| (&a.from, &a.to).cmp(&(&b.from, &b.to)));
        out.dedup_by(|a, b| a.from == b.from && a.to == b.to);
        out
    }

    pub fn walks_from(
        &self,
        lat: f64,
        lon: f64,
        stops: &[(String, f64, f64)],
        speed_mps: f64,
        max_walk_secs: u32,
    ) -> Vec<PointWalk> {
        let net = &self.0;
        let limit_m = max_walk_secs as f64 * speed_mps;
        let Some(from) = net.snap(lat, lon).filter(|p| p.dist_m <= limit_m) else {
            return Vec::new();
        };
        let mut dist = vec![f64::INFINITY; net.node_count() as usize];
        net.reach(from, limit_m - from.dist_m, &mut dist, &mut Vec::new());
        let mut out = Vec::new();
        for (id, s_lat, s_lon) in stops {
            let Some(to) = net.snap(*s_lat, *s_lon) else {
                continue;
            };
            let meters = from.dist_m + net.meters_to(from, &dist, to) + to.dist_m;
            let secs = (meters / speed_mps).ceil();
            if secs > max_walk_secs as f64 {
                continue;
            }
            let Some(path) = self.path(from, (lat, lon), to, (*s_lat, *s_lon)) else {
                continue;
            };
            out.push(PointWalk {
                stop_id: id.clone(),
                walk_secs: secs as u32,
                path,
            });
        }
        out.sort_by_key(|w| w.walk_secs);
        out
    }

    fn path(
        &self,
        from: StreetPosition,
        a: (f64, f64),
        to: StreetPosition,
        b: (f64, f64),
    ) -> Option<Vec<StreetPoint>> {
        let mut points = vec![
            StreetPoint { lat: a.0, lon: a.1 },
            StreetPoint {
                lat: from.lat,
                lon: from.lon,
            },
        ];
        points.extend(self.0.route(from, to)?);
        points.push(StreetPoint { lat: b.0, lon: b.1 });
        points.dedup();
        Some(points)
    }
}

pub fn walks_from(
    streets: &Streets,
    lat: f64,
    lon: f64,
    stops: &[(String, f64, f64)],
    speed_mps: f64,
    max_walk_secs: u32,
) -> Vec<PointWalk> {
    WalkGraph::new(streets).walks_from(lat, lon, stops, speed_mps, max_walk_secs)
}

pub fn walks(
    streets: &Streets,
    stops: &[(String, f64, f64)],
    speed_mps: f64,
    max_walk_secs: u32,
) -> Vec<Walk> {
    WalkGraph::new(streets).walks(stops, speed_mps, max_walk_secs)
}

/// An end of a plan before its walks are known: a stop (no `point`) or a spot
/// off the network.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct PlaceRef {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub point: Option<StreetPoint>,
}

/// The router's end (`crates/cap-router/OPS.md` "plan"): a stop id, or a place
/// with its walks.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
#[serde(untagged)]
pub enum RouteEnd {
    Stop(String),
    Place {
        id: String,
        name: String,
        walks: Vec<PointWalk>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct Ends {
    pub from: RouteEnd,
    pub to: RouteEnd,
    pub direct: Option<DirectWalk>,
}

pub fn ends_over(
    graph: Option<&WalkGraph>,
    from: &PlaceRef,
    to: &PlaceRef,
    stops: &[(String, f64, f64)],
    speed_mps: f64,
    max_walk_secs: u32,
) -> Result<Ends, String> {
    let end = |p: &PlaceRef| -> Result<RouteEnd, String> {
        let Some(at) = p.point else {
            return Ok(RouteEnd::Stop(p.id.clone()));
        };
        let graph = graph.ok_or("planning from a point needs the published streets")?;
        Ok(RouteEnd::Place {
            id: p.id.clone(),
            name: p.name.clone(),
            walks: graph.walks_from(at.lat, at.lon, stops, speed_mps, max_walk_secs),
        })
    };
    let (from_end, to_end) = (end(from)?, end(to)?);
    let direct = match (graph, from.point, to.point) {
        (Some(graph), Some(a), Some(b)) => {
            let target = [(String::new(), b.lat, b.lon)];
            graph
                .walks_from(a.lat, a.lon, &target, speed_mps, max_walk_secs)
                .pop()
                .map(|walk| DirectWalk {
                    walk_secs: walk.walk_secs,
                    path: walk.path,
                })
        }
        _ => None,
    };
    Ok(Ends {
        from: from_end,
        to: to_end,
        direct,
    })
}

pub fn ends(
    streets: Option<&Streets>,
    from: &PlaceRef,
    to: &PlaceRef,
    stops: &[(String, f64, f64)],
    speed_mps: f64,
    max_walk_secs: u32,
) -> Result<Ends, String> {
    let graph = streets.map(WalkGraph::new);
    ends_over(graph.as_ref(), from, to, stops, speed_mps, max_walk_secs)
}
