use std::collections::BTreeSet;
use transit_date::Date;

#[cfg(feature = "bindings")]
use ts_rs::TS;

use crate::{
    board_over, classify, dated, merge_alerts, merge_rows, merge_skipped, route_name,
    skipped_visits, wait, with_alerts, Day, DayEdits, LiveAlert, LiveDay, LiveStatus,
    MaterializedTrip, Network, Overnight, ServiceDay, SkippedVisit, Wait,
};

/// The moment clamps to 0 before the anchor (the hour before a fall-back
/// day's anchor).
#[derive(Debug, Clone, Copy)]
pub struct BoardAt<'a> {
    pub today: ServiceDay<'a>,
    pub from_secs: u32,
    pub previous: Option<Overnight<'a>>,
}

impl BoardAt<'_> {
    /// The moment on today's clock, signed. A clamped 0 before the anchor means
    /// the previous clock's moment, less that day's length.
    fn today_secs(&self) -> i64 {
        match self.previous {
            Some(p) if self.from_secs == 0 => (p.from_secs as i64 - p.length_secs as i64).min(0),
            _ => self.from_secs as i64,
        }
    }
}

/// The trip instance is the (trip, start) identity. On a pooled station
/// board, `stop` is the bay.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct BoardDeparture {
    pub trip: String,
    /// The service date, "YYYY-MM-DD". Only a board asked at a moment
    /// ([`stop_board_at`], [`grouped_board_at`]) sets it. `departure_secs`
    /// counts from this date's anchor.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "bindings", ts(optional))]
    pub date: Option<String>,
    pub start_secs: u32,
    pub route: String,
    pub route_name: String,
    pub route_long_name: Option<String>,
    pub pattern: String,
    pub stop: String,
    pub stop_name: String,
    pub platform: Option<String>,
    pub departure_secs: u32,
    pub destination: String,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct GroupedBoard {
    pub groups: Vec<DepartureGroup>,
    pub alerts: Vec<LiveAlert>,
    pub pooled: bool,
    pub live: bool,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct StopBoard {
    pub rows: Vec<BoardRow>,
    pub skipped: Vec<SkippedVisit>,
    pub alerts: Vec<LiveAlert>,
    pub pooled: bool,
    pub live: bool,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct BoardRow {
    #[serde(flatten)]
    #[cfg_attr(feature = "bindings", ts(flatten))]
    pub departure: BoardDeparture,
    pub expected_secs: Option<u32>,
    pub delay_secs: Option<i32>,
    pub status: LiveStatus,
    pub wait: Wait,
    pub alerts: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct DepartureGroup {
    pub route: String,
    pub route_name: String,
    pub route_long_name: Option<String>,
    /// The route's authored colors (hex, no `#`).
    pub route_color: Option<String>,
    pub route_text_color: Option<String>,
    pub destination: String,
    pub departures: Vec<BoardRow>,
    pub skipped: Vec<SkippedVisit>,
    pub next: Option<NextService>,
}

/// [`stop_board`] at a moment, with the previous date's departures still to
/// leave. GTFS times past 24:00 belong to the date the trip started. Each date
/// reads its own edits and live instances. An instance with no date is
/// today's ([`LiveDay::on`]).
pub fn stop_board_at(
    network: &Network,
    at: &BoardAt,
    stop_id: &str,
    limit: usize,
    live: Option<&LiveDay>,
) -> StopBoard {
    let current = at.today.date;
    let today_live = live.map(|l| l.on(current, current));
    let mut board = stop_board(
        network,
        at.today.trips,
        stop_id,
        at.from_secs,
        limit,
        today_live.as_ref(),
        at.today.edits,
    );
    for r in &mut board.rows {
        dated(&mut r.departure, current);
    }
    for s in &mut board.skipped {
        dated(&mut s.departure, current);
    }
    let today_from = at.today_secs();
    let Some(prev) = at.previous else {
        board.rows = merge_rows(board.rows, today_from, Vec::new(), 0, limit);
        return board;
    };
    let prev_live = live.map(|l| l.on(prev.day.date, current));
    let mut earlier = stop_board(
        network,
        prev.day.trips,
        stop_id,
        prev.from_secs,
        limit,
        prev_live.as_ref(),
        prev.day.edits,
    );
    for r in &mut earlier.rows {
        dated(&mut r.departure, prev.day.date);
    }
    for s in &mut earlier.skipped {
        dated(&mut s.departure, prev.day.date);
    }
    let prev_from = prev.from_secs as i64;
    StopBoard {
        rows: merge_rows(board.rows, today_from, earlier.rows, prev_from, limit),
        skipped: merge_skipped(board.skipped, today_from, earlier.skipped, prev_from, limit),
        alerts: merge_alerts(board.alerts, earlier.alerts),
        pooled: board.pooled,
        live: board.live || earlier.live,
    }
}

/// The search for late buses looks back no further than this. A delay of 3
/// hours is a data fault.
const MAX_LOOKBACK_SECS: u32 = 3 * 3600;

/// The board lists every visit that the patched trips make to the stop from
/// `from_secs` on, soonest first. A stop passed twice appears twice. A trip's
/// final visit is an arrival, so a bus that ends here is not on the board. A
/// loop's first visit to its terminal still departs.
pub fn board(
    network: &Network,
    day: &[MaterializedTrip],
    stop_id: &str,
    from_secs: u32,
    limit: usize,
) -> Vec<BoardDeparture> {
    board_over(network, day, &[stop_id.to_string()], from_secs, limit)
}

pub fn station_board(
    network: &Network,
    day: &[MaterializedTrip],
    stop_id: &str,
    from_secs: u32,
    limit: usize,
) -> Vec<BoardDeparture> {
    let group: Vec<String> = transit_network::walking_group(network, stop_id)
        .into_keys()
        .collect();
    board_over(network, day, &group, from_secs, limit)
}

/// A plain stop never pools, so a diverted stop shows its emptiness and the
/// reason.
pub fn stop_board(
    network: &Network,
    day: &[MaterializedTrip],
    stop_id: &str,
    from_secs: u32,
    limit: usize,
    live: Option<&LiveDay>,
    edits: Option<&DayEdits>,
) -> StopBoard {
    let own = [stop_id.to_string()];
    let rows = live_rows(network, day, &own, from_secs, limit, live);
    let skipped = skipped_visits(network, day, &own, from_secs, limit, edits);
    if rows.is_empty() && skipped.is_empty() {
        let group: Vec<String> = transit_network::walking_group(network, stop_id)
            .into_keys()
            .collect();
        if group.len() >= 2 {
            let rows = live_rows(network, day, &group, from_secs, limit, live);
            let skipped = skipped_visits(network, day, &group, from_secs, limit, edits);
            return with_alerts(network, rows, skipped, &group, true, live);
        }
    }
    with_alerts(network, rows, skipped, &own, false, live)
}

/// [`grouped_board`] at a moment, answered as [`stop_board_at`] answers. A
/// group that only the previous date runs stays while it has departures to
/// leave.
pub fn grouped_board_at(
    network: &Network,
    at: &BoardAt,
    stop_id: &str,
    per_group: usize,
    live: Option<&LiveDay>,
) -> GroupedBoard {
    let current = at.today.date;
    let today_live = live.map(|l| l.on(current, current));
    let mut board = grouped_board(
        network,
        at.today.trips,
        stop_id,
        at.from_secs,
        per_group,
        today_live.as_ref(),
        at.today.edits,
    );
    let today_from = at.today_secs();
    for g in &mut board.groups {
        for r in &mut g.departures {
            dated(&mut r.departure, current);
        }
        for s in &mut g.skipped {
            dated(&mut s.departure, current);
        }
        g.departures = merge_rows(
            std::mem::take(&mut g.departures),
            today_from,
            Vec::new(),
            0,
            per_group,
        );
    }
    let Some(prev) = at.previous else {
        return board;
    };
    let prev_live = live.map(|l| l.on(prev.day.date, current));
    let earlier = grouped_board(
        network,
        prev.day.trips,
        stop_id,
        prev.from_secs,
        per_group,
        prev_live.as_ref(),
        prev.day.edits,
    );
    let prev_from = prev.from_secs as i64;
    for mut e in earlier.groups {
        if e.departures.is_empty() && e.skipped.is_empty() {
            continue;
        }
        for r in &mut e.departures {
            dated(&mut r.departure, prev.day.date);
        }
        for s in &mut e.skipped {
            dated(&mut s.departure, prev.day.date);
        }
        match board
            .groups
            .iter_mut()
            .find(|g| g.route == e.route && g.destination == e.destination)
        {
            Some(g) => {
                g.departures = merge_rows(
                    std::mem::take(&mut g.departures),
                    today_from,
                    e.departures,
                    prev_from,
                    per_group,
                );
                g.skipped = merge_skipped(
                    std::mem::take(&mut g.skipped),
                    today_from,
                    e.skipped,
                    prev_from,
                    per_group,
                );
            }
            None => {
                e.departures =
                    merge_rows(Vec::new(), today_from, e.departures, prev_from, per_group);
                board.groups.push(e);
            }
        }
    }
    let order = |route: &str| network.routes.get(route).and_then(|r| r.sort_order);
    board.groups.sort_by(|a, b| {
        let (sa, sb) = (order(&a.route), order(&b.route));
        (sa.is_none(), sa, &a.route, &a.destination).cmp(&(
            sb.is_none(),
            sb,
            &b.route,
            &b.destination,
        ))
    });
    board.alerts = merge_alerts(board.alerts, earlier.alerts);
    board.live |= earlier.live;
    board
}

pub const NEXT_SERVICE_DAYS: u32 = 7;

#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[cfg_attr(feature = "bindings", derive(TS))]
#[cfg_attr(feature = "bindings", ts(export))]
pub struct NextService {
    pub date: String,
    /// Days after the board's date. 1 is tomorrow. At most
    /// [`NEXT_SERVICE_DAYS`].
    pub days_ahead: u32,
    pub weekday: String,
    /// Seconds after that date's service-day anchor.
    pub departure_secs: u32,
    pub stop: String,
}

/// `day_on` answers each date's patched day. It is asked for the dates in
/// order, and only while a stopped group has no answer.
pub fn with_next_service<D: std::ops::Deref<Target = Day>>(
    network: &Network,
    board: &mut GroupedBoard,
    stop_id: &str,
    date: Date,
    from_secs: u32,
    mut day_on: impl FnMut(Date) -> Result<D, String>,
) -> Result<(), String> {
    let stops: Vec<String> = if board.pooled {
        transit_network::walking_group(network, stop_id)
            .into_keys()
            .collect()
    } else {
        vec![stop_id.to_string()]
    };
    let mut pending: Vec<usize> = (0..board.groups.len())
        .filter(|&i| board.groups[i].departures.is_empty())
        .collect();
    for k in 1..=NEXT_SERVICE_DAYS {
        if pending.is_empty() {
            break;
        }
        let Some(on) = date.checked_add_days(transit_date::Days::new(k as i64)) else {
            break;
        };
        let day = day_on(on)?;
        let rows = board_over(
            network,
            &day.trips,
            &stops,
            from_secs.saturating_sub(k * 86_400),
            usize::MAX,
        );
        pending.retain(|&i| {
            let group = &mut board.groups[i];
            let Some(row) = rows
                .iter()
                .find(|r| r.route == group.route && r.destination == group.destination)
            else {
                return true;
            };
            group.next = Some(NextService {
                date: on.to_string(),
                days_ahead: k,
                weekday: on.weekday().name().to_string(),
                departure_secs: row.departure_secs,
                stop: row.stop.clone(),
            });
            false
        });
    }
    Ok(())
}

/// A stop pools when it has nothing of its own all day.
pub fn grouped_board(
    network: &Network,
    day: &[MaterializedTrip],
    stop_id: &str,
    from_secs: u32,
    per_group: usize,
    live: Option<&LiveDay>,
    edits: Option<&DayEdits>,
) -> GroupedBoard {
    let served = |stops: &[String]| -> BTreeSet<(String, String)> {
        let base = edits.map(|e| e.base.as_slice()).unwrap_or_default();
        board_over(network, day, stops, 0, usize::MAX)
            .into_iter()
            .chain(board_over(network, base, stops, 0, usize::MAX))
            .map(|d| (d.route, d.destination))
            .collect()
    };
    let own = vec![stop_id.to_string()];
    let mut stops = own.clone();
    let mut keys = served(&own);
    let mut pooled = false;
    if keys.is_empty() {
        let group: Vec<String> = transit_network::walking_group(network, stop_id)
            .into_keys()
            .collect();
        if group.len() >= 2 {
            keys = served(&group);
            stops = group;
            pooled = true;
        }
    }
    let rows = live_rows(network, day, &stops, from_secs, usize::MAX, live);
    let skipped = skipped_visits(network, day, &stops, from_secs, usize::MAX, edits);
    let board = with_alerts(network, rows, skipped, &stops, pooled, live);

    let mut keys: Vec<(String, String)> = keys.into_iter().collect();
    let order = |route: &str| network.routes.get(route).and_then(|r| r.sort_order);
    keys.sort_by(|a, b| {
        let (sa, sb) = (order(&a.0), order(&b.0));
        (sa.is_none(), sa, &a.0, &a.1).cmp(&(sb.is_none(), sb, &b.0, &b.1))
    });
    let groups = keys
        .into_iter()
        .map(|(route, destination)| {
            let ours = |d: &BoardDeparture| d.route == route && d.destination == destination;
            let r = network.routes.get(&route);
            DepartureGroup {
                route_name: route_name(network, &route),
                route_long_name: r.and_then(|r| r.long_name.clone()),
                route_color: r.and_then(|r| r.color.clone()),
                route_text_color: r.and_then(|r| r.text_color.clone()),
                departures: board
                    .rows
                    .iter()
                    .filter(|x| ours(&x.departure))
                    .take(per_group)
                    .cloned()
                    .collect(),
                skipped: board
                    .skipped
                    .iter()
                    .filter(|x| ours(&x.departure))
                    .take(per_group)
                    .cloned()
                    .collect(),
                next: None,
                route,
                destination,
            }
        })
        .collect();
    GroupedBoard {
        groups,
        alerts: board.alerts,
        pooled: board.pooled,
        live: board.live,
    }
}
fn live_rows(
    network: &Network,
    day: &[MaterializedTrip],
    stops: &[String],
    from_secs: u32,
    limit: usize,
    live: Option<&LiveDay>,
) -> Vec<BoardRow> {
    let window = live.map(|l| l.window).unwrap_or_default();
    let lookback = live
        .into_iter()
        .flat_map(|l| l.trips.iter().flat_map(|t| t.stops.iter()))
        .filter_map(|s| {
            Some(
                s.predicted_departure?
                    .saturating_sub(s.scheduled_departure?),
            )
        })
        .max()
        .unwrap_or(0)
        .min(MAX_LOOKBACK_SECS);
    let mut rows: Vec<BoardRow> = board_over(
        network,
        day,
        stops,
        from_secs.saturating_sub(lookback),
        usize::MAX,
    )
    .into_iter()
    .map(|d| {
        let expected = live
            .and_then(|l| l.visit(&d.trip, d.start_secs, &d.stop, d.departure_secs))
            .and_then(|v| v.predicted_departure);
        let delay = expected.map(|e| e as i32 - d.departure_secs as i32);
        BoardRow {
            status: classify(delay, &window),
            wait: wait(expected.unwrap_or(d.departure_secs), from_secs),
            expected_secs: expected,
            delay_secs: delay,
            departure: d,
            alerts: Vec::new(),
        }
    })
    .filter(|r| r.expected_secs.unwrap_or(r.departure.departure_secs) >= from_secs)
    .filter(|r| {
        let d = &r.departure;
        live.is_none_or(|l| l.runs(&d.trip, d.start_secs, &d.stop, d.departure_secs))
    })
    .collect();
    rows.sort_by(|a, b| {
        let at = |r: &BoardRow| r.expected_secs.unwrap_or(r.departure.departure_secs);
        at(a)
            .cmp(&at(b))
            .then_with(|| a.departure.trip.cmp(&b.departure.trip))
            .then_with(|| a.departure.start_secs.cmp(&b.departure.start_secs))
    });
    rows.truncate(limit);
    rows
}
