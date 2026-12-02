# Typed ops in the Go host

Every op the Go server calls is typed: the capability, the op's name,
its request, and its answer. A renamed op or field breaks the Go build.
The server refuses to start on a module whose ops differ from the ones
it was built against.

Today the server sends `map[string]any` and decodes each answer into a
struct written by hand, usually anonymous, that holds only the fields
the call reads. Go's decoder leaves a missing field at its zero value,
and the server never decodes strictly. So when Rust renames a field, Go
still builds, and the server reads `""`, `0`, or an empty list as the
answer. For example, `server/plans/plans.go` decodes `in_use` into
`struct { Plans []struct { ID; NetworkHash } }`. With `network_hash`
renamed, every pick reads an empty hash, and the commit forward finds
no network. Nothing fails. The server goes on with a wrong answer.

## What the server calls today

Measured 2026-12-01 with `carto query deps
symbol:server/wasmhost/host.go::Host::Invoke --in` (20 calling
functions) and grep (about 35 call sites outside tests, 25 distinct
ops):

| File | Ops |
|---|---|
| `server/authz/authz.go` | `authorize`, `effective` |
| `server/cmd/store/main.go` | `fold`, `references`, `naming` |
| `server/edits/edits.go` | `sync`, `compact`, `read_edits`, `sync_edits` |
| `server/imports/network.go` | `import` |
| `server/imports/streets.go` | `walks` |
| `server/logs/` | `fold`, `log_revert`, `log_document`, `receive`, `compose`, `revert`, `close_gap`, `references`, `seal`, `migrate` |
| `server/move/` | `start`, `seal`, `fold` |
| `server/plans/plans.go` | `in_use`, `retire`, `in_force`, `export`, `pick` |
| `server/wasm.go` | `version`, `migrate` |

Two calls take their op from data, on purpose:
`server/pointers/pointers.go` asks the kind table's `validate` op for
each kind (`e.Validate`), and `InvokeRaw` passes answers on that the
server serves without reading. They stay dynamic, and the startup check
covers them (step 4).

The tests send 39 more requests the same way (`server/*_test.go`,
`server/cmd/store/main_test.go`).

## Scope, in order

1. **Schemas for the ops.** Each capability's `Request` and `Response`,
   and each type inside them, derive `schemars::JsonSchema`, for every
   capability the server calls. gen-manifest writes one schema for each
   op's request and one for its answer, beside the kind schemas, and
   the schema lock holds them (`docs/FORMATS.md`, "The schema lock").
   These are the answer schemas that D-249 names for the HTTP contract,
   so the queued "HTTP contract, generated" work reads them, and
   caps-run checks an agent's `--op` against them
   (`docs/units/one-ts-host.md`). Read each
   type's serde attributes first: `flatten`, `untagged`, and a custom
   serializer are where a schema and the bytes part ways. The
   generator's real-output check (`generator::checks::real_output`)
   runs each op's worked example against its schemas, so a schema that
   does not describe the bytes fails `just test`.
2. **The Go client, generated.** The generator writes a package,
   `server/ops`, from those schemas. It holds:
   - one type for each capability, made from a `*wasmhost.Host` that
     speaks to that capability, so a call names its capability by type;
   - one method for each op, which takes the op's request struct and
     returns its answer struct;
   - a struct for each request and each answer, with every field the
     schema names, and Go types for options, maps, lists, and tagged
     enums;
   - the digest of the schemas it was generated from.

   The file says it is generated, and a gate fails when it differs from
   what the generator writes, as the schema lock does. Nobody edits it.
   It decodes answers strictly: an unknown field, or a missing required
   one, is an error that names the op and the field.
3. **The calls, typed.** Each call in the table above becomes a call
   through `server/ops`. The hand-written request maps and answer
   structs are deleted. A call still passes an answer on as raw JSON
   where the server serves it without reading
   (`docs/architecture/server.md`, "No domain logic in Go"). The tests
   use the client too, except a test that sends a malformed request on
   purpose, which keeps its raw bytes and says why.
4. **The module is checked at startup.** The kernel's `about` (op
   268, `crates/cap-abi/src/kernel.rs`) answers each linked
   capability's id and documents today. It also answers each
   capability's ops and the digest of their schemas, and the kernel
   version is raised (`docs/architecture/bus.md`). The server asks the
   loaded module's `about` at startup. It refuses to start when a
   capability or op that `server/ops` calls is missing, or when the
   digest differs, and its log names what differs. Each `validate` op
   that the kind table names is in the module. The `-wasm` flag can
   point at any module, and the image carries the one built beside the
   binary (`kodata/pkg/server.wasm`), so this check is what makes the
   binary and its module agree.
5. **Docs.** `docs/architecture/server.md` says how the server calls a
   capability, `docs/architecture/hosts.md` names the typed client in
   the Go host's row, the generator's `//!` comment names `server/ops`,
   and the justfile comment above the recipe that writes it says so.

## Constraints

- **The server stays scaffolding.** The client holds shapes, not rules.
  A generated method marshals, calls, and decodes. It decides nothing.
- **One source for each shape.** The Rust types are the source. Go
  holds no hand-written copy of a request or an answer, and the
  TypeScript bindings and the Go client come from the same types.
- **A shape is never read loosely.** No call decodes an answer into a
  struct that holds part of it.
- The TypeScript host's typed calls follow the bindings' `Spelled` and
  `Args` types (`web/src/core/engine.ts`; `docs/architecture/hosts.md`,
  "One TypeScript host"), so the Go client's names and errors follow
  that shape.

## Done when

- `rg -n 'map\[string\]any\{"op"' server -g '*.go'` finds nothing, and
  `rg -n '"op":' server -g '*.go'` finds only the generated client and
  the tests that send malformed bytes on purpose.
- Renaming a field of `cap_plans::Response::InUse` in Rust and running
  `just test` fails at the Go build, before any test runs.
- A Go test decodes an answer with an extra field and with a missing
  required field, and both fail with the op and the field named.
- The server, started with `-wasm` pointing at a module built without
  one of the ops it calls, refuses to start and names the op. A Go test
  holds this.
- The gate that holds `server/ops` to the generator fails a hand edit,
  and its broken fixture shows it.
- `server/openapi.json`'s contract tests and `just check` pass.
- The docs in step 5 describe the client.
