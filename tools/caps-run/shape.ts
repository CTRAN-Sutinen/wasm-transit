// The output is shaped for an agent's context. A document prints as its
// kind, version, and size. Past the limits below, an array keeps its first
// items, a map its first keys, and a string its start. Each part left out
// names the result reference that prints it (--print). The session keeps
// every answer whole. A key that holds a "." cannot be named by a
// reference, so its marker names the nearest reference that can be.

import { isDocument } from "./store.ts";

const SHAPE = { items: 10, keepItems: 3, keys: 20, keepKeys: 5, chars: 2000, keepChars: 200 };

export function shapeValue(value: unknown, ref: string | null, top = false): unknown {
  const marker = (extra: Record<string, unknown>) => (ref ? { ...extra, print: ref } : extra);
  const child = (key: string | number) => (ref && !String(key).includes(".") ? `${ref}.${key}` : null);
  if (typeof value === "string") {
    return !top && value.length > SHAPE.chars
      ? `${value.slice(0, SHAPE.keepChars)}… [${value.length} chars: --print ${ref ?? "--full"}]`
      : value;
  }
  if (value === null || typeof value !== "object") return value;
  if (!top && isDocument(value)) {
    return marker({
      omitted: { kind: value.kind, schema_version: value.schema_version, bytes: Buffer.byteLength(JSON.stringify(value)) },
    });
  }
  if (Array.isArray(value)) {
    if (top || value.length <= SHAPE.items) return value.map((v, i) => shapeValue(v, child(i)));
    return [
      ...value.slice(0, SHAPE.keepItems).map((v, i) => shapeValue(v, child(i))),
      marker({ more: value.length - SHAPE.keepItems }),
    ];
  }
  const entries = Object.entries(value);
  const kept = top || entries.length <= SHAPE.keys ? entries : entries.slice(0, SHAPE.keepKeys);
  const out: Record<string, unknown> = Object.fromEntries(kept.map(([k, v]) => [k, shapeValue(v, child(k))]));
  if (kept.length < entries.length) out["…"] = marker({ more: entries.length - kept.length });
  return out;
}

export function shapeText(text: string, ref: string): string {
  const outcome = JSON.parse(text);
  if (outcome.ok !== undefined) outcome.ok = shapeValue(outcome.ok, ref, true);
  return JSON.stringify(outcome);
}

// A reference's path. `*` maps the rest of the path over each item of an
// array or each value of a map, and a missing value under it is null.
// `{a,b}` keeps those fields of an object.
export function walk(value: unknown, segments: string[], ref: string, loose: boolean): unknown {
  if (segments.length === 0) return value;
  const [segment, ...rest] = segments;
  if (value === null || value === undefined) {
    if (loose) return null;
    throw new Error(`reference ${ref}: path leaves the result at segment "${segment}"`);
  }
  if (segment === "*") {
    if (typeof value !== "object") throw new Error(`reference ${ref}: "*" needs an array or a map`);
    return (Array.isArray(value) ? value : Object.values(value)).map((v) => walk(v, rest, ref, true));
  }
  const obj = value as Record<string, unknown>;
  const pick = /^\{(.+)\}$/.exec(segment);
  if (pick) {
    const keys = pick[1].split(",").map((k) => k.trim());
    return walk(Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]])), rest, ref, loose);
  }
  return walk(obj[segment], rest, ref, loose);
}
