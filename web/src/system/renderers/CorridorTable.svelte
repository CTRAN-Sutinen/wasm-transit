<script lang="ts">
  import type { RouteOverlap } from "../../types/RouteOverlap";
  import Table from "../primitives/Table.svelte";

  let {
    overlaps,
    onroute,
    onstop,
  }: {
    overlaps: RouteOverlap[];
    onroute: (r: string) => void;
    onstop: (s: string) => void;
  } = $props();
</script>

<section class="panel" aria-label="Shared corridors" data-testid="corridors">
  <header>
    <h2>Shared corridors</h2>
    <span class="muted">
      route pairs sharing stops — {overlaps.length} pairs
    </span>
  </header>
  <div class="scroll">
    <Table scroll={false}>
      <table>
        <thead>
          <tr>
            <th>Routes</th><th class="num">Shared segments</th><th class="num">
              Shared stops
            </th><th>Where departures stack</th><th class="num">Combined</th>
          </tr>
        </thead>
        <tbody>
          {#each overlaps as o (`${o.a}>${o.b}`)}
            <tr>
              <td>
                <button type="button" onclick={() => onroute(o.a)}>
                  {o.a}
                </button>
                +
                <button type="button" onclick={() => onroute(o.b)}>
                  {o.b}
                </button>
              </td>
              <td class="num">{o.shared_segments}</td>
              <td class="num">{o.shared_stops}</td>
              <td>
                {#if o.stack_stop}<button
                    type="button"
                    class="stop"
                    onclick={() => onstop(o.stack_stop!)}
                  >
                    {o.stack_stop_name || o.stack_stop}
                  </button>{/if}
              </td>
              <td class="num">{o.stack_departures}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </Table>
  </div>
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
  .scroll {
    overflow: auto;
    max-height: 60vh;
  }
  table {
    font-variant-numeric: tabular-nums;
  }
  thead th {
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  button {
    font: inherit;
    font-family: ui-monospace, monospace;
    font-weight: 600;
    border: 0;
    background: none;
    padding: 0;
    color: var(--accent);
    cursor: pointer;
  }
  button.stop {
    font-weight: 400;
  }
</style>
