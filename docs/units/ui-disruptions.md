# UI: running today's service through disruptions

The disruptions page answers what is disrupted today, whether an alert
explains it, and what dispatch has noted. Status, Alerts, Dispatch, an
opened disruption with its notes, the alert form, what riders see of
an alert, and its preview are built and walked on C-TRAN
(`src/uis/disruptions/`, `e2e/ui-disruptions.spec.mjs`;
`docs/architecture/generated-uis/disruptions.md`). This unit holds what is left.

Vehicle assignments and trip coverage are not here. CAD/AVL holds
them. The page stays one workspace for dispatch,
communications, and customer service until it is clearly overloaded
(D-209).

## Dispatch

Dispatch works in CAD/AVL, which produces the live feed, so a tab that
repeats the feed gives them nothing. The tab answers what dispatch
needs to tell the rest of the agency and riders, and what dispatch
knows that the feed does not carry yet (D-213, 2026-12-02).

- **Without an alert** comes first: the gap list (disruptions
  `gaps`), the same list the Alerts tab shows. Each row has Start
  alert and Add note.
- **Cancel trips.** One trip, several trips, or a block from a time
  on. Each is an ordinary trip cancel in the edit document (divert
  `cancel`, which the page does not link yet). A block cancel is a new
  divert op that writes one trip cancel for each trip of the block
  that starts at or after the time, in one log entry. The reason is a
  note, not a new field. The library op and its law tests come first.
- The feed's cancels and dispatch's cancels stay listed by source,
  with no merge rule. The page keeps nothing of a feed cancel after the
  feed drops it.
- **Notes about more things.** `NoteTarget` gains a route, a block,
  and the day, with the notes kind's version and schema lock moved
  (`docs/FORMATS.md`).
- **Late now leaves Dispatch.** The route view in Status keeps each
  bus's adherence. QAF-127 goes with it.
- Detours stay as below.

The block-cancel op and the note targets do not touch `web/`. The page
work changes `system/renderers/DispatchBoard.svelte`, so it waits
until the UI system work (`docs/units/ui-system.md`) leaves
`web/src/system/`.

## Questions left

4. Where does this detour go: which stops does it skip, and what
   path does it take on the streets?
5. What does the detour do to the trip's path, the boards, and the
   trip plans?
8. Have the others working today seen this change or this note?

## Detours (questions 4 and 5)

The page lists detours and draws the stops they skip, but has no
screen to draw one. That screen needs its own design pass before it
is built.

- The ops exist: divert `draft`, streets `snap` and `route`, divert
  `propose`; then runcut `trip_path`, board `stop_board`, and router
  `plan_compare` with `edits_hash` for what the detour does. Streets
  traced route 72's detour along NE 137th Ave on the county roads
  (2026-11-06).
- A diversion draft is not persisted yet. When this UI first keeps
  one, the draft gains its kind and version tags and a schema lock
  like every persisted kind (`docs/FORMATS.md`, "Versions" and "The
  schema lock"), and its exemption in cap-abi
  `tests/formats_inventory_test.rs` goes.
- A detour's alert starts from its gap, as a cancel's does now.

## Who has seen it (question 8)

No op answers it. It needs a decision first: whether the agency keeps
a record of who has read a change or a note, and where. sync
`sync_edits` and the notes log exist, and the manifest pins
`notes_hash`, so a page already sees a new note at its next read.

## The alert form

- "Applies to" takes stops, a route, a route at stops, a trip from a
  gap, and the whole agency. Left: a direction, a trip picked by hand,
  and a stretch of stops along a route.
- The window when service is affected (`impact`).
- "Created" and "Last edited", with who and when, from the alerts log.

## When it fails

The page has no failure table yet (`docs/architecture/generated-uis.md`,
step 5). Write it for the server, the bucket behind it, each live
feed, sign-in, and the device's network. Ask the user what dispatch,
communications, and customer service do instead in each case. Known
now: the page says when a live feed does not answer, but not how old
the last positions are. A note or an alert cannot be written while the
server does not answer.

## Other open items

- Dispatch's late list shows a bus twice when its block's next trip is
  also late (QAF-127).
- Dispatch's notes name their subject by id (QAF-128).
- Partial cancels.

## Done when

- Dispatch is the tab above: the gap list first, trip and block
  cancels written to the edit document, notes on a route, a block, and
  the day, and no late list.
- The failure table is written, and the page meets each row.
- Questions 4, 5, and 8 are answered on the page, or 8 is decided
  out of scope.
- The alert form takes every "Applies to" above, the window, and the
  log's "Created" and "Last edited".
- `e2e/ui-disruptions.spec.mjs` covers each, and a dogfood session on
  C-TRAN walks every control: a dispatcher draws a detour, writes its
  alert, cancels a block for the afternoon, and notes a cancelled trip; a communications writer writes an
  alert from a template; customer service reads all three without
  signing in.
