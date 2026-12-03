# rt

Realtime decoding and the schedule join. The capability turns a GTFS-rt protobuf payload (trip updates, vehicle positions, service alerts) into the flat view that hosts show. It also answers the dispatcher's joined questions: one trip's predicted times, the ranked what's-late-now view with the delayed-but-dark flag, a route's buses with their next stops, and one bus's trip.

It is the third capability extracted from the monolith. The domain code lives in the shared transit-rt library.

It mints the live document. The live document is the snapshot resolved against the network into the model's vocabulary:

- Delays for each trip instance and stop.
- Vehicles on their trip instances.
- Statuses under the caller's on-time window.
- The service alerts in force, with their informed entities resolved to routes, stops, and trip instances.

An rt trip id is a model trip id. The capability resolves it once, here.

It also writes the agency's service alerts document as an Alerts feed (`encode_alerts`), and reads an Alerts feed into the document (`read_alerts`).

Assemble this capability for riders (live boards) and dispatchers (the operation view) alike.

## decode

Decode a GTFS-rt protobuf payload into the overview, and register the snapshot under its content hash. The registration is idempotent: the same bytes are the same snapshot. So `trip_progress` and `late_trips` can address the snapshot.

The overview has these parts:

- Entity counts.
- Trip updates with per-stop delays. A trip update is `canceled` when the trip descriptor's schedule_relationship is CANCELED or DELETED. A stop update is `skipped` when its schedule_relationship is SKIPPED.
- Vehicle positions.
- Service alerts with their cause, effect, severity, text, periods, and informed entities in the feed's ids.

This is bulk-bytes op 0. Garbage bytes give an error outcome, never a trap.

## trip_progress

Answer one trip's joined board: every scheduled stop with the live delay and the predicted time (schedule plus delay). This is the dispatcher's most-asked question in one op.

A stop that the update does not mention carries the last stated delay upstream of it. This is the GTFS-rt propagation rule. Stops before the first update stay null.

The op chooses the trip instance and pairs updates with stops by these rules:

- The instance is the one that the snapshot's update names. For a frequency trip, the update's `start_time` names it.
- Updates pair with stops by the published stop_sequence. `boundary_hash` names the numbering. Without it, the numbering is 1..n.
- An update pairs by stop id only when it names no sequence.

The answer is null when the snapshot has no update for the trip, or when the update names no instance of it.

## late_trips

Answer the ranked what's-late-now view: every trip whose worst stop delay reaches `min_delay_secs`, worst first.

Each trip carries the located vehicle (`vehicle_id`, label, position). The op finds the vehicle in one of two places:

- On the trip itself.
- Failing that, on another trip of its block. `position_trip_id` names the trip that the bus actually runs. A delay propagated to a block's next trip is a late bus, not a dark one.

When no vehicle of the block is visible, the trip carries the delayed-but-dark flag (`has_position` is false).

Each trip also carries the names a rider uses, where the network has them: `route_name`, its `start_secs` (absent for a frequency trip), its `first_stop` and `headsign`, and `near_stop`, the stop of the trip the vehicle runs that is nearest the vehicle's position.

`vp_hash` names the VehiclePositions snapshot. Agencies serve it as a separate feed (C-TRAN does). Omit it for combined feeds.

## route_buses

Answer the buses on one route now, over the live document (`live_hash`): every bus that reports on `route`, and every late trip of the route that no bus reports on. So the list agrees with the route's late count in disruptions `today`. A late trip whose block's bus still runs an earlier trip names that bus, and `vehicle.trip` names the trip it runs. A late trip with no bus of its block has no `vehicle`.

Each row has these parts:

- `vehicle`: its key, id, label, and position.
- The trip instance: `trip`, `date`, `start_secs`, and `headsign`. The headsign is the trip's, else the name of its last stop. A bus on no scheduled trip has none of them.
- `next`: the next stop, with its name, its index in the trip's stops, and its scheduled and expected departures.
- `delay_secs` and `status`: the delay at the next stop, under the live document's window. A trip with no next stop has its worst stated delay. A trip with no update has no prediction.

The next stop has the same rule here and in `bus_trip`:

- The stop that the vehicle position names, when the trip visits it and that visit has not left.
- Else the first visit that is not skipped and leaves at or after `now_secs`, from the first visit that the update predicts. A feed drops the visits that a bus has passed (C-TRAN does), so a visit before the update's first counts as passed.

A visit's expected departure is the live prediction, else the schedule.

The host gives the moment: `date`, and `now_secs` after its anchor. `previous` is the board's (cap-board): the same instant on the previous date's clock. With it, the answer also has that date's trips after midnight, each with its date. The rows are latest first, and a row with no prediction comes last. Without `live_hash`, the answer is empty.

## bus_trip

Answer one trip instance (`trip`, `start_secs`, on the date `on`, else `date`): every scheduled visit in order, with its stop's name, its scheduled arrival and departure, and whether it is a timepoint. Where the live document (`live_hash`) predicts the visit, the answer adds its expected departure and its delay. A skipped visit has `skipped`, and no expected time.

The answer also has the bus that reports on the instance, whether the feed cancelled it, and `next`, `delay_secs`, and `status`, by the rules of `route_buses`. Without `live_hash`, the answer is the schedule alone, and the next stop is the first visit that leaves at or after `now_secs`.

The answer is null when the trip does not run at `start_secs`, or when `on` is neither `date` nor, with `previous`, the date before it.

## live

Answer the live document: one rt moment resolved into the model's vocabulary.

The inputs are snapshots:

- `rt_hash`: trip updates.
- `vp_hash`: vehicle positions.
- `alerts_hash`: service alerts.

Agencies often serve these separately. At least one is required. The op resolves them against the registered network. An rt trip id is a model trip id. A frequency trip's instance is the update's `start_time`.

The document holds these parts:

- Delays for each trip instance, `(trip, start_secs)`, and for each stop. A delay propagates downstream, with the predicted departure.
- Vehicles on their trips.
- Statuses: `early`, `on_time`, `late`, `very_late`, or `no_prediction`.

Trip and vehicle lateness is the trip's worst stated delay.

`window` is the caller's on-time policy. The document records it, so every reader classifies the same way. The default is:

- Any earliness is early (`early_secs` 0). A bus that leaves before its time is a missed bus.
- Up to 60 s late is on time.
- Past 300 s late is very late.

What does not run:

- A trip instance that the feed cancels (CANCELED or DELETED) is `canceled: true`. Its status is `no_prediction`: it is not late, because it does not run.
- A stop that the feed skips (SKIPPED) is an entry with `skipped: true`. It has no delay of its own. The delay before it carries past it.
- Both fields are absent when false.
- Every reader drops what does not run. The board shows no row, and the router never rides it.

`unmatched_trips` counts the rt trips that cannot be resolved. The op never drops them silently.

`alerts` holds the service alerts in force at the snapshot's moment:

- An alert is in force when the header timestamp is inside a communication period. Else the deprecated active period decides. An alert with no period is always in force.
- The op gathers alerts from every snapshot given, one for each entity id.
- Each informed entity resolves to a scope: `route`, `direction`, `stop`, `trip`, `start_secs`. Every present field must match. A scope with every field absent is the whole agency. A `route_type` names every route published under it. A `direction_id` needs a `route_id`, and resolves to the route's model direction (`direction`) by the code the export writes. Else the entity names nothing.
- `unmatched_alerts` counts an alert when none of its entities names anything in the network.

The response also carries the summary that a status panel reads:

- Vehicles by status.
- The late list, worst first. `late_limit` sets its length (default 15). It lists late buses when positions exist, and late trips (predictions) when they do not.

The live document registers where the op mints it. A module that links the board or the router reads it by `live_hash` at once. A host there may decline the document itself: `with_document: false` answers `live` as null and carries the document's `vehicles` and `alerts` beside the summary, so the host still shows both. A module of its own registers the document with the kernel's `load_live`.

## encode_alerts

Write the service alerts document as a GTFS-rt Alerts feed. GTFS-rt is the alerts' serialization, as GTFS is the network's.

The feed is a full dataset (`FULL_DATASET`) at `timestamp`, the host's clock in Unix seconds:

- It holds each published alert that has not ended at `timestamp`, one entity for each, under the alert's id, in id order. A draft or a withdrawn alert is not in it.
- Each text keeps every translation, with its language.
- Each informed entity is written in the network's ids. The whole agency is the network's operator. A direction is the GTFS `direction_id` that the export gives it.
- A direction with no GTFS code cannot be written as the author meant it. The entity is left out and named in `skipped`, and never widened to the whole route. An alert left with no entity is not written.

The same document and timestamp give the same bytes. The answer is the bytes (`feed_b64`) under their content hash (`rt_hash`). The feed is also registered as an rt snapshot under that hash, so `live` with `alerts_hash` reads it at once, as a rider's app would.

## read_alerts

Read a GTFS-rt Alerts feed (`bytes`) into the service alerts document over the network. It is the inverse of `encode_alerts`, and the path that brings another app's alerts across.

- Each alert is `published`, under its entity id.
- Each text keeps every translation. An empty language is no language.
- The communication periods are the feed's, else its deprecated active periods. The impact periods are the feed's.
- An entity that names only the agency is the whole agency. A `direction_id` maps to the route's model direction by the code the export writes. A trip keeps its start date and start time as its instance's date and start.
- What cannot be read as written is named, never guessed. An entity is skipped (`skipped`) when its direction has no route or no such direction, its trip has no id, or a date, time, or route type cannot be read. An alert is left out (`dropped`) when no entity is left or it has no header.

The document is registered under its canonical hash (`alerts_hash`), the hash the kernel's `load_service_alerts` answers. Reading back an encoded document gives its published alerts not yet ended. Garbage bytes give an error outcome, never a trap.
