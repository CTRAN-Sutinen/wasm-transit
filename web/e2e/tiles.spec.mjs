// The regional tile service (services/tiles): the Worker a deployment
// runs, over the fixture archive on :8100, which the :8083 server names
// (-basemap). Each tile has its own URL, so the browser caches it.

import { test, expect } from "@playwright/test";

const TILES = "http://127.0.0.1:8100";
// A tile inside the fixture archive (zooms 11 and 12, east Vancouver).
const INSIDE = `${TILES}/basemap/12/652/1463.mvt`;

test.use({
  baseURL: "http://127.0.0.1:8083",
  timezoneId: "UTC",
  geolocation: { latitude: 45.515, longitude: -73.515 },
  permissions: ["geolocation"],
});

async function quiet(page) {
  await page.route(/\/rt\?url=/, (route) => route.fulfill({ status: 404 }));
  await page.route("**/edits", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: '{"kind":"edit_records","schema_version":2,"records":[]}',
    }),
  );
  await page.route(/protomaps\.github\.io|tiles\.openfreemap\.org/, (route) =>
    route.fulfill({ status: 404 }),
  );
}

test("a tile never changes, and the service answers the page's origin", async ({
  request,
}) => {
  const tile = await request.get(INSIDE, {
    headers: { Origin: "http://127.0.0.1:8083" },
  });
  expect(tile.status()).toBe(200);
  expect(tile.headers()["cache-control"]).toBe(
    "public, max-age=31536000, immutable",
  );
  expect(tile.headers()["access-control-allow-origin"]).toBeTruthy();

  // Inside the zooms but outside the bounds: no tile, and nothing to draw.
  expect((await request.get(`${TILES}/basemap/12/0/0.mvt`)).status()).toBe(204);
});

test("the map draws the tiles the manifest names, each at its own URL", async ({
  page,
}) => {
  await quiet(page);
  const manifest = await (await page.request.get("/manifest")).json();
  expect(manifest.services.basemap).toEqual({ url: `${TILES}/basemap.json` });

  const tileJson = [];
  page.on("request", (r) => {
    if (r.url() === `${TILES}/basemap.json`) tileJson.push(r.url());
  });
  await page.goto("/ride-now.html");
  await page.waitForFunction(() => window.__map?.getStyle()?.sources?.protomaps);
  const source = await page.evaluate(
    () => window.__map.getStyle().sources.protomaps,
  );
  expect(source.tiles).toEqual([`${TILES}/basemap/{z}/{x}/{y}.mvt`]);
  expect(source.bounds).toEqual([-122.68, 45.62, -122.66, 45.635]);
  expect([source.minzoom, source.maxzoom]).toEqual([11, 12]);
  expect(tileJson, "the TileJSON is read once").toHaveLength(1);
});

test("when the tile service does not answer, the map draws OpenFreeMap", async ({
  page,
}) => {
  await quiet(page);
  await page.route(`${TILES}/**`, (route) => route.fulfill({ status: 503 }));
  const styles = [];
  await page.route("https://tiles.openfreemap.org/**", (route) => {
    styles.push(route.request().url());
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ version: 8, sources: {}, layers: [] }),
    });
  });
  await page.goto("/ride-now.html");
  await page.waitForFunction(() => window.__map?.loaded());
  expect(styles).toEqual(["https://tiles.openfreemap.org/styles/liberty"]);
  expect(
    await page.evaluate(() => window.__map.getStyle().sources.protomaps),
  ).toBeUndefined();
});
