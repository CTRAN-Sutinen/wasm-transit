// Only this file of the UI calls the bus. Every number, list, and line that it
// writes into `sd` is an op's answer, adopted as given.
//
// The selection (plan, baseline, service group, route, direction, stop, hour
// window) lives in the URL hash, so a view can be bookmarked. A service group
// is a combination of service types that run together.

import {
  getAllPlans,
  getActivePlanId,
  putPlan,
  planUnreadable,
  unreadPlan,
  setActivePlan,
  restorePlans,
} from "../../plans.svelte";
import {
  ask,
  assemble,
  available,
  load,
  produced,
  served,
  Doc,
} from "../../engine";

import {
  declaredGraph,
  buildWaiting,
  onBuildReady,
  clockEvery,
  inputGraph,
  inputLabel,
  installApp,
  messageOf,
  pageActions,
  type Declared,
  type FrameState,
  type InputDeclaration,
  type InputState,
} from "../kit";
import descriptor from "./ui.json";
import {
  authoring,
  plannerHeld,
  plannerReaders,
  POLL_MS,
  WRITTEN,
} from "../authoring.svelte";

import { resumeSignIn } from "../../signin.svelte";
import {
  discardWrite,
  openOutbox,
  outbox,
  queueWrite,
  sendWaiting,
} from "../../outbox.svelte";
// Each document registers once in the page's one linked module.
assemble("service-design");
import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
import type { DirectoryStop } from "../../types/cap_directory/DirectoryStop";
import type { EntityFocus } from "../../types/EntityFocus";
import type { FeedInfo } from "../../types/FeedInfo";
import type { HourlyTrips } from "../../types/HourlyTrips";
import type { NetworkStats } from "../../types/NetworkStats";
import type { Network } from "../../types/Network";
import type { Boundary } from "../../types/Boundary";
import type { PublishedPlans } from "../../types/cap_plans/PublishedPlans";

import type { NetworkError } from "../../types/NetworkError";
import type { NetworkWarning } from "../../types/NetworkWarning";
import type { RouteConnections } from "../../types/RouteConnections";
import type { RouteDetail } from "../../types/RouteDetail";
import type { RouteFrequency } from "../../types/RouteFrequency";
import type { RouteOverlap } from "../../types/RouteOverlap";
import type { ServiceGroup } from "../../types/ServiceGroup";
import type { ServiceTypeComparison } from "../../types/ServiceTypeComparison";
import type { StopGaps } from "../../types/StopGaps";
import type { MissedConnection } from "../../types/MissedConnection";
import type { StopWait } from "../../types/StopWait";
import type { Suggestion } from "../../types/transit_runs/Suggestion";
import type { Timetable } from "../../types/Timetable";
import type { CombinationCoverage } from "../../types/CombinationCoverage";
import type { UnservedPoint } from "../../types/UnservedPoint";
import type { LayerField } from "../../types/LayerField";
import type { LayerReading } from "../../types/LayerReading";
import type { PlanIssue } from "../../types/cap_plans/PlanIssue";
import type { PlanPeriod } from "../../types/cap_plans/PlanPeriod";

export type View =
  "plans" | "network" | "coverage" | "hubs" | "route" | "proposal";
export const VIEWS: { id: View; label: string }[] = [
  { id: "plans", label: "Plans" },
  { id: "network", label: "Network" },
  { id: "coverage", label: "Coverage" },
  { id: "hubs", label: "Hubs" },
  { id: "route", label: "Route" },
  { id: "proposal", label: "Proposal" },
];

export type PlanRow = {
  key: string;
  id: string;
  name: string;
  effectiveFrom: string | null;
};
export type CoverageParams = {
  radius_m: number;
  frequent_secs: number;
  min_departures: number;
};
/// Service-day hours, [from, to).
export type HourWindow = { from: number; to: number };

export const sd = $state({
  updateReady: false,
  status: "Load a GTFS feed to begin.",
  /// Set when the planner must not miss the status (a refusal, an error, a change that left the plan with issues).
  alert: false,
  busy: false,
  view: "network" as View,
  feed: null as { label: string; info: FeedInfo | null } | null,
  plans: [] as PlanRow[],
  activeKey: "",
  compareKey: "",
  chain: null as {
    inForce: string | null;
    periods: PlanPeriod[];
    issues: PlanIssue[];
  } | null,
  issues: [] as NetworkError[],
  warnings: [] as NetworkWarning[],
  groups: [] as ServiceGroup[],
  group: "",
  /// One member of the group. Gestures stay per service type, and the panel warns what else runs with it (D-95).
  editType: "",
  hourly: null as HourlyTrips[] | null,
  dayStats: null as NetworkStats | null,
  frequency: null as RouteFrequency | null,
  comparison: null as ServiceTypeComparison | null,
  vehicles: null as Suggestion | null,
  routes: [] as DirectoryRoute[],
  route: "",
  routeDetail: null as RouteDetail | null,
  direction: null as string | null,
  timetable: null as Timetable | null,
  focus: null as EntityFocus | null,
  selectedStop: "",
  window: null as HourWindow | null,
  layer: null as LayerInfo | null,
  coverageParams: {
    radius_m: 400,
    frequent_secs: 900,
    min_departures: 2,
  } as CoverageParams,
  /// Null when none is selected, or when its members never run together.
  coverage: null as CombinationCoverage | null,
  coverageReading: null as LayerReading | null,
  unserved: null as UnservedPoint[] | null,
  overlaps: null as RouteOverlap[] | null,
  stops: [] as DirectoryStop[],
  stop: "",
  connections: null as RouteConnections[] | null,
  gaps: null as StopGaps | null,
  missed: null as MissedConnection[] | null,
  waits: null as StopWait[] | null,
  editing: false,
  /// The picked trip on the string-line: "trip@start".
  selectedTrip: "",
  unservedPick: null as number | null,
  canUndo: false,
  canRedo: false,
  exported: "",
  published: null as { plans_hash: string } | null,
  publishRefused: [] as object[],
  frames: {} as Record<string, FrameState>,
  inputs: {} as Record<string, InputState>,
});

const au = authoring(sd, {
  select,
  groupMembers,
  retryRequest: () => request.retry(),
  extraDocs: () => [layer],
  picks: () => held.plans,
  stopsHeld: () => held.stops,
  answering: "Answering the change…",
  proposal: "Proposal view",
  refuse: (doc) =>
    doc.plan?.id
      ? null
      : "This is the base network. Fork it into a plan (Plans view) before changing it.",
});
export const {
  change,
  undoChange,
  redoChange,
  gestures,
  heldWrites,
  sendNow,
  retryHeld,
  discardHeld,
  applyUpdate,
  retry,
  why,
  selectGroup,
  selectDirection,
  setEditType,
  selectTimetableStop,
  toggleEdit,
  selectTrip,
  setWindow,
  exportPlan,
} = au;
const {
  authoredHealth,
  docs,
  reading,
  active,
  baseline,
  docOf,
  readStoredSet,
  syncHistory,
  read,
  took,
  apply,
  adopt,
  syncEditType,
} = au;
function selectedGroup(): ServiceGroup | null {
  return sd.groups.find((g) => g.id === sd.group) ?? null;
}

function groupMembers(): string[] {
  return selectedGroup()?.members ?? [];
}

function groupDay(): string {
  return selectedGroup()?.day ?? "";
}

const BASE_NAME = "Base network";

function syncPlanRows(): void {
  sd.plans = Object.entries(getAllPlans()).map(([key, d]) => ({
    key,
    id: d.plan?.id ?? "",
    name: d.plan?.name || BASE_NAME,
    effectiveFrom: d.plan?.effective_from ?? null,
  }));
}

/// The planner's reading of the layer: the weight field and what it means.
export type LayerInfo = {
  features: number;
  points: number;
  polygons: number;
  fields: LayerField[];
  field: string;
  label: string;
};
let layer: Doc | null = null;

const { say, act, step, offline, asOf } = pageActions(sd);
export { offline, asOf };

const on =
  (...views: View[]) =>
  () =>
    views.includes(sd.view);

let chainParts: { inForce: unknown; periods: unknown } | null = null;
let healthWarnings: NetworkWarning[] = [];

const request = declaredGraph(
  descriptor.answers as Declared,
  {
    migrated_active: {
      starved: () => (reading.active = null),
      apply: (a, _touch, args) =>
        void (reading.active = read(sd.activeKey, args.document, a)),
      failed: (e) => planUnreadable(sd.activeKey, e),
    },
    document_active: {
      apply: (a) => took(reading.active, a),
      failed: (e) => planUnreadable(sd.activeKey, e),
    },
    migrated_compare: {
      starved: () => (reading.compare = null),
      apply: (a, _touch, args) =>
        void (reading.compare = read(sd.compareKey, args.document, a)),
      failed: (e) => planUnreadable(sd.compareKey, e),
    },
    document_compare: {
      apply: (a) => took(reading.compare, a),
      failed: (e) => planUnreadable(sd.compareKey, e),
    },
    groups: {
      clear: () => (sd.groups = []),
      apply: (a, touch) => {
        sd.groups = a.groups;
        if (!sd.groups.some((g) => g.id === sd.group)) {
          sd.group = sd.groups[0]?.id ?? "";
          touch("group");
        }
        syncEditType();
      },
    },
    routes: {
      clear: () => (sd.routes = []),
      apply: (a) => void (sd.routes = a.routes),
    },
    frequency: {
      visible: on("network", "route"),
      clear: () => (sd.frequency = null),
      apply: (a) => void (sd.frequency = a.frequency),
    },
    hourly: {
      visible: on("network"),
      clear: () => (sd.hourly = null),
      apply: (a) => void (sd.hourly = a.hours),
    },
    stats: {
      visible: on("network"),
      clear: () => (sd.dayStats = null),
      apply: (a) => void (sd.dayStats = a.stats),
    },
    type_compare: {
      clear: () => (sd.comparison = null),
      apply: (a) => void (sd.comparison = a.comparison),
    },
    vehicles: {
      clear: () => (sd.vehicles = null),
      apply: (a) => void (sd.vehicles = a.suggestion),
    },
    route_detail: {
      visible: on("route"),
      clear: () => (sd.routeDetail = null),
      apply: (a, touch) => {
        sd.routeDetail = a.detail;
        const directions = sd.routeDetail?.directions ?? [];
        if (!directions.some((d) => d.direction === sd.direction)) {
          sd.direction = directions[0]?.direction ?? null;
          touch("direction");
        }
      },
    },
    timetable: {
      visible: on("route"),
      clear: () => (sd.timetable = null),
      apply: (a) => void (sd.timetable = a.timetable),
    },
    focus: {
      visible: on("route"),
      clear: () => (sd.focus = null),
      apply: (a) => void (sd.focus = a.focus),
    },
    coverage: {
      visible: on("coverage"),
      clear: () => (sd.coverage = null),
      starved: () => ((sd.coverage = null), (sd.coverageReading = null)),
      apply: (a) => {
        sd.coverage = a.coverage;
        sd.coverageReading = a.layer;
      },
    },
    unserved: {
      visible: on("coverage"),
      clear: () => (sd.unserved = null),
      apply: (a) => void (sd.unserved = a.unserved?.points ?? null),
    },
    stops: {
      visible: on("hubs", "route"),
      clear: () => (sd.stops = []),
      apply: (a) => void (sd.stops = a.stops),
    },
    overlap: {
      visible: on("hubs"),
      clear: () => (sd.overlaps = null),
      apply: (a) => void (sd.overlaps = a.overlaps),
    },
    connections: {
      visible: on("hubs"),
      clear: () => (sd.connections = null),
      apply: (a) => void (sd.connections = a.connections),
    },
    gaps: {
      visible: on("hubs"),
      clear: () => (sd.gaps = null),
      apply: (a) => void (sd.gaps = a.gaps),
    },
    missed: {
      visible: on("hubs"),
      clear: () => (sd.missed = null),
      apply: (a) => void (sd.missed = a.missed),
    },
    waits: {
      visible: on("hubs"),
      clear: () => (sd.waits = null),
      apply: (a) => void (sd.waits = a.waits),
    },
    plan_in_force: {
      clear: () => ((sd.chain = null), (chainParts = null)),
      apply: (a) => void (chainParts = { inForce: a.plan, periods: [] }),
    },
    plan_periods: {
      apply: (a) => {
        if (chainParts) chainParts.periods = a.periods;
      },
    },
    plan_issues: {
      starved: () => (sd.chain = null),
      apply: (a) => {
        sd.chain = chainParts && { ...chainParts, issues: a.issues } as never;
      },
    },
    health: {
      clear: () => ((sd.issues = []), (sd.warnings = []), (healthWarnings = [])),
      // The authoring capability already answered a document that it authored, so the page does not register it in the network capability again.
      starved: () => {
        const doc = active();
        const authored = doc && authoredHealth.get(doc);
        sd.issues = authored?.issues ?? [];
        healthWarnings = authored?.warnings ?? [];
        sd.warnings = healthWarnings;
      },
      apply: (a) => {
        sd.issues = a.issues;
        healthWarnings = a.warnings;
        sd.warnings = healthWarnings;
      },
    },
    pick_warnings: {
      // Stops that the plan visits and that are not in service over its period also warn, as the stops document records them.
      starved: () => (sd.warnings = healthWarnings),
      apply: (a) => void (sd.warnings = [...healthWarnings, ...a.warnings]),
    },
  },
  {
    active: () => {
      const doc = active();
      return doc ? docOf(doc) : null;
    },
    base: () => {
      const doc = baseline();
      return doc ? docOf(doc) : null;
    },
    storedActive: () => unreadPlan(sd.activeKey),
    storedCompare: () => (sd.compareKey ? unreadPlan(sd.compareKey) : null),
    migratedActive: () => reading.active?.doc ?? null,
    migratedCompare: () => reading.compare?.doc ?? null,
    group: () => selectedGroup(),
    route: () => sd.route,
    direction: () => sd.direction,
    stop: () => sd.stop,
    layerDoc: () => layer,
    layerInfo: () => sd.layer,
    coverageParams: () => sd.coverageParams,
    windowSecs: () =>
      sd.window
        ? { start_secs: sd.window.from * 3600, end_secs: sd.window.to * 3600 }
        : null,
    planInfos: () =>
      sd.plans
        .filter((p) => p.id)
        .map((p) => ({
          id: p.id,
          name: p.name,
          effective_from: p.effectiveFrom,
        })),
    unhealthy: () => {
      const doc = active();
      return doc && !authoredHealth.has(doc) ? true : null;
    },
    heldStops: () => held.stops,
    heldPlans: () => held.plans,
  },
  sd.frames,
  (e) => {
    say(`Error: ${messageOf(e)}`, true);
    console.error(e);
  },
  sd.inputs,
);

function planStatus(): void {
  const name = sd.plans.find((p) => p.key === sd.activeKey)?.name ?? "";
  say(`${name}: ${sd.groups.length} service groups.`);
}

function writeHash(): void {
  const q = new URLSearchParams();
  q.set("view", sd.view);
  if (sd.activeKey) q.set("plan", sd.activeKey);
  if (sd.compareKey) q.set("base", sd.compareKey);
  if (sd.group) q.set("group", sd.group);
  if (sd.route) q.set("route", sd.route);
  if (sd.direction != null) q.set("dir", sd.direction);
  if (sd.stop) q.set("stop", sd.stop);
  if (sd.window) q.set("hours", `${sd.window.from}-${sd.window.to}`);
  history.replaceState(null, "", `#${q}`);
}

function readHash(): void {
  const q = new URLSearchParams(location.hash.slice(1));
  const view = q.get("view") as View | null;
  if (view && VIEWS.some((v) => v.id === view)) sd.view = view;
  sd.group = q.get("group") ?? "";
  sd.route = q.get("route") ?? "";
  sd.direction = q.get("dir");
  sd.stop = q.get("stop") ?? "";
  const hours = q.get("hours")?.match(/^(\d+)-(\d+)$/);
  sd.window = hours ? { from: Number(hours[1]), to: Number(hours[2]) } : null;
  const plan = q.get("plan");
  if (plan && getAllPlans()[plan]) sd.activeKey = plan;
  const base = q.get("base");
  if (base && getAllPlans()[base]) sd.compareKey = base;
}

async function select(...inputs: string[]): Promise<void> {
  writeHash();
  await request(...inputs);
  writeHash();
}

const held = plannerHeld();

/// The published network is read only while no plan is open.

const readers = plannerReaders(held);

const inputs = inputGraph(
  descriptor.inputs as InputDeclaration[],
  readers,
  sd.inputs,
  request,
);

export async function boot(): Promise<void> {
  void installApp();
  onBuildReady(() => (sd.updateReady = true));
  await Promise.all([restorePlans(readStoredSet), resumeSignIn()]);
  await openOutbox("service-design", () => void published());
  await inputs.start();
  clockEvery(POLL_MS, () => {
    void sendWaiting();
    sd.updateReady = buildWaiting();
  });
  syncPlanRows();
  sd.activeKey = getAllPlans()[getActivePlanId()]
    ? getActivePlanId()
    : (sd.plans[0]?.key ?? "");
  readHash();
  if (sd.activeKey) {
    await openPlan(sd.activeKey);
    return;
  }
  // A server started with -feed publishes its network, the base that every fork copies. No import is needed here.
  const key = await step("Loading the published network…", async () => {
    const base = sd.inputs.network;
    if (base?.kind === "failed") throw new Error(inputLabel(base));
    const served = held.base;
    if (!served?.network.value) return null;
    const network = served.network.value;
    docs.set(network, served.network);
    const key = `plan-${crypto.randomUUID()}`;
    putPlan(key, network);
    sd.feed = { label: network.name || "the published network", info: null };
    syncPlanRows();
    return key;
  });
  if (key) await openPlan(key);
  else if (!sd.status.startsWith("Error")) say("Load a GTFS feed to begin.");
}

export async function loadFeedBytes(
  bytes: Uint8Array,
  label: string,
): Promise<void> {
  const key = await step(`Importing ${label}…`, async () => {
    const feed = new Doc("feed", { bytes });
    const info = (await available("gtfs"))
      ? (await ask("gtfs", "feed_info", { feed_hash: feed })).info
      : null;
    const imported = await ask("network", "import", { feed_hash: feed });
    const doc = imported.network;
    docs.set(doc, produced("network", doc, "network", imported.network_hash));
    const key = `plan-${crypto.randomUUID()}`;
    putPlan(key, doc);
    sd.feed = { label, info };
    syncPlanRows();
    return key;
  });
  if (key) await openPlan(key);
}

export async function loadLayerBytes(bytes: Uint8Array): Promise<void> {
  await act(
    "Coverage",
    () => ((sd.layer = null), (layer = null)),
    async () => {
      const doc = new Doc("layer", { bytes });
      const loaded = await load("analysis", doc);
      layer = doc;
      const fields = (loaded.fields ?? []) as LayerField[];
      // The first field is the weight until the planner picks one.
      const field = fields[0]?.name ?? "";
      sd.layer = {
        features: Number(loaded.features),
        points: Number(loaded.points),
        polygons: Number(loaded.polygons),
        fields,
        field,
        label: field,
      };
    },
  );
  await select("layer");
}

export function setLayerReading(field: string, label: string): Promise<void> {
  if (!sd.layer) return Promise.resolve();
  sd.layer = { ...sd.layer, field, label: label.trim() || field };
  return select("layer");
}

export async function openPlan(key: string): Promise<void> {
  if (!getAllPlans()[key]) return;
  sd.activeKey = key;
  setActivePlan(key);
  if (!sd.compareKey || sd.compareKey === key)
    sd.compareKey = sd.plans.find((p) => p.key !== key)?.key ?? "";
  syncHistory();
  await step("Answering the plan…", () =>
    select("active", "compare", "plans", "view"),
  );
  planStatus();
}

export function setCompare(key: string): Promise<void> {
  sd.compareKey = key;
  return select("compare");
}

/// The fork is the active document under a new plan frame (a set_plan edit). `through` is the period's last day: the edit carries every weekly calendar to it.
export async function fork(
  name: string,
  effectiveFrom: string,
  through = "",
): Promise<void> {
  const doc = active();
  if (!doc || !name.trim() || !effectiveFrom) {
    say("A fork needs a source plan, a name, and an effective date.", true);
    return;
  }
  const from = sd.activeKey;
  const applied = await apply(doc, [
    {
      edit: "set_plan",
      plan: {
        id: crypto.randomUUID(),
        name: name.trim(),
        effective_from: effectiveFrom,
      },
      ...(through ? { through } : {}),
    },
  ]);
  if (!applied) return;
  const key = `plan-${applied.network.plan.id}`;
  authoredHealth.set(applied.network, {
    issues: applied.issues,
    warnings: applied.warnings,
  });
  putPlan(key, applied.network);
  syncPlanRows();
  sd.compareKey = from;
  await openPlan(key);
  say(
    `Forked "${name.trim()}" from ${sd.plans.find((p) => p.key === from)?.name}.`,
  );
}

export function setView(view: View): Promise<void> {
  sd.view = view;
  return select("view");
}

export function openRoute(route: string): Promise<void> {
  if (sd.route !== route) sd.selectedStop = "";
  sd.route = route;
  sd.view = "route";
  return select("route", "view");
}

export function clearRoute(): Promise<void> {
  sd.route = "";
  return select("route");
}

export function openStop(stop: string): Promise<void> {
  sd.stop = stop;
  sd.view = "hubs";
  return select("stop", "view");
}

export function clearStop(): Promise<void> {
  sd.stop = "";
  return select("stop");
}

export function pickUnserved(i: number): void {
  sd.unservedPick = i;
}

export function setCoverageParams(params: CoverageParams): Promise<void> {
  sd.coverageParams = params;
  return select("coverage-params");
}

/// The server's modules validate the pick and decide whether it is refused (server/openapi.json, POST /plans). The page shows what came back.
export async function publishPlan(): Promise<void> {
  const doc = active();
  if (!doc) return;
  sd.published = null;
  sd.publishRefused = [];
  // The publish runs when it is sent, against the published plans as they are then. While the server does not answer, it waits on this device.
  await act(
    "Publish",
    () => {},
    async () => {
      const outcome = await queueWrite({
        url: "plans",
        body: doc,
        label: `Publish "${doc.plan?.name ?? "plan"}"`,
      });
      if (outcome.state === "waiting") {
        say(
          outbox.needsSignIn
            ? "The publish waits on this device. Sign in to send it."
            : "The publish waits on this device. It is sent when the server answers.",
        );
        return;
      }
      if (outcome.state === "sent") {
        sd.published = outcome.body as { plans_hash: string };
        return;
      }
      await discardWrite(outcome.key);
      if (outcome.status === 422) {
        const answer = (outcome.reasons ?? {}) as {
          issues?: object[];
          refusals?: object[];
        };
        sd.publishRefused = [
          ...(answer.issues ?? []),
          ...(answer.refusals ?? []),
        ];
        return;
      }
      if (outcome.status === 403)
        throw new Error("your sign-in may not publish plans here");
      throw new Error(
        `the server did not publish it: ${typeof outcome.reasons === "string" ? outcome.reasons.trim() : outcome.status}`,
      );
    },
  );
}

async function published(): Promise<void> {
  say("A publish that waited on this device was sent.");
  await inputs.read(...WRITTEN);
}

