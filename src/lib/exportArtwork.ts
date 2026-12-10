import type {
  BrushObject,
  DocumentObject,
  NirmanaDocument,
  PolygonPoint,
} from "../types/document";
import {
  getPointShapePath,
  getSmoothBrushPath,
} from "./pointShapes.js";
import {
  buildGradientSvgMarkup,
  collectUniqueGradients,
  getGradientDefId,
  resolveLayerBlendMode,
} from "./stage1ColorLayer.js";
import {
  buildAirbrushGradientSvgMarkup,
  buildBrushFilterSvgMarkup,
  buildTaperedStrokePath,
  collectUniqueAirbrushGradients,
  collectUniqueBrushFilters,
  getAirbrushGradientId,
  getBloomLayerBlurIds,
  getBrushFilterSpec,
  lightenForCore,
  sampleAirbrushDabs,
} from "./stage2BrushLighting.js";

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

function resolveObjectFill(obj: DocumentObject, fallback = "none"): string {
  if (obj.fillGradient) {
    return `url(#${getGradientDefId(obj.fillGradient)})`;
  }
  return obj.fill ?? fallback;
}

function renderBrushSvg(
  obj: BrushObject,
  indent: string,
  opacity: number,
  blendAttr: string,
  transform: string,
): string | null {
  const d = getSmoothBrushPath(obj.points);
  if (!d) return null;
  const stroke = obj.stroke && obj.stroke !== "none" ? obj.stroke : "#202820";
  const opacityAttr = opacity < 1 ? ` opacity="${opacity}"` : "";

  // 1. Soft Airbrush (radial gradient dabs along path)
  if (obj.texture === "spray") {
    const gradId = getAirbrushGradientId(stroke, obj.textureIntensity ?? 0.65);
    const dabs = sampleAirbrushDabs(obj.points, obj.strokeWidth);
    const circles = dabs
      .map(
        (dab) =>
          `${indent}  <circle cx="${dab.x}" cy="${dab.y}" r="${dab.r}" fill="url(#${gradId})" opacity="${dab.alpha}" />`,
      )
      .join("\n");
    return `${indent}<g${opacityAttr}${blendAttr}${transform}>\n${circles}\n${indent}</g>`;
  }

  // 2. Optical Bloom 3-Lapis (Sorot Cahaya / Rim Light / Glow)
  if (obj.texture === "glow") {
    const isRim = obj.lightingPreset === "rim";
    const { wideId, midId } = getBloomLayerBlurIds(
      obj.blur ?? (isRim ? 1.4 : 3.2),
      obj.textureIntensity ?? 0.75,
    );
    const coreColor = lightenForCore(stroke, isRim ? 0.92 : 0.82);
    const wideRibbon = buildTaperedStrokePath(
      obj.points,
      obj.strokeWidth * (isRim ? 1.65 : 2.8),
      0.28,
    );
    const midRibbon = buildTaperedStrokePath(
      obj.points,
      obj.strokeWidth * (isRim ? 0.95 : 1.35),
      0.26,
    );
    const coreRibbon = buildTaperedStrokePath(
      obj.points,
      obj.strokeWidth * (isRim ? 0.34 : 0.44),
      0.24,
    );

    const lines: string[] = [`${indent}<g${opacityAttr}${blendAttr}${transform}>`];
    if (wideRibbon && midRibbon && coreRibbon) {
      lines.push(
        `${indent}  <path d="${wideRibbon}" fill="${escapeXml(stroke)}" opacity="${isRim ? 0.24 : 0.22}" filter="url(#${wideId})" />`,
      );
      lines.push(
        `${indent}  <path d="${midRibbon}" fill="${escapeXml(stroke)}" opacity="${isRim ? 0.52 : 0.48}" filter="url(#${midId})" />`,
      );
      lines.push(
        `${indent}  <path d="${coreRibbon}" fill="${escapeXml(coreColor)}" opacity="0.92" />`,
      );
    } else {
      lines.push(
        `${indent}  <path d="${d}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${obj.strokeWidth * 2.2}" stroke-linecap="round" stroke-linejoin="round" opacity="0.22" filter="url(#${wideId})" />`,
      );
      lines.push(
        `${indent}  <path d="${d}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${obj.strokeWidth}" stroke-linecap="round" stroke-linejoin="round" opacity="0.5" filter="url(#${midId})" />`,
      );
      lines.push(
        `${indent}  <path d="${d}" fill="none" stroke="${escapeXml(coreColor)}" stroke-width="${Math.max(0.4, obj.strokeWidth * 0.35)}" stroke-linecap="round" stroke-linejoin="round" opacity="0.9" />`,
      );
    }
    lines.push(`${indent}</g>`);
    return lines.join("\n");
  }

  // 3. Charcoal & Ink: Tapered Ribbon dengan filter serat organik
  if (obj.texture === "charcoal" || obj.texture === "ink") {
    const filterSpec = getBrushFilterSpec(obj.texture, obj.blur, obj.textureIntensity);
    const filterAttr = filterSpec ? ` filter="url(#${filterSpec.id})"` : "";
    const ribbon = buildTaperedStrokePath(obj.points, obj.strokeWidth, obj.texture === "ink" ? 0.32 : 0.22);
    if (ribbon) {
      return `${indent}<path d="${ribbon}" fill="${escapeXml(stroke)}"${filterAttr}${opacityAttr}${blendAttr}${transform} />`;
    }
  }

  // 4. Smooth standard / curved or straight snapped line
  const lineCap = obj.lineCap ?? "round";
  const filterSpec = getBrushFilterSpec(obj.texture, obj.blur, obj.textureIntensity);
  const filterAttr = filterSpec ? ` filter="url(#${filterSpec.id})"` : "";
  return `${indent}<path d="${d}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${obj.strokeWidth}" stroke-linecap="${lineCap}" stroke-linejoin="round"${filterAttr}${opacityAttr}${blendAttr}${transform} />`;
}

function renderObjectSvg(obj: DocumentObject, indent = "  "): string | null {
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
    const fill = obj.fillGradient
      ? `url(#${getGradientDefId(obj.fillGradient)})`
      : obj.fill && obj.fill !== "none"
        ? obj.fill
        : "#202820";
    const size = obj.size ?? 1.5;
    const shapePath = getPointShapePath(obj.x, obj.y, size, obj.shape);
    if (shapePath) {
      return `${indent}<path d="${shapePath}" fill="${escapeXml(fill)}"${opacityAttr}${blendAttr}${transform} />`;
    }
    return `${indent}<circle cx="${obj.x}" cy="${obj.y}" r="${size}" fill="${escapeXml(fill)}"${opacityAttr}${blendAttr}${transform} />`;
  }

  if (obj.type === "rectangle") {
    const fill = resolveObjectFill(obj, "none");
    const rawStroke = obj.stroke ?? "#202820";
    const seamless = rawStroke === "none" && fill !== "none" && !obj.fillGradient;
    const stroke = seamless ? fill : rawStroke;
    const strokeWidth = seamless ? 0.18 : (obj.strokeWidth ?? 0.7);
    return `${indent}<rect x="${obj.x}" y="${obj.y}" width="${obj.width}" height="${obj.height}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}"${opacityAttr}${blendAttr}${transform} />`;
  }

  if (obj.type === "polygon") {
    const pts = obj.points.map((p) => `${p.x},${p.y}`).join(" ");
    const fill = resolveObjectFill(obj, "none");
    const rawStroke = obj.stroke ?? "#202820";
    const seamless = rawStroke === "none" && fill !== "none" && !obj.fillGradient;
    const stroke = seamless ? fill : rawStroke;
    const strokeWidth = seamless ? 0.22 : (obj.strokeWidth ?? 0.7);
    return `${indent}<polygon points="${pts}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" stroke-linejoin="round"${opacityAttr}${blendAttr}${transform} />`;
  }

  if (obj.type === "brush") {
    return renderBrushSvg(obj, indent, opacity, blendAttr, transform);
  }

  if (obj.type === "circle") {
    const fill = resolveObjectFill(obj, "none");
    const stroke = obj.stroke ?? "#202820";
    const strokeWidth = obj.strokeWidth ?? 0.7;
    return `${indent}<circle cx="${obj.cx}" cy="${obj.cy}" r="${obj.radius}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}"${opacityAttr}${blendAttr}${transform} />`;
  }

  if (obj.type === "arc") {
    const d = getArcPath(
      { x: obj.x1, y: obj.y1 },
      { x: obj.xm, y: obj.ym },
      { x: obj.x2, y: obj.y2 },
    );
    if (!d) return null;
    const fill = resolveObjectFill(obj, "none");
    const stroke = obj.stroke ?? "#202820";
    const strokeWidth = obj.strokeWidth ?? 0.7;
    return `${indent}<path d="${d}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" stroke-linecap="round"${opacityAttr}${blendAttr}${transform} />`;
  }

  if (obj.type === "text") {
    const fill = obj.fillGradient
      ? `url(#${getGradientDefId(obj.fillGradient)})`
      : obj.color;
    return `${indent}<text x="${obj.x}" y="${obj.y}" font-size="${obj.fontSize}" fill="${escapeXml(fill)}" font-family="'DM Sans', sans-serif"${opacityAttr}${blendAttr}${transform}>${escapeXml(obj.content)}</text>`;
  }

  const stroke = obj.stroke ?? "#202820";
  const strokeWidth = obj.strokeWidth ?? 0.7;
  return `${indent}<line x1="${obj.x1}" y1="${obj.y1}" x2="${obj.x2}" y2="${obj.y2}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" stroke-linecap="round"${opacityAttr}${blendAttr}${transform} />`;
}

export function buildCleanSvgString(doc: NirmanaDocument): string {
  const { width, height, background } = doc.settings;
  const bg = background || "#ffffff";
  const paperTexture = doc.settings.paperTexture ?? "none";
  const paperTextureOpacity = Math.max(0, Math.min(1, doc.settings.paperTextureOpacity ?? 0.22));

  const visibleLayers = [...doc.layers]
    .filter((l) => l.visible)
    .sort((a, b) => a.order - b.order);
  const visibleLayerIds = new Set(visibleLayers.map((l) => l.id));

  const visibleItems = doc.objects.filter(
    (obj) => !obj.layerId || visibleLayerIds.has(obj.layerId),
  );

  const uniqueBrushFilters = collectUniqueBrushFilters(visibleItems);
  const uniqueAirbrushGradients = collectUniqueAirbrushGradients(visibleItems);
  const uniqueGradients = collectUniqueGradients(visibleItems);

  const defsLines: string[] = [];
  if (
    uniqueBrushFilters.length > 0 ||
    uniqueAirbrushGradients.length > 0 ||
    uniqueGradients.length > 0 ||
    paperTexture !== "none"
  ) {
    defsLines.push("  <defs>");
    for (const spec of uniqueBrushFilters) {
      defsLines.push(`    ${buildBrushFilterSvgMarkup(spec)}`);
    }
    for (const ab of uniqueAirbrushGradients) {
      defsLines.push(`    ${buildAirbrushGradientSvgMarkup(ab)}`);
    }
    for (const { gradient } of uniqueGradients) {
      defsLines.push(`    ${buildGradientSvgMarkup(gradient)}`);
    }
    if (paperTexture === "sketch") {
      defsLines.push(
        `    <filter id="nirmana-tex-sketch" x="0%" y="0%" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" stitchTiles="stitch" result="noise" /><feColorMatrix type="saturate" values="0" in="noise" result="gray" /><feComponentTransfer in="gray"><feFuncR type="linear" slope="0.45" intercept="0.55" /><feFuncG type="linear" slope="0.45" intercept="0.55" /><feFuncB type="linear" slope="0.45" intercept="0.55" /></feComponentTransfer></filter>`,
      );
    } else if (paperTexture === "watercolor") {
      defsLines.push(
        `    <filter id="nirmana-tex-watercolor" x="0%" y="0%" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="5" seed="7" stitchTiles="stitch" result="noise" /><feDiffuseLighting in="noise" lightingColor="#f7f4eb" surfaceScale="2.2"><feDistantLight azimuth="45" elevation="58" /></feDiffuseLighting></filter>`,
      );
    } else if (paperTexture === "linen") {
      defsLines.push(
        `    <pattern id="nirmana-tex-linen" width="3" height="3" patternUnits="userSpaceOnUse"><rect width="3" height="3" fill="#f8f6f0" /><path d="M 0 0.75 H 3 M 0 2.25 H 3" stroke="#d6cfc2" stroke-width="0.35" opacity="0.7" /><path d="M 0.75 0 V 3 M 2.25 0 V 3" stroke="#cbc3b4" stroke-width="0.35" opacity="0.65" /></pattern>`,
      );
    }
    defsLines.push("  </defs>");
  }

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">`,
    ...defsLines,
    `  <rect width="${width}" height="${height}" fill="${escapeXml(bg)}" />`,
  ];

  const unassigned = visibleItems.filter((obj) => !obj.layerId);
  for (const obj of unassigned) {
    const rendered = renderObjectSvg(obj, "  ");
    if (rendered) parts.push(rendered);
  }

  for (const layer of visibleLayers) {
    const layerObjects = visibleItems.filter((obj) => obj.layerId === layer.id);
    if (layerObjects.length === 0) continue;
    const layerBlend = resolveLayerBlendMode(layer.blendMode);
    const layerStyleAttr =
      layerBlend !== "normal" ? ` style="mix-blend-mode:${layerBlend}"` : "";
    parts.push(`  <g data-layer-id="${escapeXml(layer.id)}"${layerStyleAttr}>`);
    for (const obj of layerObjects) {
      const rendered = renderObjectSvg(obj, "    ");
      if (rendered) parts.push(rendered);
    }
    parts.push("  </g>");
  }

  if (paperTexture !== "none") {
    const texFill = paperTexture === "linen" ? "url(#nirmana-tex-linen)" : "#ffffff";
    const texFilterAttr =
      paperTexture === "sketch"
        ? ' filter="url(#nirmana-tex-sketch)"'
        : paperTexture === "watercolor"
          ? ' filter="url(#nirmana-tex-watercolor)"'
          : "";
    parts.push(
      `  <rect x="0" y="0" width="${width}" height="${height}" fill="${texFill}"${texFilterAttr} opacity="${paperTextureOpacity}" style="mix-blend-mode:multiply" />`,
    );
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
  dpi = 300,
  maxDim = 8192,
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
  dpi = 300,
): Promise<void> {
  const pngBlob = await renderDocumentToPngBlob(doc, dpi, 8192);
  triggerDownload(pngBlob, `${getSafeFilename(doc.settings.name)}.png`);
}

/**
 * Mengekspor karya menjadi PDF 1.4 siap cetak dengan ukuran fisik milimeter persis (1:1).
 */
export async function exportDocumentAsPdf(
  doc: NirmanaDocument,
  dpi = 300,
): Promise<void> {
  const svgString = buildCleanSvgString(doc);
  const { width, height } = doc.settings;

  const pxPerMm = dpi / 25.4;
  let pixelW = Math.max(1, Math.round(width * pxPerMm));
  let pixelH = Math.max(1, Math.round(height * pxPerMm));
  const maxDim = 6000;
  if (pixelW > maxDim || pixelH > maxDim) {
    const scale = maxDim / Math.max(pixelW, pixelH);
    pixelW = Math.max(1, Math.round(pixelW * scale));
    pixelH = Math.max(1, Math.round(pixelH * scale));
  }

  const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Gagal merender SVG ke PDF."));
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

    const jpegBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Gagal membuat stream PDF."))),
        "image/jpeg",
        0.96,
      );
    });
    const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());

    const widthPt = ((width * 72) / 25.4).toFixed(2);
    const heightPt = ((height * 72) / 25.4).toFixed(2);
    const contentStream = `q\n${widthPt} 0 0 ${heightPt} 0 0 cm\n/Im0 Do\nQ\n`;

    const enc = new TextEncoder();
    const parts: Uint8Array[] = [];
    const offsets: number[] = [0];
    let byteLen = 0;
    const pushStr = (s: string) => {
      const b = enc.encode(s);
      parts.push(b);
      byteLen += b.length;
    };
    const pushBytes = (b: Uint8Array) => {
      parts.push(b);
      byteLen += b.length;
    };

    pushStr("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");
    offsets.push(byteLen);
    pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    offsets.push(byteLen);
    pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
    offsets.push(byteLen);
    pushStr(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${widthPt} ${heightPt}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
    );
    offsets.push(byteLen);
    pushStr(
      `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pixelW} /Height ${pixelH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
    );
    pushBytes(jpegBytes);
    pushStr("\nendstream\nendobj\n");
    offsets.push(byteLen);
    pushStr(
      `5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`,
    );

    const xrefStart = byteLen;
    pushStr(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
    for (let i = 1; i < offsets.length; i++) {
      pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
    }
    pushStr(
      `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`,
    );

    const pdfBytes = new Uint8Array(byteLen);
    let pos = 0;
    for (const p of parts) {
      pdfBytes.set(p, pos);
      pos += p.length;
    }
    const pdfBlob = new Blob([pdfBytes], { type: "application/pdf" });
    triggerDownload(pdfBlob, `${getSafeFilename(doc.settings.name)}.pdf`);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export type FramedPngStyle = "gallery" | "spiral" | "taped" | "drafting";

function createPaperTexturePattern(
  ctx: CanvasRenderingContext2D,
  warm = false,
): CanvasPattern | null {
  const tile = document.createElement("canvas");
  tile.width = 256;
  tile.height = 256;
  const tctx = tile.getContext("2d");
  if (!tctx) return null;

  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 1800; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const size = 0.8 + rand() * 1.4;
    const dark = rand() > 0.45;
    tctx.fillStyle = dark
      ? warm
        ? "rgba(115, 95, 70, 0.035)"
        : "rgba(100, 105, 115, 0.032)"
      : "rgba(255, 255, 255, 0.05)";
    tctx.fillRect(x, y, size, size);
  }

  for (let i = 0; i < 45; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const len = 8 + rand() * 22;
    const angle = rand() * Math.PI;
    tctx.strokeStyle = warm
      ? "rgba(120, 98, 72, 0.028)"
      : "rgba(95, 100, 110, 0.025)";
    tctx.lineWidth = 0.7;
    tctx.beginPath();
    tctx.moveTo(x, y);
    tctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
    tctx.stroke();
  }

  return ctx.createPattern(tile, "repeat");
}

function drawTexturedPaper(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fillColor: string,
  warm = false,
): void {
  ctx.fillStyle = fillColor;
  ctx.fillRect(x, y, w, h);
  const pattern = createPaperTexturePattern(ctx, warm);
  if (pattern) {
    ctx.save();
    ctx.fillStyle = pattern;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }
}

function drawStudioDeskBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
): void {
  const grad = ctx.createRadialGradient(
    w * 0.5,
    h * 0.42,
    Math.min(w, h) * 0.1,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.78,
  );
  grad.addColorStop(0, "#3a3f47");
  grad.addColorStop(1, "#23262c");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

function drawMaskingTapeStrip(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  length: number,
  width: number,
  angleRad: number,
  seedOffset: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);

  const halfL = length / 2;
  const halfW = width / 2;
  const teeth = 7;
  const toothDepth = Math.max(3, width * 0.09);

  const buildTornPath = () => {
    ctx.beginPath();
    ctx.moveTo(-halfL, -halfW);
    ctx.lineTo(halfL, -halfW);

    for (let i = 0; i <= teeth; i++) {
      const y = -halfW + (width * i) / teeth;
      const jag =
        Math.sin((i + seedOffset) * 2.7) * toothDepth * 0.55 +
        (i % 2 === 0 ? toothDepth * 0.45 : -toothDepth * 0.35);
      ctx.lineTo(halfL + jag, y);
    }

    ctx.lineTo(-halfL, halfW);

    for (let i = teeth; i >= 0; i--) {
      const y = -halfW + (width * i) / teeth;
      const jag =
        Math.cos((i + seedOffset) * 3.1) * toothDepth * 0.55 +
        (i % 2 === 0 ? -toothDepth * 0.45 : toothDepth * 0.35);
      ctx.lineTo(-halfL + jag, y);
    }
    ctx.closePath();
  };

  ctx.save();
  ctx.shadowColor = "rgba(55, 40, 20, 0.22)";
  ctx.shadowBlur = Math.max(4, width * 0.14);
  ctx.shadowOffsetX = Math.max(1, width * 0.04);
  ctx.shadowOffsetY = Math.max(2, width * 0.06);
  buildTornPath();
  ctx.fillStyle = "rgba(241, 229, 196, 0.78)";
  ctx.fill();
  ctx.restore();

  buildTornPath();
  ctx.strokeStyle = "rgba(210, 192, 152, 0.55)";
  ctx.lineWidth = Math.max(1, width * 0.025);
  ctx.stroke();

  ctx.save();
  buildTornPath();
  ctx.clip();
  const tapeGrad = ctx.createLinearGradient(0, -halfW, 0, halfW);
  tapeGrad.addColorStop(0, "rgba(255, 252, 240, 0.22)");
  tapeGrad.addColorStop(0.5, "rgba(241, 229, 196, 0.05)");
  tapeGrad.addColorStop(1, "rgba(196, 176, 132, 0.16)");
  ctx.fillStyle = tapeGrad;
  ctx.fillRect(-halfL - toothDepth, -halfW, length + toothDepth * 2, width);
  ctx.restore();

  ctx.restore();
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Mengekspor karya ke PNG berbingkai dengan 4 pilihan gaya studio/pameran pada DPI tertentu.
 */
export async function exportDocumentAsFramedPng(
  doc: NirmanaDocument,
  dpi = 300,
  frameStyle: FramedPngStyle = "gallery",
): Promise<void> {
  const svgString = buildCleanSvgString(doc);
  const { width, height } = doc.settings;

  const pxPerMm = dpi / 25.4;
  let artW = Math.max(1, Math.round(width * pxPerMm));
  let artH = Math.max(1, Math.round(height * pxPerMm));

  const maxArtDim = 6000;
  if (artW > maxArtDim || artH > maxArtDim) {
    const scale = maxArtDim / Math.max(artW, artH);
    artW = Math.max(1, Math.round(artW * scale));
    artH = Math.max(1, Math.round(artH * scale));
  }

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
    const minArt = Math.min(artW, artH);

    if (frameStyle === "gallery") {
      const padSide = Math.round(minArt * 0.085);
      const padTop = padSide;
      const padBottom = Math.round(padSide * 1.45);
      const totalW = artW + padSide * 2;
      const totalH = artH + padTop + padBottom;

      canvas.width = totalW;
      canvas.height = totalH;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D tidak tersedia.");

      ctx.fillStyle = "#f2f2ef";
      ctx.fillRect(0, 0, totalW, totalH);

      ctx.strokeStyle = "#d4d4ce";
      ctx.lineWidth = Math.max(2, Math.round(totalW * 0.002));
      ctx.strokeRect(
        Math.round(padSide * 0.32),
        Math.round(padSide * 0.32),
        totalW - Math.round(padSide * 0.64),
        totalH - Math.round(padSide * 0.64),
      );

      ctx.save();
      ctx.shadowColor = "rgba(17, 24, 39, 0.16)";
      ctx.shadowBlur = Math.round(padSide * 0.35);
      ctx.shadowOffsetY = Math.round(padSide * 0.12);
      ctx.fillStyle = doc.settings.background || "#ffffff";
      ctx.fillRect(padSide, padTop, artW, artH);
      ctx.restore();

      ctx.drawImage(img, padSide, padTop, artW, artH);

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
    } else if (frameStyle === "spiral") {
      const deskPadX = Math.round(minArt * 0.07);
      const deskPadTop = Math.round(minArt * 0.085);
      const deskPadBottom = Math.round(minArt * 0.07);
      const paperPadX = Math.round(minArt * 0.065);
      const paperPadTop = Math.round(minArt * 0.115);
      const paperPadBottom = Math.round(minArt * 0.065);

      const paperW = artW + paperPadX * 2;
      const paperH = artH + paperPadTop + paperPadBottom;
      const kraftOffset = Math.max(6, Math.round(minArt * 0.012));
      const totalW = paperW + deskPadX * 2;
      const totalH = paperH + deskPadTop + deskPadBottom;

      canvas.width = totalW;
      canvas.height = totalH;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D tidak tersedia.");

      drawStudioDeskBackground(ctx, totalW, totalH);

      const paperX = deskPadX;
      const paperY = deskPadTop;

      // Alas karton kraft tipis di belakang
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.42)";
      ctx.shadowBlur = Math.round(minArt * 0.045);
      ctx.shadowOffsetX = Math.round(minArt * 0.008);
      ctx.shadowOffsetY = Math.round(minArt * 0.018);
      ctx.fillStyle = "#b8996e";
      ctx.fillRect(
        paperX + kraftOffset,
        paperY + kraftOffset * 0.6,
        paperW + kraftOffset * 0.4,
        paperH + kraftOffset * 0.7,
      );
      ctx.restore();
      ctx.strokeStyle = "#967850";
      ctx.lineWidth = Math.max(1, Math.round(minArt * 0.0015));
      ctx.strokeRect(
        paperX + kraftOffset,
        paperY + kraftOffset * 0.6,
        paperW + kraftOffset * 0.4,
        paperH + kraftOffset * 0.7,
      );

      // Kertas gambar putih bertekstur halus (#fcfcfa)
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.25)";
      ctx.shadowBlur = Math.round(minArt * 0.022);
      ctx.shadowOffsetY = Math.round(minArt * 0.007);
      drawTexturedPaper(ctx, paperX, paperY, paperW, paperH, "#fcfcfa", false);
      ctx.restore();

      const artX = paperX + paperPadX;
      const artY = paperY + paperPadTop;

      // Karya
      ctx.fillStyle = doc.settings.background || "#ffffff";
      ctx.fillRect(artX, artY, artW, artH);
      ctx.drawImage(img, artX, artY, artW, artH);

      // Garis margin tipis pensil di sekeliling karya
      const pencilPad = Math.max(4, Math.round(minArt * 0.012));
      ctx.save();
      ctx.strokeStyle = "rgba(71, 85, 105, 0.42)";
      ctx.lineWidth = Math.max(1.2, Math.round(minArt * 0.0014));
      ctx.strokeRect(
        artX - pencilPad,
        artY - pencilPad,
        artW + pencilPad * 2,
        artH + pencilPad * 2,
      );
      ctx.restore();

      // Deretan lubang punch + ring spiral kawat hitam ganda (twin-loop wire) di tepi atas
      const holeY = paperY + Math.round(paperPadTop * 0.34);
      const holeW = Math.max(8, Math.round(minArt * 0.018));
      const holeH = Math.max(7, Math.round(minArt * 0.015));
      const holeRadius = Math.max(2, Math.round(holeH * 0.28));
      const marginHoleX = paperX + Math.round(paperPadX * 0.75);
      const spanW = paperW - Math.round(paperPadX * 1.5);
      const loopCount = Math.max(10, Math.min(26, Math.round(paperW / (minArt * 0.075))));
      const wireTopY = paperY - Math.round(deskPadTop * 0.42);
      const wireThickness = Math.max(2.5, Math.round(minArt * 0.0045));
      const wireGap = Math.max(4, Math.round(holeW * 0.42));

      for (let i = 0; i < loopCount; i++) {
        const cx =
          loopCount === 1
            ? paperX + paperW / 2
            : marginHoleX + (spanW * i) / (loopCount - 1);
        const hx = cx - holeW / 2;
        const hy = holeY - holeH / 2;

        // Lubang punch
        ctx.save();
        drawRoundedRectPath(ctx, hx, hy, holeW, holeH, holeRadius);
        ctx.fillStyle = "#262930";
        ctx.fill();
        ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
        ctx.lineWidth = Math.max(1, wireThickness * 0.25);
        ctx.stroke();
        ctx.restore();

        // Twin-loop wire (2 kawat paralel per lubang)
        for (const offset of [-wireGap / 2, wireGap / 2]) {
          const wx = cx + offset;
          const topX = wx - wireThickness * 0.35;

          // Bayangan jatuh kawat pada kertas
          ctx.save();
          ctx.strokeStyle = "rgba(0, 0, 0, 0.28)";
          ctx.lineWidth = wireThickness;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(topX + wireThickness * 0.9, wireTopY + wireThickness * 0.8);
          ctx.bezierCurveTo(
            topX + wireThickness * 1.5,
            paperY - wireThickness,
            wx + wireThickness * 1.1,
            holeY - holeH * 0.4,
            wx + wireThickness * 0.7,
            holeY + holeH * 0.15,
          );
          ctx.stroke();
          ctx.restore();

          // Badan kawat hitam metalik
          const wireGrad = ctx.createLinearGradient(
            wx - wireThickness,
            wireTopY,
            wx + wireThickness,
            holeY,
          );
          wireGrad.addColorStop(0, "#111317");
          wireGrad.addColorStop(0.45, "#4b5260");
          wireGrad.addColorStop(1, "#16191e");

          ctx.save();
          ctx.strokeStyle = wireGrad;
          ctx.lineWidth = wireThickness;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(topX, wireTopY);
          ctx.bezierCurveTo(
            topX + wireThickness * 0.6,
            paperY - wireThickness * 1.2,
            wx + wireThickness * 0.3,
            holeY - holeH * 0.4,
            wx,
            holeY + holeH * 0.1,
          );
          ctx.stroke();

          // Highlight metalik tipis
          ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
          ctx.lineWidth = Math.max(1, wireThickness * 0.24);
          ctx.beginPath();
          ctx.moveTo(topX - wireThickness * 0.18, wireTopY + wireThickness * 0.2);
          ctx.bezierCurveTo(
            topX + wireThickness * 0.3,
            paperY - wireThickness * 1.2,
            wx + wireThickness * 0.05,
            holeY - holeH * 0.45,
            wx - wireThickness * 0.15,
            holeY - holeH * 0.05,
          );
          ctx.stroke();
          ctx.restore();
        }
      }
    } else if (frameStyle === "taped") {
      const boardPad = Math.round(minArt * 0.08);
      const paperPad = Math.round(minArt * 0.065);
      const paperW = artW + paperPad * 2;
      const paperH = artH + paperPad * 2;
      const totalW = paperW + boardPad * 2;
      const totalH = paperH + boardPad * 2;

      canvas.width = totalW;
      canvas.height = totalH;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D tidak tersedia.");

      // Papan gambar kraft/kayu hangat (#c9b18f)
      const boardGrad = ctx.createRadialGradient(
        totalW * 0.5,
        totalH * 0.45,
        minArt * 0.15,
        totalW * 0.5,
        totalH * 0.5,
        Math.max(totalW, totalH) * 0.8,
      );
      boardGrad.addColorStop(0, "#d2bc9c");
      boardGrad.addColorStop(1, "#b89d79");
      ctx.fillStyle = boardGrad;
      ctx.fillRect(0, 0, totalW, totalH);

      const boardPattern = createPaperTexturePattern(ctx, true);
      if (boardPattern) {
        ctx.save();
        ctx.fillStyle = boardPattern;
        ctx.fillRect(0, 0, totalW, totalH);
        ctx.restore();
      }

      const paperX = boardPad;
      const paperY = boardPad;

      // Kertas gambar putih (#fcfcfa) dengan bayangan jatuh ke papan
      ctx.save();
      ctx.shadowColor = "rgba(65, 48, 25, 0.28)";
      ctx.shadowBlur = Math.round(minArt * 0.032);
      ctx.shadowOffsetX = Math.round(minArt * 0.005);
      ctx.shadowOffsetY = Math.round(minArt * 0.012);
      drawTexturedPaper(ctx, paperX, paperY, paperW, paperH, "#fcfcfa", false);
      ctx.restore();

      const artX = paperX + paperPad;
      const artY = paperY + paperPad;
      ctx.fillStyle = doc.settings.background || "#ffffff";
      ctx.fillRect(artX, artY, artW, artH);
      ctx.drawImage(img, artX, artY, artW, artH);

      // Masking tape krem semi-transparan bertepi bergerigi di keempat sudut
      const tapeLen = Math.max(48, Math.round(minArt * 0.16));
      const tapeWidth = Math.max(18, Math.round(minArt * 0.042));

      drawMaskingTapeStrip(
        ctx,
        paperX + paperPad * 0.15,
        paperY + paperPad * 0.15,
        tapeLen,
        tapeWidth,
        -Math.PI / 4 + 0.05,
        1,
      );
      drawMaskingTapeStrip(
        ctx,
        paperX + paperW - paperPad * 0.15,
        paperY + paperPad * 0.15,
        tapeLen,
        tapeWidth,
        Math.PI / 4 - 0.04,
        2,
      );
      drawMaskingTapeStrip(
        ctx,
        paperX + paperPad * 0.15,
        paperY + paperH - paperPad * 0.15,
        tapeLen,
        tapeWidth,
        Math.PI / 4 + 0.03,
        3,
      );
      drawMaskingTapeStrip(
        ctx,
        paperX + paperW - paperPad * 0.15,
        paperY + paperH - paperPad * 0.15,
        tapeLen,
        tapeWidth,
        -Math.PI / 4 - 0.05,
        4,
      );
    } else {
      // "drafting": Kertas Etiket Tugas
      const deskPad = Math.round(minArt * 0.065);
      const sheetPadSide = Math.round(minArt * 0.075);
      const sheetPadTop = Math.round(minArt * 0.075);
      const etiketH = Math.max(68, Math.round(minArt * 0.11));
      const sheetPadBottom = Math.round(minArt * 0.065) + etiketH;

      const sheetW = artW + sheetPadSide * 2;
      const sheetH = artH + sheetPadTop + sheetPadBottom;
      const totalW = sheetW + deskPad * 2;
      const totalH = sheetH + deskPad * 2;

      canvas.width = totalW;
      canvas.height = totalH;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D tidak tersedia.");

      drawStudioDeskBackground(ctx, totalW, totalH);

      const sheetX = deskPad;
      const sheetY = deskPad;

      // Lembar kertas gambar putih bertekstur di atas meja studio
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.38)";
      ctx.shadowBlur = Math.round(minArt * 0.04);
      ctx.shadowOffsetY = Math.round(minArt * 0.015);
      drawTexturedPaper(ctx, sheetX, sheetY, sheetW, sheetH, "#fcfcfa", false);
      ctx.restore();

      const artX = sheetX + sheetPadSide;
      const artY = sheetY + sheetPadTop;

      // Karya
      ctx.fillStyle = doc.settings.background || "#ffffff";
      ctx.fillRect(artX, artY, artW, artH);
      ctx.drawImage(img, artX, artY, artW, artH);

      // Garis tepi drawing pen tipis (#334155)
      const borderInset = Math.round(sheetPadSide * 0.42);
      const bx = sheetX + borderInset;
      const by = sheetY + borderInset;
      const bw = sheetW - borderInset * 2;
      const bh = sheetH - borderInset * 2;

      ctx.strokeStyle = "#334155";
      ctx.lineWidth = Math.max(1.5, Math.round(minArt * 0.0018));
      ctx.strokeRect(bx, by, bw, bh);

      // Kotak etiket kecil rapi di pojok kanan bawah
      const boxW = Math.min(Math.round(bw * 0.46), Math.max(260, Math.round(minArt * 0.42)));
      const boxH = Math.round(etiketH * 0.88);
      const boxX = bx + bw - boxW;
      const boxY = by + bh - boxH;
      const row1H = Math.round(boxH * 0.42);
      const row2H = Math.round(boxH * 0.30);

      ctx.fillStyle = "#fcfcfa";
      ctx.fillRect(boxX, boxY, boxW, boxH);
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = Math.max(1.4, Math.round(minArt * 0.0016));
      ctx.strokeRect(boxX, boxY, boxW, boxH);

      // Garis pemisah horizontal etiket
      ctx.lineWidth = Math.max(1, Math.round(minArt * 0.0011));
      ctx.beginPath();
      ctx.moveTo(boxX, boxY + row1H);
      ctx.lineTo(boxX + boxW, boxY + row1H);
      ctx.moveTo(boxX, boxY + row1H + row2H);
      ctx.lineTo(boxX + boxW, boxY + row1H + row2H);
      ctx.stroke();

      const textPadX = Math.max(8, Math.round(boxW * 0.035));
      const titleFont = Math.max(13, Math.round(boxH * 0.21));
      const metaFont = Math.max(10, Math.round(boxH * 0.145));
      const creditFont = Math.max(9, Math.round(boxH * 0.13));

      ctx.fillStyle = "#0f172a";
      ctx.font = `600 ${titleFont}px 'DM Sans', system-ui, sans-serif`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(
        doc.settings.name || "Untitled Nirmana",
        boxX + textPadX,
        boxY + row1H * 0.52,
        boxW - textPadX * 2,
      );

      const dateText = new Date().toLocaleDateString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
      ctx.fillStyle = "#334155";
      ctx.font = `500 ${metaFont}px ui-monospace, Menlo, monospace`;
      ctx.fillText(dateText, boxX + textPadX, boxY + row1H + row2H * 0.52);

      ctx.textAlign = "right";
      ctx.fillText(
        `${width}×${height} MM · ${dpi} DPI`,
        boxX + boxW - textPadX,
        boxY + row1H + row2H * 0.52,
      );

      ctx.textAlign = "left";
      ctx.fillStyle = "#475569";
      ctx.font = `600 ${creditFont}px ui-monospace, Menlo, monospace`;
      ctx.fillText(
        "NIRMANA STUDIO · BY AISPORA",
        boxX + textPadX,
        boxY + row1H + row2H + (boxH - row1H - row2H) * 0.52,
      );
    }

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Gagal membuat PNG Bingkai."));
      }, "image/png");
    });

    const suffix = frameStyle === "gallery" ? "framed" : `framed-${frameStyle}`;
    triggerDownload(pngBlob, `${getSafeFilename(doc.settings.name)}-${suffix}.png`);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}
