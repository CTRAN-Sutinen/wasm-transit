<script lang="ts">
  import Unavailable from "./Unavailable.svelte";
  import type { NetworkError } from "../../types/NetworkError";
  import type { NetworkWarning } from "../../types/NetworkWarning";
  import { clock, issueWords } from "./designFormat";
  import Button from "../primitives/Button.svelte";

  let {
    issues,
    warnings,
    framed,
    exported,
    exportError,
    onexport,
    published,
    publishRefused,
    publishError,
    onpublish,
    onhold,
    onblock,
    signin,
    locked = "This is the base network, not a pick. Fork it into a plan (Plans view) to export or publish.",
  }: {
    issues: NetworkError[];
    warnings: NetworkWarning[];
    framed: boolean;
    exported: string;
    exportError: string;
    onexport: () => void;
    published: { plans_hash: string } | null;
    publishRefused: object[];
    publishError: string;
    onpublish: () => void;
    onhold?: (trip: string, toSecs: number) => void;
    onblock?: (block: string) => void;
    signin?: import("svelte").Snippet;
    locked?: string;
  } = $props();

  function blockOf(issue: object): string | null {
    const body = Object.values(issue)[0] as { block?: unknown } | undefined;
    return typeof body?.block === "string" ? body.block : null;
  }

  function hold(issue: object): { trip: string; until: number } | null {
    const i = issue as {
      block_infeasible?: { next: string; arrival_secs: number };
      layover_infeasible?: {
        next: string;
        start_secs: number;
        gap_secs: number;
        required_secs: number;
      };
    };
    if (i.block_infeasible) {
      const f = i.block_infeasible;
      return { trip: f.next, until: f.arrival_secs };
    }
    if (i.layover_infeasible) {
      const f = i.layover_infeasible;
      return {
        trip: f.next,
        until: f.start_secs + (f.required_secs - f.gap_secs),
      };
    }
    return null;
  }

  const words = issueWords;
</script>

<section class="panel" aria-label="Ready to publish?" data-testid="readiness">
  <header>
    <h2>Ready to publish?</h2>
    <span class="actions">
      <Button
        variant="quiet"
        onclick={onexport}
        disabled={!framed}
        data-testid="export"
      >
        Export GTFS
      </Button>
      <Button
        variant="primary"
        onclick={onpublish}
        disabled={!framed}
        data-testid="publish"
      >
        Publish
      </Button>
    </span>
    {@render signin?.()}
  </header>
  {#if issues.length}
    <p class="gate" data-testid="readiness-gate">
      Not ready: {issues.length}
      {issues.length === 1 ? "issue" : "issues"} to fix. The export refuses a plan
      with issues, and so does the deployment. Fix {issues.length === 1
        ? "it"
        : "them"} on the route, or undo the change that made {issues.length ===
      1
        ? "it"
        : "them"}.
    </p>
  {:else if warnings.length}
    <p class="gate soft" data-testid="readiness-gate">
      Ready, with {warnings.length}
      {warnings.length === 1 ? "warning" : "warnings"} to read first. A warning never
      blocks the export or the pick.
    </p>
  {/if}
  <ul>
    {#each issues as issue, i (i)}
      {@const w = words(issue)}
      {@const h = framed && onhold ? hold(issue) : null}
      <li class="bad">
        <span class="dot">!</span>
        <div>
          <strong>{w.kind}</strong>
          <div class="muted">{w.detail}</div>
          {#if onblock && blockOf(issue)}
            <div class="fix">
              <Button size="sm" onclick={() => onblock?.(blockOf(issue)!)}>
                Open block {blockOf(issue)}
              </Button>
            </div>
          {/if}
          {#if h}
            <div class="fix">
              <Button
                size="sm"
                onclick={() => onhold?.(h.trip, h.until)}
                title="Moves trip {h.trip} alone; it keeps its running time and its block. Later trips of the block may then need the same."
              >
                Hold trip {h.trip} until {clock(h.until)}
              </Button>
            </div>
          {/if}
        </div>
      </li>
    {/each}
    {#each warnings as warning, i (i)}
      {@const w = words(warning)}
      <li class="warn">
        <span class="dot">!</span>
        <div>
          <strong>{w.kind}</strong>
          <div class="muted">{w.detail}</div>
        </div>
      </li>
    {/each}
    {#if !issues.length && !warnings.length}
      <li class="ok">
        <span class="dot">✓</span>
        <div>
          <strong>No issues</strong>
          <div class="muted">the document validates</div>
        </div>
      </li>
    {/if}
  </ul>
  {#if publishError}
    <div class="pad">
      <Unavailable title="Publish" error={publishError} onretry={onpublish} />
    </div>
  {:else if publishRefused.length}
    <ul data-testid="publish-refused">
      {#each publishRefused as refusal, i (i)}
        {@const w = words(refusal)}
        <li class="bad">
          <span class="dot">!</span>
          <div>
            <strong>Not published: {w.kind}</strong>
            <div class="muted">{w.detail}</div>
          </div>
        </li>
      {/each}
    </ul>
  {:else if published}
    <p class="muted pad" data-testid="published">
      Published — plan set {published.plans_hash.slice(0, 19)}…
    </p>
  {/if}
  {#if exportError && issues.length}
    <!-- The export refused the plan for the issues listed above. Say so once, in
         words. The op's own message rides as the tooltip. -->
    <p class="pad refused" data-testid="export-refused" title={exportError}>
      Not exported: the export refused this plan for the {issues.length === 1
        ? "issue"
        : `${issues.length} issues`} above.
    </p>
  {:else if exportError}
    <div class="pad">
      <Unavailable title="Export" error={exportError} onretry={onexport} />
    </div>
  {:else if exported}
    <p class="muted pad">Exported — feed {exported.slice(0, 19)}…</p>
  {:else if !framed}
    <p class="muted pad">{locked}</p>
  {/if}
</section>

<style>
  .panel {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    min-width: 0;
  }
  header {
    display: flex;
    gap: var(--space-2);
    align-items: center;
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--line);
  }
  h2 {
    margin: 0;
    font-size: var(--type-md);
  }
  .actions {
    margin-left: auto;
    display: flex;
    gap: var(--space-2);
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 50vh;
    overflow-y: auto;
  }
  li {
    display: grid;
    grid-template-columns: 1.4rem 1fr;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--line);
    font-size: var(--type-sm);
  }
  li strong {
    display: inline-block;
  }
  li strong::first-letter {
    text-transform: uppercase;
  }
  .dot {
    width: 1.2rem;
    height: 1.2rem;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: var(--type-sm);
    font-weight: 700;
    color: #fff;
  }
  .bad .dot {
    background: var(--bad);
  }
  .warn .dot {
    background: var(--warn);
  }
  .ok .dot {
    background: var(--ok);
  }
  .muted {
    color: var(--muted);
    font-size: var(--type-sm);
  }
  .pad {
    margin: 0;
    padding: var(--space-2) var(--space-3);
  }
  .gate {
    margin: 0;
    padding: var(--space-2) var(--space-3);
    font-size: var(--type-sm);
    border-bottom: 1px solid var(--line);
    color: var(--bad);
    background: color-mix(in srgb, var(--bad) 7%, var(--surface));
  }
  .fix {
    margin-top: var(--space-1);
  }
  .refused {
    color: var(--bad);
    font-size: var(--type-sm);
  }
  .gate.soft {
    color: var(--warn);
    background: color-mix(in srgb, var(--warn) 8%, var(--surface));
  }
</style>
