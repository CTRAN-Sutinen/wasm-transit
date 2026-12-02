# The hosts

A host runs the capability modules and does the work a module cannot
do: I/O, storage, and the clock. There are three hosts:

- the server (`server/`, Go and wazero; [server.md](server.md));
- the browser: the engine, the kit, the outbox, the service worker,
  and each UI's host layer ([web.md](web.md),
  [updates-offline.md](updates-offline.md));
- caps-run, the agents' host (`tools/caps-run.mjs`;
  [registry.md](registry.md)). Its defaults are chosen for an agent's
  context: an answer prints small, and each part left out names the
  reference that prints it.

The browser and caps-run are one TypeScript host with two front ends
("One TypeScript host", below). The Go server shares only the modules
with them, so this file states the rules that every host keeps. Each
host's own file holds its detail.

## One TypeScript host

The browser and caps-run run the same host code, in `web/src/core/`.
Node runs it as it is, with no build, so it uses only the TypeScript
that Node strips (`erasableSyntaxOnly` in the type checks).

- **The module core** (`core/module.ts`) is the only code that drives
  the module ABI: the pinned hash, the refusal of a module with
  imports, the kernel op codes, and the calls into a module.
  `core/sha256.ts` is the hosts' one SHA-256. The module gates
  (`caps-smoke.ts`, `independence.mjs`) load modules through it too.
  The parity gate's `abi-outside-core` rule fails a copy anywhere in
  the tree.
- **The bus** (`core/bus.ts`) holds the instances, places each
  capability in its module, resets an instance past its memory ceiling,
  and writes the journal (`core/journal.ts`). The browser's bus worker
  (`src/bus.worker.ts`) and caps-run's Node worker
  (`tools/caps-run/worker.ts`) are thin adapters over it. Each passes
  in where the manifest and the module bytes come from: the page's
  deployment, or the registry.
- **The engine core** (`core/engine.ts`) is the one op caller:
  documents registered by hash, the typed `ask`, the answer cache,
  `keep`, refusals, and the deployment's reads over `fetch`. The host
  connects it to its bus and its upstream, and passes in its storage:
  IndexedDB in the browser, the working copy on disk for caps-run.
  The head reads (`src/uis/heads.ts`), the clock and the agency's zone
  (`src/clock.ts`), and the refusal codes (`src/refusals.ts`) are
  shared the same way.
- **The front ends** keep what a person or an agent needs: the
  browser keeps its pages, the service worker, and IndexedDB; caps-run
  keeps its arguments, its printing, its sessions, and its discovery
  commands (`tools/caps-run/`).

A gate that writes requests as JSON spells each through the bindings'
`Spelled` type (`core/engine.ts`), so a renamed op or field fails the
type check in `just test`. caps-run checks a request that an agent
types against the op's fields before the module runs.

## The parts of a host

Each host has four parts:

- **An upstream.** The upstream is where the host reads documents
  from, and where it sends writes.
- **A working copy.** The working copy is what the host keeps of what
  it read from its upstream.
- **The modules.** The modules compute every answer.
- **A clock.** The host reads the clock in the agency's time zone.

| | Server | Browser | caps-run |
|---|---|---|---|
| Upstream | the bucket | the server, or the export's files | the server or an export's files (`--upstream`), a page's journal (`--journal`), and the files and URLs its user names |
| Working copy | heads and blobs in memory; with `-store-cache`, the same on disk | IndexedDB (documents, plans, the outbox, and the disruptions page's last copy of the edit document) and the service worker's caches (the pages, the modules, the last copy of a rider page's reads) | the upstream's last heads and its blobs by hash (`.caps-sessions/.upstreams/`), and the session folder (`.caps-sessions/NAME/`) |
| Modules | its linked assembly in wazero: a long-lived instance, authz's own, and a fresh one for each import or publish | the page's linked assembly in its bus worker | any module, in its bus worker, or a page's assembly for a replay |
| Op calls | `server/ops`, generated from the op schemas: a typed method for each op, each answer read strictly, and the module checked against it at boot ([server.md](server.md), "How the server calls a capability") | `ask` in the engine core, typed by the bindings | `ask` in the engine core; an agent's typed `--op` is checked against the op's fields |
| Clock | the server's clock | the device's clock, in the agency's zone (`web/src/clock.ts`) | the machine's clock, in the zone of `--tz` or the session's network |

## The chain

The hosts form a chain. Each host sees only the host or the store above
it.

- With the server: the bucket, then the server, then the page.
- With no server: the export's files, or the agency's GTFS URL, then
  the page ([static-deployment.md](static-deployment.md)).

Each upstream answers two kinds of read:

- **A document by hash** (`blobs/<hash>`). Its bytes never change.
- **A head by name** (the `manifest`, a pointer, a log's head). A head
  names the hash of the current document.

The server answers the same read paths as an export, so one version of
the page code reads from either upstream. Writes go only to the
server, on its own paths (for example `POST /edits`,
`POST /logs/<log>`, and `POST /plans`).

## What a host does

A host does four things, and no others:

- **It routes values.** It passes a document, a person's choice, or a
  value from one answer into another op, unchanged.
- **It owns the clock.** It reads the time in the agency's zone.
- **It owns the screen.** It keeps what is shown, and puts a selection
  back when the answer no longer holds it.
- **It carries out I/O.** It reads, fetches, and makes the conditional
  create a write answers.

A host applies no domain rule. A value that a rule changes on its way
between two ops needs a third op. The steps of a write are one receive
op, which answers the entry and the head it depends on. A call to an
adjacent system splits in three: an op answers what to send, the host
makes the call, and an op records the answer.

## The rules every host keeps

1. **A copy by hash is never old.** Only a head can be old. A host
   keeps a document by hash for as long as it likes, and checks only
   its heads again.
2. **The upstream wins.** The first time the upstream answers, its
   heads replace the working copy's heads.
3. **An old answer says its age.** A host that answers from its
   working copy labels the answer with the time its upstream last
   confirmed it:
   - the server: `X-Store-Stale` and `X-Store-As-Of`;
   - the service worker: `X-Served-From: last-copy`, with the copy's
     own `Date` header as its age;
   - the kit: each input's state (`src/uis/inputs.ts`), said by
     `inputLabel`. A staff page keeps a head on the device
     (`readHeadKept`) and boots on it, labelled with its age;
   - caps-run: `"stale": {"<head>": {"as_of_ms": …}}` on each line.
4. **The age passes down the chain.** A page that reads a stale answer
   from the server shows the server's as-of time. It does not show the
   time it read the answer.
5. **A working copy is never the record.** A host writes nothing from
   its working copy back to its upstream. Losing a working copy loses
   nothing of the record.

## Where the hosts differ

The hosts differ in three ways. Each difference is a design decision.

- **Authority.** The bucket is the record. A server copy and a
  device's copy are working copies. The write path runs only on the
  server, which checks every write before the bucket takes it
  ([agency-data.md](agency-data.md)).
- **Writes while the upstream does not answer.** The server refuses
  each write with `503` and `Retry-After`. A staff page keeps each
  write in its outbox on the device, and sends it when the server
  answers. A rider page writes only its own documents on the device.
- **The clock.** The server's clock stamps the record. The time a
  device gives is a claim, kept beside the stamp.

## Where a host does not keep these rules

- The rules are written here, and implemented twice: in Go, and in the
  TypeScript host. The host contract suite runs the same scenarios
  against each (`web/src/uis/host-contract.json`): the upstream does
  not answer, answers slowly, answers again, and moves its head while
  the host holds a copy. The server runs them over its bucket
  (`server/hostcontract_test.go`). The TypeScript host runs them
  against a page's polled input and against the kept read that
  caps-run and a staff page make (`web/src/uis/host-contract.test.mjs`).
  Each must give the same state: current, stale with the upstream's
  age, or failed.
- caps-run reads the heads that the pages read: `manifest`, `edits`,
  and `network`. It does not read a pointer's head or a log, and no
  page reads one.
- A live feed that answers with old data goes undetected (QAF-129).
  An input can name the age past which it is old (`old_after_s`), and
  no live feed names one.
- The browser hosts apply no domain rule, and a gate holds it: no host
  tests a record's status. Each rule is one op, asked the same way by
  the server, the engine, and caps-run: a pick's period and what it
  reads of the stops (cap-stops `read_pick`, `export_pick`), the stops
  a new route takes in (`take_stops`), the timeline of plans and the
  pick in force (cap-plans `timeline`), a stamped pick (cap-author
  `stamp_pick`), an alert's start (cap-disruptions `start_alert`), and
  a work order's call (cap-requests `work_order_call`). A pick's checks
  run in the plans log's receive op (cap-plans `pick`), which links the
  same library functions.

## Why

### One set of rules for every host (this file)
- **Holds:** the server, the browser, and caps-run keep the rules
  above. Their differences are the three listed.
- **Because:** a rule that each host's file states for itself drifts,
  and an unnamed difference looks like a defect or hides one.
- **Rejected:** host code shared with the Go server. The server is Go,
  so the modules are the only code that it shares with the TypeScript
  host, and the host contract suite holds the two to the rules.

### One TypeScript host (this file, "One TypeScript host")
- **Holds:** the browser and caps-run run one host core
  (`web/src/core/`), with a front end each.
- **Because:** two copies of a host drift, and a contract file between
  them tests only what it names. A rule in one copy is an answer that
  only that host gives.
- **Rejected:** a build step for caps-run. Node runs the core's
  TypeScript as it is, so an agent runs the tree that it reads.

### A host routes, and applies no rule (this file, "What a host does")
- **Holds:** a host passes values between ops unchanged. Every rule
  that changes what is true is in an op.
- **Because:** parity. A rule in one host is an answer that only that
  host gives, so a person and an agent who ask the same question get
  different answers. Routing chooses which question to ask, and that
  choice belongs to the person, so it may be host code.
- **Rejected:** a rule that counts copies of host code. It finds a
  rule written twice, and misses a rule written once.
