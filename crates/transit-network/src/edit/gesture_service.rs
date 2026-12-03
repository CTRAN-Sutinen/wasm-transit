use super::*;

pub(super) fn apply(
    net: &mut Network,
    edit: &NetworkEdit,
) -> Result<Option<Option<CreatedEntity>>, String> {
    let created = match edit {
        NetworkEdit::ToggleServiceDay { id, day } => {
            let days = &mut get_mut(&mut net.service_types, id, "service type")?
                .rule
                .days;
            let flag = match day {
                Day::Mon => &mut days.mon,
                Day::Tue => &mut days.tue,
                Day::Wed => &mut days.wed,
                Day::Thu => &mut days.thu,
                Day::Fri => &mut days.fri,
                Day::Sat => &mut days.sat,
                Day::Sun => &mut days.sun,
            };
            *flag = !*flag;
            None
        }
        NetworkEdit::AddServiceRange { id, start, end } => {
            let start = start.as_deref().map(Date::read).transpose()?;
            let end = end.as_deref().map(Date::read).transpose()?;
            let ranges = &mut get_mut(&mut net.service_types, id, "service type")?
                .rule
                .ranges;
            let start = match start {
                Some(s) => s,
                None => ranges.last().ok_or_else(|| format!("service type {id} has no range to continue — give the new range a start"))?.end,
            };
            let end = end.unwrap_or(start);
            if end < start {
                return Err(format!("the range ends {end}, before it starts {start}"));
            }
            ranges.push(DateRange {
                start,
                end,
                extra: Default::default(),
            });
            None
        }
        NetworkEdit::SetServiceRange {
            id,
            index,
            start,
            end,
        } => {
            let start = start.as_deref().map(Date::read).transpose()?;
            let end = end.as_deref().map(Date::read).transpose()?;
            let range = at_mut(
                &mut get_mut(&mut net.service_types, id, "service type")?
                    .rule
                    .ranges,
                *index,
                "range",
            )?;
            if let Some(s) = start {
                range.start = s;
            }
            if let Some(e) = end {
                range.end = e;
            }
            None
        }
        NetworkEdit::RemoveServiceRange { id, index } => {
            let ranges = &mut get_mut(&mut net.service_types, id, "service type")?
                .rule
                .ranges;
            at_mut(ranges, *index, "range")?;
            ranges.remove(*index);
            None
        }
        NetworkEdit::SetServiceException {
            id,
            date: day,
            state,
        } => {
            let day = Date::read(day)?;
            let exceptions = &mut get_mut(&mut net.service_types, id, "service type")?
                .rule
                .exceptions;
            match exceptions.iter_mut().find(|e| e.date == day) {
                Some(e) => e.state = *state,
                None => exceptions.push(CalendarException {
                    date: day,
                    state: *state,
                    extra: Default::default(),
                }),
            }
            exceptions.sort_by_key(|e| e.date);
            None
        }
        NetworkEdit::RemoveServiceException { id, date: day } => {
            let day = Date::read(day)?;
            get_mut(&mut net.service_types, id, "service type")?
                .rule
                .exceptions
                .retain(|e| e.date != day);
            None
        }
        _ => return Ok(None),
    };
    Ok(Some(created))
}
