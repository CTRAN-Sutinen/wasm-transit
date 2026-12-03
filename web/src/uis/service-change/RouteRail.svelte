<script lang="ts">
  import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
  import type { RouteFrequency } from "../../types/RouteFrequency";
  import { waitStrength } from "../../system/renderers/designFormat";
  import { roving } from "../../system/primitives/roving";
  import Button from "../../system/primitives/Button.svelte";

  let {
    routes,
    frequency,
    changed,
    selected,
    canAdd,
    onroute,
    onnew,
  }: {
    routes: DirectoryRoute[];
    frequency: RouteFrequency | null;
    changed: string[];
    selected: string;
    canAdd: boolean;
    onroute: (route: string) => void;
    onnew: () => void;
  } = $props();

  let filter = $state("");
  const shown = $derived.by(() => {
    const f = filter.trim().toLowerCase();
    if (!f) return routes;
    return routes.filter((r) =>
      [r.route_id, r.name, r.long_name ?? ""].some((t) =>
        t.toLowerCase().includes(f),
      ),
    );
  });
  const hoursOf = $derived(
    new Map((frequency?.routes ?? []).map((r) => [r.route_id, r.hours])),
  );
  const span = $derived.by(() => {
    const all = (frequency?.routes ?? []).flatMap((r) =>
      r.hours.map((h) => h.hour),
    );
    if (!all.length) return [];
    const [lo, hi] = [Math.min(...all), Math.max(...all)];
    return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  });
  const entry = $derived(
    shown.some((r) => r.route_id === selected)
      ? selected
      : (shown[0]?.route_id ?? ""),
  );

  function shade(route: string, hour: number): string {
    const h = hoursOf.get(route)?.find((x) => x.hour === hour);
    if (!h || !h.departures) return "transparent";
    if (h.longest_gap_secs == null) return "var(--line)";
    const s = waitStrength(h.longest_gap_secs);
    return `color-mix(in oklab, #1d4ed8 ${Math.round(s * 100)}%, var(--surface))`;
  }
</script>

<aside class="rail" aria-label="Routes" data-testid="route-rail">
  <div class="top">
    <input
      type="search"
      placeholder="Find a route…"
      aria-label="Find a route"
      bind:value={filter}
      data-testid="route-filter"
    />
    <Button
      size="sm"
      variant="primary"
      onclick={onnew}
      disabled={!canAdd}
      title={canAdd ? "" : "A published plan does not change: fork it first"}
      data-testid="new-route-start"
    >
      New route
    </Button>
  </div>
  <div class="list" role="radiogroup" aria-label="Routes" use:roving>
    {#each shown as r (r.route_id)}
      <button
        type="button"
        role="radio"
        aria-checked={r.route_id === selected}
        tabindex={r.route_id === entry ? 0 : -1}
        class:on={r.route_id === selected}
        onclick={() => onroute(r.route_id)}
        data-testid="route-rail-row"
      >
        <span class="name">
          <b>{r.name}</b>
          {#if changed.includes(r.route_id)}<span
              class="changed"
              title="This plan changes the route">changed</span
            >{/if}
        </span>
        {#if r.long_name}<span class="long">{r.long_name}</span>{/if}
        {#if span.length}
          <span class="strip" aria-hidden="true">
            {#each span as hour (hour)}<i
                style="background:{shade(r.route_id, hour)}"
              ></i>{/each}
          </span>
        {/if}
      </button>
    {:else}
      <p class="muted">No route matches.</p>
    {/each}
  </div>
</aside>

<style>
  .rail {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-height: 0;
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    padding: 0.5rem;
  }
  .top {
    display: flex;
    gap: 0.4rem;
  }
  .top input {
    flex: 1;
    min-width: 0;
  }
  .list {
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    min-height: 0;
  }
  .list button {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.15rem;
    text-align: left;
    padding: 0.35rem 0.5rem;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    cursor: pointer;
  }
  .list button:hover {
    background: var(--hover);
  }
  .list button.on {
    background: var(--accent-soft);
    box-shadow: inset 3px 0 0 var(--accent);
  }
  .name {
    display: flex;
    gap: 0.4rem;
    align-items: baseline;
  }
  .changed {
    font-size: 0.75em;
    color: var(--accent);
  }
  .long {
    font-size: 0.8em;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .strip {
    display: flex;
    height: 6px;
    gap: 1px;
  }
  .strip i {
    flex: 1;
  }
  .muted {
    color: var(--muted);
    padding: 0.5rem;
  }
</style>
