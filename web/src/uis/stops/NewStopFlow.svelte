<script lang="ts">
  import type { Event } from "../../types/Event";
  import type { Refusal } from "../../types/Refusal";
  import TaskFrame from "../../system/primitives/TaskFrame.svelte";
  import Button from "../../system/primitives/Button.svelte";
  import Field from "../../system/primitives/Field.svelte";
  import FieldRow from "../../system/primitives/FieldRow.svelte";
  import Choices from "../../system/primitives/Choices.svelte";
  import Choice from "../../system/primitives/Choice.svelte";
  import PointFields from "./PointFields.svelte";
  import { problemWords } from "../../system/renderers/stopWords";

  let {
    date,
    point,
    busy,
    refusals,
    error,
    onpoint,
    onlocate,
    onsave,
    onclose,
  }: {
    date: string;
    point: { lat: number; lon: number } | null;
    busy: boolean;
    refusals: Refusal[];
    error: string;
    onpoint: (lat: number, lon: number) => void;
    onlocate?: () => Promise<{ lat: number; lon: number; accuracy: number }>;
    onsave: (stopId: string, event: Event, request: boolean) => void;
    onclose: () => void;
  } = $props();

  let step = $state(0);
  let id = $state("");
  let name = $state("");
  let code = $state("");
  let start = $state<"planned" | "in_service">("planned");
  // svelte-ignore state_referenced_locally
  let on = $state(date);
  let note = $state("");
  let request = $state(true);

  function save() {
    if (!point) return;
    onsave(
      id.trim(),
      {
        on,
        event: start,
        lat: point.lat,
        lon: point.lon,
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(code.trim() ? { code: code.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      start === "planned" && request,
    );
  }
</script>

<TaskFrame
  title="New stop"
  subtitle={point ? `At ${point.lat}, ${point.lon}` : "Place on map"}
  steps={["Location", "Details"]}
  {step}
  onstep={(i) => (step = i)}
  {onclose}
  closeLabel="Cancel"
  testid="new-stop"
  problems={[
    ...refusals.map((r) => `Not saved: ${problemWords(r.problem.kind)}.`),
    ...(error ? [error] : []),
  ]}
>
  {#if step === 0}
    <p class="lead">
      Click the map, enter coordinates, or use this device's location.
    </p>
    <PointFields {point} {onpoint} {onlocate} testid="new-point" />
  {:else}
    <Field label="Stop ID">
      <input type="text" bind:value={id} required data-testid="new-id" />
    </Field>
    <FieldRow>
      <Field label="Name">
        <input
          type="text"
          bind:value={name}
          placeholder="e.g. NE 99th St & Hwy 99"
          data-testid="new-name"
        />
      </Field>
      <Field label="Stop code">
        <input type="text" bind:value={code} data-testid="new-code" />
      </Field>
    </FieldRow>
    <Choices aria-label="Initial status">
      <Choice
        title="Planned"
        detail="Not built yet."
        pressed={start === "planned"}
        onclick={() => (start = "planned")}
        data-testid="new-start-planned"
      />
      <Choice
        title="In service"
        detail="Existing stop, not yet recorded."
        pressed={start === "in_service"}
        onclick={() => (start = "in_service")}
        data-testid="new-start-in_service"
      />
    </Choices>
    <Field label="Effective date">
      <input type="date" bind:value={on} required data-testid="new-on" />
    </Field>
    <Field label="Notes">
      <input
        type="text"
        bind:value={note}
        placeholder="Optional"
        data-testid="new-note"
      />
    </Field>
    {#if start === "planned"}
      <label class="check">
        <input
          type="checkbox"
          bind:checked={request}
          data-testid="new-request"
        /> Create installation request
      </label>
    {/if}
  {/if}

  {#snippet actions()}
    <Button disabled={step === 0} onclick={() => (step = 0)}>Back</Button>
    <span class="grow"></span>
    {#if step === 0}
      <Button
        variant="primary"
        disabled={!point}
        onclick={() => (step = 1)}
        data-testid="new-next"
      >
        Next
      </Button>
    {:else}
      <Button
        variant="primary"
        disabled={busy || !point || !id.trim() || !on}
        onclick={save}
        data-testid="new-save"
      >
        Create stop
      </Button>
    {/if}
  {/snippet}
</TaskFrame>

<style>
  .lead {
    color: var(--muted);
    margin: 0 0 var(--space-3);
  }
  .check {
    display: flex;
    gap: var(--space-2);
    align-items: center;
    margin: 0 0 var(--space-4);
    font-size: var(--type-md);
  }
  .check input {
    width: 1.2rem;
    height: 1.2rem;
  }
</style>
