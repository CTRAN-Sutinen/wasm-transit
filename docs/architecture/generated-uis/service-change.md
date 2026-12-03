# service-change

`service-change` (`src/uis/service-change/`) serves the same need as
service-design, laid out as the stages a service change took when it
was worked through on C-TRAN: Plan & calendar, Scan, Stops, Route,
Vehicles & hours, and Proposal, under one selection bar. Its authoring
path is shared with service-design (`src/uis/authoring.svelte.ts`).

- There is no base network. The picks the deployment publishes and the
  drafts on this device are one list by pick date. A published
  pick and the deployment's feed are read-only; a change goes into a
  fork whose calendar is its period. An imported feed picks on
  its first service date. Day types are a trial (D-137).
- A stop belongs to the network, not a route, so it has its own stage.
  A stop's life is the stops app's. A new route may take in a
  stop the plan does not hold by copying its record, and is
  created in one change, refused whole.
- The Stops stage reads a stop's card (directory `stop_detail`): its
  record, a station's bays, and every pattern that visits it. In a
  plan the planner may change, the card replaces the stop on every
  pattern with another (author `replace_stop`) or stops serving it
  everywhere (`withdraw_stop`). The stop's own record never changes
  here.
- The Route stage draws the open direction on a map (directory
  `direction_map`): each pattern's line and stops, and faded, the stops
  near a line that it could serve (never a station: a trip visits its
  bays). The gestures act on every pattern of
  the direction, or on the one pattern the planner picks: serve a nearby
  stop where it falls along the line (`serve_stop`), stop serving one
  (`remove_direction_stop`, or `remove_pattern_stop` for one pattern),
  or open a stop on the Stops stage.
- A redrawn line follows the published streets: each point the
  planner clicks is snapped and joined to the last (cap-streets `snap`
  and `route`). The streets to confirm are listed, and the planner
  confirms them before the line is saved (author `draw_alignment`, for
  the pattern or every pattern on its line). Clicks made while a leg
  traces wait their turn. The stage then shows the old and new length,
  names every pattern the new line moved (the answer's `touched`), and
  lists each stop now more than 100 m from a line, to stop serving it
  or open it. No running time moves; the
  planner enters a change with the timetable's gestures.
- A pick read (publish and export, cap-stops `read_pick`) re-measures
  the visits of each stop whose record moved, and warns where a line is
  now far from it.
- Nothing is compared until the planner chooses a plan to compare
  against. Only the Scan and the Route show the comparison.
- A stage's reads run again when it opens.

Its failure table is service design's. The streets are one more input: when
they cannot be read, or the deployment publishes none, a line is drawn
freehand between the points clicked, and the stage says so. A leg the
streets cannot join is freehand too. Service change also shows the
published picks. When they cannot be read and the page holds none, it
says so beside the plans.
