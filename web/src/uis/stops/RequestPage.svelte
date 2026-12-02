<script lang="ts">
  import type { RequestRefusal } from "../../types/RequestRefusal";
  import type { StopRequest } from "../../types/StopRequest";
  import type { WorkOrder } from "../../types/WorkOrder";
  import Attachments from "./Attachments.svelte";
  import AttachmentThumbs from "../../system/primitives/AttachmentThumbs.svelte";
  import Button from "../../system/primitives/Button.svelte";
  import Chips from "../../system/primitives/Chips.svelte";
  import Chip from "../../system/primitives/Chip.svelte";
  import Choices from "../../system/primitives/Choices.svelte";
  import Choice from "../../system/primitives/Choice.svelte";
  import Field from "../../system/primitives/Field.svelte";
  import FieldRow from "../../system/primitives/FieldRow.svelte";
  import Notice from "../../system/primitives/Notice.svelte";
  import {
    JOB_WORDS,
    answerWords,
    jobWords,
    requestProblemWords,
    requestStatusWords,
  } from "../../system/renderers/stopWords";

  type Item = {
    hash: string;
    type: string;
    name?: string;
    caption?: string;
    taken_on?: string;
  };
  let {
    id = "",
    request = null,
    stopId,
    stopName,
    taken = [],
    job = "",
    vocab,
    date,
    busy,
    workOrders,
    refusals,
    error,
    warning = "",
    onsave,
    onworkorder,
    onhandorder,
    onrecord,
    onstop,
    onback,
    backLabel,
    attachments = null,
  }: {
    id?: string;
    request?: StopRequest | null;
    stopId: string;
    stopName: string;
    taken?: string[];
    job?: string;
    vocab: {
      jobs: string[];
      statuses: string[];
      sides: string[];
      directions: string[];
      markings: string[];
    };
    date: string;
    busy: boolean;
    workOrders: boolean;
    refusals: RequestRefusal[];
    error: string;
    warning?: string;
    onsave: (id: string, request: StopRequest, done: string) => void;
    onworkorder: (id: string, action: "open" | "refresh") => void;
    onhandorder: (id: string, wo: WorkOrder) => void;
    onrecord: () => void;
    onstop: () => void;
    onback: () => void;
    backLabel: string;
    attachments?: {
      onadd: (file: File) => Promise<Item | null>;
      src: (hash: string) => Promise<string | null>;
    } | null;
  } = $props();

  type Form = {
    id: string;
    job: string;
    requested_by: string;
    requested_on: string;
    routes: string;
    direction: string;
    street: string;
    cross_street: string;
    offset_ft: string;
    side: string;
    city: string;
    county: string;
    township: string;
    range: string;
    section: string;
    parcel: string;
    marked_by: string;
    marked_note: string;
    ticket: string;
    called_on: string;
    called_by: string;
    utilities: string;
    completed_on: string;
    completed_by: string;
    note: string;
    attachments: Item[];
  };

  function freeId(): string {
    const base = `${stopId}-${date.replaceAll("-", "")}`;
    let n = base;
    for (let i = 2; taken.includes(n); i++) n = `${base}-${i}`;
    return n;
  }

  function toForm(r: StopRequest | null): Form {
    return {
      id: r ? id : freeId(),
      job: r?.job ?? job,
      requested_by: r?.requested_by ?? "",
      requested_on: r?.requested_on ?? date,
      routes: (r?.routes ?? []).join(", "),
      direction: r?.direction ?? "",
      street: r?.street ?? "",
      cross_street: r?.cross_street ?? "",
      offset_ft: r?.offset_ft == null ? "" : String(r.offset_ft),
      side: r?.side ?? "",
      city: r?.city ?? "",
      county: r?.county ?? "",
      township: r?.township ?? "",
      range: r?.range ?? "",
      section: r?.section ?? "",
      parcel: r?.parcel ?? "",
      marked_by: r?.marked_by ?? "",
      marked_note: r?.marked_note ?? "",
      ticket: r?.locate?.ticket ?? "",
      called_on: r?.locate?.called_on ?? "",
      called_by: r?.locate?.called_by ?? "",
      utilities: (r?.locate?.utilities ?? []).join(", "),
      completed_on: r?.completed_on ?? "",
      completed_by: r?.completed_by ?? "",
      note: r?.note ?? "",
      attachments: [...(r?.attachments ?? [])],
    };
  }

  const fresh = $derived(!request);
  // svelte-ignore state_referenced_locally
  let f = $state<Form>(toForm(request));
  let editing = $state("");
  let seen = $state("");
  $effect(() => {
    const key = JSON.stringify(request);
    if (request && key !== seen) {
      seen = key;
      f = toForm(request);
      editing = "";
    }
  });
  const open = (k: string) => fresh || editing === k;

  const list = (s: string) =>
    s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  const opt = (s: string) => (s.trim() ? s.trim() : undefined);

  function build(status: string): StopRequest {
    const locate = {
      ticket: opt(f.ticket),
      called_on: opt(f.called_on),
      called_by: opt(f.called_by),
      utilities: list(f.utilities),
    };
    const hasLocate =
      locate.ticket ||
      locate.called_on ||
      locate.called_by ||
      locate.utilities.length;
    const r: StopRequest = {
      ...(request ?? {}),
      stop: stopId,
      job: f.job,
      status,
      requested_by: opt(f.requested_by),
      requested_on: opt(f.requested_on),
      routes: list(f.routes),
      direction: opt(f.direction),
      street: opt(f.street),
      cross_street: opt(f.cross_street),
      offset_ft: f.offset_ft.trim() === "" ? undefined : Number(f.offset_ft),
      side: opt(f.side),
      city: opt(f.city),
      county: opt(f.county),
      township: opt(f.township),
      range: opt(f.range),
      section: opt(f.section),
      parcel: opt(f.parcel),
      marked_by: opt(f.marked_by),
      marked_note: opt(f.marked_note),
      locate: hasLocate ? { ...(request?.locate ?? {}), ...locate } : undefined,
      completed_on: opt(f.completed_on),
      completed_by: opt(f.completed_by),
      note: opt(f.note),
      attachments: f.attachments.length ? f.attachments : undefined,
    };
    for (const k of Object.keys(r) as (keyof StopRequest)[])
      if (r[k] === undefined) delete r[k];
    return r;
  }

  const save = (status: string, done: string) =>
    onsave(fresh ? f.id.trim() : id, build(status), done);
  const saveSection = () => save(request!.status, `Request ${id} saved.`);
  const cancelSection = () => ((f = toForm(request)), (editing = ""));

  let step = $state("");
  let woId = $state("");
  let woSystem = $state("");
  let woUrl = $state("");
  let woStatus = $state("");
  function startHand() {
    const w = request?.work_order;
    woId = w?.id ?? "";
    woSystem = w?.system ?? "";
    woUrl = w?.url ?? "";
    woStatus = w?.status ?? "";
    step = "wo";
  }
  function recordHand() {
    const out: WorkOrder = { id: woId.trim() };
    if (woSystem.trim()) out.system = woSystem.trim();
    if (woUrl.trim()) out.url = woUrl.trim();
    if (woStatus.trim()) out.status = woStatus.trim();
    onhandorder(id, out);
    step = "";
  }
  function startComplete() {
    f.completed_on = f.completed_on || date;
    step = "complete";
  }

  const track = $derived(vocab.statuses.filter((s) => s !== "cancelled"));
  const at = $derived(request ? track.indexOf(request.status) : -1);
  const wo = $derived(request?.work_order);
  const live = $derived(
    !!request &&
      request.status !== "completed" &&
      request.status !== "cancelled",
  );
  const problems = $derived([
    ...refusals.map((r) => `Not saved: ${requestProblemWords(r.problem)}.`),
    ...(error ? [error] : []),
  ]);
  const show = (v: string | undefined | null) =>
    v != null && String(v).trim() !== "" ? String(v) : "—";
</script>

{#snippet chips(
  value: string,
  options: string[],
  set: (v: string) => void,
  testid: string,
)}
  <Chips>
    {#each options as o (o)}
      <Chip
        pressed={value === o}
        onclick={() => set(value === o ? "" : o)}
        data-testid="{testid}-{o}"
      >
        {answerWords(o)}
      </Chip>
    {/each}
  </Chips>
{/snippet}

{#snippet head(title: string, key: string)}
  <header class="card-head">
    <h2>{title}</h2>
    {#if !fresh && request?.status !== "cancelled"}
      {#if editing === key}
        <Button variant="link" onclick={cancelSection}>Cancel</Button>
        <Button
          variant="primary"
          size="sm"
          disabled={busy}
          onclick={saveSection}
          data-testid="request-save-{key}"
        >
          Save
        </Button>
      {:else if !editing}
        <Button
          variant="link"
          disabled={busy}
          onclick={() => (editing = key)}
          data-testid="request-edit-{key}"
        >
          Edit
        </Button>
      {/if}
    {/if}
  </header>
{/snippet}

{#snippet row(label: string, value: string | undefined | null)}
  <dt>{label}</dt>
  <dd>{show(value)}</dd>
{/snippet}

<article class="request-page" data-testid="request-view">
  <header class="top">
    <Button variant="link" onclick={onback} data-testid="request-back">
      ← {backLabel}
    </Button>
    <div class="title-row">
      <div class="titles">
        <h1>
          {fresh ? "New request" : jobWords(request!.job)}
          {#if !fresh}<span class="muted id">{id}</span>{/if}
        </h1>
        <p class="muted">
          At <Button variant="link" onclick={onstop} data-testid="request-stop">
            {stopName} · Stop {stopId}
          </Button>{#if request?.requested_on}
            · requested {request.requested_on}{request.requested_by
              ? ` by ${request.requested_by}`
              : ""}{/if}
        </p>
      </div>
      {#if request}
        {#if request.status === "cancelled"}
          <p class="cancelled" data-testid="request-status">Cancelled</p>
        {:else}
          <ol class="track" data-testid="request-track">
            {#each track as s, i (s)}<li
                class:done={i < at}
                class:now={i === at}
                data-testid="request-track-{s}"
              >
                {requestStatusWords(s)}
              </li>{/each}
          </ol>
        {/if}
      {/if}
    </div>
    {#if warning}<p class="warning" role="status" data-testid="request-warning">
        {warning}
      </p>{/if}
  </header>

  <div class="body">
    <div class="sheet">
      {#if fresh}
        <section class="card wide" data-testid="request-job">
          <header class="card-head"><h2>Job type</h2></header>
          <div class="jobs">
            <Choices>
              {#each vocab.jobs as j (j)}
                <Choice
                  title={jobWords(j)}
                  detail={JOB_WORDS[j] ? JOB_WORDS[j][1] : ""}
                  pressed={f.job === j}
                  onclick={() => (f.job = j)}
                  data-testid="request-job-{j}"
                />
              {/each}
            </Choices>
          </div>
        </section>
      {/if}

      <section class="card" data-testid="request-part-where">
        {@render head("Location", "where")}
        {#if open("where")}
          <FieldRow>
            <Field label="Street">
              <input
                type="text"
                bind:value={f.street}
                data-testid="request-street"
              />
            </Field>
            <Field label="Cross street">
              <input
                type="text"
                bind:value={f.cross_street}
                data-testid="request-cross"
              />
            </Field>
            <Field label="Offset (ft)">
              <input
                type="text"
                inputmode="decimal"
                bind:value={f.offset_ft}
                data-testid="request-offset"
              />
            </Field>
          </FieldRow>
          <Field group label="Side">
            {@render chips(
              f.side,
              vocab.sides,
              (v) => (f.side = v),
              "request-side",
            )}
          </Field>
          <FieldRow>
            <Field label="City">
              <input
                type="text"
                bind:value={f.city}
                data-testid="request-city"
              />
            </Field>
            <Field label="County">
              <input
                type="text"
                bind:value={f.county}
                data-testid="request-county"
              />
            </Field>
          </FieldRow>
          <FieldRow>
            <Field label="Township">
              <input type="text" bind:value={f.township} />
            </Field>
            <Field label="Range">
              <input type="text" bind:value={f.range} />
            </Field>
            <Field label="Section">
              <input type="text" bind:value={f.section} />
            </Field>
            <Field label="Parcel">
              <input
                type="text"
                bind:value={f.parcel}
                data-testid="request-parcel"
              />
            </Field>
          </FieldRow>
          <Field group label="Marking">
            {@render chips(
              f.marked_by,
              vocab.markings,
              (v) => (f.marked_by = v),
              "request-marked",
            )}
          </Field>
          <Field label="Marking notes">
            <input type="text" bind:value={f.marked_note} />
          </Field>
        {:else}
          <dl>
            {@render row("Street", request?.street)}{@render row(
              "Cross street",
              request?.cross_street,
            )}
            {@render row(
              "Offset (ft)",
              request?.offset_ft == null ? null : String(request.offset_ft),
            )}{@render row("Side", request?.side && answerWords(request.side))}
            {@render row("City", request?.city)}{@render row(
              "County",
              request?.county,
            )}
            {@render row(
              "Township / range / section",
              [request?.township, request?.range, request?.section]
                .filter(Boolean)
                .join(" / "),
            )}{@render row("Parcel", request?.parcel)}
            {@render row(
              "Marking",
              [
                request?.marked_by && answerWords(request.marked_by),
                request?.marked_note,
              ]
                .filter(Boolean)
                .join(" — "),
            )}
          </dl>
        {/if}
      </section>

      <section class="card" data-testid="request-part-service">
        {@render head("Service", "service")}
        {#if open("service")}
          <Field label="Routes">
            <input
              type="text"
              bind:value={f.routes}
              placeholder="e.g. 37, 71"
              data-testid="request-routes"
            />
          </Field>
          <Field group label="Direction">
            {@render chips(
              f.direction,
              vocab.directions,
              (v) => (f.direction = v),
              "request-direction",
            )}
          </Field>
          <FieldRow>
            <Field label="Requested by">
              <input
                type="text"
                bind:value={f.requested_by}
                data-testid="request-by"
              />
            </Field>
            <Field label="Requested on">
              <input
                type="date"
                bind:value={f.requested_on}
                data-testid="request-on"
              />
            </Field>
          </FieldRow>
        {:else}
          <dl>
            {@render row(
              "Routes",
              (request?.routes ?? []).join(", "),
            )}{@render row(
              "Direction",
              request?.direction && answerWords(request.direction),
            )}
            {@render row("Requested by", request?.requested_by)}{@render row(
              "Requested on",
              request?.requested_on,
            )}
          </dl>
        {/if}
      </section>

      <section class="card" data-testid="request-part-locate">
        {@render head("Utility locate", "locate")}
        {#if open("locate")}
          <FieldRow>
            <Field label="Ticket">
              <input
                type="text"
                bind:value={f.ticket}
                data-testid="request-ticket"
              />
            </Field>
            <Field label="Called on">
              <input
                type="date"
                bind:value={f.called_on}
                data-testid="request-called-on"
              />
            </Field>
            <Field label="Called by">
              <input type="text" bind:value={f.called_by} />
            </Field>
          </FieldRow>
          <Field label="Utilities">
            <input
              type="text"
              bind:value={f.utilities}
              placeholder="e.g. City of Vancouver, NW Natural"
            />
          </Field>
        {:else}
          <dl>
            {@render row("Ticket", request?.locate?.ticket)}{@render row(
              "Called on",
              request?.locate?.called_on,
            )}
            {@render row("Called by", request?.locate?.called_by)}{@render row(
              "Utilities",
              (request?.locate?.utilities ?? []).join(", "),
            )}
          </dl>
        {/if}
      </section>

      {#if !fresh}
        <section class="card" data-testid="request-part-workorder">
          <header class="card-head"><h2>Work order</h2></header>
          <dl>
            {@render row("Number", wo?.id)}{@render row("System", wo?.system)}
            {@render row(
              "Status",
              wo?.status
                ? `${wo.status}${wo.read_on ? ` (read ${wo.read_on})` : ""}`
                : null,
            )}
          </dl>
          {#if wo?.url}<p>
              <a href={wo.url} target="_blank" rel="noopener">
                Open in {wo.system ?? "the work order system"}
              </a>
            </p>{/if}
        </section>
        <section class="card" data-testid="request-part-completion">
          <header class="card-head"><h2>Completion</h2></header>
          <dl>
            {@render row("Completed on", request?.completed_on)}{@render row(
              "Completed by",
              request?.completed_by,
            )}
          </dl>
        </section>
      {/if}

      <section class="card wide" data-testid="request-part-note">
        {@render head("Notes & photos", "note")}
        {#if open("note")}
          <Field label="Notes">
            <textarea rows="3" bind:value={f.note} data-testid="request-note"
            ></textarea>
          </Field>
          {#if attachments}<Attachments
              bind:items={f.attachments}
              onadd={attachments.onadd}
              src={attachments.src}
              testid="request-attachments"
            />{/if}
        {:else}
          <p>{show(request?.note)}</p>
          {#if attachments && request?.attachments?.length}<AttachmentThumbs
              items={request.attachments}
              src={attachments.src}
            />{/if}
        {/if}
      </section>
    </div>

    <aside class="side" class:first={!fresh} data-testid="request-next-step">
      {#if fresh}
        <h2>Save</h2>
        <Field label="Request ID">
          <input
            type="text"
            bind:value={f.id}
            required
            data-testid="request-id"
          />
          <span class="hint">Default: stop ID and date.</span>
        </Field>
        {#if problems.length}<ul
            class="problems"
            role="alert"
            data-testid="request-problems"
          >
            {#each problems as p, i (i)}<li>{p}</li>{/each}
          </ul>{/if}
        <div class="actions">
          <Button
            variant="primary"
            disabled={busy || !f.id.trim() || !f.job}
            onclick={() =>
              save("submitted", `Request ${f.id.trim()} submitted.`)}
            data-testid="request-submit"
          >
            Submit
          </Button>
          <Button
            disabled={busy || !f.id.trim() || !f.job}
            onclick={() =>
              save("drafted", `Request ${f.id.trim()} saved as a draft.`)}
            data-testid="request-save-draft"
          >
            Save as draft
          </Button>
          <Button variant="link" onclick={onback}>Cancel</Button>
        </div>
      {:else if request}
        <h2>Next step</h2>
        {#if request.status === "drafted"}
          <p>Draft.</p>
          <Button
            variant="primary"
            disabled={busy}
            onclick={() =>
              onsave(
                id,
                { ...request, status: "submitted" },
                `Request ${id} submitted.`,
              )}
            data-testid="request-submit-now"
          >
            Submit
          </Button>
        {:else if request.status === "submitted"}
          <p>Submitted. No work order yet.</p>
          {#if workOrders}
            <Button
              variant="primary"
              disabled={busy}
              onclick={() => onworkorder(id, "open")}
              data-testid="request-wo-open"
            >
              Open work order
            </Button>
          {:else if step !== "wo"}
            <Button
              variant="primary"
              disabled={busy}
              onclick={startHand}
              data-testid="request-wo-hand"
            >
              Enter work order
            </Button>
          {/if}
        {:else if request.status === "ordered"}
          <p>
            Work order {wo?.id}{wo?.system ? ` in ${wo.system}` : ""}{wo?.status
              ? `: ${wo.status}`
              : ""}{wo?.read_on ? ` (read ${wo.read_on})` : ""}.
          </p>
          {#if step !== "complete"}
            <Button
              variant="primary"
              disabled={busy}
              onclick={startComplete}
              data-testid="request-complete"
            >
              Complete
            </Button>
            {#if workOrders}
              <Button
                disabled={busy}
                onclick={() => onworkorder(id, "refresh")}
                data-testid="request-wo-refresh"
              >
                Check status
              </Button>
            {:else if step !== "wo"}
              <Button
                disabled={busy}
                onclick={startHand}
                data-testid="request-wo-hand"
              >
                Edit work order
              </Button>
            {/if}
          {/if}
        {:else if request.status === "completed"}
          <p>
            Completed{request.completed_on
              ? ` ${request.completed_on}`
              : ""}{request.completed_by ? ` by ${request.completed_by}` : ""}.
          </p>
          <Button
            variant="primary"
            disabled={busy}
            onclick={onrecord}
            data-testid="request-record"
          >
            Update stop record
          </Button>
        {:else}
          <p class="muted">Cancelled.</p>
        {/if}

        {#if step === "wo"}
          <form
            class="step"
            data-testid="request-wo-form"
            onsubmit={(e) => (e.preventDefault(), recordHand())}
          >
            <Field label="Work order #">
              <input
                type="text"
                bind:value={woId}
                required
                data-testid="request-wo-id"
              />
            </Field>
            <Field label="System">
              <input
                type="text"
                bind:value={woSystem}
                placeholder="e.g. Maintenance"
                data-testid="request-wo-system"
              />
            </Field>
            <Field label="Link">
              <input type="url" bind:value={woUrl} />
            </Field>
            <Field label="Status">
              <input
                type="text"
                bind:value={woStatus}
                data-testid="request-wo-status"
              />
            </Field>
            <div class="actions row">
              <Button
                variant="primary"
                type="submit"
                disabled={busy || !woId.trim()}
                data-testid="request-wo-save"
              >
                Save
              </Button><Button onclick={() => (step = "")}>Cancel</Button>
            </div>
          </form>
        {:else if step === "complete"}
          <form
            class="step"
            data-testid="request-complete-form"
            onsubmit={(e) => (
              e.preventDefault(),
              save("completed", `Request ${id} completed.`),
              (step = "")
            )}
          >
            <Field label="Completed on">
              <input
                type="date"
                bind:value={f.completed_on}
                required
                data-testid="request-completed-on"
              />
            </Field>
            <Field label="Completed by">
              <input
                type="text"
                bind:value={f.completed_by}
                data-testid="request-completed-by"
              />
            </Field>
            <div class="actions row">
              <Button
                variant="primary"
                type="submit"
                disabled={busy || !f.completed_on}
                data-testid="request-save"
              >
                Complete
              </Button><Button onclick={() => (step = "")}>Cancel</Button>
            </div>
          </form>
        {/if}
        {#if problems.length}<ul
            class="problems"
            role="alert"
            data-testid="request-problems"
          >
            {#each problems as p, i (i)}<li>{p}</li>{/each}
          </ul>{/if}

        {#if live}
          {#if step === "cancel"}
            <Notice tone="bad" data-testid="request-cancel-confirm">
              <p><strong>Cancel this request?</strong></p>
              <div class="actions row">
                <Button
                  variant="danger"
                  disabled={busy}
                  onclick={() =>
                    onsave(
                      id,
                      { ...request, status: "cancelled" },
                      `Request ${id} cancelled.`,
                    )}
                  data-testid="request-cancel-yes"
                >
                  Cancel request
                </Button>
                <Button onclick={() => (step = "")}>Back</Button>
              </div>
            </Notice>
          {:else}
            <Button
              variant="link"
              class="danger-link"
              disabled={busy}
              onclick={() => (step = "cancel")}
              data-testid="request-cancel"
            >
              Cancel request
            </Button>
          {/if}
        {/if}
      {/if}
    </aside>
  </div>
</article>

<style>
  .request-page {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    height: 100%;
    min-height: 0;
  }
  .top {
    padding: var(--space-3) 1.6rem var(--space-4);
    border-bottom: 1px solid var(--line);
  }
  .title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: var(--space-3) 2rem;
    margin-top: var(--space-2);
  }
  .titles {
    flex: 1;
    min-width: 16rem;
  }
  h1 {
    margin: 0;
    font-size: var(--type-xl);
  }
  .id {
    font-size: var(--type-md);
    font-weight: 400;
  }
  .titles p {
    margin: var(--space-1) 0 0;
  }
  .track {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    gap: var(--space-1);
    min-width: 28rem;
  }
  .track li {
    flex: 1;
    text-align: center;
    padding: var(--space-2) var(--space-3);
    font-size: var(--type-sm);
    color: var(--muted);
    border-bottom: 3px solid var(--line);
    white-space: nowrap;
  }
  .track li.done {
    color: var(--text);
    border-bottom-color: color-mix(in srgb, var(--ok) 60%, var(--line));
  }
  .track li.now {
    color: var(--text);
    font-weight: 600;
    border-bottom-color: var(--accent);
  }
  .cancelled {
    color: var(--muted);
    text-decoration: line-through;
    font-weight: 600;
    margin: 0;
  }
  .warning {
    margin: var(--space-2) 0 0;
    padding: var(--space-2) var(--space-3);
    border-left: 3px solid var(--warn);
  }
  .body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 22rem;
    min-height: 0;
  }
  .sheet {
    overflow: auto;
    padding: var(--space-4) 1.6rem 3rem;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(26rem, 1fr));
    gap: var(--space-4);
    align-content: start;
  }
  .card {
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    padding: var(--space-3) var(--space-4);
    min-width: 0;
  }
  .card.wide {
    grid-column: 1 / -1;
  }
  .card-head {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    margin-bottom: var(--space-3);
  }
  .card-head h2 {
    margin: 0;
    font-size: var(--type-md);
    flex: 1;
  }
  .jobs :global(.choices) {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
    gap: var(--space-2);
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--space-1) var(--space-4);
    margin: 0;
    font-size: var(--type-md);
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
  }
  .side {
    overflow: auto;
    padding: var(--space-4) 1.4rem;
    border-left: 1px solid var(--line);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .side h2 {
    margin: 0;
    font-size: var(--type-md);
  }
  .side p {
    margin: 0;
  }
  .side > :global(.danger-link) {
    align-self: flex-start;
    margin-top: auto;
    color: var(--bad);
  }
  .hint {
    display: block;
    color: var(--muted);
    font-size: var(--type-sm);
    margin: 0;
  }
  .actions {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .actions.row {
    flex-direction: row;
  }
  .step {
    border-top: 1px solid var(--line);
    padding-top: var(--space-3);
  }
  .problems {
    color: var(--bad);
    padding-left: 1.1rem;
    margin: 0;
    font-size: var(--type-md);
  }
  @media (max-width: 900px) {
    .top {
      padding: var(--space-2) var(--space-3);
    }
    .track {
      min-width: 0;
      width: 100%;
    }
    .track li {
      padding: 0.3rem 0.1rem;
      font-size: var(--type-sm);
      white-space: normal;
    }
    .body {
      grid-template-columns: 1fr;
      grid-template-rows: auto auto;
      overflow: auto;
    }
    .side {
      border-left: 0;
      border-top: 1px solid var(--line);
      overflow: visible;
      padding: var(--space-3);
    }
    .side.first {
      order: -1;
      border-top: 0;
      border-bottom: 1px solid var(--line);
    }
    .sheet {
      overflow: visible;
      padding: var(--space-3);
      grid-template-columns: 1fr;
    }
  }
</style>
