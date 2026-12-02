<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    tone = "neutral",
    children,
    ...rest
  }: {
    tone?: "neutral" | "ok" | "warn" | "bad" | "info" | "accent";
    children?: Snippet;
    [attr: string]: unknown;
  } = $props();
</script>

<span {...rest} class="badge {tone}">{@render children?.()}</span>

<style>
  .badge {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0 var(--space-2);
    border-radius: 999px;
    font-size: var(--type-sm);
    font-weight: 600;
    white-space: nowrap;
  }
  .neutral {
    background: var(--hover);
    color: var(--muted);
  }
  .ok {
    background: var(--ok-soft);
    color: var(--ok);
  }
  .warn {
    background: var(--warn-soft);
    color: var(--warn);
  }
  .bad {
    background: var(--bad-soft);
    color: var(--bad);
  }
  .info {
    background: var(--info-soft);
    color: var(--info);
  }
  .accent {
    background: var(--accent-soft);
    color: var(--accent);
  }
</style>
