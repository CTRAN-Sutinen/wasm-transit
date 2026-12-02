# One TypeScript host

The browser and caps-run are one TypeScript host with two front ends
(`docs/architecture/hosts.md`, "One TypeScript host"). One part is left:
caps-run's check of an agent's `--op` reads each op's fields from the
generated request type (`tools/caps-run/fields.ts`, which parses
`web/src/types/cap_<id>/Request.ts`). The unit asks for the registry's
request schemas instead (`docs/architecture/bus.md`, "The op
schemas"). Only the capabilities that the server's module links
declare them today.

## Scope

1. **Every capability has op schemas.** Each capability's
   `capability!` declares its answers (`response: Response`), so
   `gen-manifest --ops` writes its `ops.schema.json` and the registry
   publishes its request schemas. Read each type's serde attributes
   first: `flatten`, `untagged`, and a custom serializer are where a
   schema and the bytes part ways. `generator::checks::op_examples`
   holds each schema to the capability's worked examples.
2. **The check reads the registry.** `fields.ts` reads the op's fields
   from `registry/schemas/ops/<capability>.<op>.request.json`, and the
   parser of the bindings goes. The refusal still names the field and
   the op's fields, before any module runs.

## Done when

- Every capability's `capability!` names its `response`, and
  `registry/schemas/ops/` holds a request schema for every op.
- `rg -n 'Request.ts' tools/caps-run` finds nothing, and
  `tools/caps-run/fields.ts` reads the registry's request schemas.
- The session "a misspelled field is refused by name before any module
  runs" (`tools/gates/sessions.ts`) passes.
- `registry.md` ("The output is shaped for an agent's context") names
  the schemas as the source.
