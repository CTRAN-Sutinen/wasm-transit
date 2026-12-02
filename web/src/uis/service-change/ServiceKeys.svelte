<script lang="ts">
  import type { ServiceKey } from "../../types/ServiceKey";
  import type { DayType } from "../../types/DayType";
  import { weekdaysText } from "../../system/renderers/designFormat";
  import Button from "../../system/primitives/Button.svelte";
  import Chip from "../../system/primitives/Chip.svelte";
  import Chips from "../../system/primitives/Chips.svelte";
  import CloseButton from "../../system/primitives/CloseButton.svelte";
  import Field from "../../system/primitives/Field.svelte";
  import Table from "../../system/primitives/Table.svelte";

  type Day = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
  let {
    keys,
    dayTypes,
    framed,
    ontoggleday,
    onaddrange,
    onsetrange,
    onremoverange,
    onsetexception,
    onremoveexception,
    onrename,
    onmove,
    onadd,
    onremove,
    onroute,
    locked = "This plan cannot change. Fork it (beside) to change its calendar.",
  }: {
    keys: ServiceKey[];
    dayTypes: DayType[];
    framed: boolean;
    ontoggleday: (id: string, day: Day) => void;
    onaddrange: (id: string, start: string, end: string) => void;
    onsetrange: (id: string, index: number, start: string, end: string) => void;
    onremoverange: (id: string, index: number) => void;
    onsetexception: (
      id: string,
      date: string,
      state: "added" | "removed",
    ) => void;
    onremoveexception: (id: string, date: string) => void;
    onrename: (id: string, name: string) => void;
    onmove: (patternTrips: string[], to: string) => void;
    onadd: () => void;
    onremove: (id: string) => void;
    onroute: (route: string) => void;
    locked?: string;
  } = $props();

  const DAYS: Day[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  let picked = $state("");
  const key = $derived(
    keys.find((k) => k.id === picked) ??
      keys.find((k) => k.trips > 0) ??
      keys[0] ??
      null,
  );
  const inGroups = $derived(
    key
      ? dayTypes
          .flatMap((t) => t.groups)
          .filter((g) => g.members.includes(key.id))
      : [],
  );
  let exDate = $state("");
  let exState = $state<"added" | "removed">("added");
  let name = $state("");
  let newStart = $state("");
  let newEnd = $state("");
  $effect(() => {
    name = key?.name ?? "";
  });
  let before: string[] | null = null;
  $effect(() => {
    const ids = keys.map((k) => k.id);
    if (!before) return;
    const added = ids.find((id) => !before!.includes(id));
    if (added) {
      picked = added;
      before = null;
    }
  });
  function add() {
    before = keys.map((k) => k.id);
    onadd();
  }
</script>

<section class="keys" aria-label="Service keys" data-testid="service-keys">
  <div class="list">
    <h2>Service keys</h2>
    <div class="addkey">
      <Button
        variant="primary"
        size="sm"
        disabled={!framed}
        onclick={add}
        data-testid="add-key"
      >
        Add a key
      </Button>
    </div>
    <ul>
      {#each keys as k (k.id)}
        <li>
          <button
            type="button"
            class:on={k === key}
            aria-pressed={k === key}
            onclick={() => (picked = k.id)}
          >
            <strong>
              {k.id}{#if k.name && k.name !== k.id}<span class="muted">
                  · {k.name}
                </span>{/if}
            </strong>
            <span class="muted">
              {weekdaysText(DAYS.map((d) => k.rule.days[d]))} · {k.trips} trips ·
              {k.routes.length}
              {k.routes.length === 1 ? "route" : "routes"}
            </span>
          </button>
        </li>
      {/each}
    </ul>
  </div>

  {#if key}
    <div class="detail" data-testid="service-key">
      <header>
        <h2>{key.id}</h2>
        <form
          onsubmit={(e) => {
            e.preventDefault();
            if (name.trim() && name !== key.name) onrename(key.id, name.trim());
          }}
        >
          <Field label="Name">
            <input bind:value={name} disabled={!framed} />
          </Field>
        </form>
        <div class="rm">
          <Button
            variant="danger"
            size="sm"
            disabled={!framed || key.trips > 0}
            data-testid="remove-key"
            title={key.trips > 0
              ? "It carries trips: move its routes to another key first"
              : "Remove this key from the plan"}
            onclick={() => {
              const id = key.id;
              if (confirm(`Remove service key ${id}?`)) {
                picked = "";
                onremove(id);
              }
            }}
          >
            Remove key
          </Button>
        </div>
      </header>
      {#if !framed}<p class="note">{locked}</p>{/if}

      <h3>Weekdays</h3>
      <Chips role="group" aria-label="Weekdays">
        {#each DAYS as d (d)}
          <Chip
            pressed={key.rule.days[d]}
            disabled={!framed}
            onclick={() => ontoggleday(key.id, d)}
          >
            <span class="day">{d}</span>
          </Chip>
        {/each}
      </Chips>

      <h3>
        Date ranges <span class="muted">
          a date in a range, on a weekday above, runs
        </span>
      </h3>
      <ul class="rows">
        {#each key.rule.ranges as r, i (i)}
          <li>
            <input
              type="date"
              value={r.start}
              disabled={!framed}
              aria-label="range start"
              onchange={(e) =>
                onsetrange(key.id, i, e.currentTarget.value, r.end)}
            />
            –
            <input
              type="date"
              value={r.end}
              disabled={!framed}
              aria-label="range end"
              onchange={(e) =>
                onsetrange(key.id, i, r.start, e.currentTarget.value)}
            />
            <CloseButton
              disabled={!framed}
              label="Remove range"
              onclick={() => onremoverange(key.id, i)}
            />
          </li>
        {/each}
      </ul>
      <form
        class="add"
        data-testid="add-range"
        onsubmit={(e) => {
          e.preventDefault();
          onaddrange(key.id, newStart, newEnd);
          newStart = "";
          newEnd = "";
        }}
      >
        <input
          type="date"
          bind:value={newStart}
          disabled={!framed}
          aria-label="new range start"
        />
        –
        <input
          type="date"
          bind:value={newEnd}
          min={newStart || undefined}
          disabled={!framed}
          aria-label="new range end"
        />
        <Button
          variant="primary"
          size="sm"
          type="submit"
          disabled={!framed || (key.rule.ranges.length === 0 && !newStart)}
        >
          Add a range
        </Button>
      </form>
      <p class="muted hint">
        {key.rule.ranges.length === 0
          ? "This key has no range: give the first one its start (and its end)."
          : "Left empty, the start continues the last range and the end is the start."}
      </p>

      <h3>
        Exceptions <span class="muted">
          a date added or removed, whatever the weekday
        </span>
      </h3>
      <ul class="rows" data-testid="exceptions">
        {#each key.rule.exceptions as x (x.date)}
          <li>
            <span class="date">{x.date}</span><span
              class:added={x.state === "added"}
            >
              {x.state}
            </span>
            <CloseButton
              disabled={!framed}
              label="Remove exception"
              onclick={() => onremoveexception(key.id, x.date)}
            />
          </li>
        {/each}
      </ul>
      <form
        class="add"
        onsubmit={(e) => {
          e.preventDefault();
          if (exDate) {
            onsetexception(key.id, exDate, exState);
            exDate = "";
          }
        }}
      >
        <input
          type="date"
          bind:value={exDate}
          disabled={!framed}
          aria-label="exception date"
        />
        <select
          bind:value={exState}
          disabled={!framed}
          aria-label="exception state"
        >
          <option value="added">runs</option><option value="removed">
            does not run
          </option>
        </select>
        <Button
          variant="primary"
          size="sm"
          type="submit"
          disabled={!framed || !exDate}
        >
          Set
        </Button>
      </form>

      <h3>What it carries</h3>
      <Table>
        <table>
          <thead>
            <tr><th>Route</th><th>Trips</th><th>Move to another key</th></tr>
          </thead>
          <tbody>
            {#each key.routes as r (r.route_id)}
              <tr>
                <td>
                  <Button variant="link" onclick={() => onroute(r.route_id)}>
                    {r.name || r.route_id}
                  </Button>
                </td>
                <td>{r.trips}</td>
                <td>
                  <select
                    disabled={!framed}
                    aria-label="Move {r.route_id} to"
                    value=""
                    onchange={(e) => {
                      const to = e.currentTarget.value;
                      if (to) onmove(r.pattern_trips, to);
                    }}
                  >
                    <option value="">—</option>
                    {#each keys.filter((k) => k.id !== key.id) as k (k.id)}<option
                        value={k.id}
                      >
                        {k.id}
                      </option>{/each}
                  </select>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </Table>

      <h3>
        Runs with <span class="muted">
          the combinations it forms in the plan's period
        </span>
      </h3>
      {#if inGroups.length === 0}<p class="muted">
          None in the plan's period.
        </p>{/if}
      <ul class="rows">
        {#each inGroups as g (g.id)}<li>
            <span>{g.id}</span><span class="muted">
              {g.dates.length} days, {weekdaysText(g.weekdays)}
            </span>
          </li>{/each}
      </ul>
    </div>
  {/if}
</section>

<style>
  .keys {
    display: grid;
    grid-template-columns: minmax(14rem, 18rem) 1fr;
    gap: var(--space-4);
    font-size: var(--type-sm);
  }
  h2 {
    margin: 0 0 var(--space-2);
    font-size: var(--type-md);
  }
  h3 {
    margin: var(--space-4) 0 var(--space-1);
    font-size: var(--type-sm);
  }
  h3 .muted {
    font-weight: 400;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .list button {
    width: 100%;
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-2);
    border: 1px solid transparent;
    border-radius: var(--radius-md);
    background: none;
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .list button.on {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .addkey {
    margin-bottom: var(--space-2);
  }
  .detail {
    border-left: 1px solid var(--line);
    padding-left: var(--space-4);
    min-width: 0;
  }
  header {
    display: flex;
    gap: var(--space-4);
    align-items: baseline;
    flex-wrap: wrap;
  }
  .rm {
    margin-left: auto;
  }
  .rows li {
    display: flex;
    gap: var(--space-2);
    align-items: center;
    padding: var(--space-1) 0;
  }
  .date {
    font-variant-numeric: tabular-nums;
  }
  .added {
    color: var(--ok);
  }
  .hint {
    margin: var(--space-1) 0 0;
    font-size: var(--type-sm);
  }
  .add {
    display: flex;
    gap: var(--space-2);
    margin-top: var(--space-1);
  }
  .note {
    padding: var(--space-2);
    border: 1px solid var(--warn);
    border-radius: var(--radius-md);
  }
  .muted {
    color: var(--muted);
  }
  input,
  select {
    font: inherit;
    padding: var(--space-1);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
  }
  @media (max-width: 900px) {
    .keys {
      grid-template-columns: 1fr;
    }
    .detail {
      border-left: 0;
      padding-left: 0;
    }
  }
  .day {
    text-transform: capitalize;
  }
</style>
