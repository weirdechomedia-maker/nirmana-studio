import type {
  DocumentLayer,
  DocumentObject,
  GradientDirection,
  GradientFill,
  PolygonPoint,
} from "../types/document";
import { normalizeHexColor } from "./stage1ColorLayer.js";
import { opticalDeformPointsWithWasm } from "./wasmEngine";

export type AutoShadingMode = "bevel-gradient" | "directional-layers" | "both";

export type DynamicDeformMode =
  | "wave-h"
  | "wave-v"
  | "ripple"
  | "bulge"
  | "pinch"
  | "swirl";

export const AUTO_SHADING_SHADOW_LAYER = "Auto-Shading Shadow";
export const AUTO_SHADING_OVERLAY_LAYER = "Auto-Shading 3D Light";
export const AUTO_SHADING_HIGHLIGHT_LAYER = "Auto-Shading Highlight";

const SYSTEM_EFFECT_LAYER_NAMES = new Set([
  AUTO_SHADING_SHADOW_LAYER.toLowerCase(),
  AUTO_SHADING_OVERLAY_LAYER.toLowerCase(),
  AUTO_SHADING_HIGHLIGHT_LAYER.toLowerCase(),
  "pencahayaan (lighting)",
  "bayangan 3d (shadow)",
]);

export const AUTO_SHADING_MODES: readonly {
  id: AutoShadingMode;
  label: string;
  desc: string;
}[] = [
  {
    id: "bevel-gradient",
    label: "Gradien 3D",
    desc: "Highlight & bayangan halus otomatis pada tiap bidang sesuai arah cahaya",
  },
  {
    id: "directional-layers",
    label: "Bayangan + Sorot",
    desc: "Membuat bayangan jatuh lembut & rim highlight pada layer efek terpisah",
  },
  {
    id: "both",
    label: "Kombinasi 3D",
    desc: "Gabungan Gradien 3D tiap bidang + bayangan jatuh & kilau tepi",
  },
];

export const LIGHT_DIRECTION_PRESETS: readonly {
  id: string;
  icon: string;
  label: string;
  angleDeg: number; // arah panah = arah jatuhnya sinar & bayangan (terang di pangkal, shadow di ujung panah)
  gradientDir: Exclude<GradientDirection, "radial">;
}[] = [
  { id: "nw", icon: "↖", label: "Arah Kiri Atas ↖ (bayangan di kiri atas)", angleDeg: 225, gradientDir: "diag-nw" },
  { id: "n", icon: "↑", label: "Arah Atas ↑ (bayangan di atas)", angleDeg: 270, gradientDir: "linear-up" },
  { id: "ne", icon: "↗", label: "Arah Kanan Atas ↗ (bayangan di kanan atas)", angleDeg: 315, gradientDir: "diag-135" },
  { id: "w", icon: "←", label: "Arah Kiri ← (bayangan di kiri)", angleDeg: 180, gradientDir: "linear-left" },
  { id: "e", icon: "→", label: "Arah Kanan → (bayangan di kanan)", angleDeg: 0, gradientDir: "linear-h" },
  { id: "sw", icon: "↙", label: "Arah Kiri Bawah ↙ (bayangan di kiri bawah)", angleDeg: 135, gradientDir: "diag-sw" },
  { id: "s", icon: "↓", label: "Arah Bawah ↓ (bayangan di bawah)", angleDeg: 90, gradientDir: "linear-v" },
  { id: "se", icon: "↘", label: "Arah Kanan Bawah ↘ (bayangan di kanan bawah)", angleDeg: 45, gradientDir: "diag-45" },
];

export const DYNAMIC_DEFORM_MODES: readonly {
  id: DynamicDeformMode;
  label: string;
  desc: string;
}[] = [
  { id: "wave-h", label: "Gelombang ↔", desc: "Riak gelombang horizontal Op-Art" },
  { id: "wave-v", label: "Gelombang ↕", desc: "Riak gelombang vertikal mengalir" },
  { id: "ripple", label: "Riak ◎", desc: "Gelombang melingkar konsentris dari pusat" },
  { id: "bulge", label: "Cembung", desc: "Efek lensa cembung 3D mengembung" },
  { id: "pinch", label: "Cekung", desc: "Efek tarikan cekung ke pusat kanvas" },
  { id: "swirl", label: "Pusaran", desc: "Distorsi pilinan spiral optik" },
];

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const norm = normalizeHexColor(hex);
  if (!norm) return null;
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const h = (n: number) => clampByte(n).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

export function tintHex(hex: string, amount: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return "#ffffff";
  const t = Math.max(0, Math.min(1, amount));
  return rgbToHex(
    rgb.r + (255 - rgb.r) * t,
    rgb.g + (255 - rgb.g) * t,
    rgb.b + (255 - rgb.b) * t,
  );
}

export function shadeHex(hex: string, amount: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return "#09090b";
  const t = Math.max(0, Math.min(1, amount));
  return rgbToHex(rgb.r * (1 - t), rgb.g * (1 - t), rgb.b * (1 - t));
}

function hasVisibleFill(obj: DocumentObject): boolean {
  if (obj.fillGradient) return true;
  return Boolean(obj.fill && obj.fill !== "none");
}

function rotatePointAround(
  pt: PolygonPoint,
  pivotX: number,
  pivotY: number,
  deg: number,
): PolygonPoint {
  if (!deg) return pt;
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt.x - pivotX;
  const dy = pt.y - pivotY;
  return {
    x: pivotX + dx * cos - dy * sin,
    y: pivotY + dx * sin + dy * cos,
  };
}

export interface Auto3DShadingOptions {
  lightDirId: string;
  mode: AutoShadingMode;
  intensity: number; // 0.2 .. 1.0
  shadowDistanceMm: number; // 1 .. 8
  genId: () => string;
}

export interface Auto3DShadingResult {
  objects: DocumentObject[];
  layers: DocumentLayer[];
  shadedCount: number;
  createdEffectsCount: number;
}

export function computeAuto3DShading(
  objects: readonly DocumentObject[],
  layers: readonly DocumentLayer[],
  targetIds: ReadonlySet<string>,
  options: Auto3DShadingOptions,
): Auto3DShadingResult {
  const preset =
    LIGHT_DIRECTION_PRESETS.find((p) => p.id === options.lightDirId) ??
    LIGHT_DIRECTION_PRESETS[7]; // default "se" (↘)
  const intensity = Math.max(0.2, Math.min(1, options.intensity));
  const dist = Math.max(0.8, Math.min(10, options.shadowDistanceMm));

  const rad = (preset.angleDeg * Math.PI) / 180;
  const dx = Number((Math.cos(rad) * dist).toFixed(2));
  const dy = Number((Math.sin(rad) * dist).toFixed(2));
  const hDx = Number((-Math.cos(rad) * dist * 0.25).toFixed(2));
  const hDy = Number((-Math.sin(rad) * dist * 0.25).toFixed(2));

  // Identifikasi layer efek sistem agar tidak pernah mem-shading bayangannya sendiri
  const effectLayerIds = new Set(
    layers
      .filter((l) => SYSTEM_EFFECT_LAYER_NAMES.has(l.name.toLowerCase()))
      .map((l) => l.id),
  );
  const prevAutoLayerIds = new Set(
    layers
      .filter((l) => {
        const nm = l.name.toLowerCase();
        return (
          nm === AUTO_SHADING_SHADOW_LAYER.toLowerCase() ||
          nm === AUTO_SHADING_OVERLAY_LAYER.toLowerCase() ||
          nm === AUTO_SHADING_HIGHLIGHT_LAYER.toLowerCase()
        );
      })
      .map((l) => l.id),
  );

  // Bersihkan objek Auto-Shading lama agar re-apply ganti arah cahaya selalu bersih & tidak menumpuk
  const cleanObjects = objects.filter(
    (obj) => !obj.layerId || !prevAutoLayerIds.has(obj.layerId),
  );

  const eligibleTargets = cleanObjects.filter(
    (obj) =>
      targetIds.has(obj.id) &&
      (!obj.layerId || !effectLayerIds.has(obj.layerId)) &&
      hasVisibleFill(obj) &&
      (obj.type === "rectangle" || obj.type === "polygon" || obj.type === "circle"),
  );

  if (eligibleTargets.length === 0) {
    return {
      objects: cleanObjects,
      layers: [...layers],
      shadedCount: 0,
      createdEffectsCount: 0,
    };
  }

  const applyBevelOverlay =
    options.mode === "bevel-gradient" || options.mode === "both";
  const applyDirectionalLayers =
    options.mode === "directional-layers" || options.mode === "both";

  let nextLayers = [...layers];
  const findOrMakeLayer = (
    name: string,
    blendMode: "multiply" | "screen" | "overlay",
    atBottom: boolean,
  ): DocumentLayer => {
    const existing = nextLayers.find(
      (l) => l.name.toLowerCase() === name.toLowerCase() && !l.locked,
    );
    if (existing) {
      if (existing.blendMode !== blendMode) {
        nextLayers = nextLayers.map((l) =>
          l.id === existing.id ? { ...l, blendMode } : l,
        );
      }
      return { ...existing, blendMode };
    }
    const created: DocumentLayer = {
      id: options.genId(),
      name,
      visible: true,
      locked: false,
      order: atBottom
        ? nextLayers.length > 0
          ? Math.min(...nextLayers.map((l) => l.order)) - 1
          : 0
        : nextLayers.length > 0
          ? Math.max(...nextLayers.map((l) => l.order)) + 1
          : 1,
      blendMode,
    };
    nextLayers = atBottom ? [created, ...nextLayers] : [...nextLayers, created];
    nextLayers = nextLayers.map((l, idx) => ({ ...l, order: idx }));
    return created;
  };

  const shadowObjects: DocumentObject[] = [];
  const overlayObjects: DocumentObject[] = [];
  const highlightObjects: DocumentObject[] = [];

  // 1. Non-Destructive 3D Lighting Overlay (mempertahankan 100% warna cerah & multi-stop gradient asli!)
  if (applyBevelOverlay) {
    const overlayLayer = findOrMakeLayer(AUTO_SHADING_OVERLAY_LAYER, "overlay", false);
    const hiOp = Number((0.18 + intensity * 0.34).toFixed(2));
    const shOp = Number((0.14 + intensity * 0.28).toFixed(2));
    // Sorot putih hangat di pangkal panah -> transparan murni di tengah (warna asli 100% utuh!) -> bayangan indigo lembut di ujung panah
    const shadingGrad: GradientFill = {
      direction: preset.gradientDir,
      stops: [
        { offset: 0, color: "#fffef5", opacity: hiOp },
        { offset: 46, color: "#ffffff", opacity: 0 },
        { offset: 100, color: "#1e1b4b", opacity: shOp },
      ],
    };

    for (const obj of eligibleTargets) {
      if (obj.type === "rectangle") {
        overlayObjects.push({
          id: options.genId(),
          type: "rectangle",
          layerId: overlayLayer.id,
          x: obj.x,
          y: obj.y,
          width: obj.width,
          height: obj.height,
          fill: "none",
          fillGradient: shadingGrad,
          stroke: "none",
          opacity: 1,
          blendMode: "normal",
          rotation: obj.rotation,
          pivotX: obj.pivotX,
          pivotY: obj.pivotY,
        });
      } else if (obj.type === "polygon") {
        overlayObjects.push({
          id: options.genId(),
          type: "polygon",
          layerId: overlayLayer.id,
          points: obj.points.map((pt) => ({ ...pt })),
          fill: "none",
          fillGradient: shadingGrad,
          stroke: "none",
          opacity: 1,
          blendMode: "normal",
          rotation: obj.rotation,
          pivotX: obj.pivotX,
          pivotY: obj.pivotY,
        });
      } else if (obj.type === "circle") {
        overlayObjects.push({
          id: options.genId(),
          type: "circle",
          layerId: overlayLayer.id,
          cx: obj.cx,
          cy: obj.cy,
          radius: obj.radius,
          fill: "none",
          fillGradient: shadingGrad,
          stroke: "none",
          opacity: 1,
          blendMode: "normal",
        });
      }
    }
  }

  // 2. Directional Drop Shadow (bawah) & Crisp Rim Highlight (atas)
  if (applyDirectionalLayers) {
    const shadowLayer = findOrMakeLayer(AUTO_SHADING_SHADOW_LAYER, "multiply", true);
    const highlightLayer = findOrMakeLayer(AUTO_SHADING_HIGHLIGHT_LAYER, "screen", false);
    const shadowOpacity = Number((0.14 + intensity * 0.22).toFixed(2));
    const highlightOpacity = Number((0.18 + intensity * 0.26).toFixed(2));

    for (const obj of eligibleTargets) {
      if (obj.type === "rectangle") {
        shadowObjects.push({
          id: options.genId(),
          type: "rectangle",
          layerId: shadowLayer.id,
          x: Number((obj.x + dx).toFixed(2)),
          y: Number((obj.y + dy).toFixed(2)),
          width: obj.width,
          height: obj.height,
          fill: "#1e1b4b",
          stroke: "none",
          opacity: shadowOpacity,
          blendMode: "normal",
          rotation: obj.rotation,
          pivotX: obj.pivotX !== undefined ? obj.pivotX + dx : undefined,
          pivotY: obj.pivotY !== undefined ? obj.pivotY + dy : undefined,
        });
        highlightObjects.push({
          id: options.genId(),
          type: "rectangle",
          layerId: highlightLayer.id,
          x: Number((obj.x + hDx).toFixed(2)),
          y: Number((obj.y + hDy).toFixed(2)),
          width: obj.width,
          height: obj.height,
          fill: "none",
          stroke: "#fffbeb",
          strokeWidth: Number((0.4 + intensity * 0.65).toFixed(2)),
          opacity: highlightOpacity,
          blendMode: "normal",
          rotation: obj.rotation,
          pivotX: obj.pivotX !== undefined ? obj.pivotX + hDx : undefined,
          pivotY: obj.pivotY !== undefined ? obj.pivotY + hDy : undefined,
        });
      } else if (obj.type === "polygon") {
        shadowObjects.push({
          id: options.genId(),
          type: "polygon",
          layerId: shadowLayer.id,
          points: obj.points.map((pt) => ({
            x: Number((pt.x + dx).toFixed(2)),
            y: Number((pt.y + dy).toFixed(2)),
          })),
          fill: "#1e1b4b",
          stroke: "none",
          opacity: shadowOpacity,
          blendMode: "normal",
          rotation: obj.rotation,
          pivotX: obj.pivotX !== undefined ? obj.pivotX + dx : undefined,
          pivotY: obj.pivotY !== undefined ? obj.pivotY + dy : undefined,
        });
        highlightObjects.push({
          id: options.genId(),
          type: "polygon",
          layerId: highlightLayer.id,
          points: obj.points.map((pt) => ({
            x: Number((pt.x + hDx).toFixed(2)),
            y: Number((pt.y + hDy).toFixed(2)),
          })),
          fill: "none",
          stroke: "#fffbeb",
          strokeWidth: Number((0.4 + intensity * 0.65).toFixed(2)),
          opacity: highlightOpacity,
          blendMode: "normal",
          rotation: obj.rotation,
          pivotX: obj.pivotX !== undefined ? obj.pivotX + hDx : undefined,
          pivotY: obj.pivotY !== undefined ? obj.pivotY + hDy : undefined,
        });
      } else if (obj.type === "circle") {
        shadowObjects.push({
          id: options.genId(),
          type: "circle",
          layerId: shadowLayer.id,
          cx: Number((obj.cx + dx).toFixed(2)),
          cy: Number((obj.cy + dy).toFixed(2)),
          radius: obj.radius,
          fill: "#1e1b4b",
          stroke: "none",
          opacity: shadowOpacity,
          blendMode: "normal",
        });
        highlightObjects.push({
          id: options.genId(),
          type: "circle",
          layerId: highlightLayer.id,
          cx: Number((obj.cx + hDx).toFixed(2)),
          cy: Number((obj.cy + hDy).toFixed(2)),
          radius: obj.radius,
          fill: "none",
          stroke: "#fffbeb",
          strokeWidth: Number((0.4 + intensity * 0.65).toFixed(2)),
          opacity: highlightOpacity,
          blendMode: "normal",
        });
      }
    }
  }

  return {
    objects: [...shadowObjects, ...cleanObjects, ...overlayObjects, ...highlightObjects],
    layers: nextLayers,
    shadedCount: overlayObjects.length,
    createdEffectsCount: shadowObjects.length + overlayObjects.length + highlightObjects.length,
  };
}

function warpPoint(
  pt: PolygonPoint,
  mode: DynamicDeformMode,
  strength: number,
  frequency: number,
  canvasWidth: number,
  canvasHeight: number,
): PolygonPoint {
  const cx = canvasWidth / 2;
  const cy = canvasHeight / 2;
  const maxR = Math.max(10, Math.hypot(cx, cy));
  const dx = pt.x - cx;
  const dy = pt.y - cy;
  const dist = Math.hypot(dx, dy);
  const normR = Math.min(1, dist / maxR);
  const amp = Math.min(canvasWidth, canvasHeight) * 0.085 * strength;

  if (mode === "wave-h") {
    const phase = (pt.y / Math.max(10, canvasHeight)) * Math.PI * 2 * frequency;
    return {
      x: Number((pt.x + Math.sin(phase) * amp).toFixed(2)),
      y: Number(pt.y.toFixed(2)),
    };
  }

  if (mode === "wave-v") {
    const phase = (pt.x / Math.max(10, canvasWidth)) * Math.PI * 2 * frequency;
    return {
      x: Number(pt.x.toFixed(2)),
      y: Number((pt.y + Math.sin(phase) * amp).toFixed(2)),
    };
  }

  if (mode === "ripple") {
    if (dist < 1e-4) return { x: Number(pt.x.toFixed(2)), y: Number(pt.y.toFixed(2)) };
    const wave = Math.sin(normR * Math.PI * 2 * frequency) * amp * (1 - normR * 0.35);
    const ux = dx / dist;
    const uy = dy / dist;
    return {
      x: Number((pt.x + ux * wave).toFixed(2)),
      y: Number((pt.y + uy * wave).toFixed(2)),
    };
  }

  if (mode === "bulge") {
    const factor = 1 + strength * 0.52 * Math.cos(normR * (Math.PI / 2));
    return {
      x: Number((cx + dx * factor).toFixed(2)),
      y: Number((cy + dy * factor).toFixed(2)),
    };
  }

  if (mode === "pinch") {
    const factor = Math.max(0.28, 1 - strength * 0.48 * Math.cos(normR * (Math.PI / 2)));
    return {
      x: Number((cx + dx * factor).toFixed(2)),
      y: Number((cy + dy * factor).toFixed(2)),
    };
  }

  // swirl
  const angle = strength * 1.45 * (1 - normR) * Math.max(0.75, frequency * 0.55);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    x: Number((cx + dx * cos - dy * sin).toFixed(2)),
    y: Number((cy + dx * sin + dy * cos).toFixed(2)),
  };
}

function subdivideClosedRing(points: readonly PolygonPoint[], stepsPerEdge = 5): PolygonPoint[] {
  if (points.length < 3) return [...points];
  const out: PolygonPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    for (let s = 0; s < stepsPerEdge; s++) {
      const t = s / stepsPerEdge;
      out.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      });
    }
  }
  return out;
}

export interface DynamicDeformOptions {
  mode: DynamicDeformMode;
  strength: number; // 0.1 .. 1.0
  frequency: number; // 1 .. 6
  canvasWidth: number;
  canvasHeight: number;
}

export function applyDynamicPatternDeformation(
  objects: readonly DocumentObject[],
  targetIds: ReadonlySet<string>,
  options: DynamicDeformOptions,
): DocumentObject[] {
  const strength = Math.max(0.1, Math.min(1, options.strength));
  const frequency = Math.max(1, Math.min(6, Math.round(options.frequency)));
  const w = (pt: PolygonPoint) =>
    warpPoint(pt, options.mode, strength, frequency, options.canvasWidth, options.canvasHeight);
  const warpBatch = (pts: PolygonPoint[]) =>
    opticalDeformPointsWithWasm(pts, options.mode, strength, frequency, options.canvasWidth, options.canvasHeight) ?? pts.map(w);

  return objects.map((obj) => {
    if (!targetIds.has(obj.id)) return obj;

    if (obj.type === "rectangle") {
      const rot = obj.rotation ?? 0;
      const px = obj.pivotX ?? obj.x + obj.width / 2;
      const py = obj.pivotY ?? obj.y + obj.height / 2;
      const corners: PolygonPoint[] = [
        { x: obj.x, y: obj.y },
        { x: obj.x + obj.width, y: obj.y },
        { x: obj.x + obj.width, y: obj.y + obj.height },
        { x: obj.x, y: obj.y + obj.height },
      ].map((c) => rotatePointAround(c, px, py, rot));
      const dense = warpBatch(subdivideClosedRing(corners, 5));
      return {
        id: obj.id,
        type: "polygon",
        layerId: obj.layerId,
        points: dense,
        fill: obj.fill,
        fillGradient: obj.fillGradient,
        stroke: obj.stroke,
        strokeWidth: obj.strokeWidth,
        opacity: obj.opacity,
        blendMode: obj.blendMode,
      };
    }

    if (obj.type === "polygon") {
      const rot = obj.rotation ?? 0;
      const px = obj.pivotX ?? 0;
      const py = obj.pivotY ?? 0;
      const worldPts = rot ? obj.points.map((p) => rotatePointAround(p, px, py, rot)) : obj.points;
      const dense = worldPts.length <= 12 ? subdivideClosedRing(worldPts, 4) : worldPts;
      return {
        ...obj,
        points: warpBatch(dense),
        rotation: 0,
      };
    }

    if (obj.type === "circle") {
      const segs = 24;
      const ring: PolygonPoint[] = Array.from({ length: segs }, (_, i) => {
        const a = (i / segs) * Math.PI * 2;
        return {
          x: obj.cx + Math.cos(a) * obj.radius,
          y: obj.cy + Math.sin(a) * obj.radius,
        };
      });
      return {
        id: obj.id,
        type: "polygon",
        layerId: obj.layerId,
        points: warpBatch(ring),
        fill: obj.fill,
        fillGradient: obj.fillGradient,
        stroke: obj.stroke,
        strokeWidth: obj.strokeWidth,
        opacity: obj.opacity,
        blendMode: obj.blendMode,
      };
    }

    if (obj.type === "line") {
      // Subdivisi garis lurus menjadi 16 segmen kurva halus agar benar-benar melengkung optik!
      const rot = obj.rotation ?? 0;
      const px = obj.pivotX ?? (obj.x1 + obj.x2) / 2;
      const py = obj.pivotY ?? (obj.y1 + obj.y2) / 2;
      const a = rotatePointAround({ x: obj.x1, y: obj.y1 }, px, py, rot);
      const b = rotatePointAround({ x: obj.x2, y: obj.y2 }, px, py, rot);
      const segs = 16;
      const curvedPts: PolygonPoint[] = Array.from({ length: segs + 1 }, (_, i) => {
        const t = i / segs;
        return w({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      });
      return {
        id: obj.id,
        type: "brush",
        layerId: obj.layerId,
        points: curvedPts,
        stroke: obj.stroke ?? "#202820",
        strokeWidth: obj.strokeWidth ?? 0.7,
        blur: 0,
        texture: "smooth",
        opacity: obj.opacity,
        blendMode: obj.blendMode,
      };
    }

    if (obj.type === "point") {
      const p = w({ x: obj.x, y: obj.y });
      return { ...obj, x: p.x, y: p.y };
    }

    if (obj.type === "arc") {
      const p1 = w({ x: obj.x1, y: obj.y1 });
      const pm = w({ x: obj.xm, y: obj.ym });
      const p2 = w({ x: obj.x2, y: obj.y2 });
      return { ...obj, x1: p1.x, y1: p1.y, xm: pm.x, ym: pm.y, x2: p2.x, y2: p2.y };
    }

    if (obj.type === "brush") {
      return { ...obj, points: obj.points.map(w) };
    }

    if (obj.type === "text") {
      const p = w({ x: obj.x, y: obj.y });
      return { ...obj, x: p.x, y: p.y };
    }

    return obj;
  });
}
