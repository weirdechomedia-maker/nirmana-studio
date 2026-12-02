import test from "node:test";
import assert from "node:assert/strict";

import {
  ALL_BLEND_MODES,
  MAX_RECENT_COLORS,
  buildGradientSvgMarkup,
  collectUniqueGradients,
  generateDiagonalLineSegments,
  getGradientDefId,
  gradientToCss,
  normalizeGradientFill,
  GRADIENT_DIRECTIONS,
  pushRecentColor,
  reverseGradientStops,
  resolveLayerBlendMode,
} from "/tmp/nirmana-test-dist/lib/stage1ColorLayer.js";
import { buildCleanSvgString } from "/tmp/nirmana-test-dist/lib/exportArtwork.js";

test("v40.0: pushRecentColor deduplikasi, normalisasi hex, dan batas 12 warna", () => {
  let list = [];
  list = pushRecentColor(list, "none");
  assert.equal(list.length, 0);

  list = pushRecentColor(list, "#ABC");
  assert.deepEqual(list, ["#aabbcc"]);

  list = pushRecentColor(list, "#FF0000");
  list = pushRecentColor(list, "#00ff00");
  list = pushRecentColor(list, "#AABBCC");
  assert.deepEqual(list, ["#aabbcc", "#00ff00", "#ff0000"]);

  for (let i = 0; i < 20; i++) {
    const hex = `#${i.toString(16).padStart(2, "0")}1122`;
    list = pushRecentColor(list, hex);
  }
  assert.equal(list.length, MAX_RECENT_COLORS);
});

test("v40.0: Multi-Stop Gradient mendukung 2-4 stops, semua arah, CSS & SVG markup", () => {
  const grad = normalizeGradientFill({
    direction: "diag-45",
    stops: [
      { offset: 100, color: "#112233" },
      { offset: 0, color: "#ff5500" },
      { offset: 50, color: "#ffaa00" },
    ],
  });

  assert.equal(grad.stops.length, 3);
  assert.deepEqual(
    grad.stops.map((s) => s.offset),
    [0, 50, 100],
  );

  const id = getGradientDefId(grad);
  assert.match(id, /^nirmana-grad-[a-z0-9]+$/);

  const css = gradientToCss(grad);
  assert.ok(css.startsWith("linear-gradient(135deg,"));
  assert.ok(css.includes("#ff5500 0%"));

  const svgLinear = buildGradientSvgMarkup(grad);
  assert.ok(svgLinear.includes(`<linearGradient id="${id}"`));
  assert.ok(svgLinear.includes('x1="0%" y1="0%" x2="100%" y2="100%"'));

  const svgRadial = buildGradientSvgMarkup({
    direction: "radial",
    stops: [
      { offset: 0, color: "#ffffff" },
      { offset: 40, color: "#a3e635" },
      { offset: 75, color: "#0ea5e9" },
      { offset: 100, color: "#09090b" },
    ],
  });
  assert.ok(svgRadial.includes("<radialGradient "));
  assert.equal((svgRadial.match(/<stop /g) || []).length, 4);
});

test("v40.0: Export SVG menyertakan <defs> gradien & mix-blend-mode per Layer", () => {
  const grad = {
    direction: "diag-135",
    stops: [
      { offset: 0, color: "#1e3a8a" },
      { offset: 50, color: "#0ea5e9" },
      { offset: 100, color: "#d8f36a" },
    ],
  };

  const doc = {
    id: "doc-v40",
    version: 1,
    settings: {
      name: "Uji Stage 1",
      paperSize: "A4",
      orientation: "portrait",
      width: 210,
      height: 297,
      unit: "mm",
      background: "#ffffff",
      createdAt: "2026-12-02T00:00:00Z",
      updatedAt: "2026-12-02T00:00:00Z",
    },
    layers: [
      { id: "l1", name: "Layer 1", visible: true, locked: false, order: 0, blendMode: "normal" },
      { id: "l2", name: "Layer Efek", visible: true, locked: false, order: 1, blendMode: "overlay" },
    ],
    objects: [
      {
        id: "r1",
        type: "rectangle",
        layerId: "l1",
        x: 10,
        y: 10,
        width: 80,
        height: 80,
        fill: "#1e3a8a",
        fillGradient: grad,
        stroke: "none",
      },
      {
        id: "c1",
        type: "circle",
        layerId: "l2",
        cx: 60,
        cy: 60,
        radius: 30,
        fill: "#ef4444",
        stroke: "#111111",
        strokeWidth: 0.7,
      },
    ],
  };

  assert.equal(collectUniqueGradients(doc.objects).length, 1);
  assert.equal(ALL_BLEND_MODES.length, 6);
  assert.equal(resolveLayerBlendMode("exclusion"), "exclusion");

  const svg = buildCleanSvgString(doc);
  const gradId = getGradientDefId(grad);
  assert.ok(svg.includes(`<linearGradient id="${gradId}"`));
  assert.ok(svg.includes(`fill="url(#${gradId})"`));
  assert.ok(svg.includes('data-layer-id="l2" style="mix-blend-mode:overlay"'));
});

test("v40.0: Pola Diagonal menghasilkan segmen sesuai mode cross, slash, dan backslash", () => {
  const cross = generateDiagonalLineSegments(210, 297, 20, "cross");
  const slash = generateDiagonalLineSegments(210, 297, 20, "slash");
  const backslash = generateDiagonalLineSegments(210, 297, 20, "backslash");

  assert.ok(slash.length > 10);
  assert.equal(slash.length, backslash.length);
  assert.equal(cross.length, slash.length + backslash.length);
});

test("v40.1: Kompas 8 arah cahaya + radial 72% halus & reverseGradientStops", () => {
  assert.equal(GRADIENT_DIRECTIONS.length, 9);
  const dirs = GRADIENT_DIRECTIONS.map((d) => d.id);
  for (const d of ["diag-nw", "linear-up", "diag-135", "linear-left", "radial", "linear-h", "diag-sw", "linear-v", "diag-45"]) {
    assert.ok(dirs.includes(d), `Missing direction: ${d}`);
  }
  const radialSvg = buildGradientSvgMarkup({
    direction: "radial",
    stops: [
      { offset: 0, color: "#fef08a" },
      { offset: 100, color: "#991b1b" },
    ],
  });
  assert.ok(radialSvg.includes('r="72%"'));

  const flipped = reverseGradientStops({
    direction: "diag-45",
    stops: [
      { offset: 0, color: "#14532d" },
      { offset: 60, color: "#84cc16" },
      { offset: 100, color: "#d8f36a" },
    ],
  });
  assert.deepEqual(flipped.stops, [
    { offset: 0, color: "#d8f36a" },
    { offset: 40, color: "#84cc16" },
    { offset: 100, color: "#14532d" },
  ]);
});
