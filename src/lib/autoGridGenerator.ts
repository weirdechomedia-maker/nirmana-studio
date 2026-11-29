import type { DocumentObject, PolygonPoint } from "../types/document";

export type AutoGridMode = "square" | "diagonal" | "isometric" | "radial";

export interface AutoGridOptions {
  mode: AutoGridMode;
  sizeMm: number;
  marginMm: number;
  canvasWidth: number;
  canvasHeight: number;
  radialSpokes?: number;
  layerId: string;
  strokeColor: string;
  strokeWidth: number;
  opacity: number;
  genId: () => string;
  maxCells?: number;
}

const DEFAULT_MAX_CELLS = 7500;

function roundPt(x: number, y: number): PolygonPoint {
  return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
}

function polyArea(pts: PolygonPoint[]): number {
  let sum = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    sum += pts[j].x * pts[i].y - pts[i].x * pts[j].y;
  }
  return Math.abs(sum) * 0.5;
}

/**
 * Kliping poligon Sutherland-Hodgman terhadap persegi batas [minX, minY, maxX, maxY]
 * agar sel Diagonal, Isometrik, dan Radial terpotong rapi di tepi kertas tanpa keluar batas.
 */
function clipPolygonToRect(
  subject: PolygonPoint[],
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): PolygonPoint[] {
  const clipEdge = (
    pts: PolygonPoint[],
    inside: (p: PolygonPoint) => boolean,
    intersect: (a: PolygonPoint, b: PolygonPoint) => PolygonPoint,
  ): PolygonPoint[] => {
    if (pts.length === 0) return [];
    const out: PolygonPoint[] = [];
    let prev = pts[pts.length - 1];
    let prevIn = inside(prev);
    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const curIn = inside(cur);
      if (curIn) {
        if (!prevIn) out.push(intersect(prev, cur));
        out.push(cur);
      } else if (prevIn) {
        out.push(intersect(prev, cur));
      }
      prev = cur;
      prevIn = curIn;
    }
    return out;
  };

  let pts = subject;
  pts = clipEdge(
    pts,
    (p) => p.x >= minX,
    (a, b) => {
      const t = Math.abs(b.x - a.x) < 1e-9 ? 0 : (minX - a.x) / (b.x - a.x);
      return { x: minX, y: a.y + t * (b.y - a.y) };
    },
  );
  pts = clipEdge(
    pts,
    (p) => p.x <= maxX,
    (a, b) => {
      const t = Math.abs(b.x - a.x) < 1e-9 ? 0 : (maxX - a.x) / (b.x - a.x);
      return { x: maxX, y: a.y + t * (b.y - a.y) };
    },
  );
  pts = clipEdge(
    pts,
    (p) => p.y >= minY,
    (a, b) => {
      const t = Math.abs(b.y - a.y) < 1e-9 ? 0 : (minY - a.y) / (b.y - a.y);
      return { x: a.x + t * (b.x - a.x), y: minY };
    },
  );
  pts = clipEdge(
    pts,
    (p) => p.y <= maxY,
    (a, b) => {
      const t = Math.abs(b.y - a.y) < 1e-9 ? 0 : (maxY - a.y) / (b.y - a.y);
      return { x: a.x + t * (b.x - a.x), y: maxY };
    },
  );

  // Deduplikasi titik berdekatan
  const cleaned: PolygonPoint[] = [];
  for (const p of pts) {
    const rp = roundPt(p.x, p.y);
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(rp.x - prev.x, rp.y - prev.y) > 0.05) {
      cleaned.push(rp);
    }
  }
  if (
    cleaned.length > 2 &&
    Math.hypot(
      cleaned[0].x - cleaned[cleaned.length - 1].x,
      cleaned[0].y - cleaned[cleaned.length - 1].y,
    ) <= 0.05
  ) {
    cleaned.pop();
  }
  return cleaned;
}

/**
 * Menghasilkan sel vektor tertutup siap klik & Fill untuk Auto Grid
 * dalam 4 mode: Kotak (square), Diagonal (belah ketupat 45°), Isometrik (segitiga 60°), dan Radial (juring mandala).
 */
export function generateAutoGridObjects(options: AutoGridOptions): DocumentObject[] {
  const {
    mode,
    canvasWidth,
    canvasHeight,
    layerId,
    strokeColor,
    strokeWidth,
    opacity,
    genId,
    maxCells = DEFAULT_MAX_CELLS,
  } = options;

  const size = Math.max(5, Math.min(300, Math.round(options.sizeMm)));
  const maxMargin = Math.max(0, Math.floor(Math.min(canvasWidth, canvasHeight) / 2) - 1);
  const margin = Math.max(
    0,
    Math.min(maxMargin, Number.isFinite(options.marginMm) ? options.marginMm : 0),
  );

  const startX = margin;
  const endX = canvasWidth - margin;
  const startY = margin;
  const endY = canvasHeight - margin;
  if (endX <= startX || endY <= startY) return [];

  const cells: DocumentObject[] = [];

  const pushClippedPoly = (rawPts: PolygonPoint[]) => {
    if (cells.length >= maxCells) return;
    const clipped = clipPolygonToRect(rawPts, startX, startY, endX, endY);
    if (clipped.length < 3) return;
    if (polyArea(clipped) < 0.5) return;
    cells.push({
      id: genId(),
      type: "polygon",
      layerId,
      points: clipped,
      fill: "none",
      stroke: strokeColor,
      strokeWidth,
      opacity,
    });
  };

  if (mode === "square") {
    const xs: number[] = [];
    for (let x = startX; x < endX - 0.01; x += size) xs.push(Number(x.toFixed(3)));
    xs.push(Number(endX.toFixed(3)));

    const ys: number[] = [];
    for (let y = startY; y < endY - 0.01; y += size) ys.push(Number(y.toFixed(3)));
    ys.push(Number(endY.toFixed(3)));

    for (let row = 0; row < ys.length - 1; row++) {
      const y = ys[row];
      const cellH = Number((ys[row + 1] - y).toFixed(3));
      if (cellH <= 0.01) continue;
      for (let col = 0; col < xs.length - 1; col++) {
        if (cells.length >= maxCells) return cells;
        const x = xs[col];
        const cellW = Number((xs[col + 1] - x).toFixed(3));
        if (cellW <= 0.01) continue;
        cells.push({
          id: genId(),
          type: "rectangle",
          layerId,
          x,
          y,
          width: cellW,
          height: cellH,
          fill: "none",
          stroke: strokeColor,
          strokeWidth,
          opacity,
        });
      }
    }
    return cells;
  }

  if (mode === "diagonal") {
    // Kisi belah ketupat 45° berpusat tepat di (centerX, centerY) dengan jarak diagonal = size (halfD = size / 2),
    // menumpuk 1:1 dengan Base Grid Diagonal dan simetris tepat di titik pusat Mirror ¼!
    const centerX = canvasWidth / 2;
    const centerY = canvasHeight / 2;
    const halfD = size * 0.5;
    const stepX = size;
    const stepY = halfD;
    const halfCols = Math.ceil((Math.max(centerX - startX, endX - centerX) + size) / stepX) + 1;
    const halfRows = Math.ceil((Math.max(centerY - startY, endY - centerY) + size) / stepY) + 1;

    for (let r = -halfRows; r <= halfRows; r++) {
      const cy = centerY + r * stepY;
      // Saat r genap, geser +halfD agar titik (centerX, centerY) jatuh tepat di persimpangan 4 sudut belah ketupat
      const xOffset = (r & 1) === 0 ? halfD : 0;
      for (let c = -halfCols; c <= halfCols; c++) {
        if (cells.length >= maxCells) return cells;
        const cx = centerX + c * stepX + xOffset;
        pushClippedPoly([
          { x: cx, y: cy - halfD },
          { x: cx + halfD, y: cy },
          { x: cx, y: cy + halfD },
          { x: cx - halfD, y: cy },
        ]);
      }
    }
    return cells;
  }

  if (mode === "isometric") {
    // Kisi segitiga sama sisi 60° berpusat tepat di (centerX, centerY),
    // menumpuk 1:1 dengan Base Grid Isometrik (garis vertikal + ±30°) dan simetris terhadap Mirror ¼!
    const centerX = canvasWidth / 2;
    const centerY = canvasHeight / 2;
    const s = size;
    const dx = s * (Math.sqrt(3) / 2);
    const halfS = s * 0.5;
    const halfCols = Math.ceil((Math.max(centerX - startX, endX - centerX) + dx) / dx) + 1;
    const halfRows = Math.ceil((Math.max(centerY - startY, endY - centerY) + s) / s) + 1;

    for (let c = -halfCols; c <= halfCols; c++) {
      const x0 = centerX + c * dx;
      const x1 = x0 + dx;
      const yShift = (c & 1) !== 0 ? halfS : 0;
      for (let r = -halfRows; r <= halfRows; r++) {
        if (cells.length >= maxCells) return cells;
        const y0 = centerY + r * s + yShift;
        // Segitiga menghadap kanan (▶)
        pushClippedPoly([
          { x: x0, y: y0 },
          { x: x1, y: y0 + halfS },
          { x: x0, y: y0 + s },
        ]);
        // Segitiga menghadap kiri (◀)
        pushClippedPoly([
          { x: x1, y: y0 + halfS },
          { x: x1, y: y0 + s + halfS },
          { x: x0, y: y0 + s },
        ]);
      }
    }
    return cells;
  }

  // mode === "radial": Juring konsentris Mandala dipotong rapi ke batas kertas
  const cx = (startX + endX) / 2;
  const cy = (startY + endY) / 2;
  const spokes = Math.max(6, Math.min(48, Math.round(options.radialSpokes ?? 16)));
  const maxR = Math.hypot((endX - startX) / 2, (endY - startY) / 2);
  const rings = Math.max(1, Math.ceil(maxR / size));
  const arcSteps = spokes <= 12 ? 4 : spokes <= 24 ? 3 : 2;
  const dTheta = (Math.PI * 2) / spokes;

  for (let ring = 0; ring < rings; ring++) {
    const r0 = ring * size;
    const r1 = (ring + 1) * size;
    for (let s = 0; s < spokes; s++) {
      if (cells.length >= maxCells) return cells;
      const a0 = -Math.PI / 2 + s * dTheta;
      const pts: PolygonPoint[] = [];

      if (r0 <= 0.01) {
        pts.push({ x: cx, y: cy });
        for (let k = 0; k <= arcSteps; k++) {
          const a = a0 + (dTheta * k) / arcSteps;
          pts.push({ x: cx + Math.cos(a) * r1, y: cy + Math.sin(a) * r1 });
        }
      } else {
        for (let k = 0; k <= arcSteps; k++) {
          const a = a0 + (dTheta * k) / arcSteps;
          pts.push({ x: cx + Math.cos(a) * r1, y: cy + Math.sin(a) * r1 });
        }
        for (let k = arcSteps; k >= 0; k--) {
          const a = a0 + (dTheta * k) / arcSteps;
          pts.push({ x: cx + Math.cos(a) * r0, y: cy + Math.sin(a) * r0 });
        }
      }

      pushClippedPoly(pts);
    }
  }

  return cells;
}
