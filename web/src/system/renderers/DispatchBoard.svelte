<script lang="ts">
  import type { Snippet } from "svelte";
  import {
    gapText,
    originText,
    stampText,
    timeText,
    titleText,
    whoText,
  } from "./disruptionsFormat";
  import type { AlertGap } from "../../types/AlertGap";
  import type { AlertSource } from "../../types/AlertSource";
  import type { DayBlock } from "../../types/DayBlock";
  import type { DirectoryRoute } from "../../types/cap_directory/DirectoryRoute";
  import type { DirectoryStop } from "../../types/cap_directory/DirectoryStop";
  import type { Disruption } from "../../types/Disruption";
  import type { NoteRow } from "../../types/NoteRow";
  import type { NoteTarget } from "../../types/NoteTarget";
  import type { Today } from "../../types/Today";
  import Button from "../primitives/Button.svelte";
  import Combobox from "../primitives/Combobox.svelte";
  import Field from "../primitives/Field.svelte";

  let {
    gaps,
    gapsOff,
    day,
    routes,
    blocks,
    stops,
    notes,
    zone,
    date,
    notesOff,
    busy,
    cancel,
    onopen,
    onstart,
    onnote,
    onrestore,
  }: {
    gaps: AlertGap[];
    gapsOff: string;
    day: Today | null;
    routes: DirectoryRoute[];
    blocks: DayBlock[];
    stops: DirectoryStop[];
    notes: NoteRow[];
    zone: string | undefined;
    date: string;
    notesOff: string;
    busy: boolean;
    cancel: Snippet;
    onopen: (source: AlertSource) => void;
    onstart: (source: AlertSource) => void;
    onnote: (target: NoteTarget, text: string) => Promise<boolean>;
    onrestore: (recordId: string) => Promise<boolean>;
  } = $props();

  const routeName = (id: string) =>
    routes.find((r) => r.route_id === id)?.name ?? id;

  type Row = { route: string; d: Disruption };
  const rows = (pick: (d: Disruption) => boolean): Row[] =>
    (day?.routes ?? []).flatMap((r) =>
      r.disruptions.filter(pick).map((d) => ({ route: r.name, d })),
    );
  const detours = $derived(rows((d) => d.from !== "stops" && !d.trip));
  const feedCancels = $derived(rows((d) => !!d.trip && d.from === "feed"));
  const ownCancels = $derived(rows((d) => !!d.trip && d.from === "edits"));

  const stopName = (id: string) =>
    stops.find((st) => st.stop_id === id)?.name ?? id;

  // The day's disruptions name a cancelled trip by its route and first stop.
  function tripAbout(trip: string, start: number): string {
    const row = (day?.routes ?? [])
      .flatMap((r) => r.disruptions.map((d) => ({ route: r.name, d })))
      .find(
        ({ d }) =>
          d.trip === trip && (d.start_secs == null || d.start_secs === start),
      );
    const when = timeText(start);
    if (!row) return `Trip ${trip} at ${when}`;
    const from = row.d.first_stop?.name;
    return `Route ${row.route}, the ${when} trip${from ? ` from ${from}` : ""}`;
  }

  function about(target: NoteTarget): string {
    switch (target.kind) {
      case "trip":
        return tripAbout(target.trip, target.start_secs);
      case "edit":
        return `Record ${target.id}`;
      case "alert":
        return `Alert ${target.id}`;
      case "stop":
        return `Stop ${stopName(target.stop)}`;
      case "route":
        return `Route ${routeName(target.route)}`;
      case "block":
        return `Block ${target.block}`;
      case "day":
        return "The day";
    }
  }

  const opens = (t: NoteTarget): t is AlertSource =>
    t.kind === "trip" || t.kind === "edit" || t.kind === "stop";

  type About = "day" | "route" | "block" | "stop";
  let noteAbout = $state<About>("day");
  let noteRoute = $state("");
  let noteBlock = $state("");
  let noteStop = $state("");
  let draft = $state("");
  const target = $derived<NoteTarget | null>(
    noteAbout === "day"
      ? { kind: "day", date }
      : noteAbout === "route"
        ? noteRoute
          ? { kind: "route", route: noteRoute }
          : null
        : noteAbout === "block"
          ? noteBlock
            ? { kind: "block", block: noteBlock, date }
            : null
          : noteStop
            ? { kind: "stop", stop: noteStop }
            : null,
  );

  async function addNote(): Promise<void> {
    if (!target || !draft.trim()) return;
    if (await onnote(target, draft.trim())) draft = "";
  }
</script>

{#snippet cancelRows(list: Row[], testid: string)}
  {#each list as { route, d } (JSON.stringify(d.source))}
    {@const source = d.source}
    <div class="cancel-row" data-testid={testid}>
      <button type="button" class="item" onclick={() => onopen(source)}>
        <span class="route">{route}</span>
        <span>
          {titleText(d)}{#if d.next_start_secs != null}<span class="sub">
              Next trip {timeText(d.next_start_secs)}
            </span>{/if}
        </span>
        <span class="told" class:none={!d.explained_by.length}>
          {d.explained_by.length ? "Alert" : "No alert"}
        </span>
      </button>
      {#if source.kind === "edit"}
        <Button
          size="sm"
          disabled={busy}
          onclick={() => onrestore(source.id)}
          data-testid="restore-cancel"
        >
          Restore
        </Button>
      {/if}
    </div>
  {/each}
{/snippet}

<div class="board" data-testid="dispatch-board">
  <section data-testid="dispatch-gaps">
    <h2>No alert <span class="count">{gaps.length}</span></h2>
    {#if gapsOff}
      <p class="muted">{gapsOff}</p>
    {:else if gaps.length === 0}
      <p class="muted">Every disruption has an alert</p>
    {/if}
    {#each gaps as g (JSON.stringify(g.source))}
      <div class="row" data-testid="gap-row">
        <span>{gapText(g, routeName)}</span>
        <span class="acts">
          <Button
            size="sm"
            onclick={() => onopen(g.source)}
            data-testid="gap-note"
          >
            Add note
          </Button>
          <Button
            size="sm"
            onclick={() => onstart(g.source)}
            data-testid="gap-start-alert"
          >
            Start alert
          </Button>
        </span>
      </div>
    {/each}
  </section>

  <section data-testid="cancel-trips">
    <h2>Cancel trips</h2>
    {@render cancel()}
  </section>

  <section data-testid="cancels">
    <h2>
      Cancelled trips <span class="count">
        {feedCancels.length + ownCancels.length}
      </span>
    </h2>
    <h3>
      {originText("feed")} <span class="count">{feedCancels.length}</span>
    </h3>
    {#if feedCancels.length === 0}<p class="muted">None today</p>{/if}
    {@render cancelRows(feedCancels, "feed-cancel-row")}
    <h3>
      {originText("edits")} <span class="count">{ownCancels.length}</span>
    </h3>
    {#if ownCancels.length === 0}<p class="muted">None today</p>{/if}
    {@render cancelRows(ownCancels, "cancel-row")}
  </section>

  <section data-testid="detours">
    <h2>Detours <span class="count">{detours.length}</span></h2>
    {#if detours.length === 0}<p class="muted">None today</p>{/if}
    {#each detours as { route, d } (JSON.stringify(d.source))}
      <button type="button" class="item" onclick={() => onopen(d.source)}>
        <span class="route">{route}</span>
        <span>{titleText(d)}<span class="sub">{originText(d.from)}</span></span>
        <span class="told" class:none={!d.explained_by.length}>
          {d.explained_by.length ? "Alert" : "No alert"}
        </span>
      </button>
    {/each}
  </section>

  <section data-testid="day-notes">
    <h2>Notes <span class="count">{notes.length}</span></h2>
    <div class="write" data-testid="dispatch-note-box">
      <div class="about">
        <Field label="About">
          <select bind:value={noteAbout} data-testid="note-about">
            <option value="day">The day</option>
            <option value="route">A route</option>
            <option value="block">A block</option>
            <option value="stop">A stop</option>
          </select>
        </Field>
        {#if noteAbout === "route"}
          <Combobox
            label="Route"
            bind:value={noteRoute}
            options={routes.map((r) => ({ value: r.route_id, label: r.name }))}
            placeholder="Route"
          />
        {:else if noteAbout === "block"}
          <Combobox
            label="Block"
            bind:value={noteBlock}
            options={blocks.map((b) => ({
              value: b.block_id,
              label: b.block_id,
              sub: `${b.trip_count} trips`,
            }))}
            placeholder="Block"
          />
        {:else if noteAbout === "stop"}
          <Combobox
            label="Stop"
            bind:value={noteStop}
            options={stops.map((st) => ({
              value: st.stop_id,
              label: st.name,
              sub: st.stop_id,
            }))}
            placeholder="Stop"
          />
        {/if}
      </div>
      <textarea
        rows="2"
        placeholder="Note"
        aria-label="Note"
        bind:value={draft}
        data-testid="dispatch-note-text"></textarea>
      <Button
        variant="primary"
        size="sm"
        disabled={busy || !target || !draft.trim()}
        onclick={addNote}
        data-testid="dispatch-add-note"
      >
        Add note
      </Button>
    </div>
    {#if notesOff}
      <p class="muted">{notesOff}</p>
    {:else if notes.length === 0}
      <p class="muted">No notes today</p>
    {/if}
    {#each notes as n (n.id)}
      {@const t = n.note.target}
      {#if opens(t)}
        <button
          type="button"
          class="note"
          onclick={() => onopen(t)}
          data-testid="day-note"
        >
          <span class="sub">
            {whoText(n.note.written.by)} · {stampText(
              n.note.written.at,
              zone,
              date,
            )} · {about(t)}
          </span>
          <span>{n.note.text}</span>
        </button>
      {:else}
        <div class="note" data-testid="day-note">
          <span class="sub">
            {whoText(n.note.written.by)} · {stampText(
              n.note.written.at,
              zone,
              date,
            )} · {about(t)}
          </span>
          <span>{n.note.text}</span>
        </div>
      {/if}
    {/each}
  </section>
</div>

<style>
  .board {
    display: grid;
    gap: var(--space-4);
  }
  h2 {
    font-size: var(--type-md);
    margin: 0 0 var(--space-2);
    display: flex;
    gap: var(--space-2);
    align-items: center;
  }
  h3 {
    font-size: var(--type-sm);
    color: var(--muted);
    margin: var(--space-2) 0 var(--space-1);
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
  .route {
    font-weight: 700;
    min-width: 2.6rem;
  }
  .sub {
    display: block;
    color: var(--muted);
    font-size: var(--type-sm);
  }
  .row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) 0;
    border-top: 1px solid var(--line);
  }
  .acts {
    display: flex;
    gap: var(--space-1);
    flex-shrink: 0;
  }
  .item,
  .note {
    display: grid;
    width: 100%;
    text-align: left;
    border: 0;
    border-top: 1px solid var(--line);
    background: none;
    padding: var(--space-2) var(--space-1);
    font: inherit;
    color: inherit;
  }
  button.item,
  button.note {
    cursor: pointer;
  }
  .cancel-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .item {
    grid-template-columns: 2.8rem 1fr auto;
    gap: var(--space-2);
    align-items: start;
  }
  button.item:hover,
  button.note:hover {
    background: var(--hover);
  }
  .told {
    font-size: var(--type-sm);
    font-weight: 600;
    color: var(--info);
  }
  .told.none {
    color: var(--warn);
  }
  .write {
    display: grid;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
  }
  .about {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-2);
    align-items: end;
  }
  .write textarea {
    font: inherit;
    padding: var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    resize: vertical;
  }
  .write :global(.btn) {
    justify-self: end;
  }
  /* A field in a row sits on the row's baseline. */
  .about :global(.field) {
    margin: 0;
  }
</style>
