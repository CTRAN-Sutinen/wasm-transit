// Each op's request fields, read from the capability's generated request
// type (web/src/types/cap_<id>/Request.ts, which ts-rs writes from the
// Rust request enum). A module ignores a field it does not know, so the
// runner refuses one before the module runs and names it.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./registry.ts";

// Splits at `sep` where no bracket is open.
function split(text: string, sep: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    if (quoted) continue;
    if ("{[(<".includes(c)) depth++;
    else if ("}])>".includes(c)) depth--;
    else if (c === sep && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

// Null when the type is not a union of object literals that each name
// their op, so nothing is refused.
export function requestFields(source: string): Map<string, string[]> | null {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const m = /export type Request\s*=\s*([\s\S]*?);?\s*$/.exec(text.trim());
  if (!m) return null;
  const ops = new Map<string, string[]>();
  for (const variant of split(m[1], "|")) {
    const body = /^\s*\{([\s\S]*)\}\s*$/.exec(variant);
    if (!body) return null;
    const fields = split(body[1], ",")
      .map((f) => /^\s*(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_]*))\??\s*:([\s\S]*)$/.exec(f))
      .filter((f): f is RegExpExecArray => f !== null)
      .map((f) => ({ name: f[1] ?? f[2], type: f[3].trim() }));
    const op = fields.find((f) => f.name === "op");
    const name = op && /^"([a-z_0-9]+)"$/.exec(op.type)?.[1];
    if (!name) return null;
    ops.set(name, fields.filter((f) => f.name !== "op").map((f) => f.name));
  }
  return ops;
}

export function fieldsOf(cap: string): Map<string, string[]> | null {
  const file = join(ROOT, "web", "src", "types", `cap_${cap}`, "Request.ts");
  return existsSync(file) ? requestFields(readFileSync(file, "utf8")) : null;
}

// The refusal names each field the op does not have, and the fields it has.
export function unknownFields(cap: string, request: unknown): string | null {
  if (!request || typeof request !== "object" || Array.isArray(request)) return null;
  const { op, ...rest } = request as Record<string, unknown>;
  const fields = typeof op === "string" ? fieldsOf(cap)?.get(op) : undefined;
  if (!fields) return null;
  const unknown = Object.keys(rest).filter((f) => !fields.includes(f));
  if (unknown.length === 0) return null;
  return `${cap} ${op} has no field ${unknown.join(", ")}; its fields: ${fields.join(", ") || "none"} (caps-run tools ${cap} ${op})`;
}
