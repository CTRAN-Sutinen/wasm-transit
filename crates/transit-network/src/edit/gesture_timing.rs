use super::*;

pub(super) fn apply(
    net: &mut Network,
    edit: &NetworkEdit,
) -> Result<Option<Option<CreatedEntity>>, String> {
    let created = match edit {
        NetworkEdit::SetHeadway {
            route,
            direction,
            service_type,
            from_secs,
            to_secs,
            headway_secs,
            pattern,
        } => timetable_edit::set_headway(
            net,
            route,
            direction.as_deref(),
            service_type,
            *from_secs,
            *to_secs,
            *headway_secs,
            pattern.as_deref(),
        )?,
        NetworkEdit::SetSpan {
            route,
            direction,
            service_type,
            first_secs,
            last_secs,
            headway_secs,
        } => timetable_edit::set_span(
            net,
            route,
            direction.as_deref(),
            service_type,
            *first_secs,
            *last_secs,
            *headway_secs,
        )?,
        NetworkEdit::AdjustRunningTime {
            route,
            direction,
            service_type,
            from_secs,
            to_secs,
            delta_secs,
        } => timetable_edit::adjust_running_time(
            net,
            route,
            direction.as_deref(),
            service_type,
            *from_secs,
            *to_secs,
            *delta_secs,
        )?,
        NetworkEdit::InterpolateStopTimes {
            pattern,
            round_secs,
        } => {
            timetable_edit::interpolate_stop_times(net, pattern, round_secs.unwrap_or(60))?;
            None
        }
        NetworkEdit::ToggleTimepoint { pattern, index } => {
            let before = net.patterns.get(pattern).cloned();
            let p = get_mut(&mut net.patterns, pattern, "pattern")?;
            middle(p, pattern, *index)?;
            let position = timepoint_position(p, *index);
            let turning_off = p.stops[*index].timepoint;
            p.stops[*index].timepoint = !turning_off;
            for profile in &mut p.timing {
                let times = &mut profile.at_timepoints;
                if turning_off {
                    if position < times.len() {
                        times.remove(position);
                    }
                } else {
                    let prev = if position > 0 {
                        times.get(position - 1).copied().unwrap_or(0)
                    } else {
                        0
                    };
                    let next = times.get(position).copied().unwrap_or(prev);
                    times.insert(position.min(times.len()), (prev + next).div_ceil(2));
                }
            }
            // A timepoint is exact on every trip. A trip that left the stop
            // unscheduled gets the time where it materialized.
            if !turning_off {
                let before = before.expect("found above");
                for trip in timetable_edit::pattern_trips_mut(net, pattern) {
                    let Ok(at) = crate::materialize::offsets(&before, trip) else {
                        continue;
                    };
                    let (a, d) = at[*index];
                    let o: &mut StopOffset = &mut trip.times[*index];
                    o.arrival_secs.get_or_insert(a);
                    o.departure_secs.get_or_insert(d);
                }
            }
            None
        }
        NetworkEdit::AddTimingProfile { pattern } => {
            let p = get_mut(&mut net.patterns, pattern, "pattern")?;
            let (start, times) = match p.timing.last() {
                Some(last) => (last.end_secs, last.at_timepoints.clone()),
                None => (0, vec![0; p.stops.iter().filter(|s| s.timepoint).count()]),
            };
            p.timing.push(TimingProfile {
                start_secs: start,
                end_secs: start + 6 * 3600,
                at_timepoints: times,
                extra: Default::default(),
            });
            None
        }
        NetworkEdit::RemoveTimingProfile { pattern, index } => {
            let p = get_mut(&mut net.patterns, pattern, "pattern")?;
            if p.timing.len() <= 1 {
                return Err(format!(
                    "pattern {pattern} keeps at least one timing profile"
                ));
            }
            at_mut(&mut p.timing, *index, "timing profile")?;
            p.timing.remove(*index);
            None
        }
        NetworkEdit::SetTimingProfile {
            pattern,
            index,
            start_secs,
            end_secs,
        } => {
            let profile = at_mut(
                &mut get_mut(&mut net.patterns, pattern, "pattern")?.timing,
                *index,
                "timing profile",
            )?;
            if let Some(s) = start_secs {
                profile.start_secs = *s;
            }
            if let Some(e) = end_secs {
                profile.end_secs = *e;
            }
            None
        }
        NetworkEdit::SetTimepointTime {
            pattern,
            profile,
            timepoint,
            secs,
        } => {
            let profile = at_mut(
                &mut get_mut(&mut net.patterns, pattern, "pattern")?.timing,
                *profile,
                "timing profile",
            )?;
            *at_mut(&mut profile.at_timepoints, *timepoint, "timepoint")? = *secs;
            None
        }
        _ => return Ok(None),
    };
    Ok(Some(created))
}
