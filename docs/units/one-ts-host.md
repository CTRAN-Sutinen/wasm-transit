# One TypeScript host

The browser and caps-run are one TypeScript host with two front ends.
They share every part of the host that is not UI, and every op call in
them is typed. Today they share only the modules. caps-run
(`tools/caps-run.mjs`) and the scripts beside it each keep their own
copy of the host, and a contract file and its test keep the copies in
step. A rule in one copy is an answer that only that host gives
(`docs/architecture/hosts.md`, "A host routes, and applies no rule").
The Go server stays its own host, because it is Go.

## What is copied today

Measured 2026-12-01 with grep, and with `carto query dupes`. The
copies have different shapes, so `dupes` scores them under 0.5, and
grep finds them by the exports they call.

- **The module ABI** (alloc, invoke, read the length-prefixed answer,
  free; the pinned hash; the refusal of a module with imports), in four
  files: `web/src/bus.worker.ts`, `tools/caps-run.mjs` (`instantiate`),
  `crates/cap-abi/independence.mjs`, and `crates/cap-abi/caps-smoke.mjs`.
  `web/gates/parity.mjs` holds the ABI to `bus.worker.ts` inside `web/`
  only.
- **SHA-256**, in four helpers: `sha256Hex` in `web/src/engine.ts`,
  `contentHash` in `web/src/bus.worker.ts`, `sha256` in
  `tools/caps-run.mjs`, and `sha256` in `tools/journal.mjs`.
- **The engine's work**: registering a document by its hash, the
  journal (`web/src/bus.worker.ts` and `tools/journal.mjs` write one
  format twice), the upstream heads and blobs (`web/src/engine.ts` and
  `tools/upstream.mjs`), the agency's time zone (`web/src/clock.ts` and
  caps-run's `zoneOf`), and the hint for a refusal
  (`web/src/refusals.ts` and caps-run's `hintFor`).
- **The contract between the copies**: `web/src/uis/host-contract.json`
  and `tools/upstream.test.mjs`.
- **Op chains**: `dupes` matches four of `caps-smoke.mjs`'s chains
  (`coverage`, `windowed`, `rippedChain`, `runcutChain`) to the UI
  hosts' `answer` functions, at 0.35 to 0.43. Read them before step 4:
  where a smoke chain asks what a page asks, it calls the page's code.
- **Untyped ops**: `tools/gates/sessions.mjs` sends 121 ops as JSON
  text, and caps-run checks no request against its op until the
  module answers.

## Scope, in order

1. **The module core.** One TypeScript module holds the ABI, the
   pinned hash, the refusal of imports, the kernel op codes, and the
   one SHA-256. The browser's worker and a Node worker are thin
   adapters over it. caps-run, `independence.mjs`, and `caps-smoke.mjs`
   load modules through it. `web/gates/parity.mjs` reads every JS and
   TS file in the tree, so a fifth copy of the ABI fails the gate.
2. **The engine core.** `web/src/engine.ts` splits into a core that
   both hosts run and the browser's own parts. The core holds `Doc`,
   registering by hash, the typed `ask`, the answer cache, `keep`, the
   journal, refusals, the clock, and the manifest and upstream reads
   (over `fetch`, which Node has). The browser keeps IndexedDB, the
   service worker, and the bus worker. Storage is passed in: IndexedDB
   in the browser, `.caps-sessions/` on disk for caps-run.
3. **caps-run on the core.** caps-run becomes TypeScript and runs on
   Node's type stripping (Node 22.22 runs `.ts` with no build step).
   It keeps only what an agent's front end needs: the arguments, the
   small printing, the sessions, and `list`, `search`, `tools`, and
   `kind`. Its agent-facing behavior does not change
   (`docs/architecture/registry.md`).
4. **Typed ops.** `tools/gates/sessions.mjs` and the smoke chains
   become TypeScript and call the typed `ask`, so a renamed op or field
   fails the type check. An op that an agent types on the command line
   (`--op '<json>'`) is checked against its request schema from the
   registry before the module runs, and the refusal names the field.
5. **Delete the copies.** `host-contract.json`, `upstream.test.mjs`,
   `tools/journal.mjs`'s and `tools/upstream.mjs`'s duplicated work,
   and the extra SHA-256 helpers go. `hosts.md` says that the browser
   and caps-run share one TypeScript host, and that the modules are the
   only code the Go server shares with them. Its "Rejected: shared
   host code" entry is rewritten to name the Go server only.

## Constraints

- **The shared core runs in Node without a build.** It uses only
  syntax that Node can strip (no `enum`, no parameter properties), and
  its imports name their `.ts` files. `web/tsconfig.json` already
  allows `.ts` imports. It adds `erasableSyntaxOnly`, so the type check
  refuses what Node cannot run.
- **One op caller still holds** (AGENTS.md, "One op caller"). The core
  is the one caller. A front end never calls a module.
- **Parity holds as it does now.** The browser, caps-run, and the Go
  server answer the same bytes. `just test`'s replay and
  `independence.mjs` show it.

## Done when

- `rg -l 'transit_alloc|transit_invoke' -g '*.{ts,mjs,js}'` finds only
  the module core, the parity gate's patterns and fixtures, and the
  docs site's prose.
- `web/gates/parity.mjs` fails a broken fixture that drives the ABI
  outside the core from `tools/`, and `web/gates/gates.test.mjs` holds
  that fixture.
- caps-run is TypeScript on the core, and `node --test
  tools/gates/sessions.test.mjs` and `tools/gates/sessions.ts` pass.
- A renamed op in a capability's `Request` fails `just test` at the
  type check, before any module runs.
- A misspelled field in `caps-run <cap> --op '<json>'` is refused
  before the module runs, and the refusal names the field.
- `host-contract.json` and `upstream.test.mjs` are gone.
- `just check` passes, and a session journal written by caps-run
  replays the same as before the change.
- `hosts.md`, `registry.md`, `web.md`, and the header of caps-run
  describe the one host.
