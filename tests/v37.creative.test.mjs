import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import path from "node:path";

const compiledDir = process.env.NIRMANA_TEST_DIST || "/tmp/nirmana-test-dist";
const toUrl = (rel) => pathToFileURL(path.resolve(compiledDir, rel)).href;

const { extendLineToBoundaries, generateProportionalRepeat } = await import(
  toUrl("lib/creativeTools.js")
);
const { expandObjectWithMirror } = await import(toUrl("lib/symmetry.js"));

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
    strokeWidth: 0.7,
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
    strokeWidth: 0.7,
    opacity: 1,
  };
}

// === IDE 1: AUTO-EXTEND RAY LINE ===

test("IDE 1 (AUTO-EXTEND): garis pendek di kanvas kosong memanjang tepat dari tepi ke tepi kertas", () => {
  const res = extendLineToBoundaries({ x: 80, y: 100 }, { x: 100, y: 100 }, [], 210, 297);
  assert.deepEqual(res, { x1: 0, y1: 100, x2: 210, y2: 100 });
});

test("IDE 1 (AUTO-EXTEND): garis pendek di dalam kotak berhenti tepat pada kedua dinding garis solid", () => {
  const box = makeRect("box", 40, 50, 120, 100); // x: 40..160, y: 50..150
  const res = extendLineToBoundaries({ x: 80, y: 90 }, { x: 95, y: 90 }, [box], 210, 297);
  assert.deepEqual(res, { x1: 40, y1: 90, x2: 160, y2: 90 });
});

test("IDE 1 (AUTO-EXTEND): garis diagonal berhenti tepat pada garis penghalang diagonal", () => {
  const wall1 = makeLine("w1", 20, 0, 20, 297);
  const wall2 = makeLine("w2", 180, 0, 180, 297);
  const res = extendLineToBoundaries({ x: 90, y: 90 }, { x: 100, y: 100 }, [wall1, wall2], 210, 297);
  assert.deepEqual(res, { x1: 20, y1: 20, x2: 180, y2: 180 });
});

// === IDE 2: PROPORTIONAL PATTERN REPEAT ===

test("IDE 2 (PROPORTIONAL REPEAT): mode grid mempertahankan proporsi dan jarak antar modul", () => {
  let seq = 0;
  const mod = [makeRect("r1", 10, 10, 20, 30)];
  const out = generateProportionalRepeat(mod, {
    mode: "grid",
    cols: 3,
    rows: 2,
    gapMm: 5,
    canvasWidth: 210,
    canvasHeight: 297,
    genId: () => `g-${++seq}`,
  });
  // 3*2 - 1 modul asli = 5 salinan
  assert.equal(out.length, 5);
  assert.equal(out[0].x, 35); // 10 + 20 + 5
  assert.equal(out[0].y, 10);
  assert.equal(out[0].width, 20);
  assert.equal(out[0].height, 30);
  assert.equal(out[4].x, 60); // col 2: 10 + 2*(25)
  assert.equal(out[4].y, 45); // row 1: 10 + 1*(35)
});

test("IDE 2 (PROPORTIONAL REPEAT): mode step-scale mengecil proporsional menuju pusat kanvas", () => {
  let seq = 0;
  const frame = [makeRect("f1", 5, 48.5, 200, 200)]; // pusat tepat di (105, 148.5)
  const out = generateProportionalRepeat(frame, {
    mode: "step-scale",
    steps: 4,
    scalePercent: 80,
    canvasWidth: 210,
    canvasHeight: 297,
    genId: () => `s-${++seq}`,
  });
  assert.equal(out.length, 4);
  assert.ok(Math.abs(out[0].width - 160) < 0.1);
  assert.ok(Math.abs(out[1].width - 128) < 0.1);
});

test("IDE 2 (PROPORTIONAL REPEAT): mode radial memutar modul merata mengelilingi pusat", () => {
  let seq = 0;
  const line = [makeLine("l1", 105, 50, 105, 100)];
  const out = generateProportionalRepeat(line, {
    mode: "radial",
    steps: 6,
    canvasWidth: 210,
    canvasHeight: 297,
    genId: () => `r-${++seq}`,
  });
  assert.equal(out.length, 5); // 6 - 1 asli
});

// === IDE 3: NON-FLIPPED MIRROR (TRANSLATION & ROTATION) ===

test("IDE 3 (NON-FLIPPED MIRROR): repeat-h, repeat-v, repeat-quad menggandakan pola SAMA tanpa membalik arah", () => {
  let seq = 0;
  const genId = () => `m-${++seq}`;
  // Garis miring ke kanan-bawah di kuadran kiri-atas: (10,20) -> (40,50), dx=+30, dy=+30
  const orig = makeLine("orig", 10, 20, 40, 50);
  const W = 200;
  const H = 200;

  const repH = expandObjectWithMirror(orig, "repeat-h", W, H, genId);
  assert.equal(repH.length, 2);
  // Salinan harus bergeser +100 di X dengan vektor arah (dx=+30, dy=+30) TETAP SAMA (tidak terbalik!)
  assert.equal(repH[1].x1, 110);
  assert.equal(repH[1].y1, 20);
  assert.equal(repH[1].x2 - repH[1].x1, 30);
  assert.equal(repH[1].y2 - repH[1].y1, 30);

  const repV = expandObjectWithMirror(orig, "repeat-v", W, H, genId);
  assert.equal(repV.length, 2);
  assert.equal(repV[1].x1, 10);
  assert.equal(repV[1].y1, 120);

  const repQ = expandObjectWithMirror(orig, "repeat-quad", W, H, genId);
  assert.equal(repQ.length, 4);
  for (const item of repQ) {
    assert.equal(item.x2 - item.x1, 30);
    assert.equal(item.y2 - item.y1, 30);
  }

  const rot2 = expandObjectWithMirror(orig, "rot-2", W, H, genId);
  assert.equal(rot2.length, 2);
  const rot4 = expandObjectWithMirror(orig, "rot-4", W, H, genId);
  assert.equal(rot4.length, 4);
});
