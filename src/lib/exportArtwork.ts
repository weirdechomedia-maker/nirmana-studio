import type {
  DocumentObject,
  NirmanaDocument,
  PolygonPoint,
} from "../types/document";
import {
  getBlurFilterId,
  getPointShapePath,
  getSmoothBrushPath,
} from "./pointShapes";

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function getArcPath(
  p1: PolygonPoint,
  pm: PolygonPoint,
  p2: PolygonPoint,
): string | null {
  const d =
    2 * (p1.x * (pm.y - p2.y) + pm.x * (p2.y - p1.y) + p2.x * (p1.y - pm.y));
  if (Math.abs(d) < 1e-6) return null;

  const p1Sq = p1.x * p1.x + p1.y * p1.y;
  const pmSq = pm.x * pm.x + pm.y * pm.y;
  const p2Sq = p2.x * p2.x + p2.y * p2.y;

  const cx =
    (p1Sq * (pm.y - p2.y) + pmSq * (p2.y - p1.y) + p2Sq * (p1.y - pm.y)) / d;
  const cy =
    (p1Sq * (p2.x - pm.x) + pmSq * (p1.x - p2.x) + p2Sq * (pm.x - p1.x)) / d;
  const r = Math.hypot(p1.x - cx, p1.y - cy);
  if (!Number.isFinite(r) || r < 1e-6) return null;

  const a1 = Math.atan2(p1.y - cy, p1.x - cx);
  const am = Math.atan2(pm.y - cy, pm.x - cx);
  const a2 = Math.atan2(p2.y - cy, p2.x - cx);
  const pos = (a: number) =>
    ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

  const sweepCw = pos(a2 - a1);
  const midCw = pos(am - a1);
  const sweepFlag = midCw <= sweepCw ? 1 : 0;
  const span = sweepFlag === 1 ? sweepCw : pos(a1 - a2);
  const largeArcFlag = span > Math.PI ? 1 : 0;

  return `M ${p1.x} ${p1.y} A ${r} ${r} 0 ${largeArcFlag} ${sweepFlag} ${p2.x} ${p2.y}`;
}

function getTransformAttr(obj: DocumentObject): string {
  const rot =
    typeof obj.rotation === "number" && Number.isFinite(obj.rotation)
      ? obj.rotation
      : 0;
  if (rot === 0) return "";
  const px =
    typeof obj.pivotX === "number" && Number.isFinite(obj.pivotX)
      ? obj.pivotX
      : 0;
  const py =
    typeof obj.pivotY === "number" && Number.isFinite(obj.pivotY)
      ? obj.pivotY
      : 0;
  return ` transform="rotate(${rot} ${px} ${py})"`;
}

export function buildCleanSvgString(doc: NirmanaDocument): string {
  const { width, height, background } = doc.settings;
  const bg = background || "#ffffff";

  const visibleLayerIds = new Set(
    doc.layers.filter((l) => l.visible).map((l) => l.id),
  );
  const layerOrder = new Map(doc.layers.map((l) => [l.id, l.order]));

  const items = doc.objects
    .filter((obj) => !obj.layerId || visibleLayerIds.has(obj.layerId))
    .sort((a, b) => {
      const oa = a.layerId ? (layerOrder.get(a.layerId) ?? 0) : 0;
      const ob = b.layerId ? (layerOrder.get(b.layerId) ?? 0) : 0;
      return oa - ob;
    });

  // Collect unique blur filters used by shadow brush strokes
  const blurValues = new Set<number>();
  for (const obj of items) {
    if (obj.type === "brush" && typeof obj.blur === "number" && obj.blur > 0) {
      blurValues.add(Number(obj.blur.toFixed(1)));
    }
  }

  const defsLines: string[] = [];
  if (blurValues.size > 0) {
    defsLines.push("  <defs>");
    for (const b of blurValues) {
      defsLines.push(
        `    <filter id="${getBlurFilterId(b)}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${b}" /></filter>`,
      );
    }
    defsLines.push("  </defs>");
  }

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">`,
    ...defsLines,
    `  <rect width="${width}" height="${height}" fill="${escapeXml(bg)}" />`,
  ];

  for (const obj of items) {
    const transform = getTransformAttr(obj);
    const opacity =
      typeof obj.opacity === "number" && Number.isFinite(obj.opacity)
        ? obj.opacity
        : 1;
    const opacityAttr = opacity < 1 ? ` opacity="${opacity}"` : "";
    const blendAttr =
      obj.blendMode && obj.blendMode !== "normal"
        ? ` style="mix-blend-mode:${obj.blendMode}"`
        : "";

    if (obj.type === "point") {
      const fill = obj.fill && obj.fill !== "none" ? obj.fill : "#202820";
      const size = obj.size ?? 1.5;
      const shapePath = getPointShapePath(obj.x, obj.y, size, obj.shape);
      if (shapePath) {
        parts.push(
          `  <path d="${shapePath}" fill="${escapeXml(fill)}"${opacityAttr}${blendAttr}${transform} />`,
        );
      } else {
        parts.push(
          `  <circle cx="${obj.x}" cy="${obj.y}" r="${size}" fill="${escapeXml(fill)}"${opacityAttr}${blendAttr}${transform} />`,
        );
      }
    } else if (obj.type === "rectangle") {
      const fill = obj.fill ?? "none";
      const rawStroke = obj.stroke ?? "#202820";
      const seamless = rawStroke === "none" && fill !== "none";
      const stroke = seamless ? fill : rawStroke;
      const strokeWidth = seamless ? 0.18 : (obj.strokeWidth ?? 0.7);
      parts.push(
        `  <rect x="${obj.x}" y="${obj.y}" width="${obj.width}" height="${obj.height}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}"${opacityAttr}${blendAttr}${transform} />`,
      );
    } else if (obj.type === "polygon") {
      const pts = obj.points.map((p) => `${p.x},${p.y}`).join(" ");
      const fill = obj.fill ?? "none";
      const rawStroke = obj.stroke ?? "#202820";
      const seamless = rawStroke === "none" && fill !== "none";
      const stroke = seamless ? fill : rawStroke;
      const strokeWidth = seamless ? 0.22 : (obj.strokeWidth ?? 0.7);
      parts.push(
        `  <polygon points="${pts}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" stroke-linejoin="round"${opacityAttr}${blendAttr}${transform} />`,
      );
    } else if (obj.type === "brush") {
      const d = getSmoothBrushPath(obj.points);
      if (!d) continue;
      const stroke = obj.stroke && obj.stroke !== "none" ? obj.stroke : "#202820";
      const blur = typeof obj.blur === "number" && obj.blur > 0 ? Number(obj.blur.toFixed(1)) : 0;
      const filterAttr = blur > 0 ? ` filter="url(#${getBlurFilterId(blur)})"` : "";
      parts.push(
        `  <path d="${d}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${obj.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${filterAttr}${opacityAttr}${blendAttr}${transform} />`,
      );
    } else if (obj.type === "circle") {
      const fill = obj.fill ?? "none";
      const stroke = obj.stroke ?? "#202820";
      const strokeWidth = obj.strokeWidth ?? 0.7;
      parts.push(
        `  <circle cx="${obj.cx}" cy="${obj.cy}" r="${obj.radius}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}"${opacityAttr}${blendAttr}${transform} />`,
      );
    } else if (obj.type === "arc") {
      const d = getArcPath(
        { x: obj.x1, y: obj.y1 },
        { x: obj.xm, y: obj.ym },
        { x: obj.x2, y: obj.y2 },
      );
      if (!d) continue;
      const fill = obj.fill ?? "none";
      const stroke = obj.stroke ?? "#202820";
      const strokeWidth = obj.strokeWidth ?? 0.7;
      parts.push(
        `  <path d="${d}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" stroke-linecap="round"${opacityAttr}${blendAttr}${transform} />`,
      );
    } else if (obj.type === "text") {
      parts.push(
        `  <text x="${obj.x}" y="${obj.y}" font-size="${obj.fontSize}" fill="${escapeXml(obj.color)}" font-family="'DM Sans', sans-serif"${opacityAttr}${blendAttr}${transform}>${escapeXml(obj.content)}</text>`,
      );
    } else {
      const stroke = obj.stroke ?? "#202820";
      const strokeWidth = obj.strokeWidth ?? 0.7;
      parts.push(
        `  <line x1="${obj.x1}" y1="${obj.y1}" x2="${obj.x2}" y2="${obj.y2}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" stroke-linecap="round"${opacityAttr}${blendAttr}${transform} />`,
      );
    }
  }

  parts.push("</svg>");
  return parts.join("\n");
}

export function getSafeFilename(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "") || "nirmana-artwork"
  );
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function exportDocumentAsSvg(doc: NirmanaDocument): void {
  const svgString = buildCleanSvgString(doc);
  const blob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
  triggerDownload(blob, `${getSafeFilename(doc.settings.name)}.svg`);
}

export async function renderDocumentToPngBlob(
  doc: NirmanaDocument,
  dpi = 200,
  maxDim = 4096,
): Promise<Blob> {
  const svgString = buildCleanSvgString(doc);
  const { width, height } = doc.settings;

  const pxPerMm = dpi / 25.4;
  let pixelW = Math.max(1, Math.round(width * pxPerMm));
  let pixelH = Math.max(1, Math.round(height * pxPerMm));

  if (pixelW > maxDim || pixelH > maxDim) {
    const scale = maxDim / Math.max(pixelW, pixelH);
    pixelW = Math.max(1, Math.round(pixelW * scale));
    pixelH = Math.max(1, Math.round(pixelH * scale));
  }

  const svgBlob = new Blob([svgString], {
    type: "image/svg+xml;charset=utf-8",
  });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Gagal merender SVG ke PNG."));
      el.src = svgUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = pixelW;
    canvas.height = pixelH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D tidak tersedia.");

    ctx.fillStyle = doc.settings.background || "#ffffff";
    ctx.fillRect(0, 0, pixelW, pixelH);
    ctx.drawImage(img, 0, 0, pixelW, pixelH);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Gagal membuat file PNG."));
      }, "image/png");
    });
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export async function exportDocumentAsPng(
  doc: NirmanaDocument,
  dpi = 200,
): Promise<void> {
  const pngBlob = await renderDocumentToPngBlob(doc, dpi, 4096);
  triggerDownload(pngBlob, `${getSafeFilename(doc.settings.name)}.png`);
}

/**
 * Mengekspor karya ke PNG dengan bingkai paspartu pameran + judul karya & kredit Nirmana Studio.
 */
export async function exportDocumentAsFramedPng(
  doc: NirmanaDocument,
  dpi = 200,
): Promise<void> {
  const svgString = buildCleanSvgString(doc);
  const { width, height } = doc.settings;

  const pxPerMm = dpi / 25.4;
  let artW = Math.max(1, Math.round(width * pxPerMm));
  let artH = Math.max(1, Math.round(height * pxPerMm));

  const maxArtDim = 3400;
  if (artW > maxArtDim || artH > maxArtDim) {
    const scale = maxArtDim / Math.max(artW, artH);
    artW = Math.max(1, Math.round(artW * scale));
    artH = Math.max(1, Math.round(artH * scale));
  }

  const padSide = Math.round(Math.min(artW, artH) * 0.085);
  const padTop = padSide;
  const padBottom = Math.round(padSide * 1.45);
  const totalW = artW + padSide * 2;
  const totalH = artH + padTop + padBottom;

  const svgBlob = new Blob([svgString], {
    type: "image/svg+xml;charset=utf-8",
  });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Gagal merender SVG ke PNG Bingkai."));
      el.src = svgUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = totalW;
    canvas.height = totalH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D tidak tersedia.");

    // Latar bingkai galeri terang elegan
    ctx.fillStyle = "#f2f2ef";
    ctx.fillRect(0, 0, totalW, totalH);

    // Garis bingkai tipis luar
    ctx.strokeStyle = "#d4d4ce";
    ctx.lineWidth = Math.max(2, Math.round(totalW * 0.002));
    ctx.strokeRect(
      Math.round(padSide * 0.32),
      Math.round(padSide * 0.32),
      totalW - Math.round(padSide * 0.64),
      totalH - Math.round(padSide * 0.64),
    );

    // Bayangan lembut di belakang karya
    ctx.save();
    ctx.shadowColor = "rgba(17, 24, 39, 0.16)";
    ctx.shadowBlur = Math.round(padSide * 0.35);
    ctx.shadowOffsetY = Math.round(padSide * 0.12);
    ctx.fillStyle = doc.settings.background || "#ffffff";
    ctx.fillRect(padSide, padTop, artW, artH);
    ctx.restore();

    // Gambar karya utama
    ctx.drawImage(img, padSide, padTop, artW, artH);

    // Label karya & credit di bawah
    const titleSize = Math.max(18, Math.round(totalW * 0.018));
    const metaSize = Math.max(13, Math.round(totalW * 0.011));
    const footerY = padTop + artH + Math.round(padBottom * 0.56);

    ctx.fillStyle = "#18181b";
    ctx.font = `600 ${titleSize}px 'DM Sans', system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.fillText(doc.settings.name || "Untitled Nirmana", padSide, footerY);

    ctx.fillStyle = "#52525b";
    ctx.font = `500 ${metaSize}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = "right";
    ctx.fillText(
      `NIRMANA STUDIO · BY AISPORA  (${width}×${height} MM)`,
      totalW - padSide,
      footerY,
    );

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Gagal membuat PNG Bingkai."));
      }, "image/png");
    });

    triggerDownload(pngBlob, `${getSafeFilename(doc.settings.name)}-framed.png`);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}
