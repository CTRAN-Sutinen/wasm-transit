<script lang="ts">
  import type { PlanPeriod } from "../../types/cap_plans/PlanPeriod";
  import type { PlanIssue } from "../../types/cap_plans/PlanIssue";
  import { monthStartDays } from "../../clock";

  let {
    periods,
    names,
    inForce,
    issues,
    today,
    activeId,
  }: {
    periods: PlanPeriod[];
    names: Record<string, string>;
    inForce: string | null;
    issues: PlanIssue[];
    today: string;
    activeId: string;
  } = $props();

  const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
  const span = $derived.by(() => {
    const dates = [
      today,
      ...periods.map((p) => p.effective_from),
      ...periods.flatMap((p) => (p.until ? [p.until] : [])),
    ].map(day);
    return { from: Math.min(...dates) - 30, to: Math.max(...dates) + 90 };
  });
  const pct = (d: number) => ((d - span.from) / (span.to - span.from)) * 100;
  const months = $derived.by(() =>
    monthStartDays(span.from, span.to).map((day) => {
      const d = new Date(day * 86_400_000);
      return {
        label: d.toLocaleDateString(undefined, {
          month: "short",
          year: d.getUTCMonth() === 0 ? "numeric" : undefined,
          timeZone: "UTC",
        }),
        left: pct(day),
      };
    }),
  );
</script>

<section class="panel" aria-label="Pick timeline" data-testid="pick-timeline">
  <header>
    <h2>Pick timeline</h2>
    <span class="muted">each plan governs from its pick until the next</span>
  </header>
  {#if periods.length === 0}
    <p class="muted pad">
      No plan has a pick date yet. Fork the import into a dated plan to start
      the chain.
    </p>
  {:else}
    <div class="axis">
      {#each months as m (m.left)}<span class="tick" style:left="{m.left}%">
          <i>{m.label}</i>
        </span>{/each}
      <span class="today" style:left="{pct(day(today))}%"><i>today</i></span>
    </div>
    {#each periods as p (p.id)}
      <div class="row">
        <span class="name" class:active={p.id === activeId}>
          {names[p.id] ?? p.id}
          {#if p.id === inForce}<em>in force</em>{/if}
        </span>
        <span class="track">
          <span
            class="bar"
            class:open={!p.until}
            class:active={p.id === activeId}
            style:left="{pct(day(p.effective_from))}%"
            style:width="{(p.until ? pct(day(p.until)) : 100) -
              pct(day(p.effective_from))}%"
            title="{p.effective_from} → {p.until ?? 'open'}"
          >
            {p.effective_from}{p.until ? ` → ${p.until}` : " →"}
          </span>
        </span>
      </div>
    {/each}
  {/if}
  {#if issues.length}
    <ul class="issues">
      {#each issues as issue, i (i)}<li>{JSON.stringify(issue)}</li>{/each}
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
    gap: var(--space-2);
    align-items: baseline;
    padding: var(--space-3) var(--space-4);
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
    padding: var(--space-3) var(--space-4);
    margin: 0;
  }
  .axis {
    position: relative;
    height: 1.6rem;
    margin: var(--space-2) var(--space-4) 0 12rem;
  }
  .tick,
  .today {
    position: absolute;
    top: 0;
    bottom: -100vh;
    border-left: 1px solid var(--line);
    pointer-events: none;
  }
  .tick i,
  .today i {
    position: absolute;
    left: 4px;
    font-style: normal;
    font-size: var(--type-sm);
    color: var(--muted);
    white-space: nowrap;
  }
  .today {
    border-left: 2px solid var(--accent);
  }
  .today i {
    color: var(--accent);
    font-weight: 600;
  }
  /* The section is clipped (the ticks run past the rows), so it must not shrink.
     A clipped flex child has no minimum height, and a column squeezes it to nothing. */
  section {
    overflow: hidden;
    flex: none;
  }
  .row {
    display: flex;
    align-items: center;
    padding: var(--space-2) var(--space-4);
    position: relative;
  }
  .name {
    width: 11rem;
    flex: 0 0 11rem;
    font-size: var(--type-sm);
    font-weight: 500;
  }
  .name.active {
    color: var(--accent);
  }
  .name em {
    display: block;
    font-style: normal;
    font-size: var(--type-sm);
    color: var(--ok);
  }
  .track {
    position: relative;
    flex: 1;
    height: 1.8rem;
    margin-left: var(--space-4);
  }
  .bar {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: var(--radius-sm);
    background: var(--hover);
    border: 1px solid var(--line);
    font-size: var(--type-sm);
    padding: 0 var(--space-2);
    display: flex;
    align-items: center;
    white-space: nowrap;
    overflow: hidden;
  }
  .bar.active {
    background: var(--accent-soft);
    border-color: var(--accent);
  }
  .bar.open {
    border-right-style: dashed;
  }
  .issues {
    margin: 0;
    padding: var(--space-2) var(--space-4) var(--space-3) 2rem;
    color: var(--bad);
    font-size: var(--type-sm);
  }
</style>
