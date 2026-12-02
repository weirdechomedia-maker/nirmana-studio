import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("v44.0 i18n: Workspace.tsx dan ColorPalettePanel.tsx memakai useLang() & cakupan pick() lengkap", () => {
  const ws = fs.readFileSync("src/pages/Workspace.tsx", "utf8");
  const cp = fs.readFileSync("src/components/ColorPalettePanel.tsx", "utf8");

  assert.ok(ws.includes("useLang"), "Workspace.tsx harus mengimpor useLang");
  assert.ok(ws.includes("toggleLang"), "Workspace.tsx menyediakan tombol ganti bahasa ID/EN");
  assert.ok((ws.match(/pick\(/g) || []).length >= 60, "Cakupan pick() di Workspace.tsx minimal 60 label");

  assert.ok(cp.includes("useLang"), "ColorPalettePanel.tsx harus mengimpor useLang");
  assert.ok((cp.match(/pick\(/g) || []).length >= 20, "Cakupan pick() di ColorPalettePanel.tsx minimal 20 label");
});
