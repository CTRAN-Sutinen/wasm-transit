<script lang="ts">
  import type { RouteFrequency } from "../../types/RouteFrequency";
  import type { RouteHourGaps } from "../../types/RouteHourGaps";
  import { clock, count, fixed } from "./designFormat";
  import Table from "../primitives/Table.svelte";

  let {
    frequency,
    window,
    changed,
    selected,
    onroute,
  }: {
    frequency: RouteFrequency;
    window: { from: number; to: number } | null;
    changed: string[];
    selected: string;
    onroute: (route: string) => void;
  } = $props();

  const hours = $derived.by(() => {
    const all = frequency.routes.flatMap((r) => r.hours.map((h) => h.hour));
    if (!all.length) return [];
    const [lo, hi] = [Math.min(...all), Math.max(...all)];
    return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
  });
  const inWindow = (h: number) => !!window && h >= window.from && h < window.to;
  /// Strength runs from 0 to 1. It is full at a longest wait of 10 minutes or
  /// less and none at 75 or more. This is drawing, not a standard.
  const strength = (secs: number) =>
    Math.max(0, Math.min(1, (75 * 60 - secs) / (65 * 60)));
  function cell(h: RouteHourGaps | undefined) {
    if (!h)
      return {
        text: "",
        sub: "",
        bg: "transparent",
        fg: "var(--muted)",
        title: "",
      };
    if (h.longest_gap_secs == null) {
      return {
        text: "·",
        sub: `${h.departures} dep`,
        bg: "transparent",
        fg: "var(--muted)",
        title: `${h.departures} departures, no gap starts in the hour`,
      };
    }
    const s = strength(h.longest_gap_secs);
    const longest = Math.round(h.longest_gap_secs / 60);
    const shortest = Math.round(
      (h.shortest_gap_secs ?? h.longest_gap_secs) / 60,
    );
    return {
      // A wait past two hours reads in hours ("9.8 h"), since three digits of
      // minutes look like a slip.
      text: longest >= 120 ? `${(longest / 60).toFixed(1)} h` : String(longest),
      sub: shortest !== longest ? `from ${shortest}` : "",
      bg: `color-mix(in oklab, #1d4ed8 ${Math.round(s * 100)}%, var(--surface))`,
      fg: s > 0.55 ? "#fff" : "var(--text)",
      title: `${h.hour}:00 — ${h.departures} departures; gaps ${shortest}–${longest} min${h.median_gap_secs != null ? `, median ${Math.round(h.median_gap_secs / 60)}` : ""}`,
    };
  }
</script>

<section
  class="grid-panel"
  aria-label="Frequency by hour"
  data-testid="frequency-grid"
>
  <header>
    <h2>Frequency by hour</h2>
    <span class="muted">
      each cell: the longest wait in minutes (gaps starting in the hour, at the
      route's busiest stop) — the shortest beneath it when trips vary
    </span>
  </header>
  <div class="scroll">
    <Table scroll={false}>
      <table style:--cols={hours.length}>
        <thead>
          <tr>
            <th class="route">Route</th>
            {#each hours as h (h)}<th
                class="hr"
                class:win={inWindow(h)}
                class:out={!!window && !inWindow(h)}
              >
                {h % 24}
              </th>{/each}
            <th class="n">Trips</th><th class="n">Span</th><th class="n">
              Rev h
            </th><th class="n">Rev mi</th>
          </tr>
        </thead>
        <tbody>
          {#each frequency.routes as r (r.route_id)}
            {@const byHour = new Map(r.hours.map((h) => [h.hour, h]))}
            <tr
              class:changed={changed.includes(r.route_id)}
              class:sel={r.route_id === selected}
              onclick={() => onroute(r.route_id)}
            >
              <th class="route" scope="row">
                <button type="button" onclick={() => onroute(r.route_id)}>
                  {r.name}
                </button>
                {#if changed.includes(r.route_id)}<span
                    class="dot"
                    title="changed against the baseline"
                  ></span>{/if}
              </th>
              {#each hours as h (h)}
                {@const c = cell(byHour.get(h))}
                <td
                  class="hr"
                  class:win={inWindow(h)}
                  class:out={!!window && !inWindow(h)}
                  title={c.title}
                >
                  <span class="cell" style:background={c.bg} style:color={c.fg}>
                    <b>{c.text}</b>{#if c.sub}<i>{c.sub}</i>{/if}
                  </span>
                </td>
              {/each}
              <td class="n">{count(r.stats.trips)}</td>
              <td class="n muted">
                {clock(r.stats.first_start_secs)}–{clock(
                  r.stats.last_arrival_secs,
                )}
              </td>
              <td class="n">{fixed(r.stats.revenue_hours)}</td>
              <td class="n">{count(Math.round(r.stats.revenue_miles))}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </Table>
  </div>
  <footer class="muted">
    <span class="key">
      <i style:background="color-mix(in oklab, #1d4ed8 100%, var(--surface))"
      ></i>≤ 10 min
    </span>
    <span class="key">
      <i style:background="color-mix(in oklab, #1d4ed8 50%, var(--surface))"
      ></i>≈ 40
    </span>
    <span class="key">
      <i style:background="var(--surface)" style:border="1px solid var(--line)"
      ></i>≥ 75
    </span>
    {#if changed.length}<span class="key">
        <i class="changed-key"></i>changed against the baseline
      </span>{/if}
    <span>· one departure, no gap in the hour</span>
  </footer>
</section>

<style>
  .grid-panel {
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
    max-height: 70vh;
  }
  table {
    font-variant-numeric: tabular-nums;
  }
  thead th {
    z-index: 2;
    font-weight: 500;
  }
  th.win {
    color: var(--accent);
    background: var(--accent-soft);
    font-weight: 700;
  }
  .route {
    position: sticky;
    left: 0;
    z-index: 1;
    background: var(--surface);
    text-align: left;
    padding: 0 var(--space-3);
    white-space: nowrap;
    min-width: 6rem;
  }
  thead .route {
    z-index: 3;
  }
  .route button {
    font: inherit;
    font-weight: 600;
    border: 0;
    background: none;
    padding: 0;
    cursor: pointer;
    color: var(--text);
    font-family: ui-monospace, monospace;
  }
  td.hr {
    padding: 1px;
    min-width: 2.3rem;
  }
  td.hr.win {
    background: var(--accent-soft);
  }
  .hr.out {
    opacity: 0.22;
  }
  .cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 2.1rem;
    border-radius: var(--radius-sm);
    line-height: 1.05;
  }
  .cell b {
    font-size: var(--type-sm);
  }
  .cell i {
    font-style: normal;
    font-size: var(--type-sm);
    opacity: 0.85;
  }
  td.n {
    text-align: right;
    padding: 0 var(--space-2);
    white-space: nowrap;
  }
  th.n {
    text-align: right;
    padding: var(--space-1) var(--space-2);
  }
  tbody tr {
    cursor: pointer;
  }
  tbody tr:hover .route,
  tbody tr:hover td.n {
    background: var(--hover);
  }
  tr.sel .route {
    color: var(--accent);
  }
  tr.changed .route {
    box-shadow: inset 3px 0 0 var(--accent);
  }
  .dot {
    display: inline-block;
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 50%;
    background: var(--accent);
    margin-left: var(--space-1);
  }
  footer {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    align-items: center;
    padding: var(--space-2) var(--space-3);
    border-top: 1px solid var(--line);
  }
  .key {
    display: inline-flex;
    gap: var(--space-1);
    align-items: center;
  }
  .key i {
    display: inline-block;
    width: 0.9rem;
    height: 0.9rem;
    border-radius: var(--radius-sm);
  }
  .changed-key {
    box-shadow: inset 3px 0 0 var(--accent);
    border: 1px solid var(--line);
  }
</style>
