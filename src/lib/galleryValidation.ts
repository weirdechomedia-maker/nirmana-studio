import type { NirmanaDocument } from "../types/document";
import { getPointShapePath, getSmoothBrushPath } from "./pointShapes.js";

export const GALLERY_CATEGORIES = [
  "op-art",
  "garis",
  "bidang",
  "titik",
  "warna",
  "simetri",
  "radial",
] as const;

export type GalleryCategory = (typeof GALLERY_CATEGORIES)[number];

export const MAX_GALLERY_IMAGE_CHARS = 320_000;

export interface GalleryArtwork {
  id: string;
  title: string;
  author_name: string;
  category: GalleryCategory;
  technique: string;
  image_data: string;
  status: "pending" | "approved" | "rejected";
  likes: number;
  curator_note?: string;
  created_at: string;
  reviewed_at?: string | null;
}

export interface GallerySubmissionInput {
  title: string;
  authorName: string;
  category: string;
  technique: string;
  imageData: string;
}

export interface ValidatedGallerySubmission {
  title: string;
  authorName: string;
  category: GalleryCategory;
  technique: string;
  imageData: string;
}

const DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function validateGallerySubmission(
  raw: Partial<GallerySubmissionInput> | null | undefined,
): { ok: true; data: ValidatedGallerySubmission } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "Data kiriman tidak valid." };
  }

  const title = typeof raw.title === "string" ? raw.title.trim().replace(/\s+/g, " ") : "";
  const authorName = typeof raw.authorName === "string" ? raw.authorName.trim().replace(/\s+/g, " ") : "";
  const category = typeof raw.category === "string" ? raw.category.trim().toLowerCase() : "";
  const technique = typeof raw.technique === "string" ? raw.technique.trim().replace(/\s+/g, " ") : "";
  const imageData = typeof raw.imageData === "string" ? raw.imageData.trim() : "";

  if (title.length < 2 || title.length > 80) {
    return { ok: false, error: "Judul karya harus 2–80 karakter." };
  }
  if (authorName.length < 2 || authorName.length > 40) {
    return { ok: false, error: "Nama kreator harus 2–40 karakter." };
  }
  if (!GALLERY_CATEGORIES.includes(category as GalleryCategory)) {
    return { ok: false, error: "Kategori karya tidak valid." };
  }
  if (technique.length > 160) {
    return { ok: false, error: "Catatan teknik maksimal 160 karakter." };
  }
  if (!imageData || imageData.length > MAX_GALLERY_IMAGE_CHARS) {
    return { ok: false, error: "Gambar kosong atau terlalu besar (maks ~240 KB setelah kompresi)." };
  }
  if (!DATA_URL_RE.test(imageData)) {
    return { ok: false, error: "Format gambar harus JPG, PNG, atau WebP." };
  }

  return {
    ok: true,
    data: {
      title,
      authorName,
      category: category as GalleryCategory,
      technique,
      imageData,
    },
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildArcPath(
  p1: { x: number; y: number },
  pm: { x: number; y: number },
  p2: { x: number; y: number },
): string | null {
  const d = 2 * (p1.x * (pm.y - p2.y) + pm.x * (p2.y - p1.y) + p2.x * (p1.y - pm.y));
  if (Math.abs(d) < 1e-6) return null;
  const p1Sq = p1.x * p1.x + p1.y * p1.y;
  const pmSq = pm.x * pm.x + pm.y * pm.y;
  const p2Sq = p2.x * p2.x + p2.y * p2.y;
  const cx = (p1Sq * (pm.y - p2.y) + pmSq * (p2.y - p1.y) + p2Sq * (p1.y - pm.y)) / d;
  const cy = (p1Sq * (p2.x - pm.x) + pmSq * (p1.x - p2.x) + p2Sq * (pm.x - p1.x)) / d;
  const r = Math.hypot(p1.x - cx, p1.y - cy);
  if (!Number.isFinite(r) || r < 1e-6) return null;
  const a1 = Math.atan2(p1.y - cy, p1.x - cx);
  const am = Math.atan2(pm.y - cy, pm.x - cx);
  const a2 = Math.atan2(p2.y - cy, p2.x - cx);
  const pos = (a: number) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const sweepCw = pos(a2 - a1);
  const midCw = pos(am - a1);
  const sweepFlag = midCw <= sweepCw ? 1 : 0;
  const span = sweepFlag === 1 ? sweepCw : pos(a1 - a2);
  const largeArcFlag = span > Math.PI ? 1 : 0;
  return `M ${p1.x} ${p1.y} A ${r} ${r} 0 ${largeArcFlag} ${sweepFlag} ${p2.x} ${p2.y}`;
}

/**
 * Mengonversi dokumen Nirmana menjadi gambar JPEG terkompresi (maks 800px)
 * agar siap dikirim ke Galeri Komunitas dengan 1 ketuk.
 */
export async function renderProjectToGalleryDataUrl(
  project: NirmanaDocument,
  maxDim = 800,
): Promise<string> {
  const { width, height, background } = project.settings;
  const visibleIds = new Set(project.layers.filter((l) => l.visible).map((l) => l.id));
  const items = project.objects
    .filter((o) => visibleIds.has(o.layerId ?? ""))
    .sort((a, b) => {
      const ao = project.layers.find((l) => l.id === a.layerId)?.order ?? 0;
      const bo = project.layers.find((l) => l.id === b.layerId)?.order ?? 0;
      return ao - bo;
    });

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width * 4}" height="${height * 4}">`,
    `<rect width="${width}" height="${height}" fill="${escapeXml(background || "#ffffff")}"/>`,
  ];

  for (const obj of items) {
    const rot = typeof obj.rotation === "number" && Number.isFinite(obj.rotation) ? obj.rotation : 0;
    const px = typeof obj.pivotX === "number" && Number.isFinite(obj.pivotX) ? obj.pivotX : 0;
    const py = typeof obj.pivotY === "number" && Number.isFinite(obj.pivotY) ? obj.pivotY : 0;
    const tr = rot !== 0 ? ` transform="rotate(${rot} ${px} ${py})"` : "";
    const op = obj.opacity ?? 1;

    if (obj.type === "point") {
      const fill = obj.fill && obj.fill !== "none" ? obj.fill : "#202820";
      const size = obj.size ?? 1.5;
      const shapePath = getPointShapePath(obj.x, obj.y, size, obj.shape);
      if (shapePath) {
        parts.push(`<path d="${shapePath}"${tr} fill="${escapeXml(fill)}" opacity="${op}"/>`);
      } else {
        parts.push(`<circle cx="${obj.x}" cy="${obj.y}" r="${size}"${tr} fill="${escapeXml(fill)}" opacity="${op}"/>`);
      }
    } else if (obj.type === "brush") {
      const d = getSmoothBrushPath(obj.points);
      if (d) {
        const stroke = obj.stroke && obj.stroke !== "none" ? obj.stroke : "#202820";
        parts.push(
          `<path d="${d}"${tr} fill="none" stroke="${escapeXml(stroke)}" stroke-width="${obj.strokeWidth}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>`,
        );
      }
    } else if (obj.type === "rectangle") {
      parts.push(
        `<rect x="${obj.x}" y="${obj.y}" width="${obj.width}" height="${obj.height}"${tr} fill="${escapeXml(obj.fill ?? "none")}" stroke="${escapeXml(obj.stroke ?? "#202820")}" stroke-width="${obj.strokeWidth ?? 0.7}" opacity="${op}"/>`,
      );
    } else if (obj.type === "polygon") {
      const pts = obj.points.map((p) => `${p.x},${p.y}`).join(" ");
      const seamless = obj.stroke === "none" && obj.fill && obj.fill !== "none";
      const stroke = seamless ? obj.fill! : (obj.stroke ?? "#202820");
      const sw = seamless ? 0.22 : (obj.strokeWidth ?? 0.7);
      parts.push(
        `<polygon points="${pts}"${tr} fill="${escapeXml(obj.fill ?? "none")}" stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-linejoin="round" opacity="${op}"/>`,
      );
    } else if (obj.type === "circle") {
      parts.push(
        `<circle cx="${obj.cx}" cy="${obj.cy}" r="${obj.radius}"${tr} fill="${escapeXml(obj.fill ?? "none")}" stroke="${escapeXml(obj.stroke ?? "#202820")}" stroke-width="${obj.strokeWidth ?? 0.7}" opacity="${op}"/>`,
      );
    } else if (obj.type === "arc") {
      const d = buildArcPath({ x: obj.x1, y: obj.y1 }, { x: obj.xm, y: obj.ym }, { x: obj.x2, y: obj.y2 });
      if (d) {
        parts.push(
          `<path d="${d}"${tr} fill="${escapeXml(obj.fill ?? "none")}" stroke="${escapeXml(obj.stroke ?? "#202820")}" stroke-width="${obj.strokeWidth ?? 0.7}" stroke-linecap="round" opacity="${op}"/>`,
        );
      }
    } else if (obj.type === "text") {
      parts.push(
        `<text x="${obj.x}" y="${obj.y}"${tr} font-size="${obj.fontSize}" fill="${escapeXml(obj.color)}" opacity="${op}" font-family="sans-serif">${escapeXml(obj.content)}</text>`,
      );
    } else {
      parts.push(
        `<line x1="${obj.x1}" y1="${obj.y1}" x2="${obj.x2}" y2="${obj.y2}"${tr} stroke="${escapeXml(obj.stroke ?? "#202820")}" stroke-width="${obj.strokeWidth ?? 0.7}" stroke-linecap="round" opacity="${op}"/>`,
      );
    }
  }
  parts.push("</svg>");

  const svgBlob = new Blob([parts.join("")], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  try {
    return await rasterizeUrlToCompressedDataUrl(url, width, height, maxDim);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function compressImageFileToDataUrl(file: File, maxDim = 800): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    return await rasterizeUrlToCompressedDataUrl(url, 0, 0, maxDim);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function rasterizeUrlToCompressedDataUrl(
  url: string,
  hintW: number,
  hintH: number,
  maxDim: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const srcW = img.naturalWidth || hintW || 800;
      const srcH = img.naturalHeight || hintH || 800;
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      const outW = Math.max(64, Math.round(srcW * scale));
      const outH = Math.max(64, Math.round(srcH * scale));
      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas tidak tersedia."));
        return;
      }
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, outW, outH);
      ctx.drawImage(img, 0, 0, outW, outH);

      // Coba kompresi bertahap sampai di bawah batas MAX_GALLERY_IMAGE_CHARS
      for (const quality of [0.84, 0.72, 0.58, 0.45]) {
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (dataUrl.length <= MAX_GALLERY_IMAGE_CHARS) {
          resolve(dataUrl);
          return;
        }
      }
      reject(new Error("Gambar terlalu kompleks untuk dikompres di bawah 240 KB."));
    };
    img.onerror = () => reject(new Error("Gagal membaca gambar."));
    img.src = url;
  });
}
