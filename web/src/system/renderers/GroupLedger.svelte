<script lang="ts">
  import type { ServiceTypeComparison } from "../../types/ServiceTypeComparison";
  import type { ServiceGroup } from "../../types/ServiceGroup";
  import type { Suggestion } from "../../types/transit_runs/Suggestion";
  import { count, fixed, change, spansText } from "./designFormat";

  let {
    group,
    comparison,
    baselineName,
    vehicles,
    vehiclesError = "",
  }: {
    group: ServiceGroup | null;
    comparison: ServiceTypeComparison | null;
    baselineName: string;
    vehicles: Suggestion | null;
    vehiclesError?: string;
  } = $props();

  const b = $derived(comparison?.base);
  const p = $derived(comparison?.proposal);
</script>

<section class="ledger" aria-label="Group ledger" data-testid="group-ledger">
  {#if p && b}
    <div class="stat">
      <small>Trips</small><b>{change(count(b.trips), count(p.trips))}</b>
    </div>
    <div class="stat">
      <small>Routes</small><b>
        {change(String(b.routes), String(p.routes))}
      </b><span class="muted">{comparison!.routes.length} changed</span>
    </div>
    <div class="stat">
      <small>Revenue hours</small><b>
        {change(fixed(b.revenue_hours), fixed(p.revenue_hours))}
      </b>
    </div>
    <div class="stat">
      <small>Revenue miles</small><b>
        {change(
          count(Math.round(b.revenue_miles)),
          count(Math.round(p.revenue_miles)),
        )}
      </b>
    </div>
  {:else if group}
    <div class="stat"><small>Trips</small><b>{count(group.trips)}</b></div>
    <div class="stat"><small>Routes</small><b>{group.active_routes}</b></div>
    <div class="stat">
      <small>Revenue hours</small><b>{fixed(group.revenue_hours)}</b>
    </div>
    <div class="stat">
      <small>Revenue miles</small><b>
        {count(Math.round(group.revenue_miles))}
      </b>
    </div>
  {/if}
  <div class="stat" data-testid="ledger-vehicles">
    <small>Peak vehicles</small>
    {#if vehicles}
      <b>{vehicles.peak_vehicles}</b>
      <span class="muted">
        {vehicles.added_vehicles > 0
          ? `${vehicles.authored_peak_vehicles} blocked + ${vehicles.added_vehicles} suggested`
          : vehicles.blocks.length
            ? "unblocked trips fit under the peak"
            : "all on its blocks"}
      </span>
    {:else}
      <b class="muted">—</b>{#if vehiclesError}<span
          class="muted"
          title={vehiclesError}
        >
          couldn't answer
        </span>{/if}
    {/if}
  </div>
  <div class="stat">
    <small>Hours against budget</small><b class="muted">—</b><span
      class="blocker"
    >
      D-108
    </span>
  </div>
  <p class="note muted">
    {#if p && b}against {baselineName}, over the same service types (it holds on {b.days}
      → {p.days} days){:else if group}{group.id}: {spansText(group.spans)}{/if}
  </p>
</section>

<style>
  .ledger {
    display: flex;
    flex-wrap: wrap;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    font-variant-numeric: tabular-nums;
  }
  .stat {
    flex: 1 1 9rem;
    padding: var(--space-2) var(--space-3);
    border-right: 1px solid var(--line);
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .stat small {
    color: var(--muted);
    font-size: var(--type-sm);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .stat b {
    font-size: var(--type-lg);
    font-weight: 600;
  }
  .muted {
    color: var(--muted);
    font-size: var(--type-sm);
  }
  .blocker {
    font-size: var(--type-sm);
    padding: 0 var(--space-2);
    border: 1px dashed var(--line);
    border-radius: var(--radius-sm);
    color: var(--muted);
    align-self: flex-start;
  }
  .note {
    flex-basis: 100%;
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border-top: 1px solid var(--line);
  }
</style>
