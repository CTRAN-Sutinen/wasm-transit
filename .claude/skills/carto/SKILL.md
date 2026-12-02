---
name: carto
description: Ask the code graph (carto) structural questions about this repo - who calls a function, which crates depend on a crate, which tests reach a symbol, which files change together, or the text of one function. Use it before you grep or read whole files to find callers, dependents, or tests, and before you change a signature or remove a symbol.
---

# The code graph (carto)

carto indexes the repo into a graph of files, symbols, packages, and
the edges between them (`calls`, `imports`, `tests`, and others). A
query answers in milliseconds, as JSON. It reads Rust, Go, and
TypeScript (with Svelte). The tool lives at
https://github.com/ssutinen/cartograph, and its README lists every
query verb.

carto changes quickly. This file holds the rules for using it, which
stay true. What it misses today is in "Known gaps", which goes stale.
Trust what you check over what this file says.

## Setup

1. Run `command -v carto`. If carto is not on the PATH, do the task
   with grep and file reads, as you would without this skill. Do not
   search for a carto binary, and do not build or install one.
   Installs are the user's job (AGENTS.md, "Commands"). In your
   report, say that carto is missing, and give the user this command
   to install it:
   `cargo install --force --git https://github.com/ssutinen/cartograph`
   The same command updates an installed carto to the latest commit.
2. Run `carto index` at the repo root. It reads `.carto.toml` and
   writes `.carto/graph.db` in about 15 seconds. `.carto/` is ignored
   by git. It also holds `.carto/sources/`, a copy of every file as of
   the last index, so `grep -r` from the root finds each match twice,
   and finds files that are deleted. Use `rg` or `git grep`, which skip
   ignored files.
3. Index again after you change the files that your question is about.
   The graph does not follow your edits. This command shows the
   commit, and whether the tree was dirty, at the last index:
   `carto query stats | jq .repo`

## Ask

All output is JSON Lines. Pipe it through `jq`. Exit code 1 means an
empty answer, not an error.

| Question | Query |
|---|---|
| Which functions call this one? | `carto query deps <id> --in --type calls` |
| Which crates or packages depend on this one? | `carto query deps package:<name> --in` |
| What does a change here reach, transitively? | `carto query impact <id> --direction in` |
| What is the text of one function? | `carto query source <id>` |
| What is this name's id? | `carto query search <name> --kind symbol --limit 5` |
| Where is the risk (complexity times churn)? | `carto query hotspots` |

Which tests reach a symbol, which docs name it, and which files change
together with a file. `coverage` follows calls transitively, so it
picks the test files to run for a narrow change:

```sh
carto query coverage <id> | jq -r .id
carto query deps <id> --in --type calls | jq 'select(.id | startswith("test:"))'
carto query deps <id> --in --type references | jq 'select(.id | startswith("doc:"))'
carto query cochange --top 100000 | jq 'select(.a == "<path>" or .b == "<path>")'
```

A doc's `references` edges match names in its text, so they are
`inferred`. A symbol with a common name, such as `kinds`, links to
docs that use the word for something else.

Ids name the kind and the path: `symbol:crates/transit-log/src/lib.rs::fold`,
`symbol:server/store/log.go::sealOf`, `file:web/src/engine.ts`,
`package:cap-stops`. A method adds its type:
`symbol:server/store/log.go::Store::listLog`. A test is
`test:<path>::<module>::<name>`. An unknown id fails. `search` matches
loosely and puts the exact name first, so check the first result. Use
`query source` to read one function instead of the whole file.

`cochange` reads the git history at index time. The files that change
with a source file include the docs that describe it, so it helps with
the documentation sweep (`.claude/skills/doc-sweep/SKILL.md`).

## Record a test run

carto folds test runs into `.carto/observed.db` as evidence, beside
the graph. Pipe the output of the tests that `coverage` picked through
the adapter, then record and merge:

```sh
cargo test -p <crate> --test <file> > "$TMPDIR/run.txt" 2>&1
carto trace adapt cargo-test --input "$TMPDIR/run.txt"
carto trace record --check && carto trace merge
carto query observed test:<path>::<name>
```

The cargo-test adapter records that each test ran, and whether it
passed. It records no calls, so `coverage <id> --observed` answers
`zero-observed`. Function-level evidence needs `cargo llvm-cov`, which
builds into its own target directory: ask the user first.

To show a person the graph, run `node tools/code-map.mjs` after
`carto index`. It writes `.carto/dist/map.html`, one offline page with
the layers, each package's files and symbols, and each symbol's callers
and source.

## Trust

carto gives direction, not proof. It points you to the right code
quickly, most of the time, so you search less. Act on its answers. The
build, the tests, and the documentation sweep verify the work, as they
do without carto.

- **An answer is a lower bound.** carto sometimes misses a real call.
  It rarely reports a call that is not there. Grep only where no check
  catches a miss: a change in behavior with the same signature, a
  claim that nothing calls a function, and names in strings. A
  rename or a removal needs no grep, because the build fails on each
  caller that carto missed.
- **Read the confidence.** A `certain` edge matched an exact path. An
  `inferred` edge carries a `reason`. Read the code at an inferred
  edge before you change anything because of it.
- **Check a file's misses.** This command counts the calls in a file
  that named code in this repo but did not resolve:
  `carto query node file:<path> | jq .unresolved_sites`
  With `--json`, `deps` and `impact` add `unresolved_sites` and
  `unresolved_files`. A count above 0 means a grep can find more. A
  count of 0 proves nothing: a call that carto never reads (see "Known
  gaps") is not counted.
- **One edge is one calling function.** Count call sites with grep,
  not with carto.
- **Crate edges come from `Cargo.toml`.** `deps package:<crate> --in`
  lists every crate that declares the dependency, whether or not its
  calls resolve.

## What carto cannot see here

These limits come from how this repo is built, not from carto's
current state.

- **Calls between capabilities and hosts.** A host reaches a module
  through `ask(capability, op, args)` (`web/src/engine.ts`) and the Go
  server through wazero. Those names are strings, so carto has no
  edge. `just docs` draws what each UI links, and
  `node tools/caps-run.mjs kind <tag>` prints a kind's path through
  the server (AGENTS.md, "Where the detail lives").
- **Names that live in strings.** An op name, a kind tag, or a
  document field is a string, so carto has no edge to its uses. A
  symbol of the same name is a different thing: `search stop_board`
  finds a test helper in `crates/cap-board/tests/`, not the op. Use
  `rg` to find where a string is used.

## Known gaps

Last checked against cartograph 0.5.0 (a068846) on 2026-12-01, by
comparing carto's callers with grep on a sample of functions. When you
find a gap fixed, delete its line. When you find a new gap, add it
with the commit that you checked. `carto version` prints the commit.

- Go: none found.
- Rust: a call inside a struct literal's field value has no edge
  (`Response::RouteOverlap { overlaps: transit_analysis::route_overlap(..) }`):
  39 of 40 sampled. Every capability wraps its library calls this way,
  so `deps`, `impact`, and `coverage` stop at the library. `coverage`
  of a library function misses the capability's dispatch tests: run
  `cargo test -p cap-<id>` too.
- TypeScript: a call through a re-export has no edge, for both
  `export * from` and `export { f } from`. `web/src/engine.ts`
  re-exports `src/core/engine.ts` with `export *`, so a page's `ask`,
  `load`, and `keep` calls have no edge (354 unresolved sites in the
  files that import it). Use grep for callers of anything in
  `web/src/core/`.
- Rust: a call through a glob re-export (`pub use m::*`) has no edge,
  even by full path (`fixtures::ctran_2022_work_rules()`). A named
  re-export (`pub use m::f`) and a glob import (`use m::*`) resolve.
- Rust: a call in a `proptest!` parameter strategy (`a in lat()`) has
  no edge, and is not counted in `unresolved_sites`.
- Field reads (regression in a068846): 57% of all edges are `reads`
  edges that are `inferred` with reason `field-name-ambiguous`. They
  match a field by its name alone, so `RouteStats::name` has 302
  "readers", among them Go files and e2e specs that cannot read a Rust
  field. A query that walks edges spreads through them: `impact` from
  that field reaches 2,160 nodes, and `suggest` reaches the whole
  graph (14,699). Pass `--type calls,constructs` to `impact` and
  `deps`, and read a `reads` edge only when it is `certain` or
  `field-type-match`. Ignore `suggest`'s `wide-blast-radius` line.
- Svelte: a call in markup has an edge from the `.svelte` file, not
  from a function in it.
