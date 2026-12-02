// Runs a UI's declared answers (docs/architecture/generated-uis.md,
// "The answers"). The declaration is data: for each node, its capability
// and op, and arguments that are plain references. This file holds no rule
// of the domain, and it imports only the reference walker, so its laws run
// under `node --test`.

import type { AnswerNode } from "./answers.ts";
import { walk } from "../core/refs.ts";

export type Declaration = {
  id: string;
  frame: string;
  // Names that start the node besides the ones its arguments reference.
  needs?: string[];
  // "capability.op". A node with no op is the host's (`Binding.run`).
  op?: string;
  // A value that starts with "$" is a reference: `$name.path`, where name
  // is an input or an earlier node. Any other value is a literal. A key
  // that ends in "?" is left out when its reference is missing.
  args?: Record<string, unknown>;
  // Inputs that must be present although no argument names them.
  requires?: string[];
  // Where the answer goes in the page's state: a state field for each
  // answer path (`{ "routeRows": "rows" }`). caps-run ignores it.
  into?: Record<string, string>;
};

export type Declared = {
  inputs: string[];
  // An input that a session takes from an answer when it is not given. The
  // page holds the same value as a document that it keeps (a `Doc`), so
  // the declaration names the answer that makes it.
  derive?: Record<string, string>;
  nodes: Declaration[];
};

export type Binding = {
  // The answer goes to the page's state. `touch` marks an input that the
  // answer made the host repair.
  apply?: (
    answer: any,
    touch: (input: string) => void,
    args: Record<string, unknown>,
  ) => void | Promise<void>;
  run?: AnswerNode["run"];
  clear?: () => void;
  // The node is starved (a reference is missing). Runs instead of `clear`.
  starved?: () => void;
  // The ask threw. The error still goes to the node's frame.
  failed?: (e: unknown) => void;
  visible?: () => boolean;
  absent?: () => string | null;
  inputs?: string[];
  keepOnFailure?: boolean;
  caps?: string[];
};

export type Scope = {
  inputs: Record<string, () => unknown>;
  ask: (
    cap: string,
    op: string,
    args: Record<string, unknown>,
  ) => Promise<unknown>;
  // The host's clock, in the agency's zone: `$TODAY`, `$NOW_SECS`, and
  // `$PREVIOUS_DAY`.
  clock: (name: string) => unknown;
  record?: (id: string, answer: unknown) => void;
  // A node with no frame is silent where its capability did not assemble.
  available?: (cap: string) => Promise<boolean>;
  // The page's `$state` object, which `into` writes.
  page?: Record<string, unknown>;
};

export const CLOCK = ["TODAY", "NOW_SECS", "PREVIOUS_DAY"];

const REF = /^\$([A-Za-z_][A-Za-z0-9_]*)(?:\.(.*))?$/s;

export function isRef(value: unknown): value is string {
  return typeof value === "string" && REF.test(value);
}

export function rootOf(ref: string): string {
  return REF.exec(ref)![1];
}

function refsIn(value: unknown, out: string[]): string[] {
  if (isRef(value)) out.push(value);
  else if (Array.isArray(value)) for (const v of value) refsIn(v, out);
  else if (value !== null && typeof value === "object")
    for (const v of Object.values(value)) refsIn(v, out);
  return out;
}

export function referencesOf(d: Declaration): string[] {
  return refsIn(d.args ?? {}, []);
}

// A reference is missing when it resolves to null, nothing, or "".
const present = (v: unknown) => v !== null && v !== undefined && v !== "";

export function problems(declared: Declared): string[] {
  const out: string[] = [];
  const known = new Set(declared.inputs);
  const ids = new Set<string>();
  for (const [name, ref] of Object.entries(declared.derive ?? {})) {
    if (!known.has(name)) out.push(`derive ${name}: no such input`);
    if (!isRef(ref) || !declared.nodes.some((n) => n.id === rootOf(ref)))
      out.push(`derive ${name}: ${ref} names no answer`);
  }
  for (const d of declared.nodes) {
    const here = (what: string) => `answer ${d.id}: ${what}`;
    if (ids.has(d.id)) out.push(here("the id is taken"));
    if (known.has(d.id)) out.push(here("the id is also an input"));
    if (d.op !== undefined && !/^[a-z_]+\.[a-z_]+$/.test(d.op))
      out.push(here(`op ${d.op} is not capability.op`));
    if (d.into !== undefined && d.op === undefined)
      out.push(here("into needs an op"));
    for (const [field, path] of Object.entries(d.into ?? {}))
      if (!field || typeof path !== "string" || !path)
        out.push(here(`into ${field}: ${String(path)} is not an answer path`));
    for (const need of [...(d.needs ?? []), ...(d.requires ?? [])])
      if (!known.has(need) && !ids.has(need))
        out.push(
          here(`needs ${need}, which is no input and no earlier answer`),
        );
    for (const ref of referencesOf(d)) {
      const root = rootOf(ref);
      if (!known.has(root) && !ids.has(root) && !CLOCK.includes(root))
        out.push(here(`${ref} names no input and no earlier answer`));
    }
    ids.add(d.id);
  }
  return out;
}

// What the node asks, or the name of what is missing.
function arguments_(
  d: Declaration,
  read: (ref: string) => unknown,
): { args: Record<string, unknown> } | { missing: string } {
  const args: Record<string, unknown> = {};
  let missing: string | null = null;
  const fill = (value: unknown, lost: string[]): unknown => {
    if (isRef(value)) {
      const got = read(value);
      if (!present(got)) lost.push(value);
      return got;
    }
    if (Array.isArray(value)) return value.map((v) => fill(v, lost));
    if (value !== null && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, fill(v, lost)]),
      );
    return value;
  };
  for (const [key, value] of Object.entries(d.args ?? {})) {
    const lost: string[] = [];
    const got = fill(value, lost);
    if (key.endsWith("?")) {
      if (!lost.length) args[key.slice(0, -1)] = got;
    } else if (lost.length) missing ??= lost[0];
    else args[key] = got;
  }
  for (const name of d.requires ?? []) {
    if (!present(read(`$${name}`))) missing ??= `$${name}`;
  }
  return missing === null ? { args } : { missing };
}

// A copy of a state field's first value, so a clear never hands back an
// array or a record that the page has since replaced.
const firstValue = (v: unknown) =>
  v === undefined ? undefined : JSON.parse(JSON.stringify(v));

// The binding with `into`'s apply and clear, where the declaration has one.
function placed(
  d: Declaration,
  b: Binding,
  page: Record<string, unknown> | undefined,
): Binding {
  if (!d.into) return b;
  const here = (what: string) => `answer ${d.id}: ${what}`;
  if (b.apply)
    throw new Error(here("into and the host's apply both place the answer"));
  if (!page) throw new Error(here("into needs the page's state"));
  const fields = Object.entries(d.into);
  const first = Object.fromEntries(
    fields.map(([f]) => [f, firstValue(page[f])]),
  );
  return {
    ...b,
    apply: (answer) => {
      for (const [field, path] of fields)
        page[field] = walk(answer, path.split("."), `${d.id}.${path}`, true);
    },
    clear:
      b.clear ??
      (() => {
        for (const [field] of fields) page[field] = firstValue(first[field]);
      }),
  };
}

export function nodes(
  declared: Declared,
  binds: Record<string, Binding>,
  scope: Scope,
): AnswerNode[] {
  const bad = problems(declared);
  if (bad.length) throw new Error(bad.join("; "));
  const answered = new Map<string, unknown>();
  const read = (ref: string): unknown => {
    const [, root, path] = REF.exec(ref)!;
    const base = CLOCK.includes(root)
      ? scope.clock(root)
      : answered.has(root)
        ? answered.get(root)
        : scope.inputs[root]?.();
    return path === undefined
      ? base
      : walk(
          base,
          path.split(".").filter((s) => s.length),
          ref,
          true,
        );
  };
  return declared.nodes.map((d): AnswerNode => {
    const b = placed(d, binds[d.id] ?? {}, scope.page);
    const refs = referencesOf(d).map(rootOf);
    const needs = [
      ...new Set([...(d.needs ?? []), ...(d.requires ?? []), ...refs]),
    ].filter((n) => !CLOCK.includes(n));
    const cap = d.op?.split(".")[0];
    const node: AnswerNode = {
      id: d.id,
      frame: d.frame,
      needs,
      run: b.run ?? (async () => {}),
    };
    if (b.visible) node.visible = b.visible;
    if (b.clear) node.clear = b.clear;
    if (b.absent) node.requires = b.absent;
    if (b.inputs) node.inputs = b.inputs;
    if (b.keepOnFailure) node.keepOnFailure = true;
    const caps = [...(cap ? [cap] : []), ...(b.caps ?? [])];
    if (caps.length) node.caps = caps;
    if (d.op !== undefined) {
      const [capability, op] = d.op.split(".");
      node.run = async (touch) => {
        const got = arguments_(d, read);
        const silent =
          d.frame === "" &&
          scope.available &&
          !(await scope.available(capability));
        if ("missing" in got || silent) {
          answered.delete(d.id);
          (b.starved ?? b.clear)?.();
          return;
        }
        let answer: unknown;
        try {
          answer = await scope.ask(capability, op, got.args);
        } catch (e) {
          b.failed?.(e);
          throw e;
        }
        answered.set(d.id, answer);
        scope.record?.(d.id, answer);
        await b.apply?.(answer, touch, got.args);
      };
    }
    return node;
  });
}

// What `caps-run ui` runs: each declared op as a session step, in order.
// An input's value is a literal, or a session reference that replaces the
// input's name in a reference. A node whose argument names an input that
// was not given is skipped, and so is every node that references it.
export type Step = {
  id: string;
  capability: string;
  request: Record<string, unknown>;
};

export function steps(
  declared: Declared,
  given: Record<string, unknown>,
): { steps: Step[]; skipped: { id: string; missing: string }[] } {
  const bad = problems(declared);
  if (bad.length) throw new Error(bad.join("; "));
  const out: Step[] = [];
  const skipped: { id: string; missing: string }[] = [];
  const gone = new Set<string>();
  const isNode = new Set(declared.nodes.map((n) => n.id));
  for (const d of declared.nodes) {
    if (d.op === undefined) continue;
    const read = (ref: string): unknown => {
      const [, root, path] = REF.exec(ref)!;
      if (CLOCK.includes(root) || (isNode.has(root) && !(root in given)))
        return gone.has(root) ? undefined : ref;
      const from = root in given ? undefined : declared.derive?.[root];
      if (from !== undefined && gone.has(rootOf(from))) return undefined;
      if (!(root in given) && from === undefined) return undefined;
      const value = root in given ? given[root] : from;
      if (path === undefined) return value;
      if (isRef(value)) return `${value}.${path}`;
      return walk(
        value,
        path.split(".").filter((s) => s.length),
        ref,
        true,
      );
    };
    const got = arguments_(d, read);
    if ("missing" in got) {
      skipped.push({ id: d.id, missing: got.missing });
      gone.add(d.id);
      continue;
    }
    const [capability, op] = d.op.split(".");
    out.push({ id: d.id, capability, request: { op, ...got.args } });
  }
  return { steps: out, skipped };
}
