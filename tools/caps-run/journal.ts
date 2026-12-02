// A journal on disk, and its replay (docs/architecture/registry.md, "The
// journal"). The engine core writes the lines (web/src/core/journal.ts),
// and this file stores them in a session's directory:
//
// - `journal.jsonl` has one line for each module call:
//   {run, instance, cap, module, call, op, request, output}
//   - `run` is one command of the runner, or one page load.
//   - `instance` is the module instance that answered. Replay gives each
//     (instance, capability) pair a fresh single-capability instance.
//   - `cap` is the capability asked. `module` is the hash of the module
//     bytes that answered (a page's linked assembly, or one capability).
//   - `call` is "json" for a JSON op, else the bulk op's code.
//     `op` is the op's name, for the reader.
//   - `request` and `output` are the sha256 of the request bytes and of
//     the outcome text.
// - `blobs/<hex>.gz` holds each request's bytes once, gzipped, by
//   their hash. A journal line holds no document, only hashes.

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { join } from "node:path";
import { sha256 } from "../../web/src/core/sha256.ts";
import type { JournalLine } from "../../web/src/core/journal.ts";
import { unknownDocument, moduleError } from "../../web/src/refusals.ts";

const blobFile = (dir: string, hash: string) => join(dir, "blobs", `${hash.slice("sha256:".length)}.gz`);

// Blobs first, so a line never names a blob that is not there.
export function writeJournal(
  dir: string,
  taken: { journal: string; blobs: Record<string, Uint8Array> },
): void {
  if (taken.journal === "") return;
  mkdirSync(join(dir, "blobs"), { recursive: true });
  for (const [hash, bytes] of Object.entries(taken.blobs)) {
    const file = blobFile(dir, hash);
    if (!existsSync(file)) writeFileSync(file, gzipSync(bytes));
  }
  appendFileSync(join(dir, "journal.jsonl"), taken.journal);
}

// The browser engine's `readJournal()` returns
// `{journal: "<the lines>", blobs: {"sha256:…": "<base64 bytes>"}}`.
export async function unpackJournal(
  dir: string,
  bundle: { journal?: string; blobs?: Record<string, string> },
): Promise<void> {
  mkdirSync(join(dir, "blobs"), { recursive: true });
  for (const [hash, base64] of Object.entries(bundle.blobs ?? {})) {
    const bytes = Buffer.from(base64, "base64");
    if ((await sha256(bytes)) !== hash) throw new Error(`journal blob ${hash} does not hash to its name`);
    writeFileSync(blobFile(dir, hash), gzipSync(bytes));
  }
  writeFileSync(join(dir, "journal.jsonl"), bundle.journal ?? "");
}

export function readJournal(dir: string): JournalLine[] {
  const file = join(dir, "journal.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

// A call's request bytes, or null when the store does not hold them.
export function requestBytes(dir: string, entry: JournalLine): Buffer | null {
  const file = blobFile(dir, entry.request);
  return existsSync(file) ? gunzipSync(readFileSync(file)) : null;
}

// Each call with its request: the JSON a JSON request or a load held, or
// the size of a bulk request's other bytes (a feed, an rt snapshot). A
// page's linked assembly is asked with a `cap` field, which the entry
// already names, so it is dropped.
export function calls(dir: string): { index: number; cap: string; op: string | null; request: unknown }[] {
  return readJournal(dir).map((entry, index) => {
    const bytes = requestBytes(dir, entry);
    const call = { index, cap: entry.cap, op: entry.op };
    if (!bytes) return { ...call, request: null };
    try {
      const request = JSON.parse(bytes.toString("utf8"));
      if (request && typeof request === "object" && !Array.isArray(request)) delete request.cap;
      return { ...call, request };
    } catch {
      return { ...call, request: { bytes: bytes.length } };
    }
  });
}

function carried(ok: Record<string, unknown>): [string, { kind: string }][] {
  return Object.entries(ok).filter(
    (e): e is [string, { kind: string }] =>
      e[1] !== null &&
      typeof e[1] === "object" &&
      typeof (e[1] as { kind?: unknown }).kind === "string" &&
      typeof (e[1] as { schema_version?: unknown }).schema_version === "number" &&
      typeof ok[`${e[0]}_hash`] === "string",
  );
}

export type Replayable = {
  module: string;
  invokeRaw: (bytes: Uint8Array) => string;
  invokeBytes: (code: number, bytes: Uint8Array) => string;
};

export type ReplayReport = {
  entries: number;
  same: number;
  unchecked: number;
  differ: { index: number; run: string; cap: string; op: string | null; answered: string }[];
  cannot: { index: number; run: string; cap: string; op: string | null; why: string }[];
  modules: Record<string, { recorded: string[]; replayed: string[] }>;
};

// Replay semantics are in docs/architecture/registry.md, "The journal".
//
// - `place(cap, module)` returns `{linked, open()}`. A `linked: false`
//   instance loses the `cap` field of a request and the capability index
//   in the high 16 bits of a bulk op.
// - `stateOps` maps `evict` and `held` to their codes. Replay compares
//   their answers only on the recorded module, because an instance split
//   from a page's assembly holds less. It counts the rest as `unchecked`.
export async function replay({
  dir,
  place,
  kernelLoads,
  stateOps = {},
}: {
  dir: string;
  place: (cap: string, module: string) => { linked: boolean; open: () => Replayable | Promise<Replayable> };
  kernelLoads: Record<string, number>;
  stateOps?: Record<string, number>;
}): Promise<ReplayReport> {
  const entries = readJournal(dir);
  const instances = new Map<string, Replayable>();
  const documents = new Map<string, { call: "json" | number; payload: Uint8Array }>();
  const loadCodes = new Set(Object.values(kernelLoads));
  const report: ReplayReport = { entries: entries.length, same: 0, unchecked: 0, differ: [], cannot: [], modules: {} };
  const stateNames = new Set(Object.keys(stateOps));
  const stateCodes = new Set(Object.values(stateOps));

  for (const [index, entry] of entries.entries()) {
    const where = { index, run: entry.run, cap: entry.cap, op: entry.op };
    const bytes = requestBytes(dir, entry);
    if (!bytes) {
      report.cannot.push({ ...where, why: "the request's bytes are not in the store" });
      continue;
    }
    let payload: Uint8Array = bytes;
    const placed = place(entry.cap, entry.module);
    const key = `${entry.instance}\n${placed.linked ? "" : entry.cap}`;
    if (!instances.has(key)) instances.set(key, await placed.open());
    const instance = instances.get(key)!;
    const modules = (report.modules[entry.cap] ??= { recorded: [], replayed: [] });
    if (!modules.recorded.includes(entry.module)) modules.recorded.push(entry.module);
    if (!modules.replayed.includes(instance.module)) modules.replayed.push(instance.module);

    let code = entry.call;
    if (!placed.linked) {
      if (entry.call === "json") {
        const request = JSON.parse(bytes.toString("utf8"));
        if ("cap" in request) {
          delete request.cap;
          payload = Buffer.from(JSON.stringify(request));
        }
      } else {
        code = entry.call & 0xffff;
      }
    }
    const ask = () => (code === "json" ? instance.invokeRaw(payload) : instance.invokeBytes(code, payload));
    let text = ask();
    for (let tries = 0; tries < 8; tries++) {
      const hash = unknownDocument(text);
      const source = hash && documents.get(hash);
      if (!source) break;
      const loaded = source.call === "json" ? instance.invokeRaw(source.payload) : instance.invokeBytes(source.call, source.payload);
      if (!loaded.includes(hash)) break;
      text = ask();
    }
    if (unknownDocument(text)) {
      const missing = moduleError(text) as { kind: string; hash: string };
      report.cannot.push({ ...where, why: `${missing.kind} ${missing.hash} never crossed to the journal's host` });
      continue;
    }
    const aboutInstance = code === "json" ? stateNames.has(entry.op ?? "") : stateCodes.has(code & 0xffff);
    if (aboutInstance && instance.module !== entry.module) report.unchecked += 1;
    else if ((await sha256(text)) === entry.output) report.same += 1;
    else report.differ.push({ ...where, answered: text.length > 300 ? `${text.slice(0, 297)}…` : text });

    // The documents that this call registered or created, for the instances after it.
    const isLoad = code === "json" ? kernelLoads[entry.op ?? ""] !== undefined : loadCodes.has(code & 0xffff);
    if (!text.includes('_hash"')) continue;
    const ok = JSON.parse(text).ok;
    if (!ok || typeof ok !== "object") continue;
    if (isLoad) {
      for (const [field, value] of Object.entries(ok)) {
        if (field.endsWith("_hash") && typeof value === "string" && !documents.has(value)) {
          documents.set(value, { call: code === "json" ? code : code & 0xffff, payload });
        }
      }
    }
    for (const [field, value] of carried(ok)) {
      const load = kernelLoads[`load_${value.kind}`];
      if (load !== undefined && !documents.has(ok[`${field}_hash`])) {
        documents.set(ok[`${field}_hash`], { call: load, payload: Buffer.from(JSON.stringify(value)) });
      }
    }
  }
  return report;
}
