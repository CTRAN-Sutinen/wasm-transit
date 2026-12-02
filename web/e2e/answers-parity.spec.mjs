// A UI's declared answers (docs/architecture/generated-uis.md, "The
// answers") give the same bytes in the page and in `caps-run ui`. Each case
// opens a page with `?answers` at a fixed instant, reads each node's answer
// from `transitAnswers`, runs the same declaration through caps-run over the
// same fixture, and compares every node that both ran.

import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, "fixtures");
const root = path.join(here, "..", "..");

test.use({ timezoneId: "UTC" });

const INSTANT = "2026-10-23T07:55:00-04:00";
const ZONE = "America/Montreal";

// caps-run's answer for each node, as the page's answer is: parsed JSON,
// without the op's own name.
function capsRun(ui, load, inputs, { omit = {} } = {}) {
  const sessions = mkdtempSync(path.join(tmpdir(), "parity-"));
  const env = { ...process.env, CAPS_RUN_SESSIONS: sessions, CAPS_RUN_NOW: INSTANT };
  const run = (args) =>
    execFileSync("node", [path.join(root, "tools", "caps-run.mjs"), ...args], {
      env,
      cwd: root,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    });
  run([
    "network", "--session", "p",
    "--as", "feed", "--load", `feed:${path.join(fixtures, "sample-gtfs.zip")}`,
    "--as", "imp", "--op", '{"op":"import","feed_hash":"$feed.feed_hash"}',
  ]);
  const out = run([
    "ui", ui, "--session", "p", "--tz", ZONE, "--full",
    ...load,
    ...Object.entries(inputs).flatMap(([k, v]) => ["--input", `${k}=${v}`]),
  ]);
  const answers = {};
  const skipped = [];
  for (const line of out.trim().split("\n")) {
    const row = JSON.parse(line);
    if (row.skipped) skipped.push(row.skipped);
    else if (row.as && row.ok && !row.load) answers[row.as] = row.ok;
  }
  return { answers, skipped };
}

const clean = (answer, omit = []) => {
  const { op: _, ...rest } = answer;
  for (const key of omit) delete rest[key];
  return rest;
};
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 12);

async function compare(page, ran, { omit = {}, expectNodes }) {
  await expect
    .poll(
      () =>
        page.evaluate(() => Object.keys(globalThis.transitAnswers ?? {}).sort()),
      { timeout: 20_000 },
    )
    .toEqual(expect.arrayContaining(expectNodes));
  await page.waitForTimeout(1_500);
  const seen = await page.evaluate(() => globalThis.transitAnswers);
  const shared = Object.keys(ran.answers).filter((id) => id in seen);
  expect(shared, "the page and caps-run share nodes").toEqual(
    expect.arrayContaining(expectNodes),
  );
  for (const id of shared) {
    const want = clean(ran.answers[id], omit[id]);
    const got = clean(seen[id], omit[id]);
    expect(got, `${id} (${digest(got)} on the page, ${digest(want)} in caps-run)`).toEqual(want);
  }
}

test("stop-display: the page's answers are caps-run ui's", async ({ page }) => {
  await page.clock.setFixedTime(new Date(INSTANT));
  await page.route("**/edits", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: '{"kind":"edit_records","schema_version":2,"records":[]}',
    }),
  );
  await page.route(/\/rt\?url=/, (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      body: fs.readFileSync(path.join(fixtures, "sample-rt.pb")),
    }),
  );
  await page.goto("/stop-display.html?stop=A&layout=routes&answers");
  await page
    .getByLabel("Agency GTFS zip")
    .setInputFiles(path.join(fixtures, "sample-gtfs.zip"));
  const ran = capsRun(
    "stop-display",
    ["--cap", "rt", "--as", "trips", "--load", `rt:${path.join(fixtures, "sample-rt.pb")}`],
    {
      network: "$imp.network_hash",
      boundary: "$imp.boundary_hash",
      stop: "A",
      trips: "$trips.rt_hash",
      snapshots: "true",
    },
  );
  // The page does not take the live document into itself, because rt and
  // the board share a module there. Its hash is the same.
  await compare(page, ran, {
    omit: { rt_live: ["live"] },
    expectNodes: ["routes", "stop_name", "rt_live", "board"],
  });
});

// ride-now's answers that need no tap: the stops and routes, the live
// document, and the stops near a rider who shares a location.
test("ride-now: the page's answers are caps-run ui's", async ({ page }) => {
  await page.clock.setFixedTime(new Date(INSTANT));
  await page.route("**/edits", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: '{"kind":"edit_records","schema_version":2,"records":[]}',
    }),
  );
  await page.route(/\/rt\?url=/, (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      body: fs.readFileSync(path.join(fixtures, "sample-rt.pb")),
    }),
  );
  await page.goto("/ride-now.html?answers");
  await page
    .getByLabel("Agency GTFS zip")
    .setInputFiles(path.join(fixtures, "sample-gtfs.zip"));
  const ran = capsRun(
    "ride-now",
    ["--cap", "rt", "--as", "trips", "--load", `rt:${path.join(fixtures, "sample-rt.pb")}`],
    {
      network: "$imp.network_hash",
      boundary: "$imp.boundary_hash",
      trips: "$trips.rt_hash",
      snapshots: "true",
    },
  );
  await compare(page, ran, {
    omit: {},
    expectNodes: ["stops", "routes", "rt_live"],
  });
});

// service-design over the fixture: the group's day, and the views that read it.
test("service-design: the page's answers are caps-run ui's", async ({ page }) => {
  await page.clock.setFixedTime(new Date(INSTANT));
  await page.goto("/service-design.html?answers");
  await page
    .getByTestId("design-rail")
    .getByRole("button", { name: "Plans" })
    .click();
  await page
    .getByTestId("feed-input")
    .setInputFiles(path.join(fixtures, "sample-gtfs.zip"));
  await expect(page.getByTestId("group-table").locator("tbody tr")).toHaveCount(2, {
    timeout: 10_000,
  });
  await page.getByTestId("group-table").locator("tbody tr", { hasText: "WK" }).click();
  await page.keyboard.press("2");
  const first = capsRun("service-design", [], { active: "$imp.network_hash", planInfos: "[]" });
  const index = first.answers.groups.groups.findIndex((g) => g.id.includes("WK"));
  expect(index, "the fixture has a WK group").toBeGreaterThanOrEqual(0);
  const ran = capsRun("service-design", [], {
    active: "$imp.network_hash",
    group: `$groups.groups.${index}`,
    planInfos: "[]",
  });
  await compare(page, ran, {
    expectNodes: ["groups", "routes", "frequency", "hourly", "stats"],
  });
});
