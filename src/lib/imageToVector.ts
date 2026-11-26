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
