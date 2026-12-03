// Only this file of the UI calls the bus. The policy is the page's one
// document, replaced whole by each op's answer. The checks and the roles
// are the declared answers over it.

import { assemble, ask } from "../../engine";
import {
  declaredGraph,
  messageOf,
  pageActions,
  type Declared,
  type FrameState,
  type InputState,
} from "../kit";
import descriptor from "./ui.json";
import type { Policy } from "../../types/Policy";
import type { PolicyIssue } from "../../types/PolicyIssue";
import type { PolicyWarning } from "../../types/PolicyWarning";
import type { RoleView } from "../../types/RoleView";
import type { Rule } from "../../types/Rule";

assemble("access");

const EMPTY: Policy = { kind: "policy", schema_version: 1, rules: [] };

export const access = $state({
  status: "",
  alert: false,
  busy: false,
  frames: {} as Record<string, FrameState>,
  inputs: {} as Record<string, InputState>,
  /// The opened file's name; "" for a policy started here.
  file: "",
  changed: false,
  issues: [] as PolicyIssue[],
  warnings: [] as PolicyWarning[],
  /// The canonical bytes that validate answers when the policy has no issue.
  document: null as string | null,
  roles: [] as RoleView[],
});

let policy = $state.raw<Policy>(EMPTY);

export function rules(): Rule[] {
  return policy.rules;
}

const { say, act } = pageActions(access);

const request = declaredGraph(
  descriptor.answers as unknown as Declared,
  {},
  { policy: () => policy },
  access.frames,
  (e) => say(`Something went wrong: ${messageOf(e)}`, true),
  access.inputs,
  access,
);

function adopt(next: Policy, changed: boolean): void {
  policy = next;
  access.changed = changed;
  void request("policy");
}

export function boot(): void {
  adopt(EMPTY, false);
}

export function startEmpty(): void {
  access.file = "";
  say("");
  adopt(EMPTY, false);
}

export async function open(file: File): Promise<void> {
  let read: Policy;
  try {
    read = JSON.parse(await file.text());
  } catch (e) {
    say(`${file.name}: invalid JSON (${messageOf(e)})`, true);
    return;
  }
  access.file = file.name;
  say(`Opened ${file.name}`);
  adopt(read, false);
}

/// `was` is the name of the rule that the form edits; null adds a rule.
export async function putRule(rule: Rule, was: string | null): Promise<void> {
  await act("Rules", () => {}, async () => {
    const a = await ask("authz", "put_rule", {
      policy,
      rule,
      ...(was === null ? {} : { was }),
    });
    say(`${was === null ? "Rule added" : "Rule saved"}: ${rule.name.trim()}`);
    adopt(a.policy, true);
  });
}

export async function removeRule(name: string): Promise<void> {
  await act("Rules", () => {}, async () => {
    const a = await ask("authz", "remove_rule", { policy, name });
    say(`Rule removed: ${name}`);
    adopt(a.policy, true);
  });
}

/// Saves the bytes that the check answered, so a saved policy is one the
/// server's own check stores unchanged.
export function save(): void {
  if (!access.document) return;
  const url = URL.createObjectURL(
    new Blob([access.document], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = access.file || "policy.json";
  a.click();
  URL.revokeObjectURL(url);
  access.changed = false;
  say(`Saved ${a.download}`);
}

export function retry(): void {
  void request.retry();
}
