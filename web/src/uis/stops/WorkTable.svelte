<script lang="ts">
  import type { IdRequest } from "../../types/cap_requests/IdRequest";
  import type { RequestCount } from "../../types/RequestCount";
  import type { StopOn } from "../../types/StopOn";
  import {
    jobWords,
    requestStatusWords,
  } from "../../system/renderers/stopWords";
  import Chip from "../../system/primitives/Chip.svelte";
  import Button from "../../system/primitives/Button.svelte";
  import Table from "../../system/primitives/Table.svelte";

  let {
    requests,
    counts,
    stops,
    statuses,
    jobs,
    vocab,
    onfilter,
    onopen,
  }: {
    requests: IdRequest[];
    counts: RequestCount[];
    stops: StopOn[];
    statuses: string[];
    jobs: string[];
    vocab: { jobs: string[]; statuses: string[] };
    onfilter: (statuses: string[], jobs: string[]) => void;
    onopen: (stop: string, request: string) => void;
  } = $props();

  const named = $derived(
    new Map(stops.map((s) => [s.stop_id, s.name || s.stop_id])),
  );
  const count = (s: string) =>
    counts.find((c) => c.status === s)?.requests ?? 0;
  const toggle = (list: string[], v: string, order: string[]) =>
    list.includes(v)
      ? list.filter((x) => x !== v)
      : order.filter((x) => x === v || list.includes(x));

  type Col = "id" | "stop" | "job" | "status" | "requested" | "wo";
  let by = $state<Col>("requested");
  let down = $state(true);

  const COLS: [Col, string][] = [
    ["id", "Request"],
    ["stop", "Stop"],
    ["job", "Job"],
    ["status", "Status"],
    ["requested", "Requested"],
    ["wo", "Work order"],
  ];

  const key = (r: IdRequest, c: Col): string =>
    c === "id"
      ? r.id
      : c === "stop"
        ? (named.get(r.request.stop) ?? r.request.stop)
        : c === "job"
          ? jobWords(r.request.job)
          : c === "status"
            ? String(vocab.statuses.indexOf(r.request.status)).padStart(2, "0")
            : c === "requested"
              ? (r.request.requested_on ?? "")
              : (r.request.work_order?.id ?? "");

  const rows = $derived(
    [...requests].sort(
      (a, b) =>
        (down ? -1 : 1) * key(a, by).localeCompare(key(b, by)) ||
        a.id.localeCompare(b.id),
    ),
  );
  const sort = (c: Col) =>
    by === c ? (down = !down) : ((by = c), (down = c === "requested"));
</script>

<section class="work" data-testid="work-queue">
  <header class="bar">
    <h1>Work</h1>
    <div class="filters" role="group" aria-label="Status">
      {#each vocab.statuses as s (s)}
        <Chip
          pressed={statuses.includes(s)}
          onclick={() => onfilter(toggle(statuses, s, vocab.statuses), jobs)}
          data-testid="work-filter-{s}"
        >
          {requestStatusWords(s)}<span class="n">{count(s)}</span>
        </Chip>
      {/each}
    </div>
    <div class="filters" role="group" aria-label="Job">
      <Chip
        pressed={!jobs.length}
        onclick={() => onfilter(statuses, [])}
        data-testid="work-job-all"
      >
        All jobs
      </Chip>
      {#each vocab.jobs as j (j)}
        <Chip
          pressed={jobs.includes(j)}
          onclick={() => onfilter(statuses, toggle(jobs, j, vocab.jobs))}
          data-testid="work-job-{j}"
        >
          {jobWords(j)}
        </Chip>
      {/each}
    </div>
    <span class="muted total">
      {requests.length}
      {requests.length === 1 ? "request" : "requests"}
    </span>
  </header>

  <div class="scroll">
    <Table scroll={false}>
      <table>
        <thead>
          <tr>
            {#each COLS as [c, label] (c)}
              <th
                aria-sort={by === c
                  ? down
                    ? "descending"
                    : "ascending"
                  : undefined}
              >
                <button type="button" onclick={() => sort(c)}>
                  {label}{by === c ? (down ? " ↓" : " ↑") : ""}
                </button>
              </th>
            {/each}
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as r (r.id)}
            <tr
              onclick={() => onopen(r.request.stop, r.id)}
              data-testid="work-row"
            >
              <td>
                <Button
                  variant="link"
                  onclick={(e) => (
                    e.stopPropagation(),
                    onopen(r.request.stop, r.id)
                  )}
                >
                  {r.id}
                </Button>
              </td>
              <td>
                <strong>{named.get(r.request.stop) ?? r.request.stop}</strong>
                <span class="muted">{r.request.stop}</span>
              </td>
              <td>{jobWords(r.request.job)}</td>
              <td>
                <span class="req-status {r.request.status}">
                  {requestStatusWords(r.request.status)}
                </span>
              </td>
              <td>{r.request.requested_on ?? "—"}</td>
              <td>
                {r.request.work_order?.id ?? "—"}{r.request.work_order?.status
                  ? ` · ${r.request.work_order.status}`
                  : ""}
              </td>
              <td class="note">{r.request.note ?? ""}</td>
            </tr>
          {:else}
            <tr><td colspan="7" class="muted">No matching requests.</td></tr>
          {/each}
        </tbody>
      </table>
    </Table>
  </div>
</section>

<style>
  .work {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    height: 100%;
    min-height: 0;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
    padding: var(--space-3) 1.6rem;
    border-bottom: 1px solid var(--line);
  }
  h1 {
    margin: 0;
    font-size: var(--type-xl);
  }
  .total {
    margin-left: auto;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }
  .n {
    margin-left: var(--space-1);
    font-size: var(--type-sm);
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .scroll {
    overflow: auto;
    padding: 0 1.6rem 2rem;
  }
  table {
    width: 100%;
  }
  thead th {
    text-align: left;
    padding: 0;
  }
  th button {
    width: 100%;
    text-align: left;
    padding: var(--space-2) var(--space-2);
    border: 0;
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: var(--type-sm);
    font-weight: 600;
    cursor: pointer;
  }
  thead th:last-child {
    color: var(--muted);
  }
  td {
    vertical-align: top;
  }
  tbody tr {
    cursor: pointer;
  }
  tbody tr:hover {
    background: var(--hover);
  }
  .note {
    color: var(--muted);
    max-width: 28rem;
  }
  .req-status {
    font-size: var(--type-sm);
    padding: 0.05rem var(--space-2);
    border-radius: 999px;
    background: var(--hover);
    white-space: nowrap;
  }
  .req-status.submitted,
  .req-status.ordered {
    background: var(--accent-soft);
  }
  .req-status.completed {
    color: var(--ok);
  }
  .req-status.cancelled {
    color: var(--muted);
    text-decoration: line-through;
  }
  @media (max-width: 900px) {
    .bar,
    .scroll {
      padding-left: var(--space-3);
      padding-right: var(--space-3);
    }
    thead {
      display: none;
    }
    tbody tr {
      display: grid;
      grid-template-columns: 1fr auto;
      padding: var(--space-2) 0;
      border-bottom: 1px solid var(--line);
    }
    td {
      border: 0;
      padding: 0.1rem 0;
    }
    td:nth-child(1),
    td:nth-child(5),
    td:nth-child(6) {
      font-size: var(--type-sm);
      color: var(--muted);
    }
    .note {
      grid-column: 1 / -1;
    }
  }
</style>
