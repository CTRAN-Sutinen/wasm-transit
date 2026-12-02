<script lang="ts">
  import type { FleetSummary } from "../../types/FleetSummary";
  import type { Suggestion } from "../../types/transit_runs/Suggestion";
  import type { BlockChainTrip } from "../../types/BlockChainTrip";
  import { clock, fixed, mins } from "./designFormat";
  import Button from "../primitives/Button.svelte";
  import Table from "../primitives/Table.svelte";
  const n = (k: number, one: string, many = `${one}s`) =>
    `${k} ${k === 1 ? one : many}`;

  let {
    fleet,
    suggestion,
    framed,
    onadopt,
    onroute,
    block = "",
    blockTrips = null,
    blockError = "",
    onblock,
    stopName = (id: string) => id,
  }: {
    fleet: FleetSummary | null;
    suggestion: Suggestion | null;
    framed: boolean;
    onadopt: () => void;
    onroute: (route: string) => void;
    block?: string;
    blockTrips?: BlockChainTrip[] | null;
    blockError?: string;
    onblock?: (block: string) => void;
    stopName?: (id: string) => string;
  } = $props();

  const spans = $derived(fleet?.spans ?? []);
  const axisFrom = $derived(
    spans.length
      ? Math.floor(Math.min(...spans.map((b) => b.first_start_secs)) / 3600) *
          3600
      : 0,
  );
  const axisTo = $derived(
    spans.length
      ? Math.ceil(Math.max(...spans.map((b) => b.last_end_secs)) / 3600) * 3600
      : 3600,
  );
  const pct = (secs: number) =>
    ((secs - axisFrom) / Math.max(1, axisTo - axisFrom)) * 100;
  const hours = $derived(
    Array.from(
      { length: (axisTo - axisFrom) / 3600 + 1 },
      (_, i) => axisFrom + i * 3600,
    ),
  );
  let filter = $state("");
  function reveal(node: HTMLElement, on: boolean) {
    if (on) node.scrollIntoView({ block: "start" });
    return {
      update: (now: boolean) => {
        if (now) node.scrollIntoView({ block: "start" });
      },
    };
  }
  const shown = $derived(
    filter
      ? spans.filter((b) =>
          b.block_id.toLowerCase().includes(filter.toLowerCase()),
        )
      : spans,
  );

  const unassigned = $derived(
    suggestion
      ? suggestion.blocks.reduce((n, b) => n + b.trips.length, 0) +
          suggestion.unblocked.length
      : 0,
  );
</script>

<section
  class="fleet"
  aria-label="Vehicles and hours"
  data-testid="fleet-panel"
>
  {#if fleet}
    <div class="cards">
      <div>
        <small>Peak vehicles</small><b>{fleet.peak_vehicles}</b><span>
          {fleet.peak_at_secs != null ? `at ${clock(fleet.peak_at_secs)}` : ""}
        </span>
      </div>
      <div>
        <small>Platform hours</small><b>{fixed(fleet.platform_hours)}</b><span>
          {n(fleet.blocks, "block")}
        </span>
      </div>
      <div><small>Revenue hours</small><b>{fixed(fleet.revenue_hours)}</b></div>
      <div><small>Layover hours</small><b>{fixed(fleet.layover_hours)}</b></div>
    </div>
  {/if}
  {#if suggestion}
    <h3>Trips on no block</h3>
    {#if unassigned === 0}
      <p class="muted" data-testid="all-blocked">
        Every trip of the day is on a block.
      </p>
    {:else}
      <p data-testid="unblocked">
        {unassigned === 1 ? "1 trip is" : `${unassigned} trips are`} on no block,
        so no vehicle is counted for them. Suggested: {n(
          suggestion.blocks.length,
          "block",
        )}, {suggestion.added_vehicles > 0
          ? `${n(suggestion.added_vehicles, "more vehicle", "more vehicles")} at the peak (${suggestion.peak_vehicles})`
          : "no more vehicles at the peak"}.
        {#if suggestion.unblocked.length}{suggestion.unblocked.length} cannot be blocked.{/if}
      </p>
      <ul class="blocks">
        {#each suggestion.blocks as b (b.block_id)}
          <li>
            <strong>{b.block_id}</strong>
            {n(b.trips.length, "trip")}, {clock(b.trips[0].start_secs)}–{clock(
              b.trips.at(-1)?.end_secs,
            )},
            {#each [...new Set(b.trips.map((t) => t.route))] as r (r)}<button
                type="button"
                class="chip"
                onclick={() => onroute(r)}
              >
                {r}
              </button>{/each}
          </li>
        {/each}
      </ul>
      <div class="adopt">
        <Button
          variant="primary"
          disabled={!framed}
          onclick={onadopt}
          data-testid="adopt-blocks"
        >
          Adopt the suggested blocks
        </Button>
      </div>
    {/if}
  {/if}
  {#if spans.length}
    <div class="blockhead">
      <h3>
        Blocks <span class="muted">
          {spans.length} out; a bar is one vehicle, out to in. Open one for its trips.
        </span>
      </h3>
      <input
        type="search"
        bind:value={filter}
        placeholder="Find a block…"
        aria-label="Find a block"
      />
    </div>
    <div class="gantt" data-testid="blocks">
      <div class="axis">
        <span></span>
        <div class="ticks">
          {#each hours as h (h)}<i style="left:{pct(h)}%">
              {clock(h).replace(/:00$/, "")}
            </i>{/each}
        </div>
        <span></span>
      </div>
      {#each shown as b (b.block_id)}
        <button
          type="button"
          class="brow"
          use:reveal={b.block_id === block}
          class:on={b.block_id === block}
          aria-expanded={b.block_id === block}
          onclick={() => onblock?.(b.block_id)}
        >
          <span class="bid">{b.block_id}</span>
          <span class="track">
            <span
              class="bar"
              style="left:{pct(b.first_start_secs)}%; width:{pct(
                b.last_end_secs,
              ) - pct(b.first_start_secs)}%"
              title="{clock(b.first_start_secs)}–{clock(b.last_end_secs)}"
            ></span>
            {#if b.longest_gap_secs != null && b.longest_gap_at_secs != null && b.longest_gap_secs >= 1800}
              <span
                class="gap"
                style="left:{pct(b.longest_gap_at_secs)}%; width:{pct(
                  b.longest_gap_at_secs + b.longest_gap_secs,
                ) - pct(b.longest_gap_at_secs)}%"
                title="longest gap {mins(b.longest_gap_secs)} min from {clock(
                  b.longest_gap_at_secs,
                )}"
              ></span>
            {/if}
          </span>
          <span class="bnum">
            {n(b.trips, "trip")} · {clock(b.first_start_secs)}–{clock(
              b.last_end_secs,
            )} · {fixed(b.span_secs / 3600)} h
          </span>
        </button>
        {#if b.block_id === block}
          <div class="chain" data-testid="block-chain">
            {#if blockError}<p class="bad">
                Could not read the block: {blockError}
              </p>
            {:else if !blockTrips}<p class="muted">Reading…</p>
            {:else}
              <Table scroll={false}>
                <table>
                  <thead>
                    <tr>
                      <th>Route</th><th>Start</th><th>End</th><th>From</th><th>
                        To
                      </th><th>Layover after</th>
                    </tr>
                  </thead>
                  <tbody>
                    {#each blockTrips as t, i (`${t.trip}|${t.start_secs}|${i}`)}
                      <tr class:off={!t.runs}>
                        <td>
                          <button
                            type="button"
                            class="chip"
                            onclick={() => onroute(t.route)}
                          >
                            {t.route_name || t.route}
                          </button>
                        </td>
                        <td>{clock(t.start_secs)}</td>
                        <td>{t.runs ? clock(t.end_secs) : "does not run"}</td>
                        <td title={t.first_stop}>{stopName(t.first_stop)}</td>
                        <td title={t.last_stop}>{stopName(t.last_stop)}</td>
                        <td>
                          {t.layover_after_secs != null
                            ? `${mins(t.layover_after_secs)} min`
                            : ""}
                        </td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </Table>
            {/if}
          </div>
        {/if}
      {/each}
    </div>
  {/if}
</section>

<style>
  .fleet {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    font-size: var(--type-sm);
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }
  .cards div {
    padding: var(--space-2) var(--space-3);
    border-right: 1px solid var(--line);
    display: flex;
    flex-direction: column;
  }
  small {
    color: var(--muted);
    font-size: var(--type-sm);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  b {
    font-size: var(--type-lg);
    font-variant-numeric: tabular-nums;
  }
  span {
    color: var(--muted);
    font-size: var(--type-sm);
  }
  h3 {
    margin: var(--space-2) 0 0;
    font-size: var(--type-sm);
  }
  p {
    margin: 0;
  }
  .blocks {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .blocks li {
    padding: var(--space-1) 0;
    border-bottom: 1px solid var(--line);
  }
  .chip {
    font: inherit;
    font-size: var(--type-sm);
    border: 1px solid var(--accent);
    color: var(--accent);
    background: none;
    border-radius: var(--radius-sm);
    margin-left: var(--space-1);
    padding: 0 var(--space-1);
    cursor: pointer;
  }
  .adopt {
    align-self: flex-start;
  }
  .muted {
    color: var(--muted);
  }
  h3 .muted {
    font-weight: 400;
    font-size: var(--type-sm);
  }
  .bad {
    color: var(--bad);
    margin: 0;
  }
  .blockhead {
    display: flex;
    gap: var(--space-4);
    align-items: baseline;
    justify-content: space-between;
  }
  .blockhead input {
    font: inherit;
    font-size: var(--type-sm);
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
  }
  .gantt {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    max-height: 60vh;
    overflow: auto;
  }
  .axis,
  .brow {
    display: grid;
    grid-template-columns: 7rem 1fr 15rem;
    gap: var(--space-2);
    align-items: center;
  }
  .brow {
    scroll-margin-top: 1.6rem;
  }
  .axis {
    position: sticky;
    top: 0;
    background: var(--surface);
    border-bottom: 1px solid var(--line);
    height: 1.4rem;
    z-index: 1;
  }
  .ticks,
  .track {
    position: relative;
    height: 100%;
  }
  .ticks i {
    position: absolute;
    top: var(--space-1);
    transform: translateX(-50%);
    font-style: normal;
    font-size: var(--type-sm);
    color: var(--muted);
  }
  .brow {
    width: 100%;
    font: inherit;
    font-size: var(--type-sm);
    border: 0;
    border-bottom: 1px solid var(--line);
    background: none;
    color: var(--text);
    padding: var(--space-1) var(--space-2);
    height: 1.6rem;
    cursor: pointer;
    text-align: left;
  }
  .brow:hover,
  .brow.on {
    background: var(--accent-soft);
  }
  .bid {
    font-variant-numeric: tabular-nums;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .bnum {
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .track {
    height: 0.7rem;
  }
  .bar {
    position: absolute;
    top: 0;
    bottom: 0;
    background: var(--accent);
    border-radius: var(--radius-sm);
  }
  .gap {
    position: absolute;
    top: 0;
    bottom: 0;
    background: var(--surface);
    opacity: 0.75;
  }
  .chain {
    padding: var(--space-2) var(--space-2) var(--space-2) 7.6rem;
    border-bottom: 1px solid var(--line);
  }
  .chain th,
  .chain td {
    text-align: left;
    font-variant-numeric: tabular-nums;
  }
  tr.off td {
    color: var(--muted);
  }
</style>
