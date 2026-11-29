import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import path from "node:path";

const compiledDir = process.env.NIRMANA_TEST_DIST || "/tmp/nirmana-test-dist";
const toUrl = (rel) => pathToFileURL(path.resolve(compiledDir, rel)).href;

const { generateAutoGridObjects } = await import(toUrl("lib/autoGridGenerator.js"));
const { findEnclosedRegionAt, polygonArea } = await import(toUrl("lib/regionFill.js"));

const DEFAULT_LAYERS = [
  { id: "layer-1", name: "Layer 1", visible: true, locked: false, order: 0 },
];

function baseOpts(mode, extra = {}) {
  let seq = 0;
  return {
    mode,
    sizeMm: 25,
    marginMm: 10,
    canvasWidth: 210,
    canvasHeight: 297,
    radialSpokes: 12,
    layerId: "layer-1",
    strokeColor: "#202820",
    strokeWidth: 0.6,
    opacity: 1,
    genId: () => `ag-${++seq}`,
    ...extra,
  };
}

test("AUTO GRID: mode square menghasilkan rectangle rapi di dalam margin", () => {
  const objs = generateAutoGridObjects(baseOpts("square", { sizeMm: 30, marginMm: 15 }));
  assert.ok(objs.length > 0);
  for (const obj of objs) {
    assert.equal(obj.type, "rectangle");
    assert.ok(obj.x >= 14.99 && obj.x + obj.width <= 195.01);
    assert.ok(obj.y >= 14.99 && obj.y + obj.height <= 282.01);
  }
});

test("AUTO GRID: mode diagonal menghasilkan belah ketupat tertutup dalam batas margin & siap Fill", () => {
  const objs = generateAutoGridObjects(baseOpts("diagonal", { sizeMm: 30, marginMm: 10 }));
  assert.ok(objs.length >= 20, `Harus menghasilkan banyak sel diagonal, didapat ${objs.length}`);
  for (const obj of objs) {
    assert.equal(obj.type, "polygon");
    assert.ok(obj.points.length >= 3);
    for (const p of obj.points) {
      assert.ok(p.x >= 9.95 && p.x <= 200.05, `x keluar margin: ${p.x}`);
      assert.ok(p.y >= 9.95 && p.y <= 287.05, `y keluar margin: ${p.y}`);
    }
  }
  // Tes Fill di pusat salah satu belah ketupat
  const region = findEnclosedRegionAt({ x: 105, y: 148.5 }, objs, DEFAULT_LAYERS);
  assert.ok(region && polygonArea(region) > 50, "Sel diagonal harus bisa di-Fill tanpa bocor");
});

test("AUTO GRID: mode isometric menghasilkan segitiga 60 derajat tertutup dalam batas margin & siap Fill", () => {
  const objs = generateAutoGridObjects(baseOpts("isometric", { sizeMm: 30, marginMm: 10 }));
  assert.ok(objs.length >= 40, `Harus menghasilkan banyak sel isometrik, didapat ${objs.length}`);
  for (const obj of objs) {
    assert.equal(obj.type, "polygon");
    assert.ok(obj.points.length >= 3);
    for (const p of obj.points) {
      assert.ok(p.x >= 9.95 && p.x <= 200.05);
      assert.ok(p.y >= 9.95 && p.y <= 287.05);
    }
  }
  const region = findEnclosedRegionAt({ x: 105, y: 148.5 }, objs, DEFAULT_LAYERS);
  assert.ok(region && polygonArea(region) > 50, "Sel isometrik harus bisa di-Fill tanpa bocor");
});

test("AUTO GRID: mode radial menghasilkan juring mandala konsentris tertutup & siap Fill", () => {
  const objs = generateAutoGridObjects(baseOpts("radial", { sizeMm: 30, marginMm: 10, radialSpokes: 12 }));
  assert.ok(objs.length >= 36, `Harus menghasilkan juring radial, didapat ${objs.length}`);
  for (const obj of objs) {
    assert.equal(obj.type, "polygon");
    assert.ok(obj.points.length >= 3);
    for (const p of obj.points) {
      assert.ok(p.x >= 9.95 && p.x <= 200.05);
      assert.ok(p.y >= 9.95 && p.y <= 287.05);
    }
  }
  // Klik di cincin pertama dekat pusat (105, 148.5 - 15)
  const region = findEnclosedRegionAt({ x: 108, y: 133.5 }, objs, DEFAULT_LAYERS);
  assert.ok(region && polygonArea(region) > 30, "Juring radial harus bisa di-Fill tanpa bocor");
});

test("AUTO GRID CENTER ALIGNMENT: Diagonal, Isometrik & Radial berpusat tepat di (130, 140) pada kanvas 260x280 mm", () => {
  const W = 260;
  const H = 280;
  const cx = W / 2; // 130
  const cy = H / 2; // 140

  for (const mode of ["diagonal", "isometric", "radial"]) {
    const objs = generateAutoGridObjects(
      baseOpts(mode, { sizeMm: 20, marginMm: 0, canvasWidth: W, canvasHeight: H, radialSpokes: 12 }),
    );
    const hitsCenter = objs.some(
      (obj) =>
        obj.type === "polygon" &&
        obj.points.some((p) => Math.hypot(p.x - cx, p.y - cy) <= 0.02),
    );
    assert.equal(
      hitsCenter,
      true,
      `Mode ${mode} harus memiliki simpul tepat di pusat kanvas (${cx}, ${cy}) agar presisi dengan Mirror ¼`,
    );
  }
});
