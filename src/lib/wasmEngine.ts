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
  find_enclosed_region_wasm?: (
    segPtr: number,
    segCount: number,
    clickX: number,
    clickY: number,
    outPtr: number,
    maxOutPts: number,
  ) => number;
  nearest_structural_vertex_wasm?: (
    segPtr: number,
    segCount: number,
    tapX: number,
    tapY: number,
    outPtr: number,
  ) => number;
  cast_ray_nearest_wasm?: (
    segPtr: number,
    segCount: number,
    originX: number,
    originY: number,
    ux: number,
    uy: number,
    outPtr: number,
  ) => number;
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

export function findEnclosedRegionWithWasm(
  clickPoint: { x: number; y: number },
  segments: ReadonlyArray<{ x1: number; y1: number; x2: number; y2: number }>,
): Array<{ x: number; y: number }> | null | undefined {
  if (
    !wasmExports ||
    typeof wasmExports.find_enclosed_region_wasm !== "function" ||
    segments.length < 3
  ) {
    return undefined;
  }

  const exp = wasmExports;
  const segCount = segments.length;
  const segF64Len = segCount * 4;
  const maxOutPts = 2048;
  const outF64Len = maxOutPts * 2;

  const segPtr = exp.alloc_f64(segF64Len);
  const outPtr = exp.alloc_f64(outF64Len);
  if (!segPtr || !outPtr) {
    if (segPtr) exp.free_f64(segPtr, segF64Len);
    if (outPtr) exp.free_f64(outPtr, outF64Len);
    return undefined;
  }

  try {
    const segView = new Float64Array(exp.memory.buffer, segPtr, segF64Len);
    for (let i = 0; i < segCount; i++) {
      const s = segments[i];
      const base = i * 4;
      segView[base] = s.x1;
      segView[base + 1] = s.y1;
      segView[base + 2] = s.x2;
      segView[base + 3] = s.y2;
    }

    const ptCount = exp.find_enclosed_region_wasm!(
      segPtr,
      segCount,
      clickPoint.x,
      clickPoint.y,
      outPtr,
      maxOutPts,
    );

    if (ptCount === 0xffffffff) {
      return undefined;
    }
    if (ptCount === 0) {
      return null;
    }

    const outView = new Float64Array(exp.memory.buffer, outPtr, ptCount * 2);
    const poly: Array<{ x: number; y: number }> = new Array(ptCount);
    for (let i = 0; i < ptCount; i++) {
      poly[i] = { x: outView[i * 2], y: outView[i * 2 + 1] };
    }
    return poly;
  } catch {
    return undefined;
  } finally {
    exp.free_f64(segPtr, segF64Len);
    exp.free_f64(outPtr, outF64Len);
  }
}

export function nearestStructuralVertexWithWasm(
  tapPoint: { x: number; y: number },
  segs: ReadonlyArray<{ a: { x: number; y: number }; b: { x: number; y: number } }>,
): { x: number; y: number } | null | undefined {
  if (
    !wasmExports ||
    typeof wasmExports.nearest_structural_vertex_wasm !== "function" ||
    segs.length === 0
  ) {
    return undefined;
  }
  const exp = wasmExports;
  const segCount = segs.length;
  const segF64Len = segCount * 4;
  const segPtr = exp.alloc_f64(segF64Len);
  const outPtr = exp.alloc_f64(2);
  if (!segPtr || !outPtr) {
    if (segPtr) exp.free_f64(segPtr, segF64Len);
    if (outPtr) exp.free_f64(outPtr, 2);
    return undefined;
  }
  try {
    const segView = new Float64Array(exp.memory.buffer, segPtr, segF64Len);
    for (let i = 0; i < segCount; i++) {
      const s = segs[i];
      const base = i * 4;
      segView[base] = s.a.x;
      segView[base + 1] = s.a.y;
      segView[base + 2] = s.b.x;
      segView[base + 3] = s.b.y;
    }
    const ok = exp.nearest_structural_vertex_wasm!(segPtr, segCount, tapPoint.x, tapPoint.y, outPtr);
    if (!ok) return null;
    const outView = new Float64Array(exp.memory.buffer, outPtr, 2);
    return { x: outView[0], y: outView[1] };
  } catch {
    return undefined;
  } finally {
    exp.free_f64(segPtr, segF64Len);
    exp.free_f64(outPtr, 2);
  }
}

export function castRayNearestWithWasm(
  origin: { x: number; y: number },
  ux: number,
  uy: number,
  segs: ReadonlyArray<{ a: { x: number; y: number }; b: { x: number; y: number } }>,
): { t: number; pt: { x: number; y: number }; segIndex: number } | null | undefined {
  if (
    !wasmExports ||
    typeof wasmExports.cast_ray_nearest_wasm !== "function" ||
    segs.length === 0
  ) {
    return undefined;
  }
  const exp = wasmExports;
  const segCount = segs.length;
  const segF64Len = segCount * 4;
  const segPtr = exp.alloc_f64(segF64Len);
  const outPtr = exp.alloc_f64(4);
  if (!segPtr || !outPtr) {
    if (segPtr) exp.free_f64(segPtr, segF64Len);
    if (outPtr) exp.free_f64(outPtr, 4);
    return undefined;
  }
  try {
    const segView = new Float64Array(exp.memory.buffer, segPtr, segF64Len);
    for (let i = 0; i < segCount; i++) {
      const s = segs[i];
      const base = i * 4;
      segView[base] = s.a.x;
      segView[base + 1] = s.a.y;
      segView[base + 2] = s.b.x;
      segView[base + 3] = s.b.y;
    }
    const ok = exp.cast_ray_nearest_wasm!(segPtr, segCount, origin.x, origin.y, ux, uy, outPtr);
    if (!ok) return null;
    const outView = new Float64Array(exp.memory.buffer, outPtr, 4);
    return {
      t: outView[0],
      pt: { x: outView[1], y: outView[2] },
      segIndex: Math.round(outView[3]),
    };
  } catch {
    return undefined;
  } finally {
    exp.free_f64(segPtr, segF64Len);
    exp.free_f64(outPtr, 4);
  }
}
