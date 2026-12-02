<script lang="ts">
  import type { ServiceTypeComparison } from "../../types/ServiceTypeComparison";
  import { change, clock, count, fixed, mins } from "./designFormat";
  import Badge from "../primitives/Badge.svelte";
  import Table from "../primitives/Table.svelte";

  let {
    comparison,
    onroute,
  }: { comparison: ServiceTypeComparison; onroute: (route: string) => void } =
    $props();
</script>

<section
  class="panel"
  aria-label="What changes, route by route"
  data-testid="redline"
>
  <header>
    <h2>What changes, route by route</h2>
    <span class="muted">
      {comparison.group} · {comparison.routes.length} changed, {comparison.unchanged_routes}
      unchanged
    </span>
  </header>
  {#if comparison.routes.length}
    <div class="scroll">
      <Table scroll={false}>
        <table>
          <thead>
            <tr>
              <th>Route</th><th class="num">Trips</th><th class="num">
                Span
              </th><th class="num"> Typical gap </th><th class="num">
                Rev. h
              </th><th class="num">Rev. mi</th>
            </tr>
          </thead>
          <tbody>
            {#each comparison.routes as r (r.route_id)}
              <tr>
                <td>
                  <button type="button" onclick={() => onroute(r.route_id)}>
                    {r.name}
                  </button>{#if !r.base}
                    <Badge>new</Badge>{:else if !r.proposal}
                    <Badge>gone</Badge>{/if}
                </td>
                <td class="num">
                  {change(count(r.base?.trips), count(r.proposal?.trips))}
                </td>
                <td class="num">
                  {change(
                    `${clock(r.base?.first_start_secs)}–${clock(r.base?.last_arrival_secs)}`,
                    `${clock(r.proposal?.first_start_secs)}–${clock(r.proposal?.last_arrival_secs)}`,
                  )}
                </td>
                <td class="num">
                  {change(
                    mins(r.base?.typical_headway_secs),
                    mins(r.proposal?.typical_headway_secs),
                  )} min
                </td>
                <td class="num">
                  {change(
                    fixed(r.base?.revenue_hours),
                    fixed(r.proposal?.revenue_hours),
                  )}
                </td>
                <td class="num">
                  {change(
                    count(r.base ? Math.round(r.base.revenue_miles) : null),
                    count(
                      r.proposal ? Math.round(r.proposal.revenue_miles) : null,
                    ),
                  )}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </Table>
    </div>
    <p class="muted foot">
      A whole-day typical gap can hide an evening change — the Network view's
      hour cells show it.
    </p>
  {:else}
    <p class="muted foot">
      This plan changes no route under {comparison.group}.
    </p>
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
  .foot {
    margin: 0;
    padding: var(--space-2) var(--space-3);
  }
  .scroll {
    overflow: auto;
    max-height: 55vh;
  }
  table {
    font-variant-numeric: tabular-nums;
  }
  th {
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .num {
    white-space: nowrap;
  }
  button {
    font: inherit;
    font-weight: 600;
    font-family: ui-monospace, monospace;
    border: 0;
    background: none;
    padding: 0;
    color: var(--accent);
    cursor: pointer;
  }
</style>
