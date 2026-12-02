<script lang="ts">
  import {
    datesText,
    kindText,
    originText,
    stampText,
    timeText,
    titleText,
    whoText,
  } from "./disruptionsFormat";
  import type { Disruption } from "../../types/Disruption";
  import type { NoteRow } from "../../types/NoteRow";
  import type { TripStopView } from "../../types/TripStopView";
  import Button from "../primitives/Button.svelte";
  import RouteBadge from "./RouteBadge.svelte";

  let {
    disruption,
    route,
    color,
    tripStops,
    notes,
    zone,
    date,
    notesOff,
    busy,
    error,
    onclose,
    onnote,
    onstartalert,
  }: {
    disruption: Disruption | null;
    route: string;
    color: string | null;
    tripStops: TripStopView[];
    notes: NoteRow[];
    zone: string | undefined;
    date: string;
    notesOff: string;
    busy: boolean;
    error: string;
    onclose: () => void;
    onnote: (text: string, id: string | null) => Promise<boolean>;
    onstartalert: () => void;
  } = $props();

  let draft = $state("");
  let editing = $state<string | null>(null);
  let edited = $state("");
  async function add() {
    if (draft.trim() && (await onnote(draft.trim(), null))) draft = "";
  }
  async function saveEdit(id: string) {
    if (edited.trim() && (await onnote(edited.trim(), id))) editing = null;
  }
</script>

<section class="detail" data-testid="disruption-detail">
  <div class="back">
    <Button variant="link" onclick={onclose}>‹ Back</Button>
  </div>
  {#if !disruption}
    <p class="muted">Not in today's disruptions</p>
  {:else}
    {@const d = disruption}
    <header>
      {#if route}<RouteBadge name={route} {color} />{/if}
      <div>
        <h2>{kindText(d)}</h2>
        <span class="sub">{originText(d.from)}</span>
      </div>
    </header>
    <p class="title">{titleText(d)}</p>
    {#if d.headsign}<p class="sub">To {d.headsign}</p>{/if}
    {#if d.next_start_secs != null}<p class="sub">
        Next trip {timeText(d.next_start_secs)}
      </p>{/if}
    {#if datesText(d, date)}<p class="sub">{datesText(d, date)}</p>{/if}
    <p
      class="told"
      class:none={!d.explained_by.length}
      data-testid="detail-alert"
    >
      {d.explained_by.length
        ? `Alert ${d.explained_by.join(", ")}`
        : "No alert"}
      {#if !d.explained_by.length}<Button
          variant="link"
          onclick={onstartalert}
          data-testid="detail-start-alert"
        >
          Start alert
        </Button>{/if}
    </p>

    {#if d.trip && tripStops.length}
      <h3>Stops not served <span class="count">{tripStops.length}</span></h3>
      <ol class="stops">
        {#each tripStops as s, i (i)}
          <li>
            <span>{s.name}</span><span class="time">
              {timeText(s.departure_secs)}
            </span>
          </li>
        {/each}
      </ol>
    {:else if !d.trip && d.stops?.length}
      <h3>
        {d.from === "stops" ? "Stop" : "Stops not served"}
        <span class="count">{d.stops.length}</span>
      </h3>
      <ol class="stops">
        {#each d.stops as s (s.id)}
          <li><span>{s.name ?? s.id}</span><span class="time">{s.id}</span></li>
        {/each}
      </ol>
    {/if}

    <h3>Notes <span class="count">{notes.length}</span></h3>
    {#if notesOff}<p class="muted">{notesOff}</p>{:else if notes.length === 0}<p
        class="muted"
      >
        No notes
      </p>{/if}
    <ul class="notes" data-testid="detail-notes">
      {#each notes as n (n.id)}
        <li>
          <span class="sub">
            {whoText(n.note.written.by)} · {stampText(
              n.note.written.at,
              zone,
              date,
            )}
          </span>
          {#if editing === n.id}
            <textarea rows="3" bind:value={edited} aria-label="Note"></textarea>
            <span class="row">
              <Button onclick={() => (editing = null)}>Cancel</Button>
              <Button
                variant="primary"
                disabled={busy || !edited.trim()}
                onclick={() => saveEdit(n.id)}
              >
                Save
              </Button>
            </span>
          {:else}
            <span>{n.note.text}</span>
            <span class="row">
              {#if n.note.edited}<span class="sub">
                  Edited {stampText(n.note.edited.at, zone, date)} by {whoText(
                    n.note.edited.by,
                  )}
                </span>{/if}
              <Button
                variant="link"
                onclick={() => ((editing = n.id), (edited = n.note.text))}
              >
                Edit
              </Button>
            </span>
          {/if}
        </li>
      {/each}
    </ul>
    <div class="write" data-testid="note-box">
      <textarea rows="3" placeholder="Note" aria-label="Note" bind:value={draft}
      ></textarea>
      <span class="row">
        <span class="sub">Internal · Can't be deleted</span>
        <Button
          variant="primary"
          disabled={busy || !draft.trim()}
          onclick={add}
          data-testid="add-note"
        >
          Add note
        </Button>
      </span>
      {#if error}<span class="bad" role="alert">{error}</span>{/if}
    </div>
  {/if}
</section>

<style>
  .detail {
    display: grid;
    gap: var(--space-2);
  }
  .back {
    justify-self: start;
    margin-bottom: var(--space-2);
  }
  header {
    display: flex;
    gap: var(--space-3);
    align-items: center;
  }
  h2 {
    font-size: var(--type-lg);
    margin: 0;
  }
  h3 {
    font-size: var(--type-md);
    margin: var(--space-3) 0 var(--space-1);
    display: flex;
    gap: var(--space-2);
    align-items: center;
  }
  .count {
    font-weight: 600;
    background: var(--hover);
    border-radius: 999px;
    padding: 0 var(--space-2);
    font-size: var(--type-sm);
  }
  .title {
    font-weight: 600;
    margin: var(--space-2) 0 0;
  }
  p {
    margin: 0;
  }
  .sub {
    display: block;
    color: var(--muted);
    font-size: var(--type-sm);
  }
  .told {
    font-size: var(--type-sm);
    font-weight: 600;
    color: var(--info);
    margin-top: var(--space-1);
  }
  .told.none {
    color: var(--warn);
  }
  .stops,
  .notes {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .stops li {
    display: flex;
    justify-content: space-between;
    gap: var(--space-4);
    padding: var(--space-1) 0;
    border-top: 1px solid var(--line);
    font-size: var(--type-md);
  }
  .time {
    color: var(--muted);
    white-space: nowrap;
  }
  .write {
    display: grid;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
  textarea {
    font: inherit;
    padding: var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    resize: vertical;
  }
  .row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-2);
  }
  .bad {
    color: var(--bad);
    font-size: var(--type-sm);
  }
  .notes li {
    display: grid;
    gap: 0.1rem;
    padding: var(--space-2) 0;
    border-top: 1px solid var(--line);
  }
</style>
