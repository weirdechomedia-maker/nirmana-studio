import type { NirmanaDocument, DocumentObject } from "../types/document";

const FORMAT = "aispora-nirmana";
const FORMAT_VERSION = 1;
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const MAX_DOCUMENT_SIZE = 10 * 1024 * 1024;
const MAX_MANIFEST_SIZE = 100_000;
const VALID_BLEND_MODES = new Set(["normal", "multiply", "screen", "overlay", "difference", "exclusion"]);
const VALID_GRADIENT_DIRECTIONS = new Set(["linear-h", "linear-left", "linear-v", "linear-up", "diag-45", "diag-135", "diag-nw", "diag-sw", "radial"]);
const VALID_BRUSH_TEXTURES = new Set(["smooth", "charcoal", "spray", "ink", "glow", "invert"]);
const VALID_BRUSH_LIGHTING = new Set(["none", "highlight", "shadow", "rim"]);
const VALID_POINT_SHAPES = new Set([
  "circle",
  "star4",
  "diamond",
  "plus",
  "square",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validateObject(value: unknown): value is DocumentObject {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id) {
    return false;
  }

  if (value.layerId !== undefined && typeof value.layerId !== "string") {
    return false;
  }

  if (value.rotation !== undefined && !isFiniteNumber(value.rotation)) {
    return false;
  }

  if (value.pivotX !== undefined && !isFiniteNumber(value.pivotX)) {
    return false;
  }

  if (value.pivotY !== undefined && !isFiniteNumber(value.pivotY)) {
    return false;
  }

  if (value.fill !== undefined && typeof value.fill !== "string") {
    return false;
  }

  if (value.fillGradient !== undefined && value.fillGradient !== null) {
    if (
      !isRecord(value.fillGradient) ||
      typeof value.fillGradient.direction !== "string" ||
      !VALID_GRADIENT_DIRECTIONS.has(value.fillGradient.direction) ||
      !Array.isArray(value.fillGradient.stops) ||
      value.fillGradient.stops.length < 2 ||
      value.fillGradient.stops.length > 4 ||
      !value.fillGradient.stops.every(
        (stop) =>
          isRecord(stop) &&
          isFiniteNumber(stop.offset) &&
          stop.offset >= 0 &&
          stop.offset <= 100 &&
          typeof stop.color === "string" &&
          (stop.opacity === undefined || (isFiniteNumber(stop.opacity) && stop.opacity >= 0 && stop.opacity <= 1)),
      )
    ) {
      return false;
    }
  }

  if (value.stroke !== undefined && typeof value.stroke !== "string") {
    return false;
  }

  if (
    value.strokeWidth !== undefined &&
    (!isFiniteNumber(value.strokeWidth) || value.strokeWidth < 0)
  ) {
    return false;
  }

  if (
    value.opacity !== undefined &&
    (!isFiniteNumber(value.opacity) || value.opacity < 0 || value.opacity > 1)
  ) {
    return false;
  }

  if (
    value.blendMode !== undefined &&
    (typeof value.blendMode !== "string" || !VALID_BLEND_MODES.has(value.blendMode))
  ) {
    return false;
  }

  switch (value.type) {
    case "point":
      return (
        isFiniteNumber(value.x) &&
        isFiniteNumber(value.y) &&
        (value.size === undefined ||
          (isFiniteNumber(value.size) && value.size > 0)) &&
        (value.shape === undefined ||
          (typeof value.shape === "string" &&
            VALID_POINT_SHAPES.has(value.shape)))
      );

    case "line":
      return (
        isFiniteNumber(value.x1) &&
        isFiniteNumber(value.y1) &&
        isFiniteNumber(value.x2) &&
        isFiniteNumber(value.y2)
      );

    case "rectangle":
      return (
        isFiniteNumber(value.x) &&
        isFiniteNumber(value.y) &&
        isFiniteNumber(value.width) &&
        isFiniteNumber(value.height) &&
        value.width >= 0 &&
        value.height >= 0
      );

    case "circle":
      return (
        isFiniteNumber(value.cx) &&
        isFiniteNumber(value.cy) &&
        isFiniteNumber(value.radius) &&
        value.radius >= 0
      );

    case "arc":
      return (
        isFiniteNumber(value.x1) &&
        isFiniteNumber(value.y1) &&
        isFiniteNumber(value.xm) &&
        isFiniteNumber(value.ym) &&
        isFiniteNumber(value.x2) &&
        isFiniteNumber(value.y2)
      );

    case "polygon":
      return (
        Array.isArray(value.points) &&
        value.points.length >= 3 &&
        value.points.every(
          (pt) => isRecord(pt) && isFiniteNumber(pt.x) && isFiniteNumber(pt.y),
        )
      );

    case "brush":
      return (
        Array.isArray(value.points) &&
        value.points.length >= 1 &&
        value.points.every(
          (pt) => isRecord(pt) && isFiniteNumber(pt.x) && isFiniteNumber(pt.y),
        ) &&
        isFiniteNumber(value.strokeWidth) &&
        value.strokeWidth >= 0 &&
        (value.blur === undefined ||
          (isFiniteNumber(value.blur) && value.blur >= 0)) &&
        (value.texture === undefined ||
          (typeof value.texture === "string" && VALID_BRUSH_TEXTURES.has(value.texture))) &&
        (value.textureIntensity === undefined ||
          (isFiniteNumber(value.textureIntensity) && value.textureIntensity >= 0 && value.textureIntensity <= 1)) &&
        (value.lightingPreset === undefined ||
          (typeof value.lightingPreset === "string" && VALID_BRUSH_LIGHTING.has(value.lightingPreset))) &&
        (value.lineCap === undefined ||
          value.lineCap === "round" ||
          value.lineCap === "butt" ||
          value.lineCap === "square")
      );

    case "text":
      return (
        isFiniteNumber(value.x) &&
        isFiniteNumber(value.y) &&
        typeof value.content === "string" &&
        isFiniteNumber(value.fontSize) &&
        value.fontSize > 0 &&
        typeof value.color === "string"
      );

    default:
      return false;
  }
}

function validateDocument(value: unknown): value is NirmanaDocument {
  if (!isRecord(value) || !isRecord(value.settings)) return false;

  const s = value.settings;

  if (
    typeof value.id !== "string" ||
    !value.id ||
    value.version !== 1 ||
    typeof s.name !== "string" ||
    !["A4", "A3", "CUSTOM"].includes(String(s.paperSize)) ||
    !["portrait", "landscape"].includes(String(s.orientation)) ||
    !isFiniteNumber(s.width) ||
    !isFiniteNumber(s.height) ||
    s.width <= 0 ||
    s.height <= 0 ||
    s.width > 2000 ||
    s.height > 2000 ||
    s.unit !== "mm" ||
    typeof s.background !== "string" ||
    typeof s.createdAt !== "string" ||
    typeof s.updatedAt !== "string" ||
    (s.gridSpacing !== undefined &&
      (!isFiniteNumber(s.gridSpacing) || s.gridSpacing <= 0)) ||
    (s.gridUnit !== undefined && s.gridUnit !== "mm" && s.gridUnit !== "cm") ||
    (s.snapEnabled !== undefined && typeof s.snapEnabled !== "boolean") ||
    !Array.isArray(value.objects) ||
    !Array.isArray(value.layers)
  ) {
    return false;
  }

  const validLayers = value.layers.every(
    (layer) =>
      isRecord(layer) &&
      typeof layer.id === "string" &&
      typeof layer.name === "string" &&
      typeof layer.visible === "boolean" &&
      typeof layer.locked === "boolean" &&
      isFiniteNumber(layer.order) &&
      (layer.blendMode === undefined ||
        (typeof layer.blendMode === "string" && VALID_BLEND_MODES.has(layer.blendMode))),
  );

  return validLayers && value.objects.every(validateObject);
}

export async function createNirmanaFile(doc: NirmanaDocument): Promise<Uint8Array> {
  const { strToU8, zipSync } = await import("fflate");
  const manifest = {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    application: "Nirmana Studio",
    documentVersion: doc.version,
    exportedAt: new Date().toISOString(),
    documentName: doc.settings.name,
  };

  return zipSync(
    {
      "manifest.json": strToU8(JSON.stringify(manifest, null, 2)),
      "document.json": strToU8(JSON.stringify(doc)),
    },
    { level: 6 },
  );
}

export async function readNirmanaFile(buffer: ArrayBuffer): Promise<NirmanaDocument> {
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_FILE_SIZE) {
    throw new Error("Ukuran file tidak valid atau melebihi 20 MB.");
  }

  let files: Record<string, Uint8Array>;
  let oversizedEntry = false;

  const { strFromU8, unzipSync } = await import("fflate");

  try {
    // Guard zip bomb: hanya ekstrak dua entri yang dikenal, dan tolak entri yang
    // ukuran aslinya (menurut header ZIP) melebihi batas SEBELUM dikembangkan di memori.
    files = unzipSync(new Uint8Array(buffer), {
      filter: (file) => {
        let limit: number;
        if (file.name === "manifest.json") limit = MAX_MANIFEST_SIZE;
        else if (file.name === "document.json") limit = MAX_DOCUMENT_SIZE;
        else return false;
        if (file.originalSize > limit) {
          oversizedEntry = true;
          return false;
        }
        return true;
      },
    });
  } catch {
    throw new Error("File bukan arsip ZIP .nirmana yang valid.");
  }

  if (oversizedEntry) {
    throw new Error("Isi dokumen melebihi batas ukuran yang diizinkan.");
  }

  const manifestBytes = files["manifest.json"];
  const documentBytes = files["document.json"];

  if (!manifestBytes || !documentBytes) {
    throw new Error("Arsip tidak memiliki manifest.json atau document.json.");
  }

  // Cek ulang pada ukuran hasil ekstraksi (header ZIP bisa berbohong).
  if (
    manifestBytes.byteLength > MAX_MANIFEST_SIZE ||
    documentBytes.byteLength > MAX_DOCUMENT_SIZE
  ) {
    throw new Error("Isi dokumen melebihi batas ukuran yang diizinkan.");
  }

  try {
    const manifest: unknown = JSON.parse(strFromU8(manifestBytes));
    const document: unknown = JSON.parse(strFromU8(documentBytes));

    if (
      !isRecord(manifest) ||
      manifest.format !== FORMAT ||
      manifest.formatVersion !== FORMAT_VERSION
    ) {
      throw new Error("Format atau versi file tidak didukung.");
    }

    if (!validateDocument(document)) {
      throw new Error("Struktur dokumen tidak valid atau tidak lengkap.");
    }

    return document;
  } catch (error) {
    if (error instanceof Error) throw error;
    throw new Error("Gagal membaca isi dokumen.");
  }
}
