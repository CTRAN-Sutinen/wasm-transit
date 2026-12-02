<script lang="ts">
  import Badge from "../../system/primitives/Badge.svelte";
  import Button from "../../system/primitives/Button.svelte";
  import Field from "../../system/primitives/Field.svelte";
  import Table from "../../system/primitives/Table.svelte";

  type Row = {
    key: string;
    id: string;
    name: string;
    effectiveFrom: string | null;
    published: boolean;
    loaded: boolean;
  };
  let {
    plans,
    activeKey,
    inForceId,
    onopen,
    onrename,
    ondate,
    ondelete,
    onfork,
    onfeed,
  }: {
    plans: Row[];
    activeKey: string;
    inForceId: string | null;
    onopen: (key: string) => void;
    onrename: (key: string, name: string) => void;
    ondate: (key: string, from: string, through: string) => void;
    ondelete: (key: string) => void;
    onfork: (name: string, effectiveFrom: string, through: string) => void;
    onfeed: (file: File) => void;
  } = $props();

  const rows = $derived(
    [...plans].sort(
      (a, b) =>
        (a.effectiveFrom ?? "9999").localeCompare(b.effectiveFrom ?? "9999") ||
        a.name.localeCompare(b.name),
    ),
  );
  let renaming = $state("");
  let newName = $state("");
  let dating = $state("");
  let newDate = $state("");
  let newThrough = $state("");
  let name = $state("");
  let date = $state("");
  let through = $state("");
</script>

<section class="panel" aria-label="Picks" data-testid="plan-list">
  <header>
    <h2>Picks</h2>
    <span class="muted">
      published picks and drafts, by the day each takes effect
    </span>
  </header>
  <Table>
    <table>
      <thead><tr><th>Plan</th><th>Picks on</th><th></th></tr></thead>
      <tbody>
        {#each rows as p (p.key)}
          <tr class:active={p.key === activeKey} data-testid="pick-row">
            <td>
              {#if renaming === p.key}
                <form
                  class="inline"
                  onsubmit={(e) => {
                    e.preventDefault();
                    if (newName.trim()) onrename(p.key, newName.trim());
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
                  <Button
                    variant="quiet"
                    size="sm"
                    onclick={() => (renaming = "")}
                  >
                    Cancel
                  </Button>
                </form>
              {:else}
                <strong>{p.name}</strong>
                {#if p.key === activeKey}<span class="tag">
                    <Badge tone="accent">open</Badge>
                  </span>{/if}
                {#if p.id && p.id === inForceId}<span class="tag">
                    <Badge tone="ok">in force today</Badge>
                  </span>{/if}
                <span class="tag">
                  <Badge tone={p.published ? "neutral" : "warn"}>
                    {p.published ? "published" : "draft"}
                  </Badge>
                </span>
              {/if}
            </td>
            <td class="muted">
              {#if dating === p.key}
                <form
                  class="inline"
                  onsubmit={(e) => {
                    e.preventDefault();
                    if (newDate) ondate(p.key, newDate, newThrough);
                    dating = "";
                  }}
                >
                  <label>
                    from <input
                      type="date"
                      bind:value={newDate}
                      aria-label="New pick date for {p.name}"
                    />
                  </label>
                  <label>
                    through <input
                      type="date"
                      bind:value={newThrough}
                      min={newDate}
                      aria-label="Runs through for {p.name}"
                    />
                  </label>
                  <Button
                    variant="primary"
                    size="sm"
                    type="submit"
                    disabled={!newDate}
                  >
                    Save
                  </Button>
                  <Button
                    variant="quiet"
                    size="sm"
                    onclick={() => (dating = "")}
                  >
                    Cancel
                  </Button>
                </form>
              {:else}
                {p.effectiveFrom ?? "no pick date"}
              {/if}
            </td>
            <td class="actions">
              <div class="acts">
                {#if p.key !== activeKey}<Button
                    size="sm"
                    onclick={() => onopen(p.key)}
                  >
                    Open
                  </Button>{/if}
                {#if !p.published && p.loaded}
                  <Button
                    size="sm"
                    data-testid="rename-plan"
                    onclick={() => {
                      renaming = p.key;
                      newName = p.name;
                    }}
                  >
                    Rename
                  </Button>
                  <Button
                    size="sm"
                    data-testid="date-plan"
                    title="The day it picks on and, optionally, the day it runs through"
                    onclick={() => {
                      dating = p.key;
                      newDate = p.effectiveFrom ?? "";
                      newThrough = "";
                    }}
                  >
                    Change dates
                  </Button>
                {/if}
                {#if p.loaded}
                  <Button
                    variant="danger"
                    size="sm"
                    data-testid="delete-plan"
                    onclick={() => {
                      if (
                        confirm(
                          p.published
                            ? `Remove the copy of "${p.name}" from this device? It stays published.`
                            : `Delete the draft "${p.name}"? Its changes and undo history go with it.`,
                        )
                      )
                        ondelete(p.key);
                    }}
                  >
                    {p.published ? "Remove copy" : "Delete"}
                  </Button>
                {/if}
              </div>
            </td>
          </tr>
        {:else}
          <tr>
            <td colspan="3" class="muted">
              No picks yet — import a GTFS feed.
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
        placeholder="e.g. Winter 2027"
        data-testid="fork-name"
      />
    </Field>
    <Field label="Picks on">
      <input type="date" bind:value={date} data-testid="fork-date" />
    </Field>
    <Field label="Runs through">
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
      A fork is a draft copy of the open plan that you can change; a published
      pick changes only this way. "Picks on" is the day it takes effect. "Runs
      through" is optional: the last day of its period, which carries the weekly
      service to that day. The fork keeps only the dates in its period.
    </p>
  </form>
  <div class="feed">
    <Field
      label="Import a GTFS feed as a draft (it picks on its first service date)"
    >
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
  .tag {
    margin-left: var(--space-1);
  }
  .actions {
    text-align: right;
    white-space: nowrap;
  }
  .acts {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-1);
  }
  .inline {
    display: flex;
    gap: var(--space-1);
    align-items: center;
  }
  .inline label {
    display: flex;
    gap: var(--space-1);
    align-items: center;
    font-size: var(--type-sm);
  }
  input {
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
    color: var(--muted);
    font-size: var(--type-sm);
  }
</style>
