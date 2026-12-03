// caps-run's front end: the arguments, discovery, the session listing, and
// replay. The header of tools/caps-run.mjs is its manual. A session runs on
// the engine core (session.ts).

import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Instance, OP_EVICT, OP_HELD, pinned } from "../../web/src/core/module.ts";
import { context as kindContext, findKind, trace as traceKind } from "../kind-trace.mjs";
import { steps as declaredSteps, type Declared } from "../../web/src/uis/declared.ts";
import { unknownFields } from "./fields.ts";
import { calls as journalCalls, readJournal, replay, unpackJournal, type Replayable } from "./journal.ts";
import {
  capabilityRecord,
  firstSentence,
  kernelOps,
  REGISTRY,
  registryPointer,
  ROOT,
  signature,
  warnIfStale,
} from "./registry.ts";
import { runSession, type SessionArgs, type Step } from "./session.ts";
import { shapeValue } from "./shape.ts";
import { isDocument, readSessionIndex, sessionDir, sessionsRoot } from "./store.ts";

function usage(): never {
  console.error(
    "usage: caps-run list | caps-run search <word>... | caps-run ui <id> [--input NAME=VALUE]... | caps-run tools <capability> [<op> [<kind>]] | caps-run kind [<tag>] | caps-run session [NAME] | " +
      "caps-run replay NAME|FILE.json [--single] [--module CAP=FILE]... [--show] | " +
      "caps-run <capability> [--session NAME] [--upstream URL|DIR] [--journal FILE.json|NAME]... [--full] [--print REF]... [--tz ZONE] [--cap ID] [--as NAME] [--load FILE]... [--op JSON|@FILE]... [--ask URL]... [--post URL REF]... [--timeout MS]",
  );
  process.exit(2);
}

function refuse(message: string): never {
  console.error(message);
  process.exit(2);
}

function parseArgs(argv: string[]): SessionArgs & { capability: string } {
  const out: SessionArgs & { capability: string | null } = {
    capability: null,
    steps: [],
    timeout: 10_000,
    session: null,
    full: false,
    prints: [],
    tz: null,
    upstream: null,
    journals: [],
  };
  let current: string | null = null;
  let pendingName: string | null = null;
  const step = (kind: Step["kind"], value: Step["value"]) => {
    if (current === null) usage();
    out.steps.push({ kind, value, capability: current, name: pendingName } as Step);
    pendingName = null;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--load") step("load", argv[++i] ?? usage());
    else if (arg === "--op") {
      const value = argv[++i] ?? usage();
      if (value.startsWith("{") || value.startsWith("@")) step("op", value);
      else {
        // `--op NAME field=string field:=json ...`, as HTTPie spells a
        // request.
        const request: Record<string, unknown> = { op: value };
        let m: RegExpExecArray | null;
        while (i + 1 < argv.length && (m = /^([A-Za-z_][A-Za-z0-9_]*)(:?=)(.*)$/s.exec(argv[i + 1]))) {
          i++;
          try {
            request[m[1]] = m[2] === "=" ? m[3] : JSON.parse(m[3]);
          } catch {
            refuse(`--op ${value}: ${m[1]}:= needs JSON; ${JSON.stringify(m[3])} is not (a string is ${m[1]}=…)`);
          }
        }
        step("op", JSON.stringify(request));
      }
    } else if (arg === "--ask") step("ask", argv[++i] ?? usage());
    else if (arg === "--post") step("post", { url: argv[++i] ?? usage(), ref: argv[++i] ?? usage() });
    else if (arg === "--cap") current = argv[++i] ?? usage();
    else if (arg === "--as") {
      const name = argv[++i] ?? usage();
      if (pendingName !== null) {
        refuse(`--as ${name}: the step before it is still unnamed by --as ${pendingName}; one --as names one step`);
      }
      pendingName = name;
    }
    else if (arg === "--timeout") out.timeout = Number(argv[++i]);
    else if (arg === "--full") out.full = true;
    else if (arg === "--print") out.prints.push(argv[++i] ?? usage());
    else if (arg === "--upstream") out.upstream = argv[++i] ?? usage();
    else if (arg === "--journal") out.journals.push(argv[++i] ?? usage());
    else if (arg === "--tz") {
      out.tz = argv[++i] ?? usage();
      try {
        new Intl.DateTimeFormat("en", { timeZone: out.tz });
      } catch {
        refuse(`--tz ${out.tz}: not a time zone the host knows (an IANA name, such as America/Los_Angeles)`);
      }
    } else if (arg === "--session") {
      out.session = argv[++i] ?? usage();
      if (!/^[A-Za-z0-9._-]+$/.test(out.session) || out.session.startsWith(".")) {
        refuse(`--session ${out.session}: a session name uses letters, digits, ".", "_", and "-", and does not start with "."`);
      }
    } else if (arg.startsWith("--")) usage();
    else if (out.capability === null) out.capability = current = arg;
    else usage();
  }
  if (pendingName !== null) {
    refuse(`--as ${pendingName}: --as names the step after it (--load, --op, --ask, or --post); put it before that step`);
  }
  if (!out.capability) usage();
  return out as SessionArgs & { capability: string };
}

// Each op request is checked against its capability's request fields
// before any module runs (fields.ts).
function checkFields(steps: Step[]): void {
  for (const step of steps) {
    if (step.kind !== "op") continue;
    let request: unknown;
    try {
      request = step.value.startsWith("@")
        ? JSON.parse(readFileSync(step.value.slice(1), "utf8"))
        : JSON.parse(step.value);
    } catch (e) {
      refuse(`--op ${step.value.slice(0, 80)}: not JSON (${e instanceof Error ? e.message : e})`);
    }
    const refusal = unknownFields(step.capability, request);
    if (refusal) refuse(`caps-run: ${refusal}`);
  }
}

// A page's journal replays on the bytes that the page ran.
function linkedAssemblies(): Map<string, string> {
  const caps = join(ROOT, "web", "public", "caps");
  const file = join(caps, "manifest.json");
  if (!existsSync(file)) return new Map();
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  return new Map(
    (manifest.assemblies ?? [])
      .filter((a: { capabilities: string[]; url: string }) => a.capabilities.length > 1 && existsSync(join(caps, "..", a.url)))
      .map((a: { hash: string; url: string }) => [a.hash, join(caps, "..", a.url)]),
  );
}

// The bytes are checked against the registry record's pin before anything
// runs. `file` replaces the registry's blob with a candidate module
// (replay --module) or a page's assembly, taken as it is.
async function replayable(capability: string, file: string | null = null): Promise<Replayable> {
  const record = capabilityRecord(capability);
  const bytes = readFileSync(file ?? join(REGISTRY, record.blob));
  const { module, hash } = await pinned(bytes, file ? null : record.hash, capability).catch((e) => {
    throw new Error(`registry integrity: ${e.message}`);
  });
  const instance = new Instance(module);
  return {
    module: hash,
    invokeRaw: (payload) => instance.json(payload),
    invokeBytes: (code, payload) => instance.bytes(code, payload),
  };
}

export async function main(argv: string[]): Promise<number> {
  // Discovery prints a line for each item, and names the command that
  // prints one item in full. --full prints the registry's JSON.
  const discoveryFull = argv.includes("--full");
  const discoveryArgs = argv.filter((a) => a !== "--full");
  if (argv[0] === "list") {
    await warnIfStale();
    const pointer = registryPointer();
    if (discoveryFull) {
      const kernel_ops = (pointer.kernel_ops ?? []).map(({ code, name, description }) => ({ code, name, description }));
      console.log(JSON.stringify({ ...pointer, kernel_ops }, null, 2));
      return 0;
    }
    const e = pointer.evidence ?? {};
    console.log(`registry: ${e.recipe ?? "?"}, ${e.profile ?? "?"}, from ${(e.source_commit ?? "?").slice(0, 9)}${e.dirty_tree ? " (dirty tree)" : ""}`);
    for (const { id } of pointer.capabilities) {
      const record = capabilityRecord(id);
      console.log(`${id.padEnd(12)} ${String(record.ops.length).padStart(2)} ops  ${firstSentence(record.purpose, 120)}`);
    }
    console.log("kernel ops: " + (pointer.kernel_ops ?? []).map((k) => `${k.name}=${k.code}`).join(", "));
    console.log("next: caps-run tools <capability>");
    return 0;
  }
  if (argv[0] === "tools") {
    await warnIfStale();
    const [, id, only, kindName] = discoveryArgs;
    const record = capabilityRecord(id ?? usage());
    const docOf = (op: string) => record.op_docs[op] ?? { description: null, example: null };
    const reads = new Set(record.documents ?? []);
    const kernel = kernelOps().filter((k) => k.kind && reads.has(k.kind));
    if (only !== undefined) {
      if (!record.ops.includes(only)) {
        console.error(`${record.id} has no op ${only}; its ops: ${record.ops.join(", ")}`);
        return 1;
      }
      const doc = docOf(only) as { description: string | null; example: { request: unknown } | null; kinds?: { kind: string; example: unknown }[] };
      if (kindName !== undefined) {
        const one = doc.kinds?.find((k) => k.kind === kindName);
        if (!one) {
          console.error(`${record.id} ${only} has no kind ${kindName}; its kinds: ${(doc.kinds ?? []).map((k) => k.kind).join(", ") || "none"}`);
          return 1;
        }
        console.log(JSON.stringify({ id: record.id, op: only, ...(discoveryFull ? one : { ...one, example: shapeValue(one.example, null, true) }) }, null, discoveryFull ? 2 : 0));
        return 0;
      }
      // A tagged vocabulary lists its kinds by name, and each kind's
      // example prints on its own.
      const shaped = discoveryFull
        ? doc
        : {
            ...doc,
            ...(doc.example ? { example: shapeValue(doc.example, null, true) } : {}),
            ...(doc.kinds ? { kinds: doc.kinds.map((k) => k.kind), next: `caps-run tools ${record.id} ${only} <kind>` } : {}),
          };
      console.log(JSON.stringify({ id: record.id, op: only, documents: record.documents ?? [], ...shaped }, null, discoveryFull ? 2 : 0));
      return 0;
    }
    if (discoveryFull) {
      const tools = Object.fromEntries(record.ops.map((op) => [op, docOf(op)]));
      const loads = Object.fromEntries(kernel.map((k) => [k.name, k]));
      console.log(JSON.stringify({ id: record.id, purpose: record.purpose, documents: record.documents ?? [], loads, tools }, null, 2));
      return 0;
    }
    console.log(`${record.id}: ${firstSentence(record.purpose)}`);
    console.log(`reads: ${(record.documents ?? []).join(", ") || "no documents"}`);
    if (kernel.length) console.log(`loads: ${kernel.map((k) => `${k.name}=${k.code}`).join(", ")}`);
    for (const op of record.ops) {
      const doc = docOf(op);
      const kinds = doc.kinds?.length ? ` [${doc.kinds.length} kinds]` : "";
      console.log(`  ${signature(record, op)}${kinds}  ${firstSentence(doc.description)}`);
    }
    console.log(`next: caps-run tools ${record.id} <op>`);
    return 0;
  }
  if (argv[0] === "search") {
    // Every op whose capability, name, or description holds every word.
    // A word in the op's name counts twice, and one in its first sentence
    // once.
    const words = discoveryArgs.slice(1).map((w) => w.toLowerCase());
    if (words.length === 0) usage();
    const hits: { rank: number; line: string }[] = [];
    for (const { id } of registryPointer().capabilities) {
      const record = capabilityRecord(id);
      for (const op of record.ops) {
        const sentence = firstSentence(record.op_docs[op]?.description);
        const all = `${id} ${op} ${record.op_docs[op]?.description ?? ""}`.toLowerCase();
        if (!words.every((w) => all.includes(w))) continue;
        const said = sentence.toLowerCase();
        const rank = words.reduce((n, w) => n + (op.includes(w) ? 2 : 0) + (said.includes(w) ? 1 : 0), 0);
        hits.push({ rank, line: `${id} ${signature(record, op)}  ${sentence}` });
      }
    }
    hits.sort((a, b) => b.rank - a.rank);
    const shown = discoveryFull ? hits : hits.slice(0, 15);
    for (const h of shown) console.log(h.line);
    if (shown.length < hits.length) console.log(`… ${hits.length - shown.length} more: add a word, or --full`);
    if (hits.length === 0) console.log("no op matches every word: try fewer words, or caps-run list");
    else console.log("next: caps-run tools <capability> <op>");
    return 0;
  }
  if (argv[0] === "kind") {
    const ctx = kindContext(ROOT);
    const tag = discoveryArgs[1];
    const kinds = tag === undefined ? ctx.table : [findKind(ctx.table, tag)];
    if (kinds[0] === undefined) {
      console.error(`the kind table names no kind ${tag}; its kinds: ${ctx.table.map((k: { tag: string; store_kind: string }) => k.tag || k.store_kind).join(", ")}`);
      return 1;
    }
    const traces = kinds.map((k: unknown) => traceKind(ctx, k));
    if (tag !== undefined) console.log(JSON.stringify(traces[0], null, discoveryFull ? 2 : 0));
    else if (discoveryFull) console.log(JSON.stringify(traces, null, 2));
    else {
      for (const t of traces) {
        const routes = (t.routes ?? []).map((r: { route: string }) => r.route).join(", ");
        console.log(`${(t.tag || "-").padEnd(16)} ${t.kind.padEnd(24)} write: ${t.write ?? "-"}${routes ? `  routes: ${routes}` : ""}${t.missing.length ? `  MISSING: ${t.missing.join("; ")}` : ""}`);
      }
      console.log("next: caps-run kind <tag>");
    }
    return traces.some((t: { missing: unknown[] }) => t.missing.length) ? 1 : 0;
  }
  if (argv[0] === "replay") {
    // NAME is a session in the store, or a page's journal file (FILE.json,
    // from the engine's journal). Each entry runs on the module it
    // recorded when the runner has those bytes (a capability's registry
    // blob, or a page's linked assembly in web/public/caps), else on the
    // capability's own module. --single runs every entry on the
    // capability's own module, which checks assembly independence.
    const name = argv[1] ?? usage();
    const candidates: Record<string, string> = {};
    let single = false;
    let show = false;
    for (let i = 2; i < argv.length; i++) {
      if (argv[i] === "--single") {
        single = true;
        continue;
      }
      if (argv[i] === "--show" || argv[i] === "--full") {
        show ||= argv[i] === "--show";
        continue;
      }
      const m = argv[i] === "--module" && /^([a-z_]+)=(.+)$/.exec(argv[i + 1] ?? "");
      if (!m) usage();
      candidates[m[1]] = m[2];
      i++;
    }
    let dir = sessionDir(name);
    if (name.endsWith(".json") && existsSync(name)) {
      dir = mkdtempSync(join(tmpdir(), "caps-run-replay-"));
      await unpackJournal(dir, JSON.parse(readFileSync(name, "utf8")));
    } else if (!existsSync(join(dir, "journal.jsonl"))) {
      console.error(`no journal in session ${name} (${dir})`);
      return 1;
    } else {
      await warnIfStale(name);
    }
    try {
      // --show lists what the journal asked, and runs nothing. Each request
      // is shaped as an answer is, so one can be asked again as an --op.
      if (show) {
        for (const call of journalCalls(dir)) {
          // A load's request is the document itself, and prints as one.
          const request = shapeValue(call.request, null, !isDocument(call.request));
          console.log(JSON.stringify(discoveryFull ? call : { ...call, request }));
        }
        return 0;
      }
      const ops = kernelOps();
      const kernelLoads = Object.fromEntries(ops.filter((k) => k.name.startsWith("load_")).map((k) => [k.name, k.code]));
      const assemblies = linkedAssemblies();
      const place = (cap: string, recorded: string) => {
        if (candidates[cap]) return { linked: false, open: () => replayable(cap, candidates[cap]) };
        const linked = !single && assemblies.get(recorded);
        if (linked) return { linked: true, open: () => replayable(cap, linked) };
        return { linked: false, open: () => replayable(cap) };
      };
      const report = await replay({ dir, kernelLoads, stateOps: { evict: OP_EVICT, held: OP_HELD }, place });
      console.log(JSON.stringify({ journal: name, ...report }, null, 2));
      return report.differ.length === 0 && report.cannot.length === 0 ? 0 : 1;
    } finally {
      if (dir !== sessionDir(name)) rmSync(dir, { recursive: true, force: true });
    }
  }
  if (argv[0] === "session") {
    const root = sessionsRoot();
    if (argv[1] === undefined) {
      const names = existsSync(root)
        ? readdirSync(root).filter((n) => existsSync(join(root, n, "index.json")) || existsSync(join(root, n, "journal.jsonl")))
        : [];
      const listing = (name: string) => ({ name, results: readSessionIndex(name).length, journal: readJournal(sessionDir(name)).length });
      console.log(JSON.stringify({ store: root, sessions: names.map(listing) }, null, 2));
      return 0;
    }
    const dir = sessionDir(argv[1]);
    if (!existsSync(join(dir, "index.json")) && !existsSync(join(dir, "journal.jsonl"))) {
      console.error(`no session ${argv[1]} in ${root}`);
      return 1;
    }
    console.log(JSON.stringify({ session: argv[1], dir, results: readSessionIndex(argv[1]), journal: readJournal(dir).length }, null, 2));
    return 0;
  }

  if (argv[0] === "ui") return ui(argv.slice(1));

  const { capability: _first, ...args } = parseArgs(argv);
  await warnIfStale(args.session);
  for (const capability of new Set(args.steps.map((s) => s.capability))) capabilityRecord(capability);
  checkFields(args.steps);
  const outcome = await runSession(args);
  for (const line of outcome.lines) console.log(line);
  // A step that answered an error fails the command, after every line.
  return outcome.failed ? 1 : 0;
}

// `caps-run ui <id> [--input NAME=VALUE]... [session flags]` runs a UI's
// declared answers (web/src/uis/<id>/ui.json, "answers") as a session, one
// step for each node, named by the node's id. A page's reference reads the
// same here. VALUE is JSON, a result reference (`$network`), or a string.
// A node whose input was not given is listed as skipped, with what it
// lacks.
async function ui(argv: string[]): Promise<number> {
  const id = argv[0] && !argv[0].startsWith("--") ? argv[0] : usage();
  const file = join(ROOT, "web", "src", "uis", id, "ui.json");
  if (!existsSync(file)) refuse(`caps-run ui: no UI ${id} (web/src/uis/<id>/ui.json); its UIs: ${readdirSync(join(ROOT, "web", "src", "uis"), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).join(", ")}`);
  const declared = JSON.parse(readFileSync(file, "utf8")).answers as Declared | undefined;
  if (!declared) refuse(`caps-run ui: ${id} declares no answers`);
  const given: Record<string, unknown> = {};
  const rest: string[] = [];
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] !== "--input") {
      rest.push(argv[i]);
      continue;
    }
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(argv[++i] ?? "");
    if (!m) refuse("caps-run ui: --input needs NAME=VALUE");
    if (!declared.inputs.includes(m[1])) refuse(`caps-run ui: ${id} has no input ${m[1]}; its inputs: ${declared.inputs.join(", ")}`);
    try {
      given[m[1]] = JSON.parse(m[2]);
    } catch {
      given[m[1]] = m[2];
    }
  }
  const plan = declaredSteps(declared, given);
  // The session flags parse as they do for a capability's session.
  const { capability: _unused, ...args } = parseArgs(["ui", ...rest]);
  // The loads and ops that the command names come first (a snapshot, for one,
  // loads in the command that uses it), then the declared nodes.
  args.steps = [
    ...args.steps,
    ...plan.steps.map((s) => ({ kind: "op", value: JSON.stringify(s.request), capability: s.capability, name: s.id }) as Step),
  ];
  await warnIfStale(args.session);
  for (const capability of new Set(args.steps.map((s) => s.capability))) capabilityRecord(capability);
  checkFields(args.steps);
  for (const s of plan.skipped) console.log(JSON.stringify({ skipped: s.id, lacks: s.missing }));
  const outcome = await runSession(args);
  for (const line of outcome.lines) console.log(line);
  return outcome.failed ? 1 : 0;
}
