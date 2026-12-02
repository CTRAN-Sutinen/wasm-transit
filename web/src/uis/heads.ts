// The browser's side of the rules every host keeps
// (docs/architecture/hosts.md). The kit's `readHead` fetches, and this file
// reads the answer. It imports only inputs.ts, so the host contract suite
// runs it under `node --test`.

import { ReadFailed, type Answered } from "./inputs.ts";

export type Seen = {
  status: number;
  header: (name: string) => string | null;
  text: string;
};

export function retryAfterMs(
  value: string | null,
  nowMs: number,
): number | null {
  if (!value) return null;
  const secs = Number(value);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - nowMs) : null;
}

// The age is the server's (`X-Store-Stale`, `X-Store-As-Of`), never
// the time of this read.
export function headAnswer(
  seen: Seen,
  absent: number[],
  nowMs: number,
): Answered<string> | null {
  if (absent.includes(seen.status)) return null;
  if (seen.status < 200 || seen.status > 299)
    throw new ReadFailed(`HTTP ${seen.status}`, {
      retryAfterMs: retryAfterMs(seen.header("Retry-After"), nowMs),
    });
  if (seen.header("X-Store-Stale") !== "true")
    return { value: seen.text, key: seen.text };
  const asOf = Number(seen.header("X-Store-As-Of"));
  return {
    value: seen.text,
    key: seen.text,
    asOfMs: Number.isFinite(asOf) && asOf > 0 ? asOf : 0,
    why: "the server's store is not answering",
  };
}

// For a head with no hash to pin it, such as GET edits. `get` is the
// host's fetch of the path.
export async function readHead(
  get: (init: RequestInit) => Promise<Response>,
  signal: AbortSignal,
  absent: number[] = [],
): Promise<Answered<string> | null> {
  let resp: Response;
  try {
    resp = await get({ signal, cache: "no-cache" });
  } catch {
    throw new ReadFailed(signal.aborted ? "no answer in time" : "no answer");
  }
  const text = resp.ok ? await resp.text() : "";
  return headAnswer(
    { status: resp.status, header: (name) => resp.headers.get(name), text },
    absent,
    Date.now(),
  );
}

// Where a host keeps its copy of a head: IndexedDB in the browser, the
// working copy on disk for caps-run.
export type HeadStore = {
  get: () => Promise<{ text: string; atMs: number } | undefined>;
  set: (copy: { text: string; atMs: number }) => Promise<void>;
};

// The host keeps the copy so it answers while the upstream does not. It
// throws only when it keeps no copy either.
export async function readHeadKept(
  store: HeadStore,
  read: () => Promise<Answered<string> | null>,
): Promise<Answered<string> | null> {
  try {
    const got = await read();
    if (got)
      void store
        .set({ text: got.value, atMs: got.asOfMs ?? Date.now() })
        .catch(() => {});
    return got;
  } catch (e) {
    const held = await store.get().catch(() => undefined);
    if (!held) throw e;
    return {
      value: held.text,
      key: held.text,
      asOfMs: held.atMs,
      why: "the server is not answering",
    };
  }
}
