// The write paths of the five UIs that write replay through caps-run to the
// same output hashes (docs/architecture/web.md, "The journal"; the stop
// display's read path is journal.spec.mjs). Each test drives the writes a
// person takes on one page, reads its journal, and replays it.
//
// Disruptions and stops write to a server, and the shared e2e servers hold
// other specs' writes, so each of those two runs its own server here, with
// the flags of the :8084 server in playwright.config.mjs, on a port the config
// does not use. The other three write only in the browser, so they run on the
// default server, as their own specs do.
//
// A page's journal lives in the page, so a test never reloads: a reload would
// start an empty journal. Navigation inside a page is by hash.

import { test, expect } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, "fixtures");
const runner = path.join(here, "..", "..", "tools", "caps-run.mjs");
const serverDir = path.join(here, "..", "..", "server");
const feed = path.join(fixtures, "sample-gtfs.zip");

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

/// The runner's replay of a journal file: its report, whatever its exit.
function replay(file, ...args) {
  try {
    return JSON.parse(
      execFileSync("node", [runner, "replay", file, ...args], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }),
    );
  } catch (error) {
    return JSON.parse(error.stdout);
  }
}

/// The page's journal, as the file that caps-run replays, and its lines.
async function journalOf(page, testInfo, name) {
  const bundle = await page.evaluate(() => globalThis.transitJournal());
  const lines = bundle.journal
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  expect(lines.length).toBeGreaterThan(5);
  expect(
    lines.every((l) => /^sha256:/.test(l.request) && /^sha256:/.test(l.output)),
  ).toBe(true);
  const file = testInfo.outputPath(`${name}.json`);
  fs.writeFileSync(file, JSON.stringify(bundle));
  return { file, count: lines.length };
}

/// The linked replay holds every output equal, and --single names only the
/// calls that read a live document the page's assembly kept.
function expectReplays({ file, count }) {
  const linked = replay(file);
  expect(linked.differ).toEqual([]);
  expect(linked.cannot).toEqual([]);
  expect(linked.same).toBe(count);

  const single = replay(file, "--single");
  expect(single.differ).toEqual([]);
  expect(
    single.cannot.every((c) => /^live document /.test(c.why)),
  ).toBe(true);
  expect(single.same + single.unchecked + single.cannot.length).toBe(count);
}

/// A server with the flags of the :8084 server, on its own port.
async function startServer(port) {
  const child = spawn(
    "bash",
    [
      "-c",
      `exec go run . -addr 127.0.0.1:${port} -today 2026-08-01 -store mem:// -feed "${feed}" -work-orders stub:Maintenance -attachments mem://`,
    ],
    { cwd: serverDir, detached: true, stdio: "ignore" },
  );
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 480; i++) {
    try {
      const r = await fetch(`${url}/healthz`);
      if (r.ok) return child;
    } catch {
      // Not listening yet.
    }
    await new Promise((done) => setTimeout(done, 250));
  }
  process.kill(-child.pid, "SIGTERM");
  throw new Error(`server on ${port} did not start`);
}

function stopServer(child) {
  if (child) process.kill(-child.pid, "SIGTERM");
}

/// The rt feed answers for every live feed URL, as the UI specs serve it.
async function serveLiveFeeds(page) {
  await page.route(/\/rt\?url=/, (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      body: fs.readFileSync(path.join(fixtures, "sample-rt.pb")),
    }),
  );
}

// ---------------------------------------------------------------- disruptions

test.describe("disruptions writes", () => {
  const port = 8098;
  test.use({ baseURL: `http://127.0.0.1:${port}`, timezoneId: "UTC" });

  let server;
  test.beforeAll(async ({}, testInfo) => {
    testInfo.setTimeout(180_000);
    server = await startServer(port);
  });
  test.afterAll(() => stopServer(server));

  test("an alert from a gap is drafted, published and ended, and a note is written", async ({
    page,
    request,
  }, testInfo) => {
    const edits = [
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
    ];
    const seeded = await request.post("/edits", {
      data: { kind: "edit_records", schema_version: 2, records: edits },
    });
    expect(seeded.ok()).toBeTruthy();
    const head = await request.get("/manifest").then((r) => r.json());
    const templates = await request.post("/alert-templates", {
      data: {
        from: head.alert_templates_hash ?? "",
        templates: {
          kind: "alert_templates",
          schema_version: 1,
          templates: {
            "trip-cancelled": {
              name: "Trip cancelled",
              cause: "other",
              effect: "no_service",
              severity: "warning",
              header: [{ text: "Route {route}: trip cancelled on {start date}" }],
            },
          },
        },
      },
    });
    expect(templates.ok()).toBeTruthy();

    await page.clock.setFixedTime(new Date("2026-10-23T07:55:00-04:00"));
    await serveLiveFeeds(page);
    await page.goto("/disruptions.html?journal#view=alerts");
    await expect(page.getByTestId("live-state")).toContainText("Live", {
      timeout: 15_000,
    });

    const gaps = page.getByTestId("gaps");
    await expect(gaps.getByTestId("start-alert")).toHaveCount(2, {
      timeout: 15_000,
    });
    await gaps
      .locator("div.row", { hasText: "8:40 AM trip cancelled" })
      .getByTestId("start-alert")
      .click();
    const editor = page.getByTestId("alert-editor");
    await expect(editor.getByTestId("applies-to")).toContainText(
      "Route 10 · 8:40 AM trip",
    );
    await editor.getByTestId("template").selectOption("trip-cancelled");
    await expect(editor.getByTestId("header")).toHaveValue(
      "Route 10: trip cancelled on Friday, October 23",
    );
    await editor.getByTestId("open-preview").click();
    await expect(page.getByTestId("preview-dialog")).toContainText("Main & 1st");
    await page
      .getByTestId("preview-dialog")
      .getByRole("button", { name: "Close" })
      .click();
    await editor.getByTestId("save-draft").click();
    await expect(page.getByTestId("alert-row")).toContainText(
      "Route 10: trip cancelled on Friday, October 23",
    );
    await editor.getByTestId("publish").click();
    await expect(page.getByTestId("alert-row")).toContainText(
      "Route 10: trip cancelled on Friday, October 23",
    );
    await expect(gaps.getByTestId("start-alert")).toHaveCount(1);

    await page.clock.setFixedTime(new Date("2026-10-23T08:05:00-04:00"));
    await page.getByTestId("end-alert").click();
    const ended = page.getByRole("tab", { name: /Ended · 1/ });
    await ended.click();
    await expect(ended).toHaveAttribute("aria-selected", "true");
    await expect(gaps.getByTestId("start-alert")).toHaveCount(2);

    await page
      .getByRole("navigation", { name: "Views" })
      .getByRole("button", { name: "Status" })
      .click();
    await page
      .locator('[data-testid="route-card"][data-route="10"]')
      .getByTestId("disruption-line")
      .first()
      .click();
    const detail = page.getByTestId("disruption-detail");
    await detail
      .getByTestId("note-box")
      .getByLabel("Note")
      .fill("Water main break. Crew says 3 hours.");
    await detail.getByTestId("add-note").click();
    await expect(detail.getByTestId("detail-notes")).toContainText(
      "Water main break. Crew says 3 hours.",
    );

    expectReplays(await journalOf(page, testInfo, "disruptions"));
  });
});

// ---------------------------------------------------------------- stops

test.describe("stops writes", () => {
  const port = 8099;
  test.use({ baseURL: `http://127.0.0.1:${port}` });

  let server;
  test.beforeAll(async ({}, testInfo) => {
    testInfo.setTimeout(180_000);
    server = await startServer(port);
  });
  test.afterAll(() => stopServer(server));

  async function change(page, kind) {
    await page.getByTestId("action-change").click();
    await page.getByTestId(`action-${kind}`).click();
    await expect(page.getByTestId("change")).toBeVisible();
  }

  test("a stop is suspended and its event corrected, a new stop's request is kept as a draft, and a site survey is saved", async ({
    page,
  }, testInfo) => {
    await page.clock.setFixedTime(new Date("2026-11-02T09:00:00-05:00"));
    await page.goto("/stops.html?journal#on=2026-11-02&open=B");
    await expect(page.getByTestId("stop-card")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("stop-status")).toContainText("In service");

    // A suspension, with an end before its start refused first.
    await change(page, "suspended");
    await page.getByTestId("form-on").fill("2026-11-09");
    await page.getByTestId("form-temporary").click();
    await page.getByTestId("form-until").fill("2026-11-05");
    await page.getByTestId("form-save").click();
    await expect(page.getByTestId("change-problems")).toContainText(
      "the end must come after the first day",
      { timeout: 15_000 },
    );
    await page.getByTestId("form-until").fill("2026-11-12");
    await page.getByTestId("form-note").fill("Paving");
    await page.getByTestId("form-save").click();
    await expect(page.getByTestId("status")).toContainText(
      "Suspended Main & 2nd from 2026-11-09 until 2026-11-12",
      { timeout: 15_000 },
    );

    // A stop back in service, then the event's date corrected.
    await page.getByTestId("stops-on").fill("2026-11-10");
    await expect(page.getByTestId("stop-status")).toContainText("Suspended");
    await change(page, "in_service");
    await page.getByTestId("form-on").fill("2026-11-10");
    await page.getByTestId("form-save").click();
    await expect(page.getByTestId("stop-status")).toContainText(
      "since 2026-11-10",
      { timeout: 15_000 },
    );
    const events = page.getByTestId("stop-event");
    await events.first().getByRole("button", { name: "Correct" }).click();
    await page.getByTestId("form-on").fill("2026-11-11");
    await page.getByTestId("form-save").click();
    await expect(page.getByTestId("status")).toContainText(
      "Corrected the in service event on Main & 2nd",
      { timeout: 15_000 },
    );
    await expect(events.first()).toContainText("2026-11-11");

    // A new stop, placed on the map's coordinates, and its request kept as a draft.
    await page.getByTestId("stops-on").fill("2026-11-20");
    await expect(page.getByTestId("stop-status")).toContainText("In service");
    await page.getByTestId("new-stop-start").click();
    await expect(page.getByTestId("new-next")).toBeDisabled();
    await page.getByTestId("new-point-lat").fill("45.5051234");
    await page.getByTestId("new-point-lon").fill("-73.5051234");
    await page.getByTestId("new-next").click();
    await page.getByTestId("new-id").fill("N1");
    await page.getByTestId("new-name").fill("Main & 9th");
    await page.getByTestId("new-save").click();
    await expect(page.getByTestId("status")).toContainText("Added stop N1", {
      timeout: 15_000,
    });
    await expect(page.getByTestId("request-view")).toBeVisible();
    await expect(page.getByTestId("request-id")).toHaveValue("N1-20261120");
    await page.getByTestId("request-save-draft").click();
    await expect(page.getByTestId("request-track-drafted")).toHaveClass(/now/, {
      timeout: 15_000,
    });
    await page.getByTestId("request-back").click();

    // A site survey of stop A, saved.
    await page.evaluate(() => {
      location.hash = "on=2026-11-02&open=A";
    });
    await expect(page.getByTestId("stop-card")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("action-survey").click();
    await expect(page.getByTestId("survey-nav-s-location")).toBeVisible();
    await page.getByTestId("survey-on_street").fill("Main St");
    await page.getByTestId("survey-position-far_side").click();
    await page.getByTestId("survey-close").click();
    await expect(page.getByTestId("action-survey")).toHaveText("Continue survey");
    await page.getByTestId("action-survey").click();
    await page.getByTestId("survey-nav-s-street").click();
    await page.getByTestId("survey-lanes").fill("4");
    await page.getByTestId("survey-surface-concrete").click();
    await page.getByTestId("survey-amenity-rear_boarding_pad-yes").click();
    await page.getByTestId("survey-ref-sign").fill("S-1180");
    await page.getByTestId("survey-attachments-file").setInputFiles({
      name: "approach.png",
      mimeType: "image/png",
      buffer: PNG,
    });
    await expect(
      page.getByTestId("survey-attachments").getByTestId("attachment-img"),
    ).toBeVisible({ timeout: 15_000 });
    await page
      .getByRole("textbox", { name: "Caption for approach.png" })
      .fill("approaching");
    await page.getByTestId("survey-save").click();
    await expect(page.getByTestId("status")).toContainText(
      "Survey of Main & 1st on 2026-11-02 saved.",
      { timeout: 15_000 },
    );
    await expect(page.getByTestId("stop-refs")).toContainText("S-1180");

    expectReplays(await journalOf(page, testInfo, "stops"));
  });
});

// ---------------------------------------------------------------- service-design

test("service design's writes: a fork, a retime, undo and redo replay", async ({
  page,
}, testInfo) => {
  await page.goto("/service-design.html?journal");
  await page
    .getByTestId("design-rail")
    .getByRole("button", { name: "Plans" })
    .click();
  await page
    .getByTestId("feed-input")
    .setInputFiles(feed);
  await expect(page.getByTestId("group-table").locator("tbody tr")).toHaveCount(
    2,
    { timeout: 10_000 },
  );
  const wk = page
    .getByTestId("group-table")
    .locator("tbody tr", { hasText: "WK" });
  await wk.click();

  await page.keyboard.press("2");
  const grid = page.getByTestId("frequency-grid");
  await grid.locator("tbody tr", { hasText: "10" }).first().click();
  await expect(page.getByTestId("view-route")).toBeVisible();
  await page.getByTestId("edit-toggle").click();

  await page.keyboard.press("1");
  await page.getByTestId("fork-name").fill("Spring");
  await page.getByTestId("fork-date").fill("2026-11-02");
  await page.getByRole("button", { name: "Fork" }).click();
  await expect(page.getByTestId("status")).toContainText("Forked");
  await expect(page.getByTestId("pick-timeline")).toContainText("Spring");

  await page.keyboard.press("5");
  const line = page.getByTestId("string-line");
  await line
    .getByRole("button", { name: /Trip t10 at 8:00/ })
    .dispatchEvent("pointerdown", { clientX: 0, pointerId: 1 });
  await line.locator("svg").dispatchEvent("pointerup", { pointerId: 1 });
  const trip = page.getByTestId("gesture-trip");
  await expect(trip).toContainText("Trip t10, now 8:00");
  await trip.getByLabel("trip leaves at").fill("7:55");
  await trip.getByRole("button", { name: "Move" }).click();
  await expect(line.locator("g.trip.moved")).toHaveCount(1);

  const ledger = page.getByTestId("change-ledger");
  await ledger.getByRole("button", { name: "Undo" }).click();
  await expect(line.locator("g.trip.moved")).toHaveCount(0);
  await ledger.getByRole("button", { name: "Redo" }).click();
  await expect(line.locator("g.trip.moved")).toHaveCount(1);

  expectReplays(await journalOf(page, testInfo, "service-design"));
});

// ---------------------------------------------------------------- service-change

test("service change's writes: a fork, a new route, a retime, and an export replay", async ({
  page,
}, testInfo) => {
  await page.goto("/service-change.html?journal");
  await page.getByRole("button", { name: /Plan & calendar/ }).click();
  await page
    .getByTestId("feed-input")
    .setInputFiles(feed);
  await expect(page.getByTestId("plan-select")).toHaveValue(/plan-/, {
    timeout: 10_000,
  });
  await page.getByTestId("fork-name").fill("Spring");
  await page.getByTestId("fork-date").fill("2026-11-02");
  await page.getByRole("button", { name: "Fork" }).click();
  await expect(page.getByTestId("status")).toContainText('Started "Spring"');

  // A new route: its stops in order, its trips per key, created as one change.
  await page
    .getByRole("navigation", { name: "Stages" })
    .getByRole("button", { name: /Route/ })
    .click();
  await page.getByTestId("new-route-start").click();
  await page.getByTestId("new-route-id").fill("77");
  await page.getByTestId("new-route-name").fill("77");
  await page.getByTestId("new-route-long-name").fill("Crosstown");
  await page.getByTestId("new-route-next").click();
  await page.getByTestId("new-route-way-0-name").fill("To Main & 3rd");
  await page.getByTestId("new-route-way-0-run").fill("12");
  const add = page.getByTestId("new-route-way-0-add").getByRole("combobox");
  for (const name of ["Main & 1st", "Main & 3rd", "Main & 2nd"]) {
    await add.fill(name);
    await page
      .getByRole("listbox", { name: "Add a stop" })
      .getByRole("option", { name: new RegExp(`^${name}`) })
      .first()
      .click();
    await expect(add).toHaveValue("");
  }
  await page.getByTestId("new-route-way-1-name").fill("To Main & 1st");
  await page.getByTestId("new-route-way-1-run").fill("12");
  await page.getByTestId("new-route-next").click();
  for (const dir of [0, 1]) {
    const row = page
      .getByTestId(`new-route-trips-${dir}`)
      .getByTestId("new-route-trip-row")
      .first();
    await row.getByLabel("Service key").selectOption("WK");
    await row.getByLabel("First departure").fill("07:00");
    await row.getByLabel("Last departure").fill("09:00");
    await row.getByLabel("Minutes between trips").fill("30");
  }
  await page.getByTestId("new-route-create").click();
  await expect(page.getByTestId("status")).toContainText("Route 77 created", {
    timeout: 15_000,
  });

  // A gesture on route 10: its first trip leaves at 7:55.
  await page
    .getByRole("navigation", { name: "Stages" })
    .getByRole("button", { name: /Scan/ })
    .click();
  await page
    .getByTestId("frequency-grid")
    .locator("tbody tr", { hasText: "10" })
    .first()
    .click();
  await expect(page.getByTestId("stage-route")).toBeVisible();
  await page.getByTestId("edit-toggle").click();
  const line = page.getByTestId("string-line");
  await line
    .getByRole("button", { name: /Trip t10 at 8:00/ })
    .dispatchEvent("pointerdown", { clientX: 0, pointerId: 1 });
  await line.locator("svg").dispatchEvent("pointerup", { pointerId: 1 });
  const trip = page.getByTestId("gesture-trip");
  await trip.getByLabel("trip leaves at").fill("7:55");
  await trip.getByRole("button", { name: "Move" }).click();
  await expect(page.getByTestId("status")).toContainText("Changed.");

  // The export: a download, or a refusal that says why.
  await page.getByRole("button", { name: /Proposal/ }).click();
  const download = page.waitForEvent("download", { timeout: 15_000 }).catch(
    () => null,
  );
  await page.getByTestId("export").click();
  if (!(await download)) {
    await expect(page.getByTestId("export-refused")).toBeVisible();
  }

  expectReplays(await journalOf(page, testInfo, "service-change"));
});

// ---------------------------------------------------------------- ride-now

test("ride now's writes: a stop saved, and a trip planned, replay", async ({
  page,
}, testInfo) => {
  await page.clock.setFixedTime(new Date("2026-10-23T07:55:00-04:00"));
  await page.route("**/edits", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        kind: "edit_records",
        schema_version: 2,
        records: [],
      }),
    }),
  );
  await serveLiveFeeds(page);
  await page.goto("/ride-now.html?journal");
  await page
    .getByLabel("Agency GTFS zip")
    .setInputFiles(feed);
  await expect(page.getByLabel("stop name")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("live-feeds")).toContainText("Live");

  await page.getByLabel("stop name", { exact: true }).fill("main 1s");
  await expect(page.getByRole("option").first()).toContainText("Main & 1st");
  await page.getByLabel("stop name", { exact: true }).press("Enter");

  const board = page.getByTestId("rider-board");
  await expect(board.locator("h2")).toHaveText("Main & 1st");
  await board.getByRole("button", { name: "Save this stop" }).click();
  await expect(
    board.getByRole("button", { name: "Remove from saved" }),
  ).toBeVisible();
  await board.getByRole("button", { name: "back" }).click();
  await expect(page.getByTestId("saved")).toContainText("Main & 1st");

  await page
    .getByTestId("recent")
    .getByRole("button", { name: "Main & 1st" })
    .click();
  await board.getByRole("button", { name: "Directions from here" }).click();
  const trip = page.getByTestId("trip-plan");
  await expect(page.getByLabel("From", { exact: true })).toHaveValue(
    "Main & 1st",
  );
  const to = page.getByLabel("To", { exact: true });
  await to.fill("main 2");
  await expect(page.getByRole("option").first()).toContainText("Main & 2nd");
  await to.press("Enter");
  const it = trip.getByTestId("itinerary");
  await expect(it).toContainText("Arrive Main & 2nd at 8:13 am");
  await trip.getByRole("radio", { name: "Arrive by" }).click();
  await trip.locator("input[type=time]").fill("08:35");
  await expect(it).toContainText("Arrive Main & 2nd at 8:30 am");

  expectReplays(await journalOf(page, testInfo, "ride-now"));
});
