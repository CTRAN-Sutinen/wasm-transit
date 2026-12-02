<script lang="ts">
  import type { Timetable } from "../../types/Timetable";
  import { clock } from "./designFormat";

  let { timetable }: { timetable: Timetable } = $props();

  /// The plot is drawn at the measured width so it spans the card and the hour
  /// labels sit at its ends. A fixed viewBox would letterbox it on a wide screen.
  let width = $state(400);
  const W = $derived(Math.max(200, width));
  const H = 130;
  const bounds = $derived.by(() => {
    const starts = timetable.trips.map((t) => t.start_secs);
    const runs = timetable.trips.map((t) => t.run_secs / 60);
    const lo = Math.floor(Math.min(...starts, 6 * 3600) / 3600) * 3600;
    const hi = Math.ceil(Math.max(...starts, lo + 3600) / 3600) * 3600;
    const rlo = Math.max(0, Math.floor(Math.min(...runs, 10) / 5) * 5);
    const rhi = Math.ceil(Math.max(...runs, rlo + 5) / 5) * 5;
    return { lo, hi, rlo, rhi };
  });
  const x = (s: number) =>
    8 + ((s - bounds.lo) / (bounds.hi - bounds.lo)) * (W - 16);
  const y = (m: number) =>
    H - 8 - ((m - bounds.rlo) / (bounds.rhi - bounds.rlo)) * (H - 16);
  const lines = $derived(
    Array.from(
      { length: (bounds.rhi - bounds.rlo) / 5 + 1 },
      (_, i) => bounds.rlo + i * 5,
    ),
  );
</script>

<section
  class="panel"
  aria-label="Running time by start"
  data-testid="run-times"
>
  <header>
    <h2>Running time by start</h2>
    <span class="muted">end to end, minutes; gridlines every 5</span>
  </header>
  <div class="plot" bind:clientWidth={width}>
    <svg
      viewBox="0 0 {W} {H}"
      width={W}
      height={H}
      role="img"
      aria-label="Each trip's running time by its start"
    >
      {#each lines as m (m)}<line x1="0" x2={W} y1={y(m)} y2={y(m)}></line><text
          x="2"
          y={y(m) - 2}
        >
          {m}
        </text>{/each}
      {#each timetable.trips as t (`${t.trip}@${t.start_secs}`)}
        <circle
          cx={x(t.start_secs)}
          cy={y(t.run_secs / 60)}
          r="2.6"
          class:added={t.added}
        >
          <title>
            {t.trip}
            {clock(t.start_secs)} — {Math.round(t.run_secs / 60)} min
          </title>
        </circle>
      {/each}
    </svg>
  </div>
  <div class="ticks">
    <span>{clock(bounds.lo)}</span><span>{clock(bounds.hi)}</span>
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
  /* Use margin, not padding, because the measured width is the plot's own. */
  .plot {
    margin: var(--space-2) var(--space-3) 0;
  }
  svg {
    display: block;
  }
  line {
    stroke: var(--line);
  }
  text {
    font-size: 9px;
    fill: var(--muted);
  }
  circle {
    fill: var(--text);
    opacity: 0.75;
  }
  circle.added {
    fill: var(--info);
    opacity: 1;
  }
  /* The labels under the first and last hour sit inside, since x() insets the plot 8 px. */
  .ticks {
    display: flex;
    justify-content: space-between;
    padding: 0 calc(var(--space-3) + 8px) var(--space-2);
    font-size: var(--type-sm);
    color: var(--muted);
  }
</style>
