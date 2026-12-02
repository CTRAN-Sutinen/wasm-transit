// The plan set is keyed by a store id. The sync identity inside a document
// is `plan.id`, which is empty on unversioned imports. IndexedDB holds the
// set as one `PlanSet` document, so plans survive reloads.

import { idbGet, idbSet } from "./idb";
import { keepRecord } from "./documents.svelte";
import type { Network } from "./types/Network";
import type { PlanSet } from "./types/PlanSet";

let plans = $state.raw<Record<string, Network>>({});
let activePlanId = $state.raw<string>("");

export function getAllPlans(): Record<string, Network> {
  return plans;
}

export function getActivePlanId(): string {
  return activePlanId;
}

export function putPlan(id: string, doc: Network): void {
  plans = { ...plans, [id]: doc };
  readPlans.add(id);
  void persistPlans();
}

/** The active plan id is the host's to move. */
export function removePlan(id: string): void {
  if (!(id in plans)) return;
  const { [id]: _, ...rest } = plans;
  plans = rest;
  readPlans.delete(id);
  void persistPlans();
}

export function setActivePlan(id: string): void {
  activePlanId = id;
  localStorage.setItem(ACTIVE_PLAN_KEY, id);
}

const PLANS_KEY = "transit:plans";
const ACTIVE_PLAN_KEY = "transit:active-plan";
let plansWrite: Promise<unknown> = Promise.resolve();
const readPlans = new Set<string>();

/** Matches transit-network `PLAN_SET_VERSION`. */
const PLAN_SET_VERSION = 1;

let storedSet: unknown = undefined;
let storedSetKept = false;

async function keepStoredSet(): Promise<void> {
  if (storedSetKept || storedSet === undefined) return;
  storedSetKept = true;
  try {
    await keepRecord("plan_set", JSON.stringify(storedSet), PLAN_SET_VERSION);
  } catch (e) {
    console.warn("the plan set from before the migration was not kept:", e);
  }
}

/** Set when the stored set is of another kind or a newer version. The page
 * then never writes over it. */
let storeRefused = false;

function persistPlans(): void {
  if (storeRefused) return;
  const set: PlanSet = {
    kind: "plan_set",
    schema_version: PLAN_SET_VERSION,
    plans,
  };
  plansWrite = plansWrite
    .then(() => idbSet(PLANS_KEY, set))
    .catch((e) => console.warn("plan persistence failed:", e));
}

/** `readSet` reads the stored set through network `stored_plans`. Each
 * plan is read on first use (`unreadPlan`). */
export async function restorePlans(
  readSet: (stored: unknown) => Promise<Record<string, unknown>>,
): Promise<void> {
  try {
    const raw = await idbGet(PLANS_KEY);
    storedSet = raw;
    let stored: Record<string, unknown> | null = null;
    if (raw !== undefined) {
      try {
        stored = await readSet(raw);
      } catch (e) {
        storeRefused = true;
        throw e;
      }
    }
    if (stored) plans = stored as Record<string, Network>;
    const active = localStorage.getItem(ACTIVE_PLAN_KEY);
    if (active && plans[active]) {
      activePlanId = active;
    }
  } catch (e) {
    console.warn("plan restore failed:", e);
  }
}

/** A stored plan that no module has read yet, or null. The host's declared
 * answers read it (`migrate.migrate`, then `author.apply`) and give the
 * answer to `tookPlan`. Each read is a whole-document round trip through a module, so
 * a host that opens few of many plans reads only those. Plan metadata
 * (`plan`) reads the same in every stored shape, so a host may list plans
 * before reading them. */
export function unreadPlan(id: string): Network | null {
  return readPlans.has(id) ? null : (plans[id] ?? null);
}

/** `stored` is the document that the read began from. A plan replaced
 * since keeps its new document. */
export async function tookPlan(
  id: string,
  stored: unknown,
  network: Network,
  migrated: boolean,
): Promise<void> {
  if (migrated) await keepStoredSet();
  if (plans[id] === stored) plans = { ...plans, [id]: network };
  readPlans.add(id);
}

/** A plan that the modules refuse is kept as stored, and not read again. */
export function planUnreadable(id: string, e: unknown): void {
  console.warn(`stored plan ${id} could not be read:`, e);
  readPlans.add(id);
}
