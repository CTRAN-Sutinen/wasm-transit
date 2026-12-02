// The browser's engine: the engine core (src/core/engine.ts) connected to
// the bus worker and to the page's own deployment. The design is in
// docs/architecture/web.md, "The engine".

import { call } from "./bus";
import { connect, inspection, journal, startJournal as start } from "./core/engine.ts";

export * from "./core/engine.ts";

// The deployment's paths resolve against the page, as a relative fetch
// does.
connect({ bus: call, base: () => document.baseURI });

if (typeof window !== "undefined") window.__bus = inspection;

export async function startJournal(): Promise<void> {
  await start(`${new Date().toISOString()}-page`);
}

// The bundle that caps-run replays (`caps-run replay FILE.json`), its
// blobs as base64.
export async function readJournal(): Promise<{
  journal: string;
  blobs: Record<string, string>;
}> {
  const read = await journal();
  const base64 = (bytes: Uint8Array): string => {
    let text = "";
    for (let i = 0; i < bytes.length; i += 0x8000)
      text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(text);
  };
  return {
    journal: read.journal,
    blobs: Object.fromEntries(
      Object.entries(read.blobs).map(([hash, bytes]) => [hash, base64(bytes)]),
    ),
  };
}
