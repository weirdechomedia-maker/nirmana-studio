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

test("SPATIAL PARITY: bingkai A4 + diagonal silang X menghasilkan 4 segitiga tepat W*H/4", () => {
  const W = 210;
  const H = 297;
  const objs = [
    makeLine("top", 0, 0, W, 0),
    makeLine("right", W, 0, W, H),
    makeLine("bot", W, H, 0, H),
    makeLine("left", 0, H, 0, 0),
    makeLine("d1", 0, 0, W, H),
    makeLine("d2", W, 0, 0, H),
  ];
  const expectedTriArea = (W * H) / 4; // 15592.5 mm2
  const clicks = [
    { x: W / 2, y: 25 },       // segitiga atas
    { x: W - 25, y: H / 2 },   // segitiga kanan
    { x: W / 2, y: H - 25 },   // segitiga bawah
    { x: 25, y: H / 2 },       // segitiga kiri
  ];

  for (const pt of clicks) {
    const poly = findEnclosedRegionAt(pt, objs, DEFAULT_LAYERS);
    assert.ok(poly, `Harus menemukan segitiga di (${pt.x}, ${pt.y})`);
    assert.equal(poly.length, 3, "Harus tepat 3 titik sudut segitiga");
    assert.equal(pointInPolygon(pt, poly), true);
    const area = polygonArea(poly);
    assert.ok(
      Math.abs(area - expectedTriArea) < 2,
      `Luas segitiga harus ~${expectedTriArea}, didapat ${area.toFixed(2)}`,
    );
  }
});

test("SPATIAL PARITY: lingkaran + garis pembagi horizontal menghasilkan setengah lingkaran akurat", () => {
  const r = 30;
  const objs = [
    makeCircle("c1", 100, 100, r),
    makeLine("bisect", 60, 100, 140, 100),
  ];
  const expectedHalfArea = (Math.PI * r * r) / 2; // ~1413.72 mm2

  const topHalf = findEnclosedRegionAt({ x: 100, y: 85 }, objs, DEFAULT_LAYERS);
  assert.ok(topHalf);
  const topArea = polygonArea(topHalf);
  assert.ok(
    Math.abs(topArea - expectedHalfArea) / expectedHalfArea < 0.02,
    `Setengah lingkaran atas meleset: expected=${expectedHalfArea.toFixed(2)}, actual=${topArea.toFixed(2)}`,
  );

  const botHalf = findEnclosedRegionAt({ x: 100, y: 115 }, objs, DEFAULT_LAYERS);
  assert.ok(botHalf);
  const botArea = polygonArea(botHalf);
  assert.ok(
    Math.abs(botArea - expectedHalfArea) / expectedHalfArea < 0.02,
    `Setengah lingkaran bawah meleset: expected=${expectedHalfArea.toFixed(2)}, actual=${botArea.toFixed(2)}`,
  );
});

test("SPATIAL PARITY: koridor perspektif Op-Art (kotak bersarang + diagonal + celah mikro 0.4 mm)", () => {
  // 4 kotak konsentris + 4 garis diagonal + celah mikro 0.4 mm di salah satu sambungan
  const objs = [
    makeLine("d1", 10, 10, 170, 170),
    makeLine("d2", 170, 10, 10, 170),
  ];
  const rings = [10, 30, 50, 70];
  for (let idx = 0; idx < rings.length; idx++) {
    const m = rings[idx];
    const far = 180 - m;
    // Sisipkan celah mikro 0.4 mm pada ring 1 agar menguji healMicroGaps lewat Spatial Grid
    const gap = idx === 1 ? 0.4 : 0;
    objs.push(makeLine(`r${idx}-t`, m + gap, m, far, m));
    objs.push(makeLine(`r${idx}-r`, far, m, far, far));
    objs.push(makeLine(`r${idx}-b`, far, far, m, far));
    objs.push(makeLine(`r${idx}-l`, m, far, m, m));
  }

  // Trapesium atas antara ring 0 (m=10..170) dan ring 1 (m=30..150)
  // Luas trapesium = ((160 + 120) / 2) * 20 = 2800 mm2
  const click = { x: 90, y: 20 };
  const poly = findEnclosedRegionAt(click, objs, DEFAULT_LAYERS);
  assert.ok(poly, "Trapesium Op-Art harus terdeteksi tertutup");
  assert.equal(pointInPolygon(click, poly), true);
  const area = polygonArea(poly);
  assert.ok(
    Math.abs(area - 2800) < 25,
    `Luas trapesium harus ~2800 mm2 tanpa bocor, didapat ${area.toFixed(2)} mm2`,
  );
});

test("SPATIAL PARITY: segmen kolinear tumpang tindih tetap membentuk sel tertutup bersih", () => {
  const objs = [
    makeLine("t1", 10, 10, 25, 10),
    makeLine("t2", 20, 10, 40, 10), // tumpang tindih kolinear dengan t1
    makeLine("r1", 40, 10, 40, 30),
    makeLine("b1", 40, 30, 10, 30),
    makeLine("l1", 10, 30, 10, 10),
  ];
  const poly = findEnclosedRegionAt({ x: 25, y: 20 }, objs, DEFAULT_LAYERS);
  assert.ok(poly);
  const area = polygonArea(poly);
  assert.ok(Math.abs(area - 600) < 1, `Luas harus ~600 mm2, didapat ${area.toFixed(2)}`);
});

test("SPATIAL BENCHMARK (PHASE 2C): verifikasi paritas luas sel & waktu eksekusi 100 / 300 / 500 garis", () => {
  const W = 210;
  const H = 297;
  const expectedAreas = { 100: 25.71, 300: 2.8, 500: 1.02 };

  console.log("\n=== BENCHMARK PHASE 2C (FILL SPATIAL GRID) ===");
  for (const totalLines of [100, 300, 500]) {
    const half = Math.floor(totalLines / 2);
    const vCount = half;
    const hCount = totalLines - half;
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
    const click = { x: stepX * 1.5, y: stepY * 1.5 };

    const t0 = performance.now();
    const region = findEnclosedRegionAt(click, objs, DEFAULT_LAYERS);
    const ms = performance.now() - t0;

    assert.ok(region, `Fill gagal pada ${totalLines} garis`);
    assert.equal(pointInPolygon(click, region), true);
    const area = Number(polygonArea(region).toFixed(2));
    assert.ok(
      Math.abs(area - expectedAreas[totalLines]) <= 0.02,
      `Paritas luas ${totalLines} garis meleset: baseline=${expectedAreas[totalLines]}, actual=${area}`,
    );

    console.log(
      `  ${String(totalLines).padStart(3)} garis | Fill Spatial: ${String(ms.toFixed(2)).padStart(7)} ms | Cell area: ${area} mm2 (PARITY OK)`,
    );
  }
});
