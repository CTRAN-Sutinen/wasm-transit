<script lang="ts">
  import type { RouteConnections } from "../../types/RouteConnections";
  import Button from "../primitives/Button.svelte";
  import Table from "../primitives/Table.svelte";

  let {
    connections,
    stopName,
    onroute,
  }: {
    connections: RouteConnections[];
    stopName: string;
    onroute: (route: string) => void;
  } = $props();

  const routes = $derived(
    [...new Set(connections.flatMap((c) => [c.from_route, c.to_route]))].sort(),
  );
  const byPair = $derived(
    new Map(connections.map((c) => [`${c.from_route}>${c.to_route}`, c])),
  );
  const most = $derived(Math.max(1, ...connections.map((c) => c.connections)));
  let pick = $state<RouteConnections | null>(null);
  const m = (s: number) => Math.round(s / 60);
</script>

<section
  class="panel"
  aria-label="Connections at {stopName}"
  data-testid="hub-matrix"
>
  <header>
    <h2>Connections at {stopName}</h2>
    <span class="muted">timed transfers, 1–15 min, across the stop's bays</span>
  </header>
  {#if connections.length === 0}
    <p class="muted pad">No timed connections here on the group's day.</p>
  {:else}
    <div class="body">
      <div class="scroll">
        <Table scroll={false}>
          <table>
            <thead>
              <tr>
                <th class="corner">from ↓ to →</th>{#each routes as r (r)}<th>
                    {r}
                  </th>{/each}
              </tr>
            </thead>
            <tbody>
              {#each routes as a (a)}
                <tr>
                  <th scope="row">{a}</th>
                  {#each routes as b (b)}
                    {@const c = byPair.get(`${a}>${b}`)}
                    <td>
                      {#if c}
                        {@const s = c.connections / most}
                        <button
                          type="button"
                          class:on={pick === c}
                          style:background="color-mix(in oklab, #1d4ed8 {Math.round(
                            15 + s * 85,
                          )}%, var(--surface))"
                          style:color={s > 0.45 ? "#fff" : "var(--text)"}
                          aria-label="{a} to {b}: {c.connections} connections, waits {m(
                            c.shortest_wait_secs,
                          )} to {m(c.longest_wait_secs)} minutes"
                          onclick={() => (pick = c)}
                        >
                          <b>{c.connections}</b><i>
                            {m(c.shortest_wait_secs)}–{m(c.longest_wait_secs)}′
                          </i>
                        </button>
                      {:else}
                        <span class="none" class:self={a === b}></span>
                      {/if}
                    </td>
                  {/each}
                </tr>
              {/each}
            </tbody>
          </table>
        </Table>
      </div>
      <aside class="pick">
        {#if pick}
          <h3>{pick.from_route} → {pick.to_route}</h3>
          <dl>
            <dt>Timed connections</dt>
            <dd>{pick.connections}</dd>
            <dt>Wait</dt>
            <dd>
              {m(pick.shortest_wait_secs)}–{m(pick.longest_wait_secs)} min
            </dd>
            <dt>Median wait</dt>
            <dd>
              {pick.median_wait_secs != null
                ? `${m(pick.median_wait_secs)} min`
                : "fewer than four connections"}
            </dd>
          </dl>
          <div class="go">
            <Button size="sm" onclick={() => onroute(pick!.from_route)}>
              Open {pick.from_route}
            </Button>
            <Button size="sm" onclick={() => onroute(pick!.to_route)}>
              Open {pick.to_route}
            </Button>
          </div>
        {:else}
          <p class="muted">Pick a cell to read a pair.</p>
        {/if}
      </aside>
    </div>
  {/if}
</section>

<style>
  .panel {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    min-width: 0;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: baseline;
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--line);
  }
  h2 {
    margin: 0;
    font-size: var(--type-md);
  }
  .muted {
    color: var(--muted);
    font-size: var(--type-sm);
  }
  .pad {
    padding: var(--space-3) var(--space-3);
    margin: 0;
  }
  .body {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-3);
  }
  .scroll {
    overflow: auto;
    flex: 999 1 26rem;
    min-width: 0;
  }
  table {
    border-collapse: separate;
    border-spacing: 2px;
    font-variant-numeric: tabular-nums;
  }
  th {
    font:
      500 var(--type-sm) ui-monospace,
      monospace;
    color: var(--muted);
    padding: var(--space-1);
  }
  .corner {
    font:
      var(--type-sm) system-ui,
      sans-serif;
    white-space: nowrap;
  }
  td {
    padding: 0;
  }
  td button {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 3.1rem;
    height: 2.6rem;
    border: 0;
    border-radius: var(--radius-sm);
    cursor: pointer;
    font: inherit;
    line-height: 1.1;
  }
  td button.on {
    outline: 3px solid var(--accent);
    outline-offset: -1px;
  }
  td b {
    font-size: var(--type-sm);
  }
  td i {
    font-style: normal;
    font-size: var(--type-sm);
  }
  .none {
    display: block;
    width: 3.1rem;
    height: 2.6rem;
    border-radius: var(--radius-sm);
    background: var(--hover);
    opacity: 0.4;
  }
  .none.self {
    opacity: 1;
  }
  .pick {
    flex: 1 1 13rem;
    border-left: 1px solid var(--line);
    padding-left: var(--space-3);
    font-size: var(--type-sm);
  }
  h3 {
    margin: 0 0 var(--space-2);
    font-family: ui-monospace, monospace;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-1) var(--space-2);
    margin: 0;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
    font-weight: 600;
  }
  .go {
    display: flex;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
</style>
