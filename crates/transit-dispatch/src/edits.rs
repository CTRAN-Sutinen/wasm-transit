use crate::{anchor_positions, Diversion, MaterializedTrip, TripCancel};

/// A trip matches when it has the route and both anchors in order. The model
/// has no GTFS direction. The pattern is the direction.
///
/// The day carries no geometry. `geometry::trip_path` splices the detour
/// polyline in where the trip is drawn. Edits apply in the order given.
pub fn patch_day(day: &[MaterializedTrip], diversions: &[Diversion]) -> Vec<MaterializedTrip> {
    let mut out = day.to_vec();
    for d in diversions {
        for trip in &mut out {
            if trip.route != d.route_id {
                continue;
            }
            patch_trip(trip, d);
        }
    }
    out
}

fn patch_trip(trip: &mut MaterializedTrip, d: &Diversion) {
    let Some((p0, p1)) = anchor_positions(&trip.stop_times, d) else {
        return;
    };
    trip.stop_times = std::mem::take(&mut trip.stop_times)
        .into_iter()
        .enumerate()
        .filter_map(|(i, st)| {
            let interior = i > p0 && i < p1;
            if interior && d.skipped_stops.iter().any(|s| s == &st.stop) {
                None
            } else {
                Some(st)
            }
        })
        .collect();
    // The detour's time lands on the last anchor and after it. An earlier
    // edit may have moved the anchors, so locate them again.
    if d.added_secs > 0 {
        if let Some((_, p1)) = anchor_positions(&trip.stop_times, d) {
            for st in &mut trip.stop_times[p1..] {
                st.arrival_secs += d.added_secs;
                st.departure_secs += d.added_secs;
            }
        }
    }
}

pub fn cancel_day(day: &[MaterializedTrip], cancels: &[TripCancel]) -> Vec<MaterializedTrip> {
    day.iter()
        .filter(|t| !cancels.iter().any(|c| c.cancels(&t.trip, t.start_secs)))
        .cloned()
        .collect()
}
