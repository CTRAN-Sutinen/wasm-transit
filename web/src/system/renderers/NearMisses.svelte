<script lang="ts">
  import type { MissedConnection } from "../../types/MissedConnection";
  import { clock } from "./designFormat";
  import Button from "../primitives/Button.svelte";
  import Table from "../primitives/Table.svelte";

  let {
    missed,
    stopName,
    onroute,
  }: {
    missed: MissedConnection[];
    stopName: string;
    onroute: (route: string) => void;
  } = $props();

  const m = (s: number) => Math.round(s / 60);
</script>

<section
  class="panel"
  aria-label="Just missed at {stopName}"
  data-testid="near-misses"
>
  <header>
    <h2>Just missed at {stopName}</h2>
    <span class="muted">
      a bus leaves up to 5 min before another arrives, or under a minute after
    </span>
  </header>
  {#if missed.length === 0}
    <p class="muted pad">No near misses here on the group's day.</p>
  {:else}
    <div class="scroll">
      <Table scroll={false}>
        <table>
          <thead>
            <tr><th>Arrives</th><th>Misses</th><th>By</th><th>Next one</th></tr>
          </thead>
          <tbody>
            {#each missed as x, i (i)}
              <tr>
                <td>
                  <Button variant="link" onclick={() => onroute(x.from_route)}>
                    {x.from_route}
                  </Button>
                  {clock(x.arrival_secs)}
                </td>
                <td>
                  <Button variant="link" onclick={() => onroute(x.to_route)}>
                    {x.to_route}
                  </Button>
                  left {clock(x.departure_secs)}
                </td>
                <td>{m(x.missed_by_secs)} min</td>
                <td>
                  {x.next_departure_secs != null
                    ? `${clock(x.next_departure_secs)}, a ${m(x.next_departure_secs - x.arrival_secs)} min wait`
                    : "none that day"}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </Table>
    </div>
  {/if}
</section>

<style>
  .panel {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
  }
  header {
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--line);
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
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
    margin: 0;
    padding: var(--space-2) var(--space-3);
  }
  .scroll {
    max-height: 14rem;
    overflow: auto;
  }
  table {
    font-variant-numeric: tabular-nums;
  }
</style>
