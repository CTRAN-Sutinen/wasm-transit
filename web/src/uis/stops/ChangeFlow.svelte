<script lang="ts">
  import type { Details } from "../../types/Details";
  import type { Event } from "../../types/Event";
  import type { Refusal } from "../../types/Refusal";
  import type { StopOn } from "../../types/StopOn";
  import TaskFrame from "../../system/primitives/TaskFrame.svelte";
  import Button from "../../system/primitives/Button.svelte";
  import Field from "../../system/primitives/Field.svelte";
  import FieldRow from "../../system/primitives/FieldRow.svelte";
  import Chips from "../../system/primitives/Chips.svelte";
  import Chip from "../../system/primitives/Chip.svelte";
  import Choices from "../../system/primitives/Choices.svelte";
  import Choice from "../../system/primitives/Choice.svelte";
  import Notice from "../../system/primitives/Notice.svelte";
  import FormSection from "../../system/primitives/FormSection.svelte";
  import PointFields from "./PointFields.svelte";
  import {
    EVENT_WORDS,
    amenityWords,
    changeWords,
    changedWords,
    problemWords,
  } from "../../system/renderers/stopWords";

  let {
    stopId,
    stop,
    events,
    kind,
    choices = [],
    date,
    busy,
    routes,
    requests,
    fromRequest = "",
    amenityNames,
    point,
    onpoint,
    onlocate,
    refusals,
    error,
    onsave,
    oncorrect,
    onclose,
    card = false,
  }: {
    stopId: string;
    stop: StopOn | null;
    events: Event[];
    kind: string;
    choices?: string[];
    date: string;
    busy: boolean;
    routes: string[];
    requests: { id: string; job: string }[];
    fromRequest?: string;
    amenityNames: string[];
    point: { lat: number; lon: number } | null;
    onpoint: (lat: number, lon: number) => void;
    onlocate?: () => Promise<{ lat: number; lon: number; accuracy: number }>;
    refusals: Refusal[];
    error: string;
    onsave: (event: Event, done: string) => void;
    /// A correction names the event by its id, not its place (D-166).
    oncorrect: (eventId: string, event: Event | null, done: string) => void;
    onclose: () => void;
    card?: boolean;
  } = $props();

  const name = $derived(stop?.name || stopId);
  // svelte-ignore state_referenced_locally
  let chosen = $state(kind);
  const fix = $derived(
    chosen.startsWith("fix:") ? Number(chosen.slice(4)) : -1,
  );
  const fixing = $derived(fix >= 0 ? events[fix] : null);
  const [title, line] = $derived(
    chosen === ""
      ? ["Record change", ""]
      : fixing
        ? [
            `Correct event: ${EVENT_WORDS[fixing.event] ?? fixing.event}`,
            "Corrects an event entered by mistake.",
          ]
        : changeWords(chosen, stop?.status),
  );

  // svelte-ignore state_referenced_locally
  let on = $state(fixing ? (fixing.on ?? "") : date);
  // svelte-ignore state_referenced_locally
  let until = $state(fixing?.until ?? "");
  // svelte-ignore state_referenced_locally
  let temporary = $state(!!fixing?.until);
  // svelte-ignore state_referenced_locally
  let note = $state(fixing?.note ?? "");
  // svelte-ignore state_referenced_locally
  let request = $state(fromRequest);
  let removing = $state(false);
  let unchanged = $state(false);

  const yn = (v: boolean | undefined) => (v == null ? "" : v ? "yes" : "no");
  // svelte-ignore state_referenced_locally
  let dName = $state(stop?.name ?? "");
  // svelte-ignore state_referenced_locally
  let dCode = $state(stop?.code ?? "");
  // svelte-ignore state_referenced_locally
  let dWheelchair = $state(yn(stop?.wheelchair));
  // svelte-ignore state_referenced_locally
  let dAmenities = $state<Record<string, string>>(
    Object.fromEntries(amenityNames.map((k) => [k, yn(stop?.amenities?.[k])])),
  );

  const canUntil = $derived(
    chosen === "suspended" ||
      chosen === "move" ||
      fixing?.event === "suspended" ||
      fixing?.event === "moved",
  );

  function details(): Details {
    // Set only what changed, since every detail changes by an event.
    const out: Details = {};
    if (dName.trim() && dName.trim() !== (stop?.name ?? ""))
      out.name = dName.trim();
    if (dCode.trim() && dCode.trim() !== (stop?.code ?? ""))
      out.code = dCode.trim();
    if (dWheelchair && dWheelchair !== yn(stop?.wheelchair))
      out.wheelchair = dWheelchair === "yes";
    const amen: Record<string, boolean> = {};
    for (const k of amenityNames)
      if (dAmenities[k] && dAmenities[k] !== yn(stop?.amenities?.[k]))
        amen[k] = dAmenities[k] === "yes";
    if (Object.keys(amen).length) out.amenities = amen;
    return out;
  }

  const summary = $derived.by(() => {
    const span = `${on || "undated"}${canUntil && temporary && until ? ` – ${until}` : canUntil ? (chosen === "suspended" || fixing?.event === "suspended" ? " (open-ended)" : " (permanent)") : ""}`;
    if (fixing) return `${EVENT_WORDS[fixing.event] ?? fixing.event} · ${span}`;
    switch (chosen) {
      case "move":
        return point
          ? `Move to ${point.lat}, ${point.lon} · ${span}`
          : "Select a location on the map.";
      case "details": {
        const { amenities, ...rest } = details();
        const n =
          Object.keys(rest).length + Object.keys(amenities ?? {}).length;
        return n
          ? `${n} ${n === 1 ? "change" : "changes"} · ${span}`
          : "No changes.";
      }
      default:
        return `${changeWords(chosen, stop?.status)[0]} · ${span}`;
    }
  });
  const scheduleNote = $derived(
    (chosen === "suspended" || chosen === "retired" || chosen === "move") &&
      routes.length
      ? `Scheduled routes: ${routes.join(", ")}. The schedule is not changed; use a service change for that.`
      : "",
  );

  const ready = $derived(
    !busy &&
      (!!on || (fixing && !fixing.on)) &&
      (chosen !== "move" || !!point) &&
      (!canUntil || !temporary || !!until),
  );

  function withExtras(e: Event): Event {
    return {
      ...e,
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(request ? { request } : {}),
    };
  }

  function save() {
    unchanged = false;
    if (fixing) {
      const fixed: Event = {
        ...fixing,
        ...(fixing.on || on ? { on: on || undefined } : {}),
      };
      if (canUntil && temporary && until) fixed.until = until;
      else delete fixed.until;
      if (note.trim()) fixed.note = note.trim();
      else delete fixed.note;
      return oncorrect(
        fixing.id ?? "",
        fixed,
        `Corrected the ${(EVENT_WORDS[fixing.event] ?? fixing.event).toLowerCase()} event on ${name}.`,
      );
    }
    if (chosen === "move") {
      if (!point) return;
      return onsave(
        withExtras({
          on,
          event: "moved",
          lat: point.lat,
          lon: point.lon,
          ...(temporary && until ? { until } : {}),
        }),
        changedWords("move", stop?.status, name, on, temporary ? until : ""),
      );
    }
    if (chosen === "details") {
      const d = details();
      if (!Object.keys(d).length) return void (unchanged = true);
      return onsave(
        withExtras({ on, event: "changed", ...d }),
        changedWords("details", stop?.status, name, on, ""),
      );
    }
    const e: Event = withExtras({
      on,
      event: chosen as Event["event"],
      ...(chosen === "suspended" && temporary && until ? { until } : {}),
    });
    onsave(
      e,
      changedWords(
        chosen,
        stop?.status,
        name,
        on,
        chosen === "suspended" && temporary ? until : "",
      ),
    );
  }
</script>

<TaskFrame
  {title}
  subtitle="{name} · {stopId}{request ? ` · Request ${request}` : ''}"
  {onclose}
  {card}
  closeLabel="Cancel"
  testid="change"
  problems={[
    ...refusals.map((r) => `Not saved: ${problemWords(r.problem.kind)}.`),
    ...(error ? [error] : []),
  ]}
>
  {#if line}<p class="lead">{line}</p>{/if}
  {#if chosen === ""}
    <Choices data-testid="change-choices">
      {#each choices as c (c)}
        {@const [label, sub] = changeWords(c, stop?.status)}
        <Choice
          title={label}
          detail={sub}
          onclick={() => (chosen = c)}
          data-testid="choose-{c}"
        />
      {/each}
    </Choices>
  {:else}
    {#if chosen === "move"}
      <div class="point">
        <PointFields {point} {onpoint} {onlocate} testid="move-point" />
      </div>
    {/if}

    <FieldRow>
      {#if !fixing || fixing.on || fix > 0}
        <Field label={chosen === "suspended" ? "Start date" : "Effective date"}>
          <input type="date" bind:value={on} required data-testid="form-on" />
        </Field>
      {/if}
      {#if canUntil}
        <Field group label="Duration">
          <Chips>
            <Chip
              pressed={!temporary}
              onclick={() => (temporary = false)}
              data-testid="form-open-ended"
            >
              {chosen === "suspended" || fixing?.event === "suspended"
                ? "Open-ended"
                : "Permanent"}
            </Chip>
            <Chip
              pressed={temporary}
              onclick={() => (temporary = true)}
              data-testid="form-temporary"
            >
              Temporary
            </Chip>
          </Chips>
        </Field>
      {/if}
    </FieldRow>
    {#if canUntil && temporary}
      <Field label="End date">
        <input type="date" bind:value={until} data-testid="form-until" />
      </Field>
    {/if}

    {#if chosen === "details"}
      <FieldRow>
        <Field label="Name">
          <input type="text" bind:value={dName} data-testid="form-name" />
        </Field>
        <Field label="Code">
          <input type="text" bind:value={dCode} data-testid="form-code" />
        </Field>
      </FieldRow>
      <Field group label="Wheelchair boarding">
        <Chips>
          <Chip
            pressed={dWheelchair === "yes"}
            onclick={() => (dWheelchair = dWheelchair === "yes" ? "" : "yes")}
            data-testid="form-wheelchair-yes"
          >
            Yes
          </Chip>
          <Chip
            pressed={dWheelchair === "no"}
            onclick={() => (dWheelchair = dWheelchair === "no" ? "" : "no")}
            data-testid="form-wheelchair-no"
          >
            No
          </Chip>
        </Chips>
      </Field>
      <FormSection title="Amenities">
        {#each amenityNames as k (k)}
          <div class="amenity" data-testid="form-amenity-{k}">
            <span>{amenityWords(k)}</span>
            <Chips>
              <Chip
                pressed={dAmenities[k] === "yes"}
                onclick={() =>
                  (dAmenities[k] = dAmenities[k] === "yes" ? "" : "yes")}
                data-testid="form-amenity-{k}-yes"
              >
                There
              </Chip>
              <Chip
                pressed={dAmenities[k] === "no"}
                onclick={() =>
                  (dAmenities[k] = dAmenities[k] === "no" ? "" : "no")}
                data-testid="form-amenity-{k}-no"
              >
                Not there
              </Chip>
            </Chips>
          </div>
        {/each}
      </FormSection>
    {/if}

    {#if requests.length && !fixing}
      <Field label="Related request">
        <select bind:value={request} data-testid="form-request">
          <option value="">None</option>
          {#each requests as r (r.id)}<option value={r.id}>
              {r.id} · {r.job}
            </option>{/each}
        </select>
      </Field>
    {/if}
    <Field label="Notes">
      <input
        type="text"
        bind:value={note}
        placeholder="Optional"
        data-testid="form-note"
      />
    </Field>

    <Notice data-testid="change-summary">
      <p><strong>{summary}</strong></p>
      {#if scheduleNote}<p class="muted">{scheduleNote}</p>{/if}
    </Notice>
    {#if unchanged}<p class="muted" data-testid="form-unchanged">
        No changes to save.
      </p>{/if}
    {#if fixing && removing}
      <Notice tone="bad" data-testid="fix-confirm">
        <p>
          <strong>Delete this event?</strong> Only for an event entered by mistake.
        </p>
        <div class="row">
          <Button
            variant="danger"
            disabled={busy}
            onclick={() =>
              oncorrect(
                fixing.id ?? "",
                null,
                `Removed an event entered by mistake on ${name}.`,
              )}
            data-testid="fix-remove-yes"
          >
            Delete
          </Button>
          <Button onclick={() => (removing = false)}>Back</Button>
        </div>
      </Notice>
    {/if}
  {/if}

  {#snippet actions()}
    {#if fixing}
      <Button
        disabled={busy || removing}
        onclick={() => (removing = true)}
        data-testid="fix-remove"
      >
        Delete event
      </Button>
    {/if}
    <span class="grow"></span>
    <Button onclick={onclose}>Cancel</Button>
    {#if chosen !== ""}<Button
        variant="primary"
        disabled={!ready}
        onclick={save}
        data-testid="form-save"
      >
        Save
      </Button>{/if}
  {/snippet}
</TaskFrame>

<style>
  .lead {
    color: var(--muted);
    margin: 0 0 var(--space-4);
  }
  .point {
    margin: 0 0 var(--space-4);
  }
  .amenity {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-2);
    flex-wrap: wrap;
    padding: var(--space-1) 0;
    border-bottom: 1px solid var(--line);
  }
  .row {
    display: flex;
    gap: var(--space-1);
    margin-top: var(--space-1);
  }
</style>
