use super::*;

pub(super) fn apply(
    net: &mut Network,
    edit: &NetworkEdit,
) -> Result<Option<Option<CreatedEntity>>, String> {
    let created = match edit {
        NetworkEdit::UpdatePlan {
            name,
            effective_from,
            id,
        } => {
            if let Some(name) = name {
                net.plan.name = name.clone();
            }
            match effective_from.as_deref() {
                Some("") => net.plan.effective_from = None,
                Some(day) => net.plan.effective_from = Some(Date::read(day)?),
                None => {}
            }
            if let (Some(id), true) = (id, net.plan.id.is_empty()) {
                net.plan.id = id.clone();
            }
            None
        }
        NetworkEdit::AddStop { id, lat, lon } => {
            let id = mint(&net.stops, id, "s", "stop")?;
            let n = net.stops.len().max(1) as f64;
            let (clat, clon) = net
                .stops
                .values()
                .fold((0.0, 0.0), |(a, b), s| (a + s.lat / n, b + s.lon / n));
            let name = format!("Stop {}", net.stops.len() + 1);
            net.stops.insert(
                id.clone(),
                Stop {
                    name,
                    lat: lat.unwrap_or(clat),
                    lon: lon.unwrap_or(clon),
                    parent: None,
                    transfer: false,
                    ..Default::default()
                },
            );
            created("stop", &id)
        }
        NetworkEdit::AddRoute { id } => {
            let id = mint(&net.routes, id, "r", "route")?;
            let name = format!("Route {}", net.routes.len() + 1);
            net.routes.insert(
                id.clone(),
                Route {
                    name,
                    mode: Mode::Bus,
                    color: None,
                    directions: Default::default(),
                    ..Default::default()
                },
            );
            created("route", &id)
        }
        NetworkEdit::AddServiceType { id, from } => {
            let start = Date::read(from)?;
            let id = mint(&net.service_types, id, "cal", "service type")?;
            net.service_types.insert(
                id.clone(),
                ServiceType {
                    name: format!("Service type {id}"),
                    rule: CalendarRule {
                        days: WeekdaySet::weekdays(),
                        ranges: vec![DateRange {
                            start,
                            end: start + transit_date::Days::new(364),
                            extra: Default::default(),
                        }],
                        exceptions: vec![],
                        extra: Default::default(),
                    },
                    extra: Default::default(),
                },
            );
            created("service_type", &id)
        }
        NetworkEdit::AddBlock { id } => {
            let id = mint(&net.blocks, id, "b", "block")?;
            net.blocks.insert(
                id.clone(),
                Block {
                    trips: vec![],
                    layovers: vec![],
                    extra: Default::default(),
                },
            );
            created("block", &id)
        }
        NetworkEdit::UpdateStop {
            id,
            name,
            lat,
            lon,
            transfer,
        } => {
            let stop = get_mut(&mut net.stops, id, "stop")?;
            if let Some(name) = name {
                stop.name = name.clone();
            }
            if let Some(lat) = lat.filter(|v| v.is_finite()) {
                stop.lat = lat;
            }
            if let Some(lon) = lon.filter(|v| v.is_finite()) {
                stop.lon = lon;
            }
            if let Some(transfer) = transfer {
                stop.transfer = *transfer;
            }
            None
        }
        NetworkEdit::UpdateRoute { id, name, mode } => {
            let route = get_mut(&mut net.routes, id, "route")?;
            if let Some(name) = name {
                route.name = name.clone();
            }
            if let Some(mode) = mode {
                route.mode = *mode;
            }
            None
        }
        NetworkEdit::SetDirection { route, id, name } => {
            if id.is_empty() {
                return Err("a direction needs an id".into());
            }
            get_mut(&mut net.routes, route, "route")?.directions.insert(
                id.clone(),
                Direction {
                    name: name.clone(),
                    extra: Default::default(),
                },
            );
            None
        }
        NetworkEdit::RemoveDirection { route, id } => {
            exists(net.routes.contains_key(route), "route", route)?;
            exists(
                net.routes[route].directions.contains_key(id),
                "direction",
                id,
            )?;
            if let Some((p, _)) = net
                .patterns
                .iter()
                .find(|(_, p)| &p.route == route && p.direction.as_ref() == Some(id))
            {
                return Err(format!(
                    "direction {id} of route {route} carries pattern {p}"
                ));
            }
            get_mut(&mut net.routes, route, "route")?
                .directions
                .remove(id);
            None
        }
        NetworkEdit::UpdateServiceType { id, name } => {
            get_mut(&mut net.service_types, id, "service type")?.name = name.clone();
            None
        }
        _ => return Ok(None),
    };
    Ok(Some(created))
}
