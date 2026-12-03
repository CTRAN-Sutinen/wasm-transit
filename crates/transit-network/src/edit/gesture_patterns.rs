use super::*;

pub(super) fn apply(
    net: &mut Network,
    edit: &NetworkEdit,
) -> Result<Option<Option<CreatedEntity>>, String> {
    let created = match edit {
        NetworkEdit::AddPattern { id, route } => {
            let route = match route {
                Some(r) => {
                    exists(net.routes.contains_key(r), "route", r)?;
                    r.clone()
                }
                None => net
                    .routes
                    .keys()
                    .next()
                    .cloned()
                    .ok_or("add a route first")?,
            };
            let stops: Vec<String> = net.stops.keys().take(2).cloned().collect();
            let (first, second) = match stops.as_slice() {
                [] => return Err("add stops first".into()),
                [only] => (only.clone(), only.clone()),
                [a, b, ..] => (a.clone(), b.clone()),
            };
            let id = mint(&net.patterns, id, "pat", "pattern")?;
            let name = format!("Pattern {}", net.patterns.len() + 1);
            net.patterns.insert(
                id.clone(),
                Pattern {
                    direction: None,
                    route,
                    name,
                    alignment: None,
                    stops: vec![
                        PatternStop {
                            stop: first,
                            timepoint: true,
                            distance_m: 0.0,
                            ..Default::default()
                        },
                        PatternStop {
                            stop: second,
                            timepoint: true,
                            distance_m: 500.0,
                            ..Default::default()
                        },
                    ],
                    timing: vec![TimingProfile {
                        start_secs: 0,
                        end_secs: 30 * 3600,
                        at_timepoints: vec![0, 600],
                        extra: Default::default(),
                    }],
                    extra: Default::default(),
                },
            );
            created("pattern", &id)
        }
        NetworkEdit::AddPatternThrough {
            id,
            route,
            direction,
            name,
            stops,
            run_secs,
        } => {
            let r = net
                .routes
                .get(route)
                .ok_or_else(|| format!("unknown route {route}"))?;
            if let Some(d) = direction {
                if !r.directions.contains_key(d) {
                    return Err(format!("route {route} has no direction {d}"));
                }
            }
            if stops.len() < 2 {
                return Err("a pattern runs through at least two stops".into());
            }
            for s in stops {
                exists(net.stops.contains_key(s), "stop", s)?;
            }
            if let Some(w) = stops.windows(2).find(|w| w[0] == w[1]) {
                return Err(format!("stop {} is visited twice in a row", w[0]));
            }
            if *run_secs == 0 {
                return Err("a pattern needs a run time longer than zero".into());
            }
            let label = if r.name.is_empty() {
                r.long_name.clone().unwrap_or_else(|| route.clone())
            } else {
                r.name.clone()
            };
            let id = mint(&net.patterns, id, "pat", "pattern")?;
            let mut along = 0.0;
            let visits: Vec<PatternStop> = stops
                .iter()
                .enumerate()
                .map(|(i, s)| {
                    if i > 0 {
                        let (a, b) = (&net.stops[&stops[i - 1]], &net.stops[s]);
                        along += transit_geo::distance_m(a.lat, a.lon, b.lat, b.lon);
                    }
                    PatternStop {
                        stop: s.clone(),
                        timepoint: i == 0 || i == stops.len() - 1,
                        distance_m: along,
                        ..Default::default()
                    }
                })
                .collect();
            let last = &net.stops[stops.last().expect("two stops")].name;
            net.patterns.insert(
                id.clone(),
                Pattern {
                    route: route.clone(),
                    direction: direction.clone(),
                    name: name
                        .clone()
                        .filter(|n| !n.trim().is_empty())
                        .unwrap_or_else(|| format!("{label} → {last}")),
                    alignment: None,
                    stops: visits,
                    timing: vec![TimingProfile {
                        start_secs: 0,
                        end_secs: 30 * 3600,
                        at_timepoints: vec![0, *run_secs],
                        extra: Default::default(),
                    }],
                    extra: Default::default(),
                },
            );
            created("pattern", &id)
        }
        NetworkEdit::AddPatternTrips {
            id,
            pattern,
            service_type,
        } => {
            let pattern = match pattern {
                Some(p) => p.clone(),
                None => net
                    .patterns
                    .keys()
                    .next()
                    .cloned()
                    .ok_or("add a pattern first")?,
            };
            let service_type = match service_type {
                Some(t) => t.clone(),
                None => net
                    .service_types
                    .keys()
                    .next()
                    .cloned()
                    .ok_or("add a service type first")?,
            };
            exists(net.patterns.contains_key(&pattern), "pattern", &pattern)?;
            exists(
                net.service_types.contains_key(&service_type),
                "service type",
                &service_type,
            )?;
            let id = mint(&net.pattern_trips, id, "svc", "pattern trips")?;
            net.pattern_trips.insert(
                id.clone(),
                PatternTrips {
                    pattern,
                    service_type,
                    trips: vec![],
                    extra: Default::default(),
                },
            );
            if let Err(e) = add_trip(net, &id, &None, 8 * 3600) {
                net.pattern_trips.remove(&id);
                return Err(e);
            }
            created("pattern_trips", &id)
        }
        NetworkEdit::UpdatePattern {
            id,
            name,
            route,
            direction,
        } => {
            if let Some(r) = route {
                exists(net.routes.contains_key(r), "route", r)?;
            }
            let route_id = match (route, net.patterns.get(id)) {
                (Some(r), _) => r.clone(),
                (None, Some(p)) => p.route.clone(),
                (None, None) => return Err(format!("unknown pattern {id}")),
            };
            if let Some(d) = direction.as_deref().filter(|d| !d.is_empty()) {
                let has = net
                    .routes
                    .get(&route_id)
                    .is_some_and(|r| r.directions.contains_key(d));
                if !has {
                    return Err(format!("route {route_id} has no direction {d}"));
                }
            }
            let pattern = get_mut(&mut net.patterns, id, "pattern")?;
            if let Some(name) = name {
                pattern.name = name.clone();
            }
            if let Some(route) = route {
                if &pattern.route != route {
                    pattern.direction = None;
                }
                pattern.route = route.clone();
            }
            if let Some(d) = direction {
                pattern.direction = (!d.is_empty()).then(|| d.clone());
            }
            None
        }
        NetworkEdit::SetPatternTripsRefs {
            id,
            pattern,
            service_type,
        } => {
            if let Some(p) = pattern {
                exists(net.patterns.contains_key(p), "pattern", p)?;
            }
            if let Some(t) = service_type {
                exists(net.service_types.contains_key(t), "service type", t)?;
            }
            let pattern_trips = get_mut(&mut net.pattern_trips, id, "pattern trips")?;
            if let Some(p) = pattern {
                pattern_trips.pattern = p.clone();
            }
            if let Some(t) = service_type {
                pattern_trips.service_type = t.clone();
            }
            None
        }
        NetworkEdit::InsertPatternStop {
            pattern,
            stop,
            index,
        } => {
            exists(net.stops.contains_key(stop), "stop", stop)?;
            let p = get_mut(&mut net.patterns, pattern, "pattern")?;
            let n = p.stops.len();
            if n < 2 {
                return Err(format!("pattern {pattern} has no last leg to insert into"));
            }
            let at = index.unwrap_or(n - 1);
            if at == 0 || at >= n {
                return Err(format!(
                    "visit {at} of pattern {pattern} is not a middle position — endpoints stay"
                ));
            }
            let distance_m = (p.stops[at - 1].distance_m + p.stops[at].distance_m) / 2.0;
            p.stops.insert(
                at,
                PatternStop {
                    stop: stop.clone(),
                    timepoint: false,
                    distance_m,
                    ..Default::default()
                },
            );
            timetable_edit::insert_trip_stop(net, pattern, at);
            None
        }
        NetworkEdit::InsertDirectionStop {
            route,
            direction,
            stop,
            after,
        } => timetable_edit::insert_direction_stop(net, route, direction.as_deref(), stop, after)?,
        NetworkEdit::RemoveDirectionStop {
            route,
            direction,
            stop,
        } => timetable_edit::remove_direction_stop(net, route, direction.as_deref(), stop)?,
        NetworkEdit::RemovePatternStop { pattern, index } => {
            let p = get_mut(&mut net.patterns, pattern, "pattern")?;
            middle(p, pattern, *index)?;
            let position = timepoint_position(p, *index);
            if p.stops.remove(*index).timepoint {
                for profile in &mut p.timing {
                    if position < profile.at_timepoints.len() {
                        profile.at_timepoints.remove(position);
                    }
                }
            }
            timetable_edit::remove_trip_stop(net, pattern, *index);
            None
        }
        NetworkEdit::SetPatternStop {
            pattern,
            index,
            stop,
            distance_m,
        } => {
            if let Some(s) = stop {
                exists(net.stops.contains_key(s), "stop", s)?;
            }
            let p = get_mut(&mut net.patterns, pattern, "pattern")?;
            let row = at_mut(&mut p.stops, *index, "visit")?;
            if let Some(s) = stop {
                row.stop = s.clone();
            }
            if let Some(d) = distance_m.filter(|d| d.is_finite()) {
                row.distance_m = d;
            }
            None
        }
        _ => return Ok(None),
    };
    Ok(Some(created))
}
