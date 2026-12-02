<script lang="ts">
  import type { HTMLButtonAttributes } from "svelte/elements";

  let {
    variant = "secondary",
    size = "md",
    type = "button",
    class: klass = "",
    children,
    ...rest
  }: HTMLButtonAttributes & {
    variant?: "primary" | "secondary" | "quiet" | "danger" | "link";
    size?: "md" | "sm";
  } = $props();
</script>

<button {...rest} {type} class="btn {variant} {size} {klass}">
  {@render children?.()}
</button>

<style>
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    min-height: var(--target);
    padding: 0 var(--space-3);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: var(--type-md);
    font-weight: 600;
    cursor: pointer;
  }
  .btn:hover:not(:disabled) {
    background: var(--hover);
  }
  .btn:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .sm {
    font-size: var(--type-sm);
    padding: 0 var(--space-2);
  }
  .primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
  }
  .primary:hover:not(:disabled) {
    background: var(--accent-strong);
    border-color: var(--accent-strong);
  }
  .quiet {
    border-color: transparent;
    background: transparent;
    color: var(--muted);
  }
  .quiet:hover:not(:disabled) {
    color: var(--text);
  }
  .danger {
    border-color: var(--bad);
    color: var(--bad);
    background: transparent;
  }
  .danger:hover:not(:disabled) {
    background: var(--bad-soft);
  }
  .link {
    min-height: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    font-weight: 400;
    text-decoration: underline;
  }
  .link:hover:not(:disabled) {
    background: none;
    color: var(--accent-strong);
  }
</style>
