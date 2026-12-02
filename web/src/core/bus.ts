// The bus (docs/architecture/web.md, "The bus worker"): the module
// instances behind the engine, each request answered as the module's
// outcome text. The browser's bus worker and caps-run's Node worker are
// thin adapters over it. The adapter passes in where the manifest and the
// module bytes come from.

import type { CapManifest } from "../types/cap_abi/CapManifest";
import type { Capability } from "../types/cap_abi/Capability";
import type { LinkedAssembly } from "../types/cap_abi/LinkedAssembly";
import { Instance, KERNEL_VERSION, pinned, type Module } from "./module.ts";
import { Journal } from "./journal.ts";

export type CapStatus = "unavailable" | "ready";

export type BusRequest =
  | { type: "ensure"; caps: string[]; ui: string | null }
  // `load` marks a registration, which is never preceded by a reset.
  | { type: "text"; cap: string; text: string; load: boolean }
  // Kernel ops start at 256.
  | { type: "bytes"; cap: string; op: number; bytes: Uint8Array; load: boolean }
  | { type: "inspect"; cap: string }
  | { type: "ceiling"; bytes: number; minResetMs: number }
  | { type: "journal"; run: string }
  | { type: "journal-read" }
  | { type: "journal-take" };

// `reset` says the instance was replaced before it answered, so it holds
// no documents.
export type BusReply = { ok: unknown; reset?: boolean } | { error: string };

// A capability's bulk op carries `index` in its high 16 bits. A JSON
// request names its capability when the module is `linked`.
export type Route = {
  module: string;
  hash: string;
  index: number;
  linked: boolean;
};

export type Assembly = {
  statuses: Record<string, CapStatus>;
  caps: Record<string, Capability>;
  routes: Record<string, Route>;
  errors: Record<string, string>;
  loads: Record<string, number>;
};

export type JournalBundle = {
  journal: string;
  blobs: Record<string, Uint8Array>;
};

// `bytes` takes an entry's `url`, which names the module by its hash.
export type ModuleSource = {
  manifest: (ui: string | null) => Promise<CapManifest>;
  bytes: (url: string) => Promise<Uint8Array>;
};

// The compiled module is kept so a reset re-instantiates without fetching.
type Assembled = {
  key: string;
  hash: string;
  module: Module;
  instance: Instance;
  // Registrations and refusals do not count. A fresh instance answers one
  // op before it may be reset, because its first op may be refused for the
  // documents that the reset dropped. Without this, a ceiling below the
  // working set would loop.
  ops: number;
  resets: number;
  resetAt: number;
};

export function checkManifest(loaded: CapManifest): CapManifest {
  if (loaded.kernel !== KERNEL_VERSION) {
    throw new Error(
      `manifest kernel v${loaded.kernel} != host kernel v${KERNEL_VERSION}`,
    );
  }
  const ids = new Set<string>();
  for (const cap of loaded.capabilities) {
    if (ids.has(cap.id)) throw new Error(`duplicate capability id ${cap.id}`);
    if (!cap.hash.startsWith("sha256:"))
      throw new Error(`capability ${cap.id} has no content hash`);
    ids.add(cap.id);
  }
  return loaded;
}

export function bus(
  source: ModuleSource,
): (request: BusRequest) => Promise<BusReply> {
  // The ceiling is twice the largest measured working set (D-70). The
  // engine may lower it, and the e2e does to force a reset.
  let ceiling = 128 * 1024 * 1024;
  let minResetMs = 60_000;
  let manifest: Promise<CapManifest> | null = null;
  // Keys are "ui:<id>" for a linked assembly and "cap:<id>" for a
  // capability alone.
  const assembled = new Map<string, Promise<Assembled | null>>();
  const routes = new Map<string, Route>();
  const errors: Record<string, string> = {};
  let opNames: Record<number, string> = {};
  // Off until the engine starts it, because it keeps every request's bytes.
  let journal: Journal | null = null;

  // A failure resolves null, so the assembly degrades and does not fail
  // wholesale.
  function assemble(
    key: string,
    entry: { url: string; hash: string },
  ): Promise<Assembled | null> {
    let pending = assembled.get(key);
    if (!pending) {
      pending = (async () => {
        try {
          const { module, hash } = await pinned(
            await source.bytes(entry.url),
            entry.hash,
            key,
          );
          const instance = new Instance(module);
          return { key, hash, module, instance, ops: 0, resets: 0, resetAt: 0 };
        } catch (error) {
          errors[key] = error instanceof Error ? error.message : String(error);
          return null;
        }
      })();
      assembled.set(key, pending);
    }
    return pending;
  }

  async function place(
    cap: Capability,
    linked: LinkedAssembly | undefined,
  ): Promise<Route | null> {
    if (linked?.capabilities.includes(cap.id)) {
      const key = `ui:${linked.ui}`;
      if (await assemble(key, linked)) {
        return {
          module: key,
          hash: linked.hash,
          index: linked.capabilities.indexOf(cap.id),
          linked: linked.capabilities.length > 1,
        };
      }
    }
    const key = `cap:${cap.id}`;
    return (await assemble(key, cap))
      ? { module: key, hash: cap.hash, index: 0, linked: false }
      : null;
  }

  async function assembledOf(cap: string): Promise<Assembled> {
    const route = routes.get(cap);
    const got = route && (await assembled.get(route.module));
    if (!got) throw new Error(`capability ${cap} is not assembled`);
    return got;
  }

  // Returns true when it replaced the instance. Called before an op, never
  // before a registration.
  function reclaim(a: Assembled): boolean {
    const now = Date.now();
    if (a.instance.memory <= ceiling || a.ops === 0 || now - a.resetAt < minResetMs)
      return false;
    a.instance = new Instance(a.module);
    a.ops = 0;
    a.resets += 1;
    a.resetAt = now;
    return true;
  }

  function answer(
    a: Assembled,
    cap: string,
    load: boolean,
    call: "json" | number,
    payload: Uint8Array,
    run: () => string,
  ): BusReply {
    const reset = !load && reclaim(a);
    const out = run();
    if (!load && out.startsWith('{"ok"')) a.ops += 1;
    journal?.record({
      instance: `${journal.run}/${a.key}@${a.resets}`,
      cap,
      module: a.hash,
      call,
      ...(call === "json" ? {} : { op: opNames[call & 0xffff] ?? `bulk ${call}` }),
      payload,
      outcome: out,
    });
    return { ok: out, reset };
  }

  const bundle = (taken: {
    lines: string[];
    blobs: Map<string, Uint8Array>;
  }): JournalBundle => ({
    journal: taken.lines.map((l) => l + "\n").join(""),
    blobs: Object.fromEntries(taken.blobs),
  });

  return async (request: BusRequest): Promise<BusReply> => {
    switch (request.type) {
      case "ensure": {
        manifest ??= source.manifest(request.ui).then(checkManifest);
        const loaded = await manifest;
        opNames = Object.fromEntries(
          (loaded.kernel_ops ?? []).map((k) => [k.code, k.name]),
        );
        const byId = new Map(loaded.capabilities.map((c) => [c.id, c]));
        const linked = request.ui
          ? loaded.assemblies?.find((a) => a.ui === request.ui)
          : undefined;
        const statuses: Record<string, CapStatus> = {};
        const caps: Record<string, Capability> = {};
        const placed: Record<string, Route> = {};
        for (const id of request.caps) {
          const cap = byId.get(id);
          if (!cap) throw new Error(`manifest has no capability ${id}`);
          const route = routes.get(id) ?? (await place(cap, linked));
          statuses[id] = route ? "ready" : "unavailable";
          if (route) {
            routes.set(id, route);
            caps[id] = cap;
            placed[id] = route;
          }
        }
        const loads = Object.fromEntries(
          (loaded.kernel_ops ?? [])
            .filter((k) => k.kind)
            .map((k) => [k.kind as string, k.code]),
        );
        const ok: Assembly = {
          statuses,
          caps,
          routes: placed,
          errors: { ...errors },
          loads,
        };
        return { ok };
      }
      case "text": {
        const a = await assembledOf(request.cap);
        const payload = new TextEncoder().encode(request.text);
        return answer(a, request.cap, request.load, "json", payload, () =>
          a.instance.json(payload),
        );
      }
      case "bytes": {
        const a = await assembledOf(request.cap);
        return answer(a, request.cap, request.load, request.op, request.bytes, () =>
          a.instance.bytes(request.op, request.bytes),
        );
      }
      case "inspect": {
        const a = await assembledOf(request.cap);
        return { ok: { memory: a.instance.memory, resets: a.resets } };
      }
      case "ceiling":
        ceiling = request.bytes;
        minResetMs = request.minResetMs;
        return { ok: null };
      case "journal":
        journal = new Journal(request.run);
        return { ok: null };
      case "journal-read":
      case "journal-take": {
        if (!journal)
          throw new Error(
            "the journal is off: the engine's startJournal() turns it on",
          );
        return {
          ok: bundle(
            request.type === "journal-take"
              ? await journal.take()
              : await journal.read(),
          ),
        };
      }
    }
  };
}
