# authz

Authorization: may this identity perform this action on this pointer?

Authentication belongs to the identity provider. The host verifies the JWT and reads the roles claim at the configured path. The verification rules are:

- the key comes from a JWKS or a pinned key;
- only RS256 and ES256 are accepted;
- `iss`, `aud`, and `exp` are checked.

This module owns only the decisions. `authorize` evaluates the policy document that the host passes on each call. The policy is the store's policy pointer. It is seeded from the `-policy` source at first boot, and it changes by audited CAS commits.

`authorize` answers fail-closed. No policy, no subject, or no matching rule is a deny, never an allow. The verdict never depends on rule order.

`effective` projects the policy onto one identity: the caller's roles and merged capabilities. It never shows other roles or rules. This is all that a client may learn (`GET /permissions`). The policy blob itself is never served to clients.

transit-authz is the domain library. The module is stateless, like cap-plans.

Assemble this capability for any server whose writes must be role-gated.

## authorize

The one question: `{identity: {sub, roles}, action: "read"|"write"|"audit"|"admin", pointer, class?, policy}` gives `{decision: {allow, matched_rule, reason}}`.

A rule matches when both of these are true:

- The identity holds one of the rule's roles.
- The rule's pointers and actions match. `"*"` or empty means all. Empty roles means never.

`admin` on `policy` reads the whole policy. `"*"` grants it, and no other action implies it.

A rule's pointer is a write rule's name (`stops`), or one change class of it (`stops/survey`). A class target grants only a write of that class, and a bare name grants every class. With `class`, the question is a write of that class. Without it, a write is allowed when a rule grants any class of the pointer. No write path sorts its writes into classes yet (`docs/units/storage-model.md`, "Permissions per change").

The default policy shape is public read and authenticated write on the operator documents. The pointer log also needs read. It shows writer identities only with an audit rule.

## effective

The policy as it applies to this identity: `{identity, policy}` gives `{roles, capabilities: [{pointer, actions}]}`.

Matching rules are merged per pointer and sorted. Wildcards stay symbolic.

This is the client's view (`GET /permissions`). It contains nothing about other users or roles.

## validate

What a policy write must pass. The sync server asks this before it commits `POST /pointers/policy`.

- `issues` makes the policy wrong, and refuses the write: an action other than `read`, `write`, `audit`, `admin`, or `*` (`unknown_action`); a rule with a blank name (`unnamed_rule`, by its place); two rules with one name (`duplicate_rule_name`); a target with an empty part or more than one `/` (`bad_target`); a class target on a rule whose actions are not exactly `write` (`class_takes_write_only`).
- `warnings` are consequences a person should see, and never refuse: a policy that grants no role a write on the policy (`no_policy_writer`), which nobody could change again but by a new seed; one that grants no role `admin` on the policy (`no_policy_admin`), which nobody could read to change; with `targets` (each write rule the deployment asks about, and its classes; a pointer that ends in `*` is a pattern), each target the deployment does not hold (`unknown_target`). Without `targets`, no target is judged.
- With no issue, the answer is the canonical document and its `document_hash`. The server stores exactly these bytes.

A field the policy carries that this build does not know is kept, and named in `unknown_fields`. A policy in a newer version is refused, naming both versions.

## by_role

What may each role do? `{policy}` gives `{roles: [{role, rules, capabilities}]}`: every role that a rule names, in name order, with the names of the rules it holds and the projection of an identity that holds that role alone (`effective`). This is the policy's whole structure, so only a caller with `admin` on the policy sees it.

## put_rule

What is the policy with this rule? `{policy, rule, was?, targets?}` puts `rule` in place of the rule named `was` (absent: the rule of the same name), at its place, or adds it last. The rule's name and lists are trimmed, its lists sorted, and each name kept once. Nothing else changes. The answer is `{policy, issues, warnings}`, the policy checked as `validate` checks it.

## remove_rule

What is the policy without this rule? `{policy, name, targets?}` takes out the rule named `name`, and changes nothing else. The answer is `{policy, issues, warnings}`, as `put_rule` answers.
