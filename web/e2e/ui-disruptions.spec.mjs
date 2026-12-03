// The disruptions UI (src/uis/disruptions; D-213). The server on
// :8084 is the stops spec's, whose durable store the notes need (POST /notes).
// The time is Friday 2026-10-23 at 07:55 in America/Montreal. The edit document
// holds a detour of route 10 (C skipped) and a cancel of t30's 8:40. The trip
// updates (sample-rt.pb) serve every live feed URL.

import { test, expect } from "@playwright/test";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";

const fixtures = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
);

test.use({ baseURL: "http://127.0.0.1:8084", timezoneId: "UTC" });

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

/// The server refuses a note or an alert that names an edit it does not hold (D-233).
async function seedEdits(request) {
  const posted = await request.post("/edits", {
    data: { kind: "edit_records", schema_version: 2, records: edits },
  });
  expect(posted.ok()).toBeTruthy();
}

// `served` leaves the edit document to the server, for a spec that writes it.
async function open(page, hash = "", { served = false } = {}) {
  await page.clock.setFixedTime(new Date("2026-10-23T07:55:00-04:00"));
  if (!served)
    await page.route("**/edits", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          kind: "edit_records",
          schema_version: 2,
          records: edits,
        }),
      }),
    );
  await page.route(/\/rt\?url=/, (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      body: fs.readFileSync(path.join(fixtures, "sample-rt.pb")),
    }),
  );
  await page.goto(`/disruptions.html${hash}`);
}

test("the day's disruptions: status, a note, a stop, and dispatch", async ({
  page,
  request,
}) => {
  await seedEdits(request);
  const note = await request.post("/notes", {
    data: {
      id: "n-e2e-cancel",
      target: { kind: "edit", id: "c-disruptions" },
      text: "No operator. Next trip covered.",
    },
  });
  expect(note.ok()).toBeTruthy();

  await open(page);
  await expect(page.getByTestId("live-state")).toContainText("Live", {
    timeout: 15_000,
  });

  const card = page.locator('[data-testid="route-card"][data-route="10"]');
  await expect(card).toBeVisible();
  const lines = card.getByTestId("disruption-line");
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toContainText("Detour: Skips 1 stop");
  await expect(lines.nth(1)).toContainText("Cancelled: 8:40 AM from");
  await expect(lines.nth(1)).toContainText("No alert");
  await expect(lines.nth(1)).toContainText("No operator. Next trip covered.");
  await expect(page.getByTestId("route-status")).toContainText(
    /Other routes \(\d+\)/,
  );

  await lines.nth(1).click();
  const detail = page.getByTestId("disruption-detail");
  await expect(detail).toContainText("Cancelled");
  await expect(detail).toContainText("Stops not served 3");
  await expect(detail.getByTestId("detail-notes")).toContainText(
    "No operator. Next trip covered.",
  );

  await page.reload();
  await expect(page.getByTestId("disruption-detail")).toContainText(
    "Stops not served 3",
    { timeout: 15_000 },
  );
  await detail.getByRole("button", { name: "‹ Back" }).click();

  await page.getByLabel("Search routes and stops").fill("3rd");
  await page
    .getByRole("listbox")
    .getByRole("button", { name: /Main & 3rd/ })
    .click();
  await expect(page.getByTestId("search-pick")).toBeVisible();
  await expect(card.getByTestId("disruption-line")).toHaveCount(2);

  // The note above carries the server's clock, on another day, so it is not today's.
  await page
    .getByRole("navigation", { name: "Views" })
    .getByRole("button", { name: "Dispatch" })
    .click();
  const board = page.getByTestId("dispatch-board");
  await expect(board.locator("section").first()).toHaveAttribute(
    "data-testid",
    "dispatch-gaps",
  );
  await expect(board.getByTestId("late-now")).toHaveCount(0);
  await expect(board.getByTestId("detours")).toContainText("Skips 1 stop");
  await expect(board.getByTestId("cancel-row")).toContainText("8:40 AM");
  await expect(board.getByTestId("day-notes")).toContainText("No notes today");
});

test("a route's buses, a bus's trip, and a stop's next departures", async ({
  page,
  request,
}) => {
  await seedEdits(request);
  await open(page, "#route=10&label=10");
  await expect(page.getByTestId("live-state")).toContainText("Live", {
    timeout: 15_000,
  });

  const bus = page.getByTestId("route-buses").getByTestId("bus-row");
  await expect(bus).toHaveCount(1);
  await expect(bus).toContainText("Bus 4201");
  await expect(bus).toContainText("to Downtown");
  await expect(bus).toContainText("2 min late");
  await expect(bus).toContainText("Next: Main & 1st · 8:02 AM");
  await expect(bus).toContainText("(scheduled 8:00 AM)");

  await bus.click();
  const trip = page.getByTestId("bus-trip");
  await expect(trip).toContainText("Bus 4201");
  const next = trip.locator("tr[data-next]");
  await expect(next).toContainText("Main & 1st");
  await expect(next).toContainText("8:02 AM");
  await expect(trip.getByTestId("bus-stops")).toContainText("Main & 2nd");

  await page.reload();
  await expect(page.getByTestId("bus-trip")).toContainText("Bus 4201", {
    timeout: 15_000,
  });
  await page.goBack();
  await expect(page.getByTestId("route-buses")).toBeVisible();

  await trip.or(page.getByTestId("route-buses")).first().waitFor();
  await page.getByTestId("search-pick").getByLabel("Clear").click();
  await page.getByLabel("Search routes and stops").fill("1st");
  await page
    .getByRole("listbox")
    .getByRole("button", { name: /Main & 1st/ })
    .click();
  const arrivals = page.getByTestId("stop-arrivals");
  await expect(arrivals).toContainText("Next at Main & 1st");
  const row = arrivals.getByRole("button", { name: /Downtown/ }).first();
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.getByTestId("bus-trip")).toContainText("Main & 1st");
});

test("an alert from a gap, published and ended, and a note written", async ({
  page,
  request,
}) => {
  await seedEdits(request);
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

  await open(page, "#view=alerts");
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
  const card = page.getByTestId("reach-card");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText(
    'route_id: "10", trip { trip_id: "t30", start_date: "20261023", start_time: "08:40:00" }',
  );
  await expect(card).toContainText("2 departures at 2 stops today");
  await editor.getByTestId("open-preview").click();
  await expect(page.getByTestId("preview-dialog")).toContainText("Main & 1st");
  await page
    .getByTestId("preview-dialog")
    .getByRole("button", { name: "Close" })
    .click();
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
  await expect(page.getByTestId("alert-row")).toContainText(
    "Route 10: trip cancelled",
  );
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
  await detail
    .getByTestId("detail-notes")
    .getByRole("button", { name: "Edit" })
    .click();
  await detail
    .getByTestId("detail-notes")
    .getByRole("textbox")
    .fill("Water main break. Crew says 4 hours.");
  await detail
    .getByTestId("detail-notes")
    .getByRole("button", { name: "Save" })
    .click();
  await expect(detail.getByTestId("detail-notes")).toContainText(
    "Crew says 4 hours.",
  );
  await expect(detail.getByTestId("detail-notes")).toContainText("Edited");
});

// The trips are block B1's: t10 at 8:00 AM (route 10) and t20 at 8:20 AM
// (route 20). The server's clock stamps a note, on another day than the
// page's, so a note is checked in its write and the server's answer.
test("dispatch: the gaps first, trips and a block cancelled, and notes on a route, a block, and the day", async ({
  page,
  request,
}) => {
  await seedEdits(request);
  await open(page, "#view=dispatch", { served: true });
  const board = page.getByTestId("dispatch-board");

  const detour = board
    .getByTestId("gap-row")
    .filter({ hasText: "detour · 1 stops not served" });
  await expect(detour).toHaveCount(1, { timeout: 15_000 });
  await detour.getByTestId("gap-note").click();
  await expect(page.getByTestId("disruption-detail")).toContainText("Detour");
  await expect(page.getByTestId("note-box")).toBeVisible();
  await page
    .getByTestId("disruption-detail")
    .getByRole("button", { name: "‹ Back" })
    .click();
  await detour.getByTestId("gap-start-alert").click();
  await expect(
    page.getByTestId("alert-editor").getByTestId("applies-to"),
  ).toContainText("Route 10");
  await page
    .getByTestId("alert-editor")
    .getByRole("button", { name: "Cancel" })
    .click();
  await expect(board.getByTestId("dispatch-gaps")).toBeVisible();

  await expect(board.getByTestId("cancels")).toContainText("CAD feed");
  await expect(board.getByTestId("cancel-row")).toHaveCount(1);

  const form = board.getByTestId("cancel-form");
  await form.getByRole("combobox", { name: "Block" }).click();
  await form.getByRole("option", { name: /B1/ }).click();
  const trips = form.getByTestId("block-trip");
  await expect(trips).toHaveCount(2);
  await form.getByRole("checkbox", { name: /8:00 AM/ }).check();
  await form.getByTestId("cancel-reason").fill("No operator.");
  const edited = page.waitForRequest(
    (r) => r.url().endsWith("/edits") && r.method() === "POST",
  );
  const noted = page.waitForResponse(
    (r) => r.url().includes("/notes") && r.request().method() === "POST",
  );
  await form.getByTestId("cancel-picked").click();
  const sent = (await edited).postDataJSON();
  const mine = sent.records.filter((r) => r.cancel?.trip_id === "t10");
  expect(mine).toHaveLength(1);
  expect(mine[0].cancel.start_secs).toBe(28800);
  const note = await noted;
  expect(note.ok()).toBeTruthy();
  expect(note.request().postData()).toContain(mine[0].id);
  expect(note.request().postData()).toContain("No operator.");
  await expect(board.getByTestId("cancel-row")).toHaveCount(2);
  await expect(
    board.getByTestId("cancel-row").filter({ hasText: "8:00 AM" }),
  ).toHaveCount(1);
  await expect(trips).toHaveCount(1);

  await form.getByTestId("cancel-from").selectOption({ label: "8:20 AM" });
  const blockEdited = page.waitForRequest(
    (r) => r.url().endsWith("/edits") && r.method() === "POST",
  );
  await form.getByTestId("cancel-block-from").click();
  const blockSent = (await blockEdited).postDataJSON();
  expect(
    blockSent.records.filter(
      (r) => r.cancel?.trip_id === "t20" && r.cancel.start_secs === 30000,
    ),
  ).toHaveLength(1);
  await expect(form).toContainText("No trip of this block still runs today");
  await expect(board.getByTestId("cancel-row")).toHaveCount(3);

  // A cancel made by mistake is restored: its record is retired. The
  // server stamps the cancel on its own clock, later than the page's.
  const restored = page.waitForRequest(
    (r) => r.url().endsWith("/edits") && r.method() === "POST",
  );
  await board
    .getByTestId("cancel-row")
    .filter({ hasText: "8:20 AM" })
    .getByTestId("restore-cancel")
    .click();
  const back = (await restored).postDataJSON();
  expect(
    back.records.find(
      (r) => r.cancel?.trip_id === "t20" && r.cancel.start_secs === 30000,
    ).status,
  ).toBe("retired");
  await expect(board.getByTestId("cancel-row")).toHaveCount(2);
  await expect(trips).toHaveCount(1);

  const notes = board.getByTestId("day-notes");
  const write = async (text) => {
    const posted = page.waitForResponse(
      (r) => r.url().includes("/notes") && r.request().method() === "POST",
    );
    await notes.getByTestId("dispatch-note-text").fill(text);
    await notes.getByTestId("dispatch-add-note").click();
    const r = await posted;
    expect(r.ok()).toBeTruthy();
    return r.request().postData();
  };
  expect(await write("Snow on the east side.")).toContain(
    '"target":{"kind":"day","date":"2026-10-23"}',
  );
  await notes.getByTestId("note-about").selectOption("route");
  await notes.getByRole("combobox", { name: "Route" }).click();
  await notes.getByRole("option", { name: "10", exact: true }).click();
  expect(await write("Detour signs are up.")).toContain(
    '"target":{"kind":"route","route":"10"}',
  );
  await notes.getByTestId("note-about").selectOption("block");
  await notes.getByRole("combobox", { name: "Block" }).click();
  await notes.getByRole("option", { name: /B1/ }).click();
  expect(await write("Short an operator this morning.")).toContain(
    '"target":{"kind":"block","block":"B1","date":"2026-10-23"}',
  );
  await notes.getByTestId("note-about").selectOption("stop");
  await notes.getByRole("combobox", { name: "Stop" }).fill("3rd");
  await notes.getByRole("option", { name: /Main & 3rd/ }).click();
  expect(await write("Shelter glass broken.")).toContain(
    '"target":{"kind":"stop","stop":"C"}',
  );
  // A note names its stop as riders do, not by id.
  await expect(notes).toContainText("Stop Main & 3rd");
});

// Main & 2nd (B) is served by routes 10 and 20. A stop with a route is that
// route at that stop only (GTFS-rt joins an entity's fields with AND).
test("an alert at a stop narrowed to the routes that serve it", async ({
  page,
  request,
}) => {
  await seedEdits(request);
  await open(page, "#view=alerts");
  await expect(
    page.getByTestId("gaps").getByTestId("start-alert").first(),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("new-alert").click();
  const editor = page.getByTestId("alert-editor");
  await editor.getByLabel("Search routes and stops").fill("2nd");
  await editor
    .getByRole("listbox")
    .getByRole("button", { name: /Main & 2nd/ })
    .click();
  const chips = editor.getByTestId("stop-routes");
  await expect(chips).toContainText("Routes at Main & 2nd");
  await expect(
    chips.getByRole("button", { name: "Every route" }),
  ).toHaveAttribute("aria-pressed", "true");
  await chips.getByRole("button", { name: "20", exact: true }).click();
  const applies = editor.getByTestId("applies-to");
  await expect(applies.locator("li")).toHaveCount(1);
  await expect(applies).toContainText("Route 20 at Main & 2nd");
  await expect(page.getByTestId("reach-card")).toContainText(
    'route_id: "20", stop_id: "B"',
  );
  await chips.getByRole("button", { name: "10", exact: true }).click();
  await expect(applies.locator("li")).toHaveCount(2);
  await chips.getByRole("button", { name: "Every route" }).click();
  await expect(applies.locator("li")).toHaveCount(1);
  await expect(applies).toContainText("Main & 2nd");
  await expect(applies).not.toContainText("Route");
});
