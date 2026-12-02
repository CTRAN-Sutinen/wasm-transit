// The generated UIs (docs/architecture/generated-uis.md): each
// web/src/uis/<id>/ carries its descriptor, its page, and its e2e spec,
// and owns its host layer. Nothing reaches into another UI's directory.
// The shared system (web/src/system, docs/architecture/web.md, "The UI
// system") imports only downward: nothing in it imports a UI, a
// primitive knows no answer type and no layer above it, and renderers
// and the frame do not import each other. A profile that a descriptor or
// a shell names is one that src/system/profiles.css defines.
// gates.test.mjs is the broken fixture.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { files, matching, report } from "../../tools/gates/files.mjs";

const FIELDS = ["id", "title", "profile", "summary", "questions", "components"];

export function uis(root) {
  const problems = [];
  const profilesCss = join(root, "web/src/system/profiles.css");
  const profiles = new Set(
    existsSync(profilesCss)
      ? [
          ...readFileSync(profilesCss, "utf8").matchAll(
            /\[data-profile="([a-z-]+)"\]/g,
          ),
        ].map((m) => m[1])
      : [],
  );
  const dir = join(root, "web/src/uis");
  const ids = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => e.name)
    .sort();
  for (const id of ids) {
    for (const need of [
      `web/src/uis/${id}/ui.json`,
      `web/${id}.html`,
      `web/e2e/ui-${id}.spec.mjs`,
    ]) {
      if (!existsSync(join(root, need)))
        problems.push(`generated UI ${id} is missing ${need}`);
    }
    const descriptor = join(dir, id, "ui.json");
    if (!existsSync(descriptor)) continue;
    let j;
    try {
      j = JSON.parse(readFileSync(descriptor, "utf8"));
    } catch (e) {
      problems.push(`web/src/uis/${id}/ui.json: ${e.message}`);
      continue;
    }
    for (const k of FIELDS)
      if (j[k] === undefined)
        problems.push(`web/src/uis/${id}/ui.json: missing ${k}`);
    if (j.profile !== undefined && !profiles.has(j.profile))
      problems.push(
        `web/src/uis/${id}/ui.json: profile ${j.profile} is not one that web/src/system/profiles.css defines`,
      );
    if (j.id !== id)
      problems.push(
        `web/src/uis/${id}/ui.json: id ${j.id} is not its directory's`,
      );
  }
  const own = files(root, "web/src/uis").filter(
    (p) =>
      p.split("/").length === 5 && !p.split("/").some((s) => s.startsWith(".")),
  );
  for (const h of matching(root, own, /from "\.\.\/[a-z-]+\//)) {
    problems.push(
      `${h.path}:${h.line} imports another generated UI's files; each UI owns its host layer (src/uis/<id>/host.svelte.ts)`,
    );
  }
  const shells = files(root, "web/src/uis").filter((p) =>
    p.endsWith(".svelte"),
  );
  for (const path of shells)
    readFileSync(join(root, path), "utf8")
      .split("\n")
      .forEach((line, i) => {
        for (const m of line.matchAll(/data-profile="([a-z-]+)"/g))
          if (!profiles.has(m[1]))
            problems.push(
              `${path}:${i + 1} names profile ${m[1]}, which web/src/system/profiles.css does not define`,
            );
      });
  const system = files(root, "web/src/system").filter((p) =>
    /\.(svelte|ts)$/.test(p),
  );
  const LAYERS = [
    [
      /^web\/src\/system\//,
      /from "(\.\.\/)+uis\//,
      "imports a generated UI's files; take node values as props",
    ],
    [
      /^web\/src\/system\/primitives\//,
      /from "\.\.\/(renderers|frame)\/|from "(\.\.\/)+types\//,
      "is a primitive that imports a layer above it or an answer type; a primitive knows no domain",
    ],
    [
      /^web\/src\/system\/renderers\//,
      /from "\.\.\/frame\//,
      "is a renderer that imports the frame; a shell joins them",
    ],
    [
      /^web\/src\/system\/frame\//,
      /from "\.\.\/renderers\//,
      "is in the frame and imports a renderer; a shell joins them",
    ],
  ];
  for (const [where, pattern, why] of LAYERS)
    for (const h of matching(
      root,
      system.filter((p) => where.test(p)),
      pattern,
    ))
      problems.push(`${h.path}:${h.line} ${why}`);
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  process.exitCode = report("UI GATE FAIL (web/gates/uis.mjs)", uis(root));
}
