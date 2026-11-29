import type {
  DocumentLayer,
  DocumentObject,
  PolygonPoint,
} from "../types/document";

interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const EPS = 0.05; // 0.05 mm toleransi perpotongan (anti bocor akibat pembulatan toFixed(2)/mirror)
const GAP_CLOSE_MM = 0.55; // 0.55 mm penutup celah mikro di bawah ketebalan garis stroke
const SNAP_SCALE = 20; // 0.05 mm grid vertex merging

function rotatePt(
  x: number,
  y: number,
  px: number,
  py: number,
  deg: number,
): PolygonPoint {
  if (!deg) return { x, y };
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = x - px;
  const dy = y - py;
  return {
    x: px + dx * cos - dy * sin,
    y: py + dx * sin + dy * cos,
  };
}

function getObjectPivot(obj: DocumentObject): PolygonPoint {
  if (
    typeof obj.pivotX === "number" &&
    typeof obj.pivotY === "number" &&
    Number.isFinite(obj.pivotX) &&
    Number.isFinite(obj.pivotY)
  ) {
    return { x: obj.pivotX, y: obj.pivotY };
  }
  switch (obj.type) {
    case "rectangle":
      return { x: obj.x + obj.width / 2, y: obj.y + obj.height / 2 };
    case "circle":
      return { x: obj.cx, y: obj.cy };
    case "line":
      return { x: (obj.x1 + obj.x2) / 2, y: (obj.y1 + obj.y2) / 2 };
    case "arc":
      return {
        x: (obj.x1 + obj.xm + obj.x2) / 3,
        y: (obj.y1 + obj.ym + obj.y2) / 3,
      };
    case "polygon": {
      if (obj.points.length === 0) return { x: 0, y: 0 };
      const sum = obj.points.reduce(
        (acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }),
        { x: 0, y: 0 },
      );
      return {
        x: sum.x / obj.points.length,
        y: sum.y / obj.points.length,
      };
    }
    case "brush": {
      if (obj.points.length === 0) return { x: 0, y: 0 };
      const sum = obj.points.reduce(
        (acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }),
        { x: 0, y: 0 },
      );
      return { x: sum.x / obj.points.length, y: sum.y / obj.points.length };
    }
    case "point":
    case "text":
      return { x: obj.x, y: obj.y };
  }
}

function getArcPolyline(
  p1: PolygonPoint,
  pm: PolygonPoint,
  p2: PolygonPoint,
  steps = 36,
): PolygonPoint[] {
  const d =
    2 * (p1.x * (pm.y - p2.y) + pm.x * (p2.y - p1.y) + p2.x * (p1.y - pm.y));
  if (Math.abs(d) < 1e-6) return [p1, p2];

  const p1Sq = p1.x * p1.x + p1.y * p1.y;
  const pmSq = pm.x * pm.x + pm.y * pm.y;
  const p2Sq = p2.x * p2.x + p2.y * p2.y;

  const cx =
    (p1Sq * (pm.y - p2.y) + pmSq * (p2.y - p1.y) + p2Sq * (p1.y - pm.y)) / d;
  const cy =
    (p1Sq * (p2.x - pm.x) + pmSq * (p1.x - p2.x) + p2Sq * (pm.x - p1.x)) / d;
  const r = Math.hypot(p1.x - cx, p1.y - cy);
  if (!Number.isFinite(r) || r < 1e-6) return [p1, p2];

  const a1 = Math.atan2(p1.y - cy, p1.x - cx);
  const am = Math.atan2(pm.y - cy, pm.x - cx);
  const a2 = Math.atan2(p2.y - cy, p2.x - cx);
  const pos = (a: number) =>
    ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

  const sweepCw = pos(a2 - a1);
  const midCw = pos(am - a1);
  const ccw = midCw > sweepCw;
  const span = ccw ? -pos(a1 - a2) : sweepCw;

  const pts: PolygonPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a1 + (span * i) / steps;
    pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return pts;
}

function extractBoundarySegments(
  objects: DocumentObject[],
  layers: DocumentLayer[],
): Segment[] {
  const visibleLayerIds = new Set(
    layers.filter((l) => l.visible).map((l) => l.id),
  );
  const segments: Segment[] = [];

  const pushPoly = (pts: PolygonPoint[], closed: boolean) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (Math.hypot(b.x - a.x, b.y - a.y) > EPS) {
        segments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      }
    }
    if (closed && pts.length >= 3) {
      const a = pts[pts.length - 1];
      const b = pts[0];
      if (Math.hypot(b.x - a.x, b.y - a.y) > EPS) {
        segments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      }
    }
  };

  for (const obj of objects) {
    if (obj.layerId && !visibleLayerIds.has(obj.layerId)) continue;
    // Skip non-boundary objects and stroke-less bucket-fill polygons
    if (obj.type === "point" || obj.type === "text") continue;
    if (obj.type === "brush" && ((obj.blur ?? 0) > 0 || obj.stroke === "none")) continue;
    if (obj.type === "polygon" && obj.stroke === "none") continue;

    const rot =
      typeof obj.rotation === "number" && Number.isFinite(obj.rotation)
        ? obj.rotation
        : 0;
    const pivot = getObjectPivot(obj);
    const xform = (p: PolygonPoint) => rotatePt(p.x, p.y, pivot.x, pivot.y, rot);

    if (obj.type === "line") {
      pushPoly(
        [xform({ x: obj.x1, y: obj.y1 }), xform({ x: obj.x2, y: obj.y2 })],
        false,
      );
    } else if (obj.type === "rectangle") {
      const pts = [
        { x: obj.x, y: obj.y },
        { x: obj.x + obj.width, y: obj.y },
        { x: obj.x + obj.width, y: obj.y + obj.height },
        { x: obj.x, y: obj.y + obj.height },
      ].map(xform);
      pushPoly(pts, true);
    } else if (obj.type === "polygon") {
      pushPoly(obj.points.map(xform), true);
    } else if (obj.type === "circle") {
      const steps = 64;
      const pts: PolygonPoint[] = [];
      for (let i = 0; i < steps; i++) {
        const a = (Math.PI * 2 * i) / steps;
        pts.push(
          xform({
            x: obj.cx + obj.radius * Math.cos(a),
            y: obj.cy + obj.radius * Math.sin(a),
          }),
        );
      }
      pushPoly(pts, true);
    } else if (obj.type === "arc") {
      const pts = getArcPolyline(
        { x: obj.x1, y: obj.y1 },
        { x: obj.xm, y: obj.ym },
        { x: obj.x2, y: obj.y2 },
        36,
      ).map(xform);
      pushPoly(pts, false);
    } else if (obj.type === "brush" && obj.points.length >= 2) {
      pushPoly(obj.points.map(xform), false);
    }
  }

  return segments;
}

/** Signed polygon area in SVG coords (+y down): positive = clockwise (bounded face). */
export function signedPolygonArea(pts: PolygonPoint[]): number {
  let sum = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    sum += pts[j].x * pts[i].y - pts[i].x * pts[j].y;
  }
  return sum / 2;
}

export function polygonArea(pts: PolygonPoint[]): number {
  return Math.abs(signedPolygonArea(pts));
}

export function pointInPolygon(
  point: PolygonPoint,
  pts: PolygonPoint[],
): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    const intersects =
      (a.y > point.y) !== (b.y > point.y) &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

function simplifyCollinear(pts: PolygonPoint[]): PolygonPoint[] {
  if (pts.length <= 3) return pts;
  const out: PolygonPoint[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const len1 = Math.hypot(dx1, dy1);
    const len2 = Math.hypot(dx2, dy2);
    if (len1 < EPS || len2 < EPS) continue;
    const cross = Math.abs(dx1 * dy2 - dy1 * dx2) / (len1 * len2);
    if (cross > 1e-3) {
      out.push(curr);
    }
  }
  return out.length >= 3 ? out : pts;
}

function projectParam(p: PolygonPoint, s: Segment): number {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return 0;
  return ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / lenSq;
}

function pointToSegmentDist(p: PolygonPoint, s: Segment): number {
  const t = Math.max(0, Math.min(1, projectParam(p, s)));
  const px = s.x1 + t * (s.x2 - s.x1);
  const py = s.y1 + t * (s.y2 - s.y1);
  return Math.hypot(p.x - px, p.y - py);
}

/**
 * Mencari poligon bidang tertutup terkecil yang dibatasi oleh semua garis/bentuk
 * terlihat pada kanvas dan melingkupi titik klik (clickPoint).
 */
/**
 * Menutup celah mikro (<= GAP_CLOSE_MM) pada ujung-ujung segmen terhadap ujung atau badan segmen lain
 * agar garis yang secara visual sudah menempel (tertutup tinta stroke) tidak pernah bocor saat Fill.
 */
interface SegBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const SPATIAL_GRID_CELL_MM = 14;
const CELL_KEY_BIAS = 32768;
const CELL_KEY_STRIDE = 65536;

function spatialCellKey(cx: number, cy: number): number {
  return (cx + CELL_KEY_BIAS) * CELL_KEY_STRIDE + (cy + CELL_KEY_BIAS);
}

/**
 * Membangun indeks Spatial Grid seragam untuk daftar AABB segmen.
 * Menjaga urutan indeks segmen (0..n-1) tetap naik di setiap sel agar hasil geometri
 * 100% identik dengan pemindaian penuh O(N^2).
 */
function buildSegmentSpatialGrid(
  boxes: readonly SegBox[],
  cellSize = SPATIAL_GRID_CELL_MM,
): Map<number, number[]> {
  const grid = new Map<number, number[]>();
  const inv = 1 / cellSize;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const minCx = Math.floor(b.minX * inv);
    const maxCx = Math.floor(b.maxX * inv);
    const minCy = Math.floor(b.minY * inv);
    const maxCy = Math.floor(b.maxY * inv);
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = spatialCellKey(cx, cy);
        let bucket = grid.get(key);
        if (!bucket) {
          bucket = [];
          grid.set(key, bucket);
        }
        bucket.push(i);
      }
    }
  }
  return grid;
}

/**
 * Menutup celah mikro (<= GAP_CLOSE_MM) pada ujung-ujung segmen terhadap ujung atau badan segmen lain
 * agar garis yang secara visual sudah menempel (tertutup tinta stroke) tidak pernah bocor saat Fill.
 * Menggunakan Spatial Grid untuk memangkas pencarian O(N^2) menjadi lokal ~O(N) dengan hasil identik.
 */
function healMicroGaps(segments: Segment[]): Segment[] {
  const healed = segments.map((s) => ({ ...s }));
  const n = healed.length;
  if (n < 2) return healed;

  // Perluas AABB sebesar 2 * GAP_CLOSE_MM agar pergeseran ujung <= GAP_CLOSE_MM tetap berada di dalam sel terindeks.
  const pad = GAP_CLOSE_MM * 2;
  const boxes: SegBox[] = healed.map((s) => ({
    minX: Math.min(s.x1, s.x2) - pad,
    maxX: Math.max(s.x1, s.x2) + pad,
    minY: Math.min(s.y1, s.y2) - pad,
    maxY: Math.max(s.y1, s.y2) + pad,
  }));

  const cellSize = SPATIAL_GRID_CELL_MM;
  const inv = 1 / cellSize;
  const grid = buildSegmentSpatialGrid(boxes, cellSize);

  for (let i = 0; i < n; i++) {
    const a = healed[i];
    const endsA: [number, number][] = [
      [a.x1, a.y1],
      [a.x2, a.y2],
    ];
    for (let ea = 0; ea < 2; ea++) {
      const [px, py] = endsA[ea];
      const bucket = grid.get(spatialCellKey(Math.floor(px * inv), Math.floor(py * inv)));
      if (!bucket || bucket.length <= 1) continue;

      let bestDist = GAP_CLOSE_MM;
      let snapX = px;
      let snapY = py;
      let snapped = false;

      // Cek ke ujung segmen lain dulu (hanya kandidat dalam sel lokal)
      for (let bi = 0; bi < bucket.length; bi++) {
        const j = bucket[bi];
        if (i === j) continue;
        const b = healed[j];
        const d1 = Math.hypot(px - b.x1, py - b.y1);
        if (d1 > 1e-6 && d1 < bestDist) {
          bestDist = d1;
          snapX = b.x1;
          snapY = b.y1;
          snapped = true;
        }
        const d2 = Math.hypot(px - b.x2, py - b.y2);
        if (d2 > 1e-6 && d2 < bestDist) {
          bestDist = d2;
          snapX = b.x2;
          snapY = b.y2;
          snapped = true;
        }
      }

      // Jika belum menempel ke ujung lain, cek ke badan segmen lain (T-junction)
      if (!snapped) {
        for (let bi = 0; bi < bucket.length; bi++) {
          const j = bucket[bi];
          if (i === j) continue;
          const b = healed[j];
          const t = Math.max(0, Math.min(1, projectParam({ x: px, y: py }, b)));
          const qx = b.x1 + t * (b.x2 - b.x1);
          const qy = b.y1 + t * (b.y2 - b.y1);
          const d = Math.hypot(px - qx, py - qy);
          if (d > 1e-6 && d < bestDist) {
            bestDist = d;
            snapX = qx;
            snapY = qy;
            snapped = true;
          }
        }
      }

      if (snapped) {
        if (ea === 0) {
          a.x1 = snapX;
          a.y1 = snapY;
        } else {
          a.x2 = snapX;
          a.y2 = snapY;
        }
      }
    }
  }
  return healed;
}

export function findEnclosedRegionAt(
  clickPoint: PolygonPoint,
  objects: DocumentObject[],
  layers: DocumentLayer[],
): PolygonPoint[] | null {
  const extracted = extractBoundarySegments(objects, layers);
  if (extracted.length < 3) return null;
  const rawSegments = healMicroGaps(extracted);
  const segCount = rawSegments.length;

  // 1. Precompute bounding boxes + Spatial Grid untuk penyaringan pasangan perpotongan
  const boxes: SegBox[] = rawSegments.map((s) => ({
    minX: Math.min(s.x1, s.x2) - EPS,
    maxX: Math.max(s.x1, s.x2) + EPS,
    minY: Math.min(s.y1, s.y2) - EPS,
    maxY: Math.max(s.y1, s.y2) + EPS,
  }));

  const cellSize = SPATIAL_GRID_CELL_MM;
  const inv = 1 / cellSize;
  const grid = buildSegmentSpatialGrid(boxes, cellSize);

  // Split parameter lists per segment
  const splits: number[][] = rawSegments.map(() => [0, 1]);
  const seenStamp = new Int32Array(segCount);

  for (let i = 0; i < segCount; i++) {
    const a = rawSegments[i];
    const ba = boxes[i];
    const ax = a.x2 - a.x1;
    const ay = a.y2 - a.y1;
    const lenA = Math.max(Math.hypot(ax, ay), 1e-6);
    const tTol = EPS / lenA;
    const stamp = i + 1;

    const minCx = Math.floor(ba.minX * inv);
    const maxCx = Math.floor(ba.maxX * inv);
    const minCy = Math.floor(ba.minY * inv);
    const maxCy = Math.floor(ba.maxY * inv);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = grid.get(spatialCellKey(cx, cy));
        if (!bucket) continue;
        for (let bi = 0; bi < bucket.length; bi++) {
          const j = bucket[bi];
          if (j <= i || seenStamp[j] === stamp) continue;
          seenStamp[j] = stamp;

          const bb = boxes[j];
          if (
            ba.maxX < bb.minX ||
            bb.maxX < ba.minX ||
            ba.maxY < bb.minY ||
            bb.maxY < ba.minY
          ) {
            continue;
          }

          const b = rawSegments[j];
          const bx = b.x2 - b.x1;
          const by = b.y2 - b.y1;
          const denom = ax * by - ay * bx;

          if (Math.abs(denom) > 1e-8) {
            const dx = b.x1 - a.x1;
            const dy = b.y1 - a.y1;
            const t = (dx * by - dy * bx) / denom;
            const u = (dx * ay - dy * ax) / denom;
            const uTol = EPS / Math.max(Math.hypot(bx, by), 1e-6);

            if (t >= -tTol && t <= 1 + tTol && u >= -uTol && u <= 1 + uTol) {
              const tc = Math.max(0, Math.min(1, t));
              const uc = Math.max(0, Math.min(1, u));
              if (tc > 1e-5 && tc < 1 - 1e-5) splits[i].push(tc);
              if (uc > 1e-5 && uc < 1 - 1e-5) splits[j].push(uc);
            }
          } else {
            // Collinear / overlapping segments: split at each other's endpoints
            const ptsB = [
              { x: b.x1, y: b.y1 },
              { x: b.x2, y: b.y2 },
            ];
            for (const p of ptsB) {
              if (pointToSegmentDist(p, a) <= EPS) {
                const t = projectParam(p, a);
                if (t > 1e-5 && t < 1 - 1e-5) splits[i].push(t);
              }
            }
            const ptsA = [
              { x: a.x1, y: a.y1 },
              { x: a.x2, y: a.y2 },
            ];
            for (const p of ptsA) {
              if (pointToSegmentDist(p, b) <= EPS) {
                const u = projectParam(p, b);
                if (u > 1e-5 && u < 1 - 1e-5) splits[j].push(u);
              }
            }
          }
        }
      }
    }
  }

  // 2. Build snapped vertices & deduplicated atomic undirected edges (numeric keys, bebas alokasi string)
  const vertexMap = new Map<number, number>();
  const vertices: PolygonPoint[] = [];
  const VTX_BIAS = 1_000_000;
  const VTX_STRIDE = 2_000_003;

  function getVertexId(x: number, y: number): number {
    const qx = Math.round(x * SNAP_SCALE);
    const qy = Math.round(y * SNAP_SCALE);
    const key = (qx + VTX_BIAS) * VTX_STRIDE + (qy + VTX_BIAS);
    const existing = vertexMap.get(key);
    if (existing !== undefined) return existing;
    const id = vertices.length;
    vertexMap.set(key, id);
    vertices.push({ x: qx / SNAP_SCALE, y: qy / SNAP_SCALE });
    return id;
  }

  const edgeKeys = new Set<number>();
  const adj: number[][] = [];
  const EDGE_STRIDE = 1_048_576; // aman hingga >1 juta vertex

  function addEdge(u: number, v: number) {
    if (u === v) return;
    const lo = u < v ? u : v;
    const hi = u < v ? v : u;
    const key = lo * EDGE_STRIDE + hi;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    const maxNode = hi;
    while (adj.length <= maxNode) adj.push([]);
    adj[u].push(v);
    adj[v].push(u);
  }

  for (let i = 0; i < segCount; i++) {
    const s = rawSegments[i];
    const ts = splits[i].sort((a, b) => a - b);
    const uniq: number[] = [ts[0]];
    for (let k = 1; k < ts.length; k++) {
      if (ts[k] - uniq[uniq.length - 1] > 1e-5) {
        uniq.push(ts[k]);
      }
    }
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    for (let k = 0; k < uniq.length - 1; k++) {
      const t0 = uniq[k];
      const t1 = uniq[k + 1];
      const u = getVertexId(s.x1 + t0 * dx, s.y1 + t0 * dy);
      const v = getVertexId(s.x1 + t1 * dx, s.y1 + t1 * dy);
      addEdge(u, v);
    }
  }

  // Sort neighbors by angle & build compact half-edge offset table for O(1) Uint8Array visited tracking
  const numNodes = adj.length;
  const nodeOffsets = new Int32Array(numNodes + 1);
  let totalHalfEdges = 0;
  for (let u = 0; u < numNodes; u++) {
    const pu = vertices[u];
    const nbs = adj[u];
    if (nbs.length > 1) {
      nbs.sort((va, vb) => {
        const pa = vertices[va];
        const pb = vertices[vb];
        return Math.atan2(pa.y - pu.y, pa.x - pu.x) - Math.atan2(pb.y - pu.y, pb.x - pu.x);
      });
    }
    nodeOffsets[u] = totalHalfEdges;
    totalHalfEdges += nbs.length;
  }
  nodeOffsets[numNodes] = totalHalfEdges;

  // 3. Trace all minimal faces via directed half-edges (Uint8Array visited + AABB fast reject)
  const visited = new Uint8Array(totalHalfEdges);
  let bestFace: PolygonPoint[] | null = null;
  let bestArea = Infinity;
  const maxSteps = totalHalfEdges + 4;

  for (let u0 = 0; u0 < numNodes; u0++) {
    const startOff = nodeOffsets[u0];
    const nbs0 = adj[u0];
    for (let k0 = 0; k0 < nbs0.length; k0++) {
      const startHe = startOff + k0;
      if (visited[startHe] !== 0) continue;

      const faceIds: number[] = [];
      let u = u0;
      let heIdx = startHe;
      let v = nbs0[k0];
      let steps = 0;
      let fMinX = Infinity;
      let fMaxX = -Infinity;
      let fMinY = Infinity;
      let fMaxY = -Infinity;

      while (steps < maxSteps) {
        if (visited[heIdx] !== 0) break;
        visited[heIdx] = 1;
        faceIds.push(u);
        const pu = vertices[u];
        if (pu.x < fMinX) fMinX = pu.x;
        if (pu.x > fMaxX) fMaxX = pu.x;
        if (pu.y < fMinY) fMinY = pu.y;
        if (pu.y > fMaxY) fMaxY = pu.y;

        const neighbors = adj[v];
        const backIdx = neighbors.indexOf(u);
        if (backIdx === -1) break;
        // Next clockwise-tightest turn in SVG coords (+y down)
        const nextK = (backIdx - 1 + neighbors.length) % neighbors.length;
        u = v;
        heIdx = nodeOffsets[v] + nextK;
        v = neighbors[nextK];
        steps++;
        if (heIdx === startHe) break;
      }

      if (faceIds.length < 3 || heIdx !== startHe) continue;

      // Fast AABB reject sebelum alokasi poligon & pointInPolygon
      if (
        clickPoint.x < fMinX ||
        clickPoint.x > fMaxX ||
        clickPoint.y < fMinY ||
        clickPoint.y > fMaxY
      ) {
        continue;
      }

      const poly = faceIds.map((id) => vertices[id]);
      const signedArea = signedPolygonArea(poly);

      // In SVG (+y down), positive signed area = bounded interior face
      if (signedArea <= 0.05) continue;

      if (signedArea < bestArea && pointInPolygon(clickPoint, poly)) {
        bestArea = signedArea;
        bestFace = simplifyCollinear(poly);
      }
    }
  }

  return bestFace;
}
