// Pins the declaration's runner (src/uis/declared.ts): a node is an op
// with plain references, and the page's runner and `caps-run ui` read one
// declaration the same way (docs/architecture/generated-uis.md).

import { test } from "node:test";
import assert from "node:assert/strict";
import { answers } from "./answers.ts";
import { nodes, problems, steps } from "./declared.ts";

const declared = {
  inputs: ["active", "group", "route", "view"],
  nodes: [
    {
      id: "groups",
      frame: "Groups",
      op: "analysis.service_groups",
      args: { network_hash: "$active" },
    },
    {
      id: "hourly",
      frame: "Day",
      needs: ["view"],
      op: "analysis.hourly_trips",
      args: { network_hash: "$active", date: "$group.day", limit: 5 },
    },
    {
      id: "timetable",
      frame: "Line",
      op: "directory.timetable",
      args: {
        network_hash: "$active",
        route_id: "$route",
        "direction?": "$groups.groups.0.id",
        "compare_hash?": "$compare",
      },
    },
    { id: "held", frame: "", needs: ["active"] },
  ],
};
declared.inputs.push("compare");

function run(values, answer = () => ({ groups: [{ id: "g1" }] })) {
  const asked = [];
  const cleared = [];
  const applied = [];
  const scope = {
    inputs: Object.fromEntries(
      Object.entries(values).map(([k, v]) => [k, () => v]),
    ),
    ask: async (cap, op, args) => {
      asked.push({ cap, op, args });
      return answer(cap, op, args);
    },
    clock: () => "2026-01-01",
  };
  const binds = Object.fromEntries(
    declared.nodes.map((d) => [
      d.id,
      {
        apply: (a) => applied.push([d.id, a]),
        clear: () => cleared.push(d.id),
        run: d.op ? undefined : async () => {},
      },
    ]),
  );
  const list = nodes(declared, binds, scope);
  const frames = {};
  const request = answers(list, {
    frames,
    onerror: (e) => assert.fail(e.message),
    available: async () => true,
  });
  return { asked, cleared, applied, request, list, frames };
}

test("a node asks its op with its literals and its resolved references", async () => {
  const r = run({ active: "doc", group: { day: "2026-02-03" } });
  await r.request("active");
  assert.deepEqual(r.asked[1], {
    cap: "analysis",
    op: "hourly_trips",
    args: { network_hash: "doc", date: "2026-02-03", limit: 5 },
  });
});

test("a node with a missing reference asks nothing and clears", async () => {
  const r = run({ active: "doc", group: null });
  await r.request("active");
  assert.deepEqual(
    r.asked.map((a) => a.op),
    ["service_groups"],
  );
  assert.ok(r.cleared.includes("hourly"));
  assert.ok(!r.cleared.includes("groups"));
});

test("an empty string is missing", async () => {
  const r = run({ active: "doc", group: { day: "" } });
  await r.request("active");
  assert.ok(r.cleared.includes("hourly"));
});

test("an optional argument is left out when missing, and kept when present", async () => {
  const some = run({ active: "doc", route: "r1", compare: "base" });
  await some.request("active");
  const t = some.asked.find((a) => a.op === "timetable");
  assert.deepEqual(t.args, {
    network_hash: "doc",
    route_id: "r1",
    direction: "g1",
    compare_hash: "base",
  });
  const none = run({ active: "doc", route: "r1" });
  await none.request("active");
  assert.deepEqual(
    Object.keys(none.asked.find((a) => a.op === "timetable").args),
    ["network_hash", "route_id", "direction"],
  );
});

test("a node's needs are its references and its own needs", () => {
  const { list } = run({});
  assert.deepEqual(list[1].needs, ["view", "active", "group"]);
  assert.deepEqual(list[2].needs, ["active", "route", "groups", "compare"]);
  assert.deepEqual(list[0].caps, ["analysis"]);
});

test("a reference to an answer reads the node's last answer", async () => {
  const r = run({ active: "doc", route: "r1" }, () => ({
    groups: [{ id: "later" }],
  }));
  await r.request("active");
  assert.equal(
    r.asked.find((a) => a.op === "timetable").args.direction,
    "later",
  );
});

test("an answer is applied, and a host node runs its own body", async () => {
  const r = run({ active: "doc" });
  await r.request("active");
  assert.deepEqual(r.applied[0], ["groups", { groups: [{ id: "g1" }] }]);
});

test("a reference to nothing declared is refused before any ask", () => {
  const bad = {
    inputs: ["a"],
    nodes: [{ id: "x", frame: "", op: "c.o", args: { v: "$b.c", w: "$later" } }],
  };
  assert.match(problems(bad).join(), /\$b\.c names no input/);
  assert.throws(() => nodes(bad, {}, { inputs: {}, ask: async () => 0, clock: () => 0 }));
  const late = {
    inputs: [],
    nodes: [
      { id: "x", frame: "", op: "c.o", args: { v: "$y" } },
      { id: "y", frame: "", op: "c.p" },
    ],
  };
  assert.equal(problems(late).length, 1);
});

test("the session steps equal the page's asks for the same inputs", async () => {
  const values = { active: "$net", route: "r1", group: { day: "2026-02-03" } };
  const compiled = steps(declared, values);
  assert.deepEqual(
    compiled.steps.map((s) => [s.id, s.request.op]),
    [
      ["groups", "service_groups"],
      ["hourly", "hourly_trips"],
      ["timetable", "timetable"],
    ],
  );
  assert.equal(compiled.steps[0].request.network_hash, "$net");
  assert.equal(compiled.steps[1].request.date, "2026-02-03");
  assert.equal(compiled.steps[2].request.direction, "$groups.groups.0.id");
  assert.ok(!("compare_hash" in compiled.steps[2].request));
  const page = run({ active: "$net", route: "r1", group: values.group });
  await page.request("active");
  assert.deepEqual(
    page.asked.map((a) => a.op),
    compiled.steps.map((s) => s.request.op),
  );
});

test("a node whose input was not given is skipped, and so are its dependents", () => {
  const chain = {
    inputs: ["a"],
    nodes: [
      { id: "x", frame: "", op: "c.o", args: { v: "$a" } },
      { id: "y", frame: "", op: "c.p", args: { v: "$x.field" } },
    ],
  };
  const out = steps(chain, {});
  assert.deepEqual(out.steps, []);
  assert.deepEqual(
    out.skipped.map((s) => s.id),
    ["x", "y"],
  );
});

test("a starved node runs its starved hook instead of its clear", async () => {
  const log = [];
  const d = {
    inputs: ["a"],
    nodes: [{ id: "x", frame: "F", op: "c.o", args: { v: "$a" } }],
  };
  const list = nodes(
    d,
    { x: { clear: () => log.push("clear"), starved: () => log.push("starved") } },
    { inputs: { a: () => null }, ask: async () => log.push("ask"), clock: () => 0 },
  );
  await list[0].run(() => {});
  assert.deepEqual(log, ["starved"]);
});

test("a node with no frame is silent where its capability did not assemble", async () => {
  const log = [];
  const d = {
    inputs: ["a"],
    nodes: [{ id: "x", frame: "", op: "c.o", args: { v: "$a" } }],
  };
  const scope = (assembled) => ({
    inputs: { a: () => 1 },
    ask: async () => log.push("ask"),
    clock: () => 0,
    available: async () => assembled,
  });
  await nodes(d, { x: { clear: () => log.push("clear") } }, scope(false))[0].run(() => {});
  await nodes(d, {}, scope(true))[0].run(() => {});
  assert.deepEqual(log, ["clear", "ask"]);
});

test("a node may not take an input's name", () => {
  const d = {
    inputs: ["a"],
    nodes: [{ id: "a", frame: "", op: "c.o", args: {} }],
  };
  assert.match(problems(d).join(), /also an input/);
});

test("into puts each named answer field in the page's state, and a clear puts back the field's first value", async () => {
  const page = { rows: [], total: null, other: "kept" };
  const d = {
    inputs: ["a"],
    nodes: [
      { id: "x", frame: "F", op: "c.o", args: { v: "$a" }, into: { rows: "routes", total: "count.all" } },
    ],
  };
  let a = "doc";
  const list = nodes(d, {}, {
    inputs: { a: () => a },
    ask: async () => ({ routes: [{ id: "r1" }], count: { all: 3 } }),
    clock: () => 0,
    page,
  });
  await list[0].run(() => {});
  assert.deepEqual(page, { rows: [{ id: "r1" }], total: 3, other: "kept" });
  a = null;
  await list[0].run(() => {});
  assert.deepEqual(page, { rows: [], total: null, other: "kept" });
  page.rows = [{ id: "r2" }];
  list[0].clear();
  assert.deepEqual(page.rows, [], "the first value is a copy, never the page's own array");
});

test("into is refused on a node with no op, and beside a host apply", () => {
  const hostNode = { inputs: ["a"], nodes: [{ id: "x", frame: "", needs: ["a"], into: { rows: "rows" } }] };
  assert.match(problems(hostNode).join("\n"), /answer x: into needs an op/);
  const both = { inputs: ["a"], nodes: [{ id: "x", frame: "F", op: "c.o", args: { v: "$a" }, into: { rows: "rows" } }] };
  assert.throws(
    () => nodes(both, { x: { apply: () => {} } }, { inputs: { a: () => 1 }, ask: async () => ({}), clock: () => 0, page: { rows: [] } }),
    /answer x: into and the host's apply both place the answer/,
  );
  assert.throws(
    () => nodes(both, {}, { inputs: { a: () => 1 }, ask: async () => ({}), clock: () => 0 }),
    /answer x: into needs the page's state/,
  );
});

test("caps-run's steps are the same with or without into", () => {
  const plain = { inputs: ["a"], nodes: [{ id: "x", frame: "F", op: "c.o", args: { v: "$a" } }] };
  const placed = { inputs: ["a"], nodes: [{ ...plain.nodes[0], into: { rows: "rows" } }] };
  assert.deepEqual(steps(placed, { a: 1 }), steps(plain, { a: 1 }));
});
