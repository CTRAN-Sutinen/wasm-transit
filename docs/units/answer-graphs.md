# Answer graphs as data

A page's questions are data that the browser and caps-run both run. For
each frame, a UI declares which op answers it, from which inputs and
which other answers, with which arguments. The engine core runs that
declaration in the page, and caps-run runs the same declaration for an
agent. The host keeps only what the person sees: which answer goes in
which piece of state, and the defaults of the controls. A rule that
changes an answer is an op (AGENTS.md, "Parity").

## What is true today

Each UI's questions are data. `ui.json` holds `answers` (inputs, nodes,
and the answers that an input derives from), `web/src/uis/declared.ts`
runs them in the page, and `caps-run ui <id>` runs the same declaration
for an agent (`docs/architecture/generated-uis.md`, "The answers";
`docs/architecture/registry.md`). The six hosts bind each node to the
page's state and no longer build an op's arguments. The rules that
changed answers are ops or op fields: `day` on a service group and on a
day-type group, `streets.ends`, `board.stop_boards`, and `alert` on
`alerts.flags`. `ride-now`, `stop-display`, and `disruptions` share
`liveFeedReader` and `importZip` in the kit.

## Still open

1. **Plan reads still ask inside a host node.** `document_active` and
   `document_compare` in `service-design` and `service-change` call
   `readPlan(…, readStoredNetwork)`, which asks `migrate.version`,
   `migrate.migrate`, and `author.apply`. Declare that chain as nodes
   (`migrate.migrate` already answers a current document unchanged, with
   `from` equal to `to`), so that no host node asks. The host then keeps
   only the store reads and `setPlan`.
2. **The parity gate covers three UIs.** `web/e2e/answers-parity.spec.mjs`
   compares every shared node's answer in the page and in `caps-run ui`
   for `stop-display`, `ride-now`, and `service-design`. Add
   `disruptions`, `stops`, and `service-change`, and `ride-now`'s stop,
   trip, and route views.
3. **`carto query dupes`** finds no pair above 0.8 between
   `web/src/uis/ride-now/` and `web/src/uis/stop-display/`. It has not
   been run on a fresh index since the live-feed code moved to the kit.
   `status`, `release`, and the readers of `manifest`, `network`, and
   `edits` may remain similar.
4. **`just check` passes.** `just test` stops at `cargo run -p cap-abi
   --bin arch-gates`, which names `server/ops/ops.go` lines 1034,
   1041, 1347, 1354, 1949, and 1956 (the stops and notes kinds). That is
   the go-typed-ops work, not this unit. The gates after it have not run
   on this change. A full `just e2e` passes except for the specs that
   item 5 names and a few that time out under the suite's load
   (`deploy-builds`, `ui-stops`, `ui-disruptions`'s first test, and
   `disruptions-log`); each passes alone with one worker.
5. **One e2e spec fails in the tree for a reason outside this unit.**
   `ui-disruptions.spec.mjs` "an alert from a gap" finds two tabs named
   "Ended", because `AlertsBoard.svelte` renders its tabs twice (the
   `Tablist` and the old buttons). Fix the component and delete this
   item.

## Constraints

- **The declaration holds no logic.** A node is a capability, an op,
  the inputs and nodes it needs, and arguments that are plain
  references (`$group.members`, `$groups.groups.0.id`). It has no
  conditions, loops, expressions, or formatting. Logic that changes
  an answer is an op. Logic about what the person sees (whether a
  frame shows, a default selection, a reset) stays in the host.
- **The person still routes.** Which question to ask is the person's
  choice (`docs/architecture/hosts.md`, "A host routes, and applies no
  rule"). A declaration names the inputs the person sets. It never
  decides for them. Where the person picks between two ops (ride-now's
  depart and arrive plans), both are nodes, and the host shows one.
- **Nothing a page shows changes.** Every node answers the same bytes
  before and after. The e2e specs of all six UIs pass unchanged.

## Done when

- No `host.svelte.ts` asks inside a node's `run` (item 1).
- `caps-run ui <id> --input …` prints every node's answer for all six
  UIs, and the gate holds each one equal to the page's (item 2).
- `carto query dupes` finds no pair above 0.8 with one side in
  `web/src/uis/ride-now/` and the other in `web/src/uis/stop-display/`
  (item 3).
- `just check` passes (items 4 and 5).
