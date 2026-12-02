<script lang="ts">
  import type { BusTrip } from "../../types/BusTrip";
  import { timeText } from "./disruptionsFormat";
  import { delayText, statusText, statusTone } from "./rideFormat";
  import Table from "../primitives/Table.svelte";
  import RouteBadge from "./RouteBadge.svelte";

  let {
    trip,
    color,
    off,
    onclose,
    onstop,
  }: {
    trip: BusTrip | null;
    color: string | null;
    off: string;
    onclose: () => void;
    onstop: (stop: { id: string; label: string }) => void;
  } = $props();

  const next = $derived(trip?.next?.index ?? -1);
</script>

<section class="trip" data-testid="bus-trip">
  <header>
    <button type="button" class="back" aria-label="Back" onclick={onclose}>
      ‹
    </button>
    {#if trip}
      <RouteBadge name={trip.route_name ?? trip.route} {color} />
      <div class="title">
        <strong>
          {trip.vehicle
            ? `Bus ${trip.vehicle.label ?? trip.vehicle.vehicle_id ?? trip.vehicle.key}`
            : "No bus reporting"}
        </strong>
        <span class="sub">
          {#if trip.headsign}to {trip.headsign} ·{" "}{/if}leaves {timeText(
            trip.start_secs,
          )}
        </span>
      </div>
      <span class="status {statusTone(trip.status)}" data-status={trip.status}>
        {trip.canceled ? "Cancelled" : statusText(trip.status, trip.delay_secs)}
      </span>
    {/if}
  </header>

  {#if off}
    <p class="muted">{off}</p>
  {:else if !trip}
    <p class="muted">Reading the trip…</p>
  {:else}
    <Table scroll={false}>
      <table data-testid="bus-stops">
        <thead>
          <tr>
            <th>Stop</th>
            <th>Scheduled</th>
            <th>Expected</th>
          </tr>
        </thead>
        <tbody>
          {#each trip.stops as s, i (i)}
            <tr
              class:passed={next >= 0 && i < next}
              class:next={i === next}
              class:skipped={s.skipped}
              data-next={i === next ? "" : undefined}
            >
              <td>
                <button
                  type="button"
                  class="stop"
                  onclick={() =>
                    onstop({ id: s.stop.id, label: s.stop.name ?? s.stop.id })}
                >
                  {s.stop.name ?? s.stop.id}
                </button>
                {#if s.skipped}<span class="tag">Skipped</span>{/if}
              </td>
              <td class="t" class:tp={s.timepoint}>
                {timeText(s.scheduled_departure)}
              </td>
              <td class="t">
                {#if s.expected_secs != null}
                  {timeText(s.expected_secs)}
                  {#if delayText(s.delay_secs)}<span class="d">
                      {delayText(s.delay_secs)}
                    </span>{/if}
                {:else}
                  <span class="muted">—</span>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </Table>
  {/if}
</section>

<style>
  header {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
  }
  .back {
    border: 0;
    background: none;
    color: var(--text);
    cursor: pointer;
    border-radius: var(--radius-lg);
    width: 2rem;
    height: 2rem;
    font-size: var(--type-xl);
    line-height: 1;
  }
  .back:hover {
    background: var(--hover);
  }
  .title {
    display: grid;
    min-width: 0;
    flex: 1;
  }
  .sub {
    color: var(--muted);
    font-size: var(--type-sm);
  }
  .status {
    font-size: var(--type-sm);
    font-weight: 600;
  }
  .status.ok {
    color: var(--ok);
  }
  .status.warn {
    color: var(--warn);
  }
  .status.bad {
    color: var(--bad);
  }
  .status.sched {
    color: var(--muted);
  }
  td {
    vertical-align: top;
  }
  .t {
    white-space: nowrap;
  }
  .tp {
    font-weight: 600;
  }
  .d {
    display: block;
    font-size: var(--type-sm);
    color: var(--warn);
  }
  tr.passed {
    color: var(--muted);
  }
  tr.next {
    background: var(--accent-soft);
    font-weight: 600;
  }
  tr.skipped .stop {
    text-decoration: line-through;
  }
  .stop {
    border: 0;
    background: none;
    padding: 0;
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .stop:hover {
    text-decoration: underline;
  }
  .tag {
    font-size: var(--type-sm);
    color: var(--bad);
    margin-left: var(--space-1);
  }
</style>
