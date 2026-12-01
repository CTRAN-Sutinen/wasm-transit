// A page's write through a move of a log's boundary (docs/FORMATS.md,
// "Moving a log's boundary"). The server on :8097 keeps its store in the
// GCS stand-in (e2e/gcs-stand-in.mjs), and the spec runs the store tool on
// the same bucket while the page is open, as an operator does.
//
// The page's manifest is held at its copy from before the move until the
// seal has refused a write, so the spec always takes the refusal's path.
// Then the page reads the manifest that names the log that holds the
// notes now, and the waiting note follows its kind there.

import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

test.use({ baseURL: "http://127.0.0.1:8097", timezoneId: "UTC" });

const cancel = {
  id: "c-move",
  rev: 1,
  status: "accepted",
  updated_at: 1,
  cancel: {
    id: "cancel-t30-move",
    trip_id: "t30",
    start_secs: 31200,
    date: "2026-10-23",
  },
};

async function entries(request, log) {
  const answer = await request.get(`/logs/${log}`).then((r) => r.json());
  return (answer.entries ?? []).map((e) => e.entry);
}

// playwright.config.mjs builds the store tool beside the server's copy of
// the build.
const storeTool = path.join(os.tmpdir(), "transit-e2e-move-store");

function storeMove(...args) {
  return execFileSync(
    storeTool,
    ["move", "-writer", "e2e", ...args],
    {
      cwd: "../server",
      env: { ...process.env, STORAGE_EMULATOR_HOST: "127.0.0.1:8096" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
}

test("a note that a seal refused waits on the device and lands in the log that continues the notes", async ({
  page,
  request,
}) => {
  test.setTimeout(150_000);
  const posted = await request.post("/edits", {
    data: { kind: "edit_records", schema_version: 2, records: [cancel] },
  });
  expect(posted.ok()).toBeTruthy();
  await page.clock.setFixedTime(new Date("2026-10-23T07:55:00-04:00"));
  await page.goto("/disruptions.html");
  const line = page
    .locator('[data-testid="route-card"][data-route="10"]')
    .getByTestId("disruption-line")
    .first();
  await expect(line).toBeVisible({ timeout: 20_000 });
  await line.click();
  const detail = page.getByTestId("disruption-detail");
  const note = async (text) => {
    await detail.getByTestId("note-box").getByLabel("Note").fill(text);
    await detail.getByTestId("add-note").click();
  };
  await note("Before the move.");
  await expect(detail.getByTestId("detail-notes")).toContainText(
    "Before the move.",
    { timeout: 15_000 },
  );
  expect(await entries(request, "notes")).toHaveLength(1);

  // The page keeps the manifest it read before the move.
  const before = await request.get("/manifest").then((r) => r.json());
  expect(before.kind_logs.notes).toBe("notes");
  let held = true;
  await page.route("**/manifest*", (route) =>
    held ? route.fulfill({ json: before }) : route.continue(),
  );

  // The plan writes nothing; -apply moves the notes.
  const plan = JSON.parse(storeMove("gs://e2e/move", "notes=notes-2"));
  expect(plan.applied).toBe(false);
  expect(plan.plan.targets).toEqual({ "notes-2": ["notes"] });
  expect(await entries(request, "notes")).toHaveLength(1);
  const applied = JSON.parse(
    storeMove("-apply", "gs://e2e/move", "notes=notes-2"),
  );
  expect(applied.applied).toBe(true);
  // The server confirms a log's head at most once a freshness window.
  await page.waitForTimeout(2_500);

  const refused = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      r.url().endsWith("/logs/notes") &&
      r.status() === 503,
  );
  await note("After the move.");
  await refused;
  await expect(page.getByTestId("sync-waiting")).toContainText(
    "1 change waiting to send",
    { timeout: 15_000 },
  );
  expect(JSON.stringify(await entries(request, "notes"))).not.toContain(
    "After the move.",
  );

  // The page reads where the notes are now before it sends what waits:
  // at its next poll, or when the person sends it.
  held = false;
  const landed = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      r.url().endsWith("/logs/notes-2") &&
      r.status() === 200,
    { timeout: 30_000 },
  );
  await page.getByTestId("sync-send").click();
  await landed;
  await expect(page.getByTestId("sync-status")).toHaveCount(0, {
    timeout: 15_000,
  });
  const moved = await entries(request, "notes-2");
  expect(moved[0].start.from[0].log).toBe("notes");
  expect(JSON.stringify(moved[0])).toContain("Before the move.");
  expect(JSON.stringify(moved.slice(1))).toContain("After the move.");
  const sealed = await request.get("/logs/notes").then((r) => r.json());
  expect(sealed.sealed.continues.notes).toBe("notes-2");
  await expect(detail.getByTestId("detail-notes")).toContainText(
    "After the move.",
    { timeout: 15_000 },
  );
});
