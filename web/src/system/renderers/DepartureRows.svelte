<script lang="ts">
  import type { BoardRow } from "../../types/BoardRow";
  import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
  import { clock, routeColor, statusText, statusTone } from "./rideFormat";
  import RouteBadge from "./RouteBadge.svelte";

  type Row = BoardRow;
  let {
    rows,
    routes,
    pooled = false,
    compact = false,
    picked = null,
    onpick,
  }: {
    rows: Row[];
    routes: DirectoryRoute[];
    pooled?: boolean;
    compact?: boolean;
    picked?: { trip: string; start_secs: number } | null;
    onpick?: (row: Row) => void;
  } = $props();

  const colors = $derived(
    new Map(routes.map((r) => [r.route_id, routeColor(r.color)])),
  );
</script>

<ul class="rows" class:compact>
  {#each rows as r (r.trip + ":" + r.start_secs + ":" + r.stop)}
    {@const when = clock(r.expected_secs ?? r.departure_secs)}
    {@const moved =
      r.expected_secs != null && r.expected_secs !== r.departure_secs}
    {@const tone = statusTone(r.status)}
    <li>
      <button
        class:picked={picked?.trip === r.trip &&
          picked?.start_secs === r.start_secs}
        disabled={!onpick}
        onclick={() => onpick?.(r)}
      >
        <span class="badge">
          <RouteBadge name={r.route_name} color={colors.get(r.route) ?? null} />
        </span>
        <span class="where">
          <span class="dest">{r.destination}</span>
          {#if pooled || (!compact && r.route_long_name)}
            <span class="sub">
              {#if pooled}{r.stop_name}{:else}{r.route_long_name}{/if}
            </span>
          {/if}
        </span>
        <span class="when">
          <span class="time {tone}">{when.hm}<small>{when.ap}</small></span>
          <span class="status {tone}" data-status={r.status}>
            {#if r.alerts.length}<span
                class="alert-dot"
                title="An alert applies to this trip"
              >
                !
              </span>{/if}
            {#if moved}<s>{clock(r.departure_secs).hm}</s>{/if}
            {statusText(r.status, r.delay_secs)}
          </span>
        </span>
      </button>
    </li>
  {/each}
</ul>

<style>
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li + li {
    border-top: 1px solid var(--line);
  }
  button {
    width: 100%;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-3);
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    padding: var(--space-2) var(--space-1);
    cursor: pointer;
    border-radius: var(--radius-lg);
  }
  button:disabled {
    cursor: default;
  }
  button:not(:disabled):hover {
    background: var(--hover);
  }
  button.picked {
    background: var(--accent-soft);
  }
  .compact button {
    padding: var(--space-2) var(--space-1);
    gap: var(--space-2);
  }
  .badge {
    font-size: var(--type-md);
    font-variant-numeric: tabular-nums;
  }
  .compact .badge {
    font-size: var(--type-sm);
  }
  .where {
    display: grid;
    min-width: 0;
  }
  .dest {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sub {
    color: var(--muted);
    font-size: var(--type-sm);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .when {
    display: grid;
    justify-items: end;
  }
  .time {
    font-size: var(--type-xl);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
    letter-spacing: -0.02em;
  }
  .compact .time {
    font-size: var(--type-lg);
  }
  .time small {
    font-size: 0.6em;
    font-weight: 600;
    margin-left: 0.15em;
    color: var(--muted);
  }
  .status {
    font-size: var(--type-sm);
    font-weight: 600;
    white-space: nowrap;
    display: flex;
    gap: var(--space-1);
    align-items: center;
  }
  .status s {
    color: var(--muted);
    font-weight: 400;
  }
  .ok {
    color: var(--ok);
  }
  .warn {
    color: var(--warn);
  }
  .bad {
    color: var(--bad);
  }
  .sched {
    color: var(--muted);
    font-weight: 500;
  }
  .time.sched {
    color: var(--text);
  }
  .alert-dot {
    display: inline-grid;
    place-items: center;
    width: 1rem;
    height: 1rem;
    border-radius: 50%;
    background: var(--warn);
    color: var(--on-accent);
    font-size: var(--type-sm);
    font-weight: 800;
  }
</style>
