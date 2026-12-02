// The module ABI (docs/architecture/bus.md): four exports and no imports.
// This file is the only code that drives them. The browser's bus worker,
// caps-run, and the module gates load modules through it, and
// web/gates/parity.mjs fails a copy anywhere else in the tree. It imports
// only sha256.ts, so Node runs it with no build.

import { sha256 } from "./sha256.ts";

export const KERNEL_VERSION = 1;

export type Module = WebAssembly.Module;

// crates/cap-abi/src/registry.rs and kernel.rs. A kind's load code comes
// from the manifest's kernel_ops.
export const OP_EVICT = 257;
export const OP_HELD = 258;
export const OP_ABOUT = 268;

type Exports = {
  memory: WebAssembly.Memory;
  transit_alloc(len: number): number;
  transit_free(ptr: number, len: number): void;
  transit_invoke(ptr: number, len: number): number;
  transit_invoke_bytes(op: number, ptr: number, len: number): number;
};

function refuseImports(module: WebAssembly.Module, name: string): void {
  if (WebAssembly.Module.imports(module).length !== 0)
    throw new Error(`module ${name} has imports — refusing`);
}

// Synchronous, for the Node gates. The browser compiles through `pinned`.
export function compile(bytes: Uint8Array, name = "?"): WebAssembly.Module {
  const module = new WebAssembly.Module(bytes as Uint8Array<ArrayBuffer>);
  refuseImports(module, name);
  return module;
}

// Null `pin` takes the bytes as they are (a candidate module in a replay).
export async function pinned(
  bytes: Uint8Array,
  pin: string | null,
  name = "?",
): Promise<{ module: WebAssembly.Module; hash: string }> {
  const hash = await sha256(bytes);
  if (pin !== null && hash !== pin)
    throw new Error(`module ${name} hash mismatch: the bytes are ${hash}, the pin is ${pin}`);
  const module = await WebAssembly.compile(bytes as Uint8Array<ArrayBuffer>);
  refuseImports(module, name);
  return { module, hash };
}

export function exportsInvoke(module: WebAssembly.Module): boolean {
  return WebAssembly.Module.exports(module).some((e) => e.name === "transit_invoke");
}

// An answer is the module's outcome text, `{"ok":…}` or `{"error":…}`. A
// host keeps it as text, because a parsed real-size answer is millions of
// objects.
export class Instance {
  readonly #exports: Exports;

  constructor(module: WebAssembly.Module) {
    this.#exports = new WebAssembly.Instance(module, {})
      .exports as unknown as Exports;
  }

  get memory(): number {
    return this.#exports.memory.buffer.byteLength;
  }

  json(request: Uint8Array): string {
    return this.#call(request, (ptr, len) =>
      this.#exports.transit_invoke(ptr, len),
    );
  }

  text(request: string): string {
    return this.json(new TextEncoder().encode(request));
  }

  // A capability's bulk op in a linked assembly carries its index in the
  // high 16 bits. Kernel ops start at 256.
  bytes(op: number, payload: Uint8Array): string {
    return this.#call(payload, (ptr, len) =>
      this.#exports.transit_invoke_bytes(op, ptr, len),
    );
  }

  #call(payload: Uint8Array, enter: (ptr: number, len: number) => number): string {
    const wasm = this.#exports;
    const ptr = wasm.transit_alloc(payload.length);
    new Uint8Array(wasm.memory.buffer, ptr, payload.length).set(payload);
    const outPtr = enter(ptr, payload.length);
    wasm.transit_free(ptr, payload.length);
    const len = new DataView(wasm.memory.buffer).getUint32(outPtr, true);
    const text = new TextDecoder().decode(
      new Uint8Array(wasm.memory.buffer, outPtr + 4, len),
    );
    wasm.transit_free(outPtr, len + 4);
    return text;
  }
}

// For the gates: one module's instance from its bytes, with no pin.
export function open(bytes: Uint8Array, name = "?"): Instance {
  return new Instance(compile(bytes, name));
}
