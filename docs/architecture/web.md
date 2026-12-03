# The web (`web/`)

The web layer is Svelte 5 runes and Vite, in TypeScript. It is a
multi-page build. `/` is the picker (`index.html`, `src/picker/`), with
one card per generated UI ([generated-uis.md](generated-uis.md)). Every
page is a generated UI, and there is no other shell. The browser is one
of three hosts. [hosts.md](hosts.md) gives the rules it keeps with the
others and how it differs.

Every page lives at the bundle's root, and every fetch is relative, so a
bundle serves from any path. The relative fetches are the built assets
(Vite's `base: "./"`), `caps/manifest.json`, and the
deployment's `manifest` and `blobs/`.

## Parity

An agent (caps-run), the Go server, and the browser run the same ops and
get the same bytes. If the browser computes an answer in TypeScript, the
other two hosts cannot give that answer. So `web/` holds two kinds of
code:

- host glue: I/O, fetch and pagination, IndexedDB, the clock, the outbox,
  settings, polling, the sync POST, and the bus worker
- render components: props in, events out, and formatting

A join, fallback, threshold, record builder, or geometry rule in
TypeScript breaks parity, however small. Put it in an op.

Two rulings follow:

- **The live document.** cap-rt resolves an rt snapshot and the network
  into a kernel document, addressed by hash. It holds the delays per
  trip instance and stop, and the service alerts in force. cap-board and
  the router consume it by hash. The board decides which alert touches
  which departure, and the op resolves rt trip ids. Thresholds (the
  on-time window) are op parameters.
- **Geometry is a model answer.** An op answers the path that a trip
  takes today (diversions, the authored alignment, an itinerary leg's
  ridden segment). `web/` draws the GeoJSON it receives.

The web gates in `just test` enforce parity:

- No component imports the bus.
- No host code reads raw rt `stop_updates`.
- Nothing clones a document to mutate it. Every change is a
  NetworkEdit through cap-author.
- Only the engine (`src/engine.ts` and the engine core,
  `src/core/`) imports the bus (`src/bus.ts`). Only the bus spawns the
  bus worker. Only the module core (`src/core/module.ts`) loads or
  calls a module, anywhere in the tree.

Each gate's allowlist only shrinks, and all are empty. The determinism
gate also holds the modules pure. No crate's library code uses a clock,
randomness, or the environment (hosts pass time in), so an answer is a
function of its inputs.

File ownership:

- `src/mapview.ts` only shapes GeoJSON. Every line the map draws is an
  answer from the bus (cap-router `itinerary_paths`, cap-directory
  `focus`). It turns `[{lat, lon}]` into `[lon, lat]` and computes no
  geometry.
- Components are render-only. No component imports the bus or a UI's
  host layer (the web gates and the generated UIs gates in `just test`).
- `src/engine.ts` is the one caller of a module's ops ("The engine",
  below). It is the engine core (`src/core/engine.ts`), which caps-run
  runs too, connected to the page's bus worker and deployment
  ([hosts.md](hosts.md), "One TypeScript host").
- `src/bus.ts` is the page's side of the bus worker. Only the engine
  imports it. It holds the one Worker, spawned on first use, and its
  calls as promises. It carries messages and decides nothing.
- `src/documents.svelte.ts` is the device's document store. Each record
  is keyed by the hash of its bytes, as the sync store keys its blobs.
  A document's identity on the bus is its module's load answer.
  `current` is a pointer. A record that a migration made names its
  source (`produced_by`), and the source stays. IndexedDB persists the
  store. ride-now keeps its watchlist and its device records
  (`recent_places`, `live_feeds`) there. A kind written on every use
  replaces its history (`replace`). `localStorage` keeps only
  presentation preferences (the map's last frame and fix).
  - ride-now reads a stored watchlist through the board's load. If the
    board refuses it, it comes forward through cap-migrate as a new
    record. The page fetches cap-migrate alone, beside its assembly,
    only then.
- `src/plans.svelte.ts` owns the service plans: the authored network
  documents that service-design keeps on the device. They are plain
  data, replaced whole, and persisted in IndexedDB. Stored plans
  restore through a module. `restorePlans(readStoredSet)` reads the set
  through cap-network (`stored_plans`). It gets the plans, or a refusal
  of another kind or a newer version, and then the page never writes
  over the set. Each plan is read on first use, through the UI's
  declared answers: `migrate.migrate` with `keep_current` brings it to
  the version this build reads, and cap-author's `apply` with no edits
  answers the canonical document, so a plan saved under older field
  names comes back in the current shape (`tookPlan`;
  [generated-uis.md](generated-uis.md)). When a migration brought a plan
  forward, the set as stored is kept first in the document store
  (`plan_set`). The host never sniffs a shape.
- `src/basemap.ts` is the basemap choice that every map view shares
  (the deployment's tile service, else OpenFreeMap), and the MapLibre
  worker wiring. It reads the TileJSON that the manifest names
  (`services.basemap`) once, for the tiles' bounds and zooms. The
  basemap style uses the glyphs and sprites in `basemap-assets/` when
  `just basemap-assets` installed them. The code probes for them and
  never configures them. Otherwise the style uses protomaps.github.io.
  `pickStyle(near)` returns the view that the map opens on. Each map
  component owns its map (`window.__map` is the e2e hook).
- `src/viewport.ts` holds pure presentation rules for a map's camera:
  - `startView` chooses the rider's last fix where tiles cover it, else
    the view that the network was last framed on, else the archive's
    view.
  - `shouldFrameNetwork` is true only when nothing better is known: no
    fix is pending, no fix arrived, and the camera did not open inside
    the network.
  - `sameView` stops the code from moving a camera that is already on a
    view.

  No camera move may precede the move that the rider ends on, because
  each such move fetches tiles that are thrown away. The last fix and
  the last network frame are the rider app's own device data
  (`ride-now:last-fix`, `ride-now:network-view`). Its host layer keeps
  them in `localStorage` and passes them to RideMap as `start` and
  `framed`. RideMap reports a frame it gave as `onframed` (D-90).

### The engine (`src/engine.ts`)

The engine is the engine core (`src/core/engine.ts`), which the browser
and caps-run both run, connected to the page's bus (`src/bus.ts`) and to
the page's base URL. `src/engine.ts` adds what only a page has: the
`window.__bus` hook and the journal as one base64 file.

A host asks `ask(capability, op, args)`. The request types are
generated, and so is the map from each capability to its request and
answer (`src/types/caps.ts`, from the `crates/cap-*` directories, by
`just types`). The engine names no capability, and no kind that the
kind table routes generically (`docs/architecture/bus.md`, "Each name
is declared once"). Every `*_hash` argument takes a `Doc`: a document version
with its kind, its value or bytes, the document it is read over, and the
hash its server pins.

A generated UI's host names its page first (`assemble("<id>")`). Every
capability that the page's linked assembly links answers in that one
module instance (the bus worker, below). A capability that the assembly
does not link answers alone.

**Registration and answers.**

- The engine registers a `Doc` in a module instance on first use. It
  uses the kernel's load of the document's kind, on its bulk op over the
  document's bytes. The worker answers each kind's code from the
  manifest's kernel ops, and the load names the identity in its one
  `<name>_hash` field. `load` answers the load's whole answer (a feed's
  summary, a layer's headcount). So a document registers once per page,
  however many capabilities read it.
- The engine asserts that every instance answers the same identity.
- The engine caches answers under the journal's key: the module's
  pinned hash (the assembly's hash) and the request's bytes. In a linked
  module, the request's bytes name the capability.
- `produced` adopts a document that an op answered (an import, an
  `apply`, the live document) as registered where it was made, for every
  capability linked there.
- A page can decline to receive a document, as the stop display and
  ride-now do with their live document (`with_document: false`; ride-now
  reads the vehicles and alerts beside it). Such a document
  carries the ask that creates it again (`remint`). `together` says
  whether capabilities share an instance, so a host can decline a
  document.
- `available` says whether a capability assembled. `ask` throws
  `Unavailable` when it did not.

**Served documents.** These functions read the deployment's published
documents:

- `servedNetwork`, `servedStreets`, and `servedWalks` refuse a document
  that does not answer its pinned hash. `servedNetwork` checks it in the
  first of the page's named readers that assembles, so no module holds a
  copy only to check it.
- `servedNetwork` takes the page's local date. When the manifest pins a
  published plan set (`plans_hash`), it asks the plans module which pick
  is in force (`in_force`). It then loads that pick's network by hash
  (`blobs/<network_hash>.gz`) with the default boundary. Before the
  first pick takes effect, it loads the import by the manifest's pins
  (`blobs/<network_hash>.gz`, `blobs/<boundary_hash>`). One manifest read
  names both pins, so the boundary always belongs to the network.
- Every pin is the manifest's, so a static host serves the same
  ([static-deployment.md](static-deployment.md)).
- `servedNetwork` throws `Unavailable` when picks are published and the
  plans module does not assemble. A page never guesses which schedule
  runs.
- `servedNetwork` holds the network as the gzipped bytes that the server
  sends. The page never unzips, parses, or re-encodes it. Every module
  that it registers in decodes the stream itself. A heading asks the
  directory's `about` for the network's name.
- `servedNetworkValue` returns the network as a value that the planner
  forks.
- `publishedPlanSet` and `publishedPickValue` are the planner's
  timeline. They return every published pick, and one pick's network as
  a value. The page fetches them gzipped and decompresses them.
- `served(kind)` returns one of the deployment's logged documents (the
  stops, the stop requests, the service alerts, the alert templates, the
  notes) by the manifest's `<kind>_hash`, as bytes the page never parses
  (D-206). `kind` is the kernel's id for the kind
  (`crates/cap-abi/src/kinds.rs`).
- `stopWarnings` returns the warnings of the stops that a plan visits
  and that are not in service over its period. It asks cap-stops
  `read_pick`, which derives the period from the published plan set.
- `servedFeed` returns the agency's feed as the deployment imported it:
  the manifest's `network_hash`, with `feed_hash` as its id. The stops
  page uses it to show the feed's recorded changes.
- `withStopVersions` returns a plan with the stops' history over its
  period. It asks cap-stops `export_pick`, which derives the period from
  the published plan set. Each stop's record is on its pick date, and a
  stop whose record changes inside the period becomes one stop per
  version. An export carries this, as the server's `GET /feed` does.

**Dropped documents.** A module may drop what it holds ("The bus
worker", below). Asking for a dropped document gives the module's
unknown-hash error. The engine then registers the document again (or
creates it again) and asks once more. A host never sees this.

`keep` names what survives. Every module instance drops every document
that `keep` does not name, or that a named document is not read over.
The rider pages call `keep` when they adopt a network and when the edit
document changes. service-design calls it after every change it adopts:
the plan set's current networks and the layer. Each `apply` creates a
network, and undo registers a dropped version again.

`window.__bus` is the e2e's inspection hook. It shows the module
instance that a capability answers in, what the instance holds, its
memory and resets, the ceiling, and a replay of the last op asked of a
capability, past the answer cache.

### The journal

A page journals every module call through the same code as the runner
([registry.md](registry.md), "The journal"; `src/core/journal.ts`), so
a page's session replays through `caps-run`.

- `?journal` in the page's URL turns it on (`src/uis/kit.ts`). It is off
  by default, because it keeps the bytes of every request: each document
  the page registers and each rt snapshot.
- The bus worker records each call when the module answers. A line names
  the page's run, the instance (the module and its resets), the
  capability, the module hash (the page's linked assembly), the op, and
  the hashes of the request and the outcome. A refusal that the engine
  recovers from (a dropped document) is not recorded.
- `transitJournal()` (the console, or a test) gives the journal as one
  file, `{journal, blobs}`, with each request's bytes in base64 by hash.
  `caps-run replay FILE.json` replays it.
- Replay runs the journal on the page's own linked assembly (from
  `web/public/caps`), so every call answers the same. With `--single`,
  it runs each capability on its own module. A document that stayed in
  the page's assembly (the stop display's live document) then cannot
  cross, and replay says which calls it cannot repeat.

On C-TRAN, the stop display at Fisher's Landing TC journals 8 calls and
0.7 MB of requests (the network crosses as the server's gzipped bytes),
and replays in under a second. `e2e/journal.spec.mjs` pins both replays
on the fixture.

## The UI system

The generated UIs share one system of components in `src/system/`. Each
UI builds its own copy, so a change reaches a UI when that UI is built
and deployed again.

```
src/system/tokens.css     the tokens (colors in light and dark, the chrome
                          bar's, and the scales), the agency's face, and the
                          page base
src/system/profiles.css   each profile's values for the scales
src/system/primitives/    controls with no domain: button, field, chips, choices,
                          table, badge, notice, dialog, combobox, tab list, the
                          panel (TaskFrame), roving.ts
src/system/renderers/     one answer type each (a type in src/types/), and the
                          helpers that format answers for display
src/system/frame/         the host's own state that shells share: sync status,
                          signing in
src/uis/<id>/             the shell, its host, and the parts only that UI uses
```

- Imports go down only. Nothing in `src/system/` imports a UI. A
  primitive imports no answer type and nothing above it. Renderers and
  the frame do not import each other; a shell joins them. The
  generated UIs gate (`web/gates/uis.mjs`) checks each rule.
- A component that draws an answer type is a renderer, even when one UI
  uses it. A flow that writes, a map that joins several answers, or a
  part that lays out one UI's view lives in that UI's folder.
- A renderer is render-only ("Parity"): props in, events out,
  formatting only.

A profile says how a screen is used, and sets the scales to match: the
type scale (how far away the person reads), the spacing and the row
height (one answer at a glance, or many rows compared), and the
motion.

| profile | used | UIs |
|---|---|---|
| signage | read across a room, no controls | stop-display |
| rider | a phone, a short task | ride-now |
| field | a form or a record at arm's length, on a phone, a tablet, or a desk | stops |
| operations | a desk, many rows beside a map, a long session | disruptions |
| workspace | a desk, dense tables, a long session | service-change, service-design, the stops Work and Feed review screens |

- A UI names its default profile in `ui.json`, and the build writes
  it on the page's `<html>`. A shell can set another profile on one
  screen's container (`data-profile`), and the screen's components
  take its values. The generated UIs gate checks that each profile
  named is one that `profiles.css` defines.
- The target size follows the device, not the profile: a touchscreen
  (`pointer: coarse`) gets targets a finger can hit, in every profile.
- A renderer reads its profile only through the tokens, never by
  asking which UI or profile it is in.

## The bus worker

`src/bus.worker.ts` is the page's adapter over the bus
(`src/core/bus.ts`), which caps-run's Node worker runs too. The module
core (`src/core/module.ts`) is the only wasm loader. Every module that a
page assembles lives in one module Worker, off the thread that renders
the page.

A generated UI's page runs one module instance: its linked assembly (the
manifest's `assemblies`). The assembly holds every capability that the
page uses, over one kernel registry. So a document registers once per
page and crosses between capabilities by hash without leaving the
instance. A capability that the assembly does not link runs alone
in its own module instance. When the assembly does not load, every
capability runs alone.

The worker does these steps:

- It validates the manifest.
- It fetches each module on demand and verifies its bytes against the
  pinned hash.
- It compiles and instantiates the module.
- It degrades per capability. A module that fails to assemble is
  `Unavailable` for the capabilities it would answer, and the other
  capabilities answer.

Each `ensure` answers a capability's route: the instance it answers in,
that module's hash, its index there, and whether the module links
several capabilities.

Document bytes cross to the worker per registration. The worker copies
them and never keeps them. The page owns the documents, and a reset
registers them again from the page.

Wasm linear memory never shrinks. Eviction lets a module reuse what it
freed, but a peak stays allocated for the instance's life. So the worker
holds a memory ceiling per instance of 128 MiB, twice the largest
working set measured on C-TRAN. service-design holding five plans'
networks is 66 MB. A rider page holds one network, 16-18 MB (D-70).

The worker applies the ceiling before an op, never before a
registration. It replaces an instance when all of these are true:

- The instance is past the ceiling.
- The instance has answered an op since it was made.
- The instance was not reset in the last minute.

The fresh instance is of the same compiled module. It drops the state of
every linked capability together, and the reply says so. The engine
voids that instance's registrations (a generation per instance) and
registers again what the op names, each document once. Modules are pure,
so the fresh instance answers the same bytes. The guards stop a working
set above the ceiling from looping.

The e2e pins both bounds (`e2e/ui-stop-display.spec.mjs`, "a display
left polling stays bounded"). Sixty polls of distinct rt snapshots
plateau the rt registry and the assembly's linear memory. A forced
ceiling replaces the instance once per op, with the same answer. The e2e
also pins the one instance ("the display runs one linked module", and
ride-now's first spec): every capability asked answers in the UI's
assembly, which holds the network once.

## Signing in

A page reads without signing in. A write carries the signed-in
person's token. `src/signin.svelte.ts` is the pages' one sign-in. The
pages are a public single-page client of the agency's provider. The
manifest's `auth` names the issuer, the client id, and the scopes (the
server's `-oidc-client-id`).

Sign-in uses the authorization code flow with PKCE. The page reads the
provider's discovery document, goes out to the authorize endpoint and
back to the same page and hash, and exchanges the code at the token
endpoint. The tab's session storage keeps the tokens, and the page
refreshes them with the refresh token.

A read that needs the signed-in person (an attachment) goes through
`readFetch`. Every page write goes through the page's outbox,
which sends it with `writeFetch` (`POST /logs/<log>`, `/stops`,
`/plans`, `/stop-requests/work-order`, `/attachments`;
[updates-offline.md](updates-offline.md), "The outbox"). A 401 holds
the outbox: the write waits on the device, and the page says "Sign in
to send". A token refresh that cannot reach the provider keeps the
person signed in. Only a provider's refusal signs them out.
`SignInControl` shows who is signed in where the deployment asks for
it: the stops page's header, and beside Publish on the planner pages.

The server's policy decides who may write, and the server's reading of
the token names the person on a record.

## External services

Parity covers the bus's answers. For things off the bus, an external
service is sorted by what its answer becomes, not by how it is fetched.

| kind | its answer becomes | examples | rule |
|---|---|---|---|
| source | a document on the bus, by hash | the GTFS zip, a street layer, the GTFS-rt feeds | a module registers its bytes; ops read it by hash |
| presentation | pixels (no op reads it) | basemap tiles, glyphs, sprites | the map's; nothing else touches it |
| oracle | an input the user could have given by hand | the geocoder | below |

**The oracle test: could the user have given the answer by hand?** A
geocoded point is a tap on the map, and a geocoded name is a label that
the rider could have typed. An oracle only makes an input easier to
give, so every op stays deterministic in its inputs and cannot tell where
a point came from.

A service whose answer no user could give by hand, such as another
agency's itineraries, is not an oracle. It is a source (its answer
becomes a document that an op reads), or it is not used.

The contract:

- **A host may** ask the oracle with the user's input only: the text
  typed, the point tapped, or where the map looks. The host renders the
  answer as given, in the oracle's order. It turns the item that the
  user picks into an input that the user could have given: a point, and
  the label it was shown with.
- **A host may not** rank, filter, merge, or threshold the answers
  (that is policy), or join them with a document (that is an op). When
  the answers must meet model data, the oracle is promoted: its
  candidates become an input document, like an rt snapshot, and an op
  joins them. D-28's "rank stops and addresses together" is an example.
- **Ops may echo an oracle's label and may not branch on it.** The
  router repeats a geocoded pin's name in the itinerary (D-37).
- **The query policy is the oracle's own** (which layers, how far, how
  many). The regional geocoder holds it (`services/geocoder/src/`), and a
  page sends only the user's input, so every host asks the same question.
- **Discovery is the manifest's.** `/manifest`'s `services` lists each
  service that the deployment offers (`{geocoder: {url}}`). A service
  that it does not list is off, and the frames that need it say so. The
  host never probes.
- **The deployment names the host**, so a user's queries go no further
  than the service that the deployment chose. The map page's policy
  admits that host and no other.
- **Durability.** Nothing durable keeps a query or an oracle's id for a
  result (the geocoder's `gid`). Only the point and its label stay. The
  oracle's data drifts, and a saved trip end must not drift with it.
- **Failure.** If the oracle is down or slow, the user types a stop,
  taps the map, or shares a location. Nothing waits on the oracle.
- **Parity.** caps-run asks an oracle the way a page does (`--ask` at
  the URL that the manifest names) and chains the answer into the ops.
  The answers drift with the oracle's data, so sessions record them as
  reference, never as fixtures.

## Why

Each entry covers one choice that the design depends on and names the
code that it governs. **Holds** is what must stay true. Change it only
with the user, after you read **Because**.

### Every page is a generated UI (`web/src/uis/<id>/`, the engine's one-op-caller gates)
- **Holds:** there is no other shell. Every page is a generated UI that asks only through the engine. A capability that no UI reads waits on the bus for one (caps-run reads it meanwhile). It is never read by a page outside the engine.
- **Because:** one op caller lets the gates prove parity and journal every op. A page that calls modules directly is outside both.
- **Rejected:** migrating the original persona-tabbed app onto the engine; keeping it on the gate's allowlist.

### The geocoder is an oracle the host calls (`services.geocoder`, `ride-now` place search)
- **Holds:** geocoding is an external service, not a document on the bus. Place search finds the network's stops and whatever the deployment's geocoder answers (addresses, streets, venues, towns). The host follows the oracle contract in "External services" above.
- **Because:** an op's answer depends only on the point, however the point was given (typed, tapped, located). So the geocoder only makes input easier. A gazetteer capability would rebuild a geocoder inside a module, and keeping places current is the hard part. The query policy is the geocoder's, so every host asks the same question.
- **Cost accepted:** no address search offline or where no geocoder runs. Typed addresses reach whoever runs the geocoder. Answers drift with its data, so nothing durable keeps a query, only the point and the name shown.
- **Rejected:** a gazetteer document on the bus; leaving external answers to each host's judgment.
- **Pinned:** `server/services_test.go`, `web/e2e/published-network.spec.mjs` ("ride now searches addresses through the geocoder"), the `--ask` runner gate.

### The geocoder is a small index of the region (`services/geocoder`)
- **Holds:** one Worker on its own origin, shared by every UI and both deployment shapes, answers `autocomplete`, `search`, and `reverse` from a SQLite index of the region in D1. `build.mjs` writes the index as SQL from one OpenStreetMap extract: addresses, named streets (one searchable point for each name in each town, and a point every 50 m for reverse), venues, and towns, but never stops (the network finds them). A name is kept once within 150 m, because OSM tags many addresses on a node and again on the building. Search is FTS5 over the name and its words' other forms (Northeast and NE, Fourth and 4th, Road and Rd), never the town, so the words after a comma (a label's town) are not asked: every word typed must match, the last as a prefix in `autocomplete`, nearest the focus point first. Reverse answers the nearest address, venue, or street within 250 m (D-37). The same SQL loads a local D1 (`just geocoder`) and the deployment's.
- **Because:** within one region, prefix search and distance from where the map looks cover what a rider types. A general geocoder (Pelias) needed Elasticsearch, libpostal, and several services, about 6.5 GB, and could not run where the static shape runs.
- **Cost accepted:** no typo tolerance, no house-number interpolation (an address that OSM lacks is not found), and no intersections (QAF-87). Each is added when it is needed. A reload of the index answers nothing until it completes.
- **Rejected:** Pelias; a hosted geocoder (a provider's terms and a per-request bill for the agency's riders).
- **Pinned:** `services/geocoder/test/geocoder.test.mjs` (in `just test`), `web/e2e/published-network.spec.mjs`.

### Live feeds are named in a static file (`live-feeds.json`, kit's `readLiveFeeds`)
- **Holds:** a deployment's GTFS-rt feeds are named in `live-feeds.json` beside the page, not in the manifest's `services`.
- **Because:** the rider pages must run as plain static files with no sync server ([static-deployment.md](static-deployment.md)). So their default feeds cannot depend on a server-built document.
- **Rejected:** `services.live` in the server's manifest.

### The pages use only widely available web features (the live-feeds panel in `LiveFeeds.svelte`)
- **Holds:** a page uses only features that are Baseline widely available: 30 months in every major browser. A newer feature waits until it has been available that long. The pages ship no polyfill. The live-feeds panel is a plain element with its own dialog habits: opening moves focus in, Escape closes it and returns focus to the pill, and a press outside it closes it. About 30 lines.
- **Because:** the rider pages run on riders' own phones, and many are old. A polyfill is one more dependency to keep, and a fallback is a second code path that no one tests on the device that needs it. The Popover API does the same three things natively. It is Baseline since 2025-01-27, so it is newly available until mid-2027.
- **Rejected:** Popover with a small fallback; Popover with a polyfill (`@oddbird/popover-polyfill`); a named browser floor.

### A UI's questions are data, run by the answer graph (`src/uis/declared.ts`, `src/uis/answers.ts`, each `ui.json`'s `answers`)
- **Holds:** a UI declares its questions in `ui.json`: for each node, its capability and op, and arguments that are plain references (`$name.path`) to the host's inputs and to earlier answers. The runner (`declared.ts`) orders the nodes, calls each op through `ask`, and keeps each answer. The scheduler (`answers.ts`) knows nothing about transit. `caps-run ui <id>` runs the same declaration for an agent, so a page and an agent ask the same question. The host keeps what the person sees: which state an answer fills (`apply`), what clears it, when a frame shows, and the defaults of the controls.
- **Because:** an argument that a host builds in code is a rule that `caps-run` and the Go server do not know. A reference names a value and decides nothing, so two runners evaluate it the same way.
- **Rejected:** conditions, loops, and expressions in the declaration. They make a second, weaker programming language. A rule that changes an answer is an op (for example `streets.ends`, `board.stop_boards`). Layouts as documents over a component catalog.
- **Pinned:** `web/src/uis/declared.test.mjs`.

### A failure belongs to its frame (`FrameState`, each host's `frames`)
- **Holds:** the answer graph keeps why each frame has no answer: unassembled, starved, unread (an input it requires fails, and the page holds nothing of it), or failed. A host declares a node's capabilities, its inputs, and what it clears, and keeps no failure state of its own. Every other frame answers.
- **Because:** each host kept failures by hand, with a `framed` wrapper and `failed[frame]` in the planner hosts and per-capability `off` flags and error fields in the rider hosts. A capability that did not load silently emptied some frames and failed others.
- **Rejected:** one failure box for every UI. The rider components say an outage in their own words (`off`, `error`), so the rider shells map the state onto those props.
- **Pinned:** `web/src/uis/answers.test.mjs`.

### A UI's inputs are declared as data, and read by the kit (`src/uis/inputs.ts`, each `ui.json`'s `inputs`)
- **Holds:** a UI declares each document and feed it reads from outside the page in its `ui.json`: where it comes from, how often it is read, its time limit, what the page keeps when a read fails, its age, and the failure-table rows it fails as. The host gives each a reader. The kit reads them all with one poll while the page is visible. It stops a read at its time limit, and a read answers a document, none kept, or a failure since a time.
- **Because:** every row of a failure table is an input that fails, so the inputs are where a page's resilience is decided. Each host wrote its own readers and poll, and chose what to keep and what to say. A read had no time limit, and the engine answered null both for none kept and for a failed read, so an outage looked like an empty deployment. A declaration holds only values, with no expression, so it is data, unlike a flow. The failure-table gate and the docs site read it.
- **Rejected:** a time limit and a label written into each host's readers; the declarations as TypeScript that the docs site parses.
- **Pinned:** `web/src/uis/inputs.test.mjs`, `web/src/uis/host-contract.test.mjs`, `tools/failure-tables.test.mjs`, the `reads-outside-inputs` web gate, e2e `ui-stop-display` "a server that never answers the edit document turns the label to stale within the read's time limit", e2e `ui-stops` "a stops document whose read fails says so…".

### The basemap's labels are served locally when installed (`just basemap-assets`, `pickStyle`)
- **Holds:** the glyphs and sprites are fetched once into `web/public/basemap-assets/` (gitignored). They are read from there when present, else from protomaps.github.io.
- **Because:** a stop display that loses its uplink would otherwise lose every map label. Installs are the user's job, so the repo does not vendor them.
- **Rejected:** vendoring the assets into the repo; keeping the network fetch as a known offline limit.
- **Pinned:** `web/e2e/basemap-assets.spec.mjs`.

### The basemap is the region's tile service (`services/tiles`, `services.basemap`)
- **Holds:** the tiles come from one service for the region, on its own origin, shared by every UI and both deployment shapes: Protomaps' Worker (vendored in `services/tiles/pmtiles-worker/` at a pinned commit) over a `.pmtiles` archive in R2. Each tile has its own URL (`/<archive>/{z}/{x}/{y}.mvt`), and the archive's name is dated, so each tile is served `immutable`. The manifest names the TileJSON (`-basemap`), the map page's policy admits its origin, and the map draws OpenFreeMap when no service is named or it does not answer. `just tiles` runs the same Worker locally under `wrangler dev`, over a local bucket.
- **Because:** an archive read by Range requests caches poorly in a browser, and at about 90 MiB it is over Cloudflare's 25 MiB asset limit, so a static deployment drew OpenFreeMap. A Worker bound into one UI's deploy would meter every UI's tile requests against that UI, and would tie the tiles' updates to it.
- **Cost accepted:** each tile a browser has not cached is a metered Worker request. A new archive is a new name in each deployment's settings.
- **Rejected:** the archive served beside the pages by the Go server or a static host; R2 read by Range with no Worker; tiles unpacked into R2 as one object each; `pmtiles serve` for local runs (it is not the code that production runs, and sets neither the cache header nor the allowed origins).
- **Pinned:** `web/e2e/tiles.spec.mjs`, `web/e2e/headers.spec.mjs` (the policy admits the service), `server/headers_test.go` (`TestThePolicyNamesTheRegionalServices`), `server/services_test.go` (the manifest names the service by its URL).
