// A caps-run command's session, on the engine core
// (web/src/core/engine.ts). The modules run in the bus worker (worker.ts),
// and this thread resolves references, registers what the session holds,
// and prints. The header of tools/caps-run.mjs says what each step does.

import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import {
  available,
  blobGz,
  connect,
  Doc,
  inspection,
  journal,
  load,
  send,
  startJournal,
  Unavailable,
  type CapId,
} from "../../web/src/core/engine.ts";
import { readHead, readHeadKept } from "../../web/src/uis/heads.ts";
import { moduleError } from "../../web/src/refusals.ts";
import { previousClock, serviceClock, zoneOf } from "../../web/src/clock.ts";
import { nodeBus } from "./bus.ts";
import { readJournal, requestBytes, unpackJournal, writeJournal } from "./journal.ts";
import { capabilityRecord, kernelOps, kindLoads, opCode, signature } from "./registry.ts";
import { shapeText, shapeValue, walk } from "./shape.ts";
import {
  documentsOf,
  fetchFiles,
  readSessionIndex,
  saveSession,
  sessionDir,
  upstreamBase,
  workingCopy,
  type DocumentEntry,
} from "./store.ts";

// The heads the pages read (each UI's ui.json, `inputs`), by the path
// that answers them.
export const HEADS = ["manifest", "edits", "network"];
const LIMIT_MS = 10_000;

export type Step =
  | { kind: "load" | "op" | "ask"; value: string; capability: string; name: string | null }
  | { kind: "post"; value: { url: string; ref: string }; capability: string; name: string | null };

export type SessionArgs = {
  steps: Step[];
  session: string | null;
  full: boolean;
  prints: string[];
  tz: string | null;
  upstream: string | null;
  journals: string[];
  timeout: number;
};

type Result = {
  as?: string;
  cap?: string;
  ask?: string;
  post?: string;
  load?: string;
  registered?: string[];
  hint?: string;
  text: string;
  op?: string | null;
  prior?: boolean;
  zone?: string;
  documents?: DocumentEntry[];
  capability?: string;
};

type Head = { state: "current" | "stale"; value: unknown; as_of_ms?: number; why?: string };

// What an agent does next after an op answers an error.
function hintFor(capability: string, op: string, text: string, upstream: string | null): string {
  const record = capabilityRecord(capability);
  const error = moduleError(text);
  if (error?.code === "unknown_document") {
    const where = upstream ? "the session and the upstream hold" : "the session holds";
    return `${where} no document ${error.hash}: name one by a reference ($<name>.<field>_hash${upstream ? ", $manifest.<field>_hash" : ""}), or load it first`;
  }
  if (!record.ops.includes(op)) return `caps-run tools ${capability} lists its ops`;
  return `${capability} ${signature(record, op)}; caps-run tools ${capability} ${op} prints it in full`;
}

// A head, current or stale with its age. Its value is null when the
// upstream does not have it: an export has no `edits`.
async function readHeadOf(base: string, store: ReturnType<typeof workingCopy>, name: string): Promise<Head> {
  let got;
  try {
    got = await readHeadKept(store.head(name), () =>
      readHead((init) => fetchFiles(new URL(name, base), init), AbortSignal.timeout(LIMIT_MS), [404]),
    );
  } catch (e) {
    throw new Error(`the upstream's ${name} could not be read (${e instanceof Error ? e.message : e}), and the working copy holds none`);
  }
  if (!got) return { state: "current", value: null };
  const value = JSON.parse(got.value);
  return got.asOfMs == null
    ? { state: "current", value }
    : { state: "stale", value, as_of_ms: got.asOfMs, why: got.why };
}

export async function runSession(args: SessionArgs): Promise<{ lines: string[]; failed: number }> {
  const { steps, session, full, prints, tz, upstream, journals, timeout } = args;
  const worker = nodeBus();
  const base = upstream ? upstreamBase(upstream) : "file:///no-upstream/";
  const copy = upstream ? workingCopy(upstream) : null;
  connect({ bus: worker.call, base, fetch: fetchFiles, blobs: copy?.blobs });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const metered = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`session exceeded ${timeout} ms — terminated (metering)`)), timeout);
  });
  const temporary: string[] = [];
  try {
    return await Promise.race([run(), metered, worker.failed]);
  } finally {
    clearTimeout(timer);
    await worker.terminate();
    for (const dir of temporary) rmSync(dir, { recursive: true, force: true });
  }

  async function run(): Promise<{ lines: string[]; failed: number }> {
    // A session keeps every document it registers, so the bus never resets
    // an instance under it.
    await inspection.ceiling(Number.MAX_SAFE_INTEGER, 0);
    // Each head is read once for each command: the manifest always, and
    // another head when the command names it ($edits). A stale head stamps
    // every line with its age.
    const heads: Record<string, Head> = {};
    if (copy) {
      const said = JSON.stringify([steps, prints]);
      for (const name of HEADS) {
        if (name === "manifest" || said.includes(`$${name}`)) heads[name] = await readHeadOf(base, copy, name);
      }
    }
    const staleHeads = Object.entries(heads).filter(([, h]) => h.state === "stale");
    const stale = staleHeads.length
      ? Object.fromEntries(staleHeads.map(([name, h]) => [name, { as_of_ms: h.as_of_ms, why: h.why }]))
      : null;
    // A page's journal (or a session's) holds the bytes of every document
    // that it loaded: a forked plan's network, an rt snapshot.
    const journalDirs: string[] = [];
    for (const source of journals) {
      if (source.endsWith(".json") && existsSync(source)) {
        const dir = mkdtempSync(join(tmpdir(), "caps-run-journal-"));
        temporary.push(dir);
        await unpackJournal(dir, JSON.parse(readFileSync(source, "utf8")));
        journalDirs.push(dir);
      } else if (existsSync(join(sessionDir(source), "journal.jsonl"))) {
        journalDirs.push(sessionDir(source));
      } else {
        throw new Error(`--journal ${source}: no journal file and no session by that name`);
      }
    }
    const journalLoads = journalDirs.flatMap((dir) =>
      readJournal(dir)
        .map((entry) => ({ dir, entry }))
        .filter(({ entry }) => typeof entry.call === "number" || entry.op?.startsWith("load_")),
    );
    const triedLoads = new Set<string>();
    // Loads each of the journal's loads of the kind into the module until
    // one answers the hash. A load that answers another hash stays held.
    const fromJournal = async (capability: string, missing: { hash: string; load: string }, code: number) => {
      for (const [i, { dir, entry }] of journalLoads.entries()) {
        const key = `${capability}\n${i}`;
        const fits = entry.call === code || (entry.call === "json" && entry.op === missing.load);
        if (!fits || triedLoads.has(key)) continue;
        triedLoads.add(key);
        const bytes = requestBytes(dir, entry);
        if (!bytes) continue;
        let text: string;
        if (entry.call === "json") {
          const request = JSON.parse(bytes.toString("utf8"));
          delete request.cap;
          text = await send(capability as CapId, { text: JSON.stringify(request) }, true);
        } else {
          text = await send(capability as CapId, { op: code, bytes }, true);
        }
        const ok = JSON.parse(text).ok ?? {};
        if (Object.entries(ok).some(([field, value]) => field.endsWith("_hash") && value === missing.hash)) return true;
      }
      return false;
    };
    const run = `${new Date().toISOString()}-${randomUUID().slice(0, 8)}`;
    if (session) await startJournal(run);
    const ensure = async (capability: string) => {
      if (!(await available(capability as CapId))) {
        try {
          await send(capability as CapId, { text: "{}" }, true);
        } catch (e) {
          if (e instanceof Unavailable && e.why) throw new Error(`registry integrity: ${e.why}`);
          throw e;
        }
      }
    };

    // A result's outcome stays JSON text until a reference reaches into it.
    // With --session, the named results of earlier commands come first, and
    // each one's text is read from the store only when a reference reaches
    // it. $load, $ask, $post, $op, and $N address this command's results
    // only.
    const results: Result[] = session
      ? readSessionIndex(session).map((e) => ({
          as: e.as,
          op: e.op,
          prior: true,
          zone: e.timezone,
          documents: e.documents,
          get text() {
            const text = gunzipSync(readFileSync(join(sessionDir(session), `${e.as}.json.gz`))).toString("utf8");
            Object.defineProperty(this, "text", { value: text });
            return text;
          },
        }))
      : [];
    const outcomeOf = (r: Result) => JSON.parse(r.text);
    const opOf = (r: Result) => {
      if (r.op === undefined) r.op = outcomeOf(r).ok?.op ?? null;
      return r.op;
    };
    // The host owns the clock, so $TODAY and $NOW_SECS resolve before the
    // ops see them, in the agency's zone and never the machine's.
    // Without --tz, the zone comes from the last network that the session
    // has seen: one that an op loads, one that an import or a document
    // answer names, or one that an earlier command saved.
    const nowMs = process.env.CAPS_RUN_NOW ? Date.parse(process.env.CAPS_RUN_NOW) : Date.now();
    let zone: string | null =
      tz ?? [...results].reverse().find((r) => r.zone)?.zone ?? zoneOf(heads.manifest?.value) ?? null;
    const learnZone = (value: unknown, result: Result) => {
      if (tz) return;
      const found = zoneOf(value);
      if (found) {
        zone = found;
        Object.defineProperty(result, "zone", { value: found, configurable: true });
      }
    };
    const clockRef = (name: string) => {
      if (!zone) {
        throw new Error(`${name} needs the agency's time zone: pass --tz ZONE, or load or import a network in the session first`);
      }
      if (name === "$PREVIOUS_DAY") {
        const { from_secs, length_secs } = previousClock(nowMs, zone);
        return { from_secs, length_secs };
      }
      const clock = serviceClock(nowMs, zone);
      return name === "$TODAY" ? clock.date : clock.secs;
    };
    const loadCodes = Object.fromEntries(kernelOps().map((k) => [k.name, k.code]));
    const listedDocuments = new Map<Result, DocumentEntry[]>();
    const heldDocument = (kind: string, hash: string): unknown => {
      for (const r of [...results].reverse()) {
        if (!listedDocuments.has(r)) listedDocuments.set(r, r.documents ?? documentsOf(outcomeOf(r).ok));
        const found = listedDocuments.get(r)!.find((d) => d.kind === kind && d.hash === hash);
        if (found) return outcomeOf(r).ok[found.field];
      }
      return null;
    };
    const resolveRef = (ref: string): unknown => {
      const m = /^\$(load|ask|post|\d+|[a-zA-Z_][a-zA-Z0-9_]*)(?:\.(.*))?$/s.exec(ref);
      if (!m) throw new Error(`bad result reference ${JSON.stringify(ref)}: expected $<name|load|ask|post|op|N>.<path>`);
      const [, name, path] = m;
      let current: Result | undefined;
      const named = [...results].reverse().find((r) => r.as === name);
      const here = results.filter((r) => !r.prior);
      if (named) {
        current = named;
      } else if (HEADS.includes(name)) {
        if (!heads[name]) throw new Error(`reference ${ref}: no --upstream to read ${name} from`);
        if (heads[name].value == null) throw new Error(`reference ${ref}: the upstream has no ${name}`);
        current = { text: JSON.stringify({ ok: heads[name].value }) };
      } else if (name === "load" || name === "ask" || name === "post") {
        current = [...here].reverse().find((r) => r[name] !== undefined);
        if (!current) throw new Error(`reference ${ref}: no --${name} result to resolve against`);
      } else if (/^\d+$/.test(name)) {
        current = here[Number(name) - 1];
        if (!current) throw new Error(`reference ${ref}: no result ${name} (the session has ${here.length})`);
      } else {
        current = [...here].reverse().find((r) => opOf(r) === name);
        if (!current) throw new Error(`reference ${ref}: no prior result tagged op:"${name}"`);
      }
      // References resolve into the result's ok payload. The outcome
      // wrapper is transport.
      const outcome = outcomeOf(current);
      const value = walk(outcome.ok ?? outcome, (path ?? "").split(".").filter((s) => s.length), ref, false);
      if (value === null || value === undefined) throw new Error(`reference ${ref}: resolves to nothing`);
      return value;
    };
    const resolveRefs = (value: unknown): unknown => {
      if (typeof value === "string") {
        if (value === "$TODAY" || value === "$NOW_SECS" || value === "$PREVIOUS_DAY") return clockRef(value);
        if (value.startsWith("$")) return resolveRef(value);
        return value;
      }
      if (Array.isArray(value)) return value.map(resolveRefs);
      if (value !== null && typeof value === "object") {
        const obj = value as Record<string, unknown>;
        for (const key of Object.keys(obj)) obj[key] = resolveRefs(obj[key]);
        return obj;
      }
      return value;
    };

    const spansCaps = new Set(steps.map((s) => s.capability)).size > 1;
    for (const step of steps) {
      const result: Result = { text: "" };
      if (step.name) {
        if (results.some((r) => r.as === step.name && !r.prior)) throw new Error(`--as ${step.name}: the name is already taken`);
        result.as = step.name;
      }
      // Once a session spans more than one capability, every line names
      // the module that answered.
      if (spansCaps) result.cap = step.capability;
      const cap = step.capability as CapId;
      if (step.kind === "ask") {
        // The oracle answers over HTTP, outside the sandbox. Its answer is
        // input, like a file that the session loads.
        const resp = await fetch(step.value);
        result.ask = step.value;
        result.text = resp.ok ? `{"ok":${JSON.stringify(await resp.json())}}` : JSON.stringify({ error: `HTTP ${resp.status}` });
      } else if (step.kind === "post") {
        const raw = step.value.ref;
        const value = raw.startsWith("{") || raw.startsWith("[") ? JSON.parse(raw) : raw;
        const body = JSON.stringify(resolveRefs(value));
        const resp = await fetch(step.value.url, { method: "POST", headers: { "Content-Type": "application/json" }, body });
        const text = await resp.text();
        let answer: unknown;
        try {
          answer = JSON.parse(text);
        } catch {
          answer = text.trim();
        }
        result.post = step.value.url;
        result.text = resp.ok ? JSON.stringify({ ok: answer }) : JSON.stringify({ error: `HTTP ${resp.status}`, answer });
      } else if (step.kind === "load") {
        await ensure(step.capability);
        const match = /^(\d+|[a-z_]+):(.+)$/.exec(step.value);
        const op = match ? opCode(match[1]) : 0;
        const file = match ? match[2] : step.value;
        result.load = file;
        result.text = await send(cap, { op, bytes: readFileSync(file) }, true);
      } else {
        await ensure(step.capability);
        const request = step.value.startsWith("@")
          ? JSON.parse(readFileSync(step.value.slice(1), "utf8"))
          : JSON.parse(step.value);
        // `op` first, as the engine writes it, so the journal reads its name.
        const resolved = { op: request.op, ...(resolveRefs(request) as Record<string, unknown>) };
        for (const value of Object.values(resolved)) learnZone(value, result);
        const text = JSON.stringify(resolved);
        result.text = await send(cap, { text }, false);
        for (let tries = 0; tries < 8; tries++) {
          const error = moduleError(result.text);
          if (error?.code !== "unknown_document") break;
          const missing = error as { hash: string; load: string };
          const kind = Object.values(kindLoads()).find((k) => k.name === missing.load)?.kind;
          const code = loadCodes[missing.load];
          if (!kind || code === undefined) break;
          // The session's own copy first, then the journal's loads, then
          // the upstream's blob.
          const document = heldDocument(kind, missing.hash);
          let source: string;
          if (document) source = "";
          else if (await fromJournal(step.capability, missing, code)) source = " from the journal";
          else if (upstream) source = " from the upstream";
          else break;
          if (source !== " from the journal") {
            const bytes = document ? new TextEncoder().encode(JSON.stringify(document)) : await blobGz(missing.hash).catch(() => null);
            if (!bytes) break;
            await load(cap, new Doc(kind, { bytes }, { pin: missing.hash }));
          }
          (result.registered ??= []).push(`${kind} ${missing.hash}${source}`);
          result.text = await send(cap, { text }, false);
        }
        if (result.text.startsWith('{"error"')) result.hint = hintFor(step.capability, String(resolved.op), result.text, upstream);
      }
      if (!tz && result.text.includes('"timezone"') && result.text.length < 64 * 1024 * 1024) {
        learnZone(JSON.parse(result.text).ok, result);
      }
      Object.defineProperty(result, "capability", { value: step.capability });
      results.push(result);
    }
    const here = results.filter((r) => !r.prior);
    if (session) {
      writeJournal(sessionDir(session), await journal(true));
      saveSession(
        session,
        here.filter((r) => r.as).map((r) => ({ as: r.as!, capability: r.capability!, text: r.text, zone: r.zone })),
      );
    }
    // With --full the outcome's fields are spliced as text and never
    // parsed again. A line's reference is its --as name, else its place
    // ($N).
    const lineOf = ({ text, op: _op, ...lead }: Result, i: number) => {
      const head = JSON.stringify(stale ? { ...lead, stale } : lead);
      const body = full ? text : shapeText(text, lead.as ? `$${lead.as}` : `$${i + 1}`);
      return head === "{}" ? body : `${head.slice(0, -1)},${body.slice(1)}`;
    };
    // --print replaces the step lines. A step that failed still prints.
    const lines =
      prints.length === 0
        ? here.map(lineOf)
        : [
            ...here.map((r, i) => (r.text.startsWith('{"error"') ? lineOf(r, i) : null)).filter((l): l is string => l !== null),
            ...prints.map((ref) => {
              const value = resolveRef(ref);
              // A marker under a projection could not name its own reference.
              const at = /[*{]/.test(ref) ? null : ref;
              return JSON.stringify({ [ref]: full ? value : shapeValue(value, at, true), ...(stale ? { stale } : {}) });
            }),
          ];
    const failed = here.filter((r) => r.text.startsWith('{"error"')).length;
    return { lines, failed };
  }
}
