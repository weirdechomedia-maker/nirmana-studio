import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import path from "node:path";

const compiledDir = process.env.NIRMANA_TEST_DIST || "/tmp/nirmana-test-dist";
const toUrl = (rel) => pathToFileURL(path.resolve(compiledDir, rel)).href;

const { computeAlignmentGuides } = await import(toUrl("lib/nirmanaAdvanced.js"));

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

test("SMART GUIDES: snap magnetis ke pusat kanvas menghasilkan snapDx & snapDy tepat", () => {
  // Kanvas 210x297 -> pusat (105, 148.5)
  // Kotak 20x20 diletakkan dengan pusat di (106.2, 147.0) -> selisih (+1.2, -1.5) dalam toleransi 2.5 mm
  const r = makeRect("r1", 96.2, 137.0, 20, 20);
  const g = computeAlignmentGuides(new Set(["r1"]), [r], 210, 297, 2.5);
  assert.equal(g.verticalX, 105);
  assert.equal(g.horizontalY, 148.5);
  assert.ok(Math.abs(g.snapDx - -1.2) < 0.01, `snapDx harus -1.2, didapat ${g.snapDx}`);
  assert.ok(Math.abs(g.snapDy - 1.5) < 0.01, `snapDy harus +1.5, didapat ${g.snapDy}`);
});

test("SMART GUIDES: snap magnetis tepi-ke-tepi (menempel rapi antar kotak) dan pusat-ke-pusat", () => {
  // Kotak statis: x=20..60 (lebar 40), y=40..80 (tinggi 40)
  const fixed = makeRect("fixed", 20, 40, 40, 40);
  // Kotak yang digeser: x=61.4..101.4 (tepi kirinya 1.4 mm dari tepi kanan fixed=60!), y=41.0..81.0 (1.0 mm dari top=40!)
  const dragged = makeRect("drag", 61.4, 41.0, 40, 40);
  const g = computeAlignmentGuides(new Set(["drag"]), [fixed, dragged], 210, 297, 2.5);
  assert.equal(g.verticalX, 60);
  assert.equal(g.horizontalY, 60);
  assert.ok(Math.abs(g.snapDx - -1.4) < 0.01, `snapDx harus -1.4 agar tepi menempel, didapat ${g.snapDx}`);
  assert.ok(Math.abs(g.snapDy - -1.0) < 0.01, `snapDy harus -1.0 agar tepi atas sejajar, didapat ${g.snapDy}`);
});

test("SMART GUIDES: tidak melakukan snap jika jauh di luar toleransi", () => {
  const fixed = makeRect("fixed", 10, 10, 20, 20);
  const dragged = makeRect("drag", 70, 80, 20, 20);
  const g = computeAlignmentGuides(new Set(["drag"]), [fixed, dragged], 210, 297, 2.5);
  assert.equal(g.verticalX, null);
  assert.equal(g.horizontalY, null);
  assert.equal(g.snapDx, 0);
  assert.equal(g.snapDy, 0);
});
