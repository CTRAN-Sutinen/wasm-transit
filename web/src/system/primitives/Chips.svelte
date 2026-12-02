<script lang="ts">
  import type { Snippet } from "svelte";

  /// A row of chips that answer one question (Chip inside).
  let { children, ...rest }: { children?: Snippet; [attr: string]: unknown } =
    $props();
</script>

<div {...rest} class="chips">{@render children?.()}</div>

<style>
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }
</style>
