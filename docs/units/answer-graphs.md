# Answer graphs as data

A page's questions are data that the browser and caps-run both run. For
each frame, a UI declares which op answers it, from which inputs and
which other answers, with which arguments. The engine core runs that
declaration in the page, and caps-run runs the same declaration for an
agent. The host keeps only what the person sees: which answer goes in
which piece of state, and the defaults of the controls. A rule that
changes an answer is an op (AGENTS.md, "Parity").

## What is true today

Measured 2026-12-01 with carto (`smells`, symbol complexity, `dupes`)
and grep:

- **The hosts are large, and their questions live in code.** Each UI's
  `host.svelte.ts` is 513 to 1,717 lines. Its `request` is an
  `answerGraph` (`web/src/uis/kit.ts`) of nodes, 88 across the six UIs
  (disruptions 19, ride-now 14, service-change 18, service-design 22,
  stop-display 5, stops 10). Each node's `run` is TypeScript that
  builds an op's arguments, calls `ask`, and writes the page's state
  in one body. `request` is the most complex function in every host
  (complexity 15 to 48).
- **Rules that change answers live in pages.** For example,
  `groupDay()` in `web/src/uis/service-design/host.svelte.ts` asks
  every date-scoped question about a service group on the group's
  first date, because "every date that a combination holds runs
  exactly its members". caps-run does not know the rule, so an agent
  who asks the same question picks its own date. No list of such rules
  exists. Step 1 makes one.
- **caps-run cannot ask what a page asks.** `ui.json` lists the ops a
  page may call (`ops`, which links its assembly) and the questions it
  answers in prose (`questions`). It does not say which op answers
  which frame, or with which arguments. To check a page against
  caps-run (`.claude/skills/ui-qa/SKILL.md`), a person rebuilds each
  chain by hand, and `crates/cap-abi/caps-smoke.*` rebuilds some of
  them again (its `coverage`, `windowed`, `rippedChain`, and
  `runcutChain` chains match the hosts' nodes at 0.35 to 0.43 in
  `carto query dupes`).
- **Two UIs copy their live-feed host.** `web/src/uis/ride-now/` and
  `web/src/uis/stop-display/` have identical `snapshots`, `about`, and
  `stops` functions, `loadFeedBytes` and `liveFeed` at 0.96, and
  `status` and `release` at 0.87 and 0.81 (`carto query dupes`). The
  two hosts changed together in 21 commits.
- **The parity gate checks patterns.** `web/gates/parity.mjs` refuses
  known leaks (`stop_updates`, `structuredClone`, a `fetch` outside
  the inputs). It cannot see a rule like `groupDay`.

## Scope, in order

1. **The inventory.** Read each node's `run` in the six hosts, and
   sort each line of logic into one of three groups:
   - a rule that changes an answer, such as `groupDay`. It becomes an
     op, or a field of an op's answer (for example, the representative
     date of a service group in `service_groups`). Laws first
     (`docs/TESTING.md`).
   - an argument built from inputs and other answers. It becomes a
     reference in the declaration (step 2).
   - what the person sees: which state an answer fills, a default
     selection, a label. It stays in the host.

   The inventory is a table in this file, edited down as steps 2 to 4
   land.
2. **The declaration.** Each node's question is data: its id, the
   frame it fills, the inputs and nodes it needs, its capability and
   op, and its arguments as references to inputs and answers. The
   references use caps-run's syntax (`$name.field`;
   `docs/architecture/registry.md`), so one language names a value in
   a page and in a session. The declaration lives in `ui.json`, so
   `ops` is derived from it, not listed by hand, and
   `tools/ui-ops.mjs` checks less.
3. **One runner.** The engine core (`web/src/core/`,
   `docs/units/one-ts-host.md`) runs a declaration: it orders the
   nodes by what they need, calls each op through the typed `ask`, and
   keeps each answer. The page's host passes the inputs and maps each
   answer into its state. Its `run` bodies are gone. caps-run gains
   `caps-run ui <id> --input name=value...`, which runs the same
   declaration and prints each node's answer small, with a reference
   for each part left out. The live-feed code that ride-now and the
   stop display copy moves to the kit or the core once.
4. **Parity, checked.** A gate runs each UI's declaration through
   caps-run over the fixtures, and through the browser's runner in the
   e2e page, and compares every node's answer hash. The ui-qa skill
   checks a page with `caps-run ui` instead of chains rebuilt by hand,
   and `caps-smoke`'s rebuilt chains become `caps-run ui` runs.
5. **Docs.** `docs/architecture/generated-uis.md` describes the
   declaration, `web.md` the runner, `registry.md` and caps-run's
   header the `ui` command, and the ui-qa skill its new check.

## Constraints

- **The declaration holds no logic.** A node is a capability, an op,
  the inputs and nodes it needs, and arguments that are plain
  references (`$group.members`, `$service_groups.groups`). It has no
  conditions, loops, expressions, or formatting. Logic that changes
  an answer is an op. Logic about what the person sees (whether a
  frame shows, a default selection, a reset) stays in the host. A
  declaration language that grows logic becomes a second, weaker
  programming language, and two runners can no longer be trusted to
  evaluate it the same way. This rule is what lets both runners agree.
- **The person still routes.** Which question to ask is the person's
  choice (`docs/architecture/hosts.md`, "A host routes, and applies no
  rule"). A declaration names the inputs the person sets. It never
  decides for them.
- **Nothing a page shows changes.** Every node answers the same bytes
  before and after. The e2e specs of all six UIs pass unchanged.
- **This unit follows `one-ts-host`.** The runner lives in the engine
  core that unit makes, and caps-run must run on that core first.
  Step 1 can start now.
- The queued "caps-run harness as data" (`docs/units/README.md`) is the
  agent's half of the same idea. When this unit lands, it is done or
  smaller.

## Done when

- The inventory in this file lists every rule found in a host, and
  each one is an op or an answer field, with its law.
- No `host.svelte.ts` calls `ask` inside a node's `run`. Each UI's
  `ui.json` declares its nodes, and `ops` comes from that declaration.
- `caps-run ui service-design --input plan=… --input group=…` prints
  every node's answer, and its hashes equal the page's for the same
  inputs. The gate in step 4 holds this for all six UIs.
- `carto query dupes` finds no pair above 0.8 with one side in
  `web/src/uis/ride-now/` and the other in `web/src/uis/stop-display/`.
- `just check` passes, and the ui-qa skill checks a page with
  `caps-run ui`.
