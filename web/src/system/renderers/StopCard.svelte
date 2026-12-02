<script lang="ts">
  import type { BoardRow } from "../../types/BoardRow";
  import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
  import DepartureRows from "./DepartureRows.svelte";
  import { distanceText, walkText } from "./rideFormat";

  let {
    name,
    distance = null,
    walk = null,
    rows,
    pooled = false,
    routes,
    note = "",
    onopen,
  }: {
    name: string;
    distance?: number | null;
    walk?: number | null;
    rows: BoardRow[] | null;
    pooled?: boolean;
    routes: DirectoryRoute[];
    note?: string;
    onopen: () => void;
  } = $props();
</script>

<article class="card" data-testid="stop-card">
  <button class="head" onclick={onopen}>
    <span class="name">{name}</span>
    {#if walk != null}<span class="dist" data-testid="walk">
        {walkText(walk)}
      </span>
    {:else if distance != null}<span class="dist">
        {distanceText(distance)}
      </span>{/if}
    <span class="chev" aria-hidden="true">›</span>
  </button>
  {#if rows === null}
    <div class="skeleton" role="progressbar" aria-label="loading departures">
      <span></span><span></span>
    </div>
  {:else if rows.length}
    <DepartureRows {rows} {routes} {pooled} compact />
  {:else}
    <p class="quiet">No more departures today.</p>
  {/if}
  {#if note}<p class="note">{note}</p>{/if}
</article>

<style>
  .card {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: var(--space-1) var(--space-3) var(--space-2);
  }
  .head {
    width: 100%;
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    padding: var(--space-2) 0;
    cursor: pointer;
  }
  .name {
    font-weight: 700;
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dist {
    color: var(--muted);
    font-size: var(--type-sm);
    font-variant-numeric: tabular-nums;
  }
  .chev {
    color: var(--muted);
    font-size: var(--type-lg);
    line-height: 1;
  }
  .head:hover .name {
    color: var(--accent);
  }
  .quiet,
  .note {
    color: var(--muted);
    font-size: var(--type-sm);
    margin: var(--space-1) 0;
  }
  .skeleton {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-1) 0 var(--space-2);
  }
  .skeleton span {
    height: 1.4rem;
    border-radius: var(--radius-sm);
  }
</style>
