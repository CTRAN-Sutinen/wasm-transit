// The planner's authoring path, shared by the service-design and service-change
// hosts. A host builds it once over its `$state` object (`authoring`) and
// passes the few things that differ between the two planners (the answer
// read, the change guard, the export's pick set). Each host's file names the
// rest. Only the host layer imports this file.

import {
  ask,
  available,
  Doc,
  keep,
  produced,
  publishedPlanSet,
  readManifest,
  servedNetworkValue,
  type DeploymentManifest,
} from "../engine";
import { getAllPlans, putPlan, tookPlan } from "../plans.svelte";
import {
  discardWrite,
  heldWrites,
  outbox,
  retryWrite,
  sendWaiting,
} from "../outbox.svelte";
import {
  applyBuild,
  loggedReader,
  messageOf,
  pageActions,
  reason,
  setAgencyZone,
  type PageState,
  type Reader,
} from "./kit";
import { withStopVersions } from "./picks";
import type { Boundary } from "../types/Boundary";
import type { Network } from "../types/Network";
import type { NetworkEdit } from "../types/NetworkEdit";
import type { NetworkError } from "../types/NetworkError";
import type { NetworkWarning } from "../types/NetworkWarning";
import type { PublishedPlans } from "../types/cap_plans/PublishedPlans";

// A stored plan on its way through the declared read: `migrate.migrate`
// brings it to the version this build reads, and `author.apply` with no
// edits answers its canonical document.
export type Reading = {
  key: string;
  stored: unknown;
  doc: Doc<Network>;
  migrated: boolean;
};

type HourWindow = { from: number; to: number };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const WRITTEN = ["manifest", "plans", "stops"];

export const POLL_MS = 30_000;

// The planner's `$state` fields that the authoring path reads and writes.
export type AuthoringPage = PageState & {
  activeKey: string;
  compareKey: string;
  group: string;
  editType: string;
  route: string;
  direction: string | null;
  selectedStop: string;
  window: { from: number; to: number } | null;
  editing: boolean;
  selectedTrip: string;
  issues: NetworkError[];
  warnings: NetworkWarning[];
  canUndo: boolean;
  canRedo: boolean;
  exported: string;
  published: { plans_hash: string } | null;
  publishRefused: object[];
};

// What a host owns: its answer reads and its own state that the path asks.
export type AuthoringHost = {
  select: (...inputs: string[]) => Promise<void>;
  groupMembers: () => string[];
  retryRequest: () => Promise<void>;
  extraDocs: () => (Doc | null)[];
  picks: () => PublishedPlans | null;
  stopsHeld: () => Doc | null;
  answering: string;
  proposal: string;
  refuse: (doc: Network) => string | null;
};

export function authoring(page: AuthoringPage, host: AuthoringHost) {
  const {
    select,
    groupMembers,
    retryRequest,
    extraDocs,
    picks,
    stopsHeld,
    answering,
    proposal,
    refuse,
  } = host;
  const { say, act, step } = pageActions(page);

  /// The health node adopts these instead of registering the authored document in cap-network to ask again.
  const authoredHealth = new WeakMap<
    Network,
    { issues: NetworkError[]; warnings: NetworkWarning[] }
  >();

  const docs = new WeakMap<Network, Doc<Network>>();

  const undo: Record<string, Network[]> = {};

  const redo: Record<string, Network[]> = {};

  const reading: { active: Reading | null; compare: Reading | null } = {
    active: null,
    compare: null,
  };

  function active(): Network | null {
    return getAllPlans()[page.activeKey] ?? null;
  }

  function baseline(): Network | null {
    return getAllPlans()[page.compareKey] ?? null;
  }

  function docOf(network: Network): Doc<Network> {
    let doc = docs.get(network);
    if (!doc) docs.set(network, (doc = new Doc("network", { value: network })));
    return doc;
  }

  async function readStoredSet(
    stored: unknown,
  ): Promise<Record<string, unknown>> {
    return (await ask("network", "stored_plans", { document: stored })).plans;
  }

  /// Every `apply` creates a network, and networks are durable, so without this a session would hold every version it made. A version on the undo stack is dropped too, and undo registers it again (the engine's recovery).
  function release(): Promise<void> {
    return keep([...Object.values(getAllPlans()).map(docOf), ...extraDocs()]);
  }

  function syncHistory(): void {
    page.canUndo = (undo[page.activeKey]?.length ?? 0) > 0;
    page.canRedo = (redo[page.activeKey]?.length ?? 0) > 0;
  }

  function read(
    key: string,
    stored: unknown,
    a: { document: unknown; document_hash: string; from: number; to: number },
  ): Reading {
    return {
      key,
      stored,
      doc: produced(
        "network",
        a.document as Network,
        "migrate",
        a.document_hash,
      ),
      migrated: a.from !== a.to,
    };
  }

  async function took(
    r: Reading | null,
    a: { network: Network; network_hash: string },
  ): Promise<void> {
    if (!r) return;
    docs.set(
      a.network,
      produced("network", a.network, "author", a.network_hash),
    );
    await tookPlan(r.key, r.stored, a.network, r.migrated);
  }

  async function apply(doc: Network, edits: NetworkEdit[]) {
    if (!(await available("author"))) {
      say("The authoring capability did not load — changes are off.", true);
      return null;
    }
    try {
      const applied = await ask("author", "apply", {
        network_hash: docOf(doc),
        edits,
      });
      docs.set(
        applied.network,
        produced("network", applied.network, "author", applied.network_hash),
      );
      return applied;
    } catch (e) {
      say(`Change refused: ${messageOf(e)}`, true);
      return null;
    }
  }

  async function adopt(
    next: Network,
    health: { issues: NetworkError[]; warnings: NetworkWarning[] } | null,
    done: string,
  ): Promise<void> {
    if (health) authoredHealth.set(next, health);
    putPlan(page.activeKey, next);
    // The last export and publish answered the version before this one.
    page.exported = "";
    page.published = null;
    page.publishRefused = [];
    delete page.frames.Export;
    delete page.frames.Publish;
    syncHistory();
    await release();
    await step(answering, () => select("active"));
    changeStatus(done);
  }

  /// The base import is never edited in place. Changing an unframed plan asks for a fork first.
  async function change(edits: NetworkEdit[]): Promise<boolean> {
    return (await changed(edits)) !== null;
  }

  /// `change`, answering what the edits touched; null when nothing changed.
  async function changed(edits: NetworkEdit[]) {
    const doc = active();
    if (!doc) return null;
    const refusal = refuse(doc);
    if (refusal !== null) {
      say(refusal, true);
      return null;
    }
    const applied = await apply(doc, edits);
    if (!applied) return null;
    (undo[page.activeKey] ??= []).push(doc);
    redo[page.activeKey] = [];
    await adopt(
      applied.network,
      { issues: applied.issues, warnings: applied.warnings },
      "Changed.",
    );
    return applied.touched;
  }

  async function undoChange(): Promise<void> {
    const prev = undo[page.activeKey]?.pop();
    const doc = active();
    if (!prev || !doc) return;
    (redo[page.activeKey] ??= []).push(doc);
    await adopt(prev, null, "Undone.");
  }

  async function redoChange(): Promise<void> {
    const next = redo[page.activeKey]?.pop();
    const doc = active();
    if (!next || !doc) return;
    (undo[page.activeKey] ??= []).push(doc);
    await adopt(next, null, "Redone.");
  }

  /// A gesture acts on one service type, the member the panel names.
  function where() {
    return {
      route: page.route,
      direction: page.direction ?? undefined,
      service_type: page.editType,
    };
  }

  /// A frequency target is not here. What it keeps of the trips already there is D-54, and the op's rigid grid is QAF-90.
  const gestures = {
    span: (first_secs: number | null, last_secs: number | null) =>
      change([
        {
          edit: "set_span",
          ...where(),
          first_secs: first_secs ?? undefined,
          last_secs: last_secs ?? undefined,
        },
      ]),
    running: (from_secs: number, to_secs: number, delta_secs: number) =>
      change([
        {
          edit: "adjust_running_time",
          ...where(),
          from_secs,
          to_secs,
          delta_secs,
        },
      ]),
    /// `row` holds the pattern's trips under the edit key. Null makes that row
    /// in the same change.
    addTrip: (pattern: string, row: string | null, start_secs: number) => {
      const id = row ?? `${page.editType}:${pattern}`;
      const make: NetworkEdit[] = row
        ? []
        : [
            {
              edit: "upsert_pattern_trips",
              id,
              pattern_trips: { pattern, service_type: page.editType, trips: [] },
            },
          ];
      return change([...make, { edit: "add_trip", pattern_trips: id, start_secs }]);
    },
    retime: (trip: string, to_secs: number) =>
      change([{ edit: "retime_trip", trip, to_secs }]),
    removeTrip: (trip: string) =>
      change([{ edit: "remove_trip", trip }]).then((ok) => {
        if (ok) page.selectedTrip = "";
        return ok;
      }),
    renameRoute: (route: string, name: string, longName: string) => {
      const current = active()?.routes[route];
      if (!current) return Promise.resolve(false);
      return change([
        {
          edit: "upsert_route",
          id: route,
          route: { ...current, name, long_name: longName || undefined },
        },
      ]);
    },
    retireRoute: (route: string) => change([{ edit: "retire_route", route }]),
    insertStop: (stop: string, after: string) =>
      change([
        {
          edit: "insert_direction_stop",
          route: page.route,
          direction: page.direction ?? undefined,
          stop,
          after,
        },
      ]),
    removeStop: (stop: string) =>
      change([
        {
          edit: "remove_direction_stop",
          route: page.route,
          direction: page.direction ?? undefined,
          stop,
        },
      ]).then(() => {
        page.selectedStop = "";
      }),
    replaceStop: (from: string, to: string) =>
      change([{ edit: "replace_stop", from, to }]),
    withdrawStop: (stop: string) =>
      change([{ edit: "withdraw_stop", stop }]),
    serveStop: (stop: string, pattern: string | null) =>
      change([
        {
          edit: "serve_stop",
          route: page.route,
          direction: page.direction ?? undefined,
          stop,
          pattern: pattern ?? undefined,
        },
      ]),
    removePatternStop: (pattern: string, index: number) =>
      change([{ edit: "remove_pattern_stop", pattern, index }]),
    drawAlignment: (
      pattern: string,
      points: { lat: number; lon: number }[],
      redraw: "one" | "all",
    ) =>
      changed([{ edit: "draw_alignment", pattern, points, redraw }]).then(
        (touched) =>
          touched?.filter((t) => t.kind === "pattern").map((t) => t.id) ?? null,
      ),
  };

  function sendNow(): Promise<void> {
    return sendWaiting();
  }

  async function retryHeld(key: string): Promise<void> {
    await retryWrite(key);
  }

  function discardHeld(key: string): Promise<void> {
    return discardWrite(key);
  }

  /// The plans live on the device, so a reload keeps them. It waits while a change is under way.
  function applyUpdate(): void {
    if (page.busy) return;
    applyBuild();
  }

  /// Errors are never cached.
  function retry(): Promise<void> {
    return retryRequest();
  }

  function why(frame: string): string {
    return reason(page.frames[frame]);
  }

  function selectGroup(group: string): Promise<void> {
    page.group = group;
    syncEditType();
    return select("group");
  }

  function selectDirection(direction: string | null): Promise<void> {
    page.direction = direction;
    page.selectedStop = "";
    return select("direction");
  }

  function setEditType(type: string): void {
    page.editType = type;
  }

  function selectTimetableStop(stop: string): void {
    page.selectedStop = page.selectedStop === stop ? "" : stop;
  }

  function toggleEdit(): void {
    page.editing = !page.editing;
  }

  function selectTrip(key: string): void {
    page.selectedTrip = key;
  }

  function setWindow(window: HourWindow | null): Promise<void> {
    page.window = window;
    return select("window");
  }

  function syncEditType(): void {
    const members = groupMembers();
    if (!members.includes(page.editType)) page.editType = members[0] ?? "";
  }

  /// A change that breaks a block says so where the planner made it, not only on the Proposal view.
  function changeStatus(done: string): void {
    const health =
      page.issues.length || page.warnings.length
        ? `The plan now has ${plural(page.issues.length, "issue")} and ${plural(page.warnings.length, "warning")} (${proposal}).`
        : "The plan has no issues.";
    say(`${done} ${health}`, page.issues.length > 0);
  }

  async function exportPlan(): Promise<void> {
    const doc = active();
    if (!doc) return;
    await act(
      "Export",
      () => (page.exported = ""),
      async () => {
        // the export carries the stops' history over the plan's period
        const out = await ask("network", "export", {
          network_hash: await withStopVersions(
            docOf(doc),
            picks(),
            stopsHeld(),
          ),
        });
        const bytes = Uint8Array.from(atob(out.zip_b64), (c) =>
          c.charCodeAt(0),
        );
        const link = document.createElement("a");
        link.href = URL.createObjectURL(
          new Blob([bytes], { type: "application/zip" }),
        );
        link.download = `${doc.plan?.name || "network"}.zip`;
        link.click();
        URL.revokeObjectURL(link.href);
        page.exported = out.feed_hash;
      },
    );
  }

  return {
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
    change,
    undoChange,
    redoChange,
    where,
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
    syncEditType,
    changeStatus,
    exportPlan,
  };
}

/// What a planner page holds of its deployment: the manifest, the documents that it pins, and the base network that a first plan forks.
export type PlannerHeld = {
  manifest: DeploymentManifest | null;
  plans: PublishedPlans | null;
  plansPin: string | null;
  stops: Doc | null;
  base: { network: Doc<Network>; boundary: Doc<Boundary> } | null;
};

export function plannerHeld(): PlannerHeld {
  return {
    manifest: null,
    plans: null,
    plansPin: null,
    stops: null,
    base: null,
  };
}

/// The planner pages' readers. `plansAdopted` runs after the published plan set lands.
export function plannerReaders(
  held: PlannerHeld,
  plansAdopted: () => void | Promise<void> = () => {},
): Record<string, Reader<any>> {
  return {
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
      adopt: (m: DeploymentManifest | null) => {
        held.manifest = m;
        setAgencyZone(m?.timezone);
      },
    },
    plans: {
      read: async ({ signal, held: kept }) => {
        const manifest = held.manifest;
        if (!manifest) throw new Error("the deployment's manifest is not read");
        const pin = manifest.plans_hash;
        if (!pin) return null;
        if (kept && held.plansPin === pin) return { value: kept, key: pin };
        const set = await publishedPlanSet({ manifest, signal });
        held.plansPin = set ? pin : null;
        return set ? { value: set, key: pin } : null;
      },
      adopt: async (set: PublishedPlans | null) => {
        held.plans = set;
        await plansAdopted();
      },
    },
    stops: loggedReader(
      () => held.manifest,
      "stops",
      (doc) => void (held.stops = doc),
    ),
    network: {
      // The base that a first plan forks. Read only while the device holds no plan.
      read: async ({ signal }) => {
        if (Object.keys(getAllPlans()).length) return null;
        const got = await servedNetworkValue(signal);
        return got ? { value: got, key: got.network.pin ?? "" } : null;
      },
      adopt: (got) => void (held.base = got),
    },
  };
}
