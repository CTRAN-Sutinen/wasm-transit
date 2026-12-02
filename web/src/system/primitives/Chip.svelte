<script lang="ts">
  import type { HTMLButtonAttributes } from "svelte/elements";

  /// One answer in Chips. `clear` is the chip that empties the answer.
  let {
    pressed = false,
    clear = false,
    class: klass = "",
    children,
    ...rest
  }: HTMLButtonAttributes & { pressed?: boolean; clear?: boolean } = $props();
</script>

<button
  {...rest}
  type="button"
  class="chip {klass}"
  class:clear
  aria-pressed={pressed}
>
  {@render children?.()}
</button>

<style>
  .chip {
    min-height: var(--target);
    padding: 0 var(--space-3);
    border: 1px solid var(--line-strong);
    border-radius: 999px;
    background: transparent;
    color: var(--text);
    font: inherit;
    font-size: var(--type-md);
    cursor: pointer;
  }
  .chip:hover {
    background: var(--hover);
  }
  .chip[aria-pressed="true"] {
    background: var(--accent-soft);
    border-color: var(--accent);
    font-weight: 600;
  }
  .clear {
    color: var(--muted);
    border-style: dashed;
  }
</style>
