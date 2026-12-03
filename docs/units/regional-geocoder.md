# Regional geocoder

The geocoder is its own service, shared by every UI and both
deployment shapes: one Worker on its own hostname, reading a SQLite
index of the region from D1. It replaces the local Pelias, which comes
out. The service is still an oracle (`docs/architecture/web.md`,
"External services"): the page calls it with the user's input only,
and only the point and its label stay.

## Scope, in order

1. **The index.** `services/geocoder/` builds `geocoder.sqlite` for
   the agency's bounding box from OpenAddresses and OSM (addresses,
   streets, venues): FTS5 for search and autocomplete, and a grid
   cell column for reverse. The sizes and D-37's reverse policy
   (an address, venue, or street within 250 m) move from
   `server/geocoder.json` into the queries.
2. **The Worker.** `services/geocoder/` holds the Worker and its
   queries as `.sql` files. It answers autocomplete, search, and
   reverse in the GeoJSON shape that ride-now reads today, with CORS
   for the deployments' page origins. Loading D1 is a recipe. Check
   whether `wrangler d1` imports a dump that holds an FTS5 table, and
   if it does not, rebuild the FTS table on D1 after the load.
3. **Local tests.** The tests run the Worker under `wrangler dev`
   against a local D1 loaded from the same build, with no account and
   no network. They are property tests from intent: an address in the
   source resolves to its point, a typed prefix finds the address it
   begins, reverse answers within 250 m or not at all, and every
   answer has the shape the page reads. They run in `just test`.
4. **Discovery.** The manifest's `services.geocoder` names the
   Worker's URL, in both shapes. `ride-now`'s host
   (`web/src/uis/ride-now/host.svelte.ts`) calls it directly. The
   exported `_headers` CSP adds its origin to `connect-src`. caps-run's
   `--ask` reads the same URL.
5. **Pelias and the proxy come out.** The `pelias`, `geocoder-build`,
   `geocoder`, and `geocoder-stop` recipes; `.pelias/` in
   `.gitignore`; `server/proxy/geocode.go`, its test, the `-geocoder`
   proxy flag, `server/geocoder.json`, the `/geocode` paths in
   `server/openapi.json`, and Vite's `/geocode` proxy.
6. **Docs.** The oracle contract in `docs/architecture/web.md` says
   the deployment names the geocoder's host (in place of "Transport is
   the deployment's origin"). `server.md`, `static-deployment.md`,
   `updates-offline.md`, `DEPLOYMENTS.md`, `DEPLOYMENTS-SERVER.md`, the
   guide, and `AGENTS.md`'s repo map describe `services/`. D-37's
   evidence and QAF-87's pin, both measured on Pelias, are measured
   again on the new index.

## Done when

- The property tests pass in `just test` against the local Worker.
- `web/e2e/published-network.spec.mjs` ("ride now searches addresses
  through the geocoder", and D-37's dropped pin) runs against the
  local Worker, and the no-geocoder specs still pass.
- The `--ask` runner gate asks the local Worker.
- No file in the repo names Pelias.
- `ride-now`'s place search QA'd on C-TRAN against caps-run `--ask`.
