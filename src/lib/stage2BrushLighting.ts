import type {
  BlendMode,
  BrushLightingPreset,
  BrushObject,
  BrushTexture,
  DocumentLayer,
  DocumentObject,
  PolygonPoint,
} from "../types/document";
import { normalizeHexColor } from "./stage1ColorLayer.js";

export const BRUSH_TEXTURES: readonly {
  id: BrushTexture;
  label: string;
  desc: string;
}[] = [
  { id: "smooth", label: "Halus", desc: "Pena pita meruncing halus (pressure-taper)" },
  { id: "charcoal", label: "Arang", desc: "Goresan arang berbutir organik dengan ujung meruncing" },
  { id: "spray", label: "Airbrush", desc: "Sapuan radial super lembut seperti airbrush studio" },
  { id: "ink", label: "Tinta", desc: "Pena tinta kaligrafi berserat dengan ujung lancip" },
  { id: "glow", label: "Cahaya 3D", desc: "Optical Bloom 3-lapis: pendaran luas + korona + inti cahaya" },
  { id: "invert", label: "Inversi", desc: "Mode Invert: warna berubah otomatis saat 2 goresan bertemu (kustom warna)" },
];

export const BRUSH_LIGHTING_MODES: readonly {
  id: BrushLightingPreset;
  label: string;
  defaultColor: string;
  defaultTexture: BrushTexture;
  defaultBlur: number;
  defaultOpacity: number;
  blendMode: BlendMode;
  layerName: string;
  layerBlendMode: BlendMode;
}[] = [
  {
    id: "none",
    label: "Pena Solid",
    defaultColor: "#1a1a1a",
    defaultTexture: "smooth",
    defaultBlur: 0,
    defaultOpacity: 1,
    blendMode: "normal",
    layerName: "",
    layerBlendMode: "normal",
  },
  {
    id: "shadow",
    label: "Shadow 3D",
    defaultColor: "#0f172a",
    defaultTexture: "spray",
    defaultBlur: 3.5,
    defaultOpacity: 0.42,
    blendMode: "multiply",
    layerName: "Bayangan 3D (Shadow)",
    layerBlendMode: "multiply",
  },
  {
    id: "highlight",
    label: "Sorot Cahaya",
    defaultColor: "#ffe8a3",
    defaultTexture: "glow",
    defaultBlur: 3.5,
    defaultOpacity: 0.85,
    blendMode: "screen",
    layerName: "Pencahayaan (Lighting)",
    layerBlendMode: "screen",
  },
  {
    id: "rim",
    label: "Rim Light",
    defaultColor: "#ffffff",
    defaultTexture: "glow",
    defaultBlur: 1.4,
    defaultOpacity: 0.92,
    blendMode: "screen",
    layerName: "Pencahayaan (Lighting)",
    layerBlendMode: "screen",
  },
];

export interface BrushFilterSpec {
  id: string;
  texture: BrushTexture;
  blur: number;
  intensity: number;
}

export interface AirbrushDabSpec {
  id: string;
  color: string;
  softness: number; // 0.1..1
}

export function isValidBrushTexture(value: unknown): value is BrushTexture {
  return (
    value === "smooth" ||
    value === "charcoal" ||
    value === "spray" ||
    value === "ink" ||
    value === "glow" ||
    value === "invert"
  );
}

export function isValidBrushLightingPreset(
  value: unknown,
): value is BrushLightingPreset {
  return (
    value === "none" ||
    value === "highlight" ||
    value === "shadow" ||
    value === "rim"
  );
}

export function normalizeBrushTexture(texture?: BrushTexture): BrushTexture {
  return isValidBrushTexture(texture) ? texture : "smooth";
}

export function normalizeTextureIntensity(intensity?: number): number {
  if (typeof intensity !== "number" || !Number.isFinite(intensity)) return 0.65;
  return Math.max(0.1, Math.min(1, Number(intensity.toFixed(2))));
}

function parseHexBytes(hex: string): [number, number, number] {
  const norm = normalizeHexColor(hex) ?? "#000000";
  return [
    parseInt(norm.slice(1, 3), 16),
    parseInt(norm.slice(3, 5), 16),
    parseInt(norm.slice(5, 7), 16),
  ];
}

function bytesToHex(r: number, g: number, b: number): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

/**
 * Menghitung warna stroke internal untuk mix-blend-mode: difference
 * agar 1 goresan tampil tepat sebagai `visibleColor` di atas `canvasBg`,
 * dan otomatis berbalik warna saat 2 goresan saling bertemu (mis. Hitam + Hitam -> Putih).
 */
export function computeInvertBlendColor(visibleColor: string, canvasBg = "#ffffff"): string {
  const [vr, vg, vb] = parseHexBytes(visibleColor);
  const [br, bg, bb] = parseHexBytes(canvasBg);
  return bytesToHex(Math.abs(br - vr), Math.abs(bg - vg), Math.abs(bb - vb));
}

/** Memprediksi warna yang muncul pada area pertemuan 2 goresan Kuas Inversi. */
export function computeInvertIntersectionColor(
  visibleColor: string,
  canvasBg = "#ffffff",
  softExclusion = false,
): string {
  const [vr, vg, vb] = parseHexBytes(visibleColor);
  const [dr, dg, db] = parseHexBytes(computeInvertBlendColor(visibleColor, canvasBg));
  if (softExclusion) {
    const ex = (a: number, b: number) => a + b - (2 * a * b) / 255;
    return bytesToHex(ex(vr, dr), ex(vg, dg), ex(vb, db));
  }
  return bytesToHex(Math.abs(vr - dr), Math.abs(vg - dg), Math.abs(vb - db));
}

/** Mencerahkan warna hex menuju putih untuk inti pijar cahaya (incandescent core). */
export function lightenForCore(hex: string, amount = 0.82): string {
  const norm = normalizeHexColor(hex);
  if (!norm) return "#ffffff";
  const r = parseInt(norm.slice(1, 3), 16);
  const g = parseInt(norm.slice(3, 5), 16);
  const b = parseInt(norm.slice(5, 7), 16);
  const t = Math.max(0, Math.min(1, amount));
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r + (255 - r) * t)}${toHex(g + (255 - g) * t)}${toHex(b + (255 - b) * t)}`;
}

/**
 * Membangun path SVG pita meruncing (tapered ribbon polygon) agar awal & akhir goresan
 * meruncing lembut layaknya stylus sensitif tekanan, bukan ujung bulat kaku seperti spidol.
 */
export function buildTaperedStrokePath(
  points: readonly PolygonPoint[],
  maxWidth: number,
  taperFraction = 0.24,
): string | null {
  if (points.length < 2 || maxWidth <= 0) return null;

  // Hitung panjang kumulatif
  const cumLen: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    cumLen.push(cumLen[i - 1] + d);
  }
  const totalLen = cumLen[cumLen.length - 1];
  if (totalLen < 0.05) return null;

  const leftSide: PolygonPoint[] = [];
  const rightSide: PolygonPoint[] = [];
  const tf = Math.max(0.08, Math.min(0.45, taperFraction));

  for (let i = 0; i < points.length; i++) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const mag = Math.hypot(tx, ty);
    if (mag < 1e-5) {
      tx = 1;
      ty = 0;
    } else {
      tx /= mag;
      ty /= mag;
    }
    const nx = -ty;
    const ny = tx;

    const u = cumLen[i] / totalLen;
    // Smoothstep taper di awal & akhir goresan
    let profile = 1;
    if (u < tf) {
      const k = u / tf;
      profile = k * k * (3 - 2 * k);
    } else if (u > 1 - tf) {
      const k = (1 - u) / tf;
      profile = k * k * (3 - 2 * k);
    }
    const halfW = Math.max(0.06, (maxWidth / 2) * (0.08 + 0.92 * profile));

    leftSide.push({
      x: Number((points[i].x + nx * halfW).toFixed(2)),
      y: Number((points[i].y + ny * halfW).toFixed(2)),
    });
    rightSide.push({
      x: Number((points[i].x - nx * halfW).toFixed(2)),
      y: Number((points[i].y - ny * halfW).toFixed(2)),
    });
  }

  const ring = [...leftSide, ...rightSide.reverse()];
  return (
    `M ${ring[0].x} ${ring[0].y} ` +
    ring
      .slice(1)
      .map((p) => `L ${p.x} ${p.y}`)
      .join(" ") +
    " Z"
  );
}

/**
 * Menyampel titik-titik merata sepanjang jalur kuas untuk Soft Airbrush radial dabs.
 */
export function sampleAirbrushDabs(
  points: readonly PolygonPoint[],
  strokeWidth: number,
  maxDabs = 140,
): { x: number; y: number; r: number; alpha: number }[] {
  if (points.length === 0) return [];
  const radius = Math.max(0.8, strokeWidth * 0.78);
  if (points.length === 1) {
    return [{ x: Number(points[0].x.toFixed(2)), y: Number(points[0].y.toFixed(2)), r: Number(radius.toFixed(2)), alpha: 0.32 }];
  }

  let totalLen = 0;
  for (let i = 1; i < points.length; i++) {
    totalLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  if (totalLen < 0.05) {
    return [{ x: Number(points[0].x.toFixed(2)), y: Number(points[0].y.toFixed(2)), r: Number(radius.toFixed(2)), alpha: 0.32 }];
  }

  const desiredStep = Math.max(1.1, strokeWidth * 0.34);
  const count = Math.min(maxDabs, Math.max(2, Math.ceil(totalLen / desiredStep) + 1));
  const step = totalLen / (count - 1);

  const dabs: { x: number; y: number; r: number; alpha: number }[] = [];
  let segIdx = 0;
  let segStartDist = 0;

  for (let k = 0; k < count; k++) {
    const targetDist = k * step;
    while (segIdx < points.length - 2) {
      const segLen = Math.hypot(
        points[segIdx + 1].x - points[segIdx].x,
        points[segIdx + 1].y - points[segIdx].y,
      );
      if (segStartDist + segLen >= targetDist) break;
      segStartDist += segLen;
      segIdx++;
    }
    const a = points[segIdx];
    const b = points[segIdx + 1];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    const t = segLen > 1e-5 ? Math.max(0, Math.min(1, (targetDist - segStartDist) / segLen)) : 0;

    const u = k / Math.max(1, count - 1);
    const edgeFade = Math.min(1, u / 0.16, (1 - u) / 0.16);
    const r = Number((radius * (0.65 + 0.35 * edgeFade)).toFixed(2));
    const alpha = Number((0.14 + 0.18 * edgeFade).toFixed(3));

    dabs.push({
      x: Number((a.x + (b.x - a.x) * t).toFixed(2)),
      y: Number((a.y + (b.y - a.y) * t).toFixed(2)),
      r,
      alpha,
    });
  }
  return dabs;
}

export function getAirbrushGradientId(color: string, softness = 0.65): string {
  const norm = (normalizeHexColor(color) ?? "#1a1a1a").replace("#", "");
  const softPct = Math.round(normalizeTextureIntensity(softness) * 100);
  return `nirmana-airbrush-${norm}-s${softPct}`;
}

export function buildAirbrushGradientSvgMarkup(spec: AirbrushDabSpec): string {
  const midStop = Math.round(30 + (1 - spec.softness) * 28);
  const midOpacity = Number((0.35 + (1 - spec.softness) * 0.25).toFixed(2));
  return `<radialGradient id="${spec.id}" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="${spec.color}" stop-opacity="1" /><stop offset="${midStop}%" stop-color="${spec.color}" stop-opacity="${midOpacity}" /><stop offset="100%" stop-color="${spec.color}" stop-opacity="0" /></radialGradient>`;
}

export function collectUniqueAirbrushGradients(
  objects: readonly DocumentObject[],
  liveBrush?: { texture?: BrushTexture; color: string; intensity?: number } | null,
): AirbrushDabSpec[] {
  const map = new Map<string, AirbrushDabSpec>();
  const add = (color: string, intensity?: number) => {
    const norm = normalizeHexColor(color) ?? "#1a1a1a";
    const softness = normalizeTextureIntensity(intensity);
    const id = getAirbrushGradientId(norm, softness);
    if (!map.has(id)) map.set(id, { id, color: norm, softness });
  };
  for (const obj of objects) {
    if (obj.type !== "brush") continue;
    if (obj.texture === "spray") {
      add(obj.stroke && obj.stroke !== "none" ? obj.stroke : "#1a1a1a", obj.textureIntensity);
    }
  }
  if (liveBrush && liveBrush.texture === "spray") {
    add(liveBrush.color, liveBrush.intensity);
  }
  return Array.from(map.values());
}

export function getBrushFilterSpec(
  texture?: BrushTexture,
  blur?: number,
  intensity?: number,
): BrushFilterSpec | null {
  const normTex = normalizeBrushTexture(texture);
  const normBlur =
    typeof blur === "number" && Number.isFinite(blur) && blur > 0
      ? Number(blur.toFixed(1))
      : 0;
  const normInt = normalizeTextureIntensity(intensity);

  // Airbrush (spray) menggunakan radial gradient dabs native tanpa filter blur berat
  if (normTex === "spray" || normTex === "invert") {
    return null;
  }

  if (normTex === "smooth" && normBlur <= 0) {
    return null;
  }

  const blurSlug = String(normBlur).replace(".", "_");
  const intPct = Math.round(normInt * 100);
  const id =
    normTex === "smooth"
      ? `nirmana-blur-${blurSlug}`
      : `nirmana-btex-${normTex}-i${intPct}-b${blurSlug}`;

  return {
    id,
    texture: normTex,
    blur: normBlur,
    intensity: normInt,
  };
}

export function getBloomLayerBlurIds(blur: number, intensity: number): {
  wideId: string;
  midId: string;
  wideStd: number;
  midStd: number;
} {
  const b = Math.max(1.2, blur || 2.8);
  const mult = 0.65 + normalizeTextureIntensity(intensity) * 0.85;
  const wideStd = Number((b * 1.45 * mult).toFixed(1));
  const midStd = Number((b * 0.52 * mult).toFixed(1));
  return {
    wideId: `nirmana-blur-${String(wideStd).replace(".", "_")}`,
    midId: `nirmana-blur-${String(midStd).replace(".", "_")}`,
    wideStd,
    midStd,
  };
}

export function buildBrushFilterSvgMarkup(spec: BrushFilterSpec): string {
  const { id, texture, blur, intensity } = spec;

  if (texture === "smooth") {
    return `<filter id="${id}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${blur}" /></filter>`;
  }

  if (texture === "charcoal") {
    const scale = Number((0.9 + intensity * 2.2).toFixed(2));
    const blurPart =
      blur > 0
        ? `<feGaussianBlur in="displaced" stdDeviation="${Number((blur * 0.45).toFixed(2))}" />`
        : "";
    return `<filter id="${id}" x="-35%" y="-35%" width="170%" height="170%"><feTurbulence type="fractalNoise" baseFrequency="0.78" numOctaves="3" seed="11" result="noise" /><feDisplacementMap in="SourceGraphic" in2="noise" scale="${scale}" xChannelSelector="R" yChannelSelector="G" result="displaced" />${blurPart}</filter>`;
  }

  if (texture === "ink") {
    const scale = Number((0.6 + intensity * 1.6).toFixed(2));
    const blurPart =
      blur > 0
        ? `<feGaussianBlur in="inked" stdDeviation="${Number((blur * 0.3).toFixed(2))}" />`
        : "";
    return `<filter id="${id}" x="-30%" y="-30%" width="160%" height="160%"><feTurbulence type="fractalNoise" baseFrequency="0.32" numOctaves="4" seed="5" result="fiber" /><feDisplacementMap in="SourceGraphic" in2="fiber" scale="${scale}" xChannelSelector="G" yChannelSelector="R" result="inked" />${blurPart}</filter>`;
  }

  // glow fallback single-filter (multi-pass bloom juga mendaftarkan wideStd & midStd)
  const haloStd = Number((Math.max(1.2, blur || 2.5) * (0.7 + intensity * 0.9)).toFixed(2));
  return `<filter id="${id}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur in="SourceGraphic" stdDeviation="${haloStd}" /></filter>`;
}

export function collectUniqueBrushFilters(
  objects: readonly DocumentObject[],
  liveSpec?: BrushFilterSpec | null,
  liveBloom?: { blur: number; intensity: number } | null,
): BrushFilterSpec[] {
  const map = new Map<string, BrushFilterSpec>();
  const register = (spec: BrushFilterSpec | null) => {
    if (spec && !map.has(spec.id)) map.set(spec.id, spec);
  };

  for (const obj of objects) {
    if (obj.type !== "brush") continue;
    const b = obj as BrushObject;
    if (b.texture === "glow") {
      const { wideId, midId, wideStd, midStd } = getBloomLayerBlurIds(
        b.blur ?? 2.8,
        b.textureIntensity ?? 0.65,
      );
      register({ id: wideId, texture: "smooth", blur: wideStd, intensity: 1 });
      register({ id: midId, texture: "smooth", blur: midStd, intensity: 1 });
    } else {
      register(getBrushFilterSpec(b.texture, b.blur, b.textureIntensity));
    }
  }

  if (liveSpec) register(liveSpec);
  if (liveBloom) {
    const { wideId, midId, wideStd, midStd } = getBloomLayerBlurIds(
      liveBloom.blur,
      liveBloom.intensity,
    );
    register({ id: wideId, texture: "smooth", blur: wideStd, intensity: 1 });
    register({ id: midId, texture: "smooth", blur: midStd, intensity: 1 });
  }
  return Array.from(map.values());
}

export function findOrCreateLightingLayer(
  layers: readonly DocumentLayer[],
  preset: Exclude<BrushLightingPreset, "none">,
  genId: () => string,
): { layers: DocumentLayer[]; targetLayer: DocumentLayer; created: boolean } {
  const meta =
    BRUSH_LIGHTING_MODES.find((m) => m.id === preset) ?? BRUSH_LIGHTING_MODES[2];
  const targetName = meta.layerName;

  const existing = layers.find(
    (l) => l.name.toLowerCase() === targetName.toLowerCase() && !l.locked,
  );
  if (existing) {
    const ensuredVisible = existing.visible
      ? [...layers]
      : layers.map((l) => (l.id === existing.id ? { ...l, visible: true } : l));
    return {
      layers: ensuredVisible,
      targetLayer: { ...existing, visible: true },
      created: false,
    };
  }

  const nextOrder =
    layers.length > 0 ? Math.max(...layers.map((l) => l.order)) + 1 : 0;
  const newLayer: DocumentLayer = {
    id: genId(),
    name: targetName,
    visible: true,
    locked: false,
    order: nextOrder,
    blendMode: meta.layerBlendMode,
  };
  return {
    layers: [...layers, newLayer],
    targetLayer: newLayer,
    created: true,
  };
}
