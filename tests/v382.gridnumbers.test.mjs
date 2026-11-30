import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import path from "node:path";

const compiledDir = process.env.NIRMANA_TEST_DIST || "/tmp/nirmana-test-dist";
const toUrl = (rel) => pathToFileURL(path.resolve(compiledDir, rel)).href;

const { formatSymmetryDigit, computeGridNumberLabels } = await import(
  toUrl("lib/gridNumbers.js")
);

test("GRID NUMBERS: urutan simetri 19 kotak menghasilkan tepat 1234567890987654321", () => {
  const seq = Array.from({ length: 19 }, (_, i) => formatSymmetryDigit(i, 19)).join("");
  assert.equal(seq, "1234567890987654321");
});

test("GRID NUMBERS: peta diagonal (/) menyamakan angka sepanjang garis diagonal r+c", () => {
  const res = computeGridNumberLabels(190, 190, 10, "symmetry", "diag-slash");
  assert.equal(res.cols, 19);
  assert.equal(res.rows, 19);
  assert.equal(res.fellBackToAxes, false);

  const byKey = new Map(res.labels.map((l) => [l.key, l.text]));
  // Baris 0 kolom 3 (r+c=3) harus sama dengan baris 3 kolom 0 (r+c=3)
  assert.equal(byKey.get("cell-0-3"), byKey.get("cell-3-0"));
  // Baris 0 kolom 9 (r+c=9 -> step 10 -> "0") harus sama dengan baris 5 kolom 4 (r+c=9)
  assert.equal(byKey.get("cell-0-9"), "0");
  assert.equal(byKey.get("cell-5-4"), "0");
});

test("GRID NUMBERS: guardrail fallback ke sumbu tepi jika sel melebihi batas 2500", () => {
  const res = computeGridNumberLabels(600, 600, 10, "symmetry", "pyramid");
  assert.equal(res.cols, 60);
  assert.equal(res.rows, 60);
  assert.equal(res.fellBackToAxes, true);
  assert.equal(res.labels.length, 60 + 59);
});
