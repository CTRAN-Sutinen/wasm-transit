<script lang="ts">
  import PlaceSearch from "../../system/renderers/PlaceSearch.svelte";
  import Button from "../../system/primitives/Button.svelte";
  import Choice from "../../system/primitives/Choice.svelte";
  import Choices from "../../system/primitives/Choices.svelte";
  import Field from "../../system/primitives/Field.svelte";

  type Layout = "center" | "route" | "routes";
  type Place = { id: string; name: string };

  let {
    layout,
    found,
    limit,
    off,
    current,
    ontype,
    onlayout,
    onpick,
    onclose,
  }: {
    layout: Layout;
    found: { text: string; places: Place[] } | null;
    limit: number;
    off: boolean;
    current: Place | null;
    ontype: (text: string) => void;
    onlayout: (layout: Layout) => void;
    onpick: (place: Place) => void;
    onclose: () => void;
  } = $props();

  const LAYOUTS: { id: Layout; title: string; blurb: string }[] = [
    {
      id: "center",
      title: "Transit center",
      blurb: "Every bay's routes in one list, each time with its bay.",
    },
    {
      id: "route",
      title: "Single route",
      blurb: "One route, large — the stop most stops are.",
    },
    {
      id: "routes",
      title: "Several routes",
      blurb:
        "A street stop's two or three routes, each a band across the screen.",
    },
  ];
</script>

<section class="setup" data-testid="display-setup">
  <h1>Set up this display</h1>
  <Field group label="Layout">
    <Choices>
      {#each LAYOUTS as l (l.id)}
        <Choice
          title={l.title}
          detail={l.blurb}
          pressed={layout === l.id}
          onclick={() => onlayout(l.id)}
          data-testid="layout-{l.id}"
        />
      {/each}
    </Choices>
  </Field>
  <div class="stop">
    <PlaceSearch
      label="Stop"
      placeholder="Search a stop by name or number"
      value={current?.name ?? ""}
      {found}
      {limit}
      {off}
      {ontype}
      {onpick}
      onclose={() => {}}
    />
  </div>
  {#if current}
    <span class="back">
      <Button variant="primary" onclick={onclose}>Show {current.name}</Button>
    </span>
  {/if}
</section>

<style>
  .setup {
    max-width: 44rem;
    margin: 0 auto;
    padding: var(--space-4) var(--space-4);
    display: grid;
    gap: var(--space-4);
  }
  h1 {
    margin: 0;
    font-size: var(--type-xl);
  }
  .stop {
    display: grid;
  }
  .back {
    justify-self: start;
  }
</style>
