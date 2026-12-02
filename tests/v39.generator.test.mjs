import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import path from "node:path";

const compiledDir = process.env.NIRMANA_TEST_DIST || "/tmp/nirmana-test-dist";
const toUrl = (rel) => pathToFileURL(path.resolve(compiledDir, rel)).href;

const {
  GENERATOR_STYLES,
  buildElevenStepScale,
  parsePromptToRecipe,
  generateNirmanaArtwork,
} = await import(toUrl("lib/nirmanaGenerator.js"));

test("NIRMANA GENERATOR: 11 skala warna menghasilkan tepat 11 hex valid", () => {
  const colorScale = buildElevenStepScale("#ef4444", false);
  const monoScale = buildElevenStepScale("#18181b", true);
  assert.equal(colorScale.length, 11);
  assert.equal(monoScale.length, 11);
  for (const hex of [...colorScale, ...monoScale]) {
    assert.match(hex, /^#[0-9a-f]{6}$/);
  }
});

test("NIRMANA GENERATOR: parser prompt lokal memahami bahasa Indonesia & Inggris", () => {
  const r1 = parsePromptToRecipe("Buatkan nirmana gradasi merah pola wajik padat");
  assert.equal(r1.style, "diamond-gradient");
  assert.equal(r1.baseColor, "#ef4444");
  assert.equal(r1.monochrome, false);
  assert.equal(r1.density, "high");

  const r2 = parsePromptToRecipe("Blue optical illusion wave with stars, simple");
  assert.equal(r2.style, "illusion-wave");
  assert.equal(r2.baseColor, "#3b82f6");
  assert.equal(r2.density, "low");

  const r3 = parsePromptToRecipe("Relief 3D hitam putih tanpa bayangan");
  assert.equal(r3.style, "opart-relief");
  assert.equal(r3.monochrome, true);
  assert.equal(r3.withShadows, false);
});

test("NIRMANA GENERATOR: keenam gaya menghasilkan objek vektor siap edit tanpa NaN", () => {
  let seq = 0;
  const genId = () => `gen-${++seq}`;
  for (const s of GENERATOR_STYLES) {
    const objs = generateNirmanaArtwork(
      {
        style: s.id,
        baseColor: "#3b82f6",
        monochrome: s.id === "opart-relief",
        density: "medium",
        withShadows: true,
        seed: 42,
      },
      210,
      297,
      "layer-1",
      genId,
    );
    assert.ok(objs.length >= 15, `Gaya ${s.id} harus menghasilkan >= 15 objek, didapat ${objs.length}`);
    for (const o of objs) {
      assert.equal(o.layerId, "layer-1");
      assert.ok(typeof o.id === "string" && o.id.length > 0);
    }
  }
});
