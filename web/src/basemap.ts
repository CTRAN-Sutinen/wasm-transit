import * as maplibregl from "maplibre-gl";
import { startView, type Bounds, type Point, type View } from "./viewport";
// MapLibre derives its worker URL from import.meta.url, which does not
// exist in a bundled app. Point it at the worker file that Vite emits.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { layers as basemapLayers, namedFlavor } from "@protomaps/basemaps";
import { readManifest } from "./core/engine";

maplibregl.setWorkerUrl(workerUrl);

// The asset URLs are absolute: MapLibre fetches glyphs in its worker,
// where a relative URL would resolve against the worker's path.
const LOCAL_ASSETS = "basemap-assets";
const REMOTE_ASSETS = "https://protomaps.github.io/basemaps-assets";

// A dev server answers a missing file with its index page (200,
// text/html), so the check reads the type as well as the status.
async function served(url: string): Promise<boolean> {
  return fetch(url, { method: "HEAD" })
    .then(
      (r) => r.ok && !/text\/html/.test(r.headers.get("content-type") ?? ""),
    )
    .catch(() => false);
}

type Tiles = { bounds: Bounds; tiles: string; minzoom: number; maxzoom: number };

// The deployment's tile service (services/tiles) is the TileJSON that
// the manifest names. The tile URLs are derived from the TileJSON's own
// URL, not read from it: the Worker writes https://<host>/ there, which
// is wrong for a service on a port, as `just tiles` runs it.
async function openTiles(): Promise<Tiles | null> {
  try {
    const { manifest } = await readManifest();
    const named = manifest.services?.basemap?.url;
    if (!named) return null;
    const url = new URL(named, document.baseURI).href;
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const t = await resp.json();
    const [minLon, minLat, maxLon, maxLat] = t.bounds;
    return {
      bounds: { minLon, minLat, maxLon, maxLat },
      tiles: url.replace(/\.json$/, "/{z}/{x}/{y}.mvt"),
      minzoom: t.minzoom,
      maxzoom: t.maxzoom,
    };
  } catch (e) {
    console.info("no tile service, using OpenFreeMap:", e);
    return null;
  }
}

// Asked once. Every map view on the page shares the answer.
let probed: Promise<{ tiles: Tiles | null; assets: string }> | null = null;

function probe() {
  probed ??= Promise.all([
    openTiles(),
    served(`${LOCAL_ASSETS}/sprites/v4/light.json`),
  ]).then(([tiles, hasAssets]) => ({
    tiles,
    assets: hasAssets
      ? new URL(LOCAL_ASSETS, document.baseURI).href
      : REMOTE_ASSETS,
  }));
  return probed;
}

// Prefers the deployment's tile service (tiles exist only inside its
// bounds), else OpenFreeMap. Glyphs and sprites come from
// `basemap-assets/` when it is installed (probed, never configured),
// else from the Protomaps host.
// `near` and `framed` feed `startView`, so the map does not fetch tiles
// for a view it will leave.
export async function pickStyle(
  near: Point | null = null,
  framed: View | null = null,
): Promise<{ style: any; initialView: View }> {
  const { tiles, assets } = await probe();
  const initialView = startView(tiles?.bounds ?? null, near, framed);
  if (tiles) {
    return {
      style: {
        version: 8,
        glyphs: `${assets}/fonts/{fontstack}/{range}.pbf`,
        sprite: `${assets}/sprites/v4/light`,
        sources: {
          protomaps: {
            type: "vector",
            tiles: [tiles.tiles],
            bounds: [
              tiles.bounds.minLon,
              tiles.bounds.minLat,
              tiles.bounds.maxLon,
              tiles.bounds.maxLat,
            ],
            minzoom: tiles.minzoom,
            maxzoom: tiles.maxzoom,
            attribution: "Protomaps © OpenStreetMap contributors",
          },
        },
        layers: basemapLayers("protomaps", namedFlavor("light"), {
          lang: "en",
        }),
      } as maplibregl.StyleSpecification,
      initialView,
    };
  }
  return { style: "https://tiles.openfreemap.org/styles/liberty", initialView };
}
