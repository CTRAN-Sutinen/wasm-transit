<script lang="ts">
  import type { StopBoard } from "../../types/StopBoard";
  import type { BoardRow } from "../../types/BoardRow";
  import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
  import Button from "../primitives/Button.svelte";
  import DepartureRows from "./DepartureRows.svelte";
  import AlertList from "./AlertList.svelte";
  import { clock } from "./rideFormat";

  let {
    name,
    stopId,
    board,
    error,
    routes,
    off,
    liveOff,
    saved,
    picked,
    tracked,
    onpick,
    ontrack,
    onsave,
    onfrom,
    onto,
    onback,
  }: {
    name: string;
    stopId: string;
    board: StopBoard | null;
    error: string;
    routes: DirectoryRoute[];
    off: boolean;
    liveOff: boolean;
    saved: boolean;
    picked: { trip: string; start_secs: number } | null;
    tracked: { label: string } | null;
    onpick: (row: BoardRow) => void;
    ontrack: () => void;
    onsave: () => void;
    onfrom: () => void;
    onto: () => void;
    onback: () => void;
  } = $props();
</script>

<section class="stop" data-testid="rider-board">
  <header>
    <button class="back" onclick={onback} aria-label="back">‹</button>
    <div class="title">
      <h2>{name}</h2>
      <span class="id">Stop #{stopId}</span>
    </div>
    <button
      class="save"
      class:on={saved}
      onclick={onsave}
      aria-pressed={saved}
      aria-label={saved ? "Remove from saved" : "Save this stop"}
      title={saved ? "Saved" : "Save"}
    >
      <svg viewBox="0 0 24 24" width="22" height="22">
        <path
          d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"
          fill={saved ? "currentColor" : "none"}
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linejoin="round"
        />
      </svg>
    </button>
  </header>
  <div class="actions">
    <Button size="sm" onclick={onfrom}>Directions from here</Button>
    <Button size="sm" onclick={onto}>Directions to here</Button>
  </div>

  {#if off}
    <p class="off">
      Departures are unavailable right now — the board capability did not load.
    </p>
  {:else if error}
    <p class="off">
      Couldn’t load departures for this stop right now ({error}).
    </p>
  {:else if !board}
    <div class="skeleton" role="progressbar" aria-label="loading departures">
      <span></span><span></span><span></span>
    </div>
  {:else}
    {#if board.alerts.length}
      <AlertList alerts={board.alerts} {routes} compact />
    {/if}

    {#if picked}
      <div class="track" data-testid="track">
        {#if tracked}
          <span>
            <span class="dot"></span> Bus {tracked.label} is on its way
          </span>
          <Button variant="primary" size="sm" onclick={ontrack}>
            Track this bus ›
          </Button>
        {:else}
          <span class="quiet-inline">
            This bus isn’t reporting its position — its route is on the map.
          </span>
        {/if}
      </div>
    {/if}

    {#if board.rows.length}
      <div data-testid="board-rows">
        <DepartureRows
          rows={board.rows}
          {routes}
          pooled={board.pooled}
          {picked}
          onpick={(r) => onpick(r as BoardRow)}
        />
      </div>
    {:else}
      <p class="quiet">No more departures from here today.</p>
    {/if}

    {#if board.skipped.some((s) => s.cancel)}
      <div class="detour" data-testid="board-cancelled">
        <h3><span class="sign" aria-hidden="true">✕</span> Cancelled</h3>
        <ul>
          {#each board.skipped.filter((s) => s.cancel) as s (s.trip + s.start_secs + s.stop)}
            {@const c = clock(s.departure_secs)}
            <li>
              <span class="t">{c.hm}<small>{c.ap}</small></span>
              <b>{s.route_name}</b>
              {s.destination}
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if board.skipped.some((s) => !s.cancel)}
      <div class="detour" data-testid="board-skipped">
        <h3>
          <span class="sign" aria-hidden="true">⤳</span> Detour — not stopping here
        </h3>
        <ul>
          {#each board.skipped.filter((s) => !s.cancel) as s (s.trip + s.start_secs + s.stop)}
            {@const c = clock(s.departure_secs)}
            <li>
              <span class="t">{c.hm}<small>{c.ap}</small></span>
              <b>{s.route_name}</b>
              {s.destination}
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    <p class="source">
      {#if board.live}
        <span class="dot"></span> Live predictions. Tap a departure to see its bus.
      {:else if liveOff}
        Live data is unavailable right now — times are the schedule.
      {:else}
        Times are the schedule — no live predictions right now.
      {/if}
    </p>
  {/if}
</section>

<style>
  header {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .back,
  .save {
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
  .save:hover {
    background: var(--hover);
  }
  .save {
    color: var(--muted);
  }
  .save.on {
    color: var(--accent);
  }
  .title {
    flex: 1;
    min-width: 0;
  }
  h2 {
    font-size: var(--type-lg);
    margin: 0;
    line-height: 1.2;
  }
  .id {
    color: var(--muted);
    font-size: var(--type-sm);
  }
  .actions {
    display: flex;
    gap: var(--space-2);
    margin: var(--space-2) 0;
    flex-wrap: wrap;
  }
  .detour {
    margin-top: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--warn) 12%, transparent);
  }
  .detour h3 {
    font-size: var(--type-sm);
    margin: 0 0 var(--space-1);
  }
  .detour ul {
    list-style: none;
    margin: 0;
    padding: 0;
    font-size: var(--type-sm);
    display: grid;
    gap: var(--space-1);
  }
  .detour .t {
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    display: inline-block;
    min-width: 4rem;
  }
  .detour small {
    color: var(--muted);
    margin-left: 0.1em;
  }
  .sign {
    color: var(--warn);
  }
  .quiet {
    color: var(--muted);
    margin: var(--space-4) 0;
  }
  .source {
    color: var(--muted);
    font-size: var(--type-sm);
    margin: var(--space-3) 0 0;
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .dot {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    background: var(--ok);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 25%, transparent);
  }
  .off {
    color: var(--bad);
    font-size: var(--type-md);
  }
  .track {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    margin: var(--space-1) 0 var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-lg);
    background: var(--accent-soft);
    font-size: var(--type-sm);
  }
  .track span {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .quiet-inline {
    color: var(--muted);
  }
  .skeleton {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3) 0;
  }
  .skeleton span {
    height: 2.6rem;
    border-radius: var(--radius-lg);
  }
</style>
