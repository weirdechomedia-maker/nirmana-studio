import type { DocumentObject, PointShape, PolygonPoint } from "../types/document";

export type VectorTraceMode = "contour" | "grid-rect" | "grid-dot";

export interface ImageToVectorOptions {
  mode: VectorTraceMode;
  /** 1 (sangat ringkas) hingga 5 (detail tinggi) */
  sensitivity: number;
  canvasWidth: number;
  canvasHeight: number;
  gridSpacingMm: number;
  layerId: string;
  strokeColor: string;
  strokeWidth: number;
  pointShape: PointShape;
  genId: () => string;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    clamp(r).toString(16).padStart(2, "0") +
    clamp(g).toString(16).padStart(2, "0") +
    clamp(b).toString(16).padStart(2, "0")
  );
}

function perpendicularDistance(
  pt: PolygonPoint,
  lineStart: PolygonPoint,
  lineEnd: PolygonPoint,
): number {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const magSq = dx * dx + dy * dy;
  if (magSq < 1e-6) return Math.hypot(pt.x - lineStart.x, pt.y - lineStart.y);
  const t = Math.max(
    0,
    Math.min(1, ((pt.x - lineStart.x) * dx + (pt.y - lineStart.y) * dy) / magSq),
  );
  const projX = lineStart.x + t * dx;
  const projY = lineStart.y + t * dy;
  return Math.hypot(pt.x - projX, pt.y - projY);
}

function simplifyPolyline(pts: PolygonPoint[], epsilon: number): PolygonPoint[] {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let index = 0;
  const end = pts.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpendicularDistance(pts[i], pts[0], pts[end]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist > epsilon) {
    const left = simplifyPolyline(pts.slice(0, index + 1), epsilon);
    const right = simplifyPolyline(pts.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [pts[0], pts[end]];
}

async function loadImageElement(imageUrl: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gagal membaca gambar referensi."));
    img.src = imageUrl;
  });
}

/**
 * Mengonversi gambar/screenshot referensi secara langsung di browser menjadi
 * objek pola dasar vektor (Garis Kontur / Mozaik Grid / Titik Halftone).
 */
export async function traceImageToVectorObjects(
  imageUrl: string,
  options: ImageToVectorOptions,
): Promise<DocumentObject[]> {
  const img = await loadImageElement(imageUrl);
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH) return [];

  const {
    mode,
    sensitivity,
    canvasWidth,
    canvasHeight,
    gridSpacingMm,
    layerId,
    strokeColor,
    strokeWidth,
    pointShape,
    genId,
  } = options;

  // Hitung area "contain" gambar di dalam kanvas (mm) agar persis sejajar overlay referensi.
  const scaleContain = Math.min(canvasWidth / naturalW, canvasHeight / naturalH);
  const drawW = naturalW * scaleContain;
  const drawH = naturalH * scaleContain;
  const offsetX = (canvasWidth - drawW) / 2;
  const offsetY = (canvasHeight - drawH) / 2;

  if (mode === "grid-rect" || mode === "grid-dot") {
    const sp = Math.max(4, gridSpacingMm > 0 ? gridSpacingMm : 10);
    const cols = Math.max(4, Math.min(48, Math.floor(drawW / sp)));
    const rows = Math.max(4, Math.min(48, Math.floor(drawH / sp)));

    const off = document.createElement("canvas");
    off.width = cols;
    off.height = rows;
    const ctx = off.getContext("2d");
    if (!ctx) return [];
    ctx.drawImage(img, 0, 0, cols, rows);
    const data = ctx.getImageData(0, 0, cols, rows).data;

    const cellW = drawW / cols;
    const cellH = drawH / rows;
    const objects: DocumentObject[] = [];
    // Sensitivitas mengatur ambang pengabaian latar putih (1 = agresif, 5 = sertakan hampir semua).
    const whiteCutoff = 225 + Math.min(5, Math.max(1, sensitivity)) * 5;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = (r * cols + c) * 4;
        const rv = data[idx];
        const gv = data[idx + 1];
        const bv = data[idx + 2];
        const av = data[idx + 3];
        if (av < 40) continue;

        const lum = 0.299 * rv + 0.587 * gv + 0.114 * bv;
        if (lum > whiteCutoff) continue;

        const hex = rgbToHex(rv, gv, bv);
        const x = Number((offsetX + c * cellW).toFixed(2));
        const y = Number((offsetY + r * cellH).toFixed(2));

        if (mode === "grid-rect") {
          objects.push({
            id: genId(),
            type: "rectangle",
            layerId,
            x,
            y,
            width: Number(cellW.toFixed(2)),
            height: Number(cellH.toFixed(2)),
            fill: hex,
            stroke: "none",
            strokeWidth: 0,
            opacity: 1,
          });
        } else {
          const darkness = Math.max(0.15, 1 - lum / 255);
          const maxR = Math.min(cellW, cellH) * 0.48;
          const size = Number(Math.max(0.6, maxR * darkness).toFixed(2));
          objects.push({
            id: genId(),
            type: "point",
            layerId,
            x: Number((x + cellW / 2).toFixed(2)),
            y: Number((y + cellH / 2).toFixed(2)),
            size,
            shape: pointShape,
            fill: hex,
            opacity: 1,
          });
        }
      }
    }
    return objects;
  }

  // Mode "contour": Sobel Edge Detection + 8-neighbor contour chaining + RDP simplification
  const maxSample = 160;
  const sampleScale = Math.min(1, maxSample / Math.max(naturalW, naturalH));
  const sw = Math.max(24, Math.round(naturalW * sampleScale));
  const sh = Math.max(24, Math.round(naturalH * sampleScale));

  const off = document.createElement("canvas");
  off.width = sw;
  off.height = sh;
  const ctx = off.getContext("2d");
  if (!ctx) return [];
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, sw, sh);
  ctx.drawImage(img, 0, 0, sw, sh);
  const rgba = ctx.getImageData(0, 0, sw, sh).data;

  const gray = new Float32Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    const p = i * 4;
    gray[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }

  // Sobel gradient magnitude
  const mag = new Float32Array(sw * sh);
  let maxMag = 1;
  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const idx = y * sw + x;
      const gx =
        -gray[idx - sw - 1] +
        gray[idx - sw + 1] -
        2 * gray[idx - 1] +
        2 * gray[idx + 1] -
        gray[idx + sw - 1] +
        gray[idx + sw + 1];
      const gy =
        -gray[idx - sw - 1] -
        2 * gray[idx - sw] -
        gray[idx - sw + 1] +
        gray[idx + sw - 1] +
        2 * gray[idx + sw] +
        gray[idx + sw + 1];
      const m = Math.hypot(gx, gy);
      mag[idx] = m;
      if (m > maxMag) maxMag = m;
    }
  }

  // Ambang adaptif berdasarkan sensitivitas (1 = tinggi/sedikit garis, 5 = rendah/detail tinggi)
  const clampedSens = Math.max(1, Math.min(5, Math.round(sensitivity)));
  const thresholdRatio = 0.38 - (clampedSens - 1) * 0.055; // 0.38 .. 0.16
  const threshold = Math.max(28, maxMag * thresholdRatio);

  const edge = new Uint8Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    if (mag[i] >= threshold) edge[i] = 1;
  }

  const visited = new Uint8Array(sw * sh);
  const dirs = [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ];

  const chains: PolygonPoint[][] = [];
  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const startIdx = y * sw + x;
      if (!edge[startIdx] || visited[startIdx]) continue;

      const chain: PolygonPoint[] = [];
      let cx = x;
      let cy = y;
      while (chain.length < 400) {
        const idx = cy * sw + cx;
        visited[idx] = 1;
        chain.push({
          x: Number((offsetX + (cx / (sw - 1)) * drawW).toFixed(2)),
          y: Number((offsetY + (cy / (sh - 1)) * drawH).toFixed(2)),
        });

        let foundNext = false;
        for (const [dx, dy] of dirs) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx <= 0 || ny <= 0 || nx >= sw - 1 || ny >= sh - 1) continue;
          const nIdx = ny * sw + nx;
          if (edge[nIdx] && !visited[nIdx]) {
            cx = nx;
            cy = ny;
            foundNext = true;
            break;
          }
        }
        if (!foundNext) break;
      }

      if (chain.length >= 4) {
        chains.push(chain);
      }
    }
  }

  // Urutkan kontur terpanjang dulu dan batasi agar kanvas mobile tetap ringan.
  chains.sort((a, b) => b.length - a.length);
  const topChains = chains.slice(0, 220);
  const simplifyEps = Math.max(0.6, Math.min(canvasWidth, canvasHeight) * 0.0045);

  const objects: DocumentObject[] = [];
  const safeStroke = strokeColor && strokeColor !== "none" ? strokeColor : "#202820";
  for (const chain of topChains) {
    const simplified = simplifyPolyline(chain, simplifyEps);
    if (simplified.length < 2) continue;
    if (simplified.length === 2) {
      objects.push({
        id: genId(),
        type: "line",
        layerId,
        x1: simplified[0].x,
        y1: simplified[0].y,
        x2: simplified[1].x,
        y2: simplified[1].y,
        stroke: safeStroke,
        strokeWidth,
        opacity: 1,
      });
    } else {
      objects.push({
        id: genId(),
        type: "brush",
        layerId,
        points: simplified,
        stroke: safeStroke,
        strokeWidth,
        blur: 0,
        opacity: 1,
        blendMode: "normal",
      });
    }
  }

  return objects;
}

export interface AiVisionTraceOptions {
  canvasWidth: number;
  canvasHeight: number;
  layerId: string;
  strokeColor: string;
  strokeWidth: number;
  includeColors?: boolean;
  genId: () => string;
}

type AiPolygonItem = number[][] | { points: number[][]; fill?: string };

interface AiPrimitivesPayload {
  lines?: number[][];
  circles?: (number | string)[][];
  rects?: (number | string)[][];
  polygons?: AiPolygonItem[];
  arcs?: number[][];
}

/**
 * Mengirim screenshot/foto referensi (dikompresi max 1024px JPEG) ke endpoint
 * Cloudflare Worker /api/ai-trace (Gemini Vision) agar UI medsos/ring buku diabaikan
 * dan hanya pola geometris bersihnya yang diubah menjadi objek vektor.
 */
export interface AiRecommendedGrid {
  style: "square" | "diagonal" | "isometric" | "radial";
  spacingMm: number;
  radialSpokes?: number;
}

export interface AiTraceResult {
  objects: DocumentObject[];
  recommendedGrid?: AiRecommendedGrid;
}

export async function aiTraceImageToVectorObjects(
  imageUrl: string,
  options: AiVisionTraceOptions,
): Promise<AiTraceResult> {
  const img = await loadImageElement(imageUrl);
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH) {
    throw new Error("Gambar referensi kosong atau tidak valid.");
  }

  const maxSide = 1024;
  const scale = Math.min(1, maxSide / Math.max(naturalW, naturalH));
  const targetW = Math.max(64, Math.round(naturalW * scale));
  const targetH = Math.max(64, Math.round(naturalH * scale));

  const off = document.createElement("canvas");
  off.width = targetW;
  off.height = targetH;
  const ctx = off.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D tidak tersedia.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const dataUrl = off.toDataURL("image/jpeg", 0.85);
  const commaIdx = dataUrl.indexOf(",");
  const imageBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

  const res = await fetch("/api/ai-trace", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      imageBase64,
      mimeType: "image/jpeg",
      canvasWidth: options.canvasWidth,
      canvasHeight: options.canvasHeight,
      includeColors: Boolean(options.includeColors),
    }),
  });

  const json = (await res.json().catch(() => null)) as {
    ok?: boolean;
    error?: string;
    primitives?: AiPrimitivesPayload;
    recommendedGrid?: AiRecommendedGrid;
  } | null;

  if (!res.ok || !json?.ok || !json.primitives) {
    throw new Error(
      json?.error || `Gagal menganalisis gambar dengan AI (HTTP ${res.status}).`,
    );
  }

  // Auto-Fit Bounding Box: hitung batas asli seluruh vektor AI lalu perbesar & pusatkan
  // secara proporsional memenuhi ~86% kanvas agar hasil tidak pernah kekecilan.
  const { canvasWidth, canvasHeight, layerId, strokeColor, strokeWidth, genId } = options;
  const safeStroke = strokeColor && strokeColor !== "none" ? strokeColor : "#202820";
  const prim = json.primitives;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const includePt = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const item of prim.lines ?? []) {
    if (item.length >= 4) { includePt(item[0], item[1]); includePt(item[2], item[3]); }
  }
  for (const item of prim.circles ?? []) {
    if (item.length >= 3) {
      const cx = Number(item[0]), cy = Number(item[1]), r = Number(item[2]);
      includePt(cx - r, cy - r); includePt(cx + r, cy + r);
    }
  }
  for (const item of prim.rects ?? []) {
    if (item.length >= 4) {
      const rx = Number(item[0]), ry = Number(item[1]), rw = Number(item[2]), rh = Number(item[3]);
      includePt(rx, ry); includePt(rx + rw, ry + rh);
    }
  }
  for (const poly of prim.polygons ?? []) {
    const pts = Array.isArray(poly) ? poly : poly.points;
    for (const pt of pts) { if (pt.length >= 2) includePt(pt[0], pt[1]); }
  }
  for (const item of prim.arcs ?? []) {
    if (item.length >= 6) { includePt(item[0], item[1]); includePt(item[2], item[3]); includePt(item[4], item[5]); }
  }

  const hasBounds = Number.isFinite(minX) && maxX > minX && maxY > minY;
  const srcMinX = hasBounds ? minX : 0;
  const srcMinY = hasBounds ? minY : 0;
  const srcW = hasBounds ? maxX - minX : 100;
  const srcH = hasBounds ? maxY - minY : 100;

  const recGrid = json.recommendedGrid;
  const snapStep = recGrid && recGrid.spacingMm >= 5 ? recGrid.spacingMm : 5;
  const fitTargetW = canvasWidth * 0.86;
  const fitTargetH = canvasHeight * 0.86;
  const rawFitScale = Math.min(fitTargetW / srcW, fitTargetH / srcH);
  const outW = Math.max(snapStep, Math.round((srcW * rawFitScale) / snapStep) * snapStep);
  const fitScale = outW / srcW;
  const outH = srcH * fitScale;
  const padX = Math.max(0, Math.round(((canvasWidth - outW) / 2) / snapStep) * snapStep);
  const padY = Math.max(0, Math.round(((canvasHeight - outH) / 2) / snapStep) * snapStep);

  const mapX = (nx: number) => Number((padX + (nx - srcMinX) * fitScale).toFixed(2));
  const mapY = (ny: number) => Number((padY + (ny - srcMinY) * fitScale).toFixed(2));
  const mapLen = (nl: number) => Number((nl * fitScale).toFixed(2));

  const objects: DocumentObject[] = [];

  for (const item of prim.lines ?? []) {
    if (item.length < 4) continue;
    objects.push({
      id: genId(),
      type: "line",
      layerId,
      x1: mapX(item[0]),
      y1: mapY(item[1]),
      x2: mapX(item[2]),
      y2: mapY(item[3]),
      stroke: safeStroke,
      strokeWidth,
      opacity: 1,
    });
  }

  for (const item of prim.circles ?? []) {
    if (item.length < 3) continue;
    const fillHex = options.includeColors && typeof item[3] === "string" ? item[3] : "none";
    objects.push({
      id: genId(),
      type: "circle",
      layerId,
      cx: mapX(Number(item[0])),
      cy: mapY(Number(item[1])),
      radius: Math.max(0.5, mapLen(Number(item[2]))),
      fill: fillHex,
      stroke: safeStroke,
      strokeWidth,
      opacity: 1,
    });
  }

  for (const item of prim.rects ?? []) {
    if (item.length < 4) continue;
    const fillHex = options.includeColors && typeof item[4] === "string" ? item[4] : "none";
    objects.push({
      id: genId(),
      type: "rectangle",
      layerId,
      x: mapX(Number(item[0])),
      y: mapY(Number(item[1])),
      width: Math.max(0.5, mapLen(Number(item[2]))),
      height: Math.max(0.5, mapLen(Number(item[3]))),
      fill: fillHex,
      stroke: safeStroke,
      strokeWidth,
      opacity: 1,
    });
  }

  for (const poly of prim.polygons ?? []) {
    const pts = Array.isArray(poly) ? poly : poly.points;
    if (!pts || pts.length < 3) continue;
    const fillHex =
      options.includeColors && !Array.isArray(poly) && typeof poly.fill === "string"
        ? poly.fill
        : "none";
    objects.push({
      id: genId(),
      type: "polygon",
      layerId,
      points: pts.map((pt) => ({ x: mapX(pt[0]), y: mapY(pt[1]) })),
      fill: fillHex,
      stroke: safeStroke,
      strokeWidth,
      opacity: 1,
    });
  }

  for (const item of prim.arcs ?? []) {
    if (item.length < 6) continue;
    objects.push({
      id: genId(),
      type: "arc",
      layerId,
      x1: mapX(item[0]),
      y1: mapY(item[1]),
      xm: mapX(item[2]),
      ym: mapY(item[3]),
      x2: mapX(item[4]),
      y2: mapY(item[5]),
      fill: "none",
      stroke: safeStroke,
      strokeWidth,
      opacity: 1,
    });
  }

  return { objects, recommendedGrid: recGrid };
}
