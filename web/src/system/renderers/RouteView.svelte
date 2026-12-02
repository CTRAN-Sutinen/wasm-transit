<script lang="ts">
  import type { RouteDetail } from "../../types/RouteDetail";
  import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
  import { routeColor } from "./rideFormat";
  import { roving } from "../primitives/roving";
  import RouteBadge from "./RouteBadge.svelte";

  const uid = crypto.randomUUID();

  let {
    route,
    info,
    off,
    onstop,
    onback,
  }: {
    route: DirectoryRoute | null;
    info: { detail: RouteDetail | null } | null;
    off: boolean;
    onstop: (stop: { id: string; name: string }) => void;
    onback: () => void;
  } = $props();

  let direction = $state(0);
  $effect(() => {
    void route?.route_id;
    direction = 0;
  });

  const directions = $derived(
    (info?.detail?.directions ?? []).filter((d) => d.variants.length),
  );
  const color = $derived(routeColor(route?.color));
</script>

<section
  class="route"
  data-testid="route-view"
  style:--route={color}
  style:--route-text={color ? "#fff" : null}
>
  <header>
    <button class="back" onclick={onback} aria-label="back">‹</button>
    {#if route}
      <span class="badge">
        <RouteBadge name={route.name} color={route.color ?? null} />
      </span>
      <h2>{route.long_name ?? route.name}</h2>
    {/if}
  </header>

  {#if off}
    <p class="off">The route directory is unavailable right now.</p>
  {:else if !info}
    <div class="skeleton" role="progressbar" aria-label="loading">
      <span></span><span></span><span></span>
    </div>
  {:else if !info.detail}
    <p class="quiet">This route isn’t in the network.</p>
  {:else}
    <p class="hint">
      Its buses are highlighted on the map. Tap a stop to see what leaves it.
    </p>
    {#if directions.length > 1}
      <div class="tabs" role="tablist" aria-label="Direction" use:roving>
        {#each directions as d, i (d.direction ?? i)}
          <button
            role="tab"
            id="{uid}-tab-{i}"
            aria-controls="{uid}-panel"
            aria-selected={direction === i}
            tabindex={direction === i ? 0 : -1}
            class:on={direction === i}
            onclick={() => (direction = i)}
          >
            {d.name}
          </button>
        {/each}
      </div>
    {/if}
    <div
      id="{uid}-panel"
      role={directions.length > 1 ? "tabpanel" : undefined}
      aria-labelledby={directions.length > 1
        ? `${uid}-tab-${direction}`
        : undefined}
    >
      {#each directions[direction]?.variants ?? [] as v, i (v.patterns.join(","))}
        <details class="variant" open={i === 0} data-testid="route-variant">
          <summary>
            <span class="vname">{v.name}</span>
            <span class="count">{v.stops.length} stops</span>
          </summary>
          <ol class="line">
            {#each v.stops as s, j (s.place + ":" + j)}
              <li class:end={j === 0 || j === v.stops.length - 1}>
                <button onclick={() => onstop({ id: s.place, name: s.name })}>
                  {s.name}
                </button>
              </li>
            {/each}
          </ol>
        </details>
      {/each}
    </div>
  {/if}
</section>

<style>
  header {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-1);
  }
  h2 {
    font-size: var(--type-lg);
    margin: 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .back {
    border: 0;
    background: none;
    color: var(--text);
    cursor: pointer;
    border-radius: var(--radius-lg);
    width: 2.25rem;
    height: 2.25rem;
    font-size: var(--type-xl);
    line-height: 1;
    flex: none;
  }
  .back:hover {
    background: var(--hover);
  }
  .badge {
    flex: none;
  }
  .hint {
    color: var(--muted);
    font-size: var(--type-sm);
    margin: 0 0 var(--space-2);
  }
  .tabs {
    display: flex;
    gap: var(--space-1);
    background: var(--hover);
    padding: var(--space-1);
    border-radius: var(--radius-lg);
    margin-bottom: var(--space-2);
  }
  .tabs button {
    flex: 1;
    border: 0;
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: var(--type-sm);
    font-weight: 600;
    padding: var(--space-2);
    border-radius: var(--radius-lg);
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tabs button.on {
    background: var(--surface);
    color: var(--text);
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
  }
  .variant {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    padding: var(--space-1) var(--space-2);
    margin-bottom: var(--space-2);
  }
  summary {
    cursor: pointer;
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-1) 0;
    font-weight: 650;
  }
  .count {
    color: var(--muted);
    font-weight: 500;
    font-size: var(--type-sm);
    flex: none;
  }
  .vname {
    min-width: 0;
  }
  .line {
    list-style: none;
    margin: var(--space-1) 0;
    padding: 0;
    position: relative;
  }
  .line::before {
    content: "";
    position: absolute;
    left: 0.55rem;
    top: 0.8rem;
    bottom: 0.8rem;
    width: 4px;
    border-radius: 2px;
    background: var(--route, var(--accent));
  }
  .line li {
    position: relative;
    padding-left: 1.6rem;
  }
  .line li::before {
    content: "";
    position: absolute;
    left: 0.3rem;
    top: 50%;
    translate: 0 -50%;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--surface);
    border: 2.5px solid var(--route, var(--accent));
  }
  .line li.end::before {
    width: 11px;
    height: 11px;
    left: 0.22rem;
    background: var(--route, var(--accent));
  }
  .line button {
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    font-size: var(--type-md);
    padding: var(--space-1);
    cursor: pointer;
    text-align: left;
    border-radius: var(--radius-md);
    width: 100%;
  }
  .line li.end button {
    font-weight: 650;
  }
  .line button:hover {
    background: var(--hover);
    color: var(--accent);
  }
  .quiet {
    color: var(--muted);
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
    height: 2.4rem;
    border-radius: var(--radius-lg);
  }
</style>
