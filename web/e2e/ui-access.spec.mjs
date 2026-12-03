// The access policy demo (src/uis/access;
// docs/architecture/generated-uis/access.md). Every answer is cap-authz's in
// the browser; the page reads and writes no server document.

import { test, expect } from "@playwright/test";
import { fileURLToPath } from "node:url";
import path from "node:path";

const fixtures = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
);

test("a new policy is checked and grows a rule at a time", async ({ page }) => {
  await page.goto("/access.html");
  const check = page.getByRole("region", { name: "Rules" });
  await expect(page.getByText("No role can write the policy")).toBeVisible();
  await expect(page.getByText("No role can administer the policy")).toBeVisible();

  await page.getByRole("button", { name: "Add rule" }).click();
  const form = page.getByRole("form", { name: "New rule" });
  await form.getByLabel("Name").fill("keepers");
  await form.getByLabel("Roles").fill("admin");
  await form.getByLabel("Targets").fill("policy");
  await form.getByLabel("Write", { exact: true }).check();
  await form.getByLabel("Admin", { exact: true }).check();
  await form.getByRole("button", { name: "Add rule" }).click();

  await expect(check.getByRole("cell", { name: "keepers" })).toBeVisible();
  await expect(page.getByText("No issues")).toBeVisible();
  await expect(page.getByRole("cell", { name: "policy: admin, write" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save policy" })).toBeEnabled();

  await page.getByRole("button", { name: "Add rule" }).click();
  const second = page.getByRole("form", { name: "New rule" });
  await second.getByLabel("Name").fill("surveys");
  await second.getByLabel("Roles").fill("surveyor");
  await second.getByLabel("Targets").fill("stops/survey");
  await second.getByLabel("Read", { exact: true }).check();
  await second.getByRole("button", { name: "Add rule" }).click();
  await expect(page.getByText("surveys: stops/survey allows Write only")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save policy" })).toBeDisabled();

  await check.getByRole("row", { name: /surveys/ }).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("No issues")).toBeVisible();
});

test("an opened policy file shows its rules and each role", async ({ page }) => {
  await page.goto("/access.html");
  await page
    .getByLabel("Open policy")
    .setInputFiles(path.join(fixtures, "signin-policy.json"));
  await expect(page.getByText("signin-policy.json", { exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "planning" }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "planner", exact: true })).toBeVisible();
  await expect(page.getByText("No role can administer the policy")).toBeVisible();
});
