// Only the engine (src/engine.ts) imports this file. It carries the core's
// bus requests (src/core/bus.ts) to the bus worker.

import type { BusRequest, BusReply } from "./core/bus.ts";

let worker: Worker | null = null;
let next = 0;
const pending = new Map<number, (reply: BusReply) => void>();

function bus(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./bus.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (
      event: MessageEvent<{ id: number; reply: BusReply }>,
    ) => {
      const resolve = pending.get(event.data.id);
      pending.delete(event.data.id);
      resolve?.(event.data.reply);
    };
    // Asset urls resolve against the page, not the worker's script.
    worker.postMessage({
      id: next++,
      request: { type: "init", base: document.baseURI },
    });
  }
  return worker;
}

export function call(request: BusRequest): Promise<BusReply> {
  const id = next++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    bus().postMessage({ id, request });
  });
}
