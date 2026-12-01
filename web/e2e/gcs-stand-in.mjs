// A Cloud Storage stand-in for the e2e suite, held in memory: the JSON API
// calls that server/store/gcs.go makes, and no others. A server and the
// store tool (`store move`) reach one bucket through it, by
// STORAGE_EMULATOR_HOST, so a spec can move a log's boundary under a
// running server. The conditional create (ifGenerationMatch=0) is the
// only condition, as the store assumes of any bucket.
//
//   node e2e/gcs-stand-in.mjs <port>

import http from "node:http";

const port = Number(process.argv[2] ?? 8096);
const objects = new Map(); // "<bucket>/<name>" -> {data, metadata, generation, updated}
let generation = 0;

function reply(res, status, body, headers = {}) {
  const data =
    body === undefined
      ? Buffer.alloc(0)
      : Buffer.isBuffer(body)
        ? body
        : Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    "Content-Type": Buffer.isBuffer(body)
      ? "application/octet-stream"
      : "application/json",
    ...headers,
  });
  res.end(data);
}

const fail = (res, status, message) =>
  reply(res, status, { error: { code: status, message } });

function resource(o, bucket, name) {
  return {
    kind: "storage#object",
    bucket,
    name,
    generation: String(o.generation),
    updated: o.updated,
    size: String(o.data.length),
    metadata: o.metadata,
  };
}

// The upload's body is multipart/related: the object's JSON resource,
// then its bytes.
function parts(body, boundary) {
  const sep = Buffer.from(`--${boundary}`);
  const out = [];
  let at = body.indexOf(sep);
  while (at !== -1) {
    const next = body.indexOf(sep, at + sep.length);
    if (next === -1) break;
    const part = body.subarray(at + sep.length, next);
    const split = part.indexOf("\r\n\r\n");
    if (split !== -1) out.push(part.subarray(split + 4, part.length - 2));
    at = next;
  }
  return out;
}

http
  .createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const url = new URL(req.url, "http://stand-in");
      const body = Buffer.concat(chunks);
      const q = url.searchParams;
      let m;
      if (
        req.method === "POST" &&
        (m = url.pathname.match(/^\/upload\/storage\/v1\/b\/([^/]+)\/o$/))
      ) {
        const bucket = decodeURIComponent(m[1]);
        const boundary = /boundary=([^;]+)/.exec(
          req.headers["content-type"] ?? "",
        )?.[1];
        const [head, data] = boundary ? parts(body, boundary) : [];
        if (!head || !data) return fail(res, 400, "not a multipart upload");
        const meta = JSON.parse(head.toString());
        const key = `${bucket}/${meta.name}`;
        if (q.get("ifGenerationMatch") === "0" && objects.has(key))
          return fail(res, 412, "conditionNotMet");
        const o = {
          data: Buffer.from(data),
          metadata: meta.metadata ?? {},
          generation: ++generation,
          updated: new Date().toISOString(),
        };
        objects.set(key, o);
        return reply(res, 200, resource(o, bucket, meta.name));
      }
      if ((m = url.pathname.match(/^\/storage\/v1\/b\/([^/]+)\/o$/))) {
        const bucket = decodeURIComponent(m[1]);
        const prefix = q.get("prefix") ?? "";
        const from = q.get("startOffset") ?? "";
        const items = [...objects.entries()]
          .filter(([k]) => k.startsWith(`${bucket}/`))
          .map(([k, o]) => [k.slice(bucket.length + 1), o])
          .filter(([name]) => name.startsWith(prefix) && name >= from)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([name, o]) => ({ name, updated: o.updated }));
        return reply(res, 200, { items });
      }
      if ((m = url.pathname.match(/^\/storage\/v1\/b\/([^/]+)\/o\/(.+)$/))) {
        const bucket = decodeURIComponent(m[1]);
        const name = decodeURIComponent(m[2]);
        const o = objects.get(`${bucket}/${name}`);
        if (req.method === "DELETE") {
          if (!o) return fail(res, 404, "not found");
          objects.delete(`${bucket}/${name}`);
          return reply(res, 204);
        }
        if (!o) return fail(res, 404, "not found");
        const at = q.get("generation");
        if (at && at !== String(o.generation))
          return fail(res, 404, "no such generation");
        if (q.get("alt") === "media")
          return reply(res, 200, o.data, {
            "X-Goog-Generation": String(o.generation),
          });
        return reply(res, 200, resource(o, bucket, name));
      }
      // Every bucket exists: the contract suite asks for its own.
      if (req.method === "POST" && url.pathname === "/storage/v1/b")
        return reply(res, 200, { name: JSON.parse(body.toString() || "{}").name });
      if (url.pathname === "/healthz") return reply(res, 200, { ok: true });
      fail(res, 404, `the stand-in does not serve ${req.method} ${url.pathname}`);
    });
  })
  .listen(port, "127.0.0.1");
