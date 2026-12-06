import type {
  DocumentLayer,
  DocumentObject,
  PolygonPoint,
} from "../types/document";
import { findEnclosedRegionWithWasm } from "./wasmEngine";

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
      const chordLen = Math.hypot(obj.x2 - obj.x1, obj.y2 - obj.y1);
      const steps = Math.max(10, Math.min(20, Math.ceil(chordLen / 1.5)));
      const pts = getArcPolyline(
        { x: obj.x1, y: obj.y1 },
        { x: obj.xm, y: obj.ym },
        { x: obj.x2, y: obj.y2 },
        steps,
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
function healMicroGaps(segments: Segment[]): Segment[] {
  const healed = segments.map((s) => ({ ...s }));
  const n = healed.length;
  if (n < 2) return healed;

  const order = healed.map((s, idx) => ({
    minX: Math.min(s.x1, s.x2) - GAP_CLOSE_MM,
    maxX: Math.max(s.x1, s.x2) + GAP_CLOSE_MM,
    minY: Math.min(s.y1, s.y2) - GAP_CLOSE_MM,
    maxY: Math.max(s.y1, s.y2) + GAP_CLOSE_MM,
    idx,
  })).sort((a, b) => a.minX - b.minX);

  for (let i = 0; i < n; i++) {
    const a = healed[i];
    const endsA: [number, number][] = [
      [a.x1, a.y1],
      [a.x2, a.y2],
    ];
    for (let ea = 0; ea < 2; ea++) {
      const [px, py] = endsA[ea];
      let bestDist = GAP_CLOSE_MM;
      let bestDistSq = bestDist * bestDist;
      let snapX = px;
      let snapY = py;
      let snapped = false;

      for (let oi = 0; oi < n; oi++) {
        const box = order[oi];
        if (box.minX > px + bestDist) break;
        const j = box.idx;
        if (j === i || box.maxX < px - bestDist || box.maxY < py - bestDist || box.minY > py + bestDist) continue;
        const b = healed[j];
        const dx1 = px - b.x1;
        const dy1 = py - b.y1;
        const d1Sq = dx1 * dx1 + dy1 * dy1;
        if (d1Sq > 1e-12 && d1Sq < bestDistSq) {
          bestDistSq = d1Sq;
          bestDist = Math.sqrt(d1Sq);
          snapX = b.x1;
          snapY = b.y1;
          snapped = true;
        }
        const dx2 = px - b.x2;
        const dy2 = py - b.y2;
        const d2Sq = dx2 * dx2 + dy2 * dy2;
        if (d2Sq > 1e-12 && d2Sq < bestDistSq) {
          bestDistSq = d2Sq;
          bestDist = Math.sqrt(d2Sq);
          snapX = b.x2;
          snapY = b.y2;
          snapped = true;
        }
      }

      if (!snapped) {
        for (let oi = 0; oi < n; oi++) {
          const box = order[oi];
          if (box.minX > px + bestDist) break;
          const j = box.idx;
          if (j === i || box.maxX < px - bestDist || box.maxY < py - bestDist || box.minY > py + bestDist) continue;
          const b = healed[j];
          const t = Math.max(0, Math.min(1, projectParam({ x: px, y: py }, b)));
          const qx = b.x1 + t * (b.x2 - b.x1);
          const qy = b.y1 + t * (b.y2 - b.y1);
          const dx = px - qx;
          const dy = py - qy;
          const dSq = dx * dx + dy * dy;
          if (dSq > 1e-12 && dSq < bestDistSq) {
            bestDistSq = dSq;
            bestDist = Math.sqrt(dSq);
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
  const wasmResult = findEnclosedRegionWithWasm(clickPoint, extracted);
  if (wasmResult !== undefined) {
    return wasmResult;
  }
  const rawSegments = healMicroGaps(extracted).sort(
    (a, b) => Math.min(a.x1, a.x2) - Math.min(b.x1, b.x2),
  );

  // 1. Precompute bounding boxes
  const boxes = rawSegments.map((s) => ({
    minX: Math.min(s.x1, s.x2) - EPS,
    maxX: Math.max(s.x1, s.x2) + EPS,
    minY: Math.min(s.y1, s.y2) - EPS,
    maxY: Math.max(s.y1, s.y2) + EPS,
  }));

  // Split parameter lists per segment
  const splits: number[][] = rawSegments.map(() => [0, 1]);

  for (let i = 0; i < rawSegments.length; i++) {
    const a = rawSegments[i];
    const ba = boxes[i];
    const ax = a.x2 - a.x1;
    const ay = a.y2 - a.y1;

    for (let j = i + 1; j < rawSegments.length; j++) {
      const bb = boxes[j];
      if (bb.minX > ba.maxX) break;
      if (ba.maxY < bb.minY || bb.maxY < ba.minY) {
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

        const tTol = EPS / Math.max(Math.hypot(ax, ay), 1e-6);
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

  // 2. Build snapped vertices & deduplicated atomic undirected edges
  const vertexMap = new Map<string, number>();
  const vertices: PolygonPoint[] = [];

  function getVertexId(x: number, y: number): number {
    const qx = Math.round(x * SNAP_SCALE);
    const qy = Math.round(y * SNAP_SCALE);
    const key = `${qx},${qy}`;
    const existing = vertexMap.get(key);
    if (existing !== undefined) return existing;
    const id = vertices.length;
    vertexMap.set(key, id);
    vertices.push({ x: qx / SNAP_SCALE, y: qy / SNAP_SCALE });
    return id;
  }

  const edgeKeys = new Set<string>();
  const adj: number[][] = [];

  function addEdge(u: number, v: number) {
    if (u === v) return;
    const lo = Math.min(u, v);
    const hi = Math.max(u, v);
    const key = `${lo}:${hi}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    while (adj.length <= Math.max(u, v)) adj.push([]);
    adj[u].push(v);
    adj[v].push(u);
  }

  for (let i = 0; i < rawSegments.length; i++) {
    const s = rawSegments[i];
    const ts = splits[i].sort((a, b) => a - b);
    const uniq: number[] = [ts[0]];
    for (let k = 1; k < ts.length; k++) {
      if (ts[k] - uniq[uniq.length - 1] > 1e-5) {
        uniq.push(ts[k]);
      }
    }
    for (let k = 0; k < uniq.length - 1; k++) {
      const t0 = uniq[k];
      const t1 = uniq[k + 1];
      const u = getVertexId(s.x1 + t0 * (s.x2 - s.x1), s.y1 + t0 * (s.y2 - s.y1));
      const v = getVertexId(s.x1 + t1 * (s.x2 - s.x1), s.y1 + t1 * (s.y2 - s.y1));
      addEdge(u, v);
    }
  }

  // Prune degree-1 dangling tails iteratively so they don't break face loops
  // (We keep adj intact via a degree counter or just trace all half-edges;
  // half-edge tracing naturally handles bridges, and pruning degree-1 simplifies cleanly.)
  for (let u = 0; u < adj.length; u++) {
    const pu = vertices[u];
    adj[u].sort((va, vb) => {
      const pa = vertices[va];
      const pb = vertices[vb];
      return Math.atan2(pa.y - pu.y, pa.x - pu.x) - Math.atan2(pb.y - pu.y, pb.x - pu.x);
    });
  }

  // 3. Trace all minimal faces via directed half-edges
  const visited = new Set<string>();
  let bestFace: PolygonPoint[] | null = null;
  let bestArea = Infinity;

  for (let u0 = 0; u0 < adj.length; u0++) {
    for (const v0 of adj[u0]) {
      const startKey = `${u0}->${v0}`;
      if (visited.has(startKey)) continue;

      const faceIds: number[] = [];
      let u = u0;
      let v = v0;
      let steps = 0;
      const maxSteps = edgeKeys.size * 2 + 4;

      while (steps < maxSteps) {
        const key = `${u}->${v}`;
        if (visited.has(key)) break;
        visited.add(key);
        faceIds.push(u);

        const neighbors = adj[v];
        const backIdx = neighbors.indexOf(u);
        if (backIdx === -1) break;
        // Next clockwise-tightest turn in SVG coords (+y down)
        const nextV = neighbors[(backIdx - 1 + neighbors.length) % neighbors.length];
        u = v;
        v = nextV;
        steps++;
        if (u === u0 && v === v0) break;
      }

      if (faceIds.length < 3 || u !== u0 || v !== v0) continue;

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
