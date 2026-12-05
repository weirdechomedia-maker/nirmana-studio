import type { DocumentLayer, DocumentObject, PolygonPoint } from "../types/document";
import { distortPointsWithWasm } from "./wasmEngine";
type Coordinate = PolygonPoint;

export type DistortionMode = "bulge" | "pinch" | "swirl";
export type GridStyle = "square" | "diagonal" | "isometric" | "radial";

function distortPoint(
  pt: Coordinate,
  mode: DistortionMode,
  strength: number,
  cx: number,
  cy: number,
  maxR: number,
): Coordinate {
  const dx = pt.x - cx;
  const dy = pt.y - cy;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-4 || dist >= maxR) return pt;

  const norm = dist / maxR; // 0..1
  const falloff = (1 - norm) * (1 - norm);

  if (mode === "swirl") {
    const angle = strength * 1.65 * falloff;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    return {
      x: Number((cx + dx * cosA - dy * sinA).toFixed(2)),
      y: Number((cy + dx * sinA + dy * cosA).toFixed(2)),
    };
  }

  // bulge pushes outward (>1), pinch pulls inward (<1)
  const factor =
    mode === "bulge"
      ? 1 + strength * 0.55 * falloff
      : Math.max(0.25, 1 - strength * 0.52 * falloff);

  return {
    x: Number((cx + dx * factor).toFixed(2)),
    y: Number((cy + dy * factor).toFixed(2)),
  };
}

function subdivideLine(
  p1: Coordinate,
  p2: Coordinate,
  segments = 8,
): Coordinate[] {
  const pts: Coordinate[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    pts.push({
      x: p1.x + (p2.x - p1.x) * t,
      y: p1.y + (p2.y - p1.y) * t,
    });
  }
  return pts;
}

/**
 * Menerapkan efek distorsi geometris Op-Art (Bulge / Pinch / Swirl)
 * pada objek terpilih (atau semua objek di layer aktif jika tidak ada seleksi).
 */
export function applyOpArtDistortion(
  objects: DocumentObject[],
  targetIds: Set<string>,
  mode: DistortionMode,
  strength: number,
  canvasWidth: number,
  canvasHeight: number,
): DocumentObject[] {
  const cx = canvasWidth / 2;
  const cy = canvasHeight / 2;
  const maxR = Math.hypot(cx, cy) * 0.92;
  const warp = (pt: Coordinate) =>
    distortPoint(pt, mode, strength, cx, cy, maxR);
  const warpBatch = (pts: Coordinate[]) =>
    distortPointsWithWasm(pts, mode, strength, cx, cy, maxR) ?? pts.map(warp);

  return objects.map((obj) => {
    if (!targetIds.has(obj.id)) return obj;

    if (obj.type === "point") {
      const p = warp({ x: obj.x, y: obj.y });
      return { ...obj, x: p.x, y: p.y };
    }

    if (obj.type === "line") {
      const pts = subdivideLine(
        { x: obj.x1, y: obj.y1 },
        { x: obj.x2, y: obj.y2 },
        10,
      ).map(warp);
      return {
        id: obj.id,
        type: "brush",
        layerId: obj.layerId,
        points: pts,
        stroke: obj.stroke ?? "#202820",
        strokeWidth: obj.strokeWidth ?? 0.7,
        blur: 0,
        opacity: obj.opacity ?? 1,
        blendMode: obj.blendMode,
      };
    }

    if (obj.type === "rectangle") {
      const corners: PolygonPoint[] = [
        { x: obj.x, y: obj.y },
        { x: obj.x + obj.width * 0.5, y: obj.y },
        { x: obj.x + obj.width, y: obj.y },
        { x: obj.x + obj.width, y: obj.y + obj.height * 0.5 },
        { x: obj.x + obj.width, y: obj.y + obj.height },
        { x: obj.x + obj.width * 0.5, y: obj.y + obj.height },
        { x: obj.x, y: obj.y + obj.height },
        { x: obj.x, y: obj.y + obj.height * 0.5 },
      ].map(warp);
      return {
        id: obj.id,
        type: "polygon",
        layerId: obj.layerId,
        points: corners,
        fill: obj.fill,
        stroke: obj.stroke,
        strokeWidth: obj.strokeWidth,
        opacity: obj.opacity,
        blendMode: obj.blendMode,
      };
    }

    if (obj.type === "polygon") {
      return { ...obj, points: warpBatch(obj.points) };
    }

    if (obj.type === "brush") {
      return { ...obj, points: warpBatch(obj.points) };
    }

    if (obj.type === "circle") {
      const c = warp({ x: obj.cx, y: obj.cy });
      const edge = warp({ x: obj.cx + obj.radius, y: obj.cy });
      const newR = Math.max(0.5, Number(Math.hypot(edge.x - c.x, edge.y - c.y).toFixed(2)));
      return { ...obj, cx: c.x, cy: c.y, radius: newR };
    }

    if (obj.type === "arc") {
      const p1 = warp({ x: obj.x1, y: obj.y1 });
      const pm = warp({ x: obj.xm, y: obj.ym });
      const p2 = warp({ x: obj.x2, y: obj.y2 });
      return { ...obj, x1: p1.x, y1: p1.y, xm: pm.x, ym: pm.y, x2: p2.x, y2: p2.y };
    }

    if (obj.type === "text") {
      const p = warp({ x: obj.x, y: obj.y });
      return { ...obj, x: p.x, y: p.y };
    }

    return obj;
  });
}

function getObjectBBox(obj: DocumentObject): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (obj.type === "point") {
    const r = obj.size ?? 1.5;
    return { minX: obj.x - r, minY: obj.y - r, maxX: obj.x + r, maxY: obj.y + r };
  }
  if (obj.type === "rectangle") {
    return { minX: obj.x, minY: obj.y, maxX: obj.x + obj.width, maxY: obj.y + obj.height };
  }
  if (obj.type === "circle") {
    return { minX: obj.cx - obj.radius, minY: obj.cy - obj.radius, maxX: obj.cx + obj.radius, maxY: obj.cy + obj.radius };
  }
  if (obj.type === "line") {
    return { minX: Math.min(obj.x1, obj.x2), minY: Math.min(obj.y1, obj.y2), maxX: Math.max(obj.x1, obj.x2), maxY: Math.max(obj.y1, obj.y2) };
  }
  if (obj.type === "arc") {
    return {
      minX: Math.min(obj.x1, obj.xm, obj.x2),
      minY: Math.min(obj.y1, obj.ym, obj.y2),
      maxX: Math.max(obj.x1, obj.xm, obj.x2),
      maxY: Math.max(obj.y1, obj.ym, obj.y2),
    };
  }
  if (obj.type === "polygon" || obj.type === "brush") {
    if (obj.points.length === 0) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of obj.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY };
  }
  return null;
}

function translateObject(obj: DocumentObject, dx: number, dy: number, newId: string): DocumentObject {
  if (obj.type === "point") return { ...obj, id: newId, x: obj.x + dx, y: obj.y + dy };
  if (obj.type === "rectangle") return { ...obj, id: newId, x: obj.x + dx, y: obj.y + dy };
  if (obj.type === "circle") return { ...obj, id: newId, cx: obj.cx + dx, cy: obj.cy + dy };
  if (obj.type === "line") return { ...obj, id: newId, x1: obj.x1 + dx, y1: obj.y1 + dy, x2: obj.x2 + dx, y2: obj.y2 + dy };
  if (obj.type === "arc") return { ...obj, id: newId, x1: obj.x1 + dx, y1: obj.y1 + dy, xm: obj.xm + dx, ym: obj.ym + dy, x2: obj.x2 + dx, y2: obj.y2 + dy };
  if (obj.type === "polygon") return { ...obj, id: newId, points: obj.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
  if (obj.type === "brush") return { ...obj, id: newId, points: obj.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
  return { ...obj, id: newId, x: obj.x + dx, y: obj.y + dy };
}

/**
 * Auto Pattern Generator: menyusun bentuk dasar terpilih secara matematis
 * mengisi seluruh kanvas mengikuti ukuran Base Grid yang aktif.
 */
export function generateAutoTilePattern(
  selectedObjects: DocumentObject[],
  canvasWidth: number,
  canvasHeight: number,
  gridSpacingMm: number,
  genId: () => string,
): DocumentObject[] {
  if (selectedObjects.length === 0) return [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const obj of selectedObjects) {
    const b = getObjectBBox(obj);
    if (!b) continue;
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
  }
  if (!Number.isFinite(minX)) return [];

  const sp = gridSpacingMm > 0 ? gridSpacingMm : 10;
  const rawW = Math.max(sp, maxX - minX);
  const rawH = Math.max(sp, maxY - minY);
  const stepX = Math.max(sp, Math.ceil(rawW / sp) * sp);
  const stepY = Math.max(sp, Math.ceil(rawH / sp) * sp);

  const created: DocumentObject[] = [];
  const maxObjects = 420;

  for (let y = 0; y < canvasHeight; y += stepY) {
    for (let x = 0; x < canvasWidth; x += stepX) {
      const dx = x - minX;
      const dy = y - minY;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      for (const obj of selectedObjects) {
        if (created.length >= maxObjects) return created;
        created.push(translateObject(obj, dx, dy, genId()));
      }
    }
  }
  return created;
}

/**
 * Radial Fan / Sunburst Generator: menyebarkan garis dari titik pusat kanvas ke sekeliling.
 */
export function generateRadialFanLines(
  canvasWidth: number,
  canvasHeight: number,
  spokeCount: number,
  stroke: string,
  strokeWidth: number,
  layerId: string,
  genId: () => string,
): DocumentObject[] {
  const cx = canvasWidth / 2;
  const cy = canvasHeight / 2;
  const radius = Math.min(cx, cy) * 0.92;
  const count = Math.max(4, Math.min(72, Math.round(spokeCount)));
  const lines: DocumentObject[] = [];

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    lines.push({
      id: genId(),
      type: "line",
      layerId,
      x1: Number(cx.toFixed(2)),
      y1: Number(cy.toFixed(2)),
      x2: Number((cx + Math.cos(angle) * radius).toFixed(2)),
      y2: Number((cy + Math.sin(angle) * radius).toFixed(2)),
      stroke,
      strokeWidth,
      opacity: 1,
    });
  }
  return lines;
}

/**
 * Smart Endpoint Snapping: mencari titik ujung / sudut objek terdekat agar garis & kurva
 * dapat menempel mulus pada objek yang sudah ada.
 */
interface IndexedSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface IndexedPoint {
  x: number;
  y: number;
}

interface IndexedCircle {
  cx: number;
  cy: number;
  radius: number;
}

export interface SnapSpatialIndex {
  readonly cellSize: number;
  readonly objectCount: number;
  readonly segments: readonly IndexedSegment[];
  readonly points: readonly IndexedPoint[];
  readonly circles: readonly IndexedCircle[];
  readonly segGrid: ReadonlyMap<number, number[]>;
  readonly ptGrid: ReadonlyMap<number, number[]>;
  readonly circleGrid: ReadonlyMap<number, number[]>;
}

export interface SnapQueryStats {
  candidateSegments: number;
  candidatePoints: number;
  intersectionChecks: number;
  uniqueIntersections: number;
  indexRebuilt: boolean;
  indexBuildMs: number;
  retrievalMs: number;
  queryMs: number;
}

const SNAP_GRID_CELL_MM = 14;
const SNAP_KEY_BIAS = 32768;
const SNAP_KEY_STRIDE = 65536;

function snapCellKey(cx: number, cy: number): number {
  return (cx + SNAP_KEY_BIAS) * SNAP_KEY_STRIDE + (cy + SNAP_KEY_BIAS);
}

const snapIndexCache = new WeakMap<readonly DocumentObject[], SnapSpatialIndex>();

function addToGrid(grid: Map<number, number[]>, key: number, idx: number) {
  let bucket = grid.get(key);
  if (!bucket) {
    bucket = [];
    grid.set(key, bucket);
  }
  bucket.push(idx);
}

function indexBox(
  grid: Map<number, number[]>,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  invCell: number,
  idx: number,
) {
  const minCx = Math.floor(minX * invCell);
  const maxCx = Math.floor(maxX * invCell);
  const minCy = Math.floor(minY * invCell);
  const maxCy = Math.floor(maxY * invCell);
  for (let cy = minCy; cy <= maxCy; cy++) {
    for (let cx = minCx; cx <= maxCx; cx++) {
      addToGrid(grid, snapCellKey(cx, cy), idx);
    }
  }
}

/**
 * Membangun Spatial Grid Index untuk semua titik jangkar, segmen garis solid, dan lingkaran.
 * Di-cache otomatis per referensi array `objects` via WeakMap agar 60 FPS pointerMove tidak membangun ulang indeks.
 */
export function buildSnapSpatialIndex(
  objects: readonly DocumentObject[],
  cellSize = SNAP_GRID_CELL_MM,
): SnapSpatialIndex {
  const inv = 1 / cellSize;
  const segments: IndexedSegment[] = [];
  const points: IndexedPoint[] = [];
  const circles: IndexedCircle[] = [];
  const segGrid = new Map<number, number[]>();
  const ptGrid = new Map<number, number[]>();
  const circleGrid = new Map<number, number[]>();

  const pushPoint = (x: number, y: number) => {
    const idx = points.length;
    points.push({ x, y });
    addToGrid(ptGrid, snapCellKey(Math.floor(x * inv), Math.floor(y * inv)), idx);
  };

  const pushSeg = (x1: number, y1: number, x2: number, y2: number) => {
    const minX = x1 < x2 ? x1 : x2;
    const maxX = x1 > x2 ? x1 : x2;
    const minY = y1 < y2 ? y1 : y2;
    const maxY = y1 > y2 ? y1 : y2;
    const idx = segments.length;
    segments.push({ x1, y1, x2, y2, minX, maxX, minY, maxY });
    indexBox(segGrid, minX, maxX, minY, maxY, inv, idx);
  };

  for (let oi = 0; oi < objects.length; oi++) {
    const obj = objects[oi];
    if (obj.type === "line") {
      pushSeg(obj.x1, obj.y1, obj.x2, obj.y2);
      pushPoint(obj.x1, obj.y1);
      pushPoint(obj.x2, obj.y2);
      pushPoint((obj.x1 + obj.x2) / 2, (obj.y1 + obj.y2) / 2);
    } else if (obj.type === "arc") {
      pushPoint(obj.x1, obj.y1);
      pushPoint(obj.xm, obj.ym);
      pushPoint(obj.x2, obj.y2);
    } else if (obj.type === "rectangle") {
      const rx2 = obj.x + obj.width;
      const ry2 = obj.y + obj.height;
      pushPoint(obj.x, obj.y);
      pushPoint(rx2, obj.y);
      pushPoint(obj.x, ry2);
      pushPoint(rx2, ry2);
      pushPoint(obj.x + obj.width / 2, obj.y + obj.height / 2);
      pushSeg(obj.x, obj.y, rx2, obj.y);
      pushSeg(rx2, obj.y, rx2, ry2);
      pushSeg(rx2, ry2, obj.x, ry2);
      pushSeg(obj.x, ry2, obj.x, obj.y);
    } else if (obj.type === "point") {
      pushPoint(obj.x, obj.y);
    } else if (obj.type === "circle") {
      pushPoint(obj.cx, obj.cy);
      if (obj.radius > 0) {
        const cIdx = circles.length;
        circles.push({ cx: obj.cx, cy: obj.cy, radius: obj.radius });
        indexBox(
          circleGrid,
          obj.cx - obj.radius,
          obj.cx + obj.radius,
          obj.cy - obj.radius,
          obj.cy + obj.radius,
          inv,
          cIdx,
        );
      }
    } else if (obj.type === "polygon") {
      const pts = obj.points;
      for (let i = 0; i < pts.length; i++) {
        pushPoint(pts[i].x, pts[i].y);
        if (pts.length <= 40) {
          const nxt = pts[(i + 1) % pts.length];
          pushSeg(pts[i].x, pts[i].y, nxt.x, nxt.y);
        }
      }
    }
  }

  return {
    cellSize,
    objectCount: objects.length,
    segments,
    points,
    circles,
    segGrid,
    ptGrid,
    circleGrid,
  };
}

function getOrBuildSnapIndex(
  objects: readonly DocumentObject[],
): { index: SnapSpatialIndex; rebuilt: boolean; buildMs: number } {
  const cached = snapIndexCache.get(objects);
  if (cached && cached.objectCount === objects.length) {
    return { index: cached, rebuilt: false, buildMs: 0 };
  }
  const t0 = typeof performance !== "undefined" ? performance.now() : 0;
  const built = buildSnapSpatialIndex(objects);
  const buildMs = typeof performance !== "undefined" ? performance.now() - t0 : 0;
  snapIndexCache.set(objects, built);
  return { index: built, rebuilt: true, buildMs };
}

function queryGridCandidates(
  grid: ReadonlyMap<number, number[]>,
  x: number,
  y: number,
  radius: number,
  invCell: number,
): number[] {
  const minCx = Math.floor((x - radius) * invCell);
  const maxCx = Math.floor((x + radius) * invCell);
  const minCy = Math.floor((y - radius) * invCell);
  const maxCy = Math.floor((y + radius) * invCell);

  const seen = new Set<number>();
  for (let cy = minCy; cy <= maxCy; cy++) {
    for (let cx = minCx; cx <= maxCx; cx++) {
      const bucket = grid.get(snapCellKey(cx, cy));
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        seen.add(bucket[i]);
      }
    }
  }
  const result = Array.from(seen);
  if (result.length > 1) result.sort((a, b) => a - b);
  return result;
}

/**
 * Varian findSmartSnapPoint dengan metrik diagnostik (untuk pengujian & benchmark).
 */
export function findSmartSnapPointWithStats(
  raw: Coordinate,
  objects: DocumentObject[],
  toleranceMm = 4.5,
  canvasWidth?: number,
  canvasHeight?: number,
  gridSpacingMm = 0,
): { point: Coordinate | null; stats: SnapQueryStats } {
  const now = () => (typeof performance !== "undefined" ? performance.now() : 0);
  const { index, rebuilt, buildMs } = getOrBuildSnapIndex(objects);
  const tQueryStart = now();

  let best: Coordinate | null = null;
  let bestDist = toleranceMm;

  const checkPoint = (x: number, y: number, bonusTol = 0) => {
    const d = Math.hypot(raw.x - x, raw.y - y);
    if (d < bestDist + bonusTol && (best === null || d < bestDist)) {
      bestDist = d;
      best = { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
    }
  };

  // 1. PRIORITAS 1: 9 titik jangkar kanvas (sudut, tengah sisi, pusat)
  if (canvasWidth && canvasHeight) {
    const cx = canvasWidth / 2;
    const cy = canvasHeight / 2;
    const cornerBonus = Math.min(3.5, toleranceMm * 0.45);
    checkPoint(0, 0, cornerBonus);
    checkPoint(canvasWidth, 0, cornerBonus);
    checkPoint(0, canvasHeight, cornerBonus);
    checkPoint(canvasWidth, canvasHeight, cornerBonus);
    checkPoint(cx, 0, cornerBonus * 0.6);
    checkPoint(cx, canvasHeight, cornerBonus * 0.6);
    checkPoint(0, cy, cornerBonus * 0.6);
    checkPoint(canvasWidth, cy, cornerBonus * 0.6);
    checkPoint(cx, cy, cornerBonus);
  }

  const inv = 1 / index.cellSize;
  const segTol = toleranceMm < 4.0 ? Math.max(0.35, toleranceMm * 0.9) : Math.max(4.0, toleranceMm * 0.9);
  const segSearchRadius = Math.max(toleranceMm + 0.5, segTol);

  const tRetStart = now();
  const ptCandidates = queryGridCandidates(index.ptGrid, raw.x, raw.y, toleranceMm, inv);
  const segCandidates = queryGridCandidates(index.segGrid, raw.x, raw.y, segSearchRadius, inv);
  const retrievalMs = now() - tRetStart;

  // Titik ujung, titik tengah, sudut, pusat objek dalam radius pencarian lokal
  for (let i = 0; i < ptCandidates.length; i++) {
    const pt = index.points[ptCandidates[i]];
    checkPoint(pt.x, pt.y);
  }

  // Perpotongan 2 garis solid dalam radius lokal (TANPA batas 220 garis!)
  let intersectionChecks = 0;
  let uniqueIntersections = 0;
  if (segCandidates.length >= 2) {
    const seenIntersections = new Set<number>();
    const IX_BIAS = 1_000_000;
    const IX_STRIDE = 2_000_003;
    const ixSearchR = toleranceMm + 0.5;

    for (let i = 0; i < segCandidates.length; i++) {
      const a = index.segments[segCandidates[i]];
      for (let j = i + 1; j < segCandidates.length; j++) {
        const b = index.segments[segCandidates[j]];
        // Fast AABB reject antara 2 segmen kandidat
        if (a.maxX < b.minX || b.maxX < a.minX || a.maxY < b.minY || b.maxY < a.minY) {
          continue;
        }
        intersectionChecks++;
        const denom = (a.x1 - a.x2) * (b.y1 - b.y2) - (a.y1 - a.y2) * (b.x1 - b.x2);
        if (Math.abs(denom) < 1e-6) continue;
        const t = ((a.x1 - b.x1) * (b.y1 - b.y2) - (a.y1 - b.y1) * (b.x1 - b.x2)) / denom;
        const u = -((a.x1 - a.x2) * (a.y1 - b.y1) - (a.y1 - a.y2) * (a.x1 - b.x1)) / denom;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
          const ix = a.x1 + t * (a.x2 - a.x1);
          const iy = a.y1 + t * (a.y2 - a.y1);
          if (Math.abs(raw.x - ix) > ixSearchR || Math.abs(raw.y - iy) > ixSearchR) {
            continue;
          }
          const qx = Math.round(ix * 100);
          const qy = Math.round(iy * 100);
          const ixKey = (qx + IX_BIAS) * IX_STRIDE + (qy + IX_BIAS);
          if (seenIntersections.has(ixKey)) continue;
          seenIntersections.add(ixKey);
          uniqueIntersections++;
          checkPoint(ix, iy, 0.5);
        }
      }
    }
  }

  if (best) {
    return {
      point: best,
      stats: {
        candidateSegments: segCandidates.length,
        candidatePoints: ptCandidates.length,
        intersectionChecks,
        uniqueIntersections,
        indexRebuilt: rebuilt,
        indexBuildMs: buildMs,
        retrievalMs,
        queryMs: now() - tQueryStart,
      },
    };
  }

  // 2. PRIORITAS 2: Magnet langsung ke BADAN GARIS SOLID (kandidat lokal Spatial Grid)
  let bestSegPt: Coordinate | null = null;
  let bestSegDist = segTol;

  for (let i = 0; i < segCandidates.length; i++) {
    const seg = index.segments[segCandidates[i]];
    const dx = seg.x2 - seg.x1;
    const dy = seg.y2 - seg.y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((raw.x - seg.x1) * dx + (raw.y - seg.y1) * dy) / lenSq));
    const px = seg.x1 + t * dx;
    const py = seg.y1 + t * dy;
    const d = Math.hypot(raw.x - px, raw.y - py);
    if (d < bestSegDist) {
      let chosenX = px;
      let chosenY = py;
      let chosenDist = d;

      if (gridSpacingMm > 0 && isFinite(gridSpacingMm)) {
        let bestGridD = segTol * 0.95;
        if (Math.abs(dy) > 1e-4) {
          const gy = Math.round(py / gridSpacingMm) * gridSpacingMm;
          const ty = (gy - seg.y1) / dy;
          if (ty >= 0 && ty <= 1) {
            const gx = seg.x1 + ty * dx;
            const dg = Math.hypot(raw.x - gx, raw.y - gy);
            if (dg < bestGridD) {
              bestGridD = dg;
              chosenX = gx;
              chosenY = gy;
              chosenDist = d;
            }
          }
        }
        if (Math.abs(dx) > 1e-4) {
          const gx = Math.round(px / gridSpacingMm) * gridSpacingMm;
          const tx = (gx - seg.x1) / dx;
          if (tx >= 0 && tx <= 1) {
            const gy = seg.y1 + tx * dy;
            const dg = Math.hypot(raw.x - gx, raw.y - gy);
            if (dg < bestGridD) {
              chosenX = gx;
              chosenY = gy;
              chosenDist = d;
            }
          }
        }
      }

      bestSegDist = chosenDist;
      bestSegPt = {
        x: Number(chosenX.toFixed(2)),
        y: Number(chosenY.toFixed(2)),
      };
    }
  }

  // Cek tepi keliling lingkaran solid dalam radius lokal
  if (index.circles.length > 0) {
    const circleCandidates = queryGridCandidates(index.circleGrid, raw.x, raw.y, segTol, inv);
    for (let i = 0; i < circleCandidates.length; i++) {
      const c = index.circles[circleCandidates[i]];
      const dc = Math.hypot(raw.x - c.cx, raw.y - c.cy);
      if (dc < 1e-4) continue;
      const rimDist = Math.abs(dc - c.radius);
      if (rimDist < bestSegDist) {
        bestSegDist = rimDist;
        bestSegPt = {
          x: Number((c.cx + ((raw.x - c.cx) / dc) * c.radius).toFixed(2)),
          y: Number((c.cy + ((raw.y - c.cy) / dc) * c.radius).toFixed(2)),
        };
      }
    }
  }

  if (bestSegPt) {
    return {
      point: bestSegPt,
      stats: {
        candidateSegments: segCandidates.length,
        candidatePoints: ptCandidates.length,
        intersectionChecks,
        uniqueIntersections,
        indexRebuilt: rebuilt,
        indexBuildMs: buildMs,
        retrievalMs,
        queryMs: now() - tQueryStart,
      },
    };
  }

  // 3. PRIORITAS 3: Magnet tepi kertas
  let borderPt: Coordinate | null = null;
  if (canvasWidth && canvasHeight) {
    const edgeTol = 2.4;
    let sx = raw.x;
    let sy = raw.y;
    let snappedEdge = false;
    if (Math.abs(raw.x) <= edgeTol) { sx = 0; snappedEdge = true; }
    else if (Math.abs(raw.x - canvasWidth) <= edgeTol) { sx = canvasWidth; snappedEdge = true; }
    if (Math.abs(raw.y) <= edgeTol) { sy = 0; snappedEdge = true; }
    else if (Math.abs(raw.y - canvasHeight) <= edgeTol) { sy = canvasHeight; snappedEdge = true; }
    if (snappedEdge) {
      borderPt = {
        x: Math.max(0, Math.min(canvasWidth, Number(sx.toFixed(2)))),
        y: Math.max(0, Math.min(canvasHeight, Number(sy.toFixed(2)))),
      };
    }
  }

  return {
    point: borderPt,
    stats: {
      candidateSegments: segCandidates.length,
      candidatePoints: ptCandidates.length,
      intersectionChecks,
      uniqueIntersections,
      indexRebuilt: rebuilt,
      indexBuildMs: buildMs,
      retrievalMs,
      queryMs: now() - tQueryStart,
    },
  };
}

/**
 * Smart Endpoint, Intersection & Solid-Line Snapping (Spatial Grid indexed, tanpa batas 220 garis).
 */
export function findSmartSnapPoint(
  raw: Coordinate,
  objects: DocumentObject[],
  toleranceMm = 4.5,
  canvasWidth?: number,
  canvasHeight?: number,
  gridSpacingMm = 0,
): Coordinate | null {
  return findSmartSnapPointWithStats(
    raw,
    objects,
    toleranceMm,
    canvasWidth,
    canvasHeight,
    gridSpacingMm,
  ).point;
}

export interface AlignmentGuides {
  verticalX: number | null;
  horizontalY: number | null;
  snapDx: number;
  snapDy: number;
}

/**
 * Smart Alignment Guides + Magnetic Snap:
 * Menghitung garis bantu sejajar & offset magnetis (snapDx, snapDy) terhadap pusat/tepi kanvas
 * serta pusat, tepi sejajar, dan tepi berlawanan (menempel rapi) objek lain saat drag.
 */
export function computeAlignmentGuides(
  draggedIds: Set<string>,
  objects: DocumentObject[],
  canvasWidth: number,
  canvasHeight: number,
  toleranceMm = 2.5,
): AlignmentGuides {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const obj of objects) {
    if (!draggedIds.has(obj.id)) continue;
    const b = getObjectBBox(obj);
    if (!b) continue;
    minX = Math.min(minX, b.minX);
    minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX);
    maxY = Math.max(maxY, b.maxY);
  }
  if (!Number.isFinite(minX)) {
    return { verticalX: null, horizontalY: null, snapDx: 0, snapDy: 0 };
  }

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  let verticalX: number | null = null;
  let horizontalY: number | null = null;
  let bestDxAbs = toleranceMm + 1e-6;
  let bestDyAbs = toleranceMm + 1e-6;
  let snapDx = 0;
  let snapDy = 0;

  const tryX = (currentX: number, targetX: number) => {
    const delta = targetX - currentX;
    const abs = Math.abs(delta);
    if (abs < bestDxAbs) {
      bestDxAbs = abs;
      snapDx = Number(delta.toFixed(3));
      verticalX = Number(targetX.toFixed(2));
    }
  };

  const tryY = (currentY: number, targetY: number) => {
    const delta = targetY - currentY;
    const abs = Math.abs(delta);
    if (abs < bestDyAbs) {
      bestDyAbs = abs;
      snapDy = Number(delta.toFixed(3));
      horizontalY = Number(targetY.toFixed(2));
    }
  };

  // 1. Pusat & tepi kanvas
  tryX(cx, canvasWidth / 2);
  tryX(minX, 0);
  tryX(maxX, canvasWidth);
  tryY(cy, canvasHeight / 2);
  tryY(minY, 0);
  tryY(maxY, canvasHeight);

  // 2. Pusat, tepi sejajar, dan tepi menempel (kiri-ke-kanan / atas-ke-bawah) terhadap objek lain
  for (const obj of objects) {
    if (draggedIds.has(obj.id)) continue;
    const b = getObjectBBox(obj);
    if (!b) continue;
    const ocx = (b.minX + b.maxX) / 2;
    const ocy = (b.minY + b.maxY) / 2;
    tryX(cx, ocx);
    tryX(minX, b.minX);
    tryX(maxX, b.maxX);
    tryX(minX, b.maxX);
    tryX(maxX, b.minX);

    tryY(cy, ocy);
    tryY(minY, b.minY);
    tryY(maxY, b.maxY);
    tryY(minY, b.maxY);
    tryY(maxY, b.minY);
  }

  return { verticalX, horizontalY, snapDx, snapDy };
}

/**
 * Simulasi Kedalaman 3D Otomatis: membuat bayangan jatuh lembut searah cahaya
 * di belakang objek untuk meninjau dimensi & ilusi optik 3D sebelum diekspor.
 */
export function generateAuto3DShadows(
  objects: DocumentObject[],
  targetIds: Set<string>,
  shadowLayerId: string,
  depthMm = 3.2,
  lightAngleDeg = 42,
  genId: () => string,
): DocumentObject[] {
  const rad = (lightAngleDeg * Math.PI) / 180;
  const dx = Number((Math.cos(rad) * depthMm).toFixed(2));
  const dy = Number((Math.sin(rad) * depthMm).toFixed(2));
  const shadows: DocumentObject[] = [];

  for (const obj of objects) {
    if (!targetIds.has(obj.id)) continue;
    const base = translateObject(obj, dx, dy, genId());

    if (base.type === "rectangle" || base.type === "circle" || base.type === "polygon") {
      const hasFill = base.fill && base.fill !== "none";
      shadows.push({
        ...base,
        layerId: shadowLayerId,
        fill: hasFill ? "#0f172a" : "none",
        stroke: hasFill ? "none" : "#0f172a",
        strokeWidth: hasFill ? 0 : (base.strokeWidth ?? 0.9) + 0.6,
        opacity: 0.24,
        blendMode: "multiply",
      });
    } else if (base.type === "point") {
      shadows.push({
        ...base,
        layerId: shadowLayerId,
        fill: "#0f172a",
        opacity: 0.26,
        blendMode: "multiply",
      });
    } else if (base.type === "line") {
      shadows.push({
        id: base.id,
        type: "brush",
        layerId: shadowLayerId,
        points: [
          { x: base.x1, y: base.y1 },
          { x: base.x2, y: base.y2 },
        ],
        stroke: "#0f172a",
        strokeWidth: (base.strokeWidth ?? 0.8) + 0.8,
        blur: 1.4,
        opacity: 0.26,
        blendMode: "multiply",
      });
    } else if (base.type === "brush") {
      shadows.push({
        ...base,
        layerId: shadowLayerId,
        stroke: "#0f172a",
        blur: Math.max(1.4, base.blur ?? 0),
        opacity: 0.24,
        blendMode: "multiply",
      });
    } else if (base.type === "arc") {
      shadows.push({
        ...base,
        layerId: shadowLayerId,
        stroke: "#0f172a",
        fill: "none",
        strokeWidth: (base.strokeWidth ?? 0.8) + 0.8,
        opacity: 0.24,
        blendMode: "multiply",
      });
    }
  }
  return shadows;
}

/**
 * Smart Grouping: merapikan objek vektor ke layer terpisah secara otomatis
 * berdasarkan warna utama (fill atau stroke) agar manajemen layer rapi.
 */
export function smartGroupObjectsByColor(
  objects: DocumentObject[],
  genId: () => string,
): { layers: DocumentLayer[]; objects: DocumentObject[] } {
  const colorKeyFor = (obj: DocumentObject): string => {
    if ("fill" in obj && obj.fill && obj.fill !== "none") {
      return obj.fill.trim().toUpperCase();
    }
    if ("stroke" in obj && obj.stroke && obj.stroke !== "none") {
      return `Garis ${obj.stroke.trim().toUpperCase()}`;
    }
    if (obj.type === "text") {
      return `Teks ${obj.color.trim().toUpperCase()}`;
    }
    return "Lainnya";
  };

  const layerByKey = new Map<string, DocumentLayer>();
  const newLayers: DocumentLayer[] = [];

  const updatedObjects = objects.map((obj) => {
    const key = colorKeyFor(obj);
    let layer = layerByKey.get(key);
    if (!layer) {
      layer = {
        id: genId(),
        name: key.startsWith("#") ? `Grup ${key}` : key,
        visible: true,
        locked: false,
        order: newLayers.length,
      };
      layerByKey.set(key, layer);
      newLayers.push(layer);
    }
    return { ...obj, layerId: layer.id };
  });

  if (newLayers.length === 0) {
    newLayers.push({
      id: genId(),
      name: "Layer 1",
      visible: true,
      locked: false,
      order: 0,
    });
  }

  return { layers: newLayers, objects: updatedObjects };
}
