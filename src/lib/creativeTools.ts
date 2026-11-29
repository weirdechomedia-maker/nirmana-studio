import type { DocumentObject, PolygonPoint } from "../types/document";

interface Seg2D {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function collectSolidObstacles(
  objects: readonly DocumentObject[],
  canvasWidth: number,
  canvasHeight: number,
): { segments: Seg2D[]; circles: { cx: number; cy: number; r: number }[] } {
  const segments: Seg2D[] = [
    // 4 tepi kertas selalu menjadi batas akhir ray
    { x1: 0, y1: 0, x2: canvasWidth, y2: 0 },
    { x1: canvasWidth, y1: 0, x2: canvasWidth, y2: canvasHeight },
    { x1: canvasWidth, y1: canvasHeight, x2: 0, y2: canvasHeight },
    { x1: 0, y1: canvasHeight, x2: 0, y2: 0 },
  ];
  const circles: { cx: number; cy: number; r: number }[] = [];

  for (const obj of objects) {
    if (obj.stroke === "none" && obj.type === "polygon") continue;
    if (obj.type === "line") {
      segments.push({ x1: obj.x1, y1: obj.y1, x2: obj.x2, y2: obj.y2 });
    } else if (obj.type === "rectangle") {
      const x2 = obj.x + obj.width;
      const y2 = obj.y + obj.height;
      segments.push(
        { x1: obj.x, y1: obj.y, x2, y2: obj.y },
        { x1: x2, y1: obj.y, x2, y2 },
        { x1: x2, y1: y2, x2: obj.x, y2 },
        { x1: obj.x, y1: y2, x2: obj.x, y2: obj.y },
      );
    } else if (obj.type === "polygon" && obj.points.length >= 3) {
      const pts = obj.points;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        segments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      }
    } else if (obj.type === "circle" && obj.radius > 0) {
      circles.push({ cx: obj.cx, cy: obj.cy, r: obj.radius });
    }
  }
  return { segments, circles };
}

function castRayNearest(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  minT: number,
  segments: readonly Seg2D[],
  circles: readonly { cx: number; cy: number; r: number }[],
): PolygonPoint | null {
  let bestT = Infinity;

  // Ray: P(t) = (ox + t*dx, oy + t*dy), t >= minT
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const sx = s.x2 - s.x1;
    const sy = s.y2 - s.y1;
    const denom = dx * sy - dy * sx;
    if (Math.abs(denom) < 1e-8) continue;
    const qpx = s.x1 - ox;
    const qpy = s.y1 - oy;
    const t = (qpx * sy - qpy * sx) / denom;
    const u = (qpx * dy - qpy * dx) / denom;
    if (t >= minT && t < bestT && u >= -1e-4 && u <= 1 + 1e-4) {
      bestT = t;
    }
  }

  // Ray-circle intersection
  for (let i = 0; i < circles.length; i++) {
    const c = circles[i];
    const fx = ox - c.cx;
    const fy = oy - c.cy;
    const b = 2 * (fx * dx + fy * dy);
    const cc = fx * fx + fy * fy - c.r * c.r;
    const disc = b * b - 4 * cc;
    if (disc < 0) continue;
    const sqrtD = Math.sqrt(disc);
    const t1 = (-b - sqrtD) * 0.5;
    const t2 = (-b + sqrtD) * 0.5;
    if (t1 >= minT && t1 < bestT) bestT = t1;
    if (t2 >= minT && t2 < bestT) bestT = t2;
  }

  if (!Number.isFinite(bestT)) return null;
  return {
    x: Number((ox + bestT * dx).toFixed(2)),
    y: Number((oy + bestT * dy).toFixed(2)),
  };
}

/**
 * Ide 1 — Auto-Extend / Ray Line:
 * Memperpanjang garis pendek secara otomatis ke kedua arah sepanjang lajurnya
 * sampai berhenti tepat di garis solid terdekat atau tepi kertas (0 celah, 0 berlebih).
 */
export function extendLineToBoundaries(
  start: PolygonPoint,
  end: PolygonPoint,
  objects: readonly DocumentObject[],
  canvasWidth: number,
  canvasHeight: number,
): { x1: number; y1: number; x2: number; y2: number } {
  const vx = end.x - start.x;
  const vy = end.y - start.y;
  const len = Math.hypot(vx, vy);
  if (len < 0.25) {
    return { x1: start.x, y1: start.y, x2: end.x, y2: end.y };
  }
  const ux = vx / len;
  const uy = vy / len;

  const { segments, circles } = collectSolidObstacles(objects, canvasWidth, canvasHeight);
  const eps = 0.05;

  // Ray maju dari start melewati end (minT = len - eps), ray mundur dari end melewati start
  const fwdHit = castRayNearest(start.x, start.y, ux, uy, Math.max(eps, len - eps), segments, circles);
  const bwdHit = castRayNearest(end.x, end.y, -ux, -uy, Math.max(eps, len - eps), segments, circles);

  const p1 = bwdHit ?? start;
  const p2 = fwdHit ?? end;
  return {
    x1: Math.max(0, Math.min(canvasWidth, p1.x)),
    y1: Math.max(0, Math.min(canvasHeight, p1.y)),
    x2: Math.max(0, Math.min(canvasWidth, p2.x)),
    y2: Math.max(0, Math.min(canvasHeight, p2.y)),
  };
}

export type ProportionalRepeatMode = "grid" | "step-scale" | "radial";

export interface ProportionalRepeatOptions {
  mode: ProportionalRepeatMode;
  cols?: number;
  rows?: number;
  gapMm?: number;
  steps?: number;
  scalePercent?: number; // mis. 85 = mengecil 85% tiap langkah
  canvasWidth: number;
  canvasHeight: number;
  genId: () => string;
}

function getUnionBounds(objects: readonly DocumentObject[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const include = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const obj of objects) {
    if (obj.type === "point" || obj.type === "text") {
      include(obj.x, obj.y);
    } else if (obj.type === "line") {
      include(obj.x1, obj.y1);
      include(obj.x2, obj.y2);
    } else if (obj.type === "rectangle") {
      include(obj.x, obj.y);
      include(obj.x + obj.width, obj.y + obj.height);
    } else if (obj.type === "circle") {
      include(obj.cx - obj.radius, obj.cy - obj.radius);
      include(obj.cx + obj.radius, obj.cy + obj.radius);
    } else if (obj.type === "arc") {
      include(obj.x1, obj.y1);
      include(obj.xm, obj.ym);
      include(obj.x2, obj.y2);
    } else if (obj.type === "polygon" || obj.type === "brush") {
      for (const p of obj.points) include(p.x, p.y);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

function transformObjPoint(
  obj: DocumentObject,
  fn: (p: PolygonPoint) => PolygonPoint,
  scaleFactor: number,
  rotDeltaDeg: number,
  newId: string,
): DocumentObject {
  const baseRot = typeof obj.rotation === "number" && Number.isFinite(obj.rotation) ? obj.rotation : 0;
  const nextRot = ((baseRot + rotDeltaDeg) % 360 + 360) % 360;
  const rotPatch = baseRot !== 0 || rotDeltaDeg !== 0 ? { rotation: Number(nextRot.toFixed(2)) } : {};

  switch (obj.type) {
    case "point": {
      const p = fn({ x: obj.x, y: obj.y });
      return {
        ...obj,
        ...rotPatch,
        id: newId,
        x: p.x,
        y: p.y,
        size: Number(Math.max(0.5, (obj.size ?? 2) * scaleFactor).toFixed(2)),
      };
    }
    case "line": {
      const p1 = fn({ x: obj.x1, y: obj.y1 });
      const p2 = fn({ x: obj.x2, y: obj.y2 });
      return { ...obj, id: newId, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
    }
    case "rectangle": {
      if (Math.abs(rotDeltaDeg) < 1e-4) {
        const p1 = fn({ x: obj.x, y: obj.y });
        const p2 = fn({ x: obj.x + obj.width, y: obj.y + obj.height });
        return {
          ...obj,
          id: newId,
          x: Number(Math.min(p1.x, p2.x).toFixed(2)),
          y: Number(Math.min(p1.y, p2.y).toFixed(2)),
          width: Number(Math.max(0.5, Math.abs(p2.x - p1.x)).toFixed(2)),
          height: Number(Math.max(0.5, Math.abs(p2.y - p1.y)).toFixed(2)),
        };
      }
      // Jika diputar, konversi ke poligon 4 sudut agar sudut putarnya akurat
      const corners = [
        fn({ x: obj.x, y: obj.y }),
        fn({ x: obj.x + obj.width, y: obj.y }),
        fn({ x: obj.x + obj.width, y: obj.y + obj.height }),
        fn({ x: obj.x, y: obj.y + obj.height }),
      ];
      return {
        id: newId,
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
    case "circle": {
      const c = fn({ x: obj.cx, y: obj.cy });
      return {
        ...obj,
        id: newId,
        cx: c.x,
        cy: c.y,
        radius: Number(Math.max(0.5, obj.radius * scaleFactor).toFixed(2)),
      };
    }
    case "arc": {
      const p1 = fn({ x: obj.x1, y: obj.y1 });
      const pm = fn({ x: obj.xm, y: obj.ym });
      const p2 = fn({ x: obj.x2, y: obj.y2 });
      return { ...obj, id: newId, x1: p1.x, y1: p1.y, xm: pm.x, ym: pm.y, x2: p2.x, y2: p2.y };
    }
    case "polygon":
      return { ...obj, id: newId, points: obj.points.map(fn) };
    case "brush":
      return { ...obj, id: newId, points: obj.points.map(fn) };
    case "text": {
      const p = fn({ x: obj.x, y: obj.y });
      return {
        ...obj,
        ...rotPatch,
        id: newId,
        x: p.x,
        y: p.y,
        fontSize: Number(Math.max(4, obj.fontSize * scaleFactor).toFixed(2)),
      };
    }
  }
}

/**
 * Ide 2 — Duplikasi Pola Berulang Sesuai Proporsi:
 * - "grid": mengulang modul terpilih sebanyak cols × rows sesuai proporsi bbox + gapMm.
 * - "step-scale": menggandakan modul dengan skala progresif (mis. 85% tiap langkah) menuju pusat kanvas.
 * - "radial": memutar & menggandakan modul mengelilingi pusat kanvas secara merata.
 */
export function generateProportionalRepeat(
  selectedObjects: readonly DocumentObject[],
  options: ProportionalRepeatOptions,
): DocumentObject[] {
  if (selectedObjects.length === 0) return [];
  const bounds = getUnionBounds(selectedObjects);
  if (!bounds) return [];

  const { mode, canvasWidth, canvasHeight, genId } = options;
  const cx = canvasWidth / 2;
  const cy = canvasHeight / 2;
  const out: DocumentObject[] = [];
  const maxOut = 600;

  if (mode === "grid") {
    const cols = Math.max(1, Math.min(20, Math.round(options.cols ?? 3)));
    const rows = Math.max(1, Math.min(20, Math.round(options.rows ?? 3)));
    const gap = Number.isFinite(options.gapMm) ? Number(options.gapMm) : 0;
    const bw = Math.max(2, bounds.maxX - bounds.minX);
    const bh = Math.max(2, bounds.maxY - bounds.minY);
    const stepX = bw + gap;
    const stepY = bh + gap;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (r === 0 && c === 0) continue; // lewati modul asli
        const dx = c * stepX;
        const dy = r * stepY;
        const shift = (p: PolygonPoint): PolygonPoint => ({
          x: Number((p.x + dx).toFixed(2)),
          y: Number((p.y + dy).toFixed(2)),
        });
        for (const obj of selectedObjects) {
          if (out.length >= maxOut) return out;
          out.push(transformObjPoint(obj, shift, 1, 0, genId()));
        }
      }
    }
    return out;
  }

  if (mode === "step-scale") {
    const steps = Math.max(1, Math.min(24, Math.round(options.steps ?? 6)));
    const ratio = Math.max(0.4, Math.min(1.5, (options.scalePercent ?? 85) / 100));
    for (let k = 1; k <= steps; k++) {
      const f = Math.pow(ratio, k);
      const scaleFn = (p: PolygonPoint): PolygonPoint => ({
        x: Number((cx + (p.x - cx) * f).toFixed(2)),
        y: Number((cy + (p.y - cy) * f).toFixed(2)),
      });
      for (const obj of selectedObjects) {
        if (out.length >= maxOut) return out;
        out.push(transformObjPoint(obj, scaleFn, f, 0, genId()));
      }
    }
    return out;
  }

  // mode === "radial"
  const steps = Math.max(2, Math.min(36, Math.round(options.steps ?? 8)));
  for (let k = 1; k < steps; k++) {
    const deg = (360 * k) / steps;
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const rotFn = (p: PolygonPoint): PolygonPoint => {
      const dx = p.x - cx;
      const dy = p.y - cy;
      return {
        x: Number((cx + dx * cos - dy * sin).toFixed(2)),
        y: Number((cy + dx * sin + dy * cos).toFixed(2)),
      };
    };
    for (const obj of selectedObjects) {
      if (out.length >= maxOut) return out;
      out.push(transformObjPoint(obj, rotFn, 1, deg, genId()));
    }
  }
  return out;
}
