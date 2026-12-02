<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    title,
    children,
    ...rest
  }: { title: string; children?: Snippet; [attr: string]: unknown } = $props();
</script>

<section {...rest} class="section">
  <h3>{title}</h3>
  {@render children?.()}
</section>

<style>
  .section {
    margin: 0 0 var(--space-4);
  }
  h3 {
    font-size: var(--type-sm);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
    margin: 0 0 var(--space-2);
  }
</style>
