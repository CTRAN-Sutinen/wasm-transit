use super::*;

pub(super) fn apply(
    net: &mut Network,
    edit: &NetworkEdit,
) -> Result<Option<Option<CreatedEntity>>, String> {
    let created = match edit {
        NetworkEdit::AddTrip {
            pattern_trips,
            id,
            start_secs,
        } => {
            let id = add_trip(net, pattern_trips, id, *start_secs)?;
            created("trip", &id)
        }
        NetworkEdit::SetBand {
            trip,
            index,
            start_secs,
            end_secs,
            headway_secs,
        } => {
            let band = at_mut(bands(net, trip)?, *index, "band")?;
            if let Some(s) = start_secs {
                band.start_secs = *s;
            }
            if let Some(e) = end_secs {
                band.end_secs = *e;
            }
            if let Some(h) = headway_secs {
                band.headway_secs = *h;
            }
            None
        }
        NetworkEdit::AddBand { trip } => {
            let bands = bands(net, trip)?;
            let start = bands.last().map(|b| b.end_secs).unwrap_or(6 * 3600);
            bands.push(HeadwayBand {
                start_secs: start,
                end_secs: start + 3 * 3600,
                headway_secs: 900,
                extra: Default::default(),
            });
            None
        }
        NetworkEdit::RemoveBand { trip, index } => {
            let bands = bands(net, trip)?;
            if bands.len() <= 1 {
                return Err(format!("trip {trip} keeps at least one band"));
            }
            at_mut(bands, *index, "band")?;
            bands.remove(*index);
            None
        }
        NetworkEdit::AddBlockTrip { block, trip } => {
            exists(net.trip(&trip.trip).is_some(), "trip", &trip.trip)?;
            let first: std::collections::BTreeMap<String, u32> = net
                .trips()
                .map(|(_, _, t)| (t.id.clone(), t.departs.first_start().unwrap_or(0)))
                .collect();
            let b = get_mut(&mut net.blocks, block, "block")?;
            let before = b.trips.clone();
            b.trips.push(trip.clone());
            b.trips.sort_by(|a, c| {
                first
                    .get(&a.trip)
                    .cmp(&first.get(&c.trip))
                    .then_with(|| a.trip.cmp(&c.trip))
            });
            timetable_edit::reindex_layovers(b, &before);
            None
        }
        NetworkEdit::RemoveBlockTrip { block, index } => {
            let b = get_mut(&mut net.blocks, block, "block")?;
            at_mut(&mut b.trips, *index, "trip")?;
            let before = b.trips.clone();
            b.trips.remove(*index);
            timetable_edit::reindex_layovers(b, &before);
            None
        }
        NetworkEdit::SetLayover {
            block,
            after_trip,
            secs,
        } => {
            let b = get_mut(&mut net.blocks, block, "block")?;
            if after_trip + 1 >= b.trips.len() {
                return Err(format!("block {block} has no trip after trip {after_trip} — a layover sits between two"));
            }
            match (
                secs,
                b.layovers.iter_mut().find(|l| l.after_trip == *after_trip),
            ) {
                (None, _) => b.layovers.retain(|l| l.after_trip != *after_trip),
                (Some(s), Some(existing)) => existing.secs = *s,
                (Some(s), None) => b.layovers.push(Layover {
                    after_trip: *after_trip,
                    secs: *s,
                    at: None,
                    extra: Default::default(),
                }),
            }
            None
        }
        _ => return Ok(None),
    };
    Ok(Some(created))
}
