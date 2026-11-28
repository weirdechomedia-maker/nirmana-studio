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
  /** Opsional [x%, y%, w%, h%] dalam 0..100 untuk memotong area karya utama (Auto-Crop) */
  cropBox?: [number, number, number, number];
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

/** 1-pass Chaikin corner-cutting smoothing agar kurva organik halus & tidak patah-patah. */
function chaikinSmooth(pts: PolygonPoint[]): PolygonPoint[] {
  if (pts.length <= 2) return pts;
  const out: PolygonPoint[] = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    out.push({
      x: Number((0.75 * a.x + 0.25 * b.x).toFixed(2)),
      y: Number((0.75 * a.y + 0.25 * b.y).toFixed(2)),
    });
    out.push({
      x: Number((0.25 * a.x + 0.75 * b.x).toFixed(2)),
      y: Number((0.25 * a.y + 0.75 * b.y).toFixed(2)),
    });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function blurChannel3x3(src: Float32Array, w: number, h: number): Float32Array {
  const dst = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        dst[y * w + x] = src[y * w + x];
        continue;
      }
      const i = y * w + x;
      dst[i] =
        (src[i - w - 1] +
          2 * src[i - w] +
          src[i - w + 1] +
          2 * src[i - 1] +
          4 * src[i] +
          2 * src[i + 1] +
          src[i + w - 1] +
          2 * src[i + w] +
          src[i + w + 1]) /
        16;
    }
  }
  return dst;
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
 * objek pola dasar vektor (Smooth Color-Aware Contour / Mozaik Grid / Titik Halftone).
 * Mengabaikan snap grid saat scan agar lengkungan & bentuk organik 100% akurat.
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
    cropBox,
    genId,
  } = options;

  // Hitung area sumber gambar (full atau terpotong rapi sesuai cropBox dari AI).
  const srcX = cropBox ? Math.round((cropBox[0] / 100) * naturalW) : 0;
  const srcY = cropBox ? Math.round((cropBox[1] / 100) * naturalH) : 0;
  const srcW = cropBox
    ? Math.max(16, Math.round((cropBox[2] / 100) * naturalW))
    : naturalW;
  const srcH = cropBox
    ? Math.max(16, Math.round((cropBox[3] / 100) * naturalH))
    : naturalH;

  // Auto-Fit proporsional (~88% kanvas) agar hasil selalu besar, bersih, dan terpusat.
  const fitRatio = cropBox ? 0.88 : 0.94;
  const scaleContain = Math.min(
    (canvasWidth * fitRatio) / srcW,
    (canvasHeight * fitRatio) / srcH,
  );
  const drawW = srcW * scaleContain;
  const drawH = srcH * scaleContain;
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
    ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, cols, rows);
    const data = ctx.getImageData(0, 0, cols, rows).data;

    const cellW = drawW / cols;
    const cellH = drawH / rows;
    const objects: DocumentObject[] = [];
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

  // Mode "contour": Smooth RGB Color-Gradient Sobel + Non-Maximum Suppression + Chaikin Smoothing
  const maxSample = 220;
  const sampleScale = Math.min(1, maxSample / Math.max(srcW, srcH));
  const sw = Math.max(32, Math.round(srcW * sampleScale));
  const sh = Math.max(32, Math.round(srcH * sampleScale));

  const off = document.createElement("canvas");
  off.width = sw;
  off.height = sh;
  const ctx = off.getContext("2d");
  if (!ctx) return [];
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, sw, sh);
  ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, sw, sh);
  const rgba = ctx.getImageData(0, 0, sw, sh).data;

  const rRaw = new Float32Array(sw * sh);
  const gRaw = new Float32Array(sw * sh);
  const bRaw = new Float32Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    const p = i * 4;
    const a = rgba[p + 3] / 255;
    rRaw[i] = rgba[p] * a + 255 * (1 - a);
    gRaw[i] = rgba[p + 1] * a + 255 * (1 - a);
    bRaw[i] = rgba[p + 2] * a + 255 * (1 - a);
  }

  // 1. Pra-filter 3x3 blur untuk menghilangkan tekstur kertas/noise foto
  const rCh = blurChannel3x3(rRaw, sw, sh);
  const gCh = blurChannel3x3(gRaw, sw, sh);
  const bCh = blurChannel3x3(bRaw, sw, sh);

  // 2. Color-Aware Sobel: ambil gradien terkuat dari kanal R, G, B agar batas antar-warna jelas
  const mag = new Float32Array(sw * sh);
  const dir = new Uint8Array(sw * sh); // 0:0°, 1:45°, 2:90°, 3:135°
  let maxMag = 1;

  const sobelAt = (ch: Float32Array, idx: number) => {
    const gx =
      -ch[idx - sw - 1] +
      ch[idx - sw + 1] -
      2 * ch[idx - 1] +
      2 * ch[idx + 1] -
      ch[idx + sw - 1] +
      ch[idx + sw + 1];
    const gy =
      -ch[idx - sw - 1] -
      2 * ch[idx - sw] -
      ch[idx - sw + 1] +
      ch[idx + sw - 1] +
      2 * ch[idx + sw] +
      ch[idx + sw + 1];
    return { gx, gy, m: Math.hypot(gx, gy) };
  };

  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const idx = y * sw + x;
      const sr = sobelAt(rCh, idx);
      const sg = sobelAt(gCh, idx);
      const sb = sobelAt(bCh, idx);
      const best =
        sr.m >= sg.m && sr.m >= sb.m ? sr : sg.m >= sb.m ? sg : sb;
      mag[idx] = best.m;
      if (best.m > maxMag) maxMag = best.m;

      let deg = (Math.atan2(best.gy, best.gx) * 180) / Math.PI;
      if (deg < 0) deg += 180;
      if (deg < 22.5 || deg >= 157.5) dir[idx] = 0;
      else if (deg < 67.5) dir[idx] = 1;
      else if (deg < 112.5) dir[idx] = 2;
      else dir[idx] = 3;
    }
  }

  // 3. Non-Maximum Suppression (penipisan tepi jadi 1 piksel tajam, anti garis dobel)
  const clampedSens = Math.max(1, Math.min(5, Math.round(sensitivity)));
  const thresholdRatio = 0.28 - (clampedSens - 1) * 0.042; // 0.28 .. 0.112
  const threshold = Math.max(24, maxMag * thresholdRatio);

  const edge = new Uint8Array(sw * sh);
  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const idx = y * sw + x;
      const m = mag[idx];
      if (m < threshold) continue;
      let m1 = 0;
      let m2 = 0;
      const d = dir[idx];
      if (d === 0) {
        m1 = mag[idx - 1];
        m2 = mag[idx + 1];
      } else if (d === 1) {
        m1 = mag[idx - sw - 1];
        m2 = mag[idx + sw + 1];
      } else if (d === 2) {
        m1 = mag[idx - sw];
        m2 = mag[idx + sw];
      } else {
        m1 = mag[idx - sw + 1];
        m2 = mag[idx + sw - 1];
      }
      if (m >= m1 && m >= m2) edge[idx] = 1;
    }
  }

  // 4. Contour Chaining + RDP Simplification + Chaikin Smoothing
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
      while (chain.length < 500) {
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

      if (chain.length >= 5) {
        chains.push(chain);
      }
    }
  }

  chains.sort((a, b) => b.length - a.length);
  const topChains = chains.slice(0, 260);
  const simplifyEps = Math.max(0.7, Math.min(canvasWidth, canvasHeight) * 0.005);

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
      const smoothPts = chaikinSmooth(simplified);
      objects.push({
        id: genId(),
        type: "brush",
        layerId,
        points: smoothPts,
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
  gridSpacingMm: number;
  layerId: string;
  strokeColor: string;
  strokeWidth: number;
  pointShape: PointShape;
  includeColors?: boolean;
  genId: () => string;
}

export interface AiRecommendedGrid {
  style: "square" | "diagonal" | "isometric" | "radial";
  spacingMm: number;
  radialSpokes?: number;
}

export interface AiTraceResult {
  objects: DocumentObject[];
  modeUsed: "modular_grid" | "artwork_trace";
  recommendedGrid?: AiRecommendedGrid;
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
 * Smart Hybrid AI Vision:
 * - Untuk pola geometris modular (relief 4x6, starburst): langsung memakai rumus gridModules AI.
 * - Untuk lukisan / foto / ilustrasi organik (ikan, paus, bunga): AI melakukan Auto-Crop bersih
 *   lalu Smooth Color-Aware Line-Art Tracer men-trace piksel aslinya tanpa grid-snap!
 */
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
  const resizeW = Math.max(64, Math.round(naturalW * scale));
  const resizeH = Math.max(64, Math.round(naturalH * scale));

  const off = document.createElement("canvas");
  off.width = resizeW;
  off.height = resizeH;
  const ctx = off.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D tidak tersedia.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, resizeW, resizeH);
  ctx.drawImage(img, 0, 0, resizeW, resizeH);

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
    kind?: "modular_grid" | "artwork_trace";
    cropBox?: [number, number, number, number];
    detailLevel?: number;
    primitives?: AiPrimitivesPayload;
    recommendedGrid?: AiRecommendedGrid;
  } | null;

  if (!res.ok || !json?.ok) {
    throw new Error(
      json?.error || `Gagal menganalisis gambar dengan AI (HTTP ${res.status}).`,
    );
  }

  // JALUR 1: Lukisan / Foto Organik -> AI Auto-Crop + Smooth Color-Aware Line-Art Tracer (bebas grid-snap!)
  if (json.kind !== "modular_grid" || !json.primitives) {
    const traced = await traceImageToVectorObjects(imageUrl, {
      mode: "contour",
      sensitivity: json.detailLevel ?? 3,
      canvasWidth: options.canvasWidth,
      canvasHeight: options.canvasHeight,
      gridSpacingMm: options.gridSpacingMm,
      layerId: options.layerId,
      strokeColor: options.strokeColor,
      strokeWidth: options.strokeWidth,
      pointShape: options.pointShape,
      cropBox: json.cropBox,
      genId: options.genId,
    });
    return {
      objects: traced,
      modeUsed: "artwork_trace",
      recommendedGrid: undefined,
    };
  }

  // JALUR 2: Pola Geometris Modular -> Auto-Fit & Grid-Aligned Vector Primitives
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

  return {
    objects,
    modeUsed: "modular_grid",
    recommendedGrid: recGrid,
  };
}
