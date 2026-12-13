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

  const hasSvgTextureDefs =
    paperTexture === "sketch" ||
    paperTexture === "watercolor" ||
    paperTexture === "linen";
  const defsLines: string[] = [];
  if (
    uniqueBrushFilters.length > 0 ||
    uniqueAirbrushGradients.length > 0 ||
    uniqueGradients.length > 0 ||
    hasSvgTextureDefs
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

  if (
    paperTexture === "spiral" ||
    paperTexture === "taped" ||
    paperTexture === "drafting"
  ) {
    parts.push(
      `  <image href="/frames/frame-${paperTexture}.jpg" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" opacity="${paperTextureOpacity}" style="mix-blend-mode:multiply" />`,
    );
  } else if (paperTexture !== "none") {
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

    const paperTexture = doc.settings.paperTexture ?? "none";
    if (
      paperTexture === "spiral" ||
      paperTexture === "taped" ||
      paperTexture === "drafting"
    ) {
      const texOpacity = Math.max(
        0,
        Math.min(1, doc.settings.paperTextureOpacity ?? 0.22),
      );
      if (texOpacity > 0) {
        const texImg = await loadHtmlImage(`/frames/frame-${paperTexture}.jpg`);
        ctx.save();
        ctx.globalAlpha = texOpacity;
        ctx.globalCompositeOperation = "multiply";
        drawCoverImage(ctx, texImg, 0, 0, pixelW, pixelH);
        ctx.restore();
      }
    }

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

    const paperTexture = doc.settings.paperTexture ?? "none";
    if (
      paperTexture === "spiral" ||
      paperTexture === "taped" ||
      paperTexture === "drafting"
    ) {
      const texOpacity = Math.max(
        0,
        Math.min(1, doc.settings.paperTextureOpacity ?? 0.22),
      );
      if (texOpacity > 0) {
        const texImg = await loadHtmlImage(`/frames/frame-${paperTexture}.jpg`);
        ctx.save();
        ctx.globalAlpha = texOpacity;
        ctx.globalCompositeOperation = "multiply";
        drawCoverImage(ctx, texImg, 0, 0, pixelW, pixelH);
        ctx.restore();
      }
    }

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

type PhotoFrameStyle = Exclude<FramedPngStyle, "gallery">;

interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const PHOTO_FRAME_SLOTS: Record<PhotoFrameStyle, NormalizedRect> = {
  spiral: { x: 0.202, y: 0.233, w: 0.594, h: 0.593 },
  taped: { x: 0.165, y: 0.135, w: 0.67, h: 0.73 },
  drafting: { x: 0.172, y: 0.168, w: 0.656, h: 0.61 },
};

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Gagal memuat gambar: ${src}`));
    el.src = src;
  });
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  const sw = img.naturalWidth || img.width;
  const sh = img.naturalHeight || img.height;
  if (!sw || !sh) return;
  const scale = Math.max(dw / sw, dh / sh);
  const cropW = dw / scale;
  const cropH = dh / scale;
  const sx = (sw - cropW) / 2;
  const sy = (sh - cropH) / 2;
  ctx.drawImage(img, sx, sy, cropW, cropH, dx, dy, dw, dh);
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
    const img = await loadHtmlImage(svgUrl);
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
        `NIRMANA STUDIO · NIRMANASTUDY.MY.ID  (${width}×${height} MM)`,
        totalW - padSide,
        footerY,
      );
    } else {
      const baseImg = await loadHtmlImage(`/frames/frame-${frameStyle}.jpg`);
      const baseW = baseImg.naturalWidth || 864;
      const baseH = baseImg.naturalHeight || 1152;
      const slot = PHOTO_FRAME_SLOTS[frameStyle];

      // Skala kanvas mockup agar resolusi karya di dalam area margin tetap setara 300 DPI
      const neededScaleW = artW / (baseW * slot.w);
      const neededScaleH = artH / (baseH * slot.h);
      const targetScale = Math.max(1, Math.min(neededScaleW, neededScaleH));

      let totalW = Math.round(baseW * targetScale);
      let totalH = Math.round(baseH * targetScale);
      const maxCanvasDim = 6000;
      if (totalW > maxCanvasDim || totalH > maxCanvasDim) {
        const clamp = maxCanvasDim / Math.max(totalW, totalH);
        totalW = Math.max(1, Math.round(totalW * clamp));
        totalH = Math.max(1, Math.round(totalH * clamp));
      }

      canvas.width = totalW;
      canvas.height = totalH;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D tidak tersedia.");

      ctx.drawImage(baseImg, 0, 0, totalW, totalH);

      const slotX = slot.x * totalW;
      const slotY = slot.y * totalH;
      const slotW = slot.w * totalW;
      const slotH = slot.h * totalH;

      const fitScale = Math.min(slotW / artW, slotH / artH);
      const drawW = Math.round(artW * fitScale);
      const drawH = Math.round(artH * fitScale);
      const drawX = Math.round(slotX + (slotW - drawW) / 2);
      const drawY = Math.round(slotY + (slotH - drawH) / 2);

      // Blend karya dengan multiply agar serat kertas asli mockup tembus ke warna karya
      ctx.save();
      ctx.globalCompositeOperation = "multiply";
      ctx.drawImage(img, drawX, drawY, drawW, drawH);
      ctx.restore();

      if (frameStyle === "drafting") {
        const boxX = totalW * 0.647;
        const boxY = totalH * 0.795;
        const boxW = totalW * (0.846 - 0.647);
        const boxH = totalH * (0.851 - 0.795);
        const row1H = boxH * 0.41;
        const leftColW = boxW * 0.56;
        const rightColX = boxX + leftColW;
        const rightColW = boxW - leftColW;
        const padX = Math.max(6, Math.round(boxW * 0.04));

        const titleFont = Math.max(11, Math.round(boxH * 0.21));
        const subFont = Math.max(8, Math.round(boxH * 0.14));
        const metaFont = Math.max(7, Math.round(boxH * 0.125));

        const dateText = new Date().toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        });

        ctx.save();
        ctx.globalCompositeOperation = "multiply";
        ctx.textBaseline = "middle";

        ctx.fillStyle = "#1e293b";
        ctx.font = `600 ${titleFont}px 'DM Sans', system-ui, sans-serif`;
        ctx.textAlign = "left";
        ctx.fillText(
          doc.settings.name || "Untitled Nirmana",
          boxX + padX,
          boxY + row1H * 0.52,
          boxW - padX * 2,
        );

        ctx.fillStyle = "#334155";
        ctx.font = `600 ${subFont}px ui-monospace, Menlo, monospace`;
        ctx.fillText(
          "NIRMANA STUDIO",
          boxX + padX,
          boxY + row1H + (boxH - row1H) * 0.5,
          leftColW - padX * 2,
        );

        ctx.fillStyle = "#334155";
        ctx.font = `500 ${metaFont}px ui-monospace, Menlo, monospace`;
        ctx.textAlign = "center";
        ctx.fillText(
          dateText,
          rightColX + rightColW * 0.5,
          boxY + row1H + (boxH - row1H) * 0.26,
          rightColW - padX,
        );

        ctx.fillStyle = "#475569";
        ctx.fillText(
          `${width}×${height} MM`,
          rightColX + rightColW * 0.5,
          boxY + row1H + (boxH - row1H) * 0.74,
          rightColW - padX,
        );
        ctx.restore();
      }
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
