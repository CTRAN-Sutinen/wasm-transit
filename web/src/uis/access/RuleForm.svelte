<script lang="ts">
  import { untrack } from "svelte";
  import Button from "../../system/primitives/Button.svelte";
  import Field from "../../system/primitives/Field.svelte";
  import type { Rule } from "../../types/Rule";

  /// One rule's fields. A list is typed with commas between its names.
  /// `rule` is null for a new rule.
  let {
    rule,
    onsave,
    oncancel,
  }: {
    rule: Rule | null;
    onsave: (rule: Rule) => void;
    oncancel: () => void;
  } = $props();

  const ACTIONS = [
    ["read", "Read"],
    ["write", "Write"],
    ["audit", "Audit"],
    ["admin", "Admin"],
    ["*", "All"],
  ] as const;

  const list = (text: string) => text.split(",").map((s) => s.trim()).filter(Boolean);

  // The form starts from the rule once; the shell keys it by the rule.
  const start = untrack(() => rule);
  let name = $state(start?.name ?? "");
  let roles = $state(start?.roles.join(", ") ?? "");
  let targets = $state(start?.pointers.join(", ") ?? "");
  let actions = $state<string[]>([...(start?.actions ?? [])]);

  function toggle(a: string, on: boolean) {
    actions = on ? [...actions, a] : actions.filter((x) => x !== a);
  }
</script>

<form
  class="rule-form"
  aria-label={rule ? `Edit rule ${rule.name}` : "New rule"}
  onsubmit={(e) => {
    e.preventDefault();
    onsave({ name, roles: list(roles), pointers: list(targets), actions });
  }}
>
  <Field label="Name">
    <input bind:value={name} required />
  </Field>
  <Field label="Roles" hint="Comma-separated">
    <input bind:value={roles} />
  </Field>
  <Field label="Targets" hint="Comma-separated. Empty: all">
    <input bind:value={targets} />
  </Field>
  <Field label="Actions" hint="None: all" group>
    {#each ACTIONS as [value, words]}
      <label class="action">
        <input
          type="checkbox"
          checked={actions.includes(value)}
          onchange={(e) => toggle(value, e.currentTarget.checked)}
        />
        {words}
      </label>
    {/each}
  </Field>
  <div class="buttons">
    <Button variant="primary" type="submit">{rule ? "Save rule" : "Add rule"}</Button>
    <Button variant="quiet" onclick={oncancel}>Cancel</Button>
  </div>
</form>

<style>
  .rule-form {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-lg);
  }
  input:not([type="checkbox"]) {
    width: 100%;
  }
  .action {
    display: flex;
    gap: var(--space-2);
    align-items: center;
  }
  .buttons {
    display: flex;
    gap: var(--space-2);
  }
</style>
