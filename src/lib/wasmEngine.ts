interface NirmanaWasmExports {
  memory: WebAssembly.Memory;
  engine_version: () => number;
  alloc_f64: (len: number) => number;
  free_f64: (ptr: number, len: number) => void;
  distort_points_batch: (
    ptr: number,
    pointCount: number,
    mode: number,
    strength: number,
    cx: number,
    cy: number,
    maxR: number,
  ) => void;
  optical_deform_batch?: (
    ptr: number,
    pointCount: number,
    mode: number,
    strength: number,
    frequency: number,
    canvasW: number,
    canvasH: number,
  ) => void;
}

let wasmExports: NirmanaWasmExports | null = null;
let wasmInitPromise: Promise<boolean> | null = null;

export function isWasmEngineActive(): boolean {
  return wasmExports !== null;
}

export async function initWasmEngine(): Promise<boolean> {
  if (wasmExports) return true;
  if (wasmInitPromise) return wasmInitPromise;
  if (typeof window === "undefined" || typeof WebAssembly === "undefined") {
    return false;
  }

  wasmInitPromise = (async () => {
    try {
      const res = await fetch("/nirmana_engine.wasm");
      if (!res.ok) return false;
      const ct = res.headers.get("content-type") || "";
      if (ct.includes("text/html")) return false;

      let instance: WebAssembly.Instance;
      if (typeof WebAssembly.instantiateStreaming === "function" && ct.includes("application/wasm")) {
        const result = await WebAssembly.instantiateStreaming(res, {});
        instance = result.instance;
      } else {
        const bytes = await res.arrayBuffer();
        const result = await WebAssembly.instantiate(bytes, {});
        instance = result.instance;
      }

      const exp = instance.exports as unknown as Partial<NirmanaWasmExports>;
      if (
        exp &&
        exp.memory instanceof WebAssembly.Memory &&
        typeof exp.alloc_f64 === "function" &&
        typeof exp.free_f64 === "function" &&
        typeof exp.distort_points_batch === "function"
      ) {
        wasmExports = exp as NirmanaWasmExports;
        return true;
      }
      return false;
    } catch {
      return false;
    }
  })();

  return wasmInitPromise;
}

export function distortPointsWithWasm(
  points: ReadonlyArray<{ x: number; y: number }>,
  mode: "bulge" | "pinch" | "swirl",
  strength: number,
  cx: number,
  cy: number,
  maxR: number,
): Array<{ x: number; y: number }> | null {
  if (!wasmExports || points.length === 0) return null;
  const exp = wasmExports;
  const count = points.length;
  const f64Len = count * 2;
  const ptr = exp.alloc_f64(f64Len);
  if (!ptr) return null;

  try {
    const view = new Float64Array(exp.memory.buffer, ptr, f64Len);
    for (let i = 0; i < count; i++) {
      view[i * 2] = points[i].x;
      view[i * 2 + 1] = points[i].y;
    }
    const modeCode = mode === "bulge" ? 0 : mode === "pinch" ? 1 : 2;
    exp.distort_points_batch(ptr, count, modeCode, strength, cx, cy, maxR);
    const outView = new Float64Array(exp.memory.buffer, ptr, f64Len);
    const out: Array<{ x: number; y: number }> = new Array(count);
    for (let i = 0; i < count; i++) {
      out[i] = { x: outView[i * 2], y: outView[i * 2 + 1] };
    }
    return out;
  } catch {
    return null;
  } finally {
    exp.free_f64(ptr, f64Len);
  }
}

export function opticalDeformPointsWithWasm(
  points: ReadonlyArray<{ x: number; y: number }>,
  mode: "wave-h" | "wave-v" | "ripple" | "bulge" | "pinch" | "swirl",
  strength: number,
  frequency: number,
  canvasWidth: number,
  canvasHeight: number,
): Array<{ x: number; y: number }> | null {
  if (!wasmExports || typeof wasmExports.optical_deform_batch !== "function" || points.length === 0) {
    return null;
  }
  const exp = wasmExports;
  const count = points.length;
  const f64Len = count * 2;
  const ptr = exp.alloc_f64(f64Len);
  if (!ptr) return null;

  try {
    const view = new Float64Array(exp.memory.buffer, ptr, f64Len);
    for (let i = 0; i < count; i++) {
      view[i * 2] = points[i].x;
      view[i * 2 + 1] = points[i].y;
    }
    const modeCode =
      mode === "wave-h" ? 0
      : mode === "wave-v" ? 1
      : mode === "ripple" ? 2
      : mode === "bulge" ? 3
      : mode === "pinch" ? 4
      : 5;
    exp.optical_deform_batch!(ptr, count, modeCode, strength, frequency, canvasWidth, canvasHeight);
    const outView = new Float64Array(exp.memory.buffer, ptr, f64Len);
    const out: Array<{ x: number; y: number }> = new Array(count);
    for (let i = 0; i < count; i++) {
      out[i] = { x: outView[i * 2], y: outView[i * 2 + 1] };
    }
    return out;
  } catch {
    return null;
  } finally {
    exp.free_f64(ptr, f64Len);
  }
}
