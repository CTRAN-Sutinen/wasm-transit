use super::*;

fn touch(touched: &mut Vec<TouchedEntity>, kind: &str, id: &str) {
    touched.push(TouchedEntity {
        kind: kind.into(),
        id: id.into(),
    });
}

/// Every visit to `from` becomes a visit to `to`, re-measured from where
/// `from` stood, and every layover at `from` is at `to`. It is refused when
/// no pattern visits `from`, or where `to` would be visited twice in a row.
pub(super) fn replace_stop(
    net: &mut Network,
    from: &str,
    to: &str,
    touched: &mut Vec<TouchedEntity>,
) -> Result<Option<CreatedEntity>, String> {
    exists(net.stops.contains_key(from), "stop", from)?;
    exists(net.stops.contains_key(to), "stop", to)?;
    if from == to {
        return Err(format!("stop {from} cannot replace itself"));
    }
    if !net.stops[to].kind.is_stop() {
        return Err(format!("{to} is a station: a bus visits its stops"));
    }
    let was = Coord {
        lat: net.stops[from].lat,
        lon: net.stops[from].lon,
    };
    let patterns: Vec<String> = net
        .patterns
        .iter()
        .filter(|(_, p)| p.stops.iter().any(|v| v.stop == from))
        .map(|(id, _)| id.clone())
        .collect();
    if patterns.is_empty() {
        return Err(format!("no pattern visits stop {from}"));
    }
    for pid in &patterns {
        let stops = &net.patterns[pid].stops;
        let named = |i: usize| -> &str {
            if stops[i].stop == from { to } else { &stops[i].stop }
        };
        if (1..stops.len()).any(|i| named(i - 1) == named(i)) {
            return Err(format!("pattern {pid} would visit {to} twice in a row"));
        }
    }
    for pid in &patterns {
        let p = net.patterns.get_mut(pid).expect("listed");
        let mut points = vec![None; p.stops.len()];
        for (k, v) in p.stops.iter_mut().enumerate().filter(|(_, v)| v.stop == from) {
            v.stop = to.to_string();
            points[k] = Some(was);
        }
        crate::measure::remeasure_pattern(net, pid, &points);
        touch(touched, "pattern", pid);
    }
    for (bid, block) in &mut net.blocks {
        let mut moved = false;
        for layover in block.layovers.iter_mut().filter(|l| l.at.as_deref() == Some(from)) {
            layover.at = Some(to.to_string());
            moved = true;
        }
        if moved {
            touch(touched, "block", bid);
        }
    }
    Ok(None)
}

/// No pattern visits `stop` any more. It is refused when no pattern visits
/// it, or while it ends one.
pub(super) fn withdraw_stop(
    net: &mut Network,
    stop: &str,
    touched: &mut Vec<TouchedEntity>,
) -> Result<Option<CreatedEntity>, String> {
    exists(net.stops.contains_key(stop), "stop", stop)?;
    let patterns: Vec<String> = net
        .patterns
        .iter()
        .filter(|(_, p)| p.stops.iter().any(|v| v.stop == stop))
        .map(|(id, _)| id.clone())
        .collect();
    if patterns.is_empty() {
        return Err(format!("no pattern visits stop {stop}"));
    }
    for pid in &patterns {
        let p = &net.patterns[pid];
        if p.stops.first().is_some_and(|v| v.stop == stop)
            || p.stops.last().is_some_and(|v| v.stop == stop)
        {
            return Err(format!("stop {stop} ends pattern {pid} — endpoints stay"));
        }
    }
    for pid in &patterns {
        while let Some(i) = net.patterns[pid].stops.iter().position(|v| v.stop == stop) {
            remove_visit(net, pid, i);
        }
        touch(touched, "pattern", pid);
    }
    Ok(None)
}

/// Drops visit `i` of `pattern`, its timepoint entry in every profile, and
/// its time on every trip.
fn remove_visit(net: &mut Network, pattern: &str, i: usize) {
    let p = net.patterns.get_mut(pattern).expect("listed");
    let position = p.stops[..i].iter().filter(|s| s.timepoint).count();
    if p.stops.remove(i).timepoint {
        for profile in &mut p.timing {
            if position < profile.at_timepoints.len() {
                profile.at_timepoints.remove(position);
            }
        }
    }
    timetable_edit::remove_trip_stop(net, pattern, i);
}

/// `stop`, visited where it falls along each pattern's line: every pattern
/// of the direction whose line passes within [`crate::FAR_FROM_LINE_M`] of
/// it, or `pattern` alone. A pattern that already visits the stop, or where
/// it falls before the first visit or after the last, is left alone; named
/// alone, it is refused.
pub(super) fn serve_stop(
    net: &mut Network,
    route: &str,
    direction: Option<&str>,
    stop: &str,
    pattern: Option<&str>,
    touched: &mut Vec<TouchedEntity>,
) -> Result<Option<CreatedEntity>, String> {
    exists(net.stops.contains_key(stop), "stop", stop)?;
    let candidates = match pattern {
        Some(pid) => {
            let p = net.patterns.get(pid).ok_or_else(|| format!("unknown pattern {pid}"))?;
            if p.route != route {
                return Err(format!("pattern {pid} is not on route {route}"));
            }
            vec![pid.to_string()]
        }
        None => timetable_edit::direction_patterns(net, route, direction)?,
    };
    let mut placed = Vec::new();
    let mut why = String::new();
    for pid in &candidates {
        match crate::measure::place_along(net, pid, stop) {
            Ok((index, distance_m)) => placed.push((pid.clone(), index, distance_m)),
            Err(reason) => why = reason,
        }
    }
    if placed.is_empty() {
        return Err(match pattern {
            Some(_) => why,
            None => format!(
                "no pattern of route {route} in this direction passes stop {stop} between its ends"
            ),
        });
    }
    for (pid, index, distance_m) in placed {
        net.patterns.get_mut(&pid).expect("listed").stops.insert(
            index,
            PatternStop {
                stop: stop.to_string(),
                timepoint: false,
                distance_m,
                ..Default::default()
            },
        );
        timetable_edit::insert_trip_stop(net, &pid, index);
        touch(touched, "pattern", &pid);
    }
    Ok(None)
}
