<script lang="ts">
  import type { HTMLButtonAttributes } from "svelte/elements";

  let {
    title,
    detail = "",
    pressed = undefined,
    ...rest
  }: HTMLButtonAttributes & {
    title: string;
    detail?: string;
    pressed?: boolean;
  } = $props();
</script>

<li>
  <button {...rest} type="button" class="choice" aria-pressed={pressed}>
    <strong>{title}</strong>{#if detail}<span>{detail}</span>{/if}
  </button>
</li>

<style>
  .choice {
    width: 100%;
    min-height: var(--target);
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-lg);
    background: transparent;
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .choice:hover {
    background: var(--hover);
  }
  .choice[aria-pressed="true"] {
    background: var(--accent-soft);
    border-color: var(--accent);
  }
  strong {
    font-size: var(--type-md);
  }
  span {
    color: var(--muted);
    font-size: var(--type-sm);
  }
</style>
