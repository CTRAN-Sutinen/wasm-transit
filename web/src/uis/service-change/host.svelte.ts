// Only this file of the UI calls the bus. Every number, list, and line that it
// writes into `sc` is an op's answer, adopted as given.
//
// The selection (plan, baseline, combination, stage, stop, route, direction,
// hub, hour window) lives in the URL hash, and the page follows it both ways.

import {
  getAllPlans,
  getActivePlanId,
  putPlan,
  planUnreadable,
  unreadPlan,
  removePlan,
  setActivePlan,
  restorePlans,
} from "../../plans.svelte";
import {
  ask,
  assemble,
  available,
  produced,
  publishedPickValue,
  served,
  servedStreets,
  Doc,
} from "../../engine";
import type { Coord } from "../../types/Coord";
import type { StreetPosition } from "../../types/StreetPosition";
import type { StreetUse } from "../../types/StreetUse";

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
  today,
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
assemble("service-change");
import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
import type { DirectoryStop } from "../../types/cap_directory/DirectoryStop";
import type { FeedInfo } from "../../types/FeedInfo";
import type { Boundary } from "../../types/Boundary";
import type { Network } from "../../types/Network";
import type { NetworkEdit } from "../../types/NetworkEdit";
import type { NetworkError } from "../../types/NetworkError";
import type { NetworkWarning } from "../../types/NetworkWarning";
import type { RouteConnections } from "../../types/RouteConnections";
import type { RouteDetail } from "../../types/RouteDetail";
import type { RouteFrequency } from "../../types/RouteFrequency";
import type { RouteLines } from "../../types/RouteLines";
import type { StopDetail } from "../../types/StopDetail";
import type { ServiceTypeComparison } from "../../types/ServiceTypeComparison";
import type { StopGaps } from "../../types/StopGaps";
import type { MissedConnection } from "../../types/MissedConnection";
import type { Timetable } from "../../types/Timetable";
import type { DayType } from "../../types/DayType";
import type { DayTypeComparison } from "../../types/DayTypeComparison";
import type { ServiceKey } from "../../types/ServiceKey";
import type { DirectionMap } from "../../types/DirectionMap";

import type { FleetSummary } from "../../types/FleetSummary";
import type { Suggestion } from "../../types/transit_runs/Suggestion";
import type { BlockChainTrip } from "../../types/BlockChainTrip";
import type { PlanIssue } from "../../types/cap_plans/PlanIssue";
import type { PlanPeriod } from "../../types/cap_plans/PlanPeriod";
import type { PublishedPlans } from "../../types/cap_plans/PublishedPlans";

export type Stage =
  "calendar" | "stops" | "route" | "resources" | "proposal";
export const STAGES: { id: Stage; label: string }[] = [
  { id: "calendar", label: "Plan & calendar" },
  { id: "stops", label: "Stops" },
  { id: "route", label: "Routes" },
  { id: "resources", label: "Vehicles & hours" },
  { id: "proposal", label: "Proposal" },
];
/// With no route open, the Routes stage shows the whole network as a grid or a map.
export type Overview = "grid" | "map";
/// `loaded` is false for a published pick until it first opens. A published pick is read-only.
export type PlanRow = {
  key: string;
  id: string;
  name: string;
  effectiveFrom: string | null;
  published: boolean;
  loaded: boolean;
  /// The key of the pick before it on the timeline, or "".
  follows: string;
};
/// Service-day hours, [from, to).
export type HourWindow = { from: number; to: number };

export const sc = $state({
  updateReady: false,
  status: "Load a GTFS feed to begin.",
  alert: false,
  busy: false,
  feed: null as { label: string; info: FeedInfo | null } | null,
  plans: [] as PlanRow[],
  pickSet: null as PublishedPlans | null,
  activeKey: "",
  compareKey: "",
  chain: null as {
    inForce: string | null;
    periods: PlanPeriod[];
    issues: PlanIssue[];
  } | null,
  issues: [] as NetworkError[],
  warnings: [] as NetworkWarning[],
  dayTypes: [] as DayType[],
  noService: false,
  group: "",
  /// The member of the group that the changes act on.
  editType: "",
  stage: "route" as Stage,
  overview: "grid" as Overview,
  window: null as HourWindow | null,
  routes: [] as DirectoryRoute[],
  lines: [] as RouteLines[],
  comparison: null as ServiceTypeComparison | null,
  keys: [] as ServiceKey[],
  fleet: null as FleetSummary | null,
  suggestion: null as Suggestion | null,
  block: "",
  blockTrips: null as BlockChainTrip[] | null,
  planCompare: null as DayTypeComparison[] | null,
  frequency: null as RouteFrequency | null,
  stopOpen: "",
  stopCard: null as StopDetail | null,
  route: "",
  direction: null as string | null,
  routeDetail: null as RouteDetail | null,
  dirMap: null as DirectionMap | null,
  /// The published streets' hash, once the streets module holds them.
  streets: null as string | null,
  timetable: null as Timetable | null,
  editing: false,
  selectedTrip: "",
  pattern: "",
  selectedStop: "",
  stop: "",
  stops: [] as DirectoryStop[],
  gaps: null as StopGaps | null,
  connections: null as RouteConnections[] | null,
  missed: null as MissedConnection[] | null,
  canUndo: false,
  canRedo: false,
  exported: "",
  published: null as { plans_hash: string } | null,
  publishRefused: [] as object[],
  frames: {} as Record<string, FrameState>,
  inputs: {} as Record<string, InputState>,
  /// The new-route task offers the stops that the stops document lists in service or planned by the pick date.
  creating: false,
  newRoute: null as NewRouteOptions | null,
  newRouteProblems: [] as string[],
});

export type NewRouteStop = {
  value: string;
  label: string;
  sub?: string;
  fromStops: boolean;
};
export type NewRouteOptions = {
  stops: NewRouteStop[];
  keys: { id: string; name: string }[];
  routeIds: string[];
};
export type NewRouteSpec = {
  id: string;
  name: string;
  longName: string;
  directions: { id: string; name: string; stops: string[]; runSecs: number }[];
  trips: {
    direction: string;
    serviceType: string;
    firstSecs: number;
    lastSecs: number;
    everySecs: number;
  }[];
};

const au = authoring(sc, {
  select,
  groupMembers,
  retryRequest: () => request.retry(),
  extraDocs: () => [],
  picks: () => sc.pickSet,
  stopsHeld: () => held.stops,
  answering: "Re-reading the plan…",
  proposal: "Proposal",
  refuse: () =>
    editable()
      ? null
      : sc.plans.find((p) => p.key === sc.activeKey)?.published
        ? `${planName(sc.activeKey)} is published, so it does not change: fork it (Plan & calendar) and change the fork.`
        : `${planName(sc.activeKey)} has no pick date: set one (Plan & calendar) before changing it.`,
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
  undo,
  redo,
  reading,
  active,
  baseline,
  docOf,
  readStoredSet,
  release,
  syncHistory,
  read,
  took,
  apply,
  adopt,
  where,
  syncEditType,
} = au;
function selectedGroup() {
  for (const t of sc.dayTypes)
    for (const g of t.groups) if (g.id === sc.group) return g;
  return null;
}

export function groupMembers(): string[] {
  return selectedGroup()?.members ?? [];
}

/// The plan frame's pick date is the one field that a host reads of a document.
function periodFrom(): string {
  return active()?.plan?.effective_from || today();
}

export function planName(key: string): string {
  return sc.plans.find((p) => p.key === key)?.name ?? "";
}

const pickKey = (id: string) => `published:${id}`;

function timelinePlans() {
  return Object.entries(getAllPlans()).map(([key, d]) => ({
    key,
    id: d.plan?.id ?? "",
    name: d.plan?.name || d.name || "Unnamed plan",
    effective_from: d.plan?.effective_from ?? null,
    // The deployment's feed (its import, `served:`) is in production
    // too until a pick takes effect.
    served: key.startsWith("served:"),
  }));
}

function readTimeline() {
  return ask("plans", "timeline", {
    plans: timelinePlans(),
    published: sc.pickSet ?? undefined,
    today: today(),
  });
}

let planRowsAsked = 0;

// The plan set's reader and a fork both sync. An answer that lands after a
// later call's would drop the plan that call added.
async function syncPlanRows(): Promise<void> {
  const asked = ++planRowsAsked;
  const { rows, periods } = await readTimeline();
  if (asked !== planRowsAsked) return;
  const keyOf = new Map(rows.map((r) => [r.id, r.key ?? pickKey(r.id)]));
  const follows = new Map(
    periods.slice(1).map((p, i) => [p.id, keyOf.get(periods[i].id) ?? ""]),
  );
  sc.plans = rows.map((r) => ({
    key: r.key ?? pickKey(r.id),
    id: r.id,
    name: r.name,
    effectiveFrom: r.effective_from,
    published: r.published,
    loaded: r.loaded,
    follows: follows.get(r.id) ?? "",
  }));
}

/// Before the first pick takes effect, the deployment's feed runs (the rule of engine `servedNetwork`).
export function runsToday(): string | null {
  return (
    sc.chain?.inForce ??
    sc.plans.find((p) => p.key.startsWith("served:"))?.id ??
    null
  );
}

/// A published pick is read-only. A plan with no pick date sets one first.
export function editable(key = sc.activeKey): boolean {
  const row = sc.plans.find((p) => p.key === key);
  return !!row && !row.published && !!row.id;
}

async function ensureLoaded(key: string): Promise<boolean> {
  if (getAllPlans()[key]) return true;
  return (await step("Fetching the pick…", () => fetchPick(key))) ?? false;
}

async function fetchPick(key: string): Promise<boolean> {
  const pick = sc.pickSet?.plans.find((p) => pickKey(p.id) === key);
  if (!pick) return false;
  const doc = await publishedPickValue(pick);
  if (!doc?.value) return false;
  docs.set(doc.value, doc);
  putPlan(key, doc.value);
  await syncPlanRows();
  return true;
}

/// The authoring capability decides whether the feed is stamped (`stamp_pick`). The host gives the new id.
async function stampAsPick(doc: Network, name: string): Promise<Network> {
  if (!(await available("author"))) return doc;
  const stamped = await ask("author", "stamp_pick", {
    network_hash: docOf(doc),
    name,
    id: crypto.randomUUID(),
  });
  if (!stamped.stamped) return doc;
  docs.set(
    stamped.network,
    produced("network", stamped.network, "author", stamped.network_hash),
  );
  authoredHealth.set(stamped.network, {
    issues: stamped.issues,
    warnings: stamped.warnings,
  });
  return stamped.network;
}

const { say, act, step, offline, asOf } = pageActions(sc);
export { offline, asOf };

let healthWarnings: NetworkWarning[] = [];

const request = declaredGraph(
  descriptor.answers as Declared,
  {
    migrated_active: {
      starved: () => (reading.active = null),
      apply: (a, _touch, args) =>
        void (reading.active = read(sc.activeKey, args.document, a)),
      failed: (e) => planUnreadable(sc.activeKey, e),
    },
    document_active: {
      apply: (a) => took(reading.active, a),
      failed: (e) => planUnreadable(sc.activeKey, e),
    },
    migrated_compare: {
      starved: () => (reading.compare = null),
      apply: (a, _touch, args) =>
        void (reading.compare = read(sc.compareKey, args.document, a)),
      failed: (e) => planUnreadable(sc.compareKey, e),
    },
    document_compare: {
      apply: (a) => took(reading.compare, a),
      failed: (e) => planUnreadable(sc.compareKey, e),
    },
    day_types: {
      clear: () => (sc.dayTypes = []),
      apply: (a, touch) => {
        sc.dayTypes = a.day_types;
        sc.noService = sc.dayTypes.length === 0;
        if (!sc.dayTypes.some((t) => t.groups.some((g) => g.id === sc.group))) {
          sc.group = sc.dayTypes[0]?.groups[0]?.id ?? "";
          touch("group");
        }
        syncEditType();
      },
    },
    route_lines: {
      visible: () =>
        (sc.stage === "route" && !sc.route && sc.overview === "map") ||
        sc.stage === "stops",
    },
    type_compare: {
      // Read only where it marks the change. The comparison is the proposal's, so elsewhere it stays quiet.
      visible: () =>
        !!sc.compareKey && sc.stage === "route",
    },
    keys: {
      visible: () => sc.stage === "calendar",
    },
    fleet_summary: {
      visible: () => sc.stage === "resources",
      clear: () => ((sc.fleet = null), (sc.suggestion = null)),
      apply: (a) => void (sc.fleet = a.summary),
    },
    suggest_blocks: {
      visible: () => sc.stage === "resources",
      apply: (a) => void (sc.suggestion = a.suggestion),
    },
    block_trips: {
      visible: () => sc.stage === "resources" && !!sc.block,
    },
    plan_compare: {
      visible: () => sc.stage === "proposal",
    },
    frequency: {
      // The route rail reads it too, so it runs with a route open.
      visible: () => sc.stage === "route",
    },
    route_detail: {
      visible: () => sc.stage === "route" && !!sc.route,
      clear: () => (sc.routeDetail = null),
      apply: (a, touch) => {
        sc.routeDetail = a.detail;
        const directions = sc.routeDetail?.directions ?? [];
        if (!directions.some((d) => d.direction === sc.direction)) {
          sc.direction = directions[0]?.direction ?? null;
          touch("direction");
        }
      },
    },
    timetable: {
      visible: () => sc.stage === "route" && !!sc.route,
    },
    direction_map: {
      visible: () => sc.stage === "route" && !!sc.route,
      clear: () => (sc.dirMap = null),
    },
    stop_card: {
      visible: () => sc.stage === "stops" && !!sc.stopOpen,
    },
    hub_gaps: {
      visible: () => sc.stage === "route" && !!sc.stop,
      clear: () => (
        (sc.gaps = null),
        (sc.connections = null),
        (sc.missed = null)
      ),
      apply: (a) => void (sc.gaps = a.gaps),
    },
    hub_connections: {
      visible: () => sc.stage === "route" && !!sc.stop,
      apply: (a) => void (sc.connections = a.connections),
    },
    hub_missed: {
      visible: () => sc.stage === "route" && !!sc.stop,
      apply: (a) => void (sc.missed = a.missed),
    },
    timeline: {
      visible: () => sc.stage === "calendar",
      clear: () => (sc.chain = null),
      apply: (a) =>
        void (sc.chain = {
          inForce: a.in_force,
          periods: a.periods,
          issues: a.issues,
        }),
    },
    health: {
      clear: () => (
        (sc.issues = []),
        (sc.warnings = []),
        (healthWarnings = [])
      ),
      // The authoring capability already answered a document that it authored, so the page does not register it in the network capability again.
      starved: () => {
        const doc = active();
        const authored = doc && authoredHealth.get(doc);
        sc.issues = authored?.issues ?? [];
        healthWarnings = authored?.warnings ?? [];
        sc.warnings = healthWarnings;
      },
      apply: (a) => {
        sc.issues = a.issues;
        healthWarnings = a.warnings;
        sc.warnings = healthWarnings;
      },
    },
    pick_warnings: {
      // Stops that the plan visits and that are not in service over its period also warn, as the stops document records them.
      starved: () => (sc.warnings = healthWarnings),
      apply: (a) => void (sc.warnings = [...healthWarnings, ...a.warnings]),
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
    storedActive: () => unreadPlan(sc.activeKey),
    storedCompare: () => (sc.compareKey ? unreadPlan(sc.compareKey) : null),
    migratedActive: () => reading.active?.doc ?? null,
    migratedCompare: () => reading.compare?.doc ?? null,
    group: () => selectedGroup(),
    periodFrom: () => periodFrom(),
    route: () => sc.route,
    direction: () => sc.direction,
    stop: () => sc.stop,
    stopOpen: () => sc.stopOpen,
    block: () => sc.block,
    timelinePlans: () => timelinePlans(),
    pickSet: () => sc.pickSet,
    unhealthy: () => {
      const doc = active();
      return doc && !authoredHealth.has(doc) ? true : null;
    },
    heldStops: () => held.stops,
  },
  sc.frames,
  (e) => {
    say(`Error: ${messageOf(e)}`, true);
    console.error(e);
  },
  sc.inputs,
  sc,
);

let writing = false;

function writeHash(): void {
  const q = new URLSearchParams();
  if (sc.activeKey) q.set("plan", sc.activeKey);
  if (sc.compareKey) q.set("base", sc.compareKey);
  if (sc.group) q.set("group", sc.group);
  q.set("stage", sc.stage);
  if (sc.overview !== "grid") q.set("view", sc.overview);
  if (sc.route) q.set("route", sc.route);
  if (sc.pattern) q.set("pattern", sc.pattern);
  if (sc.direction != null) q.set("dir", sc.direction);
  if (sc.stop) q.set("stop", sc.stop);
  if (sc.stopOpen) q.set("open", sc.stopOpen);
  if (sc.block) q.set("block", sc.block);
  if (sc.window) q.set("hours", `${sc.window.from}-${sc.window.to}`);
  if (sc.creating) q.set("new", "route");
  const next = `#${q}`;
  if (location.hash === next) return;
  writing = true;
  history.pushState(null, "", next);
  writing = false;
}

function readHash(): string[] {
  const q = new URLSearchParams(location.hash.slice(1));
  const changed: string[] = [];
  const set = <K extends keyof typeof sc>(
    key: K,
    value: (typeof sc)[K],
    input: string,
  ) => {
    if (JSON.stringify(sc[key]) !== JSON.stringify(value)) {
      sc[key] = value;
      changed.push(input);
    }
  };
  const plan = q.get("plan");
  if (plan && getAllPlans()[plan]) set("activeKey", plan, "active");
  const base = q.get("base");
  if (base && getAllPlans()[base]) set("compareKey", base, "compare");
  set("group", q.get("group") ?? sc.group, "group");
  const stage = q.get("stage") as Stage | null;
  set(
    "stage",
    stage && STAGES.some((x) => x.id === stage) ? stage : "route",
    "stage",
  );
  set("overview", q.get("view") === "map" ? "map" : "grid", "overview");
  set("route", q.get("route") ?? "", "route");
  sc.pattern = q.get("pattern") ?? "";
  set("direction", q.get("dir"), "direction");
  set("stop", q.get("stop") ?? "", "stop");
  set("stopOpen", q.get("open") ?? "", "stop-open");
  set("block", q.get("block") ?? "", "block");
  const creating = q.get("new") === "route";
  if (creating !== sc.creating) {
    sc.creating = creating;
    if (creating) void readNewRouteOptions();
  }
  const hours = q.get("hours")?.match(/^(\d+)-(\d+)$/);
  set(
    "window",
    hours ? { from: Number(hours[1]), to: Number(hours[2]) } : null,
    "window",
  );
  return changed;
}

async function select(...inputs: string[]): Promise<void> {
  writeHash();
  await request(...inputs);
}

addEventListener("hashchange", () => {
  if (writing) return;
  const changed = readHash();
  if (changed.length) void request(...changed);
});
addEventListener("popstate", () => {
  const changed = readHash();
  if (changed.length) void request(...changed);
});

const held = plannerHeld();

/// The published network is read only while no plan is open.

const readers = plannerReaders(held, async () => {
  sc.pickSet = held.plans;
  await syncPlanRows();
});

let streets: Doc | null = null;

readers.streets = {
  // A line is traced along them; without them it is drawn freehand.
  read: async ({ signal }) => {
    if (!held.manifest || !(await available("streets"))) return null;
    const doc = await servedStreets({ manifest: held.manifest, signal });
    return doc ? { value: doc, key: doc.pin ?? "" } : null;
  },
  adopt: (doc: Doc | null) => {
    streets = doc;
    sc.streets = doc?.pin ?? null;
  },
};

const inputs = inputGraph(
  descriptor.inputs as InputDeclaration[],
  readers,
  sc.inputs,
  request,
);

export async function boot(): Promise<void> {
  void installApp();
  onBuildReady(() => (sc.updateReady = true));
  await Promise.all([restorePlans(readStoredSet), resumeSignIn()]);
  await openOutbox("service-change", () => void published());
  await inputs.start();
  clockEvery(POLL_MS, () => {
    void sendWaiting();
    sc.updateReady = buildWaiting();
  });
  sc.activeKey = getAllPlans()[getActivePlanId()] ? getActivePlanId() : "";
  readHash();
  // The published set's reader lists the plans too, but it never fires on
  // a deployment that has published none.
  await syncPlanRows();
  if (sc.activeKey) {
    await openPlan(sc.activeKey);
    return;
  }
  if (sc.pickSet?.plans.length && (await available("plans"))) {
    const inForce = (
      await ask("plans", "in_force", { published: sc.pickSet, date: today() })
    ).plan;
    if (inForce) {
      await open(pickKey(inForce.id), true);
      return;
    }
  }
  const key = await step("Loading the deployment's feed…", async () => {
    const base = sc.inputs.network;
    if (base?.kind === "failed") throw new Error(inputLabel(base));
    const served = held.base;
    if (!served?.network.value) return null;
    docs.set(served.network.value, served.network);
    const network = await stampAsPick(
      served.network.value,
      served.network.value.name || "The deployment's feed",
    );
    const key = `served:${served.network.pin ?? crypto.randomUUID()}`;
    putPlan(key, network);
    sc.feed = { label: network.name || "the deployment's feed", info: null };
    await syncPlanRows();
    return key;
  });
  if (key) await open(key, true);
  else if (!sc.status.startsWith("Error")) say("Load a GTFS feed to begin.");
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
    docs.set(
      imported.network,
      produced("network", imported.network, "network", imported.network_hash),
    );
    const doc = await stampAsPick(
      imported.network,
      label.replace(/\.zip$/i, ""),
    );
    const key = `plan-${doc.plan?.id || crypto.randomUUID()}`;
    putPlan(key, doc);
    sc.feed = { label, info };
    await syncPlanRows();
    return key;
  });
  if (key) await openPlan(key);
}

/// Nothing is compared until the planner chooses.
export function openPlan(key: string): Promise<void> {
  return open(key, false);
}

async function open(key: string, byBoot: boolean): Promise<void> {
  if (!(await ensureLoaded(key))) return;
  // A plan that the person opened while the boot loaded this one stays open.
  if (byBoot && sc.activeKey) return;
  const switched = sc.activeKey !== key;
  sc.activeKey = key;
  setActivePlan(key);
  if (sc.compareKey === key) sc.compareKey = "";
  if (switched && !sc.compareKey) {
    sc.compareKey = sc.plans.find((p) => p.key === key)?.follows ?? "";
  }
  syncHistory();
  await step("Reading the plan…", () =>
    select("active", "compare", "plans", "stage"),
  );
  say(
    `${planName(sc.activeKey)}${sc.compareKey ? ` against ${planName(sc.compareKey)}` : ""}.`,
  );
}

/// A rename is not a change to the plan's service, so it is not on the undo stack.
export async function renamePlan(key: string, name: string): Promise<void> {
  const doc = getAllPlans()[key];
  if (!doc || !name.trim() || !editable(key)) return;
  const applied = await apply(doc, [
    { edit: "update_plan", name: name.trim() },
  ]);
  if (!applied) return;
  authoredHealth.set(applied.network, {
    issues: applied.issues,
    warnings: applied.warnings,
  });
  putPlan(key, applied.network);
  await syncPlanRows();
  await release();
  await select(key === sc.activeKey ? "active" : "compare", "plans");
  say(`Renamed to "${name.trim()}".`);
}

/// A plan with no pick date is stamped as a pick. The dates it drops change its service, so it is undone like one.
export async function setPickDates(
  key: string,
  from: string,
  through = "",
): Promise<void> {
  const doc = getAllPlans()[key];
  const row = sc.plans.find((p) => p.key === key);
  if (!doc || !from || row?.published) return;
  const plan = {
    id: doc.plan?.id || crypto.randomUUID(),
    name: doc.plan?.name || row?.name || "Unnamed plan",
    effective_from: from,
  };
  const applied = await apply(doc, [
    { edit: "set_plan", plan, ...(through ? { through } : {}) },
  ]);
  if (!applied) return;
  (undo[key] ??= []).push(doc);
  redo[key] = [];
  authoredHealth.set(applied.network, {
    issues: applied.issues,
    warnings: applied.warnings,
  });
  putPlan(key, applied.network);
  await syncPlanRows();
  syncHistory();
  await release();
  await select(key === sc.activeKey ? "active" : "compare", "plans");
  say(
    `${planName(key)} now picks on ${from}${through ? ` and runs through ${through}` : ""}.`,
  );
}

/// A published pick stays published. This drops the copy here and its undo history.
export async function deletePlan(key: string): Promise<void> {
  if (!getAllPlans()[key]) return;
  const name = planName(key);
  removePlan(key);
  delete undo[key];
  delete redo[key];
  await syncPlanRows();
  await release();
  if (sc.compareKey === key) sc.compareKey = "";
  if (sc.activeKey === key) {
    sc.activeKey = "";
    const next = sc.plans.find((p) => p.loaded)?.key ?? sc.plans[0]?.key;
    if (next) await openPlan(next);
    else say("Load a GTFS feed to begin.");
  } else {
    await select("compare", "plans");
  }
  say(`Removed "${name}" from this device.`);
}

export async function setCompare(key: string): Promise<void> {
  if (key && !(await ensureLoaded(key))) return;
  sc.compareKey = key;
  await step("Comparing…", () => select("compare"));
  say(
    key
      ? `${planName(sc.activeKey)} against ${planName(key)}.`
      : `${planName(sc.activeKey)}, compared with nothing.`,
  );
}

export async function fork(
  name: string,
  effectiveFrom: string,
  through = "",
): Promise<void> {
  const doc = active();
  if (!doc || !name.trim() || !effectiveFrom) {
    say("A new plan needs a name and the day it starts.", true);
    return;
  }
  const from = sc.activeKey;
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
  await syncPlanRows();
  sc.stage = "calendar";
  sc.compareKey = from;
  await openPlan(key);
  say(
    `Started "${name.trim()}" from ${planName(from)}. Changes go into it; ${planName(from)} stays as it is.`,
  );
}

export function periodStart(): string {
  return periodFrom();
}

export function setStage(stage: Stage): Promise<void> {
  sc.stage = stage;
  return select("stage");
}

export function selectPattern(pattern: string): Promise<void> {
  sc.pattern = pattern;
  return select();
}

export function setOverview(view: Overview): Promise<void> {
  sc.overview = view;
  return select("overview");
}

export function openRoute(route: string): Promise<void> {
  if (sc.route !== route) {
    sc.pattern = "";
    sc.selectedStop = "";
    sc.selectedTrip = "";
    sc.stop = "";
  }
  sc.route = route;
  sc.stage = "route";
  return select("route", "stop", "stage");
}

export function openStop(stop: string): Promise<void> {
  sc.stopOpen = stop;
  sc.stage = "stops";
  return select("stop-open", "stage");
}

export function openVisit(
  route: string,
  direction: string | null,
): Promise<void> {
  if (sc.route !== route) {
    sc.selectedStop = "";
    sc.selectedTrip = "";
    sc.stop = "";
  }
  sc.route = route;
  sc.direction = direction;
  sc.stage = "route";
  return select("route", "direction", "stop", "stage");
}

export function closeRoute(): Promise<void> {
  sc.route = "";
  sc.pattern = "";
  sc.direction = null;
  sc.routeDetail = null;
  sc.timetable = null;
  sc.selectedStop = "";
  sc.selectedTrip = "";
  sc.stop = "";
  sc.editing = false;
  return select("route", "direction", "stop");
}

export async function startNewRoute(): Promise<void> {
  await closeRoute();
  sc.creating = true;
  sc.newRouteProblems = [];
  sc.stage = "route";
  await select("stage");
  await readNewRouteOptions();
}

export function endNewRoute(): Promise<void> {
  sc.creating = false;
  sc.newRouteProblems = [];
  return select("stage");
}

/// The stops document's stops count when they are in service or on their way (planned, permitted, built) by the pick date.
async function readNewRouteOptions(): Promise<void> {
  const doc = active();
  if (!doc) return;
  const [own, keys, routes] = await Promise.all([
    ask("directory", "stops", { network_hash: docOf(doc), limit: null }),
    ask("directory", "service_keys", { network_hash: docOf(doc) }),
    ask("directory", "routes", { network_hash: docOf(doc) }),
  ]);
  const stops: NewRouteStop[] = own.stops.map((x) => ({
    value: x.stop_id,
    label: x.name || x.stop_id,
    sub: x.stop_id,
    fromStops: false,
  }));
  const record = held.stops;
  if (record) {
    const theirs = await ask("stops", "stops_on", {
      stops_hash: record,
      date: periodFrom(),
      statuses: ["planned", "permitted", "built", "in_service"],
      outside_network_hash: docOf(doc),
    });
    for (const x of theirs.stops) {
      const name = x.name || x.stop_id;
      stops.push({
        value: x.stop_id,
        label: name,
        sub: `${x.stop_id} · ${x.status.replace("_", " ")} in the stops record`,
        fromStops: true,
      });
    }
  }
  sc.newRoute = {
    stops,
    keys: keys.keys.map((k) => ({ id: k.id, name: k.name })),
    routeIds: routes.routes.map((r) => r.route_id),
  };
}

/// Each stop that the stops document holds and the plan does not is taken in with its record on the pick date. Refused whole, said beside the task.
export async function createRoute(spec: NewRouteSpec): Promise<void> {
  const doc = active();
  if (!doc || !sc.newRoute) return;
  if (!editable()) {
    sc.newRouteProblems = [
      `${planName(sc.activeKey)} does not change: fork it (Plan & calendar) and add the route to the fork.`,
    ];
    return;
  }
  sc.newRouteProblems = [];
  const edits: NetworkEdit[] = [];
  const record = held.stops;
  if (record) {
    try {
      const take = await ask("stops", "take_stops", {
        network_hash: docOf(doc),
        stops_hash: record,
        stop_ids: spec.directions.flatMap((d) => d.stops),
        on: periodFrom(),
      });
      edits.push(...take.edits);
    } catch (e) {
      sc.newRouteProblems = [`Not created: ${messageOf(e)}`];
      return;
    }
  }
  edits.push({
    edit: "create_route",
    id: spec.id,
    name: spec.name,
    long_name: spec.longName,
    directions: spec.directions.map((d) => ({
      id: d.id,
      name: d.name,
      stops: d.stops,
      run_secs: d.runSecs,
    })),
    trips: spec.trips.map((t) => ({
      direction: t.direction,
      service_type: t.serviceType,
      first_secs: t.firstSecs,
      last_secs: t.lastSecs,
      every_secs: t.everySecs,
    })),
  });
  if (!(await available("author"))) {
    sc.newRouteProblems = [
      "The authoring capability did not load — changes are off.",
    ];
    return;
  }
  let applied;
  try {
    applied = await ask("author", "apply", { network_hash: docOf(doc), edits });
  } catch (e) {
    sc.newRouteProblems = [`Not created: ${messageOf(e)}`];
    return;
  }
  docs.set(
    applied.network,
    produced("network", applied.network, "author", applied.network_hash),
  );
  (undo[sc.activeKey] ??= []).push(doc);
  redo[sc.activeKey] = [];
  sc.creating = false;
  sc.newRoute = null;
  await adopt(
    applied.network,
    { issues: applied.issues, warnings: applied.warnings },
    `Route ${spec.name || spec.id} created.`,
  );
  await openRoute(spec.id);
}

export function showBlock(block: string): Promise<void> {
  sc.block = block;
  sc.blockTrips = null;
  sc.stage = "resources";
  return select("block", "stage");
}

export async function showGroup(group: string): Promise<void> {
  sc.group = group;
  syncEditType();
  sc.stage = "route";
  await closeRoute();
  return select("group", "stage");
}

export function openBlock(block: string): Promise<void> {
  sc.block = sc.block === block ? "" : block;
  if (!sc.block) sc.blockTrips = null;
  return select("block");
}

export function openHub(stop: string): Promise<void> {
  sc.stop = stop;
  return select("stop");
}

export const calendar = {
  toggleDay: (
    id: string,
    day: "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun",
  ) => change([{ edit: "toggle_service_day", id, day }]),
  addRange: (id: string, start: string, end: string) =>
    change([
      {
        edit: "add_service_range",
        id,
        ...(start ? { start } : {}),
        ...(end ? { end } : {}),
      },
    ]),
  setRange: (id: string, index: number, start: string, end: string) =>
    change([{ edit: "set_service_range", id, index, start, end }]),
  removeRange: (id: string, index: number) =>
    change([{ edit: "remove_service_range", id, index }]),
  setException: (id: string, date: string, state: "added" | "removed") =>
    change([{ edit: "set_service_exception", id, date, state }]),
  removeException: (id: string, date: string) =>
    change([{ edit: "remove_service_exception", id, date }]),
  rename: (id: string, name: string) =>
    change([{ edit: "update_service_type", id, name }]),
  add: () => change([{ edit: "add_service_type", from: periodFrom() }]),
  remove: (id: string) => change([{ edit: "remove_service_type", id }]),
  move: (patternTrips: string[], to: string) =>
    change(
      patternTrips.map((id) => ({
        edit: "set_pattern_trips_refs" as const,
        id,
        service_type: to,
      })),
    ),
};

export async function adoptBlocks(): Promise<void> {
  const edits = sc.suggestion?.edits ?? [];
  if (edits.length) await change(edits);
}

export async function publishPlan(): Promise<void> {
  const doc = active();
  if (!doc) return;
  sc.published = null;
  sc.publishRefused = [];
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
        sc.published = outcome.body as { plans_hash: string };
        await inputs.read(...WRITTEN);
        await select("plans");
        say(
          `Published "${doc.plan?.name}": it takes effect ${doc.plan?.effective_from}. It no longer changes; fork it to change it.`,
        );
        return;
      }
      await discardWrite(outcome.key);
      if (outcome.status === 422) {
        const answer = (outcome.reasons ?? {}) as {
          issues?: object[];
          refusals?: object[];
        };
        sc.publishRefused = [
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
  await inputs.read(...WRITTEN);
  say("A publish that waited on this device was sent.");
}

/// A published pick that could not be read is said, never shown as none.
export function label(input: string): string {
  return inputLabel(sc.inputs[input]);
}

/// A waypoint of a line being drawn: where it was put, and its street
/// position when the streets hold one near it.
export type Waypoint = { at: Coord; pos: StreetPosition | null };

/// One leg of a line being drawn, to the waypoint `at`. It follows the
/// streets (cap-streets `snap` and `route`) when the published streets
/// place both ends and join them; else it is the straight line, drawn
/// freehand.
export async function traceLeg(
  from: Waypoint | null,
  at: Coord,
): Promise<{ to: Waypoint; points: Coord[]; toConfirm: StreetUse[]; streeted: boolean }> {
  const hash = streets;
  const snapped = hash
    ? (await ask("streets", "snap", { streets_hash: hash, lat: at.lat, lon: at.lon }))
        .position
    : null;
  const to: Waypoint = {
    at: snapped ? { lat: snapped.lat, lon: snapped.lon } : at,
    pos: snapped,
  };
  if (!from) return { to, points: [to.at], toConfirm: [], streeted: !!snapped };
  if (hash && from.pos && snapped) {
    const leg = await ask("streets", "route", {
      streets_hash: hash,
      from: from.pos,
      to: snapped,
    });
    if (leg.points.length)
      return {
        to,
        points: leg.points.map((p) => ({ lat: p.lat, lon: p.lon })),
        toConfirm: leg.to_confirm,
        streeted: true,
      };
  }
  return { to, points: [to.at], toConfirm: [], streeted: false };
}
