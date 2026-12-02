<script lang="ts">
  import type { HTMLButtonAttributes } from "svelte/elements";

  let { label, ...rest }: HTMLButtonAttributes & { label: string } = $props();
</script>

<button {...rest} type="button" class="close" aria-label={label} title={label}>
  ×
</button>

<style>
  .close {
    display: inline-grid;
    place-items: center;
    min-width: var(--target);
    min-height: var(--target);
    padding: 0;
    border: 0;
    border-radius: var(--radius-md);
    background: none;
    color: var(--muted);
    font: inherit;
    font-size: var(--type-lg);
    line-height: 1;
    cursor: pointer;
  }
  .close:hover {
    background: var(--hover);
    color: var(--text);
  }
</style>
