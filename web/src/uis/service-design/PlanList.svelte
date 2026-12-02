<script lang="ts">
  import Badge from "../../system/primitives/Badge.svelte";
  import Button from "../../system/primitives/Button.svelte";
  import Field from "../../system/primitives/Field.svelte";
  import Table from "../../system/primitives/Table.svelte";
  let {
    plans,
    activeKey,
    compareKey,
    feed,
    onopen,
    oncompare,
    onfork,
    onfeed,
    onrename,
    ondelete,
  }: {
    plans: {
      key: string;
      id: string;
      name: string;
      effectiveFrom: string | null;
    }[];
    activeKey: string;
    compareKey: string;
    feed: {
      label: string;
      info: { feed_version?: string | null } | null;
    } | null;
    onopen: (key: string) => void;
    oncompare: (key: string) => void;
    onfork: (name: string, effectiveFrom: string, through: string) => void;
    onfeed: (file: File) => void;
    onrename?: (key: string, name: string) => void;
    ondelete?: (key: string) => void;
  } = $props();

  let renaming = $state("");
  let newName = $state("");

  let name = $state("");
  let date = $state("");
  let through = $state("");
</script>

<section class="panel" aria-label="Plans" data-testid="plan-list">
  <header>
    <h2>Plans</h2>
    {#if feed}<span class="muted">
        base: {feed.label}{feed.info?.feed_version
          ? ` · ${feed.info.feed_version}`
          : ""}
      </span>{/if}
  </header>
  <Table>
    <table>
      <thead><tr><th>Plan</th><th>Picks</th><th></th></tr></thead>
      <tbody>
        {#each plans as p (p.key)}
          <tr class:active={p.key === activeKey}>
            <td>
              {#if renaming === p.key}
                <form
                  class="rename"
                  onsubmit={(e) => {
                    e.preventDefault();
                    if (newName.trim()) onrename?.(p.key, newName.trim());
                    renaming = "";
                  }}
                >
                  <!-- svelte-ignore a11y_autofocus -->
                  <input
                    bind:value={newName}
                    aria-label="New name for {p.name}"
                    autofocus
                    onkeydown={(e) => {
                      if (e.key === "Escape") renaming = "";
                    }}
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    type="submit"
                    disabled={!newName.trim()}
                  >
                    Save
                  </Button>
                  <Button size="sm" onclick={() => (renaming = "")}>
                    Cancel
                  </Button>
                </form>
              {:else}
                <strong>{p.name}</strong>
                {#if p.key === activeKey}<span class="lead">
                    <Badge tone="accent">open</Badge>
                  </span>{/if}
                {#if p.key === compareKey}<span class="lead">
                    <Badge>baseline</Badge>
                  </span>{/if}
              {/if}
            </td>
            <td class="muted">
              {p.effectiveFrom ??
                (p.id ? "no date" : "none: the base every fork copies")}
            </td>
            <td class="actions">
              {#if p.key !== activeKey}<Button
                  size="sm"
                  onclick={() => onopen(p.key)}
                >
                  Open
                </Button>{/if}
              {#if p.key !== activeKey && p.key !== compareKey}<Button
                  size="sm"
                  onclick={() => oncompare(p.key)}
                >
                  Set baseline
                </Button>{/if}
              {#if onrename}<Button
                  size="sm"
                  onclick={() => {
                    renaming = p.key;
                    newName = p.name;
                  }}
                  data-testid="rename-plan"
                >
                  Rename
                </Button>{/if}
              {#if ondelete}<Button
                  variant="danger"
                  size="sm"
                  data-testid="delete-plan"
                  onclick={() => {
                    if (
                      confirm(
                        `Remove "${p.name}" from this device? Its changes and undo history go with it. A copy published to the server stays published.`,
                      )
                    )
                      ondelete(p.key);
                  }}
                >
                  Delete
                </Button>{/if}
            </td>
          </tr>
        {:else}
          <tr>
            <td colspan="3" class="muted">
              No plans yet — import a GTFS feed.
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </Table>
  <form
    class="fork"
    onsubmit={(e) => {
      e.preventDefault();
      onfork(name, date, through);
      name = "";
    }}
  >
    <strong>Fork the open plan</strong>
    <Field label="Name">
      <input
        bind:value={name}
        placeholder="Winter 2027"
        data-testid="fork-name"
      />
    </Field>
    <Field label="Picks on">
      <input type="date" bind:value={date} data-testid="fork-date" />
    </Field>
    <Field
      label="Runs through"
      title="Every weekly service type still running at the calendar's end runs through this day; holidays and closed periods are not carried"
    >
      <input
        type="date"
        bind:value={through}
        min={date}
        data-testid="fork-through"
      />
    </Field>
    <Button
      variant="primary"
      type="submit"
      disabled={!name.trim() || !date}
      title={!name.trim() || !date
        ? "Give the fork a name and the day it picks"
        : ""}
    >
      Fork
    </Button>
    <p class="hint">
      A fork is a copy of the open plan that you can change. "Picks on" is the
      day it takes effect. "Runs through" is optional: the last day of its
      period, which carries the weekly service to that day. The fork keeps only
      the dates in its period.
    </p>
  </form>
  <div class="feed">
    <Field label="Import a GTFS feed as a new base">
      <input
        type="file"
        accept=".zip"
        onchange={(e) => {
          const f = e.currentTarget.files?.[0];
          if (f) onfeed(f);
        }}
        data-testid="feed-input"
      />
    </Field>
  </div>
</section>

<style>
  .panel {
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
  }
  header {
    display: flex;
    gap: var(--space-2);
    align-items: baseline;
    padding: var(--space-3) var(--space-4);
    border-bottom: 1px solid var(--line);
  }
  h2 {
    margin: 0;
    font-size: var(--type-md);
  }
  .muted {
    color: var(--muted);
    font-size: var(--type-sm);
  }
  th {
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  tr.active {
    background: var(--accent-soft);
  }
  .lead {
    margin-left: var(--space-1);
  }
  .actions {
    text-align: right;
    white-space: nowrap;
  }
  .actions :global(button) {
    margin-left: var(--space-1);
  }
  .rename {
    display: flex;
    gap: var(--space-1);
    align-items: center;
  }
  .rename input,
  .fork input {
    font: inherit;
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
  }
  .fork {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
    padding: var(--space-3) var(--space-4);
    border-bottom: 1px solid var(--line);
    font-size: var(--type-sm);
  }
  .hint {
    flex-basis: 100%;
    margin: 0;
    font-size: var(--type-sm);
    color: var(--muted);
  }
  .feed {
    padding: var(--space-3) var(--space-4);
    font-size: var(--type-sm);
    color: var(--muted);
  }
</style>
