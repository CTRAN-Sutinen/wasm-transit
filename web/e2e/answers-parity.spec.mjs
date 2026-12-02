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

const SAMPLE_GTFS = path.join(fixtures, "sample-gtfs.zip");
const SAMPLE_RT = path.join(fixtures, "sample-rt.pb");
const NOW = Math.floor(Date.parse(INSTANT) / 1000);
const NO_EDITS = { kind: "edit_records", schema_version: 2, records: [] };
// The same detour and cancel that ui-disruptions seeds, as a file caps-run loads.
const EDITS = {
  kind: "edit_records",
  schema_version: 2,
  records: [
    {
      id: "e-disruptions",
      rev: 1,
      status: "accepted",
      updated_at: 1,
      diversion: {
        id: "d-disruptions",
        route_id: "10",
        direction_id: null,
        start_date: "2026-10-23",
        end_date: "2026-10-23",
        first_kept_stop: "A",
        last_kept_stop: "B",
        skipped_stops: ["C"],
        added_secs: 300,
        detour: null,
      },
    },
    {
      id: "c-disruptions",
      rev: 1,
      status: "accepted",
      updated_at: 1,
      cancel: {
        id: "cancel-t30",
        trip_id: "t30",
        start_secs: 31200,
        date: "2026-10-23",
      },
    },
  ],
};

function editsFile(doc) {
  const dir = mkdtempSync(path.join(tmpdir(), "parity-edits-"));
  const file = path.join(dir, "edits.json");
  fs.writeFileSync(file, JSON.stringify(doc));
  return file;
}

async function mockFeeds(page, edits = NO_EDITS) {
  await page.clock.setFixedTime(new Date(INSTANT));
  await page.route("**/edits", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(edits),
    }),
  );
  await page.route(/\/rt\?url=/, (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      body: fs.readFileSync(SAMPLE_RT),
    }),
  );
}

async function pick(page, field, text, name) {
  const input = page.getByLabel(field, { exact: true });
  await input.fill(text);
  await expect(page.getByRole("option").first()).toContainText(name);
  await input.press("Enter");
}

// disruptions reads the edit document, the live feeds, and the clock. Its
// view is the page's hash, which caps-run takes as the view's input.
test.describe("disruptions", () => {
  test.use({ baseURL: "http://127.0.0.1:8091" });

  const ranDisruptions = (view) => {
    const edits = editsFile(EDITS);
    return capsRun(
      "disruptions",
      [
        ...["--cap", "rt", "--as", "trips", "--load", `rt:${SAMPLE_RT}`],
        ...["--cap", "disruptions", "--as", "edits", "--load", `edits:${edits}`],
      ],
      {
        network: "$imp.network_hash",
        boundary: "$imp.boundary_hash",
        edits: "$edits.edits_hash",
        trips: "$trips.rt_hash",
        snapshot: "true",
        tripsOrVehicles: "true",
        date: '"2026-10-23"',
        now: String(NOW),
        view: `"${view}"`,
      },
    );
  };

  test("the day's status: each route's disruptions and the routes", async ({
    page,
  }) => {
    await mockFeeds(page, EDITS);
    await page.goto("/disruptions.html?answers");
    await expect(page.getByTestId("live-state")).toContainText("Live", {
      timeout: 15_000,
    });
    await compare(page, ranDisruptions("status"), {
      expectNodes: ["rt_live", "today", "status_today", "routes", "alert_templates"],
    });
  });

  test("dispatch: late buses", async ({ page }) => {
    await mockFeeds(page, EDITS);
    await page.goto("/disruptions.html?answers#view=dispatch");
    await expect(page.getByTestId("live-state")).toContainText("Live", {
      timeout: 15_000,
    });
    await compare(page, ranDisruptions("dispatch"), {
      expectNodes: ["rt_live", "today", "late"],
    });
  });

  test("alerts: the service alerts and the gaps", async ({ page }) => {
    await mockFeeds(page, EDITS);
    await page.goto("/disruptions.html?answers#view=alerts");
    await expect(page.getByTestId("live-state")).toContainText("Live", {
      timeout: 15_000,
    });
    await compare(page, ranDisruptions("alerts"), {
      expectNodes: ["rt_live", "today", "alerts_list", "gaps"],
    });
  });
});

// stops reads the stops the network in force today seeds (no stops document
// is kept on the server), and the stop open in its page.
test.describe("stops", () => {
  test.use({ baseURL: "http://127.0.0.1:8091" });

  const ranStops = (open) =>
    capsRun(
      "stops",
      ["--cap", "stops", "--as", "seeded", "--op", '{"op":"seed","network_hash":"$imp.network_hash"}'],
      {
        seedNetwork: "$imp.network_hash",
        datedNetwork: "$imp.network_hash",
        network: "$imp.network_hash",
        stopsDoc: "$seeded.stops_hash",
        date: '"2026-10-23"',
        show: '["planned","permitted","built","in_service","suspended"]',
        ...(open ? { open: `"${open}"` } : {}),
      },
    );

  test("the stops of the day, shown as the page shows them", async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(INSTANT));
    await page.goto("/stops.html?answers#on=2026-10-23");
    await expect(page.getByTestId("stop-life-map")).toHaveAttribute(
      "data-ready",
      "true",
      { timeout: 15_000 },
    );
    await compare(page, ranStops(), {
      expectNodes: [
        "status_vocabulary",
        "seed_stops",
        "stops_all",
        "stops_shown",
      ],
    });
  });

  test("a stop's card and its service on the day", async ({ page }) => {
    await page.clock.setFixedTime(new Date(INSTANT));
    await page.goto("/stops.html?answers#on=2026-10-23&open=B");
    await expect(page.getByTestId("stop-card")).toBeVisible({ timeout: 15_000 });
    await compare(page, ranStops("B"), {
      expectNodes: ["seed_stops", "stops_all", "stop_card", "served_day", "served"],
    });
  });
});

// service-change's plan: the feed imports as a draft pick, forked on
// 2026-11-02 with the feed as its base. The page is left on the calendar.
async function startPlan(page) {
  await page.goto("/service-change.html?answers");
  await page.getByRole("button", { name: /Plan & calendar/ }).click();
  await page
    .getByTestId("feed-input")
    .setInputFiles(SAMPLE_GTFS);
  await expect(page.getByTestId("plan-select")).toHaveValue(/plan-/, {
    timeout: 10_000,
  });
  const imported = page
    .getByTestId("plan-list")
    .getByTestId("pick-row")
    .filter({ hasText: "sample-gtfs" });
  await expect(imported).toContainText("draft");
  await page.getByTestId("fork-name").fill("Spring");
  await page.getByTestId("fork-date").fill("2026-11-02");
  await page.getByRole("button", { name: "Fork" }).click();
  await expect(page.getByTestId("status")).toContainText('Started "Spring"');
  await page.getByRole("button", { name: /Proposal/ }).click();
  await page.getByTestId("base-select").selectOption({ label: "sample-gtfs" });
  await expect(page.getByTestId("plan-score")).toBeVisible();
  await page.getByRole("button", { name: /Plan & calendar/ }).click();
}

// The active plan is the fork: the feed with a set_plan edit from 2026-11-02.
// The page gives the plan a random id, which no answer carries, so caps-run
// uses a fixed one. The group is the day type WK on the calendar.
test.describe("service-change", () => {
  const ranChange = (stage) =>
    capsRun(
      "service-change",
      [
        "--cap", "author", "--as", "fork", "--op",
        JSON.stringify({
          op: "apply",
          network_hash: "$imp.network_hash",
          edits: [
            {
              edit: "set_plan",
              plan: { id: "spring", name: "Spring", effective_from: "2026-11-02" },
            },
          ],
        }),
      ],
      {
        // scan-view is no argument, and caps-run names must be identifiers, so it is not given.
        active: "$fork.network_hash",
        base: "$imp.network_hash",
        periodFrom: '"2026-11-02"',
        stage: `"${stage}"`,
        group: "$day_types.day_types.0.groups.0",
      },
    );

  test("the calendar and the proposal's day types", async ({ page }) => {
    await page.clock.setFixedTime(new Date(INSTANT));
    await startPlan(page);
    await page.getByTestId("service-keys").getByRole("button", { name: /^WK/ }).click();
    await expect(page.getByTestId("service-key")).toBeVisible();
    await compare(page, ranChange("calendar"), {
      expectNodes: ["day_types", "routes", "keys", "stops", "plan_compare"],
    });
  });

  test("the scan's frequency and comparison", async ({ page }) => {
    await page.clock.setFixedTime(new Date(INSTANT));
    await startPlan(page);
    await page.getByTestId("service-keys").getByRole("button", { name: /^WK/ }).click();
    await page.getByRole("button", { name: /Scan/ }).click();
    await expect(page.getByTestId("stage-scan")).toBeVisible();
    await compare(page, ranChange("scan"), {
      expectNodes: ["day_types", "routes", "stops", "frequency", "type_compare"],
    });
  });
});

// ride-now's views that need a tap: a stop's board, a route, and a bus.
test.describe("ride-now's tapped views", () => {
  const openRide = async (page) => {
    await mockFeeds(page);
    await page.goto("/ride-now.html?answers");
    await page
      .getByLabel("Agency GTFS zip")
      .setInputFiles(SAMPLE_GTFS);
    await expect(page.getByLabel("stop name")).toBeVisible({ timeout: 10_000 });
  };

  const ranRide = (inputs) =>
    capsRun(
      "ride-now",
      ["--cap", "rt", "--as", "trips", "--load", `rt:${SAMPLE_RT}`],
      {
        network: "$imp.network_hash",
        boundary: "$imp.boundary_hash",
        trips: "$trips.rt_hash",
        snapshots: "true",
        snapshot: "true",
        ...inputs,
      },
    );

  test("the stop view: a stop's board", async ({ page }) => {
    await openRide(page);
    await pick(page, "stop name", "main 1s", "Main & 1st");
    await expect(page.getByTestId("rider-board").locator("h2")).toHaveText(
      "Main & 1st",
    );
    await compare(
      page,
      ranRide({ view: '"stop"', stopId: '"A"', query: '"main 1s"', queryText: '"main 1s"' }),
      { expectNodes: ["stop_board", "found", "rt_live", "stops", "routes"] },
    );
  });

  test("the route view: a route and its ways", async ({ page }) => {
    await openRide(page);
    await page.getByRole("button", { name: "Routes" }).click();
    await page.getByLabel("filter routes").fill("downtown");
    const list = page.getByTestId("route-list");
    await expect(list.locator("li")).toHaveCount(1);
    await list.locator("li button").first().click();
    await expect(
      page.getByTestId("route-view").getByTestId("route-variant"),
    ).toHaveCount(2);
    await compare(
      page,
      ranRide({ view: '"route"', route: '"10"', routeQuery: '"downtown"', routeText: '"downtown"' }),
      { expectNodes: ["route_info", "route_rows", "routes", "stops", "rt_live"] },
    );
  });

  test("the bus view: a bus tracked stop by stop", async ({ page }) => {
    await openRide(page);
    await page.getByRole("button", { name: "Routes" }).click();
    await page.getByLabel("filter routes").fill("downtown");
    // The filtered list must land before the route opens, or the page's
    // last route_rows answer is the unfiltered one.
    await expect(page.getByTestId("route-list").locator("li button")).toHaveCount(1);
    await page.getByTestId("route-list").locator("li button").first().click();
    await page
      .getByTestId("route-view")
      .getByRole("button", { name: "Main & 1st" })
      .first()
      .click();
    const board = page.getByTestId("rider-board");
    await board.getByTestId("board-rows").locator("li button").first().click();
    await board.getByRole("button", { name: "Track this bus ›" }).click();
    await expect(page.getByTestId("bus-view")).toContainText("3 min late");
    await compare(
      page,
      ranRide({
        view: '"bus"',
        vehicle: "true",
        vehicleTrip: '"t10"',
        routeQuery: '"downtown"',
        routeText: '"downtown"',
      }),
      {
        expectNodes: ["trip_progress", "trip_names", "rt_live"],
      },
    );
  });
});
