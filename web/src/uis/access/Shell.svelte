<script lang="ts">
  import Button from "../../system/primitives/Button.svelte";
  import FormSection from "../../system/primitives/FormSection.svelte";
  import Notice from "../../system/primitives/Notice.svelte";
  import Table from "../../system/primitives/Table.svelte";
  import Unavailable from "../../system/renderers/Unavailable.svelte";
  import RuleForm from "./RuleForm.svelte";
  import { issueWords, warningWords, list } from "./words";
  import {
    access,
    open,
    putRule,
    removeRule,
    retry,
    rules,
    save,
    startEmpty,
  } from "./host.svelte";
  import type { Rule } from "../../types/Rule";

  /// The rule the form edits: a name, "" for a new rule, or null for no form.
  let editing = $state<string | null>(null);
  const editedRule = $derived(
    editing ? (rules().find((r) => r.name === editing) ?? null) : null,
  );
</script>

<div class="screen" data-profile="workspace">
  <header>
    <h1>Access policy</h1>
    <span class="file muted">
      {access.file || "New policy"}{access.changed ? " · Unsaved changes" : ""}
    </span>
    <div class="actions">
      <Button onclick={startEmpty}>New policy</Button>
      <label class="btn-file">
        Open policy
        <input
          type="file"
          accept=".json,application/json"
          aria-label="Open policy"
          onchange={(e) => {
            const f = e.currentTarget.files?.[0];
            if (f) void open(f);
            e.currentTarget.value = "";
          }}
        />
      </label>
      <Button variant="primary" disabled={!access.document} onclick={save}>
        Save policy
      </Button>
    </div>
    <p role="status" class:alert={access.alert}>{access.status}</p>
  </header>

  <main>
    <section class="rules" aria-label="Rules">
      <FormSection title="Rules">
        {#if access.frames.Rules?.kind === "failed"}
          <Notice tone="bad">{access.frames.Rules.message}</Notice>
        {/if}
        {#if rules().length === 0}
          <p class="muted">No rules</p>
        {:else}
          <Table scroll={false}>
            <table>
              <thead>
                <tr><th>Name</th><th>Roles</th><th>Targets</th><th>Actions</th><th></th></tr>
              </thead>
              <tbody>
                {#each rules() as rule, i (i)}
                  <tr>
                    <td>{rule.name}</td>
                    <td>{list(rule.roles, "none")}</td>
                    <td>{list(rule.pointers, "all")}</td>
                    <td>{list(rule.actions, "all")}</td>
                    <td class="row-actions">
                      <Button size="sm" variant="quiet" onclick={() => (editing = rule.name)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="danger" onclick={() => removeRule(rule.name)}>
                        Remove
                      </Button>
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </Table>
        {/if}
        {#if editing === null}
          <div class="add"><Button onclick={() => (editing = "")}>Add rule</Button></div>
        {:else}
          {#key editing}
            <RuleForm
              rule={editedRule}
              oncancel={() => (editing = null)}
              onsave={async (r: Rule) => {
                await putRule(r, editedRule ? editedRule.name : null);
                editing = null;
              }}
            />
          {/key}
        {/if}
      </FormSection>
    </section>

    <aside>
      <FormSection title="Check">
        {#if access.frames.Checks}
          <Unavailable title="Check" state={access.frames.Checks} onretry={retry} />
        {:else}
          {#each access.issues as issue}
            <Notice tone="bad">{issueWords(issue)}</Notice>
          {/each}
          {#each access.warnings as warning}
            <Notice>{warningWords(warning)}</Notice>
          {/each}
          {#if access.issues.length === 0 && access.warnings.length === 0}
            <p class="muted">No issues</p>
          {/if}
        {/if}
      </FormSection>

      <FormSection title="Roles">
        {#if access.frames.Roles}
          <Unavailable title="Roles" state={access.frames.Roles} onretry={retry} />
        {:else if access.roles.length === 0}
          <p class="muted">No roles</p>
        {:else}
          <Table scroll={false}>
            <table>
              <thead><tr><th>Role</th><th>Permissions</th><th>Rules</th></tr></thead>
              <tbody>
                {#each access.roles as view (view.role)}
                  <tr>
                    <td>{view.role}</td>
                    <td>
                      {#each view.capabilities as cap}
                        <div>{cap.pointer}: {list(cap.actions, "all")}</div>
                      {/each}
                    </td>
                    <td>{list(view.rules, "")}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </Table>
        {/if}
      </FormSection>
    </aside>
  </main>
</div>

<style>
  .screen {
    padding: var(--space-4);
    max-width: 80rem;
    margin: 0 auto;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
  }
  h1 {
    margin: 0;
  }
  .actions {
    display: flex;
    gap: var(--space-2);
    margin-left: auto;
  }
  [role="status"] {
    flex-basis: 100%;
    margin: 0;
    min-height: 1.5em;
  }
  .alert {
    color: var(--bad);
  }
  main {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    gap: var(--space-4);
  }
  @media (max-width: 50rem) {
    main {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .row-actions {
    white-space: nowrap;
    text-align: right;
  }
  .add {
    margin-top: var(--space-3);
  }
  .btn-file {
    display: inline-flex;
    align-items: center;
    min-height: var(--target);
    padding: 0 var(--space-3);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    cursor: pointer;
  }
  .btn-file input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }
</style>
