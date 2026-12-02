// Only the host layer imports this file. Shells and components never do.

import { idbGet, idbSet } from "../idb";
import { nodes as declare, type Binding, type Declared } from "./declared";
import { onNewerBuild } from "../versions";
import { previousClock, serviceClock } from "../clock";
import {
  ask,
  available,
  Doc,
  load,
  produced,
  readJournal,
  served,
  servedNetwork,
  servedNetworkPin,
  startJournal,
  type Args,
  type CapId,
  type DeploymentManifest,
  type OpOf,
} from "../engine";
import type { Boundary } from "../types/Boundary";
import type { Network } from "../types/Network";
import {
  answers,
  type AnswerNode,
  type FrameState,
  type Request,
} from "./answers";
import {
  capital,
  inputs as runInputs,
  labelOf,
  ReadFailed,
  type Answered,
  type InputDeclaration,
  type InputState,
  type Inputs,
  type Reader,
} from "./inputs";
import {
  readHead as readHeadOf,
  readHeadKept as readHeadKeptIn,
  retryAfterMs,
} from "./heads";

// `?journal` starts the engine's journal before the host's first ask
// (docs/architecture/web.md, "The journal").
if (
  typeof location !== "undefined" &&
  new URLSearchParams(location.search).has("journal")
) {
  void startJournal();
  (globalThis as { transitJournal?: typeof readJournal }).transitJournal =
    readJournal;
}

// Each host's manifest input sets it before the page reads the network in
// force on its date. Unknown, the clock reads the device's.
let agencyZone: string | undefined;

export function setAgencyZone(zone: string | null | undefined): void {
  if (zone) agencyZone = zone;
}

export function today(): string {
  return serviceClock(Date.now(), agencyZone).date;
}

export function nowSecs(): number {
  return serviceClock(Date.now(), agencyZone).secs;
}

export function previousDay(): { from_secs: number; length_secs: number } {
  const { from_secs, length_secs } = previousClock(Date.now(), agencyZone);
  return { from_secs, length_secs };
}

export function clockLabel(): string {
  return clockLabelAt(Date.now());
}

export function clockLabelAt(ms: number): string {
  const opts: Intl.DateTimeFormatOptions = {
    hour: "numeric",
    minute: "2-digit",
  };
  try {
    return new Date(ms).toLocaleTimeString([], {
      ...opts,
      timeZone: agencyZone,
    });
  } catch {
    return new Date(ms).toLocaleTimeString([], opts);
  }
}

// A hidden page makes no requests, and on its return it ticks at once.
function whileVisible(ms: number, tick: () => void): void {
  setInterval(() => {
    if (!document.hidden) tick();
  }, ms);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) tick();
  });
}

export type { AnswerNode, FrameState, Request } from "./answers";

// A sentence for a prop that takes text. "" when the frame answered.
export function reason(state: FrameState | undefined): string {
  if (!state) return "";
  if (state.kind === "failed") return state.message;
  if (state.kind === "unassembled") return "This part of the app did not load.";
  if (state.kind === "unread")
    return `${capital(state.name)} could not be read: no answer since ${clockLabelAt(state.sinceMs)}.`;
  return `Waiting for ${state.missing}.`;
}

export function answerGraph(
  nodes: AnswerNode[],
  frames: Record<string, FrameState>,
  onerror: (e: unknown) => void,
  inputs?: Record<string, InputState>,
): Request {
  return answers(nodes, {
    frames,
    onerror,
    available: (cap) => available(cap as CapId),
    inputs,
  });
}

// A write as the outbox sends it: the op the server replays. The local
// check asks the same op with the document under its hash field.
export type Intent = { cap: CapId; op: string; args: Record<string, unknown> };

type WithoutHashes<T> = {
  [K in keyof T as K extends `${string}_hash` ? never : K]: T[K];
};

// Spells a write once, checked against the op's request type without its
// document hashes, which the local check adds (`checkArgs`).
export function intent<C extends CapId, O extends OpOf<C>>(
  cap: C,
  op: O,
  args: WithoutHashes<Args<C, O>>,
): Intent {
  return { cap, op, args: args as Record<string, unknown> };
}

// The local check's arguments, built from the intent so the two cannot
// differ. `optional` leaves the hash field out while there is no document
// yet (a first write that the intent sends without it).
export function checkArgs(
  hashField: string,
  doc: unknown,
  intent: Intent,
  optional = false,
): Record<string, unknown> {
  return {
    ...(doc || !optional ? { [hashField]: doc ?? undefined } : {}),
    ...intent.args,
  };
}

// The answers that a UI's `ui.json` declares (docs/architecture/generated-uis.md,
// "The answers"). `binds` says where each answer goes. `values` reads the
// host's inputs when a node asks. `?answers` in the address keeps every
// node's last answer in `transitAnswers` for the parity gate.
export function declaredGraph(
  declared: Declared,
  binds: Record<string, Binding>,
  values: Record<string, () => unknown>,
  frames: Record<string, FrameState>,
  onerror: (e: unknown) => void,
  inputs?: Record<string, InputState>,
  // The page's `$state` object, where a node's `into` puts its answer.
  page?: Record<string, unknown>,
): Request {
  const seen =
    typeof location !== "undefined" &&
    new URLSearchParams(location.search).has("answers")
      ? ((globalThis as { transitAnswers?: Record<string, unknown> })
          .transitAnswers ??= {})
      : null;
  return answerGraph(
    declare(
      declared,
      binds,
      {
        inputs: values,
        ask: (cap, op, args) =>
          (ask as (c: string, o: string, a: unknown) => Promise<unknown>)(
            cap,
            op,
            args,
          ),
        available: (cap) => available(cap as CapId),
        clock: (name) =>
          name === "TODAY"
            ? today()
            : name === "NOW_SECS"
              ? nowSecs()
              : previousDay(),
        record: seen ? (id, answer) => void (seen[id] = answer) : undefined,
        page,
      },
    ),
    frames,
    onerror,
    inputs,
  );
}

export type { Binding, Declared } from "./declared";

export { ReadFailed } from "./inputs";
export type {
  Answered,
  InputDeclaration,
  InputState,
  Inputs,
  Reader,
} from "./inputs";

// `states` is the same record that the host's answer graph reads.
export function inputGraph(
  declared: InputDeclaration[],
  readers: Record<string, Reader<any>>,
  states: Record<string, InputState>,
  request: Request,
): Inputs {
  return runInputs(declared, readers, {
    states,
    request,
    now: () => Date.now(),
    random: () => Math.random(),
    after: (ms, fn) => {
      const t = setTimeout(() => void fn(), ms);
      return () => clearTimeout(t);
    },
    isVisible: () => !document.hidden,
    onVisible: (fn) =>
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) void fn();
      }),
  });
}

export function inputLabel(state: InputState | undefined): string {
  return labelOf(state, clockLabelAt);
}

export function readHead(
  url: string,
  signal: AbortSignal,
  absent: number[] = [],
): Promise<Answered<string> | null> {
  return readHeadOf((init) => fetch(url, init), signal, absent);
}

// The device keeps the copy so a staff page boots offline.
export function readHeadKept(
  ui: string,
  url: string,
  signal: AbortSignal,
  absent: number[] = [],
): Promise<Answered<string> | null> {
  const key = `held/${ui}/${url}`;
  return readHeadKeptIn(
    {
      get: async () =>
        (await idbGet(key)) as { text: string; atMs: number } | undefined,
      set: (copy) => idbSet(key, copy),
    },
    () => readHead(url, signal, absent),
  );
}

async function fetchOrFail(
  url: string,
  signal: AbortSignal,
): Promise<Response> {
  try {
    return await fetch(url, { signal, cache: "no-cache" });
  } catch {
    throw new ReadFailed(signal.aborted ? "no answer in time" : "no answer");
  }
}

function failedOf(resp: Response): ReadFailed {
  return new ReadFailed(`HTTP ${resp.status}`, {
    retryAfterMs: retryAfterMs(resp.headers.get("Retry-After"), Date.now()),
  });
}

// The service worker (web/service-worker.js, written to dist/sw.js by the
// build) precaches a new build and leaves it waiting. The page
// decides when to apply it: a rider's or staff page at the next cold start
// or navigation, or when the person accepts it, and a display at its
// next poll while the server answers. A page never applies a build over
// unsaved device data.

let registration: ServiceWorkerRegistration | null = null;
let applying = false;
let movedOn = false;

// A build that waited for this navigation applies now, before anything on
// the page is unsaved.
export async function installApp(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  try {
    registration = await navigator.serviceWorker.register("sw.js");
  } catch {
    return;
  }
  // A blocked context resolves with no registration.
  if (!registration) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // The first install takes the page without a reload. Another tab's
    // apply leaves this page on the old build, ready to move on.
    if (applying) location.reload();
    else if (hadController) movedOn = true;
  });
  if (registration.waiting && navigator.serviceWorker.controller) applyBuild();
  // A document that another build wrote makes the page look for the
  // deployment's build now.
  onNewerBuild(() => void registration?.update().catch(() => {}));
  registration.addEventListener("updatefound", () => {
    const next = registration?.installing;
    next?.addEventListener("statechange", () => {
      if (next.state === "installed" && navigator.serviceWorker.controller)
        for (const f of readyHandlers) f();
    });
  });
  void readBuild();
}

const readyHandlers = new Set<() => void>();

export function onBuildReady(handler: () => void): void {
  readyHandlers.add(handler);
}

// Also asks the browser to look for a build, for the next poll.
export function buildWaiting(): boolean {
  if (!registration) return false;
  registration.update().catch(() => {});
  return (
    movedOn || (!!registration.waiting && !!navigator.serviceWorker.controller)
  );
}

export function applyBuild(): void {
  const waiting = registration?.waiting;
  if (waiting) {
    applying = true;
    waiting.postMessage({ type: "apply" });
  } else if (movedOn) {
    location.reload();
  }
}

async function readBuild(): Promise<void> {
  const controller = navigator.serviceWorker.controller;
  if (!controller) return;
  const channel = new MessageChannel();
  const build = await new Promise<string>((resolve) => {
    channel.port1.onmessage = (e) => resolve(String(e.data));
    controller.postMessage({ type: "build" }, [channel.port2]);
  });
  document.documentElement.dataset.build = build;
}

// The deployment's live feeds (live-feeds.json beside the page) are
// fetched directly, because the agency's feeds serve HTTPS with CORS.
// A dev config whose feeds send no CORS header names the dev server's relay
// as `proxy` (`-rt-proxy`, off by default).

export type LiveUrls = { trips: string; vehicles: string; alerts: string };

let feedProxy: string | null = null;

function fetchFeed(url: string, signal?: AbortSignal): Promise<Response> {
  return fetch(
    feedProxy ? `${feedProxy}?url=${encodeURIComponent(url)}` : url,
    { signal },
  );
}

// An oracle (docs/architecture/web.md, "External services") is asked on a
// person's action and never polled, so it is not an input.
export async function askOracle<T>(url: string): Promise<T | null> {
  try {
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(ORACLE_LIMIT_MS),
    });
    return resp.ok ? ((await resp.json()) as T) : null;
  } catch {
    return null;
  }
}

const ORACLE_LIMIT_MS = 10_000;

export async function readLiveFeeds(
  signal: AbortSignal,
): Promise<Answered<Partial<LiveUrls>> | null> {
  const resp = await fetchOrFail("live-feeds.json", signal);
  if (resp.status === 404) return null;
  if (!resp.ok) throw failedOf(resp);
  let config: Partial<LiveUrls> & { proxy?: string };
  try {
    config = (await resp.json()) as Partial<LiveUrls> & { proxy?: string };
  } catch {
    throw new ReadFailed("live-feeds.json is not JSON");
  }
  feedProxy =
    typeof config.proxy === "string" && config.proxy ? config.proxy : null;
  const urls: Partial<LiveUrls> = {};
  for (const k of ["trips", "vehicles", "alerts"] as const)
    if (typeof config[k] === "string") urls[k] = config[k];
  return { value: urls, key: JSON.stringify(urls) };
}

export async function readFeed(
  url: string,
  signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  let resp: Response;
  try {
    resp = await fetchFeed(url, signal);
  } catch {
    throw new ReadFailed(signal.aborted ? "no answer in time" : "no answer");
  }
  if (!resp.ok) throw failedOf(resp);
  return new Uint8Array(await resp.arrayBuffer());
}

/// A feed that does not answer drops its snapshot, so answers read the schedule and say so. A stale prediction never shows as live.
export function liveFeedReader(
  urlOf: () => string | undefined,
  hold: (snapshot: Doc | null) => void,
): Reader<Doc> {
  return {
    read: async ({ signal }) => {
      const url = urlOf();
      if (!url || !(await available("rt"))) return null;
      const snapshot = new Doc("rt", { bytes: await readFeed(url, signal) });
      const { hash } = await load("rt", snapshot);
      return { value: snapshot, key: hash };
    },
    adopt: hold,
  };
}

// The live feeds' latest snapshots, one slot for each feed in LIVE_FEEDS.
export type LiveSnapshots = Record<(typeof LIVE_FEEDS)[number], Doc | null>;

export function emptySnapshots(): LiveSnapshots {
  return { trips: null, vehicles: null, alerts: null };
}

export type ServedNetwork = {
  network: Doc<Network>;
  boundary: Doc<Boundary>;
  pin: string;
};

export async function readServedNetwork(
  readers: CapId[],
  {
    manifest,
    held,
    signal,
  }: {
    manifest: DeploymentManifest;
    held: ServedNetwork | null;
    signal: AbortSignal;
  },
): Promise<{ value: ServedNetwork; key: string } | null> {
  const pin = await servedNetworkPin(today(), { manifest, signal });
  if (!pin) return null;
  if (held?.pin === pin) return { value: held, key: pin };
  const found = await servedNetwork(today(), readers, { manifest, signal });
  if (!found) return null;
  // A deployment that names its GTFS URL: the zip's zone.
  setAgencyZone(found.timezone);
  // The pin of an imported zip is the network the page now holds.
  const now = (await servedNetworkPin(today(), { manifest, signal })) ?? pin;
  return {
    value: { network: found.network, boundary: found.boundary, pin: now },
    key: now,
  };
}

export async function feedNameOf(
  network: Doc<Network> | null,
): Promise<string> {
  if (!network) return "";
  const about = (await available("directory"))
    ? await ask("directory", "about", { network_hash: network }).catch(
        () => null,
      )
    : null;
  return about?.name || network.value?.name || "the agency's network";
}

export const NO_NETWORK =
  "The network capability is unavailable — a GTFS zip cannot be imported without it.";

/// A GTFS zip that a person loads by hand. This is the only time that the page assembles the network module. Null when it did not assemble.
export async function importZip(
  bytes: Uint8Array,
): Promise<{ network: Doc<Network>; boundary: Doc<Boundary>; pin: string } | null> {
  if (!(await available("network"))) return null;
  const imported = await ask("network", "import", {
    feed_hash: new Doc("feed", { bytes }),
  });
  setAgencyZone(imported.timezone);
  return {
    network: produced(
      "network",
      imported.network,
      "network",
      imported.network_hash,
    ),
    boundary: new Doc<Boundary>("boundary", { value: imported.boundary }),
    pin: `zip:${imported.network_hash}`,
  };
}

export type Imported = NonNullable<Awaited<ReturnType<typeof importZip>>>;

/// A rider page's load of a GTFS zip by hand. `ui` is the page's busy flag and status line.
export function zipLoader(
  ui: { busy: boolean; status: string },
  fail: (e: unknown) => void,
  take: (got: Imported) => Promise<void>,
): (bytes: Uint8Array, label: string) => Promise<void> {
  return async (bytes, label) => {
    ui.busy = true;
    ui.status = `Loading ${label}…`;
    try {
      const got = await importZip(bytes);
      if (!got) {
        ui.status = NO_NETWORK;
        return;
      }
      ui.status = "";
      await take(got);
    } catch (e) {
      fail(e);
    } finally {
      ui.busy = false;
    }
  };
}

/// A rider page's status while it has no network: `own` is the page's status, and `retrying` names what tries again ("This page").
export function networkStatus(
  own: string,
  state: InputState | undefined,
  held: boolean,
  retrying: string,
): string {
  if (own) return own;
  if (!state || state.kind === "reading")
    return held ? "" : "Loading the agency's network…";
  if (state.kind === "none" && !held)
    return "This server publishes no network — load the agency's GTFS zip to begin.";
  if (state.kind === "failed" && !state.held && !held)
    return `${inputLabel(state)} ${retrying} will try again.`;
  return "";
}

// A host's reads are its declared inputs, so this only ticks.
export function clockEvery(ms: number, tick: () => void): void {
  whileVisible(ms, tick);
}

export function messageOf(e: unknown): string {
  return (e as Error)?.message ?? String(e);
}

// The state that a page's host writes. A page's `$state` object has these.
export function followHash(
  writing: () => boolean,
  readHash: () => string[],
  request: (...names: string[]) => Promise<unknown>,
): void {
  if (writing()) return;
  const changed = readHash();
  if (changed.length) void request(...changed);
}

export type PageState = {
  status: string;
  alert: boolean;
  busy: boolean;
  frames: Record<string, FrameState>;
  inputs: Record<string, InputState>;
};

// A host's actions over its own page state. `page` is the host's `$state`
// object, so each write reaches the page's reactive state.
export function pageActions(page: PageState) {
  function say(text: string, alert = false): void {
    page.status = text;
    page.alert = alert;
  }

  /// A throw becomes the frame's failure and clears what it shows. The next answer clears the failure.
  /// An action's failure belongs to its frame. The next answer clears it.
  /// The next answer clears an action's failure.
  async function act(
    frame: string,
    clear: () => void,
    run: () => Promise<void>,
  ): Promise<void> {
    try {
      await run();
      delete page.frames[frame];
    } catch (e) {
      clear();
      page.frames[frame] = { kind: "failed", message: messageOf(e) };
      console.error(frame, e);
    }
  }

  /// Ops run on this thread, so the status paints a frame before a real-size feed's work starts.
  async function step<T>(
    label: string,
    run: () => Promise<T>,
  ): Promise<T | undefined> {
    page.busy = true;
    say(label);
    await new Promise((r) => setTimeout(r, 20));
    try {
      return await run();
    } catch (e) {
      say(`Error: ${messageOf(e)}`, true);
      console.error(e);
      return undefined;
    } finally {
      page.busy = false;
    }
  }

  function offline(): boolean {
    const m = page.inputs.manifest;
    return (
      m?.kind === "failed" ||
      (m?.kind === "answered" && m.why === "the server is not answering")
    );
  }

  function asOf(): string {
    const m = page.inputs.manifest;
    if (
      !offline() ||
      !m ||
      (m.kind !== "answered" && m.kind !== "failed") ||
      m.asOfMs == null
    )
      return "";
    return clockLabelAt(m.asOfMs);
  }

  return { say, act, step, offline, asOf };
}

// The live feeds that a board reads, in the order a board reads them.
export const LIVE_FEEDS = ["trips", "vehicles", "alerts"] as const;

// The latest answer's time among the live feeds, as a clock label. "" when none answered.
export function liveAtOf(inputs: Record<string, InputState>): string {
  const at = Math.max(
    0,
    ...LIVE_FEEDS.map((k) => inputs[k]).map((s) =>
      s?.kind === "answered" ? s.atMs : 0,
    ),
  );
  return at ? clockLabelAt(at) : "";
}

// The failed live feeds, each with its message. "" when every feed answers.
export function liveErrorOf(inputs: Record<string, InputState>): string {
  return LIVE_FEEDS.map((k) => inputs[k])
    .filter(
      (s): s is Extract<InputState, { kind: "failed" }> => s?.kind === "failed",
    )
    .map((s) => `${s.input}: ${s.message}`)
    .join("; ");
}

// Read again only when the pin moved.
export function loggedReader(
  manifestOf: () => DeploymentManifest | null,
  kind: string,
  adopt: (doc: Doc | null) => void | Promise<void>,
): Reader<Doc> {
  return {
    read: async ({ signal, held }) => {
      const manifest = manifestOf();
      if (!manifest) throw new Error("the deployment's manifest is not read");
      const pin = manifest[`${kind}_hash`];
      if (typeof pin !== "string") return null;
      if (held?.pin === pin) return { value: held, key: pin };
      const doc = await served(kind, { manifest, signal });
      return doc ? { value: doc, key: pin } : null;
    },
    adopt,
  };
}
