// The main thread's side of caps-run's bus worker (worker.ts).

import { Worker } from "node:worker_threads";
import type { BusReply, BusRequest } from "../../web/src/core/bus.ts";

export function nodeBus(): {
  call: (request: BusRequest) => Promise<BusReply>;
  terminate: () => Promise<number>;
  failed: Promise<never>;
} {
  const worker = new Worker(new URL("./worker.ts", import.meta.url));
  let next = 0;
  const pending = new Map<number, (reply: BusReply) => void>();
  worker.on("message", ({ id, reply }: { id: number; reply: BusReply }) => {
    const resolve = pending.get(id);
    pending.delete(id);
    resolve?.(reply);
  });
  const failed = new Promise<never>((_, reject) => worker.on("error", reject));
  failed.catch(() => {});
  return {
    call: (request) =>
      new Promise((resolve) => {
        const id = next++;
        pending.set(id, resolve);
        worker.postMessage({ id, request });
      }),
    terminate: () => worker.terminate(),
    failed,
  };
}
