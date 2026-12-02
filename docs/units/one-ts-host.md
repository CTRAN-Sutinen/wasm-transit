# One TypeScript host

The browser and caps-run are one TypeScript host with two front ends
(`docs/architecture/hosts.md`, "One TypeScript host"). One part is left:
caps-run's check of an agent's `--op` reads each op's fields from the
generated request type (`tools/caps-run/fields.ts`, which parses
`web/src/types/cap_<id>/Request.ts`). The unit asks for the registry's
request schema instead, which does not exist yet.

## Scope

1. **The check reads the registry.** Once
   `docs/units/go-typed-ops.md`, step 1, writes a schema for each op's
   request into the registry, `fields.ts` reads the op's fields from
   it, and the parser of the bindings goes. The refusal still names the
   field and the op's fields, before any module runs.

Blocked: `docs/units/go-typed-ops.md`, step 1.

## Done when

- `rg -n 'Request.ts' tools/caps-run` finds nothing, and
  `tools/caps-run/fields.ts` reads the registry's request schemas.
- The session "a misspelled field is refused by name before any module
  runs" (`tools/gates/sessions.ts`) passes.
- `registry.md` ("The output is shaped for an agent's context") names
  the schemas as the source.
