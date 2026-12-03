//! Removal refuses while anything still references the entity, because a
//! dangling reference breaks the document, so every host gets that rule from
//! the model. `apply` does not check that the result is valid. A document in
//! the middle of an edit may be invalid, and `validation_issues` reports it.

use serde::{Deserialize, Serialize};
#[cfg(feature = "bindings")]
use ts_rs::TS;

use std::collections::BTreeMap;

use transit_date::Date;

use crate::fares::Fares;
use crate::materialize::produce_times;
use crate::model::{
    Alignment, AlignmentPoint, Block, CalendarException, CalendarRule, Coord, DateRange, DayState,
    Departs, Direction, HeadwayBand, Layover, Mode, Network, Pattern, PatternStop, PatternTrips,
    PlanMeta, Route, ServiceType, Stop, StopOffset, TimingProfile, Trip, TripRef, WeekdaySet,
};
use crate::operators::{AttributionScope, Operator, Publisher};
use crate::timetable_edit;

mod gesture_entities;
mod gesture_patterns;
mod gesture_service;
mod gesture_stops;
mod gesture_timing;
mod gesture_trips;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
#[serde(tag = "edit", rename_all = "snake_case")]
pub enum NetworkEdit {
    SetPlan {
        plan: PlanMeta,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        through: Option<String>,
    },
    UpdatePlan {
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        name: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        effective_from: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        id: Option<String>,
    },
    SetName {
        name: String,
    },
    UpsertStop {
        id: String,
        stop: Stop,
    },
    RemoveStop {
        id: String,
    },
    UpsertRoute {
        id: String,
        route: Route,
    },
    RemoveRoute {
        id: String,
    },
    RetireRoute {
        route: String,
    },
    UpsertPattern {
        id: String,
        pattern: Pattern,
    },
    RemovePattern {
        id: String,
    },
    UpsertServiceType {
        id: String,
        service_type: ServiceType,
    },
    RemoveServiceType {
        id: String,
    },
    UpsertPatternTrips {
        id: String,
        pattern_trips: PatternTrips,
    },
    RetimeTrip {
        trip: String,
        to_secs: u32,
    },
    AddTrip {
        pattern_trips: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        id: Option<String>,
        start_secs: u32,
    },
    RemoveTrip {
        trip: String,
    },
    RemovePatternTrips {
        id: String,
    },
    UpsertBlock {
        id: String,
        block: Block,
    },
    RemoveBlock {
        id: String,
    },
    UpsertAlignment {
        id: String,
        alignment: Alignment,
    },
    RemoveAlignment {
        id: String,
    },
    UpsertOperator {
        id: String,
        operator: Operator,
    },
    RemoveOperator {
        id: String,
    },
    SetPublisher {
        publisher: Option<Publisher>,
    },
    SetFares {
        fares: Fares,
    },

    AddStop {
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        id: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        lat: Option<f64>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        lon: Option<f64>,
    },
    AddRoute {
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        id: Option<String>,
    },
    AddPattern {
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        id: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        route: Option<String>,
    },
    AddPatternThrough {
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        id: Option<String>,
        route: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        direction: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        name: Option<String>,
        stops: Vec<String>,
        run_secs: u32,
    },
    CreateRoute {
        id: String,
        name: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        long_name: Option<String>,
        directions: Vec<NewRouteDirection>,
        trips: Vec<NewRouteTrips>,
    },
    AddServiceType {
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        id: Option<String>,
        from: String,
    },
    AddPatternTrips {
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        id: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        pattern: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        service_type: Option<String>,
    },
    AddBlock {
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        id: Option<String>,
    },

    UpdateStop {
        id: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        name: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        lat: Option<f64>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        lon: Option<f64>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        transfer: Option<bool>,
    },
    UpdateRoute {
        id: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        name: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        mode: Option<Mode>,
    },
    UpdatePattern {
        id: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        name: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        route: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        direction: Option<String>,
    },
    DrawAlignment {
        pattern: String,
        points: Vec<Coord>,
        redraw: Redraw,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        id: Option<String>,
    },
    SetDirection {
        route: String,
        id: String,
        name: String,
    },
    RemoveDirection {
        route: String,
        id: String,
    },
    UpdateServiceType {
        id: String,
        name: String,
    },
    SetPatternTripsRefs {
        id: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        pattern: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        service_type: Option<String>,
    },

    InsertPatternStop {
        pattern: String,
        stop: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        index: Option<usize>,
    },
    RemovePatternStop {
        pattern: String,
        index: usize,
    },
    SetPatternStop {
        pattern: String,
        index: usize,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        stop: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        distance_m: Option<f64>,
    },
    ToggleTimepoint {
        pattern: String,
        index: usize,
    },
    AddTimingProfile {
        pattern: String,
    },
    RemoveTimingProfile {
        pattern: String,
        index: usize,
    },
    SetTimingProfile {
        pattern: String,
        index: usize,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        start_secs: Option<u32>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        end_secs: Option<u32>,
    },
    SetTimepointTime {
        pattern: String,
        profile: usize,
        timepoint: usize,
        secs: u32,
    },

    ToggleServiceDay {
        id: String,
        day: Day,
    },
    AddServiceRange {
        id: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        start: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        end: Option<String>,
    },
    SetServiceRange {
        id: String,
        index: usize,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        start: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        end: Option<String>,
    },
    RemoveServiceRange {
        id: String,
        index: usize,
    },
    SetServiceException {
        id: String,
        date: String,
        state: DayState,
    },
    RemoveServiceException {
        id: String,
        date: String,
    },

    SetBand {
        trip: String,
        index: usize,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        start_secs: Option<u32>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        end_secs: Option<u32>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        headway_secs: Option<u32>,
    },
    AddBand {
        trip: String,
    },
    RemoveBand {
        trip: String,
        index: usize,
    },

    SetHeadway {
        route: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        direction: Option<String>,
        service_type: String,
        from_secs: u32,
        to_secs: u32,
        headway_secs: u32,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        pattern: Option<String>,
    },
    SetSpan {
        route: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        direction: Option<String>,
        service_type: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        first_secs: Option<u32>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        last_secs: Option<u32>,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        headway_secs: Option<u32>,
    },
    AdjustRunningTime {
        route: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        direction: Option<String>,
        service_type: String,
        from_secs: u32,
        to_secs: u32,
        delta_secs: i32,
    },
    InterpolateStopTimes {
        pattern: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        round_secs: Option<u32>,
    },
    InsertDirectionStop {
        route: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        direction: Option<String>,
        stop: String,
        after: String,
    },
    RemoveDirectionStop {
        route: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        direction: Option<String>,
        stop: String,
    },
    ReplaceStop {
        from: String,
        to: String,
    },
    WithdrawStop {
        stop: String,
    },
    ServeStop {
        route: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        direction: Option<String>,
        stop: String,
        #[serde(default)]
        #[cfg_attr(feature = "bindings", ts(optional))]
        pattern: Option<String>,
    },

    AddBlockTrip {
        block: String,
        trip: TripRef,
    },
    RemoveBlockTrip {
        block: String,
        index: usize,
    },
    SetLayover {
        block: String,
        after_trip: usize,
        #[serde(default)]
        secs: Option<u32>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
#[serde(rename_all = "snake_case")]
pub enum Day {
    Mon,
    Tue,
    Wed,
    Thu,
    Fri,
    Sat,
    Sun,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
#[serde(rename_all = "snake_case")]
pub enum Redraw {
    One,
    All,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct TouchedEntity {
    pub kind: String,
    pub id: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Applied {
    pub network: Network,
    pub created: Vec<CreatedEntity>,
    pub touched: Vec<TouchedEntity>,
    /// What the edits themselves warn of, such as a stop far from a
    /// redrawn line.
    pub warnings: Vec<crate::error::NetworkWarning>,
}

/// One way of a route that `create_route` lays.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct NewRouteDirection {
    pub id: String,
    pub name: String,
    pub stops: Vec<String>,
    pub run_secs: u32,
}

/// One way's trips on one service type: a departure every `every_secs`
/// from `first_secs` through `last_secs`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct NewRouteTrips {
    pub direction: String,
    pub service_type: String,
    pub first_secs: u32,
    pub last_secs: u32,
    pub every_secs: u32,
}

/// The edits that a `create_route` stands for, in the order they apply.
fn create_route_edits(
    id: &str,
    name: &str,
    long_name: Option<&str>,
    directions: &[NewRouteDirection],
    trips: &[NewRouteTrips],
) -> Vec<NetworkEdit> {
    let pattern = |direction: &str| format!("{id}-{direction}");
    let mut edits = vec![
        NetworkEdit::AddRoute {
            id: Some(id.to_string()),
        },
        NetworkEdit::UpsertRoute {
            id: id.to_string(),
            route: Route {
                name: name.to_string(),
                long_name: long_name.filter(|l| !l.is_empty()).map(str::to_string),
                mode: Mode::Bus,
                ..Default::default()
            },
        },
    ];
    edits.extend(directions.iter().map(|d| NetworkEdit::SetDirection {
        route: id.to_string(),
        id: d.id.clone(),
        name: d.name.clone(),
    }));
    edits.extend(directions.iter().map(|d| NetworkEdit::AddPatternThrough {
        id: Some(pattern(&d.id)),
        route: id.to_string(),
        direction: Some(d.id.clone()),
        name: None,
        stops: d.stops.clone(),
        run_secs: d.run_secs,
    }));
    edits.extend(trips.iter().map(|t| NetworkEdit::SetHeadway {
        route: id.to_string(),
        direction: Some(t.direction.clone()),
        service_type: t.service_type.clone(),
        from_secs: t.first_secs,
        to_secs: t.last_secs + 1,
        headway_secs: t.every_secs,
        pattern: Some(pattern(&t.direction)),
    }));
    edits
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct CreatedEntity {
    pub kind: String,
    pub id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS, schemars::JsonSchema))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct EditError {
    pub index: usize,
    pub reason: String,
}

impl std::fmt::Display for EditError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "edit {}: {}", self.index, self.reason)
    }
}

pub fn apply_edits(network: &Network, edits: &[NetworkEdit]) -> Result<Network, EditError> {
    apply_edits_reporting(network, edits).map(|applied| applied.network)
}

pub fn apply_edits_reporting(
    network: &Network,
    edits: &[NetworkEdit],
) -> Result<Applied, EditError> {
    let mut next = network.clone();
    let mut created = Vec::new();
    let mut touched = Vec::new();
    let mut warnings = Vec::new();
    for (index, edit) in edits.iter().enumerate() {
        if let NetworkEdit::CreateRoute {
            id,
            name,
            long_name,
            directions,
            trips,
        } = edit
        {
            for part in create_route_edits(id, name, long_name.as_deref(), directions, trips) {
                if let Some(entity) =
                    apply_one(&mut next, &part).map_err(|reason| EditError { index, reason })?
                {
                    created.push(entity);
                }
            }
            continue;
        }
        let entity = match edit {
            NetworkEdit::DrawAlignment {
                pattern,
                points,
                redraw,
                id,
            } => draw_alignment(&mut next, pattern, points, *redraw, id, &mut touched, &mut warnings),
            NetworkEdit::RetireRoute { route } => retire_route(&mut next, route, &mut touched),
            NetworkEdit::ReplaceStop { from, to } => {
                gesture_stops::replace_stop(&mut next, from, to, &mut touched)
            }
            NetworkEdit::WithdrawStop { stop } => {
                gesture_stops::withdraw_stop(&mut next, stop, &mut touched)
            }
            NetworkEdit::ServeStop {
                route,
                direction,
                stop,
                pattern,
            } => gesture_stops::serve_stop(
                &mut next,
                route,
                direction.as_deref(),
                stop,
                pattern.as_deref(),
                &mut touched,
            ),
            _ => apply_one(&mut next, edit),
        }
        .map_err(|reason| EditError { index, reason })?;
        if let Some(entity) = entity {
            created.push(entity);
        }
    }
    Ok(Applied {
        network: next,
        created,
        touched,
        warnings,
    })
}

fn remove_trip(net: &mut Network, trip: &str) -> Result<(), String> {
    exists(net.trip(trip).is_some(), "trip", trip)?;
    timetable_edit::remove_trips(net, &[trip.to_string()].into_iter().collect());
    Ok(())
}

/// The route's trips go one at a time, as `remove_trip` takes them. Its
/// pattern trips, patterns and the route follow. A fare rule, an attribution
/// or a translation that still names the route refuses the whole edit.
fn retire_route(
    net: &mut Network,
    route: &str,
    touched: &mut Vec<TouchedEntity>,
) -> Result<Option<CreatedEntity>, String> {
    exists(net.routes.contains_key(route), "route", route)?;
    if let Some(rule) = net
        .fares
        .zone_fare_rules
        .iter()
        .find(|r| r.route.as_deref() == Some(route))
    {
        return Err(format!(
            "route {route} is named by a zone fare rule for fare {}",
            rule.fare
        ));
    }
    if net
        .attributions
        .iter()
        .any(|a| matches!(&a.scope, Some(AttributionScope::Route(r)) if r == route))
    {
        return Err(format!("route {route} is named by an attribution"));
    }
    if net
        .translations
        .iter()
        .any(|t| t.table == "routes" && t.record.as_deref() == Some(route))
    {
        return Err(format!("route {route} has a translation"));
    }
    let patterns: std::collections::BTreeSet<String> = net
        .patterns
        .iter()
        .filter(|(_, p)| p.route == route)
        .map(|(id, _)| id.clone())
        .collect();
    let trips: std::collections::BTreeSet<String> = net
        .pattern_trips
        .values()
        .filter(|pt| patterns.contains(&pt.pattern))
        .flat_map(|pt| pt.trips.iter().map(|t| t.id.clone()))
        .collect();
    for trip in &trips {
        remove_trip(net, trip)?;
    }
    net.pattern_trips
        .retain(|_, pt| !patterns.contains(&pt.pattern));
    net.patterns.retain(|id, _| !patterns.contains(id));
    net.routes.remove(route);
    touched.push(TouchedEntity {
        kind: "route".into(),
        id: route.into(),
    });
    Ok(None)
}

fn draw_alignment(
    net: &mut Network,
    pattern: &str,
    points: &[Coord],
    redraw: Redraw,
    id: &Option<String>,
    touched: &mut Vec<TouchedEntity>,
    warnings: &mut Vec<crate::error::NetworkWarning>,
) -> Result<Option<CreatedEntity>, String> {
    let current = net
        .patterns
        .get(pattern)
        .ok_or_else(|| format!("unknown pattern {pattern}"))?
        .alignment
        .clone();
    if points.len() < 2 {
        return Err(format!(
            "a line is two points or more; {} given",
            points.len()
        ));
    }
    if let Some(p) = points.iter().find(|p| {
        !(p.lat.is_finite() && p.lon.is_finite() && p.lat.abs() <= 90.0 && p.lon.abs() <= 180.0)
    }) {
        return Err(format!("point ({}, {}) is not on the globe", p.lat, p.lon));
    }
    let line = Alignment {
        points: points
            .iter()
            .map(|p| AlignmentPoint {
                lat: p.lat,
                lon: p.lon,
                distance: None,
            })
            .collect(),
        extra: Default::default(),
    };
    let (redrawn, created) = match (redraw, current) {
        (Redraw::All, Some(shared)) => {
            if id.is_some() {
                return Err(format!(
                    "redraw all keeps the alignment's id ({shared}); an id names a new line"
                ));
            }
            net.alignments.insert(shared.clone(), line);
            let on: Vec<String> = net
                .patterns
                .iter()
                .filter(|(_, p)| p.alignment.as_ref() == Some(&shared))
                .map(|(id, _)| id.clone())
                .collect();
            (on, None)
        }
        _ => {
            let new_id = mint(&net.alignments, id, "al", "alignment")?;
            net.alignments.insert(new_id.clone(), line);
            net.patterns.get_mut(pattern).expect("checked").alignment = Some(new_id.clone());
            (vec![pattern.to_string()], created("alignment", &new_id))
        }
    };
    for id in redrawn {
        warnings.extend(crate::measure::measure_pattern(net, &id));
        touched.push(TouchedEntity {
            kind: "pattern".into(),
            id,
        });
    }
    Ok(created)
}

/// A fork carries each weekly calendar that still runs in its last week to the period's end.
fn carry_calendars(net: &mut Network, through: Date) {
    // A range that starts after `through`, or a date past it, is outside the
    // calendar of the fork. It must not make a type look closed or
    // still running.
    let in_time = |r: &DateRange| r.start <= through;
    let weekly =
        |rule: &CalendarRule| rule.days != WeekdaySet::none() && rule.ranges.iter().any(in_time);
    let Some(calendar_end) = net
        .service_types
        .values()
        .flat_map(|t| {
            let weekly_end = weekly(&t.rule)
                .then(|| {
                    t.rule
                        .ranges
                        .iter()
                        .filter(|r| in_time(r))
                        .map(|r| r.end.min(through))
                        .max()
                })
                .flatten();
            let added = t
                .rule
                .exceptions
                .iter()
                .filter(|e| e.state == DayState::Added && e.date <= through)
                .map(|e| e.date);
            weekly_end.into_iter().chain(added)
        })
        .max()
    else {
        return;
    };
    let final_week = calendar_end - transit_date::Days::new(6);
    for service_type in net.service_types.values_mut() {
        let rule = &mut service_type.rule;
        if !weekly(rule) {
            continue;
        }
        if let Some(last) = rule
            .ranges
            .iter_mut()
            .filter(|r| r.start <= through)
            .max_by_key(|r| r.end)
        {
            if last.end >= final_week && last.end < through {
                last.end = through;
            }
        }
    }
}

/// The calendar of a fork is its period.
fn clip_calendars(net: &mut Network, from: Option<Date>, through: Option<Date>) {
    let inside = |d: Date| from.is_none_or(|f| d >= f) && through.is_none_or(|t| d <= t);
    for service_type in net.service_types.values_mut() {
        let rule = &mut service_type.rule;
        for r in &mut rule.ranges {
            if let Some(f) = from {
                r.start = r.start.max(f);
            }
            if let Some(t) = through {
                r.end = r.end.min(t);
            }
        }
        rule.ranges.retain(|r| r.start <= r.end);
        rule.exceptions.retain(|e| inside(e.date));
    }
}

fn mint<V>(
    map: &BTreeMap<String, V>,
    wanted: &Option<String>,
    prefix: &str,
    kind: &str,
) -> Result<String, String> {
    if let Some(id) = wanted {
        if map.contains_key(id) {
            return Err(format!("{kind} {id} already exists"));
        }
        return Ok(id.clone());
    }
    Ok((1..)
        .map(|n| format!("{prefix}{n}"))
        .find(|id| !map.contains_key(id))
        .expect("ids are unbounded"))
}

fn created(kind: &str, id: &str) -> Option<CreatedEntity> {
    Some(CreatedEntity {
        kind: kind.into(),
        id: id.into(),
    })
}

fn get_mut<'a, V>(
    map: &'a mut BTreeMap<String, V>,
    id: &str,
    kind: &str,
) -> Result<&'a mut V, String> {
    map.get_mut(id)
        .ok_or_else(|| format!("unknown {kind} {id}"))
}

fn at_mut<'a, T>(items: &'a mut [T], index: usize, what: &str) -> Result<&'a mut T, String> {
    let len = items.len();
    items
        .get_mut(index)
        .ok_or_else(|| format!("no {what} {index} (there are {len})"))
}

fn middle(pattern: &Pattern, id: &str, index: usize) -> Result<(), String> {
    if index == 0 || index + 1 >= pattern.stops.len() {
        return Err(format!(
            "visit {index} of pattern {id} is an endpoint (or absent) — endpoints stay"
        ));
    }
    Ok(())
}

fn timepoint_position(pattern: &Pattern, index: usize) -> usize {
    pattern.stops[..index]
        .iter()
        .filter(|s| s.timepoint)
        .count()
}

fn trip_mut<'a>(net: &'a mut Network, id: &str) -> Result<&'a mut Trip, String> {
    net.pattern_trips
        .values_mut()
        .flat_map(|pt| pt.trips.iter_mut())
        .find(|t| t.id == id)
        .ok_or_else(|| format!("unknown trip {id}"))
}

fn bands<'a>(net: &'a mut Network, trip: &str) -> Result<&'a mut Vec<HeadwayBand>, String> {
    match &mut trip_mut(net, trip)?.departs {
        Departs::Every { bands, .. } => Ok(bands),
        Departs::At { .. } => Err(format!("trip {trip} runs once, not at a frequency")),
    }
}

fn add_trip(
    net: &mut Network,
    pattern_trips: &str,
    id: &Option<String>,
    start: u32,
) -> Result<String, String> {
    let pt = net
        .pattern_trips
        .get(pattern_trips)
        .ok_or_else(|| format!("unknown pattern trips {pattern_trips}"))?;
    let pattern = net
        .patterns
        .get(&pt.pattern)
        .ok_or_else(|| format!("unknown pattern {}", pt.pattern))?;
    // The nearest trip comes before any profile. Every profile today is the
    // import's, and it times an evening trip like the earliest one (D-3).
    let nearest = net
        .pattern_trips
        .values()
        .filter(|p| p.pattern == pt.pattern)
        .flat_map(|p| p.trips.iter())
        .filter_map(|t| match t.departs {
            Departs::At { start_secs } => Some((start_secs, t)),
            _ => None,
        })
        .min_by_key(|(s, _)| (s.abs_diff(start), *s));
    let times = match nearest {
        Some((_, t)) => t.times.clone(),
        None => produce_times(pattern, start).ok_or_else(|| {
            format!(
                "pattern {} has no trip to copy and no timing profile to time a trip at {:02}:{:02}",
                pt.pattern,
                start / 3600,
                start % 3600 / 60
            )
        })?,
    };
    let id = match id {
        Some(id) if net.trip(id).is_some() => return Err(format!("trip {id} already exists")),
        Some(id) => id.clone(),
        None => timetable_edit::fresh_trip_id(
            net,
            &Default::default(),
            &format!("{pattern_trips}@{start}"),
        ),
    };
    net.pattern_trips
        .get_mut(pattern_trips)
        .expect("checked")
        .trips
        .push(Trip {
            id: id.clone(),
            departs: Departs::At { start_secs: start },
            times,
            ..Default::default()
        });
    Ok(id)
}

/// Layovers exist only between two trips of the block.
pub(crate) fn prune_layovers(block: &mut Block) {
    let trips = block.trips.len();
    block.layovers.retain(|l| l.after_trip + 1 < trips);
}

fn apply_one(net: &mut Network, edit: &NetworkEdit) -> Result<Option<CreatedEntity>, String> {
    if let Some(entity) = apply_gesture(net, edit)? {
        return Ok(entity);
    }
    match edit {
        NetworkEdit::SetPlan { plan, through } => {
            if let Some(through) = through {
                let through = Date::read(through)?;
                if let Some(from) = plan.effective_from.filter(|from| through < *from) {
                    return Err(format!(
                        "through {through} is before the pick's effective_from {from}"
                    ));
                }
                carry_calendars(net, through);
            }
            let through = through.as_deref().map(Date::read).transpose()?;
            clip_calendars(net, plan.effective_from, through);
            if let Some(p) = net.publisher.as_mut() {
                let compact = |d: Date| d.to_string().replace('-', "");
                if let Some(from) = plan.effective_from {
                    p.start_date = Some(compact(from));
                }
                if let Some(through) = through {
                    p.end_date = Some(compact(through));
                }
                p.version = None;
            }
            net.plan = plan.clone();
        }
        NetworkEdit::SetName { name } => net.name = name.clone(),
        NetworkEdit::UpsertStop { id, stop } => {
            net.stops.insert(id.clone(), stop.clone());
        }
        NetworkEdit::RemoveStop { id } => {
            exists(net.stops.contains_key(id), "stop", id)?;
            if let Some((p, _)) = net
                .patterns
                .iter()
                .find(|(_, p)| p.stops.iter().any(|s| &s.stop == id))
            {
                return Err(format!("stop {id} is visited by pattern {p}"));
            }
            if let Some((s, _)) = net
                .stops
                .iter()
                .find(|(_, s)| s.parent.as_ref() == Some(id))
            {
                return Err(format!("stop {id} is the parent of stop {s}"));
            }
            if let Some((b, _)) = net
                .blocks
                .iter()
                .find(|(_, b)| b.layovers.iter().any(|l| l.at.as_ref() == Some(id)))
            {
                return Err(format!("stop {id} is a layover point of block {b}"));
            }
            net.stops.remove(id);
        }
        NetworkEdit::UpsertRoute { id, route } => {
            net.routes.insert(id.clone(), route.clone());
        }
        NetworkEdit::RemoveRoute { id } => {
            exists(net.routes.contains_key(id), "route", id)?;
            if let Some((p, _)) = net.patterns.iter().find(|(_, p)| &p.route == id) {
                return Err(format!("route {id} carries pattern {p}"));
            }
            net.routes.remove(id);
        }
        NetworkEdit::UpsertPattern { id, pattern } => {
            net.patterns.insert(id.clone(), pattern.clone());
        }
        NetworkEdit::RemovePattern { id } => {
            exists(net.patterns.contains_key(id), "pattern", id)?;
            if let Some((s, _)) = net.pattern_trips.iter().find(|(_, s)| &s.pattern == id) {
                return Err(format!("pattern {id} is run by pattern trips {s}"));
            }
            net.patterns.remove(id);
        }
        NetworkEdit::UpsertServiceType { id, service_type } => {
            net.service_types.insert(id.clone(), service_type.clone());
        }
        NetworkEdit::RemoveServiceType { id } => {
            exists(net.service_types.contains_key(id), "service type", id)?;
            if let Some((s, _)) = net
                .pattern_trips
                .iter()
                .find(|(_, s)| &s.service_type == id)
            {
                return Err(format!("service type {id} governs pattern trips {s}"));
            }
            net.service_types.remove(id);
        }
        NetworkEdit::UpsertPatternTrips { id, pattern_trips } => {
            net.pattern_trips.insert(id.clone(), pattern_trips.clone());
        }
        NetworkEdit::RetimeTrip { trip, to_secs } => {
            let t = trip_mut(net, trip)?;
            if !matches!(t.departs, Departs::At { .. }) {
                return Err(format!(
                    "trip {trip} runs at a frequency — retime its bands instead"
                ));
            }
            t.departs = Departs::At {
                start_secs: *to_secs,
            };
        }
        NetworkEdit::RemoveTrip { trip } => remove_trip(net, trip)?,
        NetworkEdit::RemovePatternTrips { id } => {
            let pt = net
                .pattern_trips
                .get(id)
                .ok_or_else(|| format!("unknown pattern trips {id}"))?;
            let ids: std::collections::BTreeSet<&str> =
                pt.trips.iter().map(|t| t.id.as_str()).collect();
            // A trip that another row also holds stays reachable, so a block
            // that names it keeps a live reference.
            let elsewhere: std::collections::BTreeSet<&str> = net
                .pattern_trips
                .iter()
                .filter(|(other, _)| *other != id)
                .flat_map(|(_, p)| p.trips.iter().map(|t| t.id.as_str()))
                .collect();
            if let Some((b, _)) = net.blocks.iter().find(|(_, b)| {
                b.trips.iter().any(|t| {
                    ids.contains(t.trip.as_str()) && !elsewhere.contains(t.trip.as_str())
                })
            }) {
                return Err(format!("pattern trips {id} have trips in block {b}"));
            }
            net.pattern_trips.remove(id);
        }
        NetworkEdit::UpsertBlock { id, block } => {
            net.blocks.insert(id.clone(), block.clone());
        }
        NetworkEdit::RemoveBlock { id } => {
            exists(net.blocks.contains_key(id), "block", id)?;
            net.blocks.remove(id);
        }
        NetworkEdit::UpsertAlignment { id, alignment } => {
            net.alignments.insert(id.clone(), alignment.clone());
        }
        NetworkEdit::RemoveAlignment { id } => {
            exists(net.alignments.contains_key(id), "alignment", id)?;
            if let Some((p, _)) = net
                .patterns
                .iter()
                .find(|(_, p)| p.alignment.as_ref() == Some(id))
            {
                return Err(format!("alignment {id} is run by pattern {p}"));
            }
            net.alignments.remove(id);
        }
        NetworkEdit::UpsertOperator { id, operator } => {
            net.operators.insert(id.clone(), operator.clone());
        }
        NetworkEdit::RemoveOperator { id } => {
            exists(net.operators.contains_key(id), "operator", id)?;
            if let Some((r, _)) = net
                .routes
                .iter()
                .find(|(_, r)| r.operator.as_ref() == Some(id))
            {
                return Err(format!("operator {id} runs route {r}"));
            }
            if let Some((f, _)) = net
                .fares
                .zone_fares
                .iter()
                .find(|(_, f)| f.operator.as_ref() == Some(id))
            {
                return Err(format!("operator {id} sets fare {f}"));
            }
            if net
                .attributions
                .iter()
                .any(|a| matches!(&a.scope, Some(AttributionScope::Operator(o)) if o == id))
            {
                return Err(format!("operator {id} is named by an attribution"));
            }
            net.operators.remove(id);
        }
        NetworkEdit::SetPublisher { publisher } => net.publisher = publisher.clone(),
        NetworkEdit::SetFares { fares } => net.fares = fares.clone(),
        _ => {
            unreachable!(
                "gestures apply in apply_gesture; draw_alignment and retire_route in apply_edits_reporting"
            )
        }
    }
    Ok(None)
}

/// The gesture-level edits. `Ok(None)` means the edit is not a gesture, and
/// the entity-level match applies it. `Ok(Some(created))` means applied.
fn apply_gesture(
    net: &mut Network,
    edit: &NetworkEdit,
) -> Result<Option<Option<CreatedEntity>>, String> {
    for apply in [
        gesture_entities::apply,
        gesture_patterns::apply,
        gesture_timing::apply,
        gesture_service::apply,
        gesture_trips::apply,
    ] {
        if let Some(created) = apply(net, edit)? {
            return Ok(Some(created));
        }
    }
    Ok(None)
}

fn exists(present: bool, kind: &str, id: &str) -> Result<(), String> {
    if present {
        Ok(())
    } else {
        Err(format!("unknown {kind} {id}"))
    }
}
