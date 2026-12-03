<script lang="ts">
  import type { Timetable } from "../../types/Timetable";
  import { parseClock } from "../../system/renderers/designFormat";
  import { roving } from "../../system/primitives/roving";
  import Button from "../../system/primitives/Button.svelte";

  let {
    timetable,
    selected,
    editKey,
    canAdd,
    onselect,
    onadd,
  }: {
    timetable: Timetable;
    selected: string;
    editKey: string;
    canAdd: boolean;
    onselect: (pattern: string) => void;
    onadd: (pattern: string, row: string | null, startSecs: number) => void;
  } = $props();

  const rows = $derived(
    timetable.patterns.map((p) => {
      const trips = timetable.trips.filter((t) => t.pattern === p.pattern);
      const visited = timetable.stops.filter((_, i) =>
        trips.some((t) => t.times[i] != null),
      );
      return {
        ...p,
        stops: visited.length,
        from: visited[0]?.name ?? "",
        to: visited.at(-1)?.name ?? "",
        row:
          trips.find((t) => t.service_type === editKey)?.pattern_trips ?? null,
      };
    }),
  );
  const open = $derived(rows.find((r) => r.pattern === selected) ?? null);
  let start = $state("");
  const startSecs = $derived(parseClock(start));
</script>

<section class="patterns" aria-label="Patterns" data-testid="pattern-list">
  <header>
    <h2>Patterns</h2>
    <span class="muted">pick one to bring its trips forward</span>
  </header>
  <div class="list" role="radiogroup" aria-label="Patterns" use:roving>
    <button
      type="button"
      role="radio"
      aria-checked={!open}
      tabindex={open ? -1 : 0}
      class:on={!open}
      onclick={() => onselect("")}
    >
      <b>All patterns</b>
      <span class="muted">{timetable.trips.length} trips</span>
    </button>
    {#each rows as r (r.pattern)}
      <button
        type="button"
        role="radio"
        aria-checked={open?.pattern === r.pattern}
        tabindex={open?.pattern === r.pattern ? 0 : -1}
        class:on={open?.pattern === r.pattern}
        onclick={() => onselect(r.pattern)}
        data-testid="pattern-row"
      >
        <b>{r.name}</b>
        <span class="muted">
          {r.trips ? `${r.from} → ${r.to} · ${r.stops} stops · ` : ""}{r.trips}
          trips{r.headway
            ? " · frequency"
            : ""}
        </span>
      </button>
    {/each}
  </div>
  {#if open && canAdd}
    <form
      class="add"
      data-testid="add-trip"
      onsubmit={(e) => {
        e.preventDefault();
        if (startSecs == null) return;
        onadd(open.pattern, open.row, startSecs);
        start = "";
      }}
    >
      <span>Add a trip to <b>{open.name}</b> under {editKey}, leaving at</span>
      <input
        bind:value={start}
        placeholder="e.g. 14:10"
        aria-label="new trip leaves at"
        size="6"
      />
      <Button type="submit" variant="primary" size="sm" disabled={startSecs == null}>
        Add trip
      </Button>
      <span class="muted">It copies the running times of the nearest trip on this pattern.</span>
    </form>
  {/if}
</section>

<style>
  .patterns {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
  }
  header {
    display: flex;
    gap: 0.5rem;
    align-items: baseline;
    padding: 0.5rem 0.75rem;
    border-bottom: 1px solid var(--line);
  }
  h2 {
    margin: 0;
    font-size: var(--type-md);
  }
  .list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    padding: 0.5rem 0.75rem;
  }
  .list button {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.1rem;
    padding: 0.35rem 0.6rem;
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    cursor: pointer;
    text-align: left;
  }
  .list button.on {
    background: var(--accent-soft);
    border-color: var(--accent);
  }
  .add {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    padding: 0.5rem 0.75rem;
    border-top: 1px solid var(--line);
  }
  .muted {
    color: var(--muted);
    font-size: 0.85em;
  }
</style>
