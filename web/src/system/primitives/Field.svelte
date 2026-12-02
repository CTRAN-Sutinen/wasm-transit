<script lang="ts">
  import type { Snippet } from "svelte";

  /// One question of a form: its words above its control, a hint, the
  /// last recorded answer under it, and an error. `group` makes it a
  /// fieldset, for a row of chips or several controls.
  let {
    label,
    hint = "",
    was = "",
    changed = false,
    error = "",
    group = false,
    children,
    ...rest
  }: {
    label: string | Snippet;
    hint?: string;
    was?: string;
    changed?: boolean;
    error?: string;
    group?: boolean;
    children?: Snippet;
    [attr: string]: unknown;
  } = $props();
</script>

{#snippet words()}
  {#if typeof label === "string"}{label}{:else}{@render label()}{/if}
{/snippet}

<svelte:element this={group ? "fieldset" : "label"} {...rest} class="field">
  {#if group}<legend class="label">{@render words()}</legend>{:else}<span
      class="label"
    >
      {@render words()}
    </span>{/if}
  {#if hint}<p class="hint">{hint}</p>{/if}
  {@render children?.()}
  {#if was}<p class="was" class:changed>{was}</p>{/if}
  {#if error}<p class="error">{error}</p>{/if}
</svelte:element>

<style>
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0 0 var(--space-4);
    min-width: 0;
    border: 0;
    padding: 0;
  }
  .label {
    font-weight: 600;
    font-size: var(--type-md);
    padding: 0;
  }
  .hint,
  .was {
    color: var(--muted);
    font-size: var(--type-sm);
    margin: 0;
  }
  .was.changed {
    color: var(--warn);
  }
  .error {
    color: var(--bad);
    font-size: var(--type-sm);
    margin: 0;
  }
  .field
    :global(
      :is(
        input:not([type="checkbox"]):not([type="radio"]):not([type="file"]),
        select,
        textarea
      )
    ) {
    font: inherit;
    font-size: var(--type-md);
    min-height: var(--target);
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    width: 100%;
    min-width: 0;
    max-width: 26rem;
  }
  .field :global(textarea) {
    min-height: 4.5rem;
    resize: vertical;
    max-width: none;
  }
  .field :global(:is(input, select, textarea):focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 0;
  }
</style>
