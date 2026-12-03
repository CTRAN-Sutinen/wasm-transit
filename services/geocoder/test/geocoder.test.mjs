// The geocoder's laws, asked of the Worker under `wrangler dev` over a
// local D1 loaded from the fixture's build: the code and SQL that a
// deployment runs, with no account and no network.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { placesOf, sqlOf } from "../build.mjs";
import { readFileSync, writeFileSync } from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const PORT = 8790 + (process.pid % 100);
const BASE = `http://127.0.0.1:${PORT}`;
const M_PER_DEG = 111195;

const features = readFileSync(path.join(here, "fixture.geojsonseq"), "utf8")
  .split("\n")
  .map((l) => l.replace(/^\x1e/, "").trim())
  .filter(Boolean)
  .map((l) => JSON.parse(l));
const places = placesOf(features);
const addresses = places.filter((p) => p.layer === "address");

const metres = (a, b) =>
  Math.hypot(
    (a.lon - b.lon) * M_PER_DEG * Math.cos((a.lat * Math.PI) / 180),
    (a.lat - b.lat) * M_PER_DEG,
  );

let state, worker;
before(async () => {
  state = mkdtempSync(path.join(tmpdir(), "geocoder-test-"));
  const sql = path.join(state, "fixture.sql");
  writeFileSync(sql, sqlOf(places));
  const env = { ...process.env, WRANGLER_SEND_METRICS: "false" };
  execFileSync(
    "npx",
    ["wrangler", "d1", "execute", "DB", "--local", "--file", sql, "--persist-to", state],
    { cwd: root, env, stdio: "ignore" },
  );
  worker = spawn(
    "npx",
    ["wrangler", "dev", "--ip", "127.0.0.1", "--port", String(PORT), "--persist-to", state],
    { cwd: root, env, stdio: "ignore", detached: true },
  );
  for (let i = 0; i < 120; i++) {
    if (await fetch(`${BASE}/autocomplete?text=x`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("the Worker did not start");
});

after(() => {
  if (worker) process.kill(-worker.pid);
  rmSync(state, { recursive: true, force: true });
});

async function ask(op, params, headers = {}) {
  const r = await fetch(`${BASE}/${op}?${new URLSearchParams(params)}`, { headers });
  assert.equal(r.status, 200, `${op} ${JSON.stringify(params)}`);
  const body = await r.json();
  assert.equal(body.type, "FeatureCollection");
  for (const f of body.features) {
    assert.equal(f.geometry.type, "Point");
    assert.ok(f.geometry.coordinates.every(Number.isFinite));
    for (const k of ["gid", "layer", "name", "label"])
      assert.equal(typeof f.properties[k], "string", `${k} of ${JSON.stringify(f)}`);
  }
  return { features: body.features, headers: r.headers };
}

const at = (f) => ({ lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] });

test("every address in the source, typed whole, is found at its point", async () => {
  for (const a of addresses) {
    for (const op of ["autocomplete", "search"]) {
      const { features } = await ask(op, {
        text: a.name,
        "focus.point.lat": a.lat,
        "focus.point.lon": a.lon,
      });
      const first = features[0];
      assert.equal(first?.properties.name, a.name, `${op} ${a.name}`);
      assert.ok(metres(at(first), a) < 1, `${op} ${a.name} at its point`);
    }
  }
});

test("every address is found from the start of its last word", async () => {
  for (const a of addresses) {
    const words = a.name.split(" ");
    const last = words.pop();
    if (last.length < 2) continue;
    const text = [...words, last.slice(0, Math.ceil(last.length / 2))].join(" ");
    const { features } = await ask("autocomplete", {
      text,
      "focus.point.lat": a.lat,
      "focus.point.lon": a.lon,
      size: 20,
    });
    assert.ok(
      features.some((f) => f.properties.name === a.name && metres(at(f), a) < 1),
      `"${text}" finds ${a.name}`,
    );
    // search matches whole words only.
    if (last.length > 2) {
      const whole = await ask("search", { text, size: 20 });
      assert.ok(!whole.features.some((f) => f.properties.name === a.name && metres(at(f), a) < 1),
        `search "${text}" does not complete the word`);
    }
  }
});

test("a label typed back finds its place", async () => {
  for (const a of addresses) {
    const { features } = await ask("search", { text: `${a.name}, ${a.locality}`, size: 20 });
    assert.ok(
      features.some((f) => f.properties.label === `${a.name}, ${a.locality}` && metres(at(f), a) < 1),
      `${a.name}, ${a.locality}`,
    );
  }
});

test("with a focus, the nearer of two matches comes first", async () => {
  const there = { lat: 45.515, lon: -73.438 };
  const { features } = await ask("autocomplete", {
    text: "200 station",
    "focus.point.lat": there.lat,
    "focus.point.lon": there.lon,
  });
  assert.equal(features[0].properties.locality, "Otherton");
  assert.equal(features[0].properties.label, "200 Station Rd, Otherton");
});

test("one place is one answer: an address on its node and its building", async () => {
  const { features } = await ask("autocomplete", { text: "200 station", size: 20 });
  assert.deepEqual(features.map((f) => f.properties.label).sort(),
    ["200 Station Rd, Otherton", "200 Station Rd, Testville"]);
  // Its building is 39 m away, in another cell.
  const again = await ask("autocomplete", { text: "210 station", size: 20 });
  assert.deepEqual(again.features.map((f) => f.properties.label), ["210 Station Rd, Testville"]);
});

test("a street is one answer in each town, however long it is", async () => {
  const { features } = await ask("autocomplete", { text: "station rd", size: 20 });
  const streets = features.filter((f) => f.properties.layer === "street");
  assert.deepEqual(streets.map((f) => f.properties.label), ["Station Rd, Testville"]);
});

test("a word finds its place in its short form or its long one", async () => {
  for (const text of [
    "1200 northeast fourth plain boulevard",
    "1200 ne 4th plain blvd",
    "1200 NE Fourth Plain",
    "1200 northeast 4th pl",
  ]) {
    const { features } = await ask("autocomplete", { text });
    assert.equal(features[0]?.properties.name, "1200 Northeast Fourth Plain Boulevard", text);
  }
  const { features } = await ask("search", { text: "200 station road" });
  assert.ok(features.some((f) => f.properties.name === "200 Station Rd"), "Road finds Rd");
});

test("a town's name finds the town, not every place in it", async () => {
  const { features } = await ask("autocomplete", { text: "testville", size: 20 });
  assert.ok(features.length > 0);
  for (const f of features) assert.match(f.properties.name, /Testville/, f.properties.label);
});

test("text that matches nothing, or has no words, finds nothing", async () => {
  assert.deepEqual((await ask("autocomplete", { text: "zzqx" })).features, []);
  assert.deepEqual((await ask("autocomplete", { text: " -- " })).features, []);
  assert.deepEqual((await ask("search", {})).features, []);
});

test("stops are not places: the network finds them", async () => {
  for (const text of ["Station Rd Stop", "Testville Bus Station"]) {
    const { features } = await ask("search", { text, size: 20 });
    assert.ok(!features.some((f) => f.properties.name === text), text);
  }
});

test("reverse answers the nearest address, venue, or street within 250 m, else nothing", async () => {
  const candidates = places.filter((p) => ["address", "venue", "street"].includes(p.layer));
  const points = [
    ...addresses.map((a) => ({ lat: a.lat, lon: a.lon })),
    { lat: 45.5151, lon: -73.5133 },
    { lat: 45.5165, lon: -73.5150 },
    { lat: 45.5125, lon: -73.5140 },
    { lat: 45.5190, lon: -73.5150 },
    { lat: 45.5300, lon: -73.5000 },
  ];
  for (const p of points) {
    const { features } = await ask("reverse", { "point.lat": p.lat, "point.lon": p.lon });
    const near = candidates
      .map((c) => ({ c, d: metres(c, p) }))
      .filter((x) => x.d <= 250)
      .sort((a, b) => a.d - b.d);
    if (!near.length) {
      assert.deepEqual(features, [], `nothing within 250 m of ${JSON.stringify(p)}`);
      continue;
    }
    assert.equal(features.length, 1);
    const got = metres(at(features[0]), p);
    assert.ok(Math.abs(got - near[0].d) < 0.5, `nearest to ${JSON.stringify(p)}: ${got} vs ${near[0].d}`);
    assert.ok(features[0].properties.distance * 1000 <= 250.5);
  }
});

test("reverse names a town's centre by what is there, not the town", async () => {
  const { features } = await ask("reverse", { "point.lat": 45.515, "point.lon": -73.515 });
  assert.notEqual(features[0].properties.layer, "locality");
});

test("size bounds the answer", async () => {
  assert.equal((await ask("autocomplete", { text: "station", size: 2 })).features.length, 2);
  assert.equal((await ask("autocomplete", { text: "station", size: 500 })).features.length,
    places.filter((p) => p.searchable && /station/i.test(p.name)).length);
});

test("a page on an allowed origin may read the answer", async () => {
  const { headers } = await ask("autocomplete", { text: "main" }, { Origin: "http://127.0.0.1:8083" });
  assert.equal(headers.get("access-control-allow-origin"), "*");
});

test("reverse needs a point, and other paths are not ops", async () => {
  assert.equal((await fetch(`${BASE}/reverse?point.lat=45.5`)).status, 400);
  assert.equal((await fetch(`${BASE}/place?ids=x`)).status, 404);
});
