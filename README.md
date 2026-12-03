# wasm-transit — local-first transit software

GTFS static and GTFS-rt, read by Rust and shipped as **capability
modules**: small WebAssembly modules with one flat, import-free ABI,
each capability answering one question over hash-addressed
documents — linked, per page, into one module over one registry. The same
modules, the same documents, and the same bytes run in the browser,
in Node, and in a Go server — the browser is the main consumer, and
nothing is uploaded.

The core data model is the authored **network** (routes, patterns,
trips with their own ids and times, service types, blocks, fares,
stations, demand-responsive service). GTFS is how it is shared: a
feed imports into a network and exports back, losslessly over the
whole GTFS Schedule spec.

## Where things are

- `docs/guide/` — start here if you are new: what the software does,
  how it works, why it is built this way, and a glossary, in plain
  language.
- `AGENTS.md` — the rules, a map of the repo, the daily commands,
  the ownership rules, and the conventions. Start here before changing the code, human or
  agent.
- `docs/architecture/` — the architecture reference, one file per
  topic: per-crate detail, the server, static deployment, the web
  app, and the capability bus.
- `docs/TESTING.md` — what every change is tested with, and the
  real-data dogfood and QA rules.
- `docs/units/` — the open work. `docs/DECISIONS.md` — the questions
  waiting on a decision. `docs/QA-FINDINGS.md` — what real-data
  sessions found. `docs/ROADMAP.md` — where it is going.

```
crates/   Rust: the domain libraries (transit-*), the capabilities
          (cap-*) over them, and the kernel (cap-abi)
assemblies/ generated (just caps): the module crates — each
          capability alone, each UI's capabilities linked
server/   Go + wazero: the sync server — static files, the rt proxy,
          the manifest, the edit document
web/      Svelte 5 + Vite: a picker over the generated UIs (ride-now,
          the stop display, service design)
testdata/ the authored-network fixture, real-data assets
```

## Getting started

Toolchains: Rust at the release `rust-toolchain.toml` pins (rustup
installs it and the `wasm32-unknown-unknown` target:
`rustup toolchain install` in the tree), Go at the version
`server/go.mod` names, Node, and `just`. Then:

```
cd web && npm install && cd ..
just build                                   # capability modules + frontend
just serve                                   # the server on :8080, on server/dev.toml
just serve path/to/gtfs.zip                  # another feed (imported once: /network,
                                             # /network/document and the manifest)
just serve path/to/gtfs.zip roads.geojson    # + another street layer (/streets, /walks)
just serve path/to/gtfs.zip "" "Test Transit"   # + the manifest's publisher
just store-dev                               # SeaweedFS in podman: a store that
                                             # survives a restart (its URL in local.toml)
just dev                                     # vite hot reload + the server
just export ride-now out/ path/to/gtfs.zip [roads.geojson]   # or no server: one rider
                                             # app (ride-now, stop-display) as its own
                                             # static site (LIVE_FEEDS= names its feeds)
```

The server's settings are files, not a long command line. `just serve`,
`just dev` and `just qa` start from `server/dev.toml`: the e2e fixture
feed and streets, a store in memory, photos in memory, the stand-in work
order system, and the dev feed relay. Your own settings (the agency's
feed, a lasting store, sign-in, the geocoder) go in `server/local.toml`,
laid over it: copy `server/local.example.toml`; git ignores it. Each key
is a flag's name; a flag on the command line beats both files.

Deploying the rider apps as static sites (Cloudflare Workers, step by step):
[DEPLOYMENTS.md](DEPLOYMENTS.md). Running the server in production (its
container image, a bucket, sign-in, a load balancer):
[DEPLOYMENTS-SERVER.md](DEPLOYMENTS-SERVER.md).

Open http://127.0.0.1:8080. `just build-fast` builds what the tests
read. `just test` is the host-side gate, `just e2e` the browser
runner, and neither builds. `just check` builds, then runs both. `just --list` names
every recipe, and the comment above each recipe in the justfile
describes it.

The agent runner drives the same modules from the command line —
`node tools/caps-run.mjs list` shows the capabilities,
`node tools/caps-run.mjs tools <capability>` their ops. `just docs`
writes the same catalog as a browsable static site (`docs-site/`).

## Basemap

The map's tiles come from the region's tile service
(`services/tiles/`): Protomaps' Worker over one `.pmtiles` archive,
each tile at its own URL. The manifest names its TileJSON (`-basemap`),
and the map falls back to OpenFreeMap (free vector tiles, no API key)
when none is named or it does not answer.

`just basemap "<bbox>" [maxzoom]` extracts a region from the daily
Protomaps planet build over HTTP range requests, so the planet is
never downloaded (needs the `pmtiles` CLI from
github.com/protomaps/go-pmtiles; a metro area at z15 is about 94 MB).
`just tiles` then runs the same Worker on this machine, on
http://127.0.0.1:8787, which `server/dev.toml` names:

```
just basemap "-123.20,45.25,-122.10,45.95"
just tiles
```

To build a region from OpenStreetMap instead (Java 21+):

```
curl -LO https://github.com/onthegomap/planetiler/releases/latest/download/planetiler.jar
curl -LO https://download.geofabrik.de/<your-region>-latest.osm.pbf
java -jar planetiler.jar --osm-path=<your-region>-latest.osm.pbf --output=services/tiles/data/basemap.pmtiles
```

`just tiles-deploy` puts the archive and the Worker on Cloudflare
(DEPLOYMENTS.md, "The map's tile service").

Labels and icons need two more things the tiles do not carry: fonts
(glyphs) and a sprite sheet. `just basemap-assets` fetches them once
into `web/public/basemap-assets/` (about 14 MB, gitignored, pinned to
a commit of github.com/protomaps/basemaps-assets); the map reads them
from there when present, and from protomaps.github.io when not — so
without the recipe, labels need an uplink.

## Address search

Stop search is the network's; addresses and places come from a
geocoder the server proxies at `/geocode` — a service, not data
the app holds, so without one the search finds stops only. To run
a local Pelias for the Portland–Vancouver area (Docker or podman
with podman-compose; several GB of data, about an hour to build):

```
just geocoder-build                          # once: download and import
just geocoder                                # start it on 127.0.0.1:4000
just serve                                   # with geocoder = "http://127.0.0.1:4000"
                                             # in server/local.toml
just geocoder-stop
```

What the server asks Pelias for (which layers name a dropped pin,
how far, how many results) is the deployment's policy,
`server/geocoder.json` (`-geocoder-policy`); the manifest lists the
geocoder and its policy under `services`.

## Authentication and the sync store

The `store` setting (`-store`) is the sync store: content-addressed
blobs and CAS'd pointers as create-only objects in object storage —
`s3://bucket/prefix` (S3 or S3-compatible, `?endpoint=…`),
`gs://bucket/prefix`, or `mem://`
(`/pointers`, `/blobs`, store-backed `/edits` and `/manifest`;
`docs/FORMATS.md`); `server/dev.toml` holds it in memory. `just store-dev` runs a local SeaweedFS to serve
over; `just store verify|gc|copy|revert` are the offline tools. The feed,
the street layer and the policy can come from a URL or the bucket
(`bucket:<key>`) as well as a path.

With an OIDC IdP, writes authenticate: the server verifies bearer JWTs
(JWKS or a pinned key, RS256/ES256 only) and asks the `cap-authz`
module over a policy document (the store's `policy` pointer, seeded
from the `-policy` source at first boot) — reads stay public, writes need a
role the policy grants. For `just serve`, set `policy`
and the `[oidc]` table in `server/local.toml`
(`server/local.example.toml` has an Entra example).

## Live feeds

The ride-now UI (`/ride-now.html`), the stop display
(`/stop-display.html?stop=<id>&layout=center|route|routes`), and the
disruptions UI (`/disruptions.html`) read the agency's GTFS-rt feeds
named in `web/public/live-feeds.json` (`trips`, `vehicles`,
`alerts`; an empty URL is a feed the agency does not have), fetched
directly (every 30 seconds for ride-now and disruptions, 20 for the
display) — each
feed must answer over HTTPS with a CORS header. The dev copy also
names `"proxy": "/rt"`: the server's dev relay, which `just serve`
and `just dev` turn on (`-rt-proxy`) for feeds that send no CORS
header; a deployment's copy names none. A rider can set their own
feeds from ride-now's live pill. Rebuild the frontend after changing
the file.
