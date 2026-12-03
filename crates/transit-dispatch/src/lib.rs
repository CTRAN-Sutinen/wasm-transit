//! cap-board, cap-runcut, and cap-calendar wrap this library (their `OPS.md`
//! files hold the op contracts).
//!
//! A day is [`transit_network::materialize`] for one date, patched by the
//! operator's edits. [`day_of`] is a pure function of the network, the
//! edits, and the date. The library keeps no cache. The kernel caches each
//! day under [`day_key`] (`cap_abi::kernel::DAY`), so capabilities that read
//! one day share one copy. Times are seconds after the service-day anchor.
//! A time past 86400 is after midnight.
//!
//! * Edits act on the day, never the calendar. A cancel takes out one trip
//!   instance and leaves every other trip whole. The trip must exist and run
//!   that instance.
//! * A visit that the live document cancels or skips is no row. Edits
//!   that take a departure away list it as `skipped` (D-100).
//! * A stopped group's next departure comes through a closure, so the
//!   capability chooses where the days come from (tests/next_service_law_test).
//! * The board at a moment (`stop_board_at`) reads each date's own edits and
//!   live instances, and counts the date's true length (23, 24, or 25 h)
//!   (tests/overnight_law_test).
//! * An alert reaches a departure by its scope (`LiveAlert::touches`,
//!   `touches_stop`). Over a cached day it also reaches the skipped
//!   departures (tests/alert_reach_law_test).

pub mod day;
pub use day::{day, day_date, day_key, day_of, members_day, members_key, Day, DayEdits};

pub mod board;
pub use board::{
    board, grouped_board, grouped_board_at, station_board, stop_board, stop_board_at,
    with_next_service, BoardAt, BoardDeparture, BoardRow, DepartureGroup, GroupedBoard, StopBoard,
    NEXT_SERVICE_DAYS,
};

pub mod divert;
pub use divert::{
    cancel_block, cancel_of, cancel_rows, diversion_of, diversion_rows, draft_view, CancelRow, DiversionDraft,
    DiversionRow, DraftPattern, DraftStop, DraftStopRole, DraftView,
};

pub mod geometry;
pub use geometry::{trip_path, trip_segment, LegKind, LegPath};

pub mod block;
pub use block::{block_chain, layover_health, BlockChainTrip, LayoverHealth, TIGHT_LAYOVER_SECS};

pub mod edits;
pub use edits::{cancel_day, patch_day};

use std::collections::{BTreeMap, BTreeSet};

use transit_date::Date;
#[cfg(feature = "bindings")]
use ts_rs::TS;

use transit_live::{classify, LiveAlert, LiveDay, LiveStatus, Visit};
use transit_network::{materialize, MaterializedTrip, Network, StopTime};
use transit_sync::{Diversion, EditRecord, EditReport, TripCancel};

fn anchor_positions(stop_times: &[StopTime], d: &Diversion) -> Option<(usize, usize)> {
    let p0 = stop_times
        .iter()
        .position(|st| st.stop == d.first_kept_stop)?;
    let p1 = stop_times[p0 + 1..]
        .iter()
        .position(|st| st.stop == d.last_kept_stop)
        .map(|p| p + p0 + 1)?;
    Some((p0, p1))
}

/// Validate one record against the network. Count the trips it would touch,
/// over every schedule whose pattern matches. It uses no date and no calendar.
pub fn report_against_network(network: &Network, records: &[EditRecord]) -> Vec<EditReport> {
    records
        .iter()
        .map(|record| {
            let verdict = match (&record.diversion, &record.cancel) {
                (Some(d), None) => {
                    validate_against_network(network, d).map(|()| affected_trips(network, d))
                }
                (None, Some(c)) => cancelled_instances(network, c),
                _ => Err("a record carries exactly one edit".into()),
            };
            match verdict {
                Err(error) => EditReport {
                    id: record.id.clone(),
                    valid: false,
                    error: Some(error),
                    affected_trips: 0,
                },
                Ok(affected_trips) => EditReport {
                    id: record.id.clone(),
                    valid: true,
                    error: None,
                    affected_trips,
                },
            }
        })
        .collect()
}

fn cancelled_instances(network: &Network, c: &TripCancel) -> Result<usize, String> {
    let (_, _, trip) = network
        .trip(&c.trip_id)
        .ok_or_else(|| format!("unknown trip {}", c.trip_id))?;
    let starts = trip.departs.instances();
    match c.start_secs {
        None => Ok(starts.len()),
        Some(s) if starts.contains(&s) => Ok(1),
        Some(s) => Err(format!(
            "trip {} has no instance starting at {s}",
            c.trip_id
        )),
    }
}

fn validate_against_network(network: &Network, d: &Diversion) -> Result<(), String> {
    if !network.routes.contains_key(&d.route_id) {
        return Err(format!("unknown route {}", d.route_id));
    }
    for stop in [&d.first_kept_stop, &d.last_kept_stop] {
        if !network.stops.contains_key(stop) {
            return Err(format!("unknown anchor stop {stop}"));
        }
    }
    if d.first_kept_stop == d.last_kept_stop {
        return Err("anchor stops must differ".into());
    }
    for skipped in &d.skipped_stops {
        if !network.stops.contains_key(skipped) {
            return Err(format!("unknown skipped stop {skipped}"));
        }
        if skipped == &d.first_kept_stop || skipped == &d.last_kept_stop {
            return Err("skipped stops must not include an anchor".into());
        }
    }
    if d.start_date > d.end_date {
        return Err("start date is after end date".into());
    }
    if let Some(detour) = &d.detour {
        if detour.len() < 2 {
            return Err("a detour needs at least two points".into());
        }
        if detour
            .iter()
            .any(|p| !p.lat.is_finite() || !p.lon.is_finite())
        {
            return Err("detour contains non-finite coordinates".into());
        }
    }
    Ok(())
}

fn affected_trips(network: &Network, d: &Diversion) -> usize {
    network
        .pattern_trips
        .values()
        .filter(|pattern_trips| {
            network
                .patterns
                .get(&pattern_trips.pattern)
                .is_some_and(|pattern| pattern_matches(pattern, d))
        })
        .map(|pattern_trips| {
            pattern_trips
                .trips
                .iter()
                .map(|t| t.departs.instances().len())
                .sum::<usize>()
        })
        .sum()
}

fn pattern_matches(pattern: &transit_network::Pattern, d: &Diversion) -> bool {
    if pattern.route != d.route_id {
        return false;
    }
    let stops = &pattern.stops;
    let Some(p0) = stops.iter().position(|ps| ps.stop == d.first_kept_stop) else {
        return false;
    };
    stops[p0 + 1..].iter().any(|ps| ps.stop == d.last_kept_stop)
}
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Wait {
    Due,
    Minutes { minutes: u32 },
    Clock { secs: u32 },
}

/// Only this function turns a departure time into a [`Wait`].
pub fn wait(at_secs: u32, from_secs: u32) -> Wait {
    wait_after(at_secs, from_secs as i64)
}

/// The wait from an instant on the same clock. The instant may precede the
/// anchor (the hour before a fall-back day's anchor).
fn wait_after(at_secs: u32, from: i64) -> Wait {
    let d = (at_secs as i64 - from).max(0) as u32;
    if d < 60 {
        Wait::Due
    } else if d < 3_600 {
        Wait::Minutes { minutes: d / 60 }
    } else {
        Wait::Clock { secs: at_secs }
    }
}

/// A departure the edits took away from this stop, and why: the diversion that
/// skips the stop, or the cancel that takes the trip out. A live-feed
/// cancellation is not listed here (D-100).
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct SkippedVisit {
    #[serde(flatten)]
    #[cfg_attr(feature = "bindings", ts(flatten))]
    pub departure: BoardDeparture,
    pub diversion: Option<String>,
    pub cancel: Option<String>,
    pub alerts: Vec<String>,
}

#[derive(Debug, Clone, Copy)]
pub struct ServiceDay<'a> {
    pub date: &'a str,
    pub trips: &'a [MaterializedTrip],
    pub edits: Option<&'a DayEdits>,
}

/// The previous service date at the board's moment. `from_secs` is the moment
/// on its own clock, past 86400 after midnight. `length_secs` runs anchor to
/// anchor: 86400, or 82800 or 90000 across a clock change. The host supplies
/// both.
#[derive(Debug, Clone, Copy)]
pub struct Overnight<'a> {
    pub day: ServiceDay<'a>,
    pub from_secs: u32,
    pub length_secs: u32,
}

fn leaves_in(at_secs: u32, from: i64) -> i64 {
    at_secs as i64 - from
}

fn dated(d: &mut BoardDeparture, date: &str) {
    d.date = Some(date.to_string());
}

fn merge_rows(
    today: Vec<BoardRow>,
    today_from: i64,
    previous: Vec<BoardRow>,
    previous_from: i64,
    limit: usize,
) -> Vec<BoardRow> {
    let mut all: Vec<(i64, BoardRow)> = today
        .into_iter()
        .map(|r| (today_from, r))
        .chain(previous.into_iter().map(|r| (previous_from, r)))
        .map(|(from, mut r)| {
            let at = r.expected_secs.unwrap_or(r.departure.departure_secs);
            r.wait = wait_after(at, from);
            (leaves_in(at, from), r)
        })
        .collect();
    all.sort_by(|(a, x), (b, y)| {
        a.cmp(b)
            .then_with(|| x.departure.trip.cmp(&y.departure.trip))
            .then_with(|| x.departure.date.cmp(&y.departure.date))
    });
    all.into_iter().take(limit).map(|(_, r)| r).collect()
}

fn merge_skipped(
    today: Vec<SkippedVisit>,
    today_from: i64,
    previous: Vec<SkippedVisit>,
    previous_from: i64,
    limit: usize,
) -> Vec<SkippedVisit> {
    let mut all: Vec<(i64, SkippedVisit)> = today
        .into_iter()
        .map(|s| (leaves_in(s.departure.departure_secs, today_from), s))
        .chain(
            previous
                .into_iter()
                .map(|s| (leaves_in(s.departure.departure_secs, previous_from), s)),
        )
        .collect();
    all.sort_by(|(a, x), (b, y)| {
        a.cmp(b)
            .then_with(|| x.departure.trip.cmp(&y.departure.trip))
    });
    all.into_iter().take(limit).map(|(_, s)| s).collect()
}

fn merge_alerts(today: Vec<LiveAlert>, previous: Vec<LiveAlert>) -> Vec<LiveAlert> {
    let mut out = today;
    for a in previous {
        if !out.iter().any(|b| b.id == a.id) {
            out.push(a);
        }
    }
    out
}

/// A trip scope speaks on its date only ([`AlertScope::on`]).
#[derive(Debug, Clone, Default, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct Reach {
    pub departures: u32,
    pub stops: Vec<ReachedStop>,
    pub routes: Vec<String>,
    #[serde(skip)]
    #[cfg_attr(feature = "bindings", ts(skip))]
    pub visits: Vec<(String, String, u32)>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct ReachedStop {
    pub stop: String,
    pub name: String,
    pub lat: f64,
    pub lon: f64,
    pub departures: u32,
}

pub fn alert_reach(
    network: &Network,
    day: &[MaterializedTrip],
    scopes: &[transit_live::AlertScope],
    date: &str,
) -> Reach {
    reach_over(network, departures_of(day), scopes, date)
}

pub fn alert_reach_day(
    network: &Network,
    day: &Day,
    scopes: &[transit_live::AlertScope],
    date: &str,
) -> Reach {
    let mut all = departures_of(&day.trips);
    if let Some(edits) = &day.edits {
        let kept: BTreeSet<(String, u32, String)> = all
            .iter()
            .map(|d| (d.trip.to_string(), d.start_secs, d.stop.to_string()))
            .collect();
        all.extend(
            departures_of(&edits.base).into_iter().filter(|d| {
                !kept.contains(&(d.trip.to_string(), d.start_secs, d.stop.to_string()))
            }),
        );
    }
    reach_over(network, all, scopes, date)
}

struct Departure<'a> {
    route: &'a str,
    pattern: &'a str,
    trip: &'a str,
    start_secs: u32,
    stop: &'a str,
}

fn departures_of(day: &[MaterializedTrip]) -> Vec<Departure<'_>> {
    day.iter()
        .flat_map(|t| {
            let departing = t.stop_times.len().saturating_sub(1);
            t.stop_times[..departing].iter().map(move |st| Departure {
                route: &t.route,
                pattern: &t.pattern,
                trip: &t.trip,
                start_secs: t.start_secs,
                stop: &st.stop,
            })
        })
        .collect()
}

fn reach_over(
    network: &Network,
    departures: Vec<Departure<'_>>,
    scopes: &[transit_live::AlertScope],
    date: &str,
) -> Reach {
    let alert = LiveAlert {
        scopes: scopes
            .iter()
            .filter(|s| s.on(date, date))
            .cloned()
            .collect(),
        ..Default::default()
    };
    if alert.scopes.is_empty() {
        return Reach::default();
    }
    let mut by_stop: BTreeMap<String, u32> = BTreeMap::new();
    let mut routes: BTreeSet<String> = BTreeSet::new();
    let mut visits = Vec::new();
    for d in departures {
        let direction = network
            .patterns
            .get(d.pattern)
            .and_then(|p| p.direction.as_deref());
        let visit = Visit {
            route: d.route,
            direction,
            stop: d.stop,
            trip: d.trip,
            start_secs: d.start_secs,
        };
        if alert.touches(&visit) || alert.touches_stop(d.stop) {
            *by_stop.entry(d.stop.to_string()).or_default() += 1;
            routes.insert(d.route.to_string());
            visits.push((d.stop.to_string(), d.trip.to_string(), d.start_secs));
        }
    }
    let stops: Vec<ReachedStop> = by_stop
        .into_iter()
        .map(|(stop, departures)| {
            let at = network.stops.get(&stop);
            ReachedStop {
                name: stop_name(network, Some(&stop)),
                lat: at.map(|s| s.lat).unwrap_or_default(),
                lon: at.map(|s| s.lon).unwrap_or_default(),
                stop,
                departures,
            }
        })
        .collect();
    Reach {
        departures: visits.len() as u32,
        stops,
        routes: routes.into_iter().collect(),
        visits,
    }
}

fn with_alerts(
    network: &Network,
    mut rows: Vec<BoardRow>,
    mut skipped: Vec<SkippedVisit>,
    stops: &[String],
    pooled: bool,
    live: Option<&LiveDay>,
) -> StopBoard {
    let all = live.map(|l| l.alerts.as_slice()).unwrap_or_default();
    let ids = |d: &BoardDeparture| -> Vec<String> {
        let direction = network
            .patterns
            .get(&d.pattern)
            .and_then(|p| p.direction.as_deref());
        let visit = Visit {
            route: &d.route,
            direction,
            stop: &d.stop,
            trip: &d.trip,
            start_secs: d.start_secs,
        };
        all.iter()
            .filter(|a| a.touches(&visit) || a.touches_stop(&d.stop))
            .map(|a| a.id.clone())
            .collect()
    };
    for r in &mut rows {
        r.alerts = ids(&r.departure);
    }
    for s in &mut skipped {
        s.alerts = ids(&s.departure);
    }
    let alerts = all
        .iter()
        .filter(|a| {
            stops.iter().any(|s| a.touches_stop(s))
                || rows.iter().any(|r| r.alerts.contains(&a.id))
                || skipped.iter().any(|s| s.alerts.contains(&a.id))
        })
        .cloned()
        .collect();
    StopBoard {
        rows,
        skipped,
        alerts,
        pooled,
        live: live.is_some(),
    }
}

fn skipped_visits(
    network: &Network,
    day: &[MaterializedTrip],
    stops: &[String],
    from_secs: u32,
    limit: usize,
    edits: Option<&DayEdits>,
) -> Vec<SkippedVisit> {
    let Some(edits) = edits else {
        return Vec::new();
    };
    let kept: BTreeSet<(String, u32, String)> = board_over(network, day, stops, 0, usize::MAX)
        .into_iter()
        .map(|d| (d.trip, d.start_secs, d.stop))
        .collect();
    board_over(network, &edits.base, stops, from_secs, usize::MAX)
        .into_iter()
        .filter(|d| !kept.contains(&(d.trip.clone(), d.start_secs, d.stop.clone())))
        .take(limit)
        .map(|d| {
            let cancel = edits
                .cancels
                .iter()
                .find(|c| c.cancels(&d.trip, d.start_secs))
                .map(|c| c.id.clone());
            SkippedVisit {
                diversion: cancel
                    .is_none()
                    .then(|| {
                        edits
                            .diversions
                            .iter()
                            .find(|v| v.route_id == d.route && v.skipped_stops.contains(&d.stop))
                    })
                    .flatten()
                    .map(|v| v.id.clone()),
                cancel,
                departure: d,
                alerts: Vec::new(),
            }
        })
        .collect()
}

fn board_over(
    network: &Network,
    day: &[MaterializedTrip],
    stops: &[String],
    from_secs: u32,
    limit: usize,
) -> Vec<BoardDeparture> {
    let mut rows = Vec::new();
    for trip in day {
        let departing = trip.stop_times.len().saturating_sub(1);
        for (visit, st) in trip.stop_times[..departing].iter().enumerate() {
            if !stops.iter().any(|s| s == &st.stop) || st.departure_secs < from_secs {
                continue;
            }
            rows.push(BoardDeparture {
                trip: trip.trip.clone(),
                date: None,
                start_secs: trip.start_secs,
                route: trip.route.clone(),
                route_name: route_name(network, &trip.route),
                route_long_name: network
                    .routes
                    .get(&trip.route)
                    .and_then(|r| r.long_name.clone()),
                pattern: trip.pattern.clone(),
                stop: st.stop.clone(),
                stop_name: stop_name(network, Some(&st.stop)),
                platform: network
                    .stops
                    .get(&st.stop)
                    .and_then(|s| s.info.platform.clone()),
                departure_secs: st.departure_secs,
                destination: transit_network::visit_destination(network, trip, visit),
            });
        }
    }
    rows.sort_by(|a, b| {
        a.departure_secs
            .cmp(&b.departure_secs)
            .then_with(|| a.trip.cmp(&b.trip))
            .then_with(|| a.start_secs.cmp(&b.start_secs))
    });
    rows.truncate(limit);
    rows
}

fn route_name(network: &Network, route: &str) -> String {
    network
        .routes
        .get(route)
        .map(|r| r.label().to_string())
        .unwrap_or_else(|| route.to_string())
}

fn stop_name(network: &Network, stop: Option<&str>) -> String {
    stop.map(|id| {
        network
            .stops
            .get(id)
            .map(|s| s.name.clone())
            .unwrap_or_else(|| id.to_string())
    })
    .unwrap_or_default()
}

pub fn effective_day(
    network: &Network,
    date: Date,
    records: &[EditRecord],
) -> Result<Vec<MaterializedTrip>, transit_network::NetworkError> {
    let day = materialize(network, date)?;
    let diversions = transit_sync::in_force_on(records, date);
    Ok(cancel_day(
        &patch_day(&day, &diversions),
        &transit_sync::cancels_in_force_on(records, date),
    ))
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct DayBlock {
    pub block_id: String,
    pub trip_count: u32,
}

pub fn day_blocks(network: &Network, day: &[MaterializedTrip]) -> Vec<DayBlock> {
    let mut out = Vec::new();
    for (block_id, block) in &network.blocks {
        let ids: BTreeSet<&str> = block.trips.iter().map(|t| t.trip.as_str()).collect();
        let count = day.iter().filter(|d| ids.contains(d.trip.as_str())).count();
        if count > 0 {
            out.push(DayBlock {
                block_id: block_id.clone(),
                trip_count: count as u32,
            });
        }
    }
    out
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct FleetSummary {
    pub blocks: u32,
    pub peak_vehicles: u32,
    pub peak_at_secs: Option<u32>,
    pub platform_hours: f64,
    pub revenue_hours: f64,
    pub layover_hours: f64,
    pub spans: Vec<BlockSpan>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct BlockSpan {
    pub block_id: String,
    pub trips: u32,
    pub first_start_secs: u32,
    pub last_end_secs: u32,
    pub span_secs: u32,
    /// The first of equal gaps wins. `None` for a one-trip block.
    pub longest_gap_secs: Option<u32>,
    pub longest_gap_at_secs: Option<u32>,
}

pub fn fleet_summary(network: &Network, day: &[MaterializedTrip]) -> FleetSummary {
    let mut blocks = 0u32;
    let mut platform_secs = 0u64;
    let mut revenue_secs = 0u64;
    // (time, delta): a block's span is half-open [start, end).
    let mut events: Vec<(u32, i64)> = Vec::new();
    let mut spans = Vec::new();
    for (block_id, block) in &network.blocks {
        let ids: BTreeSet<&str> = block.trips.iter().map(|t| t.trip.as_str()).collect();
        let mut runs: Vec<(u32, u32)> = day
            .iter()
            .filter(|t| ids.contains(t.trip.as_str()))
            .map(|trip| {
                let end = trip
                    .stop_times
                    .last()
                    .map(|st| st.arrival_secs.max(st.departure_secs))
                    .unwrap_or(trip.start_secs);
                (trip.start_secs, end)
            })
            .collect();
        if runs.is_empty() {
            continue;
        }
        runs.sort_unstable();
        blocks += 1;
        revenue_secs += runs
            .iter()
            .map(|(s, e)| e.saturating_sub(*s) as u64)
            .sum::<u64>();
        let start = runs[0].0;
        let end = runs
            .iter()
            .map(|r| r.1)
            .max()
            .expect("running block has an end");
        platform_secs += end.saturating_sub(start) as u64;
        events.push((start, 1));
        events.push((end, -1));
        let mut longest: Option<(u32, u32)> = None;
        for pair in runs.windows(2) {
            let gap = pair[1].0.saturating_sub(pair[0].1);
            if longest.is_none_or(|(g, _)| gap > g) {
                longest = Some((gap, pair[0].1));
            }
        }
        spans.push(BlockSpan {
            block_id: block_id.clone(),
            trips: runs.len() as u32,
            first_start_secs: start,
            last_end_secs: end,
            span_secs: end - start,
            longest_gap_secs: longest.map(|l| l.0),
            longest_gap_at_secs: longest.map(|l| l.1),
        });
    }
    // -1 sorts before +1 at one second. An arriving bus does not double-count.
    events.sort();
    let mut current = 0i64;
    let mut peak = 0u32;
    let mut peak_at: Option<u32> = None;
    for (time, delta) in events {
        current += delta;
        if current > peak as i64 {
            peak = current as u32;
            peak_at = Some(time);
        }
    }
    FleetSummary {
        blocks,
        peak_vehicles: peak,
        peak_at_secs: peak_at,
        platform_hours: platform_secs as f64 / 3600.0,
        revenue_hours: revenue_secs as f64 / 3600.0,
        layover_hours: (platform_secs - revenue_secs) as f64 / 3600.0,
        spans,
    }
}

pub fn active_services(network: &Network, day: &[MaterializedTrip]) -> Vec<String> {
    let mut keys: BTreeSet<&str> = BTreeSet::new();
    for trip in day {
        if let Some(pattern_trips) = network.pattern_trips.get(&trip.pattern_trips) {
            keys.insert(pattern_trips.service_type.as_str());
        }
    }
    keys.into_iter().map(String::from).collect()
}

/// A type that no trips run under never runs.
pub fn service_dates(
    network: &Network,
    records: &[EditRecord],
    service_type: &str,
    from: Date,
    to: Date,
) -> Result<Vec<Date>, transit_network::NetworkError> {
    // The agreement with `active_services` depends on this check.
    if !network
        .pattern_trips
        .values()
        .any(|s| s.service_type == service_type)
    {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    let mut date = from;
    while date <= to {
        let runs = if records.is_empty() {
            network
                .service_types
                .get(service_type)
                .is_some_and(|t| t.rule.runs_on(date))
        } else {
            let day = effective_day(network, date, records)?;
            active_services(network, &day)
                .iter()
                .any(|s| s == service_type)
        };
        if runs {
            out.push(date);
        }
        date += transit_date::Days::new(1);
    }
    Ok(out)
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct TripStopView {
    pub stop_id: String,
    pub name: String,
    pub arrival_secs: u32,
    pub departure_secs: u32,
    pub timepoint: bool,
}

pub fn trip_stops(
    network: &Network,
    day: &[MaterializedTrip],
    trip: &str,
    start_secs: u32,
) -> Vec<TripStopView> {
    let Some(trip) = day
        .iter()
        .find(|t| t.trip == trip && t.start_secs == start_secs)
    else {
        return Vec::new();
    };
    trip.stop_times
        .iter()
        .map(|st| TripStopView {
            stop_id: st.stop.clone(),
            name: stop_name(network, Some(&st.stop)),
            arrival_secs: st.arrival_secs,
            departure_secs: st.departure_secs,
            timepoint: st.timepoint,
        })
        .collect()
}
