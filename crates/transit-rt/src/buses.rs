//! Both answers find the next stop by one rule ([`next_visit`]), so a bus's
//! row and its trip agree (tests/buses_law_test; cap-rt/OPS.md `route_buses`).

use serde::Serialize;
use transit_live::{classify, LiveDay, LiveStatus, LiveTrip, LiveVehicle, OnTimeWindow};
use transit_network::{trip_instance, MaterializedTrip, Network};
#[cfg(feature = "bindings")]
use ts_rs::TS;

use crate::progress::StopName;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct BusVehicle {
    pub key: String,
    pub vehicle_id: Option<String>,
    pub label: Option<String>,
    pub lat: f64,
    pub lon: f64,
    pub bearing: Option<f32>,
    /// The trip the bus runs. Another trip of the row's block while the bus
    /// finishes the trip before.
    pub trip: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct NextStop {
    pub stop: StopName,
    /// The index of the visit in the trip's stops.
    pub index: u32,
    pub scheduled_secs: u32,
    pub expected_secs: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct RouteBus {
    pub key: String,
    /// None for a late trip that no bus reports on, by itself or by its
    /// block.
    pub vehicle: Option<BusVehicle>,
    pub trip: Option<String>,
    /// "YYYY-MM-DD", the instance's service date.
    pub date: Option<String>,
    pub start_secs: Option<u32>,
    pub headsign: Option<String>,
    /// At the next stop, else the trip's worst stated delay.
    pub delay_secs: Option<i32>,
    pub status: LiveStatus,
    pub next: Option<NextStop>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct BusStop {
    pub stop: StopName,
    pub scheduled_arrival: u32,
    pub scheduled_departure: u32,
    /// Only where the live document predicts the visit.
    pub expected_secs: Option<u32>,
    pub delay_secs: Option<i32>,
    pub skipped: bool,
    pub timepoint: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct BusTrip {
    pub trip: String,
    pub date: String,
    pub start_secs: u32,
    pub route: String,
    pub route_name: Option<String>,
    pub headsign: Option<String>,
    pub vehicle: Option<BusVehicle>,
    pub canceled: bool,
    pub delay_secs: Option<i32>,
    pub status: LiveStatus,
    pub next: Option<NextStop>,
    pub stops: Vec<BusStop>,
}

/// The host's moment: `now_secs` after `date`'s anchor, and the same instant
/// on the date before (`previous`: that date and the moment on its own clock,
/// past 86400), whose after-midnight trips still run.
#[derive(Debug, Clone, Copy)]
pub struct Moment<'a> {
    pub date: &'a str,
    pub now_secs: u32,
    pub previous: Option<(&'a str, u32)>,
}

impl Moment<'_> {
    fn now_on(&self, on: &str) -> Option<u32> {
        if on == self.date {
            return Some(self.now_secs);
        }
        self.previous.filter(|(d, _)| *d == on).map(|(_, s)| s)
    }

    fn days(&self) -> impl Iterator<Item = &str> {
        std::iter::once(self.date).chain(self.previous.map(|(d, _)| d))
    }
}

fn live_visit<'a>(
    trip: Option<&'a LiveTrip>,
    stop: &str,
    departure: u32,
) -> Option<&'a transit_live::LiveStop> {
    trip?
        .stops
        .iter()
        .find(|s| s.stop == stop && s.scheduled_departure == Some(departure))
}

fn next_visit(
    instance: &MaterializedTrip,
    live: Option<&LiveTrip>,
    vehicle_stop: Option<&str>,
    now: u32,
) -> Option<usize> {
    let visits = &instance.stop_times;
    let at = |k: usize| live_visit(live, &visits[k].stop, visits[k].departure_secs);
    let expected = |k: usize| {
        at(k)
            .and_then(|s| s.predicted_departure)
            .unwrap_or(visits[k].departure_secs)
    };
    let open = |k: usize| !at(k).is_some_and(|s| s.skipped) && expected(k) >= now;
    if let Some(stop) = vehicle_stop {
        if let Some(k) = (0..visits.len()).find(|&k| visits[k].stop == stop && open(k)) {
            return Some(k);
        }
    }
    let floor = live
        .and_then(|t| t.stops.first())
        .and_then(|first| {
            (0..visits.len()).find(|&k| {
                visits[k].stop == first.stop
                    && Some(visits[k].departure_secs) == first.scheduled_departure
            })
        })
        .unwrap_or(0);
    (floor..visits.len()).find(|&k| open(k))
}

fn stop_name(network: &Network, id: &str) -> StopName {
    StopName {
        id: id.to_string(),
        name: network.stops.get(id).map(|s| s.name.clone()),
    }
}

fn headsign(network: &Network, instance: &MaterializedTrip) -> Option<String> {
    network
        .trip(&instance.trip)
        .and_then(|(_, _, t)| t.headsign.clone())
        .or_else(|| {
            instance
                .stop_times
                .last()
                .and_then(|s| network.stops.get(s.stop.as_str()))
                .map(|s| s.name.clone())
        })
}

fn block_of(network: &Network, trip: &str) -> Option<String> {
    network
        .blocks
        .iter()
        .find(|(_, b)| b.trips.iter().any(|r| r.trip == trip))
        .map(|(id, _)| id.clone())
}

fn bus_vehicle(v: &LiveVehicle) -> BusVehicle {
    BusVehicle {
        key: v.key.clone(),
        vehicle_id: v.vehicle_id.clone(),
        label: v.label.clone(),
        lat: v.lat,
        lon: v.lon,
        bearing: v.bearing,
        trip: v.trip.clone(),
    }
}

struct Progress {
    next: Option<NextStop>,
    delay_secs: Option<i32>,
    status: LiveStatus,
}

fn progress(
    network: &Network,
    instance: &MaterializedTrip,
    live: Option<&LiveTrip>,
    vehicle_stop: Option<&str>,
    now: u32,
    window: &OnTimeWindow,
) -> Progress {
    let k = next_visit(instance, live, vehicle_stop, now);
    let next = k.map(|k| {
        let v = &instance.stop_times[k];
        let at = live_visit(live, &v.stop, v.departure_secs);
        NextStop {
            stop: stop_name(network, &v.stop),
            index: k as u32,
            scheduled_secs: v.departure_secs,
            expected_secs: at
                .and_then(|s| s.predicted_departure)
                .unwrap_or(v.departure_secs),
        }
    });
    let delay_secs = match k {
        Some(k) => {
            let v = &instance.stop_times[k];
            live_visit(live, &v.stop, v.departure_secs)
                .and_then(|s| s.departure_delay.or(s.arrival_delay))
        }
        None => live.and_then(|t| t.worst_delay_secs),
    };
    Progress {
        next,
        delay_secs,
        status: classify(delay_secs, window),
    }
}

fn find_trip<'a>(day: &'a LiveDay, trip: &str, start_secs: u32) -> Option<&'a LiveTrip> {
    day.trips
        .iter()
        .find(|t| t.trip == trip && t.start_secs == start_secs)
}

pub fn route_buses(network: &Network, live: &LiveDay, route: &str, at: Moment) -> Vec<RouteBus> {
    let mut rows = Vec::new();
    let mut covered = std::collections::BTreeSet::new();
    for on in at.days() {
        let Some(now) = at.now_on(on) else { continue };
        let day = live.on(on, at.date);
        for v in day
            .vehicles
            .iter()
            .filter(|v| v.route.as_deref() == Some(route))
        {
            let instance = v
                .trip
                .as_deref()
                .zip(v.start_secs)
                .and_then(|(t, s)| trip_instance(network, t, s));
            let Some(instance) = instance else {
                rows.push(RouteBus {
                    key: v.key.clone(),
                    vehicle: Some(bus_vehicle(v)),
                    trip: None,
                    date: None,
                    start_secs: None,
                    headsign: None,
                    delay_secs: None,
                    status: LiveStatus::NoPrediction,
                    next: None,
                });
                continue;
            };
            let lt = find_trip(&day, &instance.trip, instance.start_secs);
            let p = progress(
                network,
                &instance,
                lt,
                v.next_stop.as_deref(),
                now,
                &live.window,
            );
            covered.insert((on.to_string(), instance.trip.clone(), instance.start_secs));
            rows.push(RouteBus {
                key: v.key.clone(),
                vehicle: Some(bus_vehicle(v)),
                trip: Some(instance.trip.clone()),
                date: Some(on.to_string()),
                start_secs: Some(instance.start_secs),
                headsign: headsign(network, &instance),
                delay_secs: p.delay_secs,
                status: p.status,
                next: p.next,
            });
        }
    }
    for on in at.days() {
        let Some(now) = at.now_on(on) else { continue };
        let day = live.on(on, at.date);
        for t in &day.trips {
            let late = matches!(t.status, LiveStatus::Late | LiveStatus::VeryLate);
            let of_route = t.route.as_deref() == Some(route);
            if !late || !of_route || t.canceled {
                continue;
            }
            if !covered.insert((on.to_string(), t.trip.clone(), t.start_secs)) {
                continue;
            }
            let Some(instance) = trip_instance(network, &t.trip, t.start_secs) else {
                continue;
            };
            let block = block_of(network, &t.trip);
            let bus = block.as_deref().and_then(|b| {
                live.vehicles.iter().find(|v| {
                    v.trip
                        .as_deref()
                        .is_some_and(|vt| block_of(network, vt).as_deref() == Some(b))
                })
            });
            let p = progress(network, &instance, Some(t), None, now, &live.window);
            rows.push(RouteBus {
                key: format!("{}@{}", t.trip, t.start_secs),
                vehicle: bus.map(bus_vehicle),
                trip: Some(t.trip.clone()),
                date: Some(on.to_string()),
                start_secs: Some(t.start_secs),
                headsign: headsign(network, &instance),
                delay_secs: p.delay_secs,
                status: p.status,
                next: p.next,
            });
        }
    }
    rows.sort_by(|a, b| {
        b.delay_secs
            .is_some()
            .cmp(&a.delay_secs.is_some())
            .then(b.delay_secs.cmp(&a.delay_secs))
            .then_with(|| a.key.cmp(&b.key))
    });
    rows
}

pub fn bus_trip(
    network: &Network,
    live: Option<&LiveDay>,
    trip: &str,
    start_secs: u32,
    on: &str,
    at: Moment,
) -> Option<BusTrip> {
    let now = at.now_on(on)?;
    let instance = trip_instance(network, trip, start_secs)?;
    let day = live.map(|l| l.on(on, at.date));
    let lt = day.as_ref().and_then(|d| find_trip(d, trip, start_secs));
    let vehicle = day.as_ref().and_then(|d| {
        d.vehicles
            .iter()
            .find(|v| v.trip.as_deref() == Some(trip) && v.start_secs == Some(start_secs))
    });
    let window = live.map(|l| l.window).unwrap_or_default();
    let p = progress(
        network,
        &instance,
        lt,
        vehicle.and_then(|v| v.next_stop.as_deref()),
        now,
        &window,
    );
    let stops = instance
        .stop_times
        .iter()
        .map(|v| {
            let at = live_visit(lt, &v.stop, v.departure_secs);
            BusStop {
                stop: stop_name(network, &v.stop),
                scheduled_arrival: v.arrival_secs,
                scheduled_departure: v.departure_secs,
                expected_secs: at
                    .filter(|s| !s.skipped)
                    .and_then(|s| s.predicted_departure),
                delay_secs: at.and_then(|s| s.departure_delay.or(s.arrival_delay)),
                skipped: at.is_some_and(|s| s.skipped),
                timepoint: v.timepoint,
            }
        })
        .collect();
    Some(BusTrip {
        trip: instance.trip.clone(),
        date: on.to_string(),
        start_secs: instance.start_secs,
        route_name: network
            .routes
            .get(instance.route.as_str())
            .map(|r| r.label().to_string()),
        route: instance.route.clone(),
        headsign: headsign(network, &instance),
        vehicle: vehicle.map(bus_vehicle),
        canceled: lt.is_some_and(|t| t.canceled),
        delay_secs: p.delay_secs,
        status: p.status,
        next: p.next,
        stops,
    })
}
