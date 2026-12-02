// The registry that `just caps` publishes (docs/architecture/registry.md):
// registry.json, a record for each capability, and the module blobs.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256 } from "../../web/src/core/sha256.ts";
import type { Capability } from "../../web/src/types/cap_abi/Capability";
import type { CapManifest } from "../../web/src/types/cap_abi/CapManifest";
import type { KernelOp } from "../../web/src/types/cap_abi/KernelOp";
import { sessionDir } from "./store.ts";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const REGISTRY = join(ROOT, "registry");

export type Pointer = {
  kernel: number;
  capabilities: { id: string }[];
  kernel_ops?: KernelOp[];
  evidence?: {
    recipe?: string;
    profile?: string;
    source_commit?: string;
    source_digest?: string;
    dirty_tree?: boolean;
  };
  [field: string]: unknown;
};

export type CapRecord = Capability & { blob: string };

export function registryPointer(): Pointer {
  return JSON.parse(readFileSync(join(REGISTRY, "registry.json"), "utf8"));
}

export function capabilityRecord(id: string): CapRecord {
  return JSON.parse(
    readFileSync(join(REGISTRY, "capabilities", `${id}.json`), "utf8"),
  );
}

export function kernelOps(): KernelOp[] {
  return registryPointer().kernel_ops ?? [];
}

// A kind's load, by the kind.
export function kindLoads(): Record<string, KernelOp> {
  return Object.fromEntries(
    kernelOps()
      .filter((k) => k.kind)
      .map((k) => [k.kind as string, k]),
  );
}

export function opCode(prefix: string): number {
  if (/^\d+$/.test(prefix)) return Number(prefix);
  const loads = kindLoads();
  const load = loads[prefix];
  if (!load)
    throw new Error(
      `--load ${prefix}:FILE — no kernel load for a ${prefix} document (kinds: ${Object.keys(loads).join(", ")})`,
    );
  return load.code;
}

// The registry as the bus reads a manifest. A record's `blob` is its url.
export function registryManifest(): CapManifest {
  const pointer = registryPointer();
  return {
    ...(pointer as unknown as CapManifest),
    capabilities: pointer.capabilities.map(({ id }) => {
      const record = capabilityRecord(id);
      return { ...record, url: record.blob };
    }),
    assemblies: [],
  };
}

// The digest must match what gen-manifest records (`source_digest`, the
// same path list): every file that git sees among the modules' inputs,
// sha256 over "{path}\n{sha256 hex}\n" in path order. It is null without
// git.
const DIGEST_PATHS = [
  "crates",
  "Cargo.toml",
  "Cargo.lock",
  "rust-toolchain.toml",
  "server/capabilities.json",
  "web/src/uis/*/ui.json",
];

export async function sourceDigest(): Promise<string | null> {
  let listing: string;
  try {
    listing = execFileSync(
      "git",
      ["ls-files", "-co", "--exclude-standard", "-z", "--", ...DIGEST_PATHS],
      { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 },
    ).toString("utf8");
  } catch {
    return null;
  }
  const paths = [...new Set(listing.split("\0").filter(Boolean))].sort();
  const files = await Promise.all(
    paths.map(async (path) => {
      const file = join(ROOT, path);
      if (!existsSync(file)) return "";
      return `${path}\n${(await sha256(readFileSync(file))).slice(7)}\n`;
    }),
  );
  return sha256(files.join(""));
}

// A registry published from another tree runs other code than the tree
// holds, so the runner says so. In a session it says so once for each
// registry, because the session's directory remembers the digest.
export async function warnIfStale(session: string | null = null): Promise<void> {
  const published = registryPointer().evidence?.source_digest ?? null;
  const tree = await sourceDigest();
  if (!published || !tree || published === tree) return;
  if (session) {
    const marker = join(sessionDir(session), ".stale-warned");
    if (existsSync(marker) && readFileSync(marker, "utf8") === published) return;
    mkdirSync(sessionDir(session), { recursive: true });
    writeFileSync(marker, published);
  }
  console.error(
    `caps-run: the registry is STALE — published from source ${published.slice(0, 19)}…, ` +
      `the tree is ${tree.slice(0, 19)}…; \`just caps\` republishes it`,
  );
}

// An op as a call: its name and the fields of its example request.
export function signature(record: Capability, op: string): string {
  const fields = Object.keys(
    (record.op_docs[op]?.example?.request as Record<string, unknown>) ?? {},
  ).filter((f) => f !== "op");
  return `${op}(${fields.join(", ")})`;
}

export function firstSentence(text: string | null | undefined, limit = 300): string {
  const match = /^(.+?[.!?])(?=\s+[A-Z(`"]|$)/s.exec(text ?? "");
  const sentence = (match ? match[1] : (text ?? "")).replace(/\s+/g, " ").trim();
  return sentence.length > limit ? `${sentence.slice(0, limit - 1)}…` : sentence;
}
