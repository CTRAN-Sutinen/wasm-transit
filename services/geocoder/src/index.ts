// The regional geocoder (docs/architecture/web.md, "External
// services"). It answers in the GeoJSON shape that the pages read.

import searchSql from "./search.sql";
import reverseSql from "./reverse.sql";

interface Env {
  DB: D1Database;
  ALLOWED_ORIGINS?: string;
}

type Row = {
  id: number;
  layer: string;
  name: string;
  locality: string | null;
  lon: number;
  lat: number;
  d2?: number;
};

// Mirrors build.mjs: a cell is 0.005° square.
const CELL = 0.005;
const cellOf = (lon: number, lat: number) =>
  (Math.floor(lat / CELL) + 40000) * 100000 + Math.floor(lon / CELL) + 40000;
const M_PER_DEG = 111195;
// D-37: the nearest address, venue, or street within 250 m.
const REVERSE_RADIUS_M = 250;
const SIZE = { autocomplete: 5, search: 5, reverse: 1 } as const;
const MAX_SIZE = 20;

const kx = (lat: number) => M_PER_DEG * Math.cos((lat * Math.PI) / 180);

/// Every word must match. With `prefix`, the last may be the start of one.
/// A label reads "name, town" and the index holds names, so the words
/// after a comma are not asked.
export function ftsQuery(text: string, prefix: boolean): string | null {
  const words = text.split(",")[0].toLowerCase().match(/[\p{L}\p{N}]+/gu);
  if (!words) return null;
  return words
    .map((w, i) => `"${w}"${prefix && i === words.length - 1 ? "*" : ""}`)
    .join(" ");
}

function feature(r: Row) {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [r.lon, r.lat] },
    properties: {
      gid: `${r.layer}:${r.id}`,
      layer: r.layer,
      name: r.name,
      label: r.locality ? `${r.name}, ${r.locality}` : r.name,
      ...(r.locality ? { locality: r.locality } : {}),
      ...(r.d2 != null ? { distance: Math.round(Math.sqrt(r.d2)) / 1000 } : {}),
    },
  };
}

function num(v: string | null): number | null {
  if (v == null || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function answer(url: URL, env: Env): Promise<Response> {
  const op = url.pathname.replace(/^\/(v1\/)?/, "");
  if (op !== "autocomplete" && op !== "search" && op !== "reverse")
    return new Response("not found", { status: 404 });
  const p = url.searchParams;
  const size = Math.min(MAX_SIZE, Math.max(1, num(p.get("size")) ?? SIZE[op]));
  let rows: Row[] = [];
  if (op === "reverse") {
    const lat = num(p.get("point.lat"));
    const lon = num(p.get("point.lon"));
    if (lat == null || lon == null)
      return new Response("point.lat and point.lon are required", { status: 400 });
    const cells: number[] = [];
    for (const dy of [-1, 0, 1])
      for (const dx of [-1, 0, 1]) cells.push(cellOf(lon + dx * CELL, lat + dy * CELL));
    rows = (
      await env.DB.prepare(reverseSql)
        .bind(lat, lon, kx(lat), JSON.stringify(cells), REVERSE_RADIUS_M, size)
        .all<Row>()
    ).results;
  } else {
    const match = ftsQuery(p.get("text") ?? "", op === "autocomplete");
    if (match) {
      const lat = num(p.get("focus.point.lat"));
      const lon = num(p.get("focus.point.lon"));
      const focused = lat != null && lon != null;
      rows = (
        await env.DB.prepare(searchSql)
          .bind(match, focused ? lat : null, focused ? lon : null, focused ? kx(lat) : 0, size)
          .all<Row>()
      ).results;
    }
  }
  return Response.json({ type: "FeatureCollection", features: rows.map(feature) });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const resp =
      request.method === "GET" || request.method === "HEAD"
        ? await answer(new URL(request.url), env)
        : new Response("method not allowed", { status: 405 });
    const origin = request.headers.get("Origin");
    const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim());
    const headers = new Headers(resp.headers);
    if (origin && (allowed.includes("*") || allowed.includes(origin)))
      headers.set("Access-Control-Allow-Origin", allowed.includes("*") ? "*" : origin);
    headers.set("Vary", "Origin");
    return new Response(resp.body, { status: resp.status, headers });
  },
};
