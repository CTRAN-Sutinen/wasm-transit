<script lang="ts">
  import Button from "../../system/primitives/Button.svelte";
  import Field from "../../system/primitives/Field.svelte";

  let {
    name,
    longName,
    onrename,
    onretire,
  }: {
    name: string;
    longName: string;
    onrename: (name: string, longName: string) => void;
    onretire: () => void;
  } = $props();

  let nameIn = $state("");
  let longIn = $state("");

  $effect(() => {
    nameIn = name;
    longIn = longName;
  });

  function retire(): void {
    if (confirm(`Retire route ${name}? Its trips, patterns, and blocks' trips go from this plan.`))
      onretire();
  }
</script>

<form
  class="route-edit"
  data-testid="route-edit"
  onsubmit={(e) => {
    e.preventDefault();
    if (nameIn.trim()) onrename(nameIn.trim(), longIn.trim());
  }}
>
  <div class="fields">
    <Field label="Name">
      <input bind:value={nameIn} />
    </Field>
    <Field label="Long name">
      <input bind:value={longIn} />
    </Field>
  </div>
  <span class="act">
    <Button
      type="submit"
      variant="primary"
      size="sm"
      data-testid="route-rename"
      disabled={!nameIn.trim()}
    >
      Rename
    </Button>
    <Button variant="danger" size="sm" data-testid="route-retire" onclick={retire}>
      Retire route
    </Button>
  </span>
</form>

<style>
  .route-edit {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    align-items: flex-end;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--line);
    border-radius: var(--radius-lg);
    background: var(--surface);
  }
  .fields {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
  }
  .fields :global(.field) {
    margin: 0;
  }
  .act {
    display: flex;
    gap: 0.5rem;
  }
</style>
