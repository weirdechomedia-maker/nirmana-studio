import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import path from "node:path";

const compiledDir = process.env.NIRMANA_TEST_DIST || "/tmp/nirmana-test-dist";
const toUrl = (rel) => pathToFileURL(path.resolve(compiledDir, rel)).href;

const { detectPreferredLanguage } = await import(toUrl("lib/langDetect.js"));
const { validateGallerySubmission, MAX_GALLERY_IMAGE_CHARS } = await import(
  toUrl("lib/galleryValidation.js")
);

test("I18N: deteksi bahasa otomatis berdasarkan navigator.languages & preferensi tersimpan", () => {
  assert.equal(detectPreferredLanguage(null, ["en-US", "en"]), "en");
  assert.equal(detectPreferredLanguage(null, ["ja-JP"]), "en");
  assert.equal(detectPreferredLanguage(null, ["de-DE", "en"]), "en");
  assert.equal(detectPreferredLanguage(null, ["id-ID", "en-US"]), "id");
  assert.equal(detectPreferredLanguage(null, ["ms-MY"]), "id");
  assert.equal(detectPreferredLanguage("en", ["id-ID"]), "en");
  assert.equal(detectPreferredLanguage("id", ["en-US"]), "id");
  assert.equal(detectPreferredLanguage(null, []), "id");
});

test("GALLERY VALIDATION: menerima kiriman valid dan membersihkan spasi", () => {
  const res = validateGallerySubmission({
    title: "  Gelombang   Op-Art 3D  ",
    authorName: "  Bima  ",
    category: "OP-ART",
    technique: "Auto Grid 15mm + Shadow 3D",
    imageData: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/",
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.title, "Gelombang Op-Art 3D");
    assert.equal(res.data.authorName, "Bima");
    assert.equal(res.data.category, "op-art");
  }
});

test("GALLERY VALIDATION: menolak kategori tidak valid, format bukan gambar, atau ukuran berlebih", () => {
  const badCat = validateGallerySubmission({
    title: "Karya Uji",
    authorName: "Tester",
    category: "random-spam",
    technique: "",
    imageData: "data:image/png;base64,iVBORw0KGgo=",
  });
  assert.equal(badCat.ok, false);

  const badMime = validateGallerySubmission({
    title: "Karya Uji",
    authorName: "Tester",
    category: "garis",
    technique: "",
    imageData: "data:text/html;base64,PHNjcmlwdD4=",
  });
  assert.equal(badMime.ok, false);

  const tooBig = validateGallerySubmission({
    title: "Karya Uji",
    authorName: "Tester",
    category: "warna",
    technique: "",
    imageData: "data:image/jpeg;base64," + "A".repeat(MAX_GALLERY_IMAGE_CHARS),
  });
  assert.equal(tooBig.ok, false);
});
