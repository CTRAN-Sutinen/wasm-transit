// The only file of this UI that asks the bus. The rules and the failure table are in
// docs/architecture/generated-uis/disruptions.md.

import {
  ask,
  assemble,
  keep,
  produced,
  readManifest,
  served,
  servedNetwork,
  servedNetworkPin,
  Doc,
  type DeploymentManifest,
} from "../../engine";
import {
  declaredGraph,
  applyBuild,
  buildWaiting,
  onBuildReady,
  clockEvery,
  clockLabel,
  clockLabelAt,
  inputGraph,
  liveFeedReader,
  inputLabel,
  installApp,
  readHeadKept,
  readLiveFeeds,
  reason,
  setAgencyZone,
  today,
  type Declared,
  type FrameState,
  type InputDeclaration,
  type InputState,
  type LiveUrls,
  type Reader,
} from "../kit";
import descriptor from "./ui.json";
import { resumeSignIn } from "../../signin.svelte";
import {
  discardWrite,
  heldReason,
  openOutbox,
  outbox,
  queueWrite,
  retryWrite,
  sendWaiting,
  setKindLogs,
  type Outcome,
} from "../../outbox.svelte";
import type { AlertFlag } from "../../types/AlertFlag";
import type { AlertGap } from "../../types/AlertGap";
import type { AlertList } from "../../types/AlertList";
import type { AlertRefusal } from "../../types/AlertRefusal";
import type { EntityReach } from "../../types/cap_board/EntityReach";
import type { Reach } from "../../types/Reach";
import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
import type { NoteRefusal } from "../../types/NoteRefusal";
import type { NoteTarget } from "../../types/NoteTarget";
import type { ServiceAlert } from "../../types/ServiceAlert";
import type { StopBoard } from "../../types/StopBoard";
import type { TemplateRow } from "../../types/TemplateRow";
import type { Unfilled } from "../../types/Unfilled";
import type { AlertSource } from "../../types/AlertSource";
import type { Boundary } from "../../types/Boundary";
import type { Coord } from "../../types/Coord";
import type { Disruption } from "../../types/Disruption";
import type { DirectoryStop } from "../../types/cap_directory/DirectoryStop";
import type { EditDocument } from "../../types/EditDocument";
import type { EntityRow } from "../../types/EntityRow";
import type { LateTrip } from "../../types/LateTrip";
import type { LiveDay } from "../../types/LiveDay";
import type { Network } from "../../types/Network";
import type { NoteRow } from "../../types/NoteRow";
import type { Today } from "../../types/Today";
import type { TripStopView } from "../../types/TripStopView";

assemble("disruptions");

export type View = "status" | "alerts" | "dispatch";
const VIEWS: View[] = ["status", "alerts", "dispatch"];

// `startsNow` stamps the start when the alert is saved, so riders are told
// from that moment.
export type AlertForm = {
  id: string;
  fresh: boolean;
  alert: ServiceAlert;
  template: string;
  unfilled: Unfilled[];
  startsNow: boolean;
};

// The inputs' intervals are in ui.json.
const POLL_MS = 30_000;
const FOUND = 8;

export type Pick = { kind: "route" | "stop"; id: string; label: string };

export const dz = $state({
  status: "",
  alert: false,
  date: "",
  clock: "",
  zone: undefined as string | undefined,
  view: "status" as View,
  query: "",
  found: null as { routes: EntityRow[]; stops: DirectoryStop[] } | null,
  pick: null as Pick | null,
  // `status_` is the day narrowed by the pick, and `day` is whole for the
  // map and Dispatch.
  status_: null as Today | null,
  day: null as Today | null,
  live: null as LiveDay | null,
  late: [] as LateTrip[],
  notes: [] as NoteRow[],
  open: null as AlertSource | null,
  // Null while the day does not hold it, such as a cancel that the feed
  // dropped.
  openItem: null as Disruption | null,
  openRoute: "",
  openNotes: [] as NoteRow[],
  openStops: [] as TripStopView[],
  openPath: [] as Coord[],
  bus: null as { lat: number; lon: number } | null,
  // The host's clock in Unix seconds, as of the last poll.
  now: 0,
  alerts: null as AlertList | null,
  gaps: [] as AlertGap[],
  templates: [] as TemplateRow[],
  routes: [] as DirectoryRoute[],
  form: null as AlertForm | null,
  formStops: [] as { stop_id: string; name: string }[],
  reach: null as { entities: EntityReach[]; reach: Reach } | null,
  allStops: [] as DirectoryStop[],
  previewOpen: false,
  refusals: [] as AlertRefusal[],
  flags: [] as AlertFlag[],
  previewStop: null as { id: string; name: string } | null,
  previewQuery: "",
  previewFound: null as { routes: EntityRow[]; stops: DirectoryStop[] } | null,
  preview: null as StopBoard | null,
  // True while what Publish needs is missing from the form.
  previewWaits: false,
  previewFeed: "",
  busy: false,
  writeError: "",
  noteRefusals: [] as NoteRefusal[],
  updateReady: false,
  frames: {} as Record<string, FrameState>,
  inputs: {} as Record<string, InputState>,
});

// A write names these seqs, so the server checks it against the records it
// changes and each reference it adds against what the page read
// (D-233).
let logSeqs: Record<string, number> = {};
let kindLogs: Record<string, string> = {};
const logOf = (kind: string, otherwise: string) => kindLogs[kind] ?? otherwise;

let network: Doc<Network> | null = null;
let boundary: Doc<Boundary> | null = null;
let edits: Doc<EditDocument> | null = null;
let stops: Doc | null = null;
let alerts: Doc | null = null;
let notes: Doc | null = null;
let templates: Doc | null = null;
let live: Doc<LiveDay> | null = null;
const snapshots = {
  trips: null as Doc | null,
  vehicles: null as Doc | null,
  alerts: null as Doc | null,
};
let urls: Partial<LiveUrls> = {};

function say(text: string, alert = false): void {
  dz.status = text;
  dz.alert = alert;
}

function message(e: unknown): string {
  return (e as Error)?.message ?? String(e);
}

function nowUnix(): number {
  return Math.floor(Date.now() / 1000);
}

function documents() {
  return {
    network_hash: network!,
    edits_hash: edits ?? undefined,
    live_hash: live ?? undefined,
    stops_hash: stops ?? undefined,
    alerts_hash: alerts ?? undefined,
    notes_hash: notes ?? undefined,
    date: dz.date,
    now: dz.now,
  };
}

// The graph's inputs are "network", "docs" (the edit document, the stops,
// the alerts, the notes), "snapshot" (the decoded live feeds), "clock",
// "view", "query", "pick", and "open".
let foundRoutes: EntityRow[] = [];

const request = declaredGraph(
  descriptor.answers as Declared,
  {
    rt_live: {
      clear: () => ((live = null), (dz.live = null)),
      apply: (a) => {
        if (!a.live) throw new Error("the live answer carries no document");
        live = produced("live", a.live, "rt", a.live_hash);
        dz.live = a.live;
      },
    },
    today: {
      clear: () => (dz.day = null),
      apply: (a) => {
        const { op: _, ...today } = a;
        dz.day = today;
        hold();
      },
    },
    selection_open: { run: async () => hold() },
    status_today: {
      visible: () => dz.view === "status",
      clear: () => (dz.status_ = null),
      apply: (a) => {
        const { op: _, ...today } = a;
        dz.status_ = today;
      },
    },
    late: {
      visible: () => dz.view === "dispatch",
      clear: () => (dz.late = []),
      apply: (a) => void (dz.late = a.trips),
    },
    notes_between: {
      visible: () => dz.view === "dispatch",
      clear: () => (dz.notes = []),
      apply: (a) => void (dz.notes = a.notes),
    },
    // The two answers land together, so the list never shows one query's routes with another's stops.
    found_routes: {
      clear: () => (dz.found = null),
      apply: (a) => void (foundRoutes = a.rows.slice(0, FOUND)),
    },
    found_stops: {
      clear: () => (dz.found = null),
      apply: (a) => void (dz.found = { routes: foundRoutes, stops: a.stops }),
    },
    open_notes: {
      clear: () => (dz.openNotes = []),
      apply: (a) => void (dz.openNotes = a.notes),
    },
    open_stops: {
      clear: () => (dz.openStops = []),
      apply: (a) => void (dz.openStops = a.stops),
    },
    open_path: {
      clear: () => (dz.openPath = []),
      apply: (a) => void (dz.openPath = a.path),
    },
    preview_found: {
      clear: () => (dz.previewFound = null),
      apply: (a) => void (dz.previewFound = { routes: [], stops: a.stops }),
    },
    routes: {
      clear: () => (dz.routes = []),
      apply: (a) => void (dz.routes = a.routes),
    },
    alerts_list: {
      visible: () => dz.view === "alerts",
      clear: () => (dz.alerts = null),
      apply: (a) => {
        const { op: _, ...list } = a;
        dz.alerts = list;
      },
    },
    gaps: {
      visible: () => dz.view === "alerts",
      clear: () => (dz.gaps = []),
      apply: (a) => void (dz.gaps = a.gaps),
    },
    alert_templates: {
      clear: () => (dz.templates = []),
      apply: (a) => void (dz.templates = a.templates),
    },
    form_stops: {
      clear: () => (dz.formStops = []),
      apply: (a) => void (dz.formStops = a.stops),
    },
    form_put: {
      clear: () => ((dz.refusals = []), (dz.flags = [])),
      apply: (a) => void (dz.refusals = a.refusals),
    },
    form_flags: {
      starved: () => (dz.flags = []),
      apply: (a) => void (dz.flags = a.flags),
    },
    all_stops: {
      visible: () => !!dz.form,
      clear: () => (dz.allStops = []),
      apply: (a) => void (dz.allStops = a.stops),
    },
    reach: {
      clear: () => (dz.reach = null),
      apply: (a) => {
        const { op: _, ...reach } = a;
        dz.reach = reach;
      },
    },
    preview_put: {
      visible: () => dz.previewOpen,
      clear: () => ((dz.preview = null), (dz.previewFeed = "")),
      apply: (a) => void (dz.previewWaits = !a.alerts),
    },
    preview_feed: {
      visible: () => dz.previewOpen,
      starved: () => ((dz.preview = null), (dz.previewFeed = "")),
      apply: (a) => void (dz.previewFeed = a.feed_b64),
    },
    preview_live: {
      visible: () => dz.previewOpen,
      starved: () => (dz.preview = null),
      apply: (a) => {
        if (!a.live) throw new Error("the live answer carries no document");
      },
    },
    preview_board: {
      visible: () => dz.previewOpen,
      starved: () => (dz.preview = null),
      apply: (a) => void (dz.preview = a.board),
    },
  },
  {
    network: () => network,
    boundary: () => boundary,
    edits: () => edits,
    stops: () => stops,
    alerts: () => alerts,
    notes: () => notes,
    templates: () => templates,
    live: () => live,
    trips: () => snapshots.trips,
    vehicles: () => snapshots.vehicles,
    feedAlerts: () => snapshots.alerts,
    tripsOrVehicles: () =>
      snapshots.trips || snapshots.vehicles ? true : null,
    date: () => dz.date,
    now: () => dz.now,
    dayFrom: () => (dz.date ? dayBounds(dz.date)[0] : null),
    dayTo: () => (dz.date ? dayBounds(dz.date)[1] : null),
    queryText: () => dz.query.trim() || null,
    pickRoute: () => (dz.pick?.kind === "route" ? dz.pick.id : null),
    pickStop: () => (dz.pick?.kind === "stop" ? dz.pick.id : null),
    open: () => dz.open,
    openTrip: () => {
      const d = dz.openItem;
      return d?.trip && d.start_secs != null
        ? { trip: d.trip, start_secs: d.start_secs }
        : null;
    },
    previewText: () => dz.previewQuery.trim() || null,
    formId: () => dz.form?.id ?? null,
    formAlert: () => (dz.form ? stamped(dz.form) : null),
    formStopIds: () => {
      const ids = [
        ...new Set(
          (dz.form?.alert.informed ?? [])
            .map((e) => e.stop)
            .filter((x): x is string => !!x),
        ),
      ];
      return ids.length ? ids : null;
    },
    previewAlert: () =>
      dz.form ? { ...stamped(dz.form), status: "published" } : null,
    previewStop: () => dz.previewStop,
    allStopsMissing: () => (dz.allStops.length ? null : true),
  },
  dz.frames,
  (e) => say(`Error: ${message(e)}`, true),
  dz.inputs,
);

// A closed stop is listed on each route that serves it, so this takes the
// first disruption with the open source.
function hold(): void {
  dz.openItem = null;
  dz.openRoute = "";
  if (!dz.open || !dz.day) return;
  const key = JSON.stringify(dz.open);
  for (const r of dz.day.routes)
    for (const d of r.disruptions)
      if (JSON.stringify(d.source) === key) {
        dz.openItem = d;
        dz.openRoute = d.from === "stops" ? "" : r.name;
        return;
      }
}

function dayBounds(date: string): [number, number] {
  const at = (d: string) => {
    const guess = Date.parse(`${d}T00:00:00Z`);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: dz.zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(new Date(guess));
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const seen = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
    );
    return Math.floor((guess - (seen - guess)) / 1000);
  };
  const next = new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);
  return [at(date), at(next)];
}

let writing = false;

function writeHash(replace = false): void {
  const q = new URLSearchParams();
  if (dz.view !== "status") q.set("view", dz.view);
  if (dz.pick) q.set(dz.pick.kind, dz.pick.id);
  if (dz.pick) q.set("label", dz.pick.label);
  if (dz.open) q.set("open", JSON.stringify(dz.open));
  const text = q.toString();
  const next = text ? `#${text}` : location.pathname + location.search;
  if (location.hash === (text ? next : "")) return;
  writing = true;
  if (replace) history.replaceState(null, "", next);
  else history.pushState(null, "", next);
  writing = false;
}

function readHash(): string[] {
  const q = new URLSearchParams(location.hash.slice(1));
  const changed: string[] = [];
  const view = (q.get("view") ?? "status") as View;
  if ((VIEWS.includes(view) ? view : "status") !== dz.view)
    ((dz.view = VIEWS.includes(view) ? view : "status"), changed.push("view"));
  const route = q.get("route");
  const stop = q.get("stop");
  const pick: Pick | null = route
    ? { kind: "route", id: route, label: q.get("label") ?? route }
    : stop
      ? { kind: "stop", id: stop, label: q.get("label") ?? stop }
      : null;
  if (JSON.stringify(pick) !== JSON.stringify(dz.pick))
    ((dz.pick = pick), changed.push("pick"));
  let open: AlertSource | null = null;
  try {
    open = q.get("open") ? (JSON.parse(q.get("open")!) as AlertSource) : null;
  } catch {
    open = null;
  }
  if (JSON.stringify(open) !== JSON.stringify(dz.open))
    ((dz.open = open), changed.push("open"));
  return changed;
}

function followHash(): void {
  if (writing) return;
  const changed = readHash();
  if (changed.length) void request(...changed);
}
addEventListener("hashchange", followHash);
addEventListener("popstate", followHash);

type Served = { network: Doc<Network>; boundary: Doc<Boundary>; pin: string };
type Manifest = DeploymentManifest & {
  log_seqs?: Record<string, number>;
  logs?: Record<string, number>;
  kind_logs?: Record<string, string>;
};

// The network's pin is checked in the first of these that assembles.
const NETWORK_READERS = ["disruptions", "rt", "directory", "runcut"] as const;

let manifest: Manifest | null = null;

function release(): Promise<void> {
  return keep([
    network,
    boundary,
    edits,
    stops,
    alerts,
    notes,
    templates,
    live,
    snapshots.trips,
    snapshots.vehicles,
    snapshots.alerts,
  ]);
}

// Read again only when the pin moved.
function logged(kind: string, adopt: (doc: Doc | null) => void): Reader<Doc> {
  return {
    read: async ({ signal, held }) => {
      if (!manifest) throw new Error("the deployment's manifest is not read");
      const pin = manifest[`${kind}_hash`];
      if (typeof pin !== "string") return null;
      if (held?.pin === pin) return { value: held, key: pin };
      const doc = await served(kind, { manifest, signal });
      return doc ? { value: doc, key: pin } : null;
    },
    adopt: async (doc) => {
      adopt(doc);
      await release();
    },
  };
}

// A feed that does not answer drops its snapshot, so the page shows the
// schedule's day and never a stale bus as live.

const readers: Record<string, Reader<any>> = {
  manifest: {
    read: async ({ signal }) => {
      const read = await readManifest(signal);
      return {
        value: read.manifest,
        key: JSON.stringify(read.manifest),
        asOfMs: read.asOfMs ?? undefined,
        why: read.why ?? undefined,
      };
    },
    adopt: (m: Manifest | null) => {
      manifest = m;
      logSeqs = m?.logs ?? m?.log_seqs ?? {};
      kindLogs = m?.kind_logs ?? {};
      setKindLogs(m?.kind_logs);
      setAgencyZone(m?.timezone);
      // The first tick ran before the first read, so a new zone reaches the
      // clock now and not at the next tick.
      const moved = m?.timezone != null && m.timezone !== dz.zone;
      dz.zone = m?.timezone;
      if (moved) tickClock();
    },
  },
  "live-feeds": {
    read: ({ signal }) => readLiveFeeds(signal),
    adopt: (u: Partial<LiveUrls> | null) => void (urls = u ?? {}),
  },
  network: {
    // Only a moved pin reads the network again.
    read: async ({
      signal,
      held,
    }: {
      signal: AbortSignal;
      held: Served | null;
    }) => {
      if (!manifest) throw new Error("the deployment's manifest is not read");
      const pin = await servedNetworkPin(today(), { manifest, signal });
      if (!pin) return null;
      if (held?.pin === pin) return { value: held, key: pin };
      const got = await servedNetwork(today(), [...NETWORK_READERS], {
        manifest,
        signal,
      });
      if (!got) return null;
      return {
        value: { network: got.network, boundary: got.boundary, pin },
        key: pin,
      };
    },
    adopt: async (got: Served | null) => {
      network = got?.network ?? null;
      boundary = got?.boundary ?? null;
      await release();
    },
  },
  edits: {
    // Kept on the device, so the page boots offline on it.
    read: async ({ signal }) => {
      if (!network) return null;
      const got = await readHeadKept("disruptions", "edits", signal);
      if (!got) return null;
      let document: EditDocument;
      try {
        document = JSON.parse(got.value) as EditDocument;
      } catch {
        throw new Error("the edit document is not JSON");
      }
      return {
        ...got,
        value: { document, over: network },
        key: `${network.pin}:${got.key}`,
      };
    },
    adopt: async (
      got: { document: EditDocument; over: Doc<Network> } | null,
    ) => {
      edits =
        got && got.document?.records?.length > 0
          ? new Doc("edits", { value: got.document }, { over: got.over })
          : null;
      await release();
    },
  },
  stops: logged("stops", (doc) => (stops = doc)),
  service_alerts: logged("service_alerts", (doc) => (alerts = doc)),
  notes: logged("notes", (doc) => (notes = doc)),
  alert_templates: logged("alert_templates", (doc) => (templates = doc)),
  trips: liveFeedReader(
    () => urls.trips,
    (snapshot) => void (snapshots.trips = snapshot),
  ),
  vehicles: liveFeedReader(
    () => urls.vehicles,
    (snapshot) => void (snapshots.vehicles = snapshot),
  ),
  alerts: liveFeedReader(
    () => urls.alerts,
    (snapshot) => void (snapshots.alerts = snapshot),
  ),
};

const inputs = inputGraph(
  descriptor.inputs as InputDeclaration[],
  readers,
  dz.inputs,
  request,
);

const WRITTEN = [
  "manifest",
  "edits",
  "stops",
  "service_alerts",
  "notes",
  "alert_templates",
];

export function label(input: string): string {
  return inputLabel(dz.inputs[input]);
}

export function status(): string {
  if (dz.status) return dz.status;
  const state = dz.inputs.network;
  if (!state || state.kind === "reading")
    return network ? "" : "Reading the network…";
  if (state.kind === "none" && !network)
    return "The deployment publishes no network.";
  if (state.kind === "failed" && !state.held && !network)
    return inputLabel(state);
  return "";
}

export function offline(): boolean {
  const m = dz.inputs.manifest;
  return (
    m?.kind === "failed" ||
    (m?.kind === "answered" && m.why === "the server is not answering")
  );
}

export function asOf(): string {
  const m = dz.inputs.manifest;
  if (
    !offline() ||
    !m ||
    (m.kind !== "answered" && m.kind !== "failed") ||
    m.asOfMs == null
  )
    return "";
  return clockLabelAt(m.asOfMs);
}

const FEEDS = ["trips", "vehicles", "alerts"] as const;

export function liveAt(): string {
  const at = Math.max(
    0,
    ...FEEDS.map((k) => dz.inputs[k]).map((s) =>
      s?.kind === "answered" ? s.atMs : 0,
    ),
  );
  return at ? clockLabelAt(at) : "";
}

export function liveError(): string {
  return FEEDS.map((k) => dz.inputs[k])
    .filter(
      (s): s is Extract<InputState, { kind: "failed" }> => s?.kind === "failed",
    )
    .map((s) => `${s.input}: ${s.message}`)
    .join("; ");
}

export async function boot(): Promise<void> {
  void installApp();
  onBuildReady(() => (dz.updateReady = true));
  await resumeSignIn();
  await openOutbox("disruptions", () => void afterWrite());
  tickClock();
  readHash();
  try {
    await inputs.start();
    writeHash(true);
    await request(
      "clock",
      "view",
      "query",
      "pick",
      "open",
      "form",
      "preview-stop",
    );
  } catch (e) {
    say(`Error: ${message(e)}`, true);
  }
  clockEvery(POLL_MS, () => {
    tickClock();
    void sendFollowing();
    dz.updateReady = buildWaiting();
    void request("clock");
  });
}

// A write that waits reads the manifest first, so one that waited through
// a move of a log's boundary goes to the log that holds its kind now.
async function sendFollowing(): Promise<void> {
  if (outbox.waiting > 0) await inputs.read("manifest").catch(() => {});
  await sendWaiting();
}

function tickClock(): void {
  dz.date = today();
  dz.clock = clockLabel();
  dz.now = nowUnix();
}

export function setView(view: View): Promise<void> {
  dz.view = view;
  writeHash();
  return request("view");
}

export function setQuery(text: string): Promise<void> {
  dz.query = text;
  return request("query");
}

export function setPick(pick: Pick | null): Promise<void> {
  dz.pick = pick;
  dz.query = "";
  dz.found = null;
  writeHash();
  return request("pick");
}

export function openDisruption(source: AlertSource | null): Promise<void> {
  dz.open = source;
  dz.bus = null;
  writeHash();
  return request("open");
}

export function showBus(at: { lat: number; lon: number }): void {
  dz.bus = at;
}

export async function newAlert(
  source: AlertSource | null = null,
): Promise<void> {
  if (!network) return;
  const start = await ask("disruptions", "start_alert", {
    ...documents(),
    source: source ?? undefined,
  });
  return openForm(
    {
      id: newId("alert"),
      fresh: true,
      alert: start.alert,
      template: "",
      unfilled: [],
      startsNow: true,
    },
    start.preview_stop ?? null,
  );
}

export function startAlertFor(source: AlertSource): Promise<void> {
  return newAlert(source);
}

export function editAlert(id: string, alert: ServiceAlert): Promise<void> {
  return openForm(
    {
      id,
      fresh: false,
      alert: $state.snapshot(alert) as ServiceAlert,
      template: "",
      unfilled: [],
      startsNow: false,
    },
    null,
  );
}

async function openForm(form: AlertForm, stop: string | null): Promise<void> {
  dz.form = form;
  dz.writeError = "";
  dz.refusals = [];
  dz.open = null;
  dz.view = "alerts";
  writeHash();
  const first = stop ?? form.alert.informed.find((e) => e.stop)?.stop ?? null;
  dz.previewStop = null;
  if (first && network) {
    const [s] = (
      await ask("directory", "stops_by_ids", {
        network_hash: network,
        ids: [first],
      })
    ).stops;
    dz.previewStop = s ? { id: s.stop_id, name: s.name } : null;
  }
  await request("form", "preview-stop", "view", "open");
}

function stamped(form: AlertForm): ServiceAlert {
  if (!form.startsNow) return form.alert;
  const [first, ...rest] = form.alert.communication ?? [
    { start: null, end: null },
  ];
  return {
    ...form.alert,
    communication: [{ ...first, start: dz.now }, ...rest],
  };
}

export function setStartsNow(on: boolean): Promise<void> {
  if (!dz.form) return Promise.resolve();
  dz.form = on
    ? { ...dz.form, startsNow: true }
    : {
        ...dz.form,
        startsNow: false,
        alert: stamped({ ...dz.form, startsNow: true }),
      };
  return request("form");
}

export function openPreview(open: boolean): Promise<void> {
  dz.previewOpen = open;
  return request("preview-open");
}

export function addStop(stop: string): Promise<void> {
  if (!dz.form) return Promise.resolve();
  return changeAlert({
    ...dz.form.alert,
    informed: [...dz.form.alert.informed, { stop }],
  });
}

export function closeForm(): Promise<void> {
  dz.previewOpen = false;
  dz.form = null;
  dz.writeError = "";
  return request("form");
}

export async function changeAlert(alert: ServiceAlert): Promise<void> {
  if (!dz.form) return;
  dz.form = { ...dz.form, alert };
  const stop = dz.previewStop ? null : alert.informed.find((e) => e.stop)?.stop;
  if (stop && network) {
    const [s] = (
      await ask("directory", "stops_by_ids", {
        network_hash: network,
        ids: [stop],
      })
    ).stops;
    if (s) dz.previewStop = { id: s.stop_id, name: s.name };
    return request("form", "preview-stop");
  }
  return request("form");
}

export function setPreviewStop(
  stop: { id: string; name: string } | null,
): Promise<void> {
  dz.previewStop = stop;
  dz.previewQuery = "";
  dz.previewFound = null;
  return request("preview-stop", "preview-query");
}

export function setPreviewQuery(text: string): Promise<void> {
  dz.previewQuery = text;
  return request("preview-query");
}

export async function fillTemplate(template: string): Promise<void> {
  const form = dz.form;
  if (!form || !network || !templates) return;
  const period = form.alert.communication?.[0];
  const dateOf = (unix: number | null | undefined) =>
    unix == null ? undefined : zonedDate(unix);
  const { filled } = await ask("alerts", "fill", {
    templates_hash: templates,
    template,
    network_hash: network,
    input: {
      informed: form.alert.informed,
      start_date: dateOf(period?.start),
      end_date: dateOf(period?.end),
    },
  });
  dz.form = {
    ...form,
    template,
    unfilled: filled.unfilled,
    alert: {
      ...form.alert,
      cause: filled.cause,
      effect: filled.effect,
      severity: filled.severity,
      header: filled.header,
      description: filled.description,
      url: filled.url,
    },
  };
  await request("form");
}

// Alerts `put` checks the alert here first, then the write goes as its
// intent (POST /logs/alerts). Returns true when the write was kept, sent or
// waiting on the device.
export function saveAlert(publish: boolean): Promise<boolean> {
  const form = dz.form;
  if (!form) return Promise.resolve(false);
  const alert: ServiceAlert = {
    ...stamped(form),
    status: publish ? "published" : "draft",
  };
  const label = `${publish ? "Publish" : "Draft"} alert: ${alert.header?.[0]?.text ?? form.id}`;
  return writeAlerts(
    publish ? "Published." : "Saved as a draft.",
    label,
    { cap: "alerts", op: "put", args: { id: form.id, alert } },
    () =>
      ask("alerts", "put", {
        alerts_hash: alerts ?? undefined,
        id: form.id,
        alert,
      }),
  );
}

// The time is the person's act, so it travels in the write's arguments.
export function endAlert(id: string): Promise<boolean> {
  if (!alerts) return Promise.resolve(false);
  const doc = alerts;
  const at = nowUnix();
  // A period holds through its end second, so the list is read once that
  // second has passed.
  return writeAlerts(
    "Ended.",
    `End alert ${id}`,
    { cap: "alerts", op: "end", args: { id, at } },
    () => ask("alerts", "end", { alerts_hash: doc, id, at }),
    at + 1,
  );
}

async function writeAlerts(
  done: string,
  label: string,
  op: { cap: string; op: string; args: unknown },
  check: () => Promise<{ refusals: AlertRefusal[]; alerts: unknown | null }>,
  readAt = 0,
): Promise<boolean> {
  dz.busy = true;
  dz.writeError = "";
  try {
    const answer = await check();
    if (answer.refusals.length || !answer.alerts) {
      dz.refusals = answer.refusals;
      dz.writeError = "Not saved";
      return false;
    }
    const log = logOf("service_alerts", "alerts");
    const outcome = await queueWrite({
      log,
      kind: "service_alerts",
      ops: [op],
      readSeq: logSeqs[log],
      readSeqs: logSeqs,
      label,
    });
    if (!(await settled(outcome, "alerts"))) return false;
    dz.form = null;
    dz.now = Math.max(nowUnix(), readAt);
    say(outcome.state === "sent" ? done : waitingText());
    if (outcome.state === "sent") await afterWrite();
    await request("form", "clock");
    return true;
  } catch (e) {
    dz.writeError = message(e);
    return false;
  } finally {
    dz.busy = false;
  }
}

function waitingText(): string {
  return outbox.needsSignIn
    ? "Saved on this device. Sign in to send it."
    : "Saved on this device. It is sent when the server answers.";
}

async function afterWrite(): Promise<void> {
  await inputs.read(...WRITTEN);
}

// A write that the server refused at once stays in its form with the
// server's reasons, so the outbox does not keep a second copy. Returns true
// when the write was kept.
async function settled(
  outcome: Outcome,
  what: "alerts" | "notes",
): Promise<boolean> {
  if (outcome.state !== "held") return true;
  const w = outbox.held.find((h) => h.key === outcome.key);
  await discardWrite(outcome.key);
  const body = (outcome.reasons ?? {}) as { refusals?: unknown[] };
  if (outcome.status === 409) {
    await afterWrite();
    dz.writeError = "Changed by someone else. Check it, and save again.";
  } else if (outcome.status === 422) {
    if (what === "alerts")
      dz.refusals = (body.refusals ?? []) as AlertRefusal[];
    else dz.noteRefusals = (body.refusals ?? []) as NoteRefusal[];
    dz.writeError = "Not saved";
  } else dz.writeError = w ? heldReason(w) : `Not saved (${outcome.status})`;
  return false;
}

// Notes are written as their intent (POST /logs/notes), and the server
// names the writer and the time.

// The note keeps the id it was made with through every resend.
export async function writeNote(
  target: NoteTarget,
  text: string,
  id: string | null = null,
): Promise<boolean> {
  dz.busy = true;
  dz.writeError = "";
  dz.noteRefusals = [];
  try {
    const op = {
      cap: "notes",
      op: "write",
      args: { id: id ?? newId("note"), target, text },
    };
    const log = logOf("notes", "notes");
    const outcome = await queueWrite({
      log,
      kind: "notes",
      ops: [op],
      readSeq: logSeqs[log],
      readSeqs: logSeqs,
      label: `${id ? "Edit note" : "Note"}: ${text.trim().slice(0, 60)}`,
    });
    if (!(await settled(outcome, "notes"))) return false;
    if (outcome.state === "sent") await afterWrite();
    else say(waitingText());
    return true;
  } catch (e) {
    dz.writeError = message(e);
    return false;
  } finally {
    dz.busy = false;
  }
}

export function heldWrites(): { key: string; label: string; reason: string }[] {
  return outbox.held.map((w) => ({
    key: w.key,
    label: w.label,
    reason: heldReason(w),
  }));
}

export function sendNow(): Promise<void> {
  return sendFollowing();
}

export async function retryHeld(key: string): Promise<void> {
  await inputs.read(...WRITTEN);
  const w = outbox.held.find((h) => h.key === key);
  const log = w?.kind ? logOf(w.kind, w.log ?? "") : w?.log;
  await retryWrite(key, {
    log,
    readSeq: log ? logSeqs[log] : undefined,
    readSeqs: logSeqs,
  });
}

export function discardHeld(key: string): Promise<void> {
  return discardWrite(key);
}

// Never over a form being written.
export function applyUpdate(): void {
  if (dz.form || dz.busy) return;
  applyBuild();
}

function newId(kind: string): string {
  return `${kind}-${dz.date}-${crypto.randomUUID().slice(0, 8)}`;
}

function zonedDate(unix: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: dz.zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(unix * 1000));
  return parts;
}

export function downloadFeed(): void {
  if (!dz.previewFeed) return;
  const bytes = Uint8Array.from(atob(dz.previewFeed), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(
    new Blob([bytes], { type: "application/octet-stream" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `alerts-${dz.date}.pb`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function why(frame: string): string {
  return reason(dz.frames[frame]);
}

// Errors are never cached.
export function retry(): Promise<void> {
  return request.retry();
}
