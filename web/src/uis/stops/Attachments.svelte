<script lang="ts">
  import Button from "../../system/primitives/Button.svelte";
  import AttachmentThumbs from "../../system/primitives/AttachmentThumbs.svelte";

  type Item = {
    hash: string;
    type: string;
    name?: string;
    caption?: string;
    taken_on?: string;
  };
  let {
    items = $bindable(),
    onadd,
    src,
    testid,
  }: {
    items: Item[];
    onadd: (file: File) => Promise<Item | null>;
    src: (hash: string) => Promise<string | null>;
    testid: string;
  } = $props();

  let adding = $state(false);

  async function add(files: FileList | null) {
    if (!files?.length) return;
    adding = true;
    try {
      for (const file of Array.from(files)) {
        const a = await onadd(file);
        if (a && !items.some((x) => x.hash === a.hash)) items = [...items, a];
      }
    } finally {
      adding = false;
    }
  }
</script>

<fieldset class="attachments" data-testid={testid}>
  <legend>Photos and drawings</legend>
  <AttachmentThumbs {items} {src} />
  {#each items as a, i (a.hash)}
    <div class="row">
      <span class="name">{a.name || a.hash.slice(7, 15)}</span>
      <input
        type="text"
        placeholder="What it shows"
        aria-label="Caption for {a.name || 'photo'}"
        value={a.caption ?? ""}
        oninput={(e) =>
          (items = items.map((x, j) =>
            j === i ? { ...x, caption: e.currentTarget.value || undefined } : x,
          ))}
      />
      <Button
        variant="link"
        onclick={() => (items = items.filter((_, j) => j !== i))}
      >
        Remove
      </Button>
    </div>
  {/each}
  <div class="add">
    <label class="button">
      Take photo
      <input
        type="file"
        accept="image/*"
        capture="environment"
        disabled={adding}
        onchange={(e) => add(e.currentTarget.files)}
        data-testid="{testid}-camera"
      />
    </label>
    <label class="button">
      Add file
      <input
        type="file"
        accept="image/*,application/pdf"
        multiple
        disabled={adding}
        onchange={(e) => add(e.currentTarget.files)}
        data-testid="{testid}-file"
      />
    </label>
    {#if adding}<span class="muted">Adding…</span>{/if}
  </div>
</fieldset>

<style>
  .attachments {
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    margin: 0;
    padding: var(--space-1) var(--space-2) var(--space-2);
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  legend {
    padding: 0 var(--space-1);
    font-size: var(--type-sm);
    color: var(--muted);
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 10rem) minmax(0, 1fr) auto;
    gap: var(--space-2);
    align-items: center;
    font-size: var(--type-sm);
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted);
  }
  .add {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
  }
  .button {
    position: relative;
    display: inline-flex;
    align-items: center;
    padding: var(--space-1) var(--space-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    cursor: pointer;
    font-size: var(--type-sm);
  }
  .button input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
  .button:focus-within {
    outline: 2px solid var(--accent);
  }
  @media (pointer: coarse) {
    .button {
      min-height: 2.75rem;
      padding: 0 1rem;
    }
  }
</style>
