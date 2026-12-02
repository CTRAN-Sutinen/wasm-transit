// A generated UI's `ui.json` lists every op its host asks
// (docs/architecture/generated-uis.md). gen-assemblies links the UI's
// assembly from that list. A host that asks an op of a capability that the
// list does not name gets no module, and its frame turns off at runtime
// with no error. This gate finds that at test time. It checks that:
//
// - Every `ask("cap", "op", …)` in the host names an op that `ui.json`
//   lists, or that its declared `answers` name (those link on their own,
//   so `ops` never lists one, and the declaration must hold together:
//   web/src/uis/declared.ts `problems`), unless the op is a kernel op (every module answers those).
//   The list is `ops` (linked into the UI's assembly) and
//   `fetched_ops`: the ops of a capability the page fetches alone, only
//   when the deployment serves it. gen-assemblies does not link those.
// - Every capability the host names in `available`, `load`, or
//   `together` has at least one op in either list.
// - Every `ask(` in the host names its capability and op as string
//   literals, so this check can read it.
//
// Run as a script, it checks each web/src/uis/<id>/ against the registry's
// kernel ops.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { problems as declaredProblems } from "../web/src/uis/declared.ts";

const ASK = /(?<![\w.$])ask\(/g;
const LITERAL_ASK = /^ask\(\s*"([a-z_]+)"\s*,\s*"([a-z_]+)"/;
const CAP_CALL = /(?<![\w.$])(available|load|together)\(([^)]*)\)/g;
// A write's local check asks the intent's cap and op (`ask(intent.cap,
// intent.op, ...)`), so the gate checks the op that `intent("cap", "op",
// ...)` spells.
const SHARED_ASK = /^ask\(\s*intent\.cap\s*,\s*intent\.op\b/;
const INTENT = /(?<![\w.$])intent\(\s*"([a-z_]+)"\s*,\s*"([a-z_]+)"/g;

export function checkUi({ id, source, ops, fetchedOps = [], kernelOps, answers }) {
  const declaredOps = (answers?.nodes ?? []).map((n) => n.op).filter(Boolean);
  const listed = new Set([...ops, ...declaredOps, ...fetchedOps]);
  const linked = new Set([...ops, ...declaredOps, ...fetchedOps].map((o) => o.split(".")[0]));
  const kernel = new Set(kernelOps);
  const problems = [];
  if (answers) {
    for (const p of declaredProblems(answers)) problems.push(`${id}: ${p}`);
    for (const op of ops) {
      if (declaredOps.includes(op)) {
        problems.push(`${id}: ops lists ${op}, which answers declares; the declaration links it`);
      }
    }
  }
  for (const match of source.matchAll(ASK)) {
    const call = source.slice(match.index, match.index + 200);
    if (SHARED_ASK.test(call)) continue;
    const literal = LITERAL_ASK.exec(call);
    const line = source.slice(0, match.index).split("\n").length;
    if (!literal) {
      problems.push(`${id}: line ${line} asks with a capability or op that is not a string literal`);
      continue;
    }
    const [, cap, op] = literal;
    if (!kernel.has(op) && !listed.has(`${cap}.${op}`)) {
      problems.push(`${id}: line ${line} asks ${cap}.${op}, which ui.json's ops do not list`);
    }
  }
  for (const match of source.matchAll(INTENT)) {
    const line = source.slice(0, match.index).split("\n").length;
    const [, cap, op] = match;
    if (!kernel.has(op) && !listed.has(`${cap}.${op}`)) {
      problems.push(`${id}: line ${line} writes ${cap}.${op}, which ui.json's ops do not list`);
    }
  }
  for (const match of source.matchAll(CAP_CALL)) {
    const line = source.slice(0, match.index).split("\n").length;
    for (const [, cap] of match[2].matchAll(/"([a-z_]+)"/g)) {
      if (!linked.has(cap)) {
        problems.push(`${id}: line ${line} names capability ${cap}, and ui.json lists none of its ops`);
      }
    }
  }
  return problems;
}

// A host's source includes the shared authoring path when the host imports it,
// so an op that the path asks is still checked against this UI's ops.
function hostSource(dir, uis) {
  const own = readdirSync(dir)
    .filter((f) => f.endsWith(".ts"))
    .sort()
    .map((f) => readFileSync(join(dir, f), "utf8"));
  const shared = own.some((t) => t.includes('from "../authoring.svelte"'))
    ? [readFileSync(join(uis, "authoring.svelte.ts"), "utf8")]
    : [];
  return [...own, ...shared].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const registry = JSON.parse(readFileSync(join(root, "registry", "registry.json"), "utf8"));
  const kernelOps = (registry.kernel_ops ?? []).map((k) => k.name);
  if (kernelOps.length === 0) {
    console.error("UI OPS: the registry lists no kernel ops; run `just caps` first");
    process.exit(1);
  }
  const uis = join(root, "web", "src", "uis");
  const problems = [];
  for (const entry of readdirSync(uis, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = join(uis, entry.name);
    const descriptor = join(dir, "ui.json");
    if (!existsSync(descriptor)) continue;
    const { ops = [], fetched_ops: fetchedOps = [], answers } = JSON.parse(readFileSync(descriptor, "utf8"));
    problems.push(...checkUi({ id: entry.name, source: hostSource(dir, uis), ops, fetchedOps, kernelOps, answers }));
  }
  if (problems.length) {
    for (const p of problems) console.error(`UI OPS FAIL: ${p}`);
    process.exit(1);
  }
}
