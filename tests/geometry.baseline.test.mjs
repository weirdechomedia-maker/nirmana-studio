import test from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import path from "node:path";

const compiledDir = process.env.NIRMANA_TEST_DIST || "/tmp/nirmana-test-dist";
const toUrl = (rel) => pathToFileURL(path.resolve(compiledDir, rel)).href;

const { findEnclosedRegionAt, polygonArea, pointInPolygon } = await import(
  toUrl("lib/regionFill.js")
);
const { findSmartSnapPoint } = await import(toUrl("lib/nirmanaAdvanced.js"));
const { expandObjectWithMirror } = await import(toUrl("lib/symmetry.js"));

const DEFAULT_LAYERS = [
  { id: "layer-1", name: "Layer 1", visible: true, locked: false, order: 0 },
];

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

/**
 * Membangun pola grid + diagonal deterministik dengan jumlah garis tepat N buah
 * pada kanvas A4 (210 x 297 mm) untuk uji kebenaran & benchmark 100 / 300 / 500 garis.
 */
function buildDenseLinePattern(totalLines, width = 210, height = 297) {
  const half = Math.floor(totalLines / 2);
  const vCount = half;
  const hCount = totalLines - half;
  const objs = [];
  const stepX = width / (vCount - 1);
  const stepY = height / (hCount - 1);

  for (let i = 0; i < vCount; i++) {
    const x = Number((i * stepX).toFixed(3));
    objs.push(makeLine(`v-${i}`, x, 0, x, height));
  }
  for (let j = 0; j < hCount; j++) {
    const y = Number((j * stepY).toFixed(3));
    objs.push(makeLine(`h-${j}`, 0, y, width, y));
  }
  return { objs, stepX, stepY };
}

test("FILL BASELINE: menutup kotak tunggal 20x20 mm secara presisi", () => {
  const objs = [
    makeLine("l1", 10, 10, 30, 10),
    makeLine("l2", 30, 10, 30, 30),
    makeLine("l3", 30, 30, 10, 30),
    makeLine("l4", 10, 30, 10, 10),
  ];
  const click = { x: 20, y: 20 };
  const region = findEnclosedRegionAt(click, objs, DEFAULT_LAYERS);
  assert.ok(region, "Seharusnya menemukan bidang tertutup");
  assert.equal(pointInPolygon(click, region), true);
  const area = polygonArea(region);
  assert.ok(Math.abs(area - 400) < 0.5, `Luas bidang harus ~400 mm2, didapat ${area}`);
});

test("FILL BASELINE: healMicroGaps menutup celah mikro 0.4 mm tanpa meluber ke sel sebelah", () => {
  // Dua sel bersebelahan: [10..30, 10..30] dan [30..50, 10..30]
  // Garis pemisah tengah sengaja kurang 0.4 mm di ujung atas (y=10.4)
  const objs = [
    makeLine("top", 10, 10, 50, 10),
    makeLine("bot", 10, 30, 50, 30),
    makeLine("left", 10, 10, 10, 30),
    makeLine("right", 50, 10, 50, 30),
    makeLine("mid", 30, 10.4, 30, 30),
  ];
  const click = { x: 20, y: 20 };
  const region = findEnclosedRegionAt(click, objs, DEFAULT_LAYERS);
  assert.ok(region, "Sel kiri tetap harus terdeteksi tertutup");
  const area = polygonArea(region);
  assert.ok(
    Math.abs(area - 400) < 15,
    `Fill tidak boleh bocor ke sel sebelah (~800 mm2); didapat ${area.toFixed(2)} mm2`,
  );
});

test("FILL BASELINE: area terbuka mengembalikan null tanpa error", () => {
  const objs = [
    makeLine("l1", 10, 10, 50, 10),
    makeLine("l2", 10, 10, 10, 50),
    makeLine("l3", 10, 50, 50, 50),
  ];
  const region = findEnclosedRegionAt({ x: 30, y: 30 }, objs, DEFAULT_LAYERS);
  assert.equal(region, null);
});

test("SNAP BASELINE: sudut bawah A4 (0,297), (210,297), pusat (105,148.5), dan badan garis solid", () => {
  const W = 210;
  const H = 297;
  const diag = makeLine("d1", 0, 0, W, H);
  const cross = makeLine("d2", W, 0, 0, H);

  // 1. Sudut pojok bawah A4
  const bl = findSmartSnapPoint({ x: 2.1, y: 294.8 }, [diag], 5.5, W, H, 10);
  assert.deepEqual(bl, { x: 0, y: 297 });

  const br = findSmartSnapPoint({ x: 208.2, y: 295.1 }, [diag], 5.5, W, H, 10);
  assert.deepEqual(br, { x: 210, y: 297 });

  // 2. Pusat kanvas A4 (perpotongan dua diagonal)
  const ctr = findSmartSnapPoint({ x: 106.5, y: 147.2 }, [diag, cross], 5.5, W, H, 10);
  assert.deepEqual(ctr, { x: 105, y: 148.5 });

  // 3. Badan garis solid diutamakan di atas Base Grid
  // Titik di sekitar (40, 56.57) berada di atas diagonal y = (297/210)*x
  const onSeg = findSmartSnapPoint({ x: 41.2, y: 56.0 }, [diag], 5.5, W, H, 5);
  assert.ok(onSeg, "Harus menempel pada badan garis diagonal solid");
  // Jarak tegak lurus ke garis diagonal (0,0)-(210,297) harus mendekati 0
  const distToDiag = Math.abs(H * onSeg.x - W * onSeg.y) / Math.hypot(W, H);
  assert.ok(
    distToDiag <= 0.06,
    `Titik snap harus berada tepat di atas garis solid (dist=${distToDiag.toFixed(4)} mm)`,
  );
});

test("MIRROR BASELINE: jumlah objek & koordinat refleksi semua mode simetri", () => {
  const W = 210;
  const H = 297;
  let seq = 0;
  const genId = () => `m-${++seq}`;
  const sampleLine = makeLine("orig", 20, 30, 60, 90);

  const expectedCounts = {
    off: 1,
    horizontal: 2,
    vertical: 2,
    quad: 4,
    "diag-main": 2,
    "diag-anti": 2,
    "diag-x": 4,
    radial8: 8,
  };

  for (const [mode, count] of Object.entries(expectedCounts)) {
    const out = expandObjectWithMirror(sampleLine, mode, W, H, genId);
    assert.equal(out.length, count, `Mode ${mode} harus menghasilkan ${count} objek`);
  }

  // Verifikasi refleksi diagonal utama (x,y) -> ((y/H)*W, (x/W)*H)
  const diagMain = expandObjectWithMirror(sampleLine, "diag-main", W, H, genId);
  const mirrored = diagMain[1];
  assert.ok(Math.abs(mirrored.x1 - (30 / H) * W) < 0.01);
  assert.ok(Math.abs(mirrored.y1 - (20 / W) * H) < 0.01);
});

test("BENCHMARK BASELINE: Fill & Snap pada 100, 300, dan 500 garis", () => {
  const results = [];
  for (const lineCount of [100, 300, 500]) {
    const { objs, stepX, stepY } = buildDenseLinePattern(lineCount);
    const click = { x: stepX * 1.5, y: stepY * 1.5 };
    const expectedCellArea = stepX * stepY;

    // Benchmark Fill (1 klik)
    const tFill0 = performance.now();
    const region = findEnclosedRegionAt(click, objs, DEFAULT_LAYERS);
    const fillMs = performance.now() - tFill0;

    assert.ok(region, `Fill gagal pada ${lineCount} garis`);
    assert.equal(pointInPolygon(click, region), true);
    const actualArea = polygonArea(region);
    assert.ok(
      Math.abs(actualArea - expectedCellArea) / expectedCellArea < 0.05,
      `Luas sel ${lineCount} garis meleset: expected=${expectedCellArea.toFixed(2)}, actual=${actualArea.toFixed(2)}`,
    );

    // Benchmark Snap (20 query pointerMove rata-rata)
    const queries = 20;
    const tSnap0 = performance.now();
    let snapHits = 0;
    for (let q = 0; q < queries; q++) {
      const pt = { x: stepX * (1 + (q % 5)) + 0.6, y: stepY * (1 + (q % 5)) + 0.6 };
      const res = findSmartSnapPoint(pt, objs, 4.5, 210, 297, 5);
      if (res) snapHits++;
    }
    const snapTotalMs = performance.now() - tSnap0;
    const snapAvgMs = snapTotalMs / queries;

    results.push({
      lines: lineCount,
      fillMs: Number(fillMs.toFixed(2)),
      snapAvgMs: Number(snapAvgMs.toFixed(2)),
      snapHits,
      cellAreaMm2: Number(actualArea.toFixed(2)),
    });
  }

  console.log("\n=== BENCHMARK BASELINE v36.6 (REAL MEASUREMENTS) ===");
  for (const r of results) {
    console.log(
      `  ${String(r.lines).padStart(3)} garis | Fill: ${String(r.fillMs).padStart(7)} ms | Snap avg: ${String(r.snapAvgMs).padStart(6)} ms (${r.snapHits}/20 hit) | Cell area: ${r.cellAreaMm2} mm2`,
    );
  }
});
