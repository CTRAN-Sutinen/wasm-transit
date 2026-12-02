<script lang="ts">
  type FrameState =
    | { kind: "unassembled"; cap: string }
    | { kind: "starved"; missing: string }
    | { kind: "unread"; name: string; sinceMs: number }
    | { kind: "failed"; message: string };
  let {
    title,
    reason,
    blockers = [],
    error = "",
    state,
    onretry,
  }: {
    title: string;
    reason?: string;
    blockers?: string[];
    error?: string;
    state?: FrameState;
    onretry?: () => void;
  } = $props();
  const failure = $derived(state?.kind === "failed" ? state.message : error);
  const said = $derived(
    state?.kind === "unassembled"
      ? "This part of the app did not load."
      : state?.kind === "starved"
        ? `Waiting for ${state.missing}.`
        : state?.kind === "unread"
          ? `${state.name.replace(/^the /, "").replace(/^./, (c) => c.toUpperCase())} could not be read. The page will try again.`
          : reason,
  );
  const retry = $derived(
    state && state.kind !== "failed" ? undefined : onretry,
  );
</script>

<div
  class="unavailable"
  class:failed={!!failure}
  role="status"
  data-testid="unavailable"
  data-state={state?.kind ?? (error ? "failed" : "")}
>
  <div class="head">
    <span class="icon" aria-hidden="true">{failure ? "!" : "–"}</span>
    <strong>{title}</strong>
  </div>
  {#if failure}
    <p>Couldn't answer this: {failure}</p>
  {:else if said}
    <p>{said}</p>
  {/if}
  {#if blockers.length || retry}
    <div class="foot">
      {#each blockers as b (b)}<span class="blocker">{b}</span>{/each}
      {#if retry}<button type="button" onclick={retry}>Try again</button>{/if}
    </div>
  {/if}
</div>

<style>
  .unavailable {
    border: 1px dashed var(--line);
    border-radius: var(--radius-lg);
    padding: var(--space-3) var(--space-3);
    color: var(--muted);
    background: var(--surface);
    font-size: var(--type-sm);
  }
  .unavailable.failed {
    border-style: solid;
    border-color: var(--bad);
  }
  .head {
    display: flex;
    gap: var(--space-2);
    align-items: center;
    color: var(--text);
  }
  .icon {
    display: inline-flex;
    width: 1.2rem;
    height: 1.2rem;
    border-radius: 50%;
    align-items: center;
    justify-content: center;
    font-size: var(--type-sm);
    font-weight: 700;
    border: 1px solid var(--line);
  }
  .failed .icon {
    background: var(--bad);
    color: var(--surface);
    border-color: var(--bad);
  }
  p {
    margin: var(--space-2) 0 0;
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin-top: var(--space-2);
    align-items: center;
  }
  .blocker {
    font-size: var(--type-sm);
    padding: 0.05rem var(--space-2);
    border-radius: var(--radius-sm);
    border: 1px dashed var(--line);
    color: var(--muted);
  }
  button {
    font: inherit;
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-md);
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--text);
    cursor: pointer;
  }
</style>
