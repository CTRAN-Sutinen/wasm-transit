<script lang="ts">
  import type { ServiceTypeComparison } from "../../types/ServiceTypeComparison";
  import { change, count, fixed, mins } from "./designFormat";
  import Button from "../primitives/Button.svelte";

  let {
    comparison,
    baselineName,
    canUndo,
    canRedo,
    onundo,
    onredo,
    onroute,
  }: {
    comparison: ServiceTypeComparison | null;
    baselineName: string;
    canUndo: boolean;
    canRedo: boolean;
    onundo: () => void;
    onredo: () => void;
    onroute: (route: string) => void;
  } = $props();
</script>

<section class="panel" aria-label="Change ledger" data-testid="change-ledger">
  <header>
    <h2>Changes</h2>
    <span class="muted">
      {baselineName ? `vs ${baselineName}` : "no baseline"}
    </span>
    <span class="undo">
      <Button size="sm" onclick={onundo} disabled={!canUndo}>Undo</Button>
      <Button size="sm" onclick={onredo} disabled={!canRedo}>Redo</Button>
    </span>
  </header>
  {#if !comparison}
    <p class="muted pad">Choose a baseline to see what this plan changes.</p>
  {:else if comparison.routes.length === 0}
    <p class="muted pad">No route changes under {comparison.group}.</p>
  {:else}
    <ul>
      {#each comparison.routes as r (r.route_id)}
        <li>
          <button type="button" onclick={() => onroute(r.route_id)}>
            {r.name}
          </button>
          {#if !r.base}<span class="tag">new</span>{:else if !r.proposal}<span
              class="tag"
            >
              gone
            </span>{/if}
          <dl>
            <dt>Trips</dt>
            <dd>{change(count(r.base?.trips), count(r.proposal?.trips))}</dd>
            <dt>Rev. h</dt>
            <dd>
              {change(
                fixed(r.base?.revenue_hours),
                fixed(r.proposal?.revenue_hours),
              )}
            </dd>
            <dt>Typical gap</dt>
            <dd>
              {change(
                mins(r.base?.typical_headway_secs),
                mins(r.proposal?.typical_headway_secs),
              )} min
            </dd>
          </dl>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .panel {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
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
  .undo {
    margin-left: auto;
    display: flex;
    gap: var(--space-1);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 22rem;
    overflow-y: auto;
  }
  li {
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--line);
    font-size: var(--type-sm);
  }
  li > button {
    font: inherit;
    font-weight: 600;
    font-family: ui-monospace, monospace;
    border: 0;
    background: none;
    padding: 0;
    color: var(--accent);
    cursor: pointer;
  }
  .tag {
    font-size: var(--type-sm);
    padding: 0 var(--space-1);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    margin-left: var(--space-1);
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.1rem var(--space-2);
    margin: var(--space-1) 0 0;
    font-variant-numeric: tabular-nums;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
  }
</style>
