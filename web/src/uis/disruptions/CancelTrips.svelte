<script lang="ts">
  import { timeText } from "../../system/renderers/disruptionsFormat";
  import type { BlockChainTrip } from "../../types/BlockChainTrip";
  import type { DayBlock } from "../../types/DayBlock";
  import Button from "../../system/primitives/Button.svelte";
  import Combobox from "../../system/primitives/Combobox.svelte";
  import Field from "../../system/primitives/Field.svelte";

  let {
    blocks,
    block,
    trips,
    busy,
    error,
    off,
    onblock,
    oncancel,
    oncancelfrom,
  }: {
    blocks: DayBlock[];
    block: string;
    trips: BlockChainTrip[];
    busy: boolean;
    error: string;
    off: string;
    onblock: (block: string) => void;
    oncancel: (
      picks: { trip: string; start_secs: number }[],
      reason: string,
    ) => Promise<boolean>;
    oncancelfrom: (from_secs: number, reason: string) => Promise<boolean>;
  } = $props();

  // The day view leaves out a trip that the edit document cancels, so only
  // the trips still running are offered.
  const running = $derived(trips.filter((t) => t.runs));
  const key = (t: BlockChainTrip) => `${t.trip}@${t.start_secs}`;
  let picked = $state<string[]>([]);
  let from = $state("");
  let reason = $state("");

  $effect(() => {
    void block;
    picked = [];
    from = "";
  });

  async function cancelPicked(): Promise<void> {
    const picks = running
      .filter((t) => picked.includes(key(t)))
      .map((t) => ({ trip: t.trip, start_secs: t.start_secs }));
    if (picks.length && (await oncancel(picks, reason))) {
      picked = [];
      reason = "";
    }
  }

  async function cancelFrom(): Promise<void> {
    if (from === "") return;
    if (await oncancelfrom(Number(from), reason)) {
      from = "";
      reason = "";
    }
  }
</script>

<div class="cancel" data-testid="cancel-form">
  <div class="line">
    <div class="grow">
      <Combobox
        label="Block"
        value={block}
        options={blocks.map((b) => ({
          value: b.block_id,
          label: b.block_id,
          sub: `${b.trip_count} trips`,
        }))}
        onchange={onblock}
        placeholder="Block"
      />
    </div>
    {#if block}
      <Button
        variant="quiet"
        onclick={() => onblock("")}
        data-testid="clear-block"
      >
        Clear
      </Button>
    {/if}
  </div>
  {#if off}<p class="muted">{off}</p>{/if}
  {#if block && running.length === 0 && !off}
    <p class="muted">No trip of this block still runs today</p>
  {/if}
  {#if running.length}
    <ul class="trips" data-testid="block-trips">
      {#each running as t (key(t))}
        <li>
          <label>
            <input
              type="checkbox"
              value={key(t)}
              bind:group={picked}
              data-testid="block-trip"
            />
            <span class="time">{timeText(t.start_secs)}</span>
            <span>{t.route_name}</span>
          </label>
        </li>
      {/each}
    </ul>
    <Field label="Why">
      <textarea
        rows="2"
        bind:value={reason}
        placeholder="Kept as a note on each cancel"
        data-testid="cancel-reason"></textarea>
    </Field>
    <div class="line">
      <Button
        variant="danger"
        disabled={busy || picked.length === 0}
        onclick={cancelPicked}
        data-testid="cancel-picked"
      >
        Cancel {picked.length || ""}
        {picked.length === 1 ? "trip" : "trips"}
      </Button>
    </div>
    <div class="line">
      <Field label="Or the block from">
        <select bind:value={from} data-testid="cancel-from">
          <option value="">Choose a time</option>
          {#each running as t (key(t))}
            <option value={String(t.start_secs)}>
              {timeText(t.start_secs)}
            </option>
          {/each}
        </select>
      </Field>
      <Button
        variant="danger"
        disabled={busy || from === ""}
        onclick={cancelFrom}
        data-testid="cancel-block-from"
      >
        Cancel the block from then on
      </Button>
    </div>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</div>

<style>
  .cancel {
    display: grid;
    gap: var(--space-2);
  }
  .trips {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 14rem;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
  }
  .trips li + li {
    border-top: 1px solid var(--line);
  }
  .trips label {
    display: flex;
    gap: var(--space-2);
    align-items: center;
    padding: var(--space-1) var(--space-2);
    cursor: pointer;
  }
  .time {
    font-variant-numeric: tabular-nums;
    min-width: 5rem;
  }
  textarea {
    font: inherit;
    padding: var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    resize: vertical;
  }
  .line {
    display: flex;
    gap: var(--space-2);
    align-items: end;
  }
  .grow {
    flex: 1;
  }
  .error {
    color: var(--bad);
    margin: 0;
  }
  /* A field in a row sits on the row's baseline. */
  .line :global(.field) {
    margin: 0;
  }
</style>
