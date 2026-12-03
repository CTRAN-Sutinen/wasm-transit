<script lang="ts">
  import type { Itinerary as Plan } from "../../types/Itinerary";
  import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
  import PlaceSearch from "../../system/renderers/PlaceSearch.svelte";
  import Itinerary from "../../system/renderers/Itinerary.svelte";
  import { roving } from "../../system/primitives/roving";
  import Button from "../../system/primitives/Button.svelte";
  import FormField from "../../system/primitives/Field.svelte";

  type Place = {
    id: string;
    name: string;
    lat?: number;
    lon?: number;
    detail?: string;
  };
  type Field = "search" | "from" | "to";
  type When = {
    mode: "now" | "depart" | "arrive" | "last";
    secs: number | null;
  };

  let {
    from,
    to,
    when,
    found,
    addresses = null,
    limit,
    plan,
    error = "",
    routes,
    here = false,
    onhere,
    picking = null,
    spots = false,
    addressable = false,
    onmap,
    off,
    searchOff,
    ontype,
    onpick,
    onclose,
    onswap,
    onwhen,
    onback,
  }: {
    from: Place | null;
    to: Place | null;
    when: When;
    found: { field: Field; text: string; places: Place[] } | null;
    addresses?: { field: Field; text: string; places: Place[] } | null;
    limit: number;
    plan: { itinerary: Plan | null; notice: string | null } | null;
    /// Planning failed. The panel says it could not plan and never reads "no trips".
    error?: string;
    routes: DirectoryRoute[];
    here?: boolean;
    onhere?: (field: "from" | "to") => void;
    picking?: "from" | "to" | null;
    spots?: boolean;
    addressable?: boolean;
    onmap?: (field: "from" | "to") => void;
    off: boolean;
    searchOff: boolean;
    ontype: (field: Field, text: string) => void;
    onpick: (field: "from" | "to", place: Place) => void;
    onclose: () => void;
    onswap: () => void;
    onwhen: (when: When) => void;
    onback: () => void;
  } = $props();

  const MODES = [
    { mode: "now", label: "Leave now" },
    { mode: "depart", label: "Leave at" },
    { mode: "arrive", label: "Arrive by" },
    { mode: "last", label: "Last bus" },
  ] as const;

  function hhmm(secs: number | null): string {
    if (secs == null) return "";
    return `${String(Math.floor(secs / 3600) % 24).padStart(2, "0")}:${String(Math.floor((secs % 3600) / 60)).padStart(2, "0")}`;
  }

  function secsOf(v: string): number | null {
    const m = /^(\d{1,2}):(\d{2})$/.exec(v);
    return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 : null;
  }

  function mode(m: When["mode"]) {
    if (m === "now" || m === "last") onwhen({ mode: m, secs: null });
    else
      onwhen({
        mode: m,
        secs: when.secs ?? secsOf(new Date().toTimeString().slice(0, 5)),
      });
  }

  const forField = (f: Field) => (found && found.field === f ? found : null);
  const addressesFor = (f: Field) =>
    addresses && addresses.field === f ? addresses : null;
</script>

<section class="trip" data-testid="trip-plan">
  <header>
    <button class="back" onclick={onback} aria-label="back">‹</button>
    <h2>Get there</h2>
  </header>

  <div class="ends">
    <div class="fields">
      <PlaceSearch
        label="From"
        placeholder={addressable ? "From — a stop or address" : "From — a stop"}
        icon="from"
        value={from?.name ?? ""}
        found={forField("from")}
        addresses={addressesFor("from")}
        {limit}
        off={searchOff}
        ontype={(t) => ontype("from", t)}
        onpick={(p) => onpick("from", p)}
        {onclose}
      />
      <PlaceSearch
        label="To"
        placeholder={addressable ? "To — a stop or address" : "To — a stop"}
        icon="to"
        value={to?.name ?? ""}
        found={forField("to")}
        addresses={addressesFor("to")}
        {limit}
        off={searchOff}
        ontype={(t) => ontype("to", t)}
        onpick={(p) => onpick("to", p)}
        {onclose}
      />
    </div>
    <button
      class="swap"
      onclick={onswap}
      aria-label="swap from and to"
      title="Swap"
    >
      <svg viewBox="0 0 24 24" width="20" height="20">
        <path
          d="M8 4v15m0 0l-3.5-3.5M8 19l3.5-3.5M16 20V5m0 0l-3.5 3.5M16 5l3.5 3.5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>
  </div>

  {#if onmap || (here && onhere)}
    <div class="choose" data-testid="choose-ends">
      {#each [["from", "Start", from], ["to", "Destination", to]] as const as [field, label, end] (field)}
        <div class="row">
          <span class="label">{label}</span>
          {#if here && onhere && end?.id !== "@here"}
            <Button
              variant="link"
              onclick={() => onhere(field)}
              aria-label={`${label}: my location`}
            >
              My location
            </Button>
          {/if}
          {#if onmap}
            <Button
              variant="link"
              aria-pressed={picking === field}
              aria-label={`${label}: choose on map`}
              onclick={() => onmap(field)}
            >
              {picking === field ? "Cancel" : "Choose on map"}
            </Button>
          {/if}
        </div>
      {/each}
    </div>
    {#if picking}
      <p class="picking" data-testid="picking">
        Tap the map to set your {picking === "from" ? "start" : "destination"} — {spots
          ? "a stop, or any spot"
          : "a stop"}.
      </p>
    {/if}
  {/if}

  <div class="when" role="radiogroup" aria-label="when" use:roving>
    {#each MODES as m (m.mode)}
      <button
        role="radio"
        aria-checked={when.mode === m.mode}
        tabindex={when.mode === m.mode ? 0 : -1}
        class:on={when.mode === m.mode}
        onclick={() => mode(m.mode)}
      >
        {m.label}
      </button>
    {/each}
  </div>
  {#if when.mode === "depart" || when.mode === "arrive"}
    <div class="time">
      <FormField label={when.mode === "depart" ? "Leave at" : "Arrive by"}>
        <input
          type="time"
          value={hhmm(when.secs)}
          onchange={(e) =>
            onwhen({ mode: when.mode, secs: secsOf(e.currentTarget.value) })}
        />
      </FormField>
    </div>
  {/if}

  {#if off}
    <p class="off">
      Trip planning is unavailable right now — the router capability did not
      load.
    </p>
  {:else if !from || !to}
    <p class="hint">
      Choose where you’re starting and where you’re going — type a stop, or tap
      one on the map and choose “Directions”.
    </p>
  {:else if from.id === to.id}
    <p class="hint">Those are the same place.</p>
  {:else if error}
    <p class="off" data-testid="plan-error" data-error={error}>
      Couldn’t plan this trip right now.
    </p>
  {:else if !plan}
    <div class="skeleton" role="progressbar" aria-label="planning the trip">
      <span></span><span></span>
    </div>
  {:else}
    <div class="answer" data-testid="plan-now">
      {#if plan.notice}
        <p class="notice" data-testid="plan-notice">
          <span aria-hidden="true">⤳</span>
          {plan.notice}
        </p>
      {/if}
      {#if plan.itinerary}
        {#if when.mode === "last"}<p class="label" data-testid="last-bus">
            The last trip today
          </p>{/if}
        <Itinerary
          itinerary={plan.itinerary}
          {routes}
          now={when.mode === "now"}
        />
      {:else if when.mode === "last" || when.mode === "arrive"}
        <p class="hint">
          No bus gets you to {to.name}
          {when.mode === "arrive" ? "by then" : "today"}.
        </p>
      {:else}
        <p class="hint">No more trips from {from.name} to {to.name} today.</p>
      {/if}
    </div>
  {/if}
</section>

<style>
  header {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
  }
  h2 {
    font-size: var(--type-lg);
    margin: 0;
  }
  .back,
  .swap {
    border: 0;
    background: none;
    color: var(--text);
    cursor: pointer;
    border-radius: var(--radius-lg);
    width: 2.25rem;
    height: 2.25rem;
    display: grid;
    place-items: center;
    font-size: var(--type-xl);
    line-height: 1;
    flex: none;
  }
  .back:hover,
  .swap:hover {
    background: var(--hover);
  }
  .ends {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .fields {
    flex: 1;
    display: grid;
    gap: var(--space-2);
    min-width: 0;
  }
  .choose {
    display: grid;
    gap: var(--space-1);
    margin-top: var(--space-2);
  }
  .row {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
  }
  .label {
    font-size: var(--type-sm);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
    width: 6.5rem;
  }
  .picking {
    margin: var(--space-2) 0 0;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-lg);
    font-size: var(--type-sm);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
  }
  .when {
    display: flex;
    gap: var(--space-1);
    margin: var(--space-3) 0 var(--space-2);
    background: var(--hover);
    padding: var(--space-1);
    border-radius: var(--radius-lg);
  }
  .when button {
    flex: 1;
    border: 0;
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: var(--type-sm);
    font-weight: 600;
    padding: var(--space-2) var(--space-1);
    border-radius: var(--radius-lg);
    cursor: pointer;
    white-space: nowrap;
  }
  .when button.on {
    background: var(--surface);
    color: var(--text);
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
  }
  .time {
    margin: var(--space-1) 0 var(--space-2);
  }
  .answer {
    margin-top: var(--space-3);
  }
  .notice {
    margin: 0 0 var(--space-3);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-lg);
    font-size: var(--type-md);
    background: color-mix(in srgb, var(--warn) 14%, transparent);
    border-left: 4px solid var(--warn);
  }
  .label {
    margin: 0 0 var(--space-1);
    font-size: var(--type-sm);
    font-weight: 750;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--accent);
  }
  .hint {
    color: var(--muted);
    font-size: var(--type-md);
    line-height: 1.45;
  }
  .off {
    color: var(--bad);
    font-size: var(--type-md);
  }
  .skeleton {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3) 0;
  }
  .skeleton span {
    height: 2.8rem;
    border-radius: var(--radius-lg);
  }
</style>
