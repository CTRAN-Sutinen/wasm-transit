// THE MODULES ARE THE TREE'S: `just test`, `just e2e`, and `just qa` run
// the modules that the last build wrote, and build nothing. This refuses
// a run over modules built from another tree (the registry's source
// digest, tools/caps-run/registry.ts) or under another profile than the
// run reads, and names the build to run. fresh-modules.test.mjs is the
// broken fixture.
//
//   node tools/gates/fresh-modules.ts [release]

import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Pointer, REGISTRY, registryPointer, sourceDigest } from "../caps-run/registry.ts";

export function staleness(evidence: Pointer["evidence"] | null, tree: string | null, profile: string | null): string | null {
  const build = profile === "release" ? "just build-release" : "just build-fast";
  if (!evidence) return `no modules are built: run \`${build}\``;
  if (profile && evidence.profile !== profile) {
    return `the modules are ${evidence.profile ?? "of no recorded profile"}, and this run reads ${profile}: run \`${build}\``;
  }
  if (!tree || !evidence.source_digest) return "without git the modules cannot be checked against the tree";
  if (evidence.source_digest !== tree) return `the modules were built from another tree: run \`${build}\``;
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const evidence = existsSync(join(REGISTRY, "registry.json")) ? (registryPointer().evidence ?? {}) : null;
  const stale = staleness(evidence, await sourceDigest(), process.argv[2] ?? null);
  if (stale) {
    console.error(`STALE MODULES (tools/gates/fresh-modules.ts): ${stale}`);
    process.exitCode = 1;
  }
}
