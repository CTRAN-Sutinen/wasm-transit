#!/usr/bin/env node
/// The code map: one offline HTML page that shows the repo in three
/// levels. The architecture puts each package in its layer, with its
/// dependencies. A package shows its files and their symbols, with
/// signatures. A symbol shows its callers, its calls, its tests, and its
/// source.
///
/// It reads carto's graph (.claude/skills/carto/SKILL.md) and each UI's
/// ui.json, and fills tools/code-map.html. Run `carto index` first.
///
///   node tools/code-map.mjs [out]     default out: .carto/dist/map.html
///
/// The callers are carto's call edges, so they are a lower bound. The
/// page says so beside each list.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const repo = path.resolve(import.meta.dirname, "..");
const graph = path.join(repo, ".carto/graph.db");
const out = path.resolve(process.argv[2] || path.join(repo, ".carto/dist/map.html"));
if (!fs.existsSync(graph)) {
  console.error("code-map: .carto/graph.db is missing. Run `carto index` at the repo root.");
  process.exit(1);
}
const db = new DatabaseSync(graph, { readOnly: true });
const q = (sql, ...a) => db.prepare(sql).all(...a);

const uiIds = fs.readdirSync(path.join(repo, "web/src/uis"))
  .filter((d) => fs.existsSync(path.join(repo, "web/src/uis", d, "ui.json")));

function group(id) {
  if (id.startsWith("ui:")) return "ui";
  if (id === "web") return "web";
  if (id === "server" || id.startsWith("server/")) return "server";
  if (id === "cap-abi") return "kernel";
  if (id.startsWith("cap-")) return "cap";
  if (id.startsWith("transit-")) return "lib";
  return "build";
}

// Each file belongs to one node: a UI's folder, the rest of web/, a package, or tools/.
function nodeOf(file, pkg) {
  const m = file.match(/^web\/src\/uis\/([^/]+)\//);
  if (m && uiIds.includes(m[1])) return `ui:${m[1]}`;
  if (pkg === "package:rustwasm-web") return "web";
  if (pkg) return pkg.replace(/^package:/, "");
  if (file.startsWith("tools/")) return "tools";
  return null;
}

const nodes = {};
const ensure = (id) => (nodes[id] ??= { id, group: group(id), lines: 0, files: 0, symbols: 0, tests: 0, changes: 0, hot: [], deps: new Set(), asks: {} });

const files = q("select id, path, package, doc from nodes where kind='file'");
const fileNode = {};
for (const f of files) {
  if (/(^|\/)(node_modules|bindings|dist|pkg)\//.test(f.path) || f.path.endsWith(".md")) continue;
  const n = nodeOf(f.path, f.package);
  if (!n) continue;
  const d = JSON.parse(f.doc);
  const node = ensure(n);
  fileNode[f.id] = n;
  node.files++;
  node.lines += d.loc || 0;
  const commits = d.churn?.commits || 0;
  node.changes += commits;
  node.hot.push({ path: f.path, lines: d.loc || 0, complexity: d.complexity || 0, commits, score: (d.complexity || 0) * commits });
}
for (const r of q("select kind, path from nodes where kind in ('symbol','test')")) {
  const n = fileNode[`file:${r.path}`];
  if (!n) continue;
  if (r.kind === "symbol") nodes[n].symbols++; else nodes[n].tests++;
}

// carto builds package edges from the manifests, so they are exact.
for (const e of q("select from_id, to_id from edges where type='imports' and from_id like 'package:%' and to_id like 'package:%'")) {
  const rename = (id) => (id === "rustwasm-web" ? "web" : id);
  const from = rename(e.from_id.slice(8)), to = rename(e.to_id.slice(8));
  if (from !== to && nodes[from] && nodes[to]) nodes[from].deps.add(to);
}

// A UI asks capabilities for ops by name, so carto has no edge for it. ui.json lists the ops.
const uiMeta = {};
for (const id of uiIds) {
  const j = JSON.parse(fs.readFileSync(path.join(repo, "web/src/uis", id, "ui.json"), "utf8"));
  uiMeta[id] = j;
  const node = ensure(`ui:${id}`);
  for (const op of [...(j.ops || []), ...(j.answers?.nodes || []).map((n) => n.op).filter(Boolean), ...(j.fetched_ops || [])]) {
    const [cap, name] = op.split(".");
    if (!nodes[`cap-${cap}`]) continue;
    (node.asks[`cap-${cap}`] ??= []).push(name);
    node.deps.add(`cap-${cap}`);
  }
  node.deps.add("web");
}

function firstSentences(text, max = 260) {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "));
  return end > 80 ? cut.slice(0, end + 1) : cut.replace(/\s\S*$/, "") + "…";
}
const read = (p) => { try { return fs.readFileSync(path.join(repo, p), "utf8"); } catch { return null; } };
function describe(n) {
  if (n.group === "ui") return firstSentences(uiMeta[n.id.slice(3)].summary || "");
  if (n.group === "cap") {
    const ops = read(`crates/${n.id}/OPS.md`);
    if (ops) return firstSentences(ops.split("\n\n").slice(1).find((p) => p && !p.startsWith("#")) || "");
  }
  if (n.id === "web") return "The Svelte 5 frontend shared by every UI: the engine (the one op caller), the bus worker that runs the modules, and the components.";
  if (n.id === "tools") return "The agent runner, the UI tools, the gates, and the docs site.";
  if (n.group === "server") {
    for (const f of fs.readdirSync(path.join(repo, n.id)).filter((f) => f.endsWith(".go") && !f.endsWith("_test.go"))) {
      const m = read(`${n.id}/${f}`).match(/^((?:\/\/.*\n)+)package /m);
      if (m && /^\/\/ Package /.test(m[1])) return firstSentences(m[1].replace(/^\/\/ ?/gm, ""));
    }
    return "";
  }
  const lib = read(`crates/${n.id}/src/lib.rs`);
  if (!lib) return "";
  const doc = lib.split("\n").filter((l) => l.startsWith("//!")).map((l) => l.replace(/^\/\/! ?/, "")).join("\n");
  return firstSentences(doc.split(/\n\s*\n/)[0].replace(/\[`([^`]+)`\]/g, "`$1`").replace(/^[\w-]+: /, ""));
}

const list = Object.values(nodes).filter((n) => n.files > 0 || n.group === "ui").map((n) => {
  n.hot.sort((a, b) => b.score - a.score);
  return {
    id: n.id,
    label: n.group === "ui" ? uiMeta[n.id.slice(3)].title : n.id === "web" ? "web shell" : n.id,
    group: n.group,
    path: n.group === "ui" ? `web/src/uis/${n.id.slice(3)}` : n.id === "web" ? "web/src" : n.group === "server" || n.id === "tools" ? n.id : `crates/${n.id}`,
    desc: describe(n),
    lines: n.lines, files: n.files, symbols: n.symbols, tests: n.tests, changes: n.changes,
    hot: n.hot.filter((h) => h.score > 0).slice(0, 6).map(({ score, ...h }) => h),
    deps: [...n.deps].filter((d) => nodes[d]).sort(),
    asks: n.asks,
  };
});
const meta = JSON.parse(q("select value from meta where key='repo'")[0].value);
const data = { root: repo, wsl: process.env.WSL_DISTRO_NAME || null, head: meta.head?.slice(0, 7), dirty: meta.dirty, built: new Date().toISOString().slice(0, 10), nodes: list };

// The symbol level. Rows are arrays to keep the page small; code-map.html reads them by position.
const nodeIndex = Object.fromEntries(list.map((n, i) => [n.id, i]));
const keptFiles = files.filter((f) => fileNode[f.id] && nodeIndex[fileNode[f.id]] != null);
const fileIdx = {};
const texts = [];
const fileRows = keptFiles.map((f, i) => {
  fileIdx[f.path] = i;
  const d = JSON.parse(f.doc);
  texts.push(read(f.path) ?? "");
  return [f.path, nodeIndex[fileNode[f.id]], d.loc || 0, d.churn?.commits || 0, d.complexity || 0, d.unresolved_sites || 0];
});
// carto's spans are byte offsets.
const lineStarts = texts.map((t) => {
  const buf = Buffer.from(t, "utf8"), starts = [0];
  for (let i = 0; i < buf.length; i++) if (buf[i] === 10) starts.push(i + 1);
  return starts;
});
const lineOf = (fi, byte) => {
  const s = lineStarts[fi];
  let lo = 0, hi = s.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s[m] <= byte) lo = m; else hi = m - 1; }
  return lo + 1;
};

const raw = q("select id, kind, doc from nodes where kind in ('symbol','test')").map((r) => ({ id: r.id, kind: r.kind, d: JSON.parse(r.doc) }))
  .filter((r) => fileIdx[r.d.path] != null && r.d.span);
// carto lists some locals as file-level symbols: destructuring patterns, and a
// TS, Svelte, or Go const or var declared inside a function body. Leave them out.
const fnSpans = {};
for (const r of raw) if (r.d.symbol_kind === "fn" || r.d.symbol_kind === "class") (fnSpans[r.d.path] ??= []).push(r.d.span);
const kept = raw.filter((r) => {
  if (/^[{[]/.test(r.d.label)) return false;
  if (["const", "var"].includes(r.d.symbol_kind) && ["typescript", "svelte", "go"].includes(r.d.language))
    return !(fnSpans[r.d.path] || []).some(([a, b]) => a < r.d.span[0] && r.d.span[1] <= b);
  return true;
});
const symIdx = {};
kept.forEach((r, i) => (symIdx[r.id] = i));
const syms = kept.map((r) => {
  const fi = fileIdx[r.d.path];
  return [r.d.label, r.kind === "test" ? "test" : r.d.symbol_kind || "fn", fi, lineOf(fi, r.d.span[0]), r.d.loc || 0, r.d.complexity || 0,
    symIdx[r.id.replace(/::[^:]+$/, "")] ?? -1, (r.d.signature || "").replace(/\s+/g, " ").slice(0, 240)];
});
// A call outside any function comes from its file. It gets one "(top level)" row.
const topOf = {};
const reasons = [];
const calls = [];
for (const e of q("select from_id, to_id, confidence, reason from edges where type='calls'")) {
  let from = symIdx[e.from_id];
  if (from == null && e.from_id.startsWith("file:")) {
    const p = e.from_id.slice(5);
    if (fileIdx[p] == null) continue;
    from = topOf[p] ??= syms.push(["(top level)", "top", fileIdx[p], 1, 0, 0, -1, ""]) - 1;
  }
  const to = symIdx[e.to_id];
  if (from == null || to == null) continue;
  let flag = 0;
  if (e.confidence !== "certain") {
    const why = e.reason || "inferred";
    flag = (reasons.includes(why) ? reasons.indexOf(why) : reasons.push(why) - 1) + 1;
  }
  calls.push(from, to, flag);
}

const gz = (o) => zlib.gzipSync(Buffer.from(JSON.stringify(o)), { level: 9 }).toString("base64");
const page = fs.readFileSync(path.join(repo, "tools/code-map.html"), "utf8")
  .replace("/*DATA*/", () => JSON.stringify(data).replace(/</g, "\\u003c"))
  .replace("/*DETAIL*/", () => gz({ files: fileRows, syms, calls, reasons }))
  .replace("/*SOURCES*/", () => gz(texts));
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, page);
console.log(`${path.relative(process.cwd(), out)}: ${list.length} packages, ${fileRows.length} files, ${syms.length} symbols, ${calls.length / 3} calls, ${data.head}${data.dirty ? " (dirty)" : ""}`);
