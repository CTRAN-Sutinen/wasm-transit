<script lang="ts">
  import type { Timetable } from "../../types/Timetable";
  import { clock } from "./designFormat";
  import Table from "../primitives/Table.svelte";

  let {
    timetable,
    selected,
    onselect,
    onblock,
  }: {
    timetable: Timetable;
    selected: string;
    onselect: (key: string) => void;
    onblock?: (block: string) => void;
  } = $props();
  const names = $derived(
    new Map(timetable.patterns.map((p) => [p.pattern, p.name])),
  );
</script>

<section class="panel" aria-label="Trips" data-testid="trip-list">
  <header>
    <h2>Trips</h2>
    <span class="muted">
      {timetable.trips.length} by start · the pattern and the key each runs under
    </span>
  </header>
  <Table>
    <table>
      <thead>
        <tr>
          <th>Start</th><th>Pattern</th><th>Key</th><th>Runs</th><th>Block</th
          ><th></th>
        </tr>
      </thead>
      <tbody>
        {#each timetable.trips as t (`${t.trip}@${t.start_secs}`)}
          {@const k = `${t.trip}@${t.start_secs}`}
          <tr class:on={selected === k} onclick={() => onselect(k)}>
            <td>{clock(t.start_secs)}</td>
            <td>{names.get(t.pattern) ?? t.pattern}</td>
            <td>{t.service_type}</td>
            <td>{Math.round(t.run_secs / 60)} min</td>
            <td class="muted">
              {#if t.block && onblock}<button
                  type="button"
                  class="blk"
                  title="Open the block on Vehicles & hours"
                  onclick={(e) => {
                    e.stopPropagation();
                    onblock(t.block!);
                  }}
                >
                  {t.block}
                </button>{:else}{t.block ?? "none"}{/if}
            </td>
            <td class="mark">
              {t.added
                ? "added"
                : t.retimed_from_secs != null
                  ? `moved from ${clock(t.retimed_from_secs)}`
                  : ""}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </Table>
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
    gap: var(--space-2);
    align-items: baseline;
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--line);
  }
  h2 {
    margin: 0;
    font-size: var(--type-md);
  }
  table {
    font-variant-numeric: tabular-nums;
  }
  tr {
    cursor: pointer;
  }
  tr.on {
    background: var(--accent-soft);
  }
  .mark {
    color: var(--accent);
  }
  .muted {
    color: var(--muted);
  }
  .blk {
    font: inherit;
    border: 0;
    background: none;
    padding: 0;
    color: var(--accent);
    cursor: pointer;
  }
</style>
