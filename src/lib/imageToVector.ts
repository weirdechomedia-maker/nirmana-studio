import type { DocumentObject, PointShape, PolygonPoint } from "../types/document";

export type VectorTraceMode = "contour" | "grid-rect" | "grid-dot";

export interface ImageToVectorOptions {
  mode: VectorTraceMode;
  /** 1 (sangat ringkas / sedikit warna) hingga 5 (detail tinggi) */
  sensitivity: number;
  canvasWidth: number;
  canvasHeight: number;
  gridSpacingMm: number;
  layerId: string;
  strokeColor: string;
  strokeWidth: number;
  pointShape: PointShape;
  /** True = isi poligon dengan warna asli (mode Vector); False = hanya garis tertutup (mode Outlines) */
  includeColors?: boolean;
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

function simplifyOpenPolyline(pts: PolygonPoint[], epsilon: number): PolygonPoint[] {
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
    const left = simplifyOpenPolyline(pts.slice(0, index + 1), epsilon);
    const right = simplifyOpenPolyline(pts.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [pts[0], pts[end]];
}

function simplifyClosedPolygon(pts: PolygonPoint[], epsilon: number): PolygonPoint[] {
  if (pts.length <= 4) return pts;
  // Pecah di titik terjauh dari titik 0 agar penyederhanaan simetris di kedua sisi loop.
  let farIdx = 1;
  let farDist = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }
  const halfA = simplifyOpenPolyline(pts.slice(0, farIdx + 1), epsilon);
  const halfB = simplifyOpenPolyline([...pts.slice(farIdx), pts[0]], epsilon);
  const merged = [...halfA.slice(0, -1), ...halfB.slice(0, -1)];
  return merged.length >= 3 ? merged : pts.slice(0, 3);
}

/** 1-pass Chaikin corner-cutting smoothing untuk poligon tertutup agar tepi mulus seperti vektor. */
function chaikinSmoothClosed(pts: PolygonPoint[]): PolygonPoint[] {
  if (pts.length < 3) return pts;
  const out: PolygonPoint[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    out.push({
      x: Number((0.75 * a.x + 0.25 * b.x).toFixed(2)),
      y: Number((0.75 * a.y + 0.25 * b.y).toFixed(2)),
    });
    out.push({
      x: Number((0.25 * a.x + 0.75 * b.x).toFixed(2)),
      y: Number((0.25 * a.y + 0.75 * b.y).toFixed(2)),
    });
  }
  return out;
}

/** Edge-preserving bilateral-like 3x3 blur: meratakan tekstur kertas/cat air tanpa mengaburkan batas bentuk. */
function edgePreservingSmoothRgb(
  r: Float32Array,
  g: Float32Array,
  b: Float32Array,
  w: number,
  h: number,
  colorSigmaSq = 1800,
): { r: Float32Array; g: Float32Array; b: Float32Array } {
  const nr = new Float32Array(w * h);
  const ng = new Float32Array(w * h);
  const nb = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const r0 = r[idx];
      const g0 = g[idx];
      const b0 = b[idx];
      let sr = r0 * 2;
      let sg = g0 * 2;
      let sb = b0 * 2;
      let wSum = 2;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const nIdx = ny * w + nx;
          const dr = r[nIdx] - r0;
          const dg = g[nIdx] - g0;
          const db = b[nIdx] - b0;
          const distSq = dr * dr + dg * dg + db * db;
          if (distSq <= colorSigmaSq) {
            const wt = 1 - distSq / (colorSigmaSq * 1.25);
            sr += r[nIdx] * wt;
            sg += g[nIdx] * wt;
            sb += b[nIdx] * wt;
            wSum += wt;
          }
        }
      }
      nr[idx] = sr / wSum;
      ng[idx] = sg / wSum;
      nb[idx] = sb / wSum;
    }
  }
  return { r: nr, g: ng, b: nb };
}

/**
 * Mesin Color Region Closed-Polygon Vectorizer (gaya Vectorizer.AI di browser):
 * 1. Edge-preserving smooth -> hilangkan grain kertas/cat air.
 * 2. K-Means++ Color Quantization -> kelompokkan ke K warna datar.
 * 3. Connected-Component Labeling + penggabungan serpihan kecil.
 * 4. Directed Crack-Edge Loop Tracing -> 100% poligon tertutup rapat tanpa celah!
 * 5. Closed RDP + Chaikin Smoothing -> tepi kurva halus, siap Vector Berwarna maupun Outlines siap Fill!
 */
function traceColorRegionsToPolygons(
  img: HTMLImageElement,
  srcX: number,
  srcY: number,
  srcW: number,
  srcH: number,
  offsetX: number,
  offsetY: number,
  drawW: number,
  drawH: number,
  sensitivity: number,
  includeColors: boolean,
  layerId: string,
  strokeColor: string,
  strokeWidth: number,
  genId: () => string,
): DocumentObject[] {
  const maxSample = 175;
  const sampleScale = Math.min(1, maxSample / Math.max(srcW, srcH));
  const sw = Math.max(36, Math.round(srcW * sampleScale));
  const sh = Math.max(36, Math.round(srcH * sampleScale));

  const off = document.createElement("canvas");
  off.width = sw;
  off.height = sh;
  const ctx = off.getContext("2d");
  if (!ctx) return [];
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, sw, sh);
  ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, sw, sh);
  const rgba = ctx.getImageData(0, 0, sw, sh).data;

  const totalPx = sw * sh;
  let rCh: Float32Array = new Float32Array(totalPx);
  let gCh: Float32Array = new Float32Array(totalPx);
  let bCh: Float32Array = new Float32Array(totalPx);
  for (let i = 0; i < totalPx; i++) {
    const p = i * 4;
    const a = rgba[p + 3] / 255;
    rCh[i] = rgba[p] * a + 255 * (1 - a);
    gCh[i] = rgba[p + 1] * a + 255 * (1 - a);
    bCh[i] = rgba[p + 2] * a + 255 * (1 - a);
  }

  // 1. 3-pass edge-preserving smoothing agar batas warna halus sebelum K-Means
  for (let pass = 0; pass < 3; pass++) {
    const smoothed = edgePreservingSmoothRgb(rCh, gCh, bCh, sw, sh, 2500);
    rCh = smoothed.r;
    gCh = smoothed.g;
    bCh = smoothed.b;
  }

  // 2. K-Means++ deterministic color quantization
  const clampedSens = Math.max(1, Math.min(5, Math.round(sensitivity)));
  const K = 6 + clampedSens * 3; // 9, 12, 15, 18, 21 warna

  const sampleIndices: number[] = [];
  const sampleStep = Math.max(1, Math.floor(totalPx / 2600));
  for (let i = 0; i < totalPx; i += sampleStep) sampleIndices.push(i);

  const centR = new Float32Array(K);
  const centG = new Float32Array(K);
  const centB = new Float32Array(K);

  const firstIdx = sampleIndices[Math.floor(sampleIndices.length / 2)] ?? 0;
  centR[0] = rCh[firstIdx];
  centG[0] = gCh[firstIdx];
  centB[0] = bCh[firstIdx];

  for (let k = 1; k < K; k++) {
    let bestIdx = sampleIndices[0];
    let bestDist = -1;
    for (const idx of sampleIndices) {
      let minDist = Infinity;
      for (let j = 0; j < k; j++) {
        const dr = rCh[idx] - centR[j];
        const dg = gCh[idx] - centG[j];
        const db = bCh[idx] - centB[j];
        const d = dr * dr + dg * dg + db * db;
        if (d < minDist) minDist = d;
      }
      if (minDist > bestDist) {
        bestDist = minDist;
        bestIdx = idx;
      }
    }
    centR[k] = rCh[bestIdx];
    centG[k] = gCh[bestIdx];
    centB[k] = bCh[bestIdx];
  }

  for (let iter = 0; iter < 6; iter++) {
    const sumR = new Float64Array(K);
    const sumG = new Float64Array(K);
    const sumB = new Float64Array(K);
    const cnt = new Int32Array(K);
    for (const idx of sampleIndices) {
      let bestK = 0;
      let bestD = Infinity;
      for (let k = 0; k < K; k++) {
        const dr = rCh[idx] - centR[k];
        const dg = gCh[idx] - centG[k];
        const db = bCh[idx] - centB[k];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) {
          bestD = d;
          bestK = k;
        }
      }
      sumR[bestK] += rCh[idx];
      sumG[bestK] += gCh[idx];
      sumB[bestK] += bCh[idx];
      cnt[bestK]++;
    }
    for (let k = 0; k < K; k++) {
      if (cnt[k] > 0) {
        centR[k] = sumR[k] / cnt[k];
        centG[k] = sumG[k] / cnt[k];
        centB[k] = sumB[k] / cnt[k];
      }
    }
  }

  // Assign every pixel to nearest centroid
  let labels = new Uint8Array(totalPx);
  for (let i = 0; i < totalPx; i++) {
    let bestK = 0;
    let bestD = Infinity;
    for (let k = 0; k < K; k++) {
      const dr = rCh[i] - centR[k];
      const dg = gCh[i] - centG[k];
      const db = bCh[i] - centB[k];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) {
        bestD = d;
        bestK = k;
      }
    }
    labels[i] = bestK;
  }

  // Majority-filter despeckle (2 passes) agar batas bidang rapi tanpa bintik
  for (let pass = 0; pass < 2; pass++) {
    const next = new Uint8Array(labels);
    const freq = new Uint8Array(K);
    for (let y = 1; y < sh - 1; y++) {
      for (let x = 1; x < sw - 1; x++) {
        freq.fill(0);
        const i = y * sw + x;
        let maxF = 0;
        let maxLbl = labels[i];
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const lbl = labels[(y + dy) * sw + (x + dx)];
            const f = ++freq[lbl];
            if (f > maxF) {
              maxF = f;
              maxLbl = lbl;
            }
          }
        }
        if (maxF >= 5) next[i] = maxLbl;
      }
    }
    labels = next;
  }

  // 3. Connected-Component Labeling (4-connected)
  const compId = new Int32Array(totalPx).fill(-1);
  const compLabel: number[] = [];
  const compCount: number[] = [];
  const compPixels: number[][] = [];
  const queue = new Int32Array(totalPx);

  let numComps = 0;
  for (let i = 0; i < totalPx; i++) {
    if (compId[i] !== -1) continue;
    const lbl = labels[i];
    const cid = numComps++;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    compId[i] = cid;
    const pixList: number[] = [];

    while (head < tail) {
      const cur = queue[head++];
      pixList.push(cur);
      const cx = cur % sw;
      const cy = (cur - cx) / sw;
      if (cx > 0 && compId[cur - 1] === -1 && labels[cur - 1] === lbl) {
        compId[cur - 1] = cid;
        queue[tail++] = cur - 1;
      }
      if (cx + 1 < sw && compId[cur + 1] === -1 && labels[cur + 1] === lbl) {
        compId[cur + 1] = cid;
        queue[tail++] = cur + 1;
      }
      if (cy > 0 && compId[cur - sw] === -1 && labels[cur - sw] === lbl) {
        compId[cur - sw] = cid;
        queue[tail++] = cur - sw;
      }
      if (cy + 1 < sh && compId[cur + sw] === -1 && labels[cur + sw] === lbl) {
        compId[cur + sw] = cid;
        queue[tail++] = cur + sw;
      }
    }
    compLabel.push(lbl);
    compCount.push(pixList.length);
    compPixels.push(pixList);
  }

  // Gabungkan serpihan kecil (< minPx) ke tetangga terdekat supaya poligon rapat & bersih
  const minPx = Math.max(12, Math.round(totalPx * (0.0014 - (clampedSens - 1) * 0.0002)));
  const activeComps = new Set<number>();
  for (let cid = 0; cid < numComps; cid++) {
    if (compCount[cid] >= minPx) {
      activeComps.add(cid);
    }
  }
  for (let cid = 0; cid < numComps; cid++) {
    if (activeComps.has(cid)) continue;
    let targetCid = -1;
    for (const p of compPixels[cid]) {
      const x = p % sw;
      const y = (p - x) / sw;
      const neighbors = [
        x > 0 ? compId[p - 1] : -1,
        x + 1 < sw ? compId[p + 1] : -1,
        y > 0 ? compId[p - sw] : -1,
        y + 1 < sh ? compId[p + sw] : -1,
      ];
      for (const n of neighbors) {
        if (n !== -1 && activeComps.has(n)) {
          targetCid = n;
          break;
        }
      }
      if (targetCid !== -1) break;
    }
    if (targetCid !== -1) {
      for (const p of compPixels[cid]) {
        compId[p] = targetCid;
        compPixels[targetCid].push(p);
      }
      compCount[targetCid] += compCount[cid];
      compCount[cid] = 0;
    }
  }

  // Urutkan komponen dari yang terbesar ke terkecil (Painter's Order: latar di belakang, detail di depan)
  const sortedCids = Array.from(activeComps)
    .filter((cid) => compCount[cid] >= minPx)
    .sort((a, b) => compCount[b] - compCount[a])
    .slice(0, 260);

  const stride = sw + 1;
  const simplifyEps = Math.max(1.35, Math.min(drawW, drawH) * 0.0115);
  const safeStroke = strokeColor && strokeColor !== "none" ? strokeColor : "#202820";
  const objects: DocumentObject[] = [];

  // 4. Directed Crack-Edge Loop Tracer (100% poligon tertutup matematis!)
  for (const cid of sortedCids) {
    const lbl = compLabel[cid];
    const hex = rgbToHex(centR[lbl], centG[lbl], centB[lbl]);
    // Di mode Hanya Garis, tetap sertakan semua bidang; di mode Warna Asli, skip latar putih polos terluar jika >45% kanvas
    const lum = 0.299 * centR[lbl] + 0.587 * centG[lbl] + 0.114 * centB[lbl];
    if (lum > 246 && compCount[cid] > totalPx * 0.35) continue;

    // Kumpulkan semua edge berarah di batas komponen cid
    const nextMap = new Map<number, number[]>();
    const addEdge = (u: number, v: number) => {
      const list = nextMap.get(u);
      if (list) list.push(v);
      else nextMap.set(u, [v]);
    };

    for (const p of compPixels[cid]) {
      const x = p % sw;
      const y = (p - x) / sw;
      if (y === 0 || compId[p - sw] !== cid) {
        addEdge(y * stride + x, y * stride + (x + 1));
      }
      if (x + 1 === sw || compId[p + 1] !== cid) {
        addEdge(y * stride + (x + 1), (y + 1) * stride + (x + 1));
      }
      if (y + 1 === sh || compId[p + sw] !== cid) {
        addEdge((y + 1) * stride + (x + 1), (y + 1) * stride + x);
      }
      if (x === 0 || compId[p - 1] !== cid) {
        addEdge((y + 1) * stride + x, y * stride + x);
      }
    }

    // Lacak loop terpanjang (kontur luar komponen)
    let bestLoop: number[] = [];
    for (const [startNode, outs] of nextMap.entries()) {
      while (outs.length > 0) {
        const loop: number[] = [startNode];
        let cur = outs.pop()!;
        let guard = 0;
        while (cur !== startNode && guard < 12000) {
          loop.push(cur);
          const nextList = nextMap.get(cur);
          if (!nextList || nextList.length === 0) break;
          cur = nextList.pop()!;
          guard++;
        }
        if (cur === startNode && loop.length > bestLoop.length) {
          bestLoop = loop;
        }
      }
    }

    if (bestLoop.length < 4) continue;

    // Konversi vertex grid ke koordinat kanvas (mm) bebas grid-snap
    const rawPoly: PolygonPoint[] = bestLoop.map((node) => {
      const vx = node % stride;
      const vy = (node - vx) / stride;
      return {
        x: Number((offsetX + (vx / sw) * drawW).toFixed(2)),
        y: Number((offsetY + (vy / sh) * drawH).toFixed(2)),
      };
    });

    const simplified = simplifyClosedPolygon(rawPoly, simplifyEps);
    if (simplified.length < 3) continue;
    const pass1 = simplified.length <= 160 ? chaikinSmoothClosed(simplified) : simplified;
    const smoothPoly = pass1.length <= 180 ? chaikinSmoothClosed(pass1) : pass1;

    objects.push({
      id: genId(),
      type: "polygon",
      layerId,
      points: smoothPoly,
      fill: includeColors ? hex : "none",
      stroke: includeColors ? "none" : safeStroke,
      strokeWidth: includeColors ? 0 : strokeWidth,
      opacity: 1,
      blendMode: "normal",
    });
  }

  return objects;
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
 * objek vektor:
 * - "contour": Color Region Closed-Polygon Vectorizer (100% poligon tertutup rapat siap Fill / Vector Berwarna!)
 * - "grid-rect" / "grid-dot": Mozaik Grid & Titik Halftone.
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
    includeColors = false,
    cropBox,
    genId,
  } = options;

  const srcX = cropBox ? Math.round((cropBox[0] / 100) * naturalW) : 0;
  const srcY = cropBox ? Math.round((cropBox[1] / 100) * naturalH) : 0;
  const srcW = cropBox
    ? Math.max(16, Math.round((cropBox[2] / 100) * naturalW))
    : naturalW;
  const srcH = cropBox
    ? Math.max(16, Math.round((cropBox[3] / 100) * naturalH))
    : naturalH;

  const fitRatio = cropBox ? 0.88 : 0.92;
  const scaleContain = Math.min(
    (canvasWidth * fitRatio) / srcW,
    (canvasHeight * fitRatio) / srcH,
  );
  const drawW = srcW * scaleContain;
  const drawH = srcH * scaleContain;
  const offsetX = (canvasWidth - drawW) / 2;
  const offsetY = (canvasHeight - drawH) / 2;

  if (mode === "contour") {
    return traceColorRegionsToPolygons(
      img,
      srcX,
      srcY,
      srcW,
      srcH,
      offsetX,
      offsetY,
      drawW,
      drawH,
      sensitivity,
      includeColors,
      layerId,
      strokeColor,
      strokeWidth,
      genId,
    );
  }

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
 *   lalu Color Region Closed-Polygon Vectorizer mengekstrak poligon 100% tertutup (Outlines atau Vector Berwarna)!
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

  // JALUR 1: Lukisan / Foto Organik -> AI Auto-Crop + Closed-Polygon Color Region Vectorizer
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
      includeColors: Boolean(options.includeColors),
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
