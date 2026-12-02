<script lang="ts">
  let {
    views,
    active,
    onselect,
  }: {
    views: { id: string; label: string }[];
    active: string;
    onselect: (id: string) => void;
  } = $props();
</script>

<nav class="rail chrome" aria-label="Views" data-testid="design-rail">
  {#each views as v, i (v.id)}
    <button
      type="button"
      class:on={v.id === active}
      aria-current={v.id === active ? "page" : undefined}
      aria-keyshortcuts={String(i + 1)}
      onclick={() => onselect(v.id)}
    >
      <b>{i + 1}</b>{v.label}
    </button>
  {/each}
</nav>

<style>
  .rail {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: var(--space-2) 0;
    background: var(--chrome);
    min-height: 100%;
  }
  button {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-1);
    border: 0;
    border-left: 3px solid transparent;
    background: transparent;
    color: var(--chrome-muted);
    font: inherit;
    font-size: var(--type-sm);
    cursor: pointer;
  }
  button:hover {
    color: var(--on-chrome);
    background: var(--chrome-hover);
  }
  b {
    display: flex;
    width: 1.5rem;
    height: 1.5rem;
    border-radius: var(--radius-md);
    align-items: center;
    justify-content: center;
    border: 1px solid var(--chrome-line);
    font-size: var(--type-sm);
    font-weight: 500;
    font-family: ui-monospace, monospace;
  }
  .on {
    color: var(--on-chrome);
    border-left-color: var(--chrome-accent);
    background: var(--chrome-hover);
  }
  .on b {
    background: var(--chrome-accent);
    border-color: var(--chrome-accent);
    color: var(--chrome);
  }
  @media (max-width: 720px) {
    .rail {
      flex-direction: row;
      min-height: 0;
      padding: 0;
      overflow-x: auto;
    }
    button {
      flex: 1;
      border-left: 0;
      border-bottom: 3px solid transparent;
    }
    .on {
      border-bottom-color: var(--chrome-accent);
    }
  }
</style>
