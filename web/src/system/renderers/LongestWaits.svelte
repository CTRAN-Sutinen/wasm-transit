<script lang="ts">
  import type { StopWait } from "../../types/StopWait";
  import { clock } from "./designFormat";
  import Button from "../primitives/Button.svelte";
  import Table from "../primitives/Table.svelte";

  let {
    waits,
    window,
    onstop,
  }: {
    waits: StopWait[];
    window: { from: number; to: number } | null;
    onstop: (stop: string) => void;
  } = $props();

  const m = (s: number) => Math.round(s / 60);
</script>

<section class="panel" aria-label="Longest waits" data-testid="longest-waits">
  <header>
    <h2>Longest waits across the network</h2>
    <span class="muted">
      {window
        ? `${window.from}:00–${window.to}:00, from the window's start to its end`
        : "the whole day, first to last departure"} · each bay on its own
    </span>
  </header>
  {#if waits.length === 0}
    <p class="muted pad">No stop has a wait to read.</p>
  {:else}
    <div class="scroll">
      <Table scroll={false}>
        <table>
          <thead>
            <tr>
              <th>Stop</th><th>Longest wait</th><th>From</th><th>Departures</th>
            </tr>
          </thead>
          <tbody>
            {#each waits as w (w.stop_id)}
              <tr>
                <td>
                  <Button variant="link" onclick={() => onstop(w.stop_id)}>
                    {w.name || w.stop_id}
                  </Button>
                </td>
                <td>{m(w.longest_wait_secs)} min</td>
                <td>
                  {clock(w.wait_from_secs)}–{clock(
                    w.wait_from_secs + w.longest_wait_secs,
                  )}
                </td>
                <td>{w.departures}</td>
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
    max-height: 16rem;
    overflow: auto;
  }
  table {
    font-variant-numeric: tabular-nums;
  }
</style>
