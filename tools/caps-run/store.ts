// caps-run's storage, passed to the engine core: the session store
// (`.caps-sessions/NAME/`, or $CAPS_RUN_SESSIONS/NAME/) and the working copy
// of each upstream.
//
// A session's index.json lists the named results. Each result is its
// outcome text, gzipped, in <name>.json.gz. Its journal is journal.ts's.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import type { BlobStore } from "../../web/src/core/engine.ts";
import type { HeadStore } from "../../web/src/uis/heads.ts";
import { zoneOf } from "../../web/src/clock.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function sessionsRoot(): string {
  return process.env.CAPS_RUN_SESSIONS ?? join(ROOT, ".caps-sessions");
}

export function sessionDir(name: string): string {
  return join(sessionsRoot(), name);
}

export type DocumentEntry = { kind: string; field: string; hash: string | null };

export type IndexEntry = {
  as: string;
  cap: string;
  op: string | null;
  documents: DocumentEntry[];
  timezone?: string;
};

export function readSessionIndex(name: string): IndexEntry[] {
  const file = join(sessionDir(name), "index.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
}

// Every persisted document carries `kind` and `schema_version` inside it
// (docs/architecture/bus.md, "Every document says what it is").
export const isDocument = (value: unknown): value is { kind: string; schema_version: number } =>
  value !== null &&
  typeof value === "object" &&
  typeof (value as { kind?: unknown }).kind === "string" &&
  typeof (value as { schema_version?: unknown }).schema_version === "number";

// A document is a top-level field with its hash beside it (`network` and
// `network_hash`).
export function documentsOf(ok: unknown): DocumentEntry[] {
  if (!ok || typeof ok !== "object") return [];
  const fields = ok as Record<string, unknown>;
  return Object.entries(fields)
    .filter(([, value]) => isDocument(value))
    .map(([field, value]) => ({
      kind: (value as { kind: string }).kind,
      field,
      hash: (fields[`${field}_hash`] as string | undefined) ?? null,
    }));
}

// The index is written last, through a rename, so a reader never sees an
// index that names a missing file. A name from an earlier command is
// replaced.
export function saveSession(
  name: string,
  named: { as: string; capability: string; text: string; zone?: string }[],
): void {
  if (named.length === 0) return;
  const dir = sessionDir(name);
  mkdirSync(dir, { recursive: true });
  const index = readSessionIndex(name).filter((e) => !named.some((r) => r.as === e.as));
  for (const r of named) {
    writeFileSync(join(dir, `${r.as}.json.gz`), gzipSync(r.text));
    const ok = JSON.parse(r.text).ok;
    const entry: IndexEntry = { as: r.as, cap: r.capability, op: ok?.op ?? null, documents: documentsOf(ok) };
    const zone = r.zone ?? zoneOf(ok);
    if (zone) entry.timezone = zone;
    index.push(entry);
  }
  writeFileSync(join(dir, "index.json.tmp"), JSON.stringify(index, null, 2));
  renameSync(join(dir, "index.json.tmp"), join(dir, "index.json"));
}

function writeAtomic(file: string, bytes: Uint8Array | string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, bytes);
  renameSync(`${file}.tmp`, file);
}

// An upstream is the server (a URL) or an export folder, read on the
// paths a page reads.
export function upstreamBase(upstream: string): string {
  if (/^https?:\/\//.test(upstream)) return upstream.endsWith("/") ? upstream : `${upstream}/`;
  const url = new URL(`file://${join(process.cwd(), "x")}`);
  return new URL(upstream.endsWith("/") ? upstream : `${upstream}/`, url).href;
}

// Node's fetch reads no file: URL, so an export folder answers here as a
// static host would. A folder that does not exist does not answer.
export const fetchFiles: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.protocol !== "file:") {
    const { cache: _cache, ...rest } = init ?? {};
    return fetch(url, rest);
  }
  const file = fileURLToPath(url);
  const folder = dirname(file).replace(/\/blobs$/, "");
  if (!existsSync(folder)) throw new TypeError(`${folder} does not exist`);
  return existsSync(file)
    ? new Response(readFileSync(file), { status: 200 })
    : new Response(null, { status: 404 });
};

// The working copy for one upstream: the last answer of each head, and
// its blobs by hash, because a copy by hash is never old.
export function workingCopy(upstream: string): {
  head: (name: string) => HeadStore;
  blobs: BlobStore;
} {
  const dir = join(sessionsRoot(), ".upstreams", upstream.replace(/[^A-Za-z0-9._-]/g, "_"));
  const blobFile = (hash: string) => join(dir, "blobs", `${hash.replace(/[^A-Za-z0-9]/g, "_")}.gz`);
  return {
    head: (name) => {
      const file = join(dir, "heads", `${name}.json`);
      return {
        get: async () => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined),
        set: async (copy) => writeAtomic(file, JSON.stringify(copy)),
      };
    },
    blobs: {
      get: async (hash) => (existsSync(blobFile(hash)) ? readFileSync(blobFile(hash)) : null),
      set: async (hash, bytes) => writeAtomic(blobFile(hash), bytes),
    },
  };
}
