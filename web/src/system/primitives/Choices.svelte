<script lang="ts">
  import type { Snippet } from "svelte";

  /// A choice among a few things to do (Choice inside), each with a line
  /// saying what it does.
  let { children, ...rest }: { children?: Snippet; [attr: string]: unknown } =
    $props();
</script>

<ul {...rest} class="choices" role="list">{@render children?.()}</ul>

<style>
  .choices {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
</style>
