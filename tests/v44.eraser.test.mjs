import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import {
  applyManualVectorEraser,
  applyObjectEraser,
  isBaseGridLayer,
} from "/tmp/nirmana-test-dist/lib/smartEraser.js";

const BASE_LAYERS = [
  { id: "layer-1", name: "Layer 1", visible: true, locked: false, order: 0 },
  { id: "grid-1", name: "Auto Grid Kotak 10 mm", visible: true, locked: false, order: 1 },
  { id: "locked-1", name: "Locked Layer", visible: true, locked: true, order: 2 },
];

test("v44.1 Eraser: isBaseGridLayer mendeteksi layer Auto Grid secara akurat", () => {
  assert.equal(isBaseGridLayer(BASE_LAYERS[0]), false);
  assert.equal(isBaseGridLayer(BASE_LAYERS[1]), true);
  assert.equal(isBaseGridLayer(undefined), false);
});

test("v44.1 Eraser Manual (protectBaseGrid=true): hapus fill & kuas tanpa membuat cat putih & tanpa merusak garis/grid", () => {
  let seq = 0;
  const genId = () => `split-${++seq}`;
  const objects = [
    // Garis pembatas Op-Art (harus tetap utuh agar Fill tetap bekerja!)
    { id: "line-1", type: "line", layerId: "layer-1", x1: 0, y1: 10, x2: 50, y2: 10, stroke: "#111", strokeWidth: 0.6 },
    // Hasil Fill (polygon tanpa stroke) — harus terhapus bersih
    {
      id: "fill-1",
      type: "polygon",
      layerId: "layer-1",
      points: [
        { x: 10, y: 10 },
        { x: 30, y: 10 },
        { x: 30, y: 30 },
        { x: 10, y: 30 },
      ],
      fill: "#1e3a8a",
      stroke: "none",
      strokeWidth: 0,
    },
    // Sel Auto Grid terisi warna — hanya warna isinya yang dihapus, sel grid tetap utuh!
    {
      id: "grid-cell-1",
      type: "rectangle",
      layerId: "grid-1",
      x: 10,
      y: 10,
      width: 10,
      height: 10,
      fill: "#ef4444",
      stroke: "#cbd5e1",
      strokeWidth: 0.25,
    },
    // Goresan kuas — harus terbelah/terhapus di area sapuan
    {
      id: "brush-1",
      type: "brush",
      layerId: "layer-1",
      points: [
        { x: 0, y: 20 },
        { x: 20, y: 20 },
        { x: 40, y: 20 },
      ],
      stroke: "#000000",
      strokeWidth: 2,
    },
  ];

  const res = applyManualVectorEraser({
    objects,
    layers: BASE_LAYERS,
    eraserPaths: [[{ x: 18, y: 20 }, { x: 22, y: 20 }]],
    eraserSize: 6,
    protectBaseGrid: true,
    generateId: genId,
  });

  assert.equal(res.changed, true);
  // 1. Garis struktur tetap utuh
  assert.ok(res.objects.some((o) => o.id === "line-1"), "Garis pembatas harus dilindungi");
  // 2. Fill polygon terhapus bersih
  assert.ok(!res.objects.some((o) => o.id === "fill-1"), "Polygon fill harus terhapus");
  // 3. Sel Auto Grid tetap ada, tapi fill-nya jadi "none" (bisa di-Fill lagi!)
  const gridCell = res.objects.find((o) => o.id === "grid-cell-1");
  assert.ok(gridCell, "Sel Auto Grid tidak boleh terhapus");
  assert.equal(gridCell.fill, "none");
  assert.equal(gridCell.fillGradient, null);
  // 4. Kuas terbelah menjadi 2 bagian (kiri & kanan), bukan ditutupi brush putih!
  const brushes = res.objects.filter((o) => o.type === "brush");
  assert.equal(brushes.length, 2, "Goresan kuas harus terbelah bersih di area sapuan");
  assert.ok(
    brushes.every((b) => b.stroke === "#000000"),
    "Eraser tidak boleh menambahkan goresan cat putih palsu di atas kanvas",
  );
});

test("v44.1 Eraser Manual (protectBaseGrid=false): dapat menghapus garis & sel Auto Grid bila perlindungan dimatikan", () => {
  const objects = [
    { id: "line-1", type: "line", layerId: "layer-1", x1: 0, y1: 20, x2: 40, y2: 20, stroke: "#111", strokeWidth: 0.6 },
    { id: "grid-cell-1", type: "rectangle", layerId: "grid-1", x: 10, y: 10, width: 20, height: 20, fill: "none", stroke: "#cbd5e1", strokeWidth: 0.25 },
  ];
  const res = applyManualVectorEraser({
    objects,
    layers: BASE_LAYERS,
    eraserPaths: [[{ x: 18, y: 20 }, { x: 22, y: 20 }]],
    eraserSize: 6,
    protectBaseGrid: false,
    generateId: () => "unused",
  });
  assert.equal(res.changed, true);
  assert.equal(res.objects.length, 0);
});

test("v44.1 Eraser 1 Objek: melindungi sel Auto Grid (bersihkan isi dulu, tidak menghapus struktur sel)", () => {
  const filledCell = {
    id: "grid-cell-1",
    type: "rectangle",
    layerId: "grid-1",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    fill: "#2563eb",
    stroke: "#cbd5e1",
    strokeWidth: 0.25,
  };

  // Ketukan 1 pada sel Auto Grid berwarna -> hanya bersihkan warna
  const r1 = applyObjectEraser({
    objects: [filledCell],
    layers: BASE_LAYERS,
    targetId: "grid-cell-1",
    protectBaseGrid: true,
  });
  assert.equal(r1.action, "cleared-fill");
  assert.equal(r1.changed, true);
  assert.equal(r1.objects.length, 1);
  assert.equal(r1.objects[0].fill, "none");

  // Ketukan 2 pada sel Auto Grid kosong -> dilindungi, tidak terhapus
  const r2 = applyObjectEraser({
    objects: r1.objects,
    layers: BASE_LAYERS,
    targetId: "grid-cell-1",
    protectBaseGrid: true,
  });
  assert.equal(r2.action, "protected-grid");
  assert.equal(r2.changed, false);
  assert.equal(r2.objects.length, 1);

  // Jika protectBaseGrid = false -> boleh dihapus
  const r3 = applyObjectEraser({
    objects: r1.objects,
    layers: BASE_LAYERS,
    targetId: "grid-cell-1",
    protectBaseGrid: false,
  });
  assert.equal(r3.action, "deleted");
  assert.equal(r3.changed, true);
  assert.equal(r3.objects.length, 0);
});

test("v44.1 Guardrail: Workspace.tsx memakai smartEraser & tetap tepat 3 setHistory(", () => {
  const ws = fs.readFileSync("src/pages/Workspace.tsx", "utf8");
  assert.ok(ws.includes("applyManualVectorEraser"), "Workspace.tsx harus memakai applyManualVectorEraser");
  assert.ok(ws.includes("applyObjectEraser"), "Workspace.tsx harus memakai applyObjectEraser");
  assert.ok(ws.includes("eraserProtectBaseGrid"), "Workspace.tsx harus menyediakan toggle eraserProtectBaseGrid");
  const setHistoryCount = (ws.match(/setHistory\(/g) || []).length;
  assert.equal(setHistoryCount, 3, `setHistory( harus tepat 3, ditemukan ${setHistoryCount}`);
});
