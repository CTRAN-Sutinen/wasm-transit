# QA findings — open

What real-data dogfood sessions and QA walks (`docs/TESTING.md`,
"Dogfooding and QA") found that is still true: defects, op gaps, contract gaps,
model gaps, data gaps. Open findings only — a finding is DELETED
in the change that fixes it, and that change names its pin (the
test, gate, or session output). Git is the archive.

Format, grouped by theme:

```
- **QAF-N TYPE** — statement.
  Pin: the caps-run ops (or UI steps) that reproduce it.
```

IDs are never reused; the next new finding is **QAF-142**. The
standing route 99 test keeps its own findings (QAF-116) in
`qa/route-99/README.md`, and the C-TRAN 2045 service-change sessions
theirs in `LRP/SESSIONS.md`. A
session that re-confirms a finding adds one line under it
(`Re-confirmed: <date>, <what>`) — a finding confirmed three times
is the next unit (`docs/units/`). A finding whose fix waits on the
user carries `Blocked: D-N`, the question in `docs/DECISIONS.md`.

## Reference data

- Feed: `testdata/ctran-gtfs.zip` (C-TRAN GTFS, NOT COMMITTED —
  licensed; fetch from c-tran.com), `sha256:aa8dbc62833237d754
  96b6ec04c2a45fe10ca2a957f63d63b51ddaae85a7dc4f`, version
  20260913-20270109. rt payloads: trip updates and vehicle positions
  from gtfs-rt.c-tran.org, service alerts from
  https://gtfs-rt.c-tran.com/Alerts.
- Network import: `sha256:e99a1cc1abe2ca8a719a96e3990cf657c17693ba
  8d4d43170bd82d88d8f2671c`, re-measured 2026-11-18 (the RFC 8785
  canonical form: the same document as `d4b9b780…`, on which the
  findings before 2026-11-18 were seen; the whole spec:
  every file round-trips; C-TRAN's dated calendars read as weekly
  rules; findings before 2026-11-13 were seen on `c6847464…`;
  findings before 2026-11-06 were seen on `2beddcb3…`, the import that kept them
  dated; findings from
  2026-10-27–28 were seen on `2e27c511…`, the import before stored
  trips; before 2026-10-27 on `89631f1a…`, the
  import before per-trip run times and the fidelity columns; before that on
  `bceda1be…`, the import that kept direction_id — the same
  service).
- Population layer: `testdata/clark-population.geojson` (`just
  population`), `sha256:a17d4372bef1122fa8152fe0c8b6f240db2a9d40
  b1dbdb4cfb7c6395505a2602`.
- Fall 2024 revisions: `testdata/GTFS.zip` (NOT COMMITTED), `sha256:
  f710e16a983d2f5c8ffeae1065f88e460497d112f1999a6722c363f159422062`.
  Each folder's `google_transit_orig.zip` is the Trapeze export of the
  schedule from 2024-09-08: `20240908_Prod_v1` (08-13 and 08-19),
  `_v2` (09-18), `_v3` (09-25).
- The four proposals the timetable findings use, all on 1-WKDY
  against the import:
  - **A** — 019 every 15 min, 06:50–08:50 out / 07:09–09:09 in
    (`set_headway` ×2).
  - **B** — 009 evening span to 21:05 out / 21:27 in (`set_span`
    ×2).
  - **C** — 006 to Columbia Shores +3 min, 15:00–18:00
    (`adjust_running_time`).
  - **D** — a new stop on 009 outbound; drop stop 2216 from 019
    inbound (`insert_direction_stop`, `remove_direction_stop`).

## Import fidelity

- **QAF-63 DATA GAP** — GTFS direction_id groups branches, not only
  variants: 006 direction 1 holds Fruit Valley (8 min) and VA
  Medical Center (12 min) patterns leaving at the same minutes all
  day; the direction is named "Fruit Valley" by 31 headsigns to 30.
  A planner reads these as two branches.
  Pin: directory `timetable` 006 "1" 1-WKDY.
  Decided: D-44 (2026-11-17). The pattern is the unit and carries its
  own headsign; a direction names none, and no group is added. To
  build: the import and the directory's reads stop naming a direction
  after its majority headsign, and the timetable lists each pattern's
  headsign.

## Resources and comparison (the planner's core loop)

- **QAF-141 UI DEFECT** — in service change, a plan with no service in
  its period has no day type, so the Stops stage's card never reads
  (its frame needs `group`): a stop opened on the map shows an empty
  side panel, with no card and no reason. The record, the bays, and
  the stop's (absent) visits need no day type.
  Pin: fork C-TRAN dated 2027-01-11 (past the feed's last date), open
  the Stops stage, click any stop: the side panel stays empty
  (2026-12-03, on the user's :8080 server).

- **QAF-20 OP GAP** — the scenario diff is half there: per route
  (analysis `service_type_compare`) and per timetable (directory
  `timetable {compare_hash}`) are answered, and analysis
  `coverage_compare` answers the coverage churn (gained and lost,
  served and frequent) between two sides the host names (D-99). What
  is missing is which of one plan's service combinations answers to
  which of the other's when a fork renames or splits a type (D-43's
  matching rule), so no UI asks it yet; fleet deltas have no op.
  Pin: the service-design coverage frame and ProposalScore's
  "Coverage gained and lost" say so; no op takes two network hashes
  for fleet.
  Blocked: D-43 (the matching rule).

- **QAF-103 OP GAP** — a near miss is counted, and a count punishes
  more service: added trips make more arrivals that just miss
  something, so `missed_connections` rows and `network_findings`'
  `misses` rise when the rider is better off. What a rider feels is
  the wait for the next bus after the miss, and no op answers it
  for a hub against the baseline; the session derived it by hand
  from two answers.
  Pin: 2026-11-11 C-TRAN, 071 every 15 min 17:00–21:00 (13 trips
  added): evening near misses at 99th Street involving 071 40 → 54,
  median wait for the next 30 → 15 min; 065 every 15 min midday:
  Fisher's Landing 065→012 near misses 39 → 51.
- **QAF-104 OP GAP** — a calendar change shows in no comparison:
  `plan_compare` and `service_type_compare` compare what each
  combination runs, not which dates run it, so Memorial Day moved to
  Sunday service answers "nothing changed". Missing: the dates whose
  combination differs from the baseline's, and the period's total
  (each day type's days × its daily hours) that an hours budget is
  measured against (D-108).
  Pin: 2026-11-11 C-TRAN fork "Spring calendar" (2027-01-10 through
  2027-05-31): 2027-05-31 removed from 1-WKDY and 1-WKDY/31, added to
  3-SUN and 3-SUN/31 — `plan_compare` reports no route changed in
  any day type; only `day_types` shows Sunday 21 → 22 days.
- **QAF-105 MODEL** — a fork's `through` carries weekly calendars
  only; dated-only overlays end silently. C-TRAN's alternate-Tuesday
  keys (1-WKDY/15, /16: route 899, 4 trips) stop at 2027-01-09, so
  the fork's day types quietly lose them, and continuing them is
  twenty dated exceptions computed by hand (no "every other Tuesday
  until" gesture).
  Pin: 2026-11-11 C-TRAN fork 2027-01-10 through 2027-05-31:
  `day_types` answers three day types, no Tuesday combination.
- **QAF-106 OP GAP** — a baseline whose calendar ends before the
  plan's period cannot be compared on a date: the date-scoped reads
  (`hub_connections`, `missed_connections`, `fleet_summary`) need a
  date both run, and C-TRAN's import ends 2027-01-08 while the pick
  starts 2027-01-10; the session compared 2027-01-08 against
  2027-01-11 by hand.
  Pin: 2026-11-11 C-TRAN, 99th Street Transit Center, base on
  2027-01-08 against the fork on 2027-01-11.

## Coverage

- **QAF-98 MODEL** — nothing pins that adding service never lowers
  the whole-day "frequent" answer. The weekday read 3.2% frequent as
  1-WKDY alone (per service id, import `2beddcb3…`) and 3.1% as the
  combination 1-WKDY + 1-WKDY/31 (import `c6847464…`), though a
  combination only adds trips. The whole-day test is the mean gap over
  a stop's first-to-last span, `(last − first) / (n − 1)`
  (`served_by` in `crates/transit-analysis/src/coverage.rs`). A
  departure added outside the span, further out than the stop's mean
  gap, raises that mean, so more service can make a stop not frequent.
  A fix redefines "frequent all day" so that adding a departure never
  lowers it.
  Pin: 2026-11-06 analysis `type_coverage` members [1-WKDY, 1-WKDY/31]
  on C-TRAN (`c6847464…`, `clark-population.geojson`, 400 m, 900 s,
  min 2) — frequent 15,882 of 516,959, 82 stops.

## Authoring contract

- **QAF-90 DATA/MODEL** — a frequency gesture's new trips run at the
  pattern's early-morning pace in the evening: `set_headway` on 071
  direction 0, 18:00–21:00 every 15 min, under 1-WKDY adds six trips
  timed by the imported profile (D-3: the earliest trip's run time).
  The trip added at 18:00 runs 20 min, and trip 758184 beside it
  (18:15, retimed from 18:12) runs 28 min. Toward 99th Street the
  trip added at 18:00 arrives at 18:23, before the 17:57 trip that
  left ahead of it (18:26).
  Pin: 2026-10-30 directory `timetable` 071 "0" 1-WKDY on the fork
  (`compare_hash` the import) — trip `1-WKDY:pat-071-0-0@64800`
  64800→66000, trip 758184 65700→67380; "1" — trip
  `1-WKDY:pat-071-1-4@64800` 64800→66180, trip 758239 64620→66360.
  Re-confirmed 2026-11-11: `add_trip` on 071 direction 0 at 17:57–20:57
  (1-WKDY) gives each new trip 20 min beside neighbours running
  27–30; the only fix is reading the pattern trips back and
  rewriting each new trip's times (`upsert_pattern_trips`).
  Decided: D-3, D-54 (2026-11-17). To build: the import derives no
  profile. A new trip uses a planner-authored profile that covers its
  departure, else copies the nearest trip's times. A frequency change
  is a target with a tolerance over a range the planner enters, and it
  moves no trip that is within tolerance.
- **QAF-111 OP GAP** — a fork's "runs through" works only at the
  fork. Forked without it, the fork's calendar is cut to its period
, so a pick past the import's last date leaves every key
  with no range. Setting "runs through" afterwards (Change dates,
  the same `set_plan` with `through`) carries nothing, because no
  weekly range is left to carry. The plan says it runs
  nothing, and the only way back is to delete it and fork again.
  Pin: 2026-11-13 C-TRAN, the service-change UI: fork picking
  2027-01-10 with "Runs through" empty, then Change dates, Runs
  through 2027-05-31 — 1-WKDY says "This key has no range", the bar
  shows no day types.


## Beyond blocks (runs, work rules)

The runs layer (`docs/ROADMAP.md` 7): runs cut from blocks under
work rules, and the bid over them.

- **QAF-14 OP GAP** — no run view: report/pull time and place,
  platform, pay, pieces, deadhead per run.
  Pin: block 1-WKDY5004 cut by hand into three pieces reporting
  05:25 / 14:12 / 22:23.
  The runs cut: `docs/units/runs-layer.md`.

## Geography

- **QAF-87 DATA GAP** — the geocoder answers no intersection: the
  regional geocoder (`services/geocoder`, over BBBike's Portland
  extract of 2026-11-28) answers addresses, streets, venues, and
  towns, but "4th plain & andresen" (autocomplete) and "NE 4th Plain
  Blvd & NE Andresen Rd" (search) answer `[]`: the index holds no
  intersections. A rider types the corner a stop is named for.
  Pin: `/autocomplete?text=4th plain %26 andresen` and
  `/search?text=NE 4th Plain Blvd %26 NE Andresen Rd` → no features
  (2026-12-02).
- **QAF-85 DATA GAP** — C-TRAN's Trapeze roads cannot carry
  walking. The export codes every state route CFCC `A10` — I-5 and
  I-205, and also NE Fourth Plain Rd, W Mill Plain Blvd, NE 117th
  Ave, W Main St (Battle Ground), Lewis River Rd, and the on-ramps
  ("ONTO I-5 NB"): 468 street names — so its class cannot tell a
  freeway from an arterial, and it holds no sidewalk, path, or
  stairs. Read as the spec reads CFCC (D-30), walking refuses every
  A1 street: the stops on NE 117th Ave, NE 162nd Ave, and W Main St
  lose their street walks. The fix is the data, not the model: an
  OSM-sourced streets document for walking (the import reads OSM
  `highway`), the Trapeze roads kept for driving and drawing.
  Pin: streets `walks` on the C-TRAN network (`sha256:2beddcb3…`)
  and roads (`sha256:48fe6c89…`): stops 812 and 852 (NE 117th Ave &
  Padden Pkwy, 205 m apart) have no walk; 46 of the 2,924 stop pairs
  within 300 m straight-line have none. Router `plan` 812 → 852 on
  2026-10-29 at 08:20 walks 158 s in a straight line, and over the
  walk table rides route 007 around, arriving 08:51.

## Outages

- **QAF-129 OP GAP** — a live feed that keeps answering with old data
  reads as live. The live path reads a snapshot's header timestamp only
  to decide whether an alert is in force (`crates/transit-rt/src/live.rs`).
  No op answers a snapshot's age, or whether its vehicle positions
  stopped moving. So a feed that answers 200 with a frozen snapshot
  shows its buses and predictions as live in ride-now, the stop
  display, and disruptions. The fix is the snapshot's age in the live
  answer, against the host's clock. The age past which a snapshot is
  not live is the agency's to name.
  Pin: seen in the code, 2026-11-19. To reproduce: serve one C-TRAN
  vehicle positions file as the deployment's feed for an hour; the
  pages show its buses as live.

- **QAF-132 DEFECT** — a fork made in the first moments after service
  change opens is lost without a word. The form clears and the plan
  list never shows the fork. The likely cause: the plan set's first
  load and the fork each ask `plans timeline`, and the first load's
  answer could land last and replace the list. `syncPlanRows` in
  `web/src/uis/service-change/host.svelte.ts` now keeps only the
  latest call's answer. Not yet confirmed on C-TRAN.
  Pin: seen on C-TRAN, 2026-11-20. To reproduce: open
  `service-change.html` in a fresh profile, and at once open
  "Plan & calendar", fill a name and a date, and press Fork. The same
  steps after 1.5 s keep the fork.

## Data the bus does not have

- **QAF-5 DATA GAP** — no demand axis: no ridership or load data,
  so resource questions price cost but not benefit (cut the
  post-22:00 tail?).
  Pin: 10 blocks run past 23:00 and no op says who rides them.
- **QAF-17 DATA GAP CATALOG** — the planning data absent from the
  bus: pay rates and multipliers; relief points; garage locations
  and deadhead costing (derivable via cap-streets once a base
  exists as data); the workforce (headcount, seniority, extra
  board); observed segment runtimes by hour; historical rt
  aggregates; layover facility capacity; OD demand; fares and
  elasticity; fleet by type and spare ratio; battery range; the
  paratransit coupling; overlay drivers (school and college
  calendars behind the 1-WKDY/15, /16, /30, /31 overlays);
  seasonal and event variation.
  Pin: none of these questions can be asked through `caps-run`.
