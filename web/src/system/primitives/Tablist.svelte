<script lang="ts">
  import { roving } from "./roving";
  import type { Snippet } from "svelte";

  type TabItem = { id: string; label?: string };
  let {
    items,
    selected = $bindable(),
    onchange,
    label = "",
    testid = "",
    tab,
    children,
  }: {
    items: TabItem[];
    selected: string;
    onchange?: (id: string) => void;
    label?: string;
    testid?: string;
    tab?: Snippet<[TabItem]>;
    children?: Snippet;
  } = $props();

  const uid = $props.id();
</script>

<div
  class="tabs"
  role="tablist"
  aria-label={label || undefined}
  data-testid={testid || undefined}
  use:roving
>
  {#each items as t (t.id)}
    <button
      type="button"
      role="tab"
      id="{uid}-tab-{t.id}"
      aria-controls="{uid}-panel"
      aria-selected={selected === t.id}
      tabindex={selected === t.id ? 0 : -1}
      class:on={selected === t.id}
      onclick={() => {
        selected = t.id;
        onchange?.(t.id);
      }}
    >
      {#if tab}
        {@render tab(t)}
      {:else}
        {t.label ?? t.id}
      {/if}
    </button>
  {/each}
</div>
<div
  id="{uid}-tab-panel"
  role="tabpanel"
  aria-labelledby="{uid}-tab-{selected}"
>
  {@render children?.()}
</div>

<style>
  .tabs {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 2px;
    padding: 2px;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }
  .tabs > button {
    min-height: var(--target);
    padding: 0 var(--space-3);
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: var(--type-sm);
    white-space: nowrap;
    cursor: pointer;
  }
  .tabs > button:hover {
    background: var(--hover);
    color: var(--text);
  }
  .tabs > button.on {
    background: var(--surface);
    color: var(--text);
    font-weight: 600;
    box-shadow: 0 0 0 1px var(--line-strong);
  }
</style>
