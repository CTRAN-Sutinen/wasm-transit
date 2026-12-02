<script lang="ts">
  import type { Snippet } from "svelte";

  /// A table whose header is pinned and opaque, its rows at the
  /// profile's row height. It scrolls in its own box; with
  /// `scroll={false}` the panel around it scrolls, and the header pins to
  /// that. The <table> is the child; a cell with class `num` holds a
  /// number, right-aligned.
  let {
    scroll = true,
    children,
    ...rest
  }: {
    scroll?: boolean;
    children?: Snippet;
    [attr: string]: unknown;
  } = $props();
</script>

<div {...rest} class="table" class:own={scroll}>{@render children?.()}</div>

<style>
  .table {
    min-width: 0;
  }
  .own {
    overflow: auto;
  }
  .table :global(table) {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    font-size: var(--type-sm);
  }
  .table :global(th) {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--surface-2);
    color: var(--muted);
    font-weight: 600;
    text-align: left;
    white-space: nowrap;
    padding: var(--space-1) var(--space-2);
    border-bottom: 1px solid var(--line-strong);
  }
  .table :global(td) {
    height: var(--row);
    padding: 0 var(--space-2);
    border-bottom: 1px solid var(--line);
  }
  .table :global(:is(th, td).num) {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .table :global(tbody tr:hover td) {
    background: var(--hover);
  }
</style>
