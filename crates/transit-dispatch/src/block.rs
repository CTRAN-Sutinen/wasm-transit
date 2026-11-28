#[cfg(feature = "bindings")]
use ts_rs::TS;

use crate::{route_name, LiveDay, MaterializedTrip, Network};

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct BlockChainTrip {
    /// A frequency trip's instances share it.
    pub trip: String,
    pub pattern_trips: String,
    pub start_secs: u32,
    pub route: String,
    pub route_name: String,
    pub pattern: String,
    pub runs: bool,
    pub first_stop: String,
    pub last_stop: String,
    pub end_secs: Option<u32>,
    pub live_end_delay_secs: Option<i32>,
    pub layover_after_secs: Option<u32>,
    /// The lateness is the live delay when predicted (D-18), else what the
    /// edits added.
    pub layover_remaining_secs: Option<i64>,
    pub layover_health: Option<LayoverHealth>,
}

/// A frequency trip is every instance it runs, back to back.
pub fn block_chain(
    network: &Network,
    day: &[MaterializedTrip],
    block_id: &str,
    tight_secs: u32,
    live: Option<&LiveDay>,
) -> Vec<BlockChainTrip> {
    let Some(block) = network.blocks.get(block_id) else {
        return Vec::new();
    };
    let mut rows = Vec::with_capacity(block.trips.len());
    for (index, trip_ref) in block.trips.iter().enumerate() {
        let stored = network.trip(&trip_ref.trip);
        let mut runs: Vec<&MaterializedTrip> =
            day.iter().filter(|t| t.trip == trip_ref.trip).collect();
        runs.sort_by_key(|t| t.start_secs);
        let layover = block
            .layovers
            .iter()
            .find(|l| l.after_trip == index)
            .map(|l| l.secs);
        if runs.is_empty() {
            rows.push(BlockChainTrip {
                trip: trip_ref.trip.clone(),
                pattern_trips: stored
                    .map(|(key, _, _)| key.to_string())
                    .unwrap_or_default(),
                start_secs: stored
                    .and_then(|(_, _, t)| t.departs.first_start())
                    .unwrap_or(0),
                route: String::new(),
                route_name: String::new(),
                pattern: String::new(),
                runs: false,
                first_stop: String::new(),
                last_stop: String::new(),
                end_secs: None,
                live_end_delay_secs: None,
                layover_after_secs: layover,
                layover_remaining_secs: None,
                layover_health: None,
            });
            continue;
        }
        let last = runs.len() - 1;
        for (k, trip) in runs.into_iter().enumerate() {
            let effective_end = trip
                .stop_times
                .last()
                .map(|st| st.arrival_secs.max(st.departure_secs));
            // The authored end, which the layover was authored against.
            let authored_end = stored
                .and_then(|(_, _, t)| transit_network::trip_arrival_end_secs(t, trip.start_secs));
            let live_delay = match (live, trip.stop_times.last(), authored_end) {
                (Some(live), Some(st), Some(published)) => live
                    .visit(&trip.trip, trip.start_secs, &st.stop, published)
                    .and_then(|v| v.arrival_delay.or(v.departure_delay)),
                _ => None,
            };
            let delay = match (live_delay, effective_end, authored_end) {
                (Some(d), _, _) => d as i64,
                (None, Some(e), Some(a)) => e as i64 - a as i64,
                _ => 0,
            };
            // Only the last instance carries the layover.
            let layover = if k == last { layover } else { None };
            let layover_remaining = layover.map(|secs| secs as i64 - delay);
            rows.push(BlockChainTrip {
                trip: trip_ref.trip.clone(),
                pattern_trips: trip.pattern_trips.clone(),
                start_secs: trip.start_secs,
                route: trip.route.clone(),
                route_name: route_name(network, &trip.route),
                pattern: trip.pattern.clone(),
                runs: true,
                first_stop: trip
                    .stop_times
                    .first()
                    .map(|st| st.stop.clone())
                    .unwrap_or_default(),
                last_stop: trip
                    .stop_times
                    .last()
                    .map(|st| st.stop.clone())
                    .unwrap_or_default(),
                end_secs: effective_end,
                live_end_delay_secs: live_delay,
                layover_after_secs: layover,
                layover_remaining_secs: layover_remaining,
                layover_health: layover_remaining.map(|r| layover_health(r, tight_secs)),
            });
        }
    }
    rows
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
#[serde(rename_all = "snake_case")]
pub enum LayoverHealth {
    Ok,
    Tight,
    Overlap,
}

pub const TIGHT_LAYOVER_SECS: u32 = 300;

pub fn layover_health(remaining_secs: i64, tight_secs: u32) -> LayoverHealth {
    if remaining_secs < 0 {
        LayoverHealth::Overlap
    } else if remaining_secs < tight_secs as i64 {
        LayoverHealth::Tight
    } else {
        LayoverHealth::Ok
    }
}
