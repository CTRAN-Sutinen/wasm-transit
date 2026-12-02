<script lang="ts">
  import type { Snippet } from "svelte";
  import CloseButton from "./CloseButton.svelte";

  /// A modal dialog over the page (the native <dialog>: it traps focus,
  /// closes on Escape, and dims the page). A press on the backdrop closes
  /// it too.
  let {
    open,
    label,
    onclose,
    children,
    ...rest
  }: {
    open: boolean;
    label: string;
    onclose: () => void;
    children?: Snippet;
    [attr: string]: unknown;
  } = $props();

  let el: HTMLDialogElement;
  $effect(() => {
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  });
</script>

<dialog
  bind:this={el}
  class="dialog"
  aria-label={label}
  onclose={() => open && onclose()}
  onclick={(e) => e.target === el && onclose()}
  {...rest}
>
  <div class="head"><CloseButton label="Close" onclick={onclose} /></div>
  {@render children?.()}
</dialog>

<style>
  .dialog {
    width: min(32rem, 92vw);
    max-height: 85vh;
    padding: 0 var(--space-4) var(--space-4);
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--text);
  }
  .dialog::backdrop {
    background: rgb(0 0 0 / 0.45);
  }
  .head {
    display: flex;
    justify-content: flex-end;
    margin: var(--space-1) calc(-1 * var(--space-2)) 0 0;
  }
</style>
