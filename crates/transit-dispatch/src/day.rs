#[cfg(feature = "bindings")]
use crate::{
    cancel_day, materialize, patch_day, Diversion, EditRecord, MaterializedTrip, Network,
    TripCancel,
};
use transit_date::Date;

#[derive(Debug, Clone)]
pub struct DayEdits {
    pub base: Vec<MaterializedTrip>,
    pub diversions: Vec<Diversion>,
    pub cancels: Vec<TripCancel>,
}

#[derive(Debug, Clone)]
pub struct Day {
    pub trips: Vec<MaterializedTrip>,
    pub edits: Option<DayEdits>,
}

pub fn day(
    network: &Network,
    date: Date,
    records: &[EditRecord],
) -> Result<Day, transit_network::NetworkError> {
    let base = materialize(network, date)?;
    let diversions = transit_sync::in_force_on(records, date);
    let cancels = transit_sync::cancels_in_force_on(records, date);
    if diversions.is_empty() && cancels.is_empty() {
        return Ok(Day {
            trips: base,
            edits: None,
        });
    }
    let trips = cancel_day(&patch_day(&base, &diversions), &cancels);
    Ok(Day {
        trips,
        edits: Some(DayEdits {
            base,
            diversions,
            cancels,
        }),
    })
}

pub fn day_key(network_hash: &str, edits_hash: Option<&str>, date: &str) -> String {
    format!("{network_hash}|{}|{date}", edits_hash.unwrap_or("-"))
}

/// Read a request's date before any document, so a date that does not parse
/// is the caller's error and not a missing document.
pub fn day_date(date: &str) -> Result<Date, String> {
    Date::read(date)
}

/// Every capability computes the day here, under [`day_key`], so one assembly
/// caches one copy.
pub fn day_of(network: &Network, records: &[EditRecord], date: Date) -> Result<Day, String> {
    day(network, date, records).map_err(|e| format!("the network does not materialize: {e}"))
}
