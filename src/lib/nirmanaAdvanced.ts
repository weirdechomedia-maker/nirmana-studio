import type { DocumentLayer, DocumentObject, PolygonPoint } from "../types/document";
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
      return { ...obj, points: obj.points.map(warp) };
    }

    if (obj.type === "brush") {
      return { ...obj, points: obj.points.map(warp) };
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
export function findSmartSnapPoint(
  raw: Coordinate,
  objects: DocumentObject[],
  toleranceMm = 4.5,
  canvasWidth?: number,
  canvasHeight?: number,
  gridSpacingMm = 0,
): Coordinate | null {
  let best: Coordinate | null = null;
  let bestDist = toleranceMm;

  const checkPoint = (x: number, y: number, bonusTol = 0) => {
    const d = Math.hypot(raw.x - x, raw.y - y);
    if (d < bestDist + bonusTol && (best === null || d < bestDist)) {
      bestDist = d;
      best = { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
    }
  };

  // 1. PRIORITAS 1: Titik jangkar eksak (sudut kanvas, pusat, ujung/titik tengah garis, perpotongan 2 garis solid)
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

  const lines: { x1: number; y1: number; x2: number; y2: number }[] = [];

  for (const obj of objects) {
    if (obj.type === "line") {
      lines.push({ x1: obj.x1, y1: obj.y1, x2: obj.x2, y2: obj.y2 });
      checkPoint(obj.x1, obj.y1);
      checkPoint(obj.x2, obj.y2);
      checkPoint((obj.x1 + obj.x2) / 2, (obj.y1 + obj.y2) / 2);
    } else if (obj.type === "arc") {
      checkPoint(obj.x1, obj.y1);
      checkPoint(obj.xm, obj.ym);
      checkPoint(obj.x2, obj.y2);
    } else if (obj.type === "rectangle") {
      const rx2 = obj.x + obj.width;
      const ry2 = obj.y + obj.height;
      checkPoint(obj.x, obj.y);
      checkPoint(rx2, obj.y);
      checkPoint(obj.x, ry2);
      checkPoint(rx2, ry2);
      checkPoint(obj.x + obj.width / 2, obj.y + obj.height / 2);
      lines.push(
        { x1: obj.x, y1: obj.y, x2: rx2, y2: obj.y },
        { x1: rx2, y1: obj.y, x2: rx2, y2: ry2 },
        { x1: rx2, y1: ry2, x2: obj.x, y2: ry2 },
        { x1: obj.x, y1: ry2, x2: obj.x, y2: obj.y },
      );
    } else if (obj.type === "point") {
      checkPoint(obj.x, obj.y);
    } else if (obj.type === "circle") {
      checkPoint(obj.cx, obj.cy);
    } else if (obj.type === "polygon") {
      const pts = obj.points;
      for (let i = 0; i < pts.length; i++) {
        checkPoint(pts[i].x, pts[i].y);
        if (pts.length <= 40) {
          const nxt = pts[(i + 1) % pts.length];
          lines.push({ x1: pts[i].x, y1: pts[i].y, x2: nxt.x, y2: nxt.y });
        }
      }
    }
  }

  // Perpotongan antara 2 garis solid yang bersilangan
  if (lines.length >= 2 && lines.length <= 220) {
    for (let i = 0; i < lines.length; i++) {
      const a = lines[i];
      for (let j = i + 1; j < lines.length; j++) {
        const b = lines[j];
        const denom = (a.x1 - a.x2) * (b.y1 - b.y2) - (a.y1 - a.y2) * (b.x1 - b.x2);
        if (Math.abs(denom) < 1e-6) continue;
        const t = ((a.x1 - b.x1) * (b.y1 - b.y2) - (a.y1 - b.y1) * (b.x1 - b.x2)) / denom;
        const u = -((a.x1 - a.x2) * (a.y1 - b.y1) - (a.y1 - a.y2) * (a.x1 - b.x1)) / denom;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
          const ix = a.x1 + t * (a.x2 - a.x1);
          const iy = a.y1 + t * (a.y2 - a.y1);
          checkPoint(ix, iy, 0.5);
        }
      }
    }
  }

  if (best) return best;

  // 2. PRIORITAS 2: Magnet langsung ke BADAN GARIS SOLID (diutamakan di atas Base Grid!)
  //    Jika grid aktif dan ada perpotongan baris/kolom grid pada garis solid tersebut, kunci tepat di titik potongnya.
  const segTol = Math.max(4.0, toleranceMm * 0.9);
  let bestSegPt: Coordinate | null = null;
  let bestSegDist = segTol;

  for (const seg of lines) {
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

      // Jika Base Grid aktif, cek apakah ada titik potong garis grid yang tepat jatuh di atas garis solid ini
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

  // Cek juga tepi keliling lingkaran solid
  for (const obj of objects) {
    if (obj.type !== "circle" || obj.radius <= 0) continue;
    const dc = Math.hypot(raw.x - obj.cx, raw.y - obj.cy);
    if (dc < 1e-4) continue;
    const rimDist = Math.abs(dc - obj.radius);
    if (rimDist < bestSegDist) {
      bestSegDist = rimDist;
      bestSegPt = {
        x: Number((obj.cx + ((raw.x - obj.cx) / dc) * obj.radius).toFixed(2)),
        y: Number((obj.cy + ((raw.y - obj.cy) / dc) * obj.radius).toFixed(2)),
      };
    }
  }

  if (bestSegPt) return bestSegPt;

  // 3. PRIORITAS 3: Magnet tepi kertas (mencegah garis sedikit berlebih/kurang di pinggir kanvas)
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
      return {
        x: Math.max(0, Math.min(canvasWidth, Number(sx.toFixed(2)))),
        y: Math.max(0, Math.min(canvasHeight, Number(sy.toFixed(2)))),
      };
    }
  }

  return null;
}

export interface AlignmentGuides {
  verticalX: number | null;
  horizontalY: number | null;
}

/**
 * Smart Alignment Guides: menghitung garis bantu sejajar pusat kanvas / objek lain saat drag.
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
  if (!Number.isFinite(minX)) return { verticalX: null, horizontalY: null };

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;

  let verticalX: number | null = null;
  let horizontalY: number | null = null;

  if (Math.abs(cx - canvasWidth / 2) <= toleranceMm) verticalX = canvasWidth / 2;
  if (Math.abs(cy - canvasHeight / 2) <= toleranceMm) horizontalY = canvasHeight / 2;

  if (verticalX === null || horizontalY === null) {
    for (const obj of objects) {
      if (draggedIds.has(obj.id)) continue;
      const b = getObjectBBox(obj);
      if (!b) continue;
      const ocx = (b.minX + b.maxX) / 2;
      const ocy = (b.minY + b.maxY) / 2;
      if (verticalX === null) {
        if (Math.abs(cx - ocx) <= toleranceMm) verticalX = ocx;
        else if (Math.abs(minX - b.minX) <= toleranceMm) verticalX = b.minX;
        else if (Math.abs(maxX - b.maxX) <= toleranceMm) verticalX = b.maxX;
      }
      if (horizontalY === null) {
        if (Math.abs(cy - ocy) <= toleranceMm) horizontalY = ocy;
        else if (Math.abs(minY - b.minY) <= toleranceMm) horizontalY = b.minY;
        else if (Math.abs(maxY - b.maxY) <= toleranceMm) horizontalY = b.maxY;
      }
      if (verticalX !== null && horizontalY !== null) break;
    }
  }

  return { verticalX, horizontalY };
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
