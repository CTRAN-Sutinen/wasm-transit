// A reference's path, the one language that a page's declaration and a
// caps-run session both use to name a part of an answer
// (docs/architecture/registry.md). The file imports nothing.

// `*` maps the rest of the path over each item of an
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
