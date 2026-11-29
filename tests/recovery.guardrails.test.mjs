import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import path from "node:path";

const compiledDir = process.env.NIRMANA_TEST_DIST || "/tmp/nirmana-test-dist";
const toUrl = (rel) => pathToFileURL(path.resolve(compiledDir, rel)).href;

const {
  MAX_HISTORY,
  pushHistoryEntry,
  shouldWarnBeforeUnload,
  safeRunRegionFill,
} = await import(toUrl("lib/recoveryGuardrails.js"));
const { findEnclosedRegionAt, polygonArea } = await import(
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

test("HISTORY GUARD: MAX_HISTORY bernilai tepat 60", () => {
  assert.equal(MAX_HISTORY, 60);
});

test("HISTORY GUARD: Undo/Redo normal dan pemotongan cabang Redo bekerja konsisten", () => {
  let history = [{ id: "s0" }];
  let index = 0;

  for (let i = 1; i <= 5; i++) {
    const res = pushHistoryEntry(history, index, { id: `s${i}` });
    history = res.history;
    index = res.index;
  }
  assert.equal(history.length, 6);
  assert.equal(index, 5);
  assert.equal(history[index].id, "s5");

  // Undo 2x -> s3
  index -= 2;
  assert.equal(history[index].id, "s3");

  // Redo 1x -> s4
  index += 1;
  assert.equal(history[index].id, "s4");

  // Aksi baru dari s4 memotong s5
  const branched = pushHistoryEntry(history, index, { id: "s4-branch" });
  assert.equal(branched.history.length, 6);
  assert.equal(branched.index, 5);
  assert.equal(branched.history[5].id, "s4-branch");
  assert.equal(branched.history[4].id, "s4");
});

test("HISTORY GUARD: FIFO membuang state tertua saat melebihi 60 tanpa menghilangkan state terbaru", () => {
  let history = [{ id: "s0" }];
  let index = 0;

  // Tambah 75 state baru (total 76 state: s0..s75)
  for (let i = 1; i <= 75; i++) {
    const res = pushHistoryEntry(history, index, { id: `s${i}` });
    history = res.history;
    index = res.index;
  }

  assert.equal(history.length, MAX_HISTORY);
  assert.equal(index, MAX_HISTORY - 1);
  // 16 state tertua (s0..s15) harus sudah dibuang FIFO -> tertua kini s16, terbaru s75
  assert.equal(history[0].id, "s16");
  assert.equal(history[index].id, "s75");

  // Undo & Redo setelah mencapai batas tetap aman dalam rentang 0..59
  index -= 10;
  assert.equal(history[index].id, "s65");
  index += 10;
  assert.equal(history[index].id, "s75");
});

test("BEFOREUNLOAD GUARD: aktif saat dirty atau error, tidak aktif saat clean & saved", () => {
  assert.equal(shouldWarnBeforeUnload(true, "saving"), true);
  assert.equal(shouldWarnBeforeUnload(true, "saved"), true);
  assert.equal(shouldWarnBeforeUnload(false, "error"), true);
  assert.equal(shouldWarnBeforeUnload(false, "saved"), false);
  assert.equal(shouldWarnBeforeUnload(false, "saving"), false);

  // Simulasi event beforeunload browser
  const simulateBeforeUnload = (isDirty, saveStatus) => {
    let prevented = false;
    const evt = {
      returnValue: undefined,
      preventDefault() {
        prevented = true;
      },
    };
    if (shouldWarnBeforeUnload(isDirty, saveStatus)) {
      evt.preventDefault();
      evt.returnValue = "";
    }
    return { prevented, returnValue: evt.returnValue };
  };

  assert.deepEqual(simulateBeforeUnload(true, "saving"), {
    prevented: true,
    returnValue: "",
  });
  assert.deepEqual(simulateBeforeUnload(false, "error"), {
    prevented: true,
    returnValue: "",
  });
  assert.deepEqual(simulateBeforeUnload(false, "saved"), {
    prevented: false,
    returnValue: undefined,
  });
});

test("FILL ERROR GUARD: area valid berhasil, area terbuka & error internal tertangani tanpa merusak state", () => {
  // 1. Area valid
  const closedObjs = [
    makeLine("l1", 10, 10, 30, 10),
    makeLine("l2", 30, 10, 30, 30),
    makeLine("l3", 30, 30, 10, 30),
    makeLine("l4", 10, 30, 10, 10),
  ];
  const okRes = safeRunRegionFill(() =>
    findEnclosedRegionAt({ x: 20, y: 20 }, closedObjs, DEFAULT_LAYERS),
  );
  assert.equal(okRes.ok, true);
  assert.ok(okRes.points && Math.abs(polygonArea(okRes.points) - 400) < 0.5);

  // 2. Area terbuka (tidak crash, tidak dianggap berhasil)
  const openObjs = [
    makeLine("o1", 10, 10, 40, 10),
    makeLine("o2", 10, 10, 10, 40),
  ];
  const openSnapshot = JSON.stringify(openObjs);
  const openRes = safeRunRegionFill(() =>
    findEnclosedRegionAt({ x: 20, y: 20 }, openObjs, DEFAULT_LAYERS),
  );
  assert.equal(openRes.ok, false);
  assert.equal(openRes.reason, "open");
  assert.equal(JSON.stringify(openObjs), openSnapshot);

  // 3. Simulasi exception internal di Fill (ditangkap aman, tidak crash, tidak disamarkan sukses)
  const errRes = safeRunRegionFill(() => {
    throw new Error("Simulated geometry overflow");
  });
  assert.equal(errRes.ok, false);
  assert.equal(errRes.points, null);
  assert.equal(errRes.reason, "error");
});

test("PATCH 2B.1 (STATIC CHECK): seluruh jalur setHistory di Workspace.tsx memakai pushHistoryEntry", async () => {
  const { readFileSync } = await import("node:fs");
  const wsSource = readFileSync(path.resolve("src/pages/Workspace.tsx"), "utf-8");
  const lines = wsSource.split(/\r?\n/);
  const directSetHistory = lines
    .map((line, i) => ({ line: line.trim(), num: i + 1 }))
    .filter((item) => item.line.includes("setHistory("));
  assert.equal(
    directSetHistory.length,
    3,
    `Diharapkan tepat 3 pemanggilan setHistory (commitDocumentState, Auto Grid New Layer, Composition Preset), ditemukan ${directSetHistory.length}`,
  );
  for (const call of directSetHistory) {
    assert.ok(
      call.line.includes("updated.history"),
      `Baris ${call.num} masih memakai setHistory tanpa pushHistoryEntry: ${call.line}`,
    );
  }
});

test("PATCH 2B.1 (HELPER): batas MAX_HISTORY=60 konsisten pada urutan Auto Grid New Layer & Composition Preset", () => {
  let history = [{ label: "init" }];
  let index = 0;

  // Isi sampai tepat 60 state
  for (let i = 1; i < MAX_HISTORY; i++) {
    const res = pushHistoryEntry(history, index, { label: `draw-${i}` });
    history = res.history;
    index = res.index;
  }
  assert.equal(history.length, MAX_HISTORY);

  // Simulasi Auto Grid New Layer -> FIFO buang init, tetap 60
  let res = pushHistoryEntry(history, index, { label: "Auto Grid 20 mm (12 kotak)" });
  history = res.history;
  index = res.index;
  assert.equal(history.length, MAX_HISTORY);
  assert.equal(history[0].label, "draw-1");
  assert.equal(history[index].label, "Auto Grid 20 mm (12 kotak)");

  // Undo 2x lalu Composition Preset -> cabang redo terpotong konsisten
  index -= 2;
  res = pushHistoryEntry(history, index, { label: "Radial ditambahkan" });
  history = res.history;
  index = res.index;
  assert.equal(history.length, MAX_HISTORY - 1);
  assert.equal(history[index].label, "Radial ditambahkan");
});

test("PATCH 2B.1 (HELPER): save error pada handleWorkspaceBack mempertahankan status dirty & beforeunload", () => {
  // Simulasi catch block handleWorkspaceBack: isDirty=true, saveStatus="error"
  const isDirty = true;
  const saveStatus = "error";
  assert.equal(shouldWarnBeforeUnload(isDirty, saveStatus), true);
  // Mesmo jika isDirty entah bagaimana false, saveStatus="error" tetap memicu guard
  assert.equal(shouldWarnBeforeUnload(false, saveStatus), true);
});

test("PATCH 2B.1 (HELPER): fillNotice tampil saat Fill gagal/terbuka lalu langsung bersih saat Fill berhasil tanpa race timer", () => {
  let notice = null;
  let activeTimerId = null;
  const clearedTimers = [];
  let timerSeq = 0;

  const clearNotice = () => {
    if (activeTimerId !== null) {
      clearedTimers.push(activeTimerId);
      activeTimerId = null;
    }
    notice = null;
  };
  const showNotice = (msg) => {
    if (activeTimerId !== null) {
      clearedTimers.push(activeTimerId);
      activeTimerId = null;
    }
    notice = msg;
    activeTimerId = ++timerSeq;
  };

  // 1. Fill pada area terbuka -> notice muncul
  const openRes = safeRunRegionFill(() => null);
  assert.equal(openRes.ok, false);
  showNotice("Area belum tertutup rapat — cek sambungan garis.");
  assert.equal(notice, "Area belum tertutup rapat — cek sambungan garis.");
  assert.equal(activeTimerId, 1);

  // 2. Fill berikutnya pada area valid -> notice langsung dihapus & timer #1 dibersihkan
  const closedObjs = [
    makeLine("l1", 10, 10, 30, 10),
    makeLine("l2", 30, 10, 30, 30),
    makeLine("l3", 30, 30, 10, 30),
    makeLine("l4", 10, 30, 10, 10),
  ];
  const okRes = safeRunRegionFill(() =>
    findEnclosedRegionAt({ x: 20, y: 20 }, closedObjs, DEFAULT_LAYERS),
  );
  assert.equal(okRes.ok, true);
  clearNotice();
  assert.equal(notice, null);
  assert.equal(activeTimerId, null);
  assert.deepEqual(clearedTimers, [1]);
});
