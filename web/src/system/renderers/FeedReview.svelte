<script lang="ts">
  import type { Event } from "../../types/Event";
  import { EVENT_WORDS } from "./stopWords";
  import Button from "../primitives/Button.svelte";
  import Table from "../primitives/Table.svelte";

  let {
    feed,
    held,
    onstop,
  }: {
    feed: {
      on: string;
      recorded: { stop: string; event: Event }[];
      unlisted: string[];
      unapplied: string[];
    } | null;
    held: boolean;
    onstop: (stop: string) => void;
  } = $props();

  function what(e: Event): string {
    if (e.event === "changed") {
      const fields = Object.keys(e).filter(
        (k) => !["id", "on", "event", "note", "from_feed", "extra"].includes(k),
      );
      return `changed (${fields.map((f) => f.replaceAll("_", " ")).join(", ")})`;
    }
    return (EVENT_WORDS[e.event] ?? e.event).toLowerCase();
  }
</script>

<section class="feed" data-testid="feed-notice">
  <header class="bar">
    <h1>Feed review</h1>
    {#if feed}
      <p class="muted">
        Feed in effect from {feed.on}: recorded {feed.recorded.length}
        {feed.recorded.length === 1 ? "change" : "changes"}; does not list {feed
          .unlisted.length}
        {feed.unlisted.length === 1 ? "stop in service" : "stops in service"}; {feed
          .unapplied.length} to check by hand.
      </p>
    {/if}
  </header>
  <div class="scroll">
    {#if !feed}
      <p class="muted" data-testid="feed-nothing">
        {held ? "No feed changes to review." : "No stops record yet."}
      </p>
    {:else}
      <h2>
        Changes recorded from the feed <span class="n">
          {feed.recorded.length}
        </span>
      </h2>
      {#if feed.recorded.length}
        <Table>
          <table>
            <thead>
              <tr><th>Stop</th><th>Change</th><th>Effective</th></tr>
            </thead>
            <tbody>
              {#each feed.recorded as a, i (i)}
                <tr>
                  <td>
                    <Button variant="link" onclick={() => onstop(a.stop)}>
                      {a.stop}
                    </Button>
                  </td><td>{a.stop} {what(a.event)}, from {a.event.on}</td><td>
                    {a.event.on}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </Table>
      {:else}<p class="muted">None.</p>{/if}
      <h2>
        In service, not in the feed <span class="n">
          {feed.unlisted.length}
        </span>
      </h2>
      <p class="muted small">
        Each keeps its history. Suspend or retire it on its record if the feed
        is right.
      </p>
      {#if feed.unlisted.length}
        <ul class="stops">
          {#each feed.unlisted as s (s)}<li>
              <Button variant="link" onclick={() => onstop(s)}>
                {s}
              </Button>
            </li>{/each}
        </ul>
      {:else}<p class="muted">None.</p>{/if}
      <h2>To check by hand <span class="n">{feed.unapplied.length}</span></h2>
      <p class="muted small">
        The feed's record does not fit these stops' history, so nothing was
        recorded for them.
      </p>
      {#if feed.unapplied.length}
        <ul class="stops">
          {#each feed.unapplied as s (s)}<li>
              <Button variant="link" onclick={() => onstop(s)}>
                {s}
              </Button>
            </li>{/each}
        </ul>
      {:else}<p class="muted">None.</p>{/if}
    {/if}
  </div>
</section>

<style>
  .feed {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    height: 100%;
    min-height: 0;
  }
  .bar {
    padding: var(--space-3) 1.6rem;
    border-bottom: 1px solid var(--line);
  }
  h1 {
    margin: 0;
    font-size: var(--type-xl);
  }
  .bar p {
    margin: var(--space-1) 0 0;
  }
  .scroll {
    overflow: auto;
    padding: var(--space-4) 1.6rem 2rem;
    max-width: 70rem;
  }
  h2 {
    font-size: var(--type-md);
    margin: var(--space-4) 0 var(--space-2);
  }
  h2:first-child {
    margin-top: 0;
  }
  .n {
    color: var(--muted);
    font-weight: 400;
    font-size: var(--type-sm);
  }
  .small {
    font-size: var(--type-sm);
    margin: 0 0 var(--space-2);
  }
  table {
    width: 100%;
  }
  th {
    text-align: left;
    color: var(--muted);
  }
  .stops {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-3);
  }
</style>
