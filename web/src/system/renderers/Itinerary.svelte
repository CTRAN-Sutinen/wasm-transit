<script lang="ts">
  /// Nothing is added up here. The trip's span is door to door and comes from
  /// the router.
  import type { Itinerary } from "../../types/Itinerary";
  import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
  import RouteBadge from "./RouteBadge.svelte";
  import {
    clock,
    clockText,
    delayText,
    durationText,
    leaveText,
    routeColor,
    walkText,
  } from "./rideFormat";

  let {
    itinerary,
    routes,
    now = false,
  }: {
    itinerary: Itinerary;
    routes: DirectoryRoute[];
    now?: boolean;
  } = $props();

  const colors = $derived(
    new Map(routes.map((r) => [r.route_id, routeColor(r.color)])),
  );
</script>

<div class="itinerary" data-testid="itinerary">
  <p class="span">
    <b>
      {clock(itinerary.leave_secs).hm}<small>
        {clock(itinerary.leave_secs).ap}
      </small>
    </b>
    <span class="arrow">→</span>
    <b>
      {clock(itinerary.arrival_secs).hm}<small>
        {clock(itinerary.arrival_secs).ap}
      </small>
    </b>
    <span class="duration" data-testid="duration">
      {durationText(itinerary.duration_secs)}
    </span>
  </p>
  {#if now}<p class="leave" data-testid="leave">
      {leaveText(itinerary.leave)}
    </p>{/if}

  <ol class="legs">
    {#each itinerary.legs as leg, i (i)}
      {#if leg.type === "transit"}
        {@const late = delayText(leg.board_delay_secs)}
        <li
          class="ride"
          style:--route={colors.get(leg.route_id) ?? null}
          style:--route-text={colors.get(leg.route_id) ? "#fff" : null}
        >
          <div class="stopline">
            <span class="t">{clockText(leg.board_secs)}</span>
            <span class="place">{leg.board_stop_name}</span>
          </div>
          <div class="body">
            <RouteBadge
              name={leg.route_name}
              color={colors.get(leg.route_id) ?? null}
            />
            <span class="to">to {leg.headsign}</span>
            {#if late}<span
                class="late"
                class:early={(leg.board_delay_secs ?? 0) < 0}
              >
                {late}
              </span>
            {:else if leg.board_delay_secs === 0}<span class="ontime">
                On time
              </span>{/if}
          </div>
          <div class="stopline end">
            <span class="t">{clockText(leg.alight_secs)}</span>
            <span class="place">Get off at {leg.alight_stop_name}</span>
          </div>
        </li>
      {:else}
        <li class="walk">
          <span>{walkText(leg.walk_secs)} to {leg.to_stop_name}</span>
        </li>
      {/if}
    {/each}
  </ol>
  <p class="arrive">
    Arrive <b>{itinerary.to_stop_name}</b> at
    <b>{clockText(itinerary.arrival_secs)}</b>
  </p>
</div>

<style>
  .span {
    font-size: var(--type-xl);
    margin: 0 0 var(--space-2);
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.02em;
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
  }
  .span small {
    font-size: 0.55em;
    color: var(--muted);
    margin-left: 0.1em;
    font-weight: 600;
  }
  .arrow {
    color: var(--muted);
    font-size: var(--type-lg);
  }
  .duration {
    font-size: var(--type-md);
    color: var(--muted);
    font-weight: 600;
    margin-left: auto;
  }
  .leave {
    margin: -0.3rem 0 var(--space-2);
    font-weight: 650;
    color: var(--accent);
  }
  .legs {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
  }
  .ride {
    position: relative;
    padding: 0.1rem 0 0.1rem 1.4rem;
  }
  .ride::before {
    content: "";
    position: absolute;
    left: 0.38rem;
    top: 0.6rem;
    bottom: 0.6rem;
    width: 5px;
    border-radius: var(--radius-sm);
    background: var(--route, var(--accent));
  }
  .stopline {
    display: flex;
    gap: var(--space-2);
    align-items: baseline;
    position: relative;
  }
  .stopline::before {
    content: "";
    position: absolute;
    left: -1.25rem;
    top: 0.35rem;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--surface);
    border: 2.5px solid var(--route, var(--accent));
  }
  .t {
    font-variant-numeric: tabular-nums;
    font-weight: 650;
    min-width: 4.4rem;
    font-size: var(--type-md);
  }
  .place {
    font-size: var(--type-md);
  }
  .end .place {
    color: var(--muted);
  }
  .body {
    display: flex;
    gap: var(--space-2);
    align-items: center;
    flex-wrap: wrap;
    margin: var(--space-2) 0 var(--space-2) 5rem;
  }
  .to {
    font-weight: 600;
    font-size: var(--type-md);
  }
  .late {
    color: var(--warn);
    font-size: var(--type-sm);
    font-weight: 650;
  }
  .late.early {
    color: var(--bad);
  }
  .ontime {
    color: var(--ok);
    font-size: var(--type-sm);
    font-weight: 650;
  }
  .walk {
    position: relative;
    padding: var(--space-2) 0 var(--space-2) 6.4rem;
    color: var(--muted);
    font-size: var(--type-sm);
  }
  .walk::before {
    content: "";
    position: absolute;
    left: 0.5rem;
    top: 0.2rem;
    bottom: 0.2rem;
    border-left: 3px dotted var(--muted);
  }
  .arrive {
    margin: var(--space-3) 0 0;
    font-size: var(--type-md);
  }
</style>
