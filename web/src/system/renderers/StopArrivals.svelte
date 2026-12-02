<script lang="ts">
  import AlertList from "./AlertList.svelte";
  import DepartureRows from "./DepartureRows.svelte";
  import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
  import type { StopBoard } from "../../types/StopBoard";
  import { timeText } from "./disruptionsFormat";

  let {
    stop,
    board,
    routes,
    live,
    off,
    onpick,
  }: {
    stop: string;
    board: StopBoard | null;
    routes: DirectoryRoute[];
    live: boolean;
    off: string;
    onpick: (row: StopBoard["rows"][number]) => void;
  } = $props();
</script>

<section class="arrivals" data-testid="stop-arrivals">
  <h2>Next at {stop}</h2>
  {#if off}
    <p class="muted">{off}</p>
  {:else if !board}
    <p class="muted">Reading the board…</p>
  {:else}
    {#if !live}<p class="muted">No live feed: scheduled times.</p>{/if}
    {#if board.alerts.length}
      <AlertList alerts={board.alerts} {routes} />
    {:else}
      <p class="muted" data-testid="no-stop-alert">No alert here now</p>
    {/if}
    {#if board.rows.length}
      <DepartureRows
        rows={board.rows}
        {routes}
        pooled={board.pooled}
        {onpick}
      />
    {:else}
      <p class="muted">Nothing leaves here for the rest of the day.</p>
    {/if}
    {#if board.skipped.length}
      <h3>Taken away today</h3>
      <ul class="skipped" data-testid="stop-skipped">
        {#each board.skipped as s, i (i)}
          <li>
            {s.route_name}
            {timeText(s.departure_secs)} to {s.destination}
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>

<style>
  .arrivals {
    display: grid;
    gap: var(--space-2);
  }
  h2 {
    font-size: var(--type-md);
    margin: 0;
  }
  h3 {
    font-size: var(--type-sm);
    margin: var(--space-2) 0 0;
  }
  .skipped {
    margin: 0;
    padding-left: 1.1rem;
    font-size: var(--type-sm);
    color: var(--muted);
  }
</style>
