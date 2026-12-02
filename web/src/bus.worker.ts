// The browser's adapter over the bus (src/core/bus.ts). The design is in
// docs/architecture/web.md, "The bus worker".

/// <reference lib="webworker" />

import type { CapManifest } from "./types/cap_abi/CapManifest";
import { bus, type BusRequest, type BusReply } from "./core/bus.ts";

type WorkerRequest = { type: "init"; base: string } | BusRequest;

let handle: ((request: BusRequest) => Promise<BusReply>) | null = null;

// The request names the page (`?ui=<id>`). The service worker answers only
// its offline pages' manifest from its precache and any other page's from
// the network (web/service-worker.js).
function fetched(base: string) {
  return bus({
    manifest: async (ui) => {
      const url = new URL("caps/manifest.json", base);
      if (ui) url.searchParams.set("ui", ui);
      return (await (await fetch(url)).json()) as CapManifest;
    },
    bytes: async (url) =>
      new Uint8Array(await (await fetch(new URL(url, base))).arrayBuffer()),
  });
}

async function answer(request: WorkerRequest): Promise<BusReply> {
  if (request.type === "init") {
    handle = fetched(request.base);
    return { ok: null };
  }
  if (!handle) throw new Error("the bus worker was not given its base");
  return handle(request);
}

self.onmessage = (
  event: MessageEvent<{ id: number; request: WorkerRequest }>,
) => {
  const { id, request } = event.data;
  answer(request).then(
    (reply) => self.postMessage({ id, reply }),
    (error: unknown) =>
      self.postMessage({
        id,
        reply: {
          error: error instanceof Error ? error.message : String(error),
        },
      }),
  );
};
