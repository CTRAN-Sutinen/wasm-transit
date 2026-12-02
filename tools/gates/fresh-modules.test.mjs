// The broken fixtures of tools/gates/fresh-modules.ts: no build, another
// tree, another profile, and no digest each refuse the run.

import { test } from "node:test";
import assert from "node:assert/strict";
import { staleness } from "./fresh-modules.ts";

const built = { profile: "wasm-fast", source_digest: "sha256:aa" };

test("modules built from the tree pass", () => {
  assert.equal(staleness(built, "sha256:aa", null), null);
  assert.equal(staleness({ ...built, profile: "release" }, "sha256:aa", "release"), null);
});

test("no build refuses, and names the build", () => {
  assert.match(staleness(null, "sha256:aa", null), /no modules are built: run `just build-fast`/);
  assert.match(staleness(null, "sha256:aa", "release"), /run `just build-release`/);
});

test("another tree refuses", () => {
  assert.match(staleness(built, "sha256:bb", null), /built from another tree: run `just build-fast`/);
});

test("another profile refuses", () => {
  assert.match(staleness(built, "sha256:aa", "release"), /are wasm-fast, and this run reads release: run `just build-release`/);
});

test("no digest refuses", () => {
  assert.match(staleness(built, null, null), /without git/);
  assert.match(staleness({ profile: "wasm-fast" }, "sha256:aa", null), /without git/);
});
