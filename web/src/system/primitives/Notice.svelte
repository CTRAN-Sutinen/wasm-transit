<script lang="ts">
  import type { Snippet } from "svelte";

  /// A form's summary (neutral) or what the server refused (bad).
  let {
    tone = "neutral",
    children,
    ...rest
  }: {
    tone?: "neutral" | "bad";
    children?: Snippet;
    [attr: string]: unknown;
  } = $props();
</script>

<div {...rest} class="notice {tone}">{@render children?.()}</div>

<style>
  .notice {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-lg);
    margin: 0 0 var(--space-4);
  }
  .neutral {
    background: var(--hover);
  }
  .bad {
    background: var(--bad-soft);
    color: var(--bad);
  }
  .notice :global(p) {
    margin: 0.2rem 0;
  }
  .notice :global(ul) {
    margin: 0;
    padding-left: 1.1rem;
  }
</style>
