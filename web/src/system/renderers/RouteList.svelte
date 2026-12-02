<script lang="ts">
  import type { EntityRow } from "../../types/EntityRow";
  import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
  import { routeColor } from "./rideFormat";
  import RouteBadge from "./RouteBadge.svelte";

  let {
    rows,
    routes,
    query,
    off,
    onfilter,
    onopen,
    onback,
  }: {
    rows: EntityRow[] | null;
    routes: DirectoryRoute[];
    query: string;
    off: boolean;
    onfilter: (text: string) => void;
    onopen: (routeId: string) => void;
    onback: () => void;
  } = $props();

  const colors = $derived(
    new Map(routes.map((r) => [r.route_id, routeColor(r.color)])),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  function input(e: Event) {
    const text = (e.currentTarget as HTMLInputElement).value;
    clearTimeout(timer);
    timer = setTimeout(() => onfilter(text), 120);
  }
</script>

<section class="routes" data-testid="route-list">
  <header>
    <button class="back" onclick={onback} aria-label="back">‹</button>
    <h2>Routes</h2>
  </header>
  <input
    type="search"
    aria-label="filter routes"
    placeholder="Filter by number or name"
    value={query}
    oninput={input}
    autocomplete="off"
  />

  {#if off}
    <p class="off">The route directory is unavailable right now.</p>
  {:else if !rows}
    <div class="skeleton" role="progressbar" aria-label="loading">
      <span></span><span></span><span></span>
    </div>
  {:else if rows.length === 0}
    <p class="quiet">No route matches “{query}”.</p>
  {:else}
    <ul>
      {#each rows as r (r.id)}
        <li>
          <button onclick={() => onopen(r.id)}>
            <RouteBadge name={r.name} color={colors.get(r.id) ?? null} />
            <span class="name">{r.long_name ?? r.name}</span>
            <span class="chev" aria-hidden="true">›</span>
          </button>
        </li>
      {/each}
    </ul>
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
  }
  .back:hover {
    background: var(--hover);
  }
  input {
    width: 100%;
    font: inherit;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-lg);
    border: 1px solid var(--line);
    background: var(--hover);
    color: var(--text);
  }
  input:focus {
    border-color: var(--accent);
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    background: var(--surface);
  }
  ul {
    list-style: none;
    margin: var(--space-2) 0 0;
    padding: 0;
  }
  li + li {
    border-top: 1px solid var(--line);
  }
  li button {
    width: 100%;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    padding: var(--space-2) 0.25rem;
    cursor: pointer;
    border-radius: var(--radius-lg);
  }
  li button:hover {
    background: var(--hover);
  }
  .name {
    flex: 1;
    min-width: 0;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chev {
    color: var(--muted);
    font-size: var(--type-lg);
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
