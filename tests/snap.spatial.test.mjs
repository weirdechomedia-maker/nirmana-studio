import test from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import path from "node:path";

const compiledDir = process.env.NIRMANA_TEST_DIST || "/tmp/nirmana-test-dist";
const toUrl = (rel) => pathToFileURL(path.resolve(compiledDir, rel)).href;

const {
  buildSnapSpatialIndex,
  findSmartSnapPoint,
  findSmartSnapPointWithStats,
} = await import(toUrl("lib/nirmanaAdvanced.js"));

function makeLine(id, x1, y1, x2, y2) {
  return {
    id,
    type: "line",
    layerId: "layer-1",
    x1,
    y1,
    x2,
    y2,
    stroke: "#202820",
    strokeWidth: 0.6,
    opacity: 1,
  };
}

function makeRect(id, x, y, width, height) {
  return {
    id,
    type: "rectangle",
    layerId: "layer-1",
    x,
    y,
    width,
    height,
    fill: "none",
    stroke: "#202820",
    strokeWidth: 0.6,
    opacity: 1,
  };
}

function makeCircle(id, cx, cy, radius) {
  return {
    id,
    type: "circle",
    layerId: "layer-1",
    cx,
    cy,
    radius,
    fill: "none",
    stroke: "#202820",
    strokeWidth: 0.6,
    opacity: 1,
  };
}

/**
 * Membangun pola garis grid (vertikal + horizontal) deterministik tepat N garis pada kanvas A4 (210 x 297).
 */
function buildGridLines(totalLines, W = 210, H = 297) {
  const vCount = Math.floor(totalLines / 2);
  const hCount = totalLines - vCount;
  const stepX = W / (vCount - 1);
  const stepY = H / (hCount - 1);
  const objs = [];
  for (let i = 0; i < vCount; i++) {
    const x = Number((i * stepX).toFixed(3));
    objs.push(makeLine(`v-${i}`, x, 0, x, H));
  }
  for (let j = 0; j < hCount; j++) {
    const y = Number((j * stepY).toFixed(3));
    objs.push(makeLine(`h-${j}`, 0, y, W, y));
  }
  return { objs, stepX, stepY, vCount, hCount };
}

/**
 * Oracle referensi brute-force O(N^2) murni (perilaku lama untuk <=220 garis) untuk uji paritas kandidat.
 */
function bruteForceSnapOracle(raw, objects, toleranceMm = 4.5, canvasWidth, canvasHeight, gridSpacingMm = 0) {
  let best = null;
  let bestDist = toleranceMm;
  const checkPoint = (x, y, bonusTol = 0) => {
    const d = Math.hypot(raw.x - x, raw.y - y);
    if (d < bestDist + bonusTol && (best === null || d < bestDist)) {
      bestDist = d;
      best = { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
    }
  };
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
  const lines = [];
  for (const obj of objects) {
    if (obj.type === "line") {
      lines.push({ x1: obj.x1, y1: obj.y1, x2: obj.x2, y2: obj.y2 });
      checkPoint(obj.x1, obj.y1);
      checkPoint(obj.x2, obj.y2);
      checkPoint((obj.x1 + obj.x2) / 2, (obj.y1 + obj.y2) / 2);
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
    } else if (obj.type === "circle") {
      checkPoint(obj.cx, obj.cy);
    }
  }
  if (lines.length >= 2) {
    for (let i = 0; i < lines.length; i++) {
      const a = lines[i];
      for (let j = i + 1; j < lines.length; j++) {
        const b = lines[j];
        const denom = (a.x1 - a.x2) * (b.y1 - b.y2) - (a.y1 - a.y2) * (b.x1 - b.x2);
        if (Math.abs(denom) < 1e-6) continue;
        const t = ((a.x1 - b.x1) * (b.y1 - b.y2) - (a.y1 - b.y1) * (b.x1 - b.x2)) / denom;
        const u = -((a.x1 - a.x2) * (a.y1 - b.y1) - (a.y1 - a.y2) * (a.x1 - b.x1)) / denom;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
          checkPoint(a.x1 + t * (a.x2 - a.x1), a.y1 + t * (a.y2 - a.y1), 0.5);
        }
      }
    }
  }
  if (best) return best;

  const segTol = Math.max(4.0, toleranceMm * 0.9);
  let bestSegPt = null;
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
      if (gridSpacingMm > 0 && isFinite(gridSpacingMm)) {
        let bestGridD = segTol * 0.95;
        if (Math.abs(dy) > 1e-4) {
          const gy = Math.round(py / gridSpacingMm) * gridSpacingMm;
          const ty = (gy - seg.y1) / dy;
          if (ty >= 0 && ty <= 1) {
            const gx = seg.x1 + ty * dx;
            const dg = Math.hypot(raw.x - gx, raw.y - gy);
            if (dg < bestGridD) { bestGridD = dg; chosenX = gx; chosenY = gy; }
          }
        }
        if (Math.abs(dx) > 1e-4) {
          const gx = Math.round(px / gridSpacingMm) * gridSpacingMm;
          const tx = (gx - seg.x1) / dx;
          if (tx >= 0 && tx <= 1) {
            const gy = seg.y1 + tx * dy;
            const dg = Math.hypot(raw.x - gx, raw.y - gy);
            if (dg < bestGridD) { chosenX = gx; chosenY = gy; }
          }
        }
      }
      bestSegDist = d;
      bestSegPt = { x: Number(chosenX.toFixed(2)), y: Number(chosenY.toFixed(2)) };
    }
  }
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

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

// === 1. UNIT TESTS ===

test("UNIT: perpotongan garis di bawah 220 garis (100 garis) mengunci tepat ke titik potong", () => {
  const { objs, stepX, stepY } = buildGridLines(100);
  const targetX = Number((stepX * 7).toFixed(2));
  const targetY = Number((stepY * 9).toFixed(2));
  const res = findSmartSnapPoint({ x: targetX + 0.9, y: targetY - 0.8 }, objs, 4.5, 210, 297, 5);
  assert.deepEqual(res, { x: targetX, y: targetY });
});

test("UNIT: perpotongan garis di ATAS batas lama 220 garis (250, 300, 500 garis) tetap terdeteksi akurat", () => {
  for (const n of [250, 300, 500]) {
    // Sisipkan 2 garis diagonal non-grid di tengah pola padat N garis agar titik potongnya
    // murni berasal dari deteksi perpotongan (bukan endpoint maupun midpoint!)
    const { objs } = buildGridLines(n);
    // Garis A: (20, 40) -> (110, 130) [y = x + 20], Garis B: (20, 100) -> (110, 10) [y = 120 - x]
    // Titik potong matematis eksak: x = 50, y = 70 (bukan ujung/tengah kedua garis!)
    const withCross = [
      ...objs,
      makeLine("diag-a", 20, 40, 110, 130),
      makeLine("diag-b", 20, 100, 110, 10),
    ];
    const { point, stats } = findSmartSnapPointWithStats(
      { x: 50.08, y: 69.95 },
      withCross,
      2.2,
      210,
      297,
      0,
    );
    assert.deepEqual(
      point,
      { x: 50, y: 70 },
      `Pada ${n + 2} garis (>220), titik potong (50, 70) harus tetap terkunci! Didapat: ${JSON.stringify(point)}`,
    );
    assert.ok(stats.uniqueIntersections >= 1, `Harus mendeteksi >=1 perpotongan unik pada ${n + 2} garis`);
  }
});

test("UNIT: deduplikasi perpotongan pada simpul bintang padat (8 garis bertemu di 1 titik)", () => {
  const cx = 80;
  const cy = 120;
  const objs = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 8;
    // Asimetris agar (cx, cy) bukan midpoint garis
    objs.push(
      makeLine(
        `hub-${i}`,
        cx - Math.cos(a) * 20,
        cy - Math.sin(a) * 20,
        cx + Math.cos(a) * 45,
        cy + Math.sin(a) * 45,
      ),
    );
  }
  const { point, stats } = findSmartSnapPointWithStats({ x: cx + 0.5, y: cy - 0.4 }, objs, 4.5, 210, 297, 0);
  assert.deepEqual(point, { x: cx, y: cy });
  // 8 garis menghasilkan C(8,2)=28 pasangan yang semua berpotongan di (80,120),
  // tapi deduplikasi harus memastikan hanya 1 titik potong unik yang dievaluasi!
  assert.equal(stats.uniqueIntersections, 1, `Seharusnya 1 titik potong unik, didapat ${stats.uniqueIntersections}`);
});

test("UNIT: segmen jarang (sparse), segmen kolinear tumpang tindih, dan near-intersection tidak salah snap", () => {
  // Sparse: 100 segmen tersebar, query jauh dari semuanya -> 0 kandidat
  const sparse = [];
  for (let i = 0; i < 100; i++) {
    const x = 10 + (i % 10) * 20;
    const y = 10 + Math.floor(i / 10) * 25;
    sparse.push(makeLine(`sp-${i}`, x, y, x + 5, y));
  }
  const sparseRes = findSmartSnapPointWithStats({ x: 105, y: 148.5 }, sparse, 3.0);
  assert.equal(sparseRes.point, null);
  assert.ok(sparseRes.stats.candidateSegments <= 4);

  // Collinear overlapping: tidak boleh NaN atau crash
  const collinear = [
    makeLine("c1", 20, 50, 70, 50),
    makeLine("c2", 40, 50, 100, 50),
  ];
  const colRes = findSmartSnapPoint({ x: 55, y: 51.2 }, collinear, 4.5, 210, 297, 0);
  assert.deepEqual(colRes, { x: 55, y: 50 });

  // Near-intersection: dua garis yang hampir bertemu (terpisah 3 mm) tidak boleh dianggap berpotongan di (50,50)
  const near = [
    makeLine("n1", 20, 50, 44.5, 50),
    makeLine("n2", 50, 20, 50, 44.5),
  ];
  const nearRes = findSmartSnapPointWithStats({ x: 50, y: 50 }, near, 2.5);
  assert.equal(nearRes.stats.uniqueIntersections, 0, "Near-intersection tidak boleh menghasilkan perpotongan palsu");
  assert.equal(nearRes.point, null);
});

test("UNIT: prioritas snap, batas koordinat kanvas, dan cache WeakMap antar pointerMove", () => {
  const objs = [
    makeLine("l1", 30, 30, 90, 90),
    makeCircle("c1", 150, 150, 25),
  ];

  // Batas sudut bawah A4 & tepi kanvas
  assert.deepEqual(findSmartSnapPoint({ x: 1.5, y: 295.5 }, objs, 4.5, 210, 297, 10), { x: 0, y: 297 });
  assert.deepEqual(findSmartSnapPoint({ x: 209.1, y: 120 }, objs, 4.5, 210, 297, 10), { x: 210, y: 120 });

  // Endpoint (30,30) menang di atas badan garis
  assert.deepEqual(findSmartSnapPoint({ x: 31.2, y: 31.4 }, objs, 4.5, 210, 297, 0), { x: 30, y: 30 });

  // Keliling lingkaran (175, 150) tetap menempel
  assert.deepEqual(findSmartSnapPoint({ x: 176.2, y: 150 }, objs, 4.5, 210, 297, 0), { x: 175, y: 150 });

  // WeakMap caching: query pertama membangun index, query kedua memakai cache
  const freshObjs = [makeLine("w1", 10, 10, 100, 100), makeLine("w2", 10, 100, 100, 10)];
  const r1 = findSmartSnapPointWithStats({ x: 55.2, y: 54.8 }, freshObjs, 4.5, 210, 297, 0);
  const r2 = findSmartSnapPointWithStats({ x: 55.4, y: 55.1 }, freshObjs, 4.5, 210, 297, 0);
  assert.equal(r1.stats.indexRebuilt, true);
  assert.equal(r2.stats.indexRebuilt, false);
  assert.deepEqual(r2.point, { x: 55, y: 55 });
});

// === 2. CANDIDATE PARITY TEST (<= 220 LINES vs BRUTE-FORCE ORACLE) ===

test("PARITY: 100% kecocokan hasil terhadap brute-force oracle pada 120 objek campuran (<= 220 garis)", () => {
  const { objs } = buildGridLines(100);
  const mixed = [
    ...objs,
    makeRect("r1", 25, 35, 45, 55),
    makeRect("r2", 110, 140, 60, 40),
    makeCircle("c1", 80, 180, 22),
    makeLine("diag1", 10, 20, 190, 260),
    makeLine("diag2", 190, 20, 10, 260),
  ];

  let tested = 0;
  let mismatches = 0;
  for (let gx = 0; gx <= 210; gx += 21) {
    for (let gy = 0; gy <= 297; gy += 33) {
      const q = { x: gx + 0.7, y: gy + 0.4 };
      const expected = bruteForceSnapOracle(q, mixed, 4.5, 210, 297, 5);
      const actual = findSmartSnapPoint(q, mixed, 4.5, 210, 297, 5);
      tested++;
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        mismatches++;
      }
    }
  }
  assert.equal(mismatches, 0, `Ditemukan ${mismatches}/${tested} perbedaan hasil Snap terhadap oracle`);
});

// === 3. BENCHMARK TESTS (MEDIAN: 100, 220, 250, 300, 500, 750, 1000 GARIS) ===

test("BENCHMARK PHASE 2D: perbandingan Snap Spatial Grid (median build vs query) pada 100 s/d 1000 garis", () => {
  const counts = [100, 220, 250, 300, 500, 750, 1000];
  const queriesPerRun = 25;

  console.log("\n=== BENCHMARK PHASE 2D (SNAP SPATIAL GRID — MEDIAN) ===");
  for (const n of counts) {
    const { objs, stepX, stepY } = buildGridLines(n);
    const queryPts = [];
    for (let q = 0; q < queriesPerRun; q++) {
      queryPts.push({
        x: stepX * (2 + (q % 10)) + 0.45,
        y: stepY * (2 + ((q * 3) % 10)) - 0.35,
      });
    }

    // Ukur waktu build index (median 5x) & estimasi heap
    const buildTimes = [];
    const memBefore = process.memoryUsage().heapUsed;
    let lastIdx = null;
    for (let r = 0; r < 5; r++) {
      const t0 = performance.now();
      lastIdx = buildSnapSpatialIndex(objs);
      buildTimes.push(performance.now() - t0);
    }
    const memAfter = process.memoryUsage().heapUsed;
    const memDeltaKb = Math.max(0, (memAfter - memBefore) / 1024 / 5);

    // Warm cache via query pertama, lalu ukur median repeated pointerMove query (25 query)
    findSmartSnapPointWithStats(queryPts[0], objs, 4.5, 210, 297, 5);
    const queryTimes = [];
    const retrievalTimes = [];
    let totalCandSegs = 0;
    let totalIxChecks = 0;
    for (const pt of queryPts) {
      const { stats } = findSmartSnapPointWithStats(pt, objs, 4.5, 210, 297, 5);
      assert.equal(stats.indexRebuilt, false);
      queryTimes.push(stats.queryMs);
      retrievalTimes.push(stats.retrievalMs);
      totalCandSegs += stats.candidateSegments;
      totalIxChecks += stats.intersectionChecks;
    }

    // Ukur oracle brute-force O(N^2) (hanya untuk <= 500 agar benchmark tetap singkat)
    let bruteMedStr = "  n/a";
    if (n <= 500) {
      const bTimes = [];
      for (let q = 0; q < 5; q++) {
        const t0 = performance.now();
        bruteForceSnapOracle(queryPts[q], objs, 4.5, 210, 297, 5);
        bTimes.push(performance.now() - t0);
      }
      bruteMedStr = `${median(bTimes).toFixed(2).padStart(5)}ms`;
    }

    const buildMed = median(buildTimes);
    const retMed = median(retrievalTimes);
    const qMed = median(queryTimes);
    const avgCand = (totalCandSegs / queriesPerRun).toFixed(1);
    const avgIx = (totalIxChecks / queriesPerRun).toFixed(1);

    console.log(
      `  ${String(n).padStart(4)} garis | Build: ${buildMed.toFixed(2).padStart(5)}ms | Retr: ${retMed.toFixed(3).padStart(6)}ms | Query med: ${qMed.toFixed(3).padStart(6)}ms | Brute: ${bruteMedStr} | CandSeg: ${avgCand.padStart(5)} | IxChk: ${avgIx.padStart(6)} | ~Mem: ${memDeltaKb.toFixed(0).padStart(4)}KB (cells:${lastIdx.segGrid.size})`,
    );
  }
});
