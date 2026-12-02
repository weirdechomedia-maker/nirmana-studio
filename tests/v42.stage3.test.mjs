import test from "node:test";
import assert from "node:assert/strict";

import {
  AUTO_SHADING_MODES,
  AUTO_SHADING_OVERLAY_LAYER,
  DYNAMIC_DEFORM_MODES,
  LIGHT_DIRECTION_PRESETS,
  applyDynamicPatternDeformation,
  computeAuto3DShading,
  shadeHex,
  tintHex,
} from "/tmp/nirmana-test-dist/lib/stage3SpecialEffects.js";

test("v43.1 Stage 3: 8 arah cahaya & 6 mode Deformasi Dinamis lengkap", () => {
  assert.equal(AUTO_SHADING_MODES.length, 3);
  assert.equal(LIGHT_DIRECTION_PRESETS.length, 8);
  assert.equal(DYNAMIC_DEFORM_MODES.length, 6);
  assert.notEqual(tintHex("#e53935", 0.4), "#e53935");
  assert.notEqual(shadeHex("#e53935", 0.4), "#e53935");
});

test("v43.1 Stage 3: Auto-Shading NON-DESTRUKTIF menjaga gradien asli tetap cerah + arah panah → tepat di kanan", () => {
  const originalGrad = {
    direction: "diag-45",
    stops: [
      { offset: 0, color: "#06b6d4" },
      { offset: 100, color: "#ec4899" },
    ],
  };
  const layers = [{ id: "l1", name: "Layer 1", visible: true, locked: false, order: 0 }];
  const objects = [
    { id: "r1", type: "rectangle", layerId: "l1", x: 20, y: 20, width: 60, height: 60, fill: "#06b6d4", fillGradient: originalGrad, stroke: "#111111" },
    { id: "r-empty", type: "rectangle", layerId: "l1", x: 90, y: 20, width: 40, height: 40, fill: "none", stroke: "#111111" },
  ];
  let seq = 1;
  const first = computeAuto3DShading(objects, layers, new Set(["r1", "r-empty"]), {
    lightDirId: "e", // → bayangan di kanan
    mode: "both",
    intensity: 0.6,
    shadowDistanceMm: 4,
    genId: () => `s-${seq++}`,
  });

  // Gradien warna asli r1 TIDAK BOLEH tertimpa atau jadi kusam!
  const mainRect = first.objects.find((o) => o.id === "r1");
  assert.deepEqual(mainRect.fillGradient, originalGrad);

  // Overlay pencahayaan 3D non-destruktif berada di layer overlay tersendiri dengan stop tengah transparan (opacity 0)
  const overlayLayer = first.layers.find((l) => l.name === AUTO_SHADING_OVERLAY_LAYER);
  assert.ok(overlayLayer && overlayLayer.blendMode === "overlay");
  const overlayObj = first.objects.find((o) => o.layerId === overlayLayer.id);
  assert.equal(overlayObj.fillGradient.direction, "linear-h");
  assert.equal(overlayObj.fillGradient.stops[1].opacity, 0);

  // Bayangan arah → bergeser ke kanan
  const shadowRect = first.objects.find((o) => o.fill === "#1e1b4b");
  assert.ok(shadowRect && shadowRect.x > 20);

  // Klik ulang dengan arah ← ("w") mengganti overlay & shadow lama tanpa menumpuk!
  const allIds = new Set(first.objects.map((o) => o.id));
  const second = computeAuto3DShading(first.objects, first.layers, allIds, {
    lightDirId: "w",
    mode: "both",
    intensity: 0.6,
    shadowDistanceMm: 4,
    genId: () => `s2-${seq++}`,
  });
  const shadowsAfter = second.objects.filter((o) => o.fill === "#1e1b4b");
  assert.equal(shadowsAfter.length, 1);
  assert.ok(shadowsAfter[0].x < 20);
});

test("v43.1 Stage 3: Deformasi Dinamis melengkungkan kotak DAN garis lurus menjadi kurva halus", () => {
  const objects = [
    { id: "r1", type: "rectangle", layerId: "l1", x: 40, y: 40, width: 80, height: 80, fill: "#84cc16", stroke: "#111111" },
    { id: "ln1", type: "line", layerId: "l1", x1: 10, y1: 10, x2: 10, y2: 200, stroke: "#111111", strokeWidth: 0.8 },
  ];

  for (const mode of ["wave-h", "wave-v", "ripple", "bulge", "pinch", "swirl"]) {
    const deformed = applyDynamicPatternDeformation(objects, new Set(["r1", "ln1"]), {
      mode,
      strength: 0.65,
      frequency: 2,
      canvasWidth: 210,
      canvasHeight: 297,
    });
    const poly = deformed.find((o) => o.id === "r1");
    const curvedLine = deformed.find((o) => o.id === "ln1");
    assert.equal(poly.type, "polygon");
    assert.ok(poly.points.length >= 20);
    assert.equal(curvedLine.type, "brush");
    assert.equal(curvedLine.points.length, 17);
  }
});
