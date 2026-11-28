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

/** Jarak warna perseptual Redmean agar pengelompokan warna lebih alami bagi mata manusia. */
function perceptualColorDistSq(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
): number {
  const rMean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return (
    (2 + rMean / 256) * dr * dr +
    4 * dg * dg +
    (2 + (255 - rMean) / 256) * db * db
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
  if (magSq < 1e-9) return Math.hypot(pt.x - lineStart.x, pt.y - lineStart.y);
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

/** Relaksasi Laplacian untuk menghilangkan efek tangga piksel (staircase) sebelum kurva. */
function laplacianSmooth(
  pts: PolygonPoint[],
  closed: boolean,
  passes = 5,
  alpha = 0.5,
): PolygonPoint[] {
  const n = pts.length;
  if (n < 3) return pts.slice();
  let cur: PolygonPoint[] = pts.map((p) => ({ x: p.x, y: p.y }));
  for (let pass = 0; pass < passes; pass++) {
    const nxt: PolygonPoint[] = cur.map((p) => ({ x: p.x, y: p.y }));
    if (closed) {
      for (let i = 0; i < n; i++) {
        const a = cur[(i - 1 + n) % n];
        const b = cur[i];
        const c = cur[(i + 1) % n];
        nxt[i] = {
          x: b.x * (1 - alpha) + 0.5 * alpha * (a.x + c.x),
          y: b.y * (1 - alpha) + 0.5 * alpha * (a.y + c.y),
        };
      }
    } else {
      // Titik awal & akhir (junction node) dikunci ketat agar sambungan antar bidang 100% rapat!
      for (let i = 1; i < n - 1; i++) {
        const a = cur[i - 1];
        const b = cur[i];
        const c = cur[i + 1];
        nxt[i] = {
          x: b.x * (1 - alpha) + 0.5 * alpha * (a.x + c.x),
          y: b.y * (1 - alpha) + 0.5 * alpha * (a.y + c.y),
        };
      }
    }
    cur = nxt;
  }
  return cur;
}

/** Open Chaikin corner-cutting smoothing (titik junction awal & akhir tetap dikunci). */
function chaikinSmoothOpen(pts: PolygonPoint[], passes = 2): PolygonPoint[] {
  let cur = pts;
  for (let pass = 0; pass < passes; pass++) {
    if (cur.length < 3 || cur.length > 140) break;
    const out: PolygonPoint[] = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i];
      const b = cur[i + 1];
      out.push({
        x: 0.75 * a.x + 0.25 * b.x,
        y: 0.75 * a.y + 0.25 * b.y,
      });
      out.push({
        x: 0.25 * a.x + 0.75 * b.x,
        y: 0.25 * a.y + 0.75 * b.y,
      });
    }
    out.push(cur[cur.length - 1]);
    cur = out;
  }
  return cur;
}

/** Closed Chaikin corner-cutting smoothing untuk pulau tertutup tanpa junction. */
function chaikinSmoothClosed(pts: PolygonPoint[], passes = 2): PolygonPoint[] {
  let cur = pts;
  for (let pass = 0; pass < passes; pass++) {
    if (cur.length < 3 || cur.length > 140) break;
    const out: PolygonPoint[] = [];
    const n = cur.length;
    for (let i = 0; i < n; i++) {
      const a = cur[i];
      const b = cur[(i + 1) % n];
      out.push({
        x: 0.75 * a.x + 0.25 * b.x,
        y: 0.75 * a.y + 0.25 * b.y,
      });
      out.push({
        x: 0.25 * a.x + 0.75 * b.x,
        y: 0.25 * a.y + 0.75 * b.y,
      });
    }
    cur = out;
  }
  return cur;
}

/** Edge-preserving bilateral 5x5 blur: melunakkan tekstur kertas/cat air & gradasi tanpa mengaburkan batas objek. */
function edgePreservingSmoothRgb5x5(
  r: Float32Array,
  g: Float32Array,
  b: Float32Array,
  w: number,
  h: number,
  colorSigmaSq = 3200,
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
      let sr = r0 * 2.5;
      let sg = g0 * 2.5;
      let sb = b0 * 2.5;
      let wSum = 2.5;

      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        const rowOff = ny * w;
        for (let dx = -2; dx <= 2; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const nIdx = rowOff + nx;
          const dr = r[nIdx] - r0;
          const dg = g[nIdx] - g0;
          const db = b[nIdx] - b0;
          const distSq = dr * dr + dg * dg + db * db;
          if (distSq <= colorSigmaSq) {
            const spatial = 1 / (1 + 0.35 * (dx * dx + dy * dy));
            const wt = (1 - distSq / (colorSigmaSq * 1.25)) * spatial;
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
 * Mesin v36 Shared-Edge Planar Graph Vectorizer (100% gratis di browser):
 * 1. Deteksi otomatis: Sketsa/Line-Art (ekstrak ruang tertutup langsung) vs. Lukisan/Foto Berwarna.
 * 2. Untuk karya berwarna: 4-pass 5x5 Bilateral Smoothing -> K-Means++ Perseptual (Redmean) -> Majority Despeckle -> Color-Aware Region Merging.
 * 3. Shared-Edge Planar Graph: batas antara 2 bidang disimpan sebagai 1 kurva bersama (titik pertemuan/junction dikunci).
 * 4. Smoothing setiap kurva bersama SEKALI (Laplacian + RDP + 2-pass Chaikin).
 * 5. Rekonstruksi poligon tertutup setiap bidang dari kurva bersama tersebut -> 0 garis dobel, 0 celah putih, 100% siap Fill!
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
  const maxSample = 280;
  const sampleScale = Math.min(1, maxSample / Math.max(srcW, srcH));
  const sw = Math.max(44, Math.round(srcW * sampleScale));
  const sh = Math.max(44, Math.round(srcH * sampleScale));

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

  let lowSatCount = 0;
  let brightCount = 0;
  let darkInkCount = 0;

  for (let i = 0; i < totalPx; i++) {
    const p = i * 4;
    const a = rgba[p + 3] / 255;
    const rv = rgba[p] * a + 255 * (1 - a);
    const gv = rgba[p + 1] * a + 255 * (1 - a);
    const bv = rgba[p + 2] * a + 255 * (1 - a);
    rCh[i] = rv;
    gCh[i] = gv;
    bCh[i] = bv;

    const maxC = Math.max(rv, gv, bv);
    const minC = Math.min(rv, gv, bv);
    const lum = 0.299 * rv + 0.587 * gv + 0.114 * bv;
    if (maxC - minC < 26) lowSatCount++;
    if (lum > 205) brightCount++;
    if (lum < 130) darkInkCount++;
  }

  const clampedSens = Math.max(1, Math.min(5, Math.round(sensitivity)));
  const isLineArt =
    lowSatCount / totalPx > 0.84 &&
    brightCount / totalPx > 0.45 &&
    darkInkCount / totalPx > 0.012 &&
    darkInkCount / totalPx < 0.45;

  const compId = new Int32Array(totalPx).fill(-1);
  const compHex: string[] = [];
  const compLum: number[] = [];
  const compCount: number[] = [];
  const compPixels: number[][] = [];
  const compTouchesBorder: boolean[] = [];
  const activeComps = new Set<number>();

  if (isLineArt) {
    // === JALUR A: SKETSA / LINE-ART HITAM-PUTIH ===
    const inkMask = new Uint8Array(totalPx);
    const inkThresh = 140 + clampedSens * 6; // 146..170
    for (let i = 0; i < totalPx; i++) {
      const lum = 0.299 * rCh[i] + 0.587 * gCh[i] + 0.114 * bCh[i];
      if (lum < inkThresh) inkMask[i] = 1;
    }

    // Tutup celah mikro 1px pada garis tangan agar ruang tertutup rapat
    const closedInk = new Uint8Array(inkMask);
    for (let y = 1; y < sh - 1; y++) {
      const row = y * sw;
      for (let x = 1; x < sw - 1; x++) {
        const i = row + x;
        if (inkMask[i] === 1) continue;
        if (
          (inkMask[i - 1] === 1 && inkMask[i + 1] === 1) ||
          (inkMask[i - sw] === 1 && inkMask[i + sw] === 1)
        ) {
          closedInk[i] = 1;
        }
      }
    }

    // Label semua ruang putih tertutup
    const queue = new Int32Array(totalPx);
    let numComps = 0;
    for (let i = 0; i < totalPx; i++) {
      if (closedInk[i] === 1 || compId[i] !== -1) continue;
      const cid = numComps++;
      let head = 0;
      let tail = 0;
      queue[tail++] = i;
      compId[i] = cid;
      const pixList: number[] = [];
      let touchesBorder = false;

      while (head < tail) {
        const cur = queue[head++];
        pixList.push(cur);
        const cx = cur % sw;
        const cy = (cur - cx) / sw;
        if (cx === 0 || cy === 0 || cx === sw - 1 || cy === sh - 1) touchesBorder = true;
        if (cx > 0 && closedInk[cur - 1] === 0 && compId[cur - 1] === -1) {
          compId[cur - 1] = cid;
          queue[tail++] = cur - 1;
        }
        if (cx + 1 < sw && closedInk[cur + 1] === 0 && compId[cur + 1] === -1) {
          compId[cur + 1] = cid;
          queue[tail++] = cur + 1;
        }
        if (cy > 0 && closedInk[cur - sw] === 0 && compId[cur - sw] === -1) {
          compId[cur - sw] = cid;
          queue[tail++] = cur - sw;
        }
        if (cy + 1 < sh && closedInk[cur + sw] === 0 && compId[cur + sw] === -1) {
          compId[cur + sw] = cid;
          queue[tail++] = cur + sw;
        }
      }
      compHex.push("#ffffff");
      compLum.push(255);
      compCount.push(pixList.length);
      compPixels.push(pixList);
      compTouchesBorder.push(touchesBorder);
    }

    // Ekspansi Voronoi/BFS dari ruang putih ke piksel tinta agar batas jatuh tepat di garis tengah tinta (0 garis dobel!)
    let bfsHead = 0;
    let bfsTail = 0;
    for (let i = 0; i < totalPx; i++) {
      if (compId[i] !== -1) {
        queue[bfsTail++] = i;
      }
    }
    while (bfsHead < bfsTail) {
      const cur = queue[bfsHead++];
      const cid = compId[cur];
      const cx = cur % sw;
      const cy = (cur - cx) / sw;
      const nbs = [
        cx > 0 ? cur - 1 : -1,
        cx + 1 < sw ? cur + 1 : -1,
        cy > 0 ? cur - sw : -1,
        cy + 1 < sh ? cur + sw : -1,
      ];
      for (const nb of nbs) {
        if (nb !== -1 && compId[nb] === -1) {
          compId[nb] = cid;
          compPixels[cid].push(nb);
          compCount[cid]++;
          queue[bfsTail++] = nb;
        }
      }
    }

    const minPx = Math.max(16, Math.round(totalPx * 0.0005));
    for (let cid = 0; cid < numComps; cid++) {
      if (compCount[cid] >= minPx) activeComps.add(cid);
    }
  } else {
    // === JALUR B: LUKISAN / ILUSTRASI / FOTO BERWARNA ===
    // 1. 4-pass 5x5 edge-preserving bilateral smoothing
    for (let pass = 0; pass < 4; pass++) {
      const smoothed = edgePreservingSmoothRgb5x5(rCh, gCh, bCh, sw, sh, 3200);
      rCh = smoothed.r;
      gCh = smoothed.g;
      bCh = smoothed.b;
    }

    // 2. K-Means++ deterministic color quantization (Redmean perceptual distance)
    const K = 6 + clampedSens * 2; // 8, 10, 12, 14, 16 warna
    const sampleIndices: number[] = [];
    const sampleStep = Math.max(1, Math.floor(totalPx / 2800));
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
          const d = perceptualColorDistSq(
            rCh[idx],
            gCh[idx],
            bCh[idx],
            centR[j],
            centG[j],
            centB[j],
          );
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

    for (let iter = 0; iter < 8; iter++) {
      const sumR = new Float64Array(K);
      const sumG = new Float64Array(K);
      const sumB = new Float64Array(K);
      const cnt = new Int32Array(K);
      for (const idx of sampleIndices) {
        let bestK = 0;
        let bestD = Infinity;
        for (let k = 0; k < K; k++) {
          const d = perceptualColorDistSq(
            rCh[idx],
            gCh[idx],
            bCh[idx],
            centR[k],
            centG[k],
            centB[k],
          );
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

    let labels = new Uint8Array(totalPx);
    for (let i = 0; i < totalPx; i++) {
      let bestK = 0;
      let bestD = Infinity;
      for (let k = 0; k < K; k++) {
        const d = perceptualColorDistSq(
          rCh[i],
          gCh[i],
          bCh[i],
          centR[k],
          centG[k],
          centB[k],
        );
        if (d < bestD) {
          bestD = d;
          bestK = k;
        }
      }
      labels[i] = bestK;
    }

    // 3. Majority-filter despeckle (3 passes)
    for (let pass = 0; pass < 3; pass++) {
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

    // 4. Connected-Component Labeling (4-connected)
    const compLabel: number[] = [];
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
      let touchesBorder = false;

      while (head < tail) {
        const cur = queue[head++];
        pixList.push(cur);
        const cx = cur % sw;
        const cy = (cur - cx) / sw;
        if (cx === 0 || cy === 0 || cx === sw - 1 || cy === sh - 1) touchesBorder = true;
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
      compHex.push(rgbToHex(centR[lbl], centG[lbl], centB[lbl]));
      compLum.push(0.299 * centR[lbl] + 0.587 * centG[lbl] + 0.114 * centB[lbl]);
      compCount.push(pixList.length);
      compPixels.push(pixList);
      compTouchesBorder.push(touchesBorder);
    }

    // 5. Color-aware merging untuk serpihan kecil (< minPx) ke tetangga paling mirip warnanya
    const minPx = Math.max(
      22,
      Math.round(totalPx * (0.0024 - (clampedSens - 1) * 0.0003)),
    );
    for (let cid = 0; cid < numComps; cid++) {
      if (compCount[cid] >= minPx) activeComps.add(cid);
    }
    for (let cid = 0; cid < numComps; cid++) {
      if (activeComps.has(cid)) continue;
      const lbl0 = compLabel[cid];
      let bestNb = -1;
      let bestColorDist = Infinity;
      for (const p of compPixels[cid]) {
        const x = p % sw;
        const y = (p - x) / sw;
        const neighbors = [
          x > 0 ? compId[p - 1] : -1,
          x + 1 < sw ? compId[p + 1] : -1,
          y > 0 ? compId[p - sw] : -1,
          y + 1 < sh ? compId[p + sw] : -1,
        ];
        for (const nb of neighbors) {
          if (nb !== -1 && activeComps.has(nb)) {
            const lblN = compLabel[nb];
            const d = perceptualColorDistSq(
              centR[lbl0],
              centG[lbl0],
              centB[lbl0],
              centR[lblN],
              centG[lblN],
              centB[lblN],
            );
            if (d < bestColorDist) {
              bestColorDist = d;
              bestNb = nb;
            }
          }
        }
      }
      if (bestNb !== -1) {
        for (const p of compPixels[cid]) {
          compId[p] = bestNb;
          compPixels[bestNb].push(p);
        }
        compCount[bestNb] += compCount[cid];
        compCount[cid] = 0;
        compPixels[cid] = [];
      }
    }
  }

  // === SHARED-EDGE PLANAR GRAPH TOPOLOGY ===
  const stride = sw + 1;
  const getComp = (x: number, y: number): number => {
    if (x >= 0 && x < sw && y >= 0 && y < sh) return compId[y * sw + x];
    return -1;
  };

  // Tandai semua Junction Node (pertemuan >=3 bidang, saddle 4-arah, atau sudut kanvas)
  const isJunction = new Uint8Array((sw + 1) * (sh + 1));
  for (let vy = 0; vy <= sh; vy++) {
    for (let vx = 0; vx <= sw; vx++) {
      const tl = getComp(vx - 1, vy - 1);
      const tr = getComp(vx, vy - 1);
      const bl = getComp(vx - 1, vy);
      const br = getComp(vx, vy);
      let distinct = 1;
      if (tr !== tl) distinct++;
      if (bl !== tl && bl !== tr) distinct++;
      if (br !== tl && br !== tr && br !== bl) distinct++;
      const isSaddle = tl === br && tr === bl && tl !== tr;
      const isCorner = (vx === 0 || vx === sw) && (vy === 0 || vy === sh);
      if (distinct >= 3 || isSaddle || isCorner) {
        isJunction[vy * stride + vx] = 1;
      }
    }
  }

  // Kumpulkan semua crack edge unik per pasangan bidang (minC, maxC)
  const pairEdges = new Map<string, [number, number][]>();
  const addPairEdge = (c1: number, c2: number, u: number, v: number) => {
    const a = c1 < c2 ? c1 : c2;
    const b = c1 < c2 ? c2 : c1;
    const key = `${a}:${b}`;
    let list = pairEdges.get(key);
    if (!list) {
      list = [];
      pairEdges.set(key, list);
    }
    list.push([u, v]);
  };

  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const c = getComp(x, y);
      const top = getComp(x, y - 1);
      if (top !== c) {
        addPairEdge(c, top, y * stride + x, y * stride + (x + 1));
      }
      if (y === sh - 1) {
        addPairEdge(c, -1, (y + 1) * stride + x, (y + 1) * stride + (x + 1));
      }
      const left = getComp(x - 1, y);
      if (left !== c) {
        addPairEdge(c, left, y * stride + x, (y + 1) * stride + x);
      }
      if (x === sw - 1) {
        addPairEdge(c, -1, y * stride + (x + 1), (y + 1) * stride + (x + 1));
      }
    }
  }

  // Ekstrak setiap rantai batas bersama (open chains antar junction & closed loops) lalu haluskan SEKALI!
  const smoothedChains: PolygonPoint[][] = [];
  // Map directed unit edge "u>v" -> { chainId, forward }
  const edgeToChain = new Map<string, { chainId: number; forward: boolean }>();

  const toCanvasPt = (gx: number, gy: number): PolygonPoint => ({
    x: Number((offsetX + (gx / sw) * drawW).toFixed(2)),
    y: Number((offsetY + (gy / sh) * drawH).toFixed(2)),
  });

  const gridEps = isLineArt ? 0.85 : 1.05;

  const registerChain = (nodes: number[], closed: boolean) => {
    const chainId = smoothedChains.length;
    const gridPts: PolygonPoint[] = nodes.map((node) => {
      const vx = node % stride;
      const vy = (node - vx) / stride;
      return { x: vx, y: vy };
    });

    const relaxed = laplacianSmooth(gridPts, closed, 5, 0.5);
    let curved: PolygonPoint[];
    if (closed) {
      const simp = simplifyClosedPolygon(relaxed, gridEps);
      curved = chaikinSmoothClosed(simp, 2);
    } else {
      const simp = simplifyOpenPolyline(relaxed, gridEps);
      curved = chaikinSmoothOpen(simp, 2);
    }
    smoothedChains.push(curved.map((pt) => toCanvasPt(pt.x, pt.y)));

    const edgeCount = closed ? nodes.length : nodes.length - 1;
    for (let i = 0; i < edgeCount; i++) {
      const u = nodes[i];
      const v = nodes[(i + 1) % nodes.length];
      edgeToChain.set(`${u}>${v}`, { chainId, forward: true });
      edgeToChain.set(`${v}>${u}`, { chainId, forward: false });
    }
  };

  for (const elist of pairEdges.values()) {
    const adj = new Map<number, number[]>();
    for (const [u, v] of elist) {
      let lu = adj.get(u);
      if (!lu) {
        lu = [];
        adj.set(u, lu);
      }
      lu.push(v);
      let lv = adj.get(v);
      if (!lv) {
        lv = [];
        adj.set(v, lv);
      }
      lv.push(u);
    }

    const visited = new Set<string>();
    const undirKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

    // 1) Open chains dari junction ke junction
    for (const [node, nbs] of adj.entries()) {
      if (isJunction[node] === 0) continue;
      for (const nb of nbs) {
        const uk = undirKey(node, nb);
        if (visited.has(uk)) continue;
        visited.add(uk);
        const path: number[] = [node, nb];
        let cur = nb;
        let guard = 0;
        while (isJunction[cur] === 0 && guard < 12000) {
          const cands = adj.get(cur);
          if (!cands) break;
          let nxt = -1;
          for (const cand of cands) {
            if (!visited.has(undirKey(cur, cand))) {
              nxt = cand;
              break;
            }
          }
          if (nxt === -1) break;
          visited.add(undirKey(cur, nxt));
          path.push(nxt);
          cur = nxt;
          guard++;
        }
        registerChain(path, false);
      }
    }

    // 2) Closed loops (pulau murni tanpa junction)
    for (const [node, nbs] of adj.entries()) {
      for (const nb of nbs) {
        const uk = undirKey(node, nb);
        if (visited.has(uk)) continue;
        visited.add(uk);
        const path: number[] = [node, nb];
        let cur = nb;
        let guard = 0;
        while (cur !== node && guard < 12000) {
          const cands = adj.get(cur);
          if (!cands) break;
          let nxt = -1;
          for (const cand of cands) {
            if (!visited.has(undirKey(cur, cand))) {
              nxt = cand;
              break;
            }
          }
          if (nxt === -1) break;
          visited.add(undirKey(cur, nxt));
          path.push(nxt);
          cur = nxt;
          guard++;
        }
        if (path.length >= 4 && path[path.length - 1] === path[0]) {
          registerChain(path.slice(0, -1), true);
        }
      }
    }
  }

  // Rekonstruksi setiap poligon tertutup dari kurva bersama (dijamin 0 garis dobel & 0 celah!)
  const sortedCids = Array.from(activeComps)
    .filter((cid) => compCount[cid] > 0)
    .sort((a, b) => compCount[b] - compCount[a])
    .slice(0, 240);

  const safeStroke = strokeColor && strokeColor !== "none" ? strokeColor : "#202820";
  const objects: DocumentObject[] = [];

  for (const cid of sortedCids) {
    // Lewati latar putih polos terluar (agar kanvas tidak tertutup kotak penuh atau latar sketsa)
    if (isLineArt && compTouchesBorder[cid] && compCount[cid] > totalPx * 0.12) continue;
    if (!isLineArt && compLum[cid] > 244 && compTouchesBorder[cid] && compCount[cid] > totalPx * 0.28) {
      continue;
    }

    // Kumpulkan semua directed edge batas luar komponen cid (searah jarum jam)
    const nextMap = new Map<number, number[]>();
    const addDirEdge = (u: number, v: number) => {
      let list = nextMap.get(u);
      if (!list) {
        list = [];
        nextMap.set(u, list);
      }
      list.push(v);
    };

    for (const p of compPixels[cid]) {
      const x = p % sw;
      const y = (p - x) / sw;
      if (y === 0 || compId[p - sw] !== cid) {
        addDirEdge(y * stride + x, y * stride + (x + 1));
      }
      if (x + 1 === sw || compId[p + 1] !== cid) {
        addDirEdge(y * stride + (x + 1), (y + 1) * stride + (x + 1));
      }
      if (y + 1 === sh || compId[p + sw] !== cid) {
        addDirEdge((y + 1) * stride + (x + 1), (y + 1) * stride + x);
      }
      if (x === 0 || compId[p - 1] !== cid) {
        addDirEdge((y + 1) * stride + x, y * stride + x);
      }
    }

    // Lacak loop terpanjang (kontur luar komponen)
    let bestLoop: number[] = [];
    for (const [startNode, outs] of nextMap.entries()) {
      while (outs.length > 0) {
        const loop: number[] = [startNode];
        let prev = startNode;
        let cur = outs.pop()!;
        let guard = 0;
        while (cur !== startNode && guard < 12000) {
          loop.push(cur);
          const nextList = nextMap.get(cur);
          if (!nextList || nextList.length === 0) break;
          let pickedIdx = nextList.length - 1;
          // Di saddle 4-arah, pilih belokan kanan (clockwise) agar loop tidak saling menyilang
          if (nextList.length > 1) {
            const dxIn = (cur % stride) - (prev % stride);
            const dyIn = Math.floor(cur / stride) - Math.floor(prev / stride);
            for (let k = 0; k < nextList.length; k++) {
              const cand = nextList[k];
              const dxOut = (cand % stride) - (cur % stride);
              const dyOut = Math.floor(cand / stride) - Math.floor(cur / stride);
              // Belok kanan pada sistem koordinat layar (y ke bawah): cross = dxIn*dyOut - dyIn*dxOut > 0
              if (dxIn * dyOut - dyIn * dxOut > 0) {
                pickedIdx = k;
                break;
              }
            }
          }
          prev = cur;
          cur = nextList.splice(pickedIdx, 1)[0];
          guard++;
        }
        if (cur === startNode && loop.length > bestLoop.length) {
          bestLoop = loop;
        }
      }
    }

    if (bestLoop.length < 4) continue;

    // Rakit poligon mulus dari potongan kurva bersama (shared chains)
    const loopLen = bestLoop.length;
    const edgeRefs: ({ chainId: number; forward: boolean } | undefined)[] = new Array(loopLen);
    for (let i = 0; i < loopLen; i++) {
      const u = bestLoop[i];
      const v = bestLoop[(i + 1) % loopLen];
      edgeRefs[i] = edgeToChain.get(`${u}>${v}`);
    }

    // Cari titik mulai pada pergantian chainId (agar tidak memotong chain di tengah)
    let startIdx = 0;
    let allSameChain = true;
    const firstChainId = edgeRefs[0]?.chainId;
    for (let i = 1; i < loopLen; i++) {
      if (edgeRefs[i]?.chainId !== firstChainId) {
        allSameChain = false;
        startIdx = i;
        break;
      }
    }

    let finalPts: PolygonPoint[] = [];
    if (allSameChain && firstChainId !== undefined) {
      const pts = smoothedChains[firstChainId];
      finalPts = edgeRefs[0]!.forward ? pts.slice() : pts.slice().reverse();
    } else {
      let i = 0;
      while (i < loopLen) {
        const ref = edgeRefs[(startIdx + i) % loopLen];
        if (!ref) {
          const node = bestLoop[(startIdx + i) % loopLen];
          const vx = node % stride;
          const vy = (node - vx) / stride;
          finalPts.push(toCanvasPt(vx, vy));
          i++;
          continue;
        }
        const cidChain = ref.chainId;
        const fwd = ref.forward;
        // Lompati semua unit edge yang termasuk chain yang sama
        while (
          i < loopLen &&
          edgeRefs[(startIdx + i) % loopLen]?.chainId === cidChain &&
          edgeRefs[(startIdx + i) % loopLen]?.forward === fwd
        ) {
          i++;
        }
        const seg = smoothedChains[cidChain];
        if (!seg || seg.length === 0) continue;
        const ordered = fwd ? seg : seg.slice().reverse();
        const startOffset = finalPts.length === 0 ? 0 : 1;
        for (let k = startOffset; k < ordered.length; k++) {
          finalPts.push(ordered[k]);
        }
      }
      // Hapus titik penutup duplikat jika sama dengan titik awal
      if (finalPts.length > 3) {
        const first = finalPts[0];
        const last = finalPts[finalPts.length - 1];
        if (Math.abs(first.x - last.x) < 0.05 && Math.abs(first.y - last.y) < 0.05) {
          finalPts.pop();
        }
      }
    }

    if (finalPts.length < 3) continue;

    objects.push({
      id: genId(),
      type: "polygon",
      layerId,
      points: finalPts,
      fill: includeColors && !isLineArt ? compHex[cid] : "none",
      stroke: includeColors && !isLineArt ? "none" : safeStroke,
      strokeWidth: includeColors && !isLineArt ? 0 : strokeWidth,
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
 * - "contour": Shared-Edge Planar Graph Vectorizer (0 garis dobel, 100% poligon tertutup siap Fill!)
 * - "grid-rect" / "grid-dot": Mozaik Grid & Titik Halftone.
 */
/**
 * Auto-crop deterministik yang aman: mendeteksi bingkai karya berwarna di dalam screenshot/tembok
 * tanpa pernah memotong menjadi strip tipis atau zoom ke tembok kosong.
 */
function computeSmartAutoCrop(
  img: HTMLImageElement,
  naturalW: number,
  naturalH: number,
): [number, number, number, number] | undefined {
  const maxS = 160;
  const sc = Math.min(1, maxS / Math.max(naturalW, naturalH));
  const sw = Math.max(32, Math.round(naturalW * sc));
  const sh = Math.max(32, Math.round(naturalH * sc));
  const off = document.createElement("canvas");
  off.width = sw;
  off.height = sh;
  const ctx = off.getContext("2d");
  if (!ctx) return undefined;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, sw, sh);
  ctx.drawImage(img, 0, 0, sw, sh);
  const data = ctx.getImageData(0, 0, sw, sh).data;

  const total = sw * sh;
  let colorPx = 0;
  const isCol = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (sat > 36) {
      isCol[i] = 1;
      colorPx++;
    }
  }

  // Untuk karya berwarna yang berada di dalam screenshot/tembok abu-abu/putih
  if (colorPx / total > 0.12) {
    let minY = sh;
    let maxY = -1;
    for (let y = 0; y < sh; y++) {
      let rowHits = 0;
      const offRow = y * sw;
      for (let x = 0; x < sw; x++) rowHits += isCol[offRow + x];
      if (rowHits / sw > 0.14) {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    let minX = sw;
    let maxX = -1;
    for (let x = 0; x < sw; x++) {
      let colHits = 0;
      for (let y = 0; y < sh; y++) colHits += isCol[y * sw + x];
      if (colHits / sh > 0.14) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
    if (maxX > minX + 10 && maxY > minY + 10) {
      const xPct = (minX / sw) * 100;
      const yPct = (minY / sh) * 100;
      const wPct = ((maxX - minX + 1) / sw) * 100;
      const hPct = ((maxY - minY + 1) / sh) * 100;
      if (wPct >= 34 && hPct >= 34 && wPct * hPct < 9400) {
        return [
          Number(xPct.toFixed(1)),
          Number(yPct.toFixed(1)),
          Number(wPct.toFixed(1)),
          Number(hPct.toFixed(1)),
        ];
      }
    }
  }
  return undefined;
}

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

  // Validasi ketat cropBox AI (tolak jika terlalu sempit / strip tipis / ngawur) + fallback auto-crop deterministik
  const validAiCrop =
    cropBox &&
    cropBox[2] >= 35 &&
    cropBox[3] >= 35 &&
    cropBox[2] * cropBox[3] >= 2000 &&
    cropBox[0] >= 0 &&
    cropBox[1] >= 0 &&
    cropBox[0] + cropBox[2] <= 100.5 &&
    cropBox[1] + cropBox[3] <= 100.5
      ? cropBox
      : undefined;
  const smartAutoCrop = computeSmartAutoCrop(img, naturalW, naturalH);
  // Prioritaskan smartAutoCrop deterministik pada gambar berwarna agar tidak meleset ke tembok/strip
  const effectiveCrop = smartAutoCrop ?? validAiCrop;

  const srcX = effectiveCrop ? Math.round((effectiveCrop[0] / 100) * naturalW) : 0;
  const srcY = effectiveCrop ? Math.round((effectiveCrop[1] / 100) * naturalH) : 0;
  const srcW = effectiveCrop
    ? Math.max(16, Math.round((effectiveCrop[2] / 100) * naturalW))
    : naturalW;
  const srcH = effectiveCrop
    ? Math.max(16, Math.round((effectiveCrop[3] / 100) * naturalH))
    : naturalH;

  const fitRatio = effectiveCrop ? 0.88 : 0.92;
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
 *   lalu Shared-Edge Planar Graph Vectorizer mengekstrak poligon 100% tertutup (0 garis dobel!).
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

  // JALUR 1: Lukisan / Foto Organik -> AI Auto-Crop + Shared-Edge Planar Graph Vectorizer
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
