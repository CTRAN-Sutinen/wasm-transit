// Builds the geocoder's index as SQL from OSM features, one GeoJSON
// feature per line (`osmium export -f geojsonseq`, tags as properties).
// The same SQL loads a local D1 (`just geocoder`) and the deployment's.
//
//   node build.mjs region.geojsonseq geocoder.sql

import { createReadStream, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

// A cell is 0.005° square: about 555 m north to south and 390 m east to
// west here, so a 250 m reverse lookup reads the 3 × 3 cells around it.
export const CELL = 0.005;
export const cellOf = (lon, lat) =>
  (Math.floor(lat / CELL) + 40000) * 100000 + Math.floor(lon / CELL) + 40000;

const STREETS = new Set([
  "primary", "secondary", "tertiary", "unclassified", "residential",
  "living_street", "pedestrian", "trunk",
]);
const VENUES = ["amenity", "shop", "tourism", "leisure", "office", "healthcare"];
// Stops come from the network, never from the geocoder.
const NOT_VENUES = new Set(["bus_station", "bus_stop", "ferry_terminal"]);
const LOCALITIES = new Set(["city", "town", "village", "hamlet"]);
const NEIGHBOURHOODS = new Set(["suburb", "neighbourhood", "quarter"]);
// The short form of each word as people type it, and back: an index
// holds both, so "NE 4th" finds "Northeast Fourth".
const SHORT = {
  north: "n", south: "s", east: "e", west: "w",
  northeast: "ne", northwest: "nw", southeast: "se", southwest: "sw",
  street: "st", road: "rd", avenue: "ave", boulevard: "blvd", drive: "dr",
  lane: "ln", court: "ct", place: "pl", parkway: "pkwy", highway: "hwy",
  terrace: "ter", circle: "cir", square: "sq", trail: "trl", saint: "st",
  mount: "mt", center: "ctr",
  first: "1st", second: "2nd", third: "3rd", fourth: "4th", fifth: "5th",
  sixth: "6th", seventh: "7th", eighth: "8th", ninth: "9th", tenth: "10th",
  eleventh: "11th", twelfth: "12th", thirteenth: "13th", fourteenth: "14th",
  fifteenth: "15th", sixteenth: "16th", seventeenth: "17th",
  eighteenth: "18th", nineteenth: "19th", twentieth: "20th",
};
const OTHER = new Map();
for (const [long, short] of Object.entries(SHORT)) {
  OTHER.set(long, [...(OTHER.get(long) ?? []), short]);
  OTHER.set(short, [...(OTHER.get(short) ?? []), long]);
}

/// The other forms of a name's words, for the index beside the name.
export function variants(name) {
  const words = name.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const alt = new Set(words.flatMap((w) => OTHER.get(w) ?? []));
  for (const w of words) alt.delete(w);
  return [...alt].join(" ");
}

// One place with one name is kept once within this distance: OSM often
// tags an address on a node and again on its building.
const SAME_M = 150;
// Street points for reverse lookups, at most this far apart.
const STEP_M = 50;
const M_PER_DEG = 111195;

const metres = (a, b) =>
  Math.hypot((a.lon - b.lon) * M_PER_DEG * Math.cos((a.lat * Math.PI) / 180), (a.lat - b.lat) * M_PER_DEG);

function centre(g) {
  const ring =
    g.type === "Point" ? [g.coordinates]
    : g.type === "LineString" ? [g.coordinates[Math.floor(g.coordinates.length / 2)]]
    : g.type === "Polygon" ? g.coordinates[0]
    : g.type === "MultiPolygon" ? g.coordinates[0][0]
    : null;
  if (!ring?.length) return null;
  const n = ring.length;
  return [ring.reduce((s, c) => s + c[0], 0) / n, ring.reduce((s, c) => s + c[1], 0) / n];
}

function along(line) {
  const out = [];
  for (let i = 0; i < line.length; i++) {
    out.push(line[i]);
    if (i + 1 === line.length) break;
    const [x0, y0] = line[i], [x1, y1] = line[i + 1];
    const kx = M_PER_DEG * Math.cos((y0 * Math.PI) / 180);
    const m = Math.hypot((x1 - x0) * kx, (y1 - y0) * M_PER_DEG);
    for (let k = 1; k * STEP_M < m; k++) {
      const t = (k * STEP_M) / m;
      out.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
    }
  }
  return out;
}

/// Each place: { layer, name, locality, lon, lat, searchable }.
export function placesOf(features) {
  const places = [];
  const seen = new Set();
  const kept = new Map();
  const streets = new Map();
  const add = (p) => {
    if (p.layer === "street" && !p.searchable) {
      const key = `${p.name}|${p.lon.toFixed(5)}|${p.lat.toFixed(5)}`;
      if (seen.has(key)) return;
      seen.add(key);
    } else {
      const key = `${p.layer}|${p.name}`;
      const near = kept.get(key) ?? [];
      if (near.some((q) => metres(p, q) < SAME_M)) return;
      near.push(p);
      kept.set(key, near);
    }
    places.push(p);
  };
  for (const f of features) {
    const t = f.properties ?? {};
    const g = f.geometry;
    if (!g) continue;
    const at = centre(g);
    if (!at) continue;
    const [lon, lat] = at;
    const locality = t["addr:city"] ?? null;
    if (t["addr:housenumber"] && t["addr:street"]) {
      add({ layer: "address", name: `${t["addr:housenumber"]} ${t["addr:street"]}`, locality, lon, lat, searchable: 1 });
    }
    if (!t.name) continue;
    if (t.highway && STREETS.has(t.highway) && g.type === "LineString") {
      // A searchable point for each street name in each 2 km square (one
      // in each town survives, below), and a point every 50 m along it
      // for reverse lookups.
      const key = `${t.name}|${Math.floor(lat / 0.02)}|${Math.floor(lon / 0.02)}`;
      if (!streets.has(key)) streets.set(key, { name: t.name, lon, lat });
      for (const [x, y] of along(g.coordinates))
        add({ layer: "street", name: t.name, locality: null, lon: x, lat: y, searchable: 0 });
    } else if (t.place && (LOCALITIES.has(t.place) || NEIGHBOURHOODS.has(t.place))) {
      add({ layer: LOCALITIES.has(t.place) ? "locality" : "neighbourhood", name: t.name, locality: null, lon, lat, searchable: 1 });
    } else if (VENUES.some((k) => t[k] && !NOT_VENUES.has(t[k])) && !t.public_transport) {
      add({ layer: "venue", name: t.name, locality, lon, lat, searchable: 1 });
    }
  }
  for (const s of streets.values())
    add({ layer: "street", name: s.name, locality: null, lon: s.lon, lat: s.lat, searchable: 1 });

  // A place with no city of its own takes the commonest city of the
  // addresses in its 2 km square.
  const cities = new Map();
  for (const p of places) {
    if (p.layer !== "address" || !p.locality) continue;
    const k = `${Math.floor(p.lat / 0.02)}|${Math.floor(p.lon / 0.02)}`;
    const counts = cities.get(k) ?? new Map();
    counts.set(p.locality, (counts.get(p.locality) ?? 0) + 1);
    cities.set(k, counts);
  }
  for (const p of places) {
    if (p.locality || p.layer === "locality") continue;
    const counts = cities.get(`${Math.floor(p.lat / 0.02)}|${Math.floor(p.lon / 0.02)}`);
    if (counts) p.locality = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  }
  // A street is one answer in each town, however long it is.
  const streetIn = new Set();
  return places.filter((p) => {
    if (p.layer !== "street" || !p.searchable) return true;
    const key = `${p.name}|${p.locality}`;
    if (streetIn.has(key)) return false;
    streetIn.add(key);
    return true;
  });
}

const q = (s) => (s == null ? "NULL" : `'${String(s).replaceAll("'", "''")}'`);

export function sqlOf(places) {
  const out = [
    "DROP TABLE IF EXISTS place_text;",
    "DROP TABLE IF EXISTS place;",
    "CREATE TABLE place (id INTEGER PRIMARY KEY, layer TEXT NOT NULL, name TEXT NOT NULL, locality TEXT, lon REAL NOT NULL, lat REAL NOT NULL, cell INTEGER NOT NULL, searchable INTEGER NOT NULL);",
    // The text searched is the name and its words' other forms, never
    // the town: "vancouver" would match every place in Vancouver.
    "CREATE VIRTUAL TABLE place_text USING fts5(name, alt, content='', tokenize='unicode61 remove_diacritics 2');",
  ];
  // D1 refuses a statement over 100 KB.
  const rows = places.map((p, i) => ({ ...p, id: i + 1 }));
  for (let i = 0; i < rows.length; i += 300) {
    const batch = rows.slice(i, i + 300);
    out.push(`INSERT INTO place VALUES ${batch.map((p) =>
      `(${p.id},${q(p.layer)},${q(p.name)},${q(p.locality)},${p.lon.toFixed(6)},${p.lat.toFixed(6)},${cellOf(p.lon, p.lat)},${p.searchable})`).join(",")};`);
    const text = batch.filter((p) => p.searchable);
    if (text.length)
      out.push(`INSERT INTO place_text(rowid, name, alt) VALUES ${text.map((p) =>
        `(${p.id},${q(p.name)},${q(variants(p.name))})`).join(",")};`);
  }
  out.push("CREATE INDEX place_cell ON place(cell);");
  return out.join("\n") + "\n";
}

async function* lines(path) {
  for await (const line of createInterface({ input: createReadStream(path) })) {
    const s = line.replace(/^\x1e/, "").trim();
    if (s) yield JSON.parse(s);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [input, output] = process.argv.slice(2);
  const features = [];
  for await (const f of lines(input)) features.push(f);
  const places = placesOf(features);
  writeFileSync(output, sqlOf(places));
  const by = {};
  for (const p of places) by[p.layer] = (by[p.layer] ?? 0) + 1;
  console.log(`geocoder: ${output}`, by);
}
