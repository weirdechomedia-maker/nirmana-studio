import type {
  BrushObject,
  DocumentLayer,
  DocumentObject,
  PolygonPoint,
} from "../types/document.js";

export interface ManualEraserOptions {
  objects: DocumentObject[];
  layers: DocumentLayer[];
  eraserPaths: PolygonPoint[][];
  eraserSize: number;
  protectBaseGrid: boolean;
  generateId: () => string;
}

export interface ManualEraserResult {
  objects: DocumentObject[];
  changed: boolean;
  erasedCount: number;
  clearedFillCount: number;
  protectedSkipped: boolean;
}

export interface ObjectEraserOptions {
  objects: DocumentObject[];
  layers: DocumentLayer[];
  targetId: string;
  protectBaseGrid: boolean;
}

export interface ObjectEraserResult {
  objects: DocumentObject[];
  changed: boolean;
  action: "deleted" | "cleared-fill" | "protected-grid" | "none";
}

export function isBaseGridLayer(layer: DocumentLayer | undefined): boolean {
  if (!layer) return false;
  return /^auto grid\b/i.test(layer.name.trim());
}

function hasObjectFill(obj: DocumentObject): boolean {
  return Boolean((obj.fill && obj.fill !== "none") || obj.fillGradient);
}

function distPointToSegment(p: PolygonPoint, a: PolygonPoint, b: PolygonPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
}

function segmentsIntersect(
  a1: PolygonPoint,
  a2: PolygonPoint,
  b1: PolygonPoint,
  b2: PolygonPoint,
): boolean {
  const cross = (o: PolygonPoint, p: PolygonPoint, q: PolygonPoint) =>
    (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const onSeg = (p: PolygonPoint, q: PolygonPoint, r: PolygonPoint) =>
    q.x <= Math.max(p.x, r.x) + 1e-6 &&
    q.x >= Math.min(p.x, r.x) - 1e-6 &&
    q.y <= Math.max(p.y, r.y) + 1e-6 &&
    q.y >= Math.min(p.y, r.y) - 1e-6;

  const d1 = cross(b1, b2, a1);
  const d2 = cross(b1, b2, a2);
  const d3 = cross(a1, a2, b1);
  const d4 = cross(a1, a2, b2);

  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  if (Math.abs(d1) < 1e-6 && onSeg(b1, a1, b2)) return true;
  if (Math.abs(d2) < 1e-6 && onSeg(b1, a2, b2)) return true;
  if (Math.abs(d3) < 1e-6 && onSeg(a1, b1, a2)) return true;
  if (Math.abs(d4) < 1e-6 && onSeg(a1, b2, a2)) return true;
  return false;
}

function distSegmentToSegment(
  a1: PolygonPoint,
  a2: PolygonPoint,
  b1: PolygonPoint,
  b2: PolygonPoint,
): number {
  if (segmentsIntersect(a1, a2, b1, b2)) return 0;
  return Math.min(
    distPointToSegment(a1, b1, b2),
    distPointToSegment(a2, b1, b2),
    distPointToSegment(b1, a1, a2),
    distPointToSegment(b2, a1, a2),
  );
}

function distPointToPolyline(p: PolygonPoint, poly: PolygonPoint[]): number {
  if (poly.length === 0) return Infinity;
  if (poly.length === 1) return Math.hypot(p.x - poly[0].x, p.y - poly[0].y);
  let best = Infinity;
  for (let i = 0; i < poly.length - 1; i++) {
    const d = distPointToSegment(p, poly[i], poly[i + 1]);
    if (d < best) best = d;
  }
  return best;
}

function distPointToAnyPath(p: PolygonPoint, paths: PolygonPoint[][]): number {
  let best = Infinity;
  for (const path of paths) {
    const d = distPointToPolyline(p, path);
    if (d < best) best = d;
  }
  return best;
}

function polylineTouchesSegment(
  paths: PolygonPoint[][],
  a: PolygonPoint,
  b: PolygonPoint,
  threshold: number,
): boolean {
  for (const path of paths) {
    if (path.length === 0) continue;
    if (path.length === 1) {
      if (distPointToSegment(path[0], a, b) <= threshold) return true;
      continue;
    }
    for (let i = 0; i < path.length - 1; i++) {
      if (distSegmentToSegment(path[i], path[i + 1], a, b) <= threshold) return true;
    }
  }
  return false;
}

function pointInPolygonLocal(pt: PolygonPoint, poly: PolygonPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function rotatePointLocal(
  pt: PolygonPoint,
  cx: number,
  cy: number,
  deg: number,
): PolygonPoint {
  if (!deg) return pt;
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt.x - cx;
  const dy = pt.y - cy;
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  };
}

function polygonTouchesPaths(
  poly: PolygonPoint[],
  paths: PolygonPoint[][],
  radius: number,
): boolean {
  if (poly.length < 3) return false;
  for (const path of paths) {
    for (const pt of path) {
      if (pointInPolygonLocal(pt, poly)) return true;
    }
  }
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (polylineTouchesSegment(paths, a, b, radius)) return true;
  }
  return false;
}

function densifyBrushPoints(points: PolygonPoint[], maxStep: number): PolygonPoint[] {
  if (points.length < 2) return points;
  const out: PolygonPoint[] = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    if (dist > maxStep) {
      const steps = Math.ceil(dist / maxStep);
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    out.push(b);
  }
  return out;
}

function splitBrushByEraser(
  obj: BrushObject,
  paths: PolygonPoint[][],
  radius: number,
  generateId: () => string,
): { touched: boolean; replacements: BrushObject[] } {
  const threshold = radius + Math.max(0.4, (obj.strokeWidth ?? 1) / 2);
  const dense = densifyBrushPoints(obj.points, Math.max(1.2, radius * 0.5));
  let touched = false;
  const runs: PolygonPoint[][] = [];
  let current: PolygonPoint[] = [];

  for (const pt of dense) {
    if (distPointToAnyPath(pt, paths) <= threshold) {
      touched = true;
      if (current.length >= 2) {
        runs.push(current);
      }
      current = [];
    } else {
      current.push(pt);
    }
  }
  if (current.length >= 2) {
    runs.push(current);
  }

  if (!touched) {
    return { touched: false, replacements: [obj] };
  }

  const replacements: BrushObject[] = runs.map((pts, idx) => ({
    ...obj,
    id: idx === 0 ? obj.id : generateId(),
    points: pts,
  }));
  return { touched: true, replacements };
}

function getArcSamplePoints(
  x1: number,
  y1: number,
  xm: number,
  ym: number,
  x2: number,
  y2: number,
  steps = 16,
): PolygonPoint[] {
  const pts: PolygonPoint[] = [];
  // Quadratic Bezier passing through (xm, ym) at t=0.5 has control point c = 2*m - 0.5*(p1+p2)
  const cx = 2 * xm - 0.5 * (x1 + x2);
  const cy = 2 * ym - 0.5 * (y1 + y2);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    pts.push({
      x: mt * mt * x1 + 2 * mt * t * cx + t * t * x2,
      y: mt * mt * y1 + 2 * mt * t * cy + t * t * y2,
    });
  }
  return pts;
}

/**
 * Smart Vector Manual Eraser:
 * - Never paints opaque white brush strokes over the canvas (so the Base Grid is never covered
 *   and subsequent Fill operations are never hidden behind white eraser blobs).
 * - When `protectBaseGrid` is true (default):
 *     * Removes pure Fill polygons (`polygon` with `stroke === "none"`).
 *     * Clears ONLY the fill color of touched Auto Grid cells & outlined shapes (keeping their
 *       grid/outline structure intact so they can be filled again!).
 *     * Splits/erases brush strokes (including any legacy white eraser strokes), points, and text.
 *     * Protects structural lines (`line`, `arc`) and base grid outlines.
 * - When `protectBaseGrid` is false:
 *     * Destructively removes any touched unlocked visible object (lines, shapes, grid cells, fills, brushes).
 */
export function applyManualVectorEraser({
  objects,
  layers,
  eraserPaths,
  eraserSize,
  protectBaseGrid,
  generateId,
}: ManualEraserOptions): ManualEraserResult {
  const validPaths = eraserPaths.filter((p) => p.length > 0);
  if (validPaths.length === 0) {
    return {
      objects,
      changed: false,
      erasedCount: 0,
      clearedFillCount: 0,
      protectedSkipped: false,
    };
  }

  const radius = Math.max(0.5, eraserSize / 2);
  const layerMap = new Map(layers.map((l) => [l.id, l]));

  const nextObjects: DocumentObject[] = [];
  let changed = false;
  let erasedCount = 0;
  let clearedFillCount = 0;
  let protectedSkipped = false;

  for (const obj of objects) {
    const layer = obj.layerId ? layerMap.get(obj.layerId) : undefined;
    if (layer && (!layer.visible || layer.locked)) {
      nextObjects.push(obj);
      continue;
    }

    if (obj.type === "brush") {
      const { touched, replacements } = splitBrushByEraser(
        obj,
        validPaths,
        radius,
        generateId,
      );
      if (touched) {
        changed = true;
        erasedCount += 1;
        nextObjects.push(...replacements);
      } else {
        nextObjects.push(obj);
      }
      continue;
    }

    if (obj.type === "point") {
      const hitRadius = radius + Math.max(obj.size ?? 1.5, 1.5);
      if (distPointToAnyPath({ x: obj.x, y: obj.y }, validPaths) <= hitRadius) {
        changed = true;
        erasedCount += 1;
      } else {
        nextObjects.push(obj);
      }
      continue;
    }

    if (obj.type === "text") {
      const approxW = Math.max(6, obj.content.length * obj.fontSize * 0.55);
      const approxH = Math.max(4, obj.fontSize * 1.1);
      const box: PolygonPoint[] = [
        { x: obj.x, y: obj.y - approxH },
        { x: obj.x + approxW, y: obj.y - approxH },
        { x: obj.x + approxW, y: obj.y },
        { x: obj.x, y: obj.y },
      ];
      if (polygonTouchesPaths(box, validPaths, radius)) {
        changed = true;
        erasedCount += 1;
      } else {
        nextObjects.push(obj);
      }
      continue;
    }

    if (obj.type === "line") {
      const threshold = radius + Math.max(0.4, (obj.strokeWidth ?? 0.5) / 2);
      const cx = obj.pivotX ?? (obj.x1 + obj.x2) / 2;
      const cy = obj.pivotY ?? (obj.y1 + obj.y2) / 2;
      const a = rotatePointLocal({ x: obj.x1, y: obj.y1 }, cx, cy, obj.rotation ?? 0);
      const b = rotatePointLocal({ x: obj.x2, y: obj.y2 }, cx, cy, obj.rotation ?? 0);
      const hit = polylineTouchesSegment(validPaths, a, b, threshold);
      if (!hit) {
        nextObjects.push(obj);
      } else if (protectBaseGrid) {
        protectedSkipped = true;
        nextObjects.push(obj);
      } else {
        changed = true;
        erasedCount += 1;
      }
      continue;
    }

    if (obj.type === "arc") {
      const threshold = radius + Math.max(0.4, (obj.strokeWidth ?? 0.5) / 2);
      const samples = getArcSamplePoints(obj.x1, obj.y1, obj.xm, obj.ym, obj.x2, obj.y2);
      let hit = false;
      for (let i = 0; i < samples.length - 1; i++) {
        if (polylineTouchesSegment(validPaths, samples[i], samples[i + 1], threshold)) {
          hit = true;
          break;
        }
      }
      if (!hit) {
        nextObjects.push(obj);
      } else if (protectBaseGrid) {
        protectedSkipped = true;
        nextObjects.push(obj);
      } else {
        changed = true;
        erasedCount += 1;
      }
      continue;
    }

    if (obj.type === "polygon") {
      const isPureFill = !obj.stroke || obj.stroke === "none";
      const cx =
        obj.pivotX ??
        obj.points.reduce((acc, p) => acc + p.x, 0) / Math.max(1, obj.points.length);
      const cy =
        obj.pivotY ??
        obj.points.reduce((acc, p) => acc + p.y, 0) / Math.max(1, obj.points.length);
      const worldPts = obj.rotation
        ? obj.points.map((p) => rotatePointLocal(p, cx, cy, obj.rotation ?? 0))
        : obj.points;
      const hit = polygonTouchesPaths(worldPts, validPaths, radius);

      if (!hit) {
        nextObjects.push(obj);
      } else if (isPureFill) {
        changed = true;
        erasedCount += 1;
      } else if (protectBaseGrid) {
        if (hasObjectFill(obj)) {
          changed = true;
          clearedFillCount += 1;
          nextObjects.push({ ...obj, fill: "none", fillGradient: null });
        } else {
          protectedSkipped = true;
          nextObjects.push(obj);
        }
      } else {
        changed = true;
        erasedCount += 1;
      }
      continue;
    }

    if (obj.type === "rectangle") {
      const cx = obj.pivotX ?? obj.x + obj.width / 2;
      const cy = obj.pivotY ?? obj.y + obj.height / 2;
      const corners: PolygonPoint[] = [
        { x: obj.x, y: obj.y },
        { x: obj.x + obj.width, y: obj.y },
        { x: obj.x + obj.width, y: obj.y + obj.height },
        { x: obj.x, y: obj.y + obj.height },
      ].map((p) => rotatePointLocal(p, cx, cy, obj.rotation ?? 0));
      const hit = polygonTouchesPaths(corners, validPaths, radius);

      if (!hit) {
        nextObjects.push(obj);
      } else if (protectBaseGrid) {
        if (hasObjectFill(obj)) {
          changed = true;
          clearedFillCount += 1;
          nextObjects.push({ ...obj, fill: "none", fillGradient: null });
        } else {
          protectedSkipped = true;
          nextObjects.push(obj);
        }
      } else {
        changed = true;
        erasedCount += 1;
      }
      continue;
    }

    if (obj.type === "circle") {
      const dist = distPointToAnyPath({ x: obj.cx, y: obj.cy }, validPaths);
      const hit = dist <= obj.radius + radius;
      if (!hit) {
        nextObjects.push(obj);
      } else if (protectBaseGrid) {
        if (hasObjectFill(obj)) {
          changed = true;
          clearedFillCount += 1;
          nextObjects.push({ ...obj, fill: "none", fillGradient: null });
        } else {
          protectedSkipped = true;
          nextObjects.push(obj);
        }
      } else {
        changed = true;
        erasedCount += 1;
      }
      continue;
    }

    nextObjects.push(obj);
  }

  return {
    objects: changed ? nextObjects : objects,
    changed,
    erasedCount,
    clearedFillCount,
    protectedSkipped,
  };
}

/**
 * Smart Single-Object Eraser:
 * - When `protectBaseGrid` is true and the clicked target belongs to an `Auto Grid` layer:
 *     * If the cell has a fill color/gradient, clears ONLY its fill so the grid cell stays fillable.
 *     * If the cell is already empty, refuses to delete the grid cell and reports `"protected-grid"`.
 * - Otherwise removes the target object cleanly.
 */
export function applyObjectEraser({
  objects,
  layers,
  targetId,
  protectBaseGrid,
}: ObjectEraserOptions): ObjectEraserResult {
  const target = objects.find((o) => o.id === targetId);
  if (!target) {
    return { objects, changed: false, action: "none" };
  }

  const layer = target.layerId ? layers.find((l) => l.id === target.layerId) : undefined;
  if (layer && (!layer.visible || layer.locked)) {
    return { objects, changed: false, action: "none" };
  }

  if (protectBaseGrid && isBaseGridLayer(layer)) {
    if (hasObjectFill(target)) {
      return {
        objects: objects.map((o) =>
          o.id === targetId ? { ...o, fill: "none", fillGradient: null } : o,
        ),
        changed: true,
        action: "cleared-fill",
      };
    }
    return {
      objects,
      changed: false,
      action: "protected-grid",
    };
  }

  return {
    objects: objects.filter((o) => o.id !== targetId),
    changed: true,
    action: "deleted",
  };
}
