<script lang="ts">
  import { routeColor } from "./rideFormat";

  /// A route's name on its color from the feed (hex, with or without #),
  /// lettered white (D-184); the accent when the feed has no color. It
  /// sizes in em, so it follows the text around it. With `onclick` it is
  /// a button.
  let {
    name,
    color = null,
    onclick,
    ...rest
  }: {
    name: string;
    color?: string | null;
    onclick?: (e: MouseEvent) => void;
    [attr: string]: unknown;
  } = $props();

  const fill = $derived(routeColor(color));
</script>

<svelte:element
  this={onclick ? "button" : "span"}
  {...rest}
  type={onclick ? "button" : undefined}
  class="route-badge"
  class:button={!!onclick}
  style:--route={fill}
  style:--route-text={fill ? "#fff" : null}
  {onclick}
>
  {name}
</svelte:element>

<style>
  .route-badge {
    display: inline-grid;
    place-items: center;
    min-width: 2.6em;
    min-height: 1.8em;
    padding: 0 0.4em;
    border: 0;
    border-radius: var(--radius-md);
    background: var(--route, var(--accent));
    color: var(--route-text, var(--on-accent));
    font: inherit;
    font-weight: 700;
    white-space: nowrap;
  }
  .button {
    cursor: pointer;
  }
</style>
