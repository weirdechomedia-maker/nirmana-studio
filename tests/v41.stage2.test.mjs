import test from "node:test";
import assert from "node:assert/strict";

import {
  BRUSH_LIGHTING_MODES,
  BRUSH_TEXTURES,
  buildAirbrushGradientSvgMarkup,
  buildBrushFilterSvgMarkup,
  buildTaperedStrokePath,
  collectUniqueAirbrushGradients,
  collectUniqueBrushFilters,
  computeInvertBlendColor,
  computeInvertIntersectionColor,
  findOrCreateLightingLayer,
  getBrushFilterSpec,
  lightenForCore,
  sampleAirbrushDabs,
} from "/tmp/nirmana-test-dist/lib/stage2BrushLighting.js";
import { buildCleanSvgString } from "/tmp/nirmana-test-dist/lib/exportArtwork.js";

test("v43.0 Stage 2: 5 tekstur kuas & 4 mode pencahayaan terdefinisi lengkap", () => {
  assert.equal(BRUSH_TEXTURES.length, 6);
  assert.deepEqual(
    BRUSH_TEXTURES.map((t) => t.id),
    ["smooth", "charcoal", "spray", "ink", "glow", "invert"],
  );
  assert.equal(BRUSH_LIGHTING_MODES.length, 4);
});

test("v43.0 Stage 2: Tapered Ribbon meruncing & Soft Airbrush dabs terbentuk valid", () => {
  const pts = [
    { x: 10, y: 10 },
    { x: 40, y: 20 },
    { x: 80, y: 15 },
    { x: 120, y: 40 },
  ];
  const ribbon = buildTaperedStrokePath(pts, 6, 0.25);
  assert.ok(ribbon && ribbon.startsWith("M ") && ribbon.endsWith(" Z"));

  const dabs = sampleAirbrushDabs(pts, 6);
  assert.ok(dabs.length >= 10);
  assert.ok(dabs[0].r < dabs[Math.floor(dabs.length / 2)].r, "Ujung airbrush meruncing lebih halus");

  const core = lightenForCore("#1e88e5", 0.85);
  assert.match(core, /^#[0-9a-f]{6}$/);
});

test("v43.0 Stage 2: Filter Charcoal/Ink & Airbrush radialGradient terbentuk valid", () => {
  assert.equal(getBrushFilterSpec("smooth", 0, 0.5), null);
  assert.equal(getBrushFilterSpec("spray", 2, 0.7), null);

  const charcoal = getBrushFilterSpec("charcoal", 0, 0.7);
  assert.ok(charcoal);
  assert.ok(buildBrushFilterSvgMarkup(charcoal).includes("<feDisplacementMap "));

  const abGrads = collectUniqueAirbrushGradients([
    { id: "ab1", type: "brush", points: [{ x: 0, y: 0 }, { x: 20, y: 20 }], stroke: "#0f172a", strokeWidth: 5, texture: "spray", textureIntensity: 0.7 },
  ]);
  assert.equal(abGrads.length, 1);
  assert.ok(buildAirbrushGradientSvgMarkup(abGrads[0]).includes('stop-opacity="0"'));
});

test("v43.0 Stage 2: findOrCreateLightingLayer membuat & memakai ulang layer Screen/Multiply", () => {
  const baseLayers = [{ id: "l1", name: "Layer 1", visible: true, locked: false, order: 0 }];
  let seq = 1;
  const genId = () => `gen-${seq++}`;

  const first = findOrCreateLightingLayer(baseLayers, "highlight", genId);
  assert.equal(first.created, true);
  assert.equal(first.targetLayer.blendMode, "screen");

  const second = findOrCreateLightingLayer(first.layers, "rim", genId);
  assert.equal(second.created, false);
  assert.equal(second.targetLayer.id, first.targetLayer.id);

  const shadow = findOrCreateLightingLayer(second.layers, "shadow", genId);
  assert.equal(shadow.created, true);
  assert.equal(shadow.targetLayer.blendMode, "multiply");
});

test("v43.0 Stage 2: Export SVG merender Optical Bloom 3-lapis & Soft Airbrush", () => {
  const doc = {
    id: "doc-v43",
    version: 1,
    settings: {
      name: "Uji Bloom Airbrush",
      paperSize: "A4",
      orientation: "portrait",
      width: 210,
      height: 297,
      unit: "mm",
      background: "#141518",
      createdAt: "2026-12-02T00:00:00Z",
      updatedAt: "2026-12-02T00:00:00Z",
    },
    layers: [
      { id: "l-light", name: "Pencahayaan (Lighting)", visible: true, locked: false, order: 1, blendMode: "screen" },
    ],
    objects: [
      {
        id: "b1",
        type: "brush",
        layerId: "l-light",
        points: [{ x: 20, y: 20 }, { x: 60, y: 50 }, { x: 100, y: 30 }],
        stroke: "#ffe8a3",
        strokeWidth: 6,
        blur: 3.5,
        texture: "glow",
        textureIntensity: 0.8,
        lightingPreset: "highlight",
        opacity: 0.85,
        blendMode: "normal",
      },
      {
        id: "b2",
        type: "brush",
        layerId: "l-light",
        points: [{ x: 10, y: 80 }, { x: 80, y: 80 }],
        stroke: "#38bdf8",
        strokeWidth: 8,
        texture: "spray",
        textureIntensity: 0.7,
        opacity: 0.6,
        blendMode: "normal",
      },
    ],
  };

  assert.ok(collectUniqueBrushFilters(doc.objects).length >= 2);
  const svg = buildCleanSvgString(doc);
  assert.ok(svg.includes("nirmana-airbrush-38bdf8"));
  assert.ok(svg.includes('data-layer-id="l-light" style="mix-blend-mode:screen"'));
  assert.ok((svg.match(/<path d="M /g) || []).length >= 3, "Optical Bloom merender 3 lapis pita cahaya");
});

test("v43.2: Kuas Inversi kustom warna — Hitam + Hitam di kertas putih menjadi Putih (#ffffff)", () => {
  assert.equal(computeInvertBlendColor("#000000", "#ffffff"), "#ffffff");
  assert.equal(computeInvertIntersectionColor("#000000", "#ffffff", false), "#ffffff");
  // Warna kustom Merah Murni bertemu Merah Murni di kertas putih menjadi Putih
  assert.equal(computeInvertBlendColor("#ff0000", "#ffffff"), "#00ffff");
  assert.equal(computeInvertIntersectionColor("#ff0000", "#ffffff", false), "#ffffff");
  // Warna kustom Biru menghasilkan warna pertemuan kontras valid
  const customMeet = computeInvertIntersectionColor("#1e88e5", "#ffffff", false);
  assert.match(customMeet, /^#[0-9a-f]{6}$/);
  assert.notEqual(customMeet, "#1e88e5");
});
