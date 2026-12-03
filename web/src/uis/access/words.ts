// The check's answers as labels. Formatting only.

import type { PolicyIssue } from "../../types/PolicyIssue";
import type { PolicyWarning } from "../../types/PolicyWarning";

export function list(names: string[], none: string): string {
  return names.length ? names.join(", ") : none;
}

export function issueWords(i: PolicyIssue): string {
  switch (i.kind) {
    case "unknown_action":
      return `${i.rule}: unknown action ${i.action}`;
    case "unnamed_rule":
      return `Rule ${i.index + 1}: no name`;
    case "duplicate_rule_name":
      return `Duplicate rule name: ${i.name}`;
    case "bad_target":
      return `${i.rule}: invalid target ${i.target}`;
    case "class_takes_write_only":
      return `${i.rule}: ${i.target} allows Write only`;
  }
}

export function warningWords(w: PolicyWarning): string {
  switch (w.kind) {
    case "no_policy_writer":
      return "No role can write the policy";
    case "no_policy_admin":
      return "No role can administer the policy";
    case "unknown_target":
      return `${w.rule}: unknown target ${w.target}`;
  }
}
