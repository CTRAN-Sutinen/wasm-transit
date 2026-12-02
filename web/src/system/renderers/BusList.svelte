<script lang="ts">
  import type { RouteBus } from "../../types/RouteBus";
  import { timeText } from "./disruptionsFormat";
  import { statusText, statusTone } from "./rideFormat";

  let {
    buses,
    route,
    off,
    picked,
    onpick,
  }: {
    buses: RouteBus[] | null;
    route: string;
    off: string;
    picked: string | null;
    onpick: (bus: RouteBus) => void;
  } = $props();

  const name = (b: RouteBus) =>
    b.vehicle
      ? `Bus ${b.vehicle.label ?? b.vehicle.vehicle_id ?? b.vehicle.key}`
      : "No bus reporting";
</script>

<section class="buses" data-testid="route-buses">
  <h2>
    Buses on {route}
    {#if buses}<span class="count">{buses.length}</span>{/if}
  </h2>
  {#if off}
    <p class="muted">{off}</p>
  {:else if !buses}
    <p class="muted">Reading the buses…</p>
  {:else if buses.length === 0}
    <p class="muted">No bus reports on this route now.</p>
  {:else}
    <ul>
      {#each buses as b (b.key)}
        {@const tone = statusTone(b.status)}
        <li>
          <button
            type="button"
            class:on={picked === b.key}
            disabled={!b.trip}
            onclick={() => onpick(b)}
            data-testid="bus-row"
            data-key={b.key}
          >
            <span class="who">
              <strong>{name(b)}</strong>
              {#if b.headsign}<span class="sub">to {b.headsign}</span>{/if}
            </span>
            <span class="status {tone}" data-status={b.status}>
              {statusText(b.status, b.delay_secs)}
            </span>
            {#if b.next}
              <span class="next">
                Next: {b.next.stop.name ?? b.next.stop.id} · {timeText(
                  b.next.expected_secs,
                )}{#if b.next.expected_secs !== b.next.scheduled_secs}{" "}<span
                    class="sched"
                  >
                    (scheduled {timeText(b.next.scheduled_secs)})
                  </span>{/if}
              </span>
            {:else if !b.trip}
              <span class="next">Not on a scheduled trip</span>
            {:else}
              <span class="next">Past its last stop</span>
            {/if}
            {#if b.vehicle && b.vehicle.trip !== b.trip && b.trip}
              <span class="next">
                Its next trip: the bus is still on the one before
              </span>
            {/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  h2 {
    font-size: 0.95rem;
    margin: 0 0 0.6rem;
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .count {
    font-weight: 600;
    background: var(--hover);
    border-radius: 999px;
    padding: 0 0.5rem;
    font-size: 0.8rem;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.4rem;
  }
  button {
    width: 100%;
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.15rem 0.6rem;
    text-align: left;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: inherit;
    font: inherit;
    padding: 0.5rem 0.65rem;
    cursor: pointer;
  }
  button:hover:not(:disabled) {
    background: var(--hover);
  }
  button.on {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px var(--accent);
  }
  button:disabled {
    cursor: default;
  }
  .who {
    display: flex;
    gap: 0.4rem;
    align-items: baseline;
    min-width: 0;
  }
  .sub,
  .sched {
    color: var(--muted);
    font-size: 0.85rem;
  }
  .next {
    grid-column: 1 / -1;
    font-size: 0.85rem;
  }
  .status {
    font-size: 0.85rem;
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
</style>
