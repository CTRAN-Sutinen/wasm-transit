// caps-run's Node adapter over the bus (web/src/core/bus.ts), in a worker
// thread so the runner can terminate a runaway computation. That is the
// wall-clock half of metering. The no-import wasm sandbox is the other
// half. The modules come from the registry, each checked against its pin.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parentPort } from "node:worker_threads";
import { bus, type BusRequest } from "../../web/src/core/bus.ts";
import { REGISTRY, registryManifest } from "./registry.ts";

const handle = bus({
  manifest: async () => registryManifest(),
  bytes: async (url) => readFileSync(join(REGISTRY, url)),
});

parentPort!.on("message", ({ id, request }: { id: number; request: BusRequest }) => {
  handle(request).then(
    (reply) => parentPort!.postMessage({ id, reply }),
    (error: unknown) =>
      parentPort!.postMessage({ id, reply: { error: error instanceof Error ? error.message : String(error) } }),
  );
});
