// The journal (docs/architecture/registry.md, "The journal"): a line for
// each module call, as hashes, and each request's bytes once by hash. The
// browser's bus and caps-run write it through this file. A line's place is
// taken when the module answers, so the lines keep the order of the calls
// while their hashes are computed.

import { sha256 } from "./sha256.ts";
import { unknownDocument } from "../refusals.ts";

export type JournalCall = {
  instance: string;
  cap: string;
  // The hash of the module bytes that answered.
  module: string;
  call: "json" | number;
  // For the reader. A JSON call's name is read from its request.
  op?: string | null;
  payload: Uint8Array;
  outcome: string;
};

export type JournalLine = {
  run: string;
  instance: string;
  cap: string;
  module: string;
  call: "json" | number;
  op: string | null;
  request: string;
  output: string;
};

// The engine writes `cap` (in a linked assembly) and `op` first.
const OP_NAME = /^\{(?:"cap":"[a-z_]+",)?"op":"([a-z_]+)"/;

export class Journal {
  readonly run: string;
  #lines: (string | null)[] = [];
  #blobs = new Map<string, Uint8Array>();
  #pending: Promise<void>[] = [];

  constructor(run: string) {
    this.run = run;
  }

  // A refusal of an unknown document is not journaled, because the host
  // recovers from it by registering the document.
  record(c: JournalCall): void {
    if (unknownDocument(c.outcome)) return;
    const slot = this.#lines.push(null) - 1;
    const op =
      c.op !== undefined
        ? c.op
        : c.call === "json"
          ? (OP_NAME.exec(
              new TextDecoder().decode(c.payload.subarray(0, 120)),
            )?.[1] ?? null)
          : `bulk ${c.call}`;
    this.#pending.push(
      (async () => {
        const request = await sha256(c.payload);
        this.#blobs.set(request, c.payload);
        const line: JournalLine = {
          run: this.run,
          instance: c.instance,
          cap: c.cap,
          module: c.module,
          call: c.call,
          op,
          request,
          output: await sha256(c.outcome),
        };
        this.#lines[slot] = JSON.stringify(line);
      })(),
    );
  }

  // What is recorded so far, and empties the journal.
  async take(): Promise<{ lines: string[]; blobs: Map<string, Uint8Array> }> {
    await Promise.all(this.#pending);
    const taken = {
      lines: this.#lines.filter((l): l is string => l !== null),
      blobs: this.#blobs,
    };
    this.#lines = [];
    this.#blobs = new Map();
    this.#pending = [];
    return taken;
  }

  async read(): Promise<{ lines: string[]; blobs: Map<string, Uint8Array> }> {
    await Promise.all(this.#pending);
    return {
      lines: this.#lines.filter((l): l is string => l !== null),
      blobs: new Map(this.#blobs),
    };
  }
}
