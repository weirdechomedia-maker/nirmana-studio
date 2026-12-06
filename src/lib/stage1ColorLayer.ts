import type {
  BlendMode,
  DocumentObject,
  GradientDirection,
  GradientFill,
  GradientStop,
} from "../types/document";

export const RECENT_COLORS_STORAGE_KEY = "nirmana_recent_colors_v1";
export const MAX_RECENT_COLORS = 12;

export const ALL_BLEND_MODES: readonly { id: BlendMode; label: string; shortLabel: string }[] = [
  { id: "normal", label: "Normal", shortLabel: "Normal" },
  { id: "multiply", label: "Multiply (Campur Pigmen)", shortLabel: "Multiply" },
  { id: "screen", label: "Screen (Campur Terang)", shortLabel: "Screen" },
  { id: "overlay", label: "Overlay (Kontras)", shortLabel: "Overlay" },
  { id: "difference", label: "Difference (Inversi)", shortLabel: "Difference" },
  { id: "exclusion", label: "Exclusion (Inversi Halus)", shortLabel: "Exclusion" },
];

export const GRADIENT_DIRECTIONS: readonly {
  id: GradientDirection;
  label: string;
  icon: string;
}[] = [
  { id: "diag-nw", label: "Sorot dari Kiri Atas ↖", icon: "↖" },
  { id: "linear-up", label: "Sorot dari Atas ↑", icon: "↑" },
  { id: "diag-135", label: "Sorot dari Kanan Atas ↗", icon: "↗" },
  { id: "linear-left", label: "Sorot dari Kiri ←", icon: "←" },
  { id: "radial", label: "Sorot Pusat (Radial 3D) ◎", icon: "◎" },
  { id: "linear-h", label: "Sorot dari Kanan →", icon: "→" },
  { id: "diag-sw", label: "Sorot dari Kiri Bawah ↙", icon: "↙" },
  { id: "linear-v", label: "Sorot dari Bawah ↓", icon: "↓" },
  { id: "diag-45", label: "Sorot dari Kanan Bawah ↘", icon: "↘" },
];

export const GRADIENT_PRESETS: readonly { name: string; gradient: GradientFill }[] = [
  {
    name: "Sunset",
    gradient: {
      direction: "diag-nw",
      stops: [
        { offset: 0, color: "#fef08a" },
        { offset: 50, color: "#f59e0b" },
        { offset: 100, color: "#dc2626" },
      ],
    },
  },
  {
    name: "Ocean",
    gradient: {
      direction: "diag-nw",
      stops: [
        { offset: 0, color: "#67e8f9" },
        { offset: 50, color: "#0ea5e9" },
        { offset: 100, color: "#1e3a8a" },
      ],
    },
  },
  {
    name: "Spora Lime",
    gradient: {
      direction: "diag-nw",
      stops: [
        { offset: 0, color: "#d9f99d" },
        { offset: 52, color: "#65a30d" },
        { offset: 100, color: "#14532d" },
      ],
    },
  },
  {
    name: "Op-Art 3D",
    gradient: {
      direction: "radial",
      stops: [
        { offset: 0, color: "#ffffff" },
        { offset: 40, color: "#a1a1aa" },
        { offset: 76, color: "#27272a" },
        { offset: 100, color: "#09090b" },
      ],
    },
  },
];

export type DiagonalPatternMode = "cross" | "slash" | "backslash";

export const DIAGONAL_PATTERN_MODES: readonly {
  id: DiagonalPatternMode;
  label: string;
}[] = [
  { id: "cross", label: "✕ Silang 45°" },
  { id: "slash", label: "╱ Miring /" },
  { id: "backslash", label: "╲ Miring \\" },
];

export function normalizeHexColor(value: string): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
  }
  return null;
}

export function pushRecentColor(
  history: readonly string[],
  color: string,
  maxItems = MAX_RECENT_COLORS,
): string[] {
  const normalized = normalizeHexColor(color);
  if (!normalized) return [...history];
  const filtered = history
    .map((c) => normalizeHexColor(c))
    .filter((c): c is string => Boolean(c) && c !== normalized);
  return [normalized, ...filtered].slice(0, Math.max(1, maxItems));
}

export function loadRecentColors(): string[] {
  try {
    if (typeof window === "undefined" || !window.localStorage) return [];
    const raw = window.localStorage.getItem(RECENT_COLORS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    for (const item of parsed) {
      const norm = normalizeHexColor(String(item));
      if (norm && !out.includes(norm)) out.push(norm);
      if (out.length >= MAX_RECENT_COLORS) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function saveRecentColors(colors: readonly string[]): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(
      RECENT_COLORS_STORAGE_KEY,
      JSON.stringify(colors.slice(0, MAX_RECENT_COLORS)),
    );
  } catch {
    // Abaikan jika storage penuh / mode privat
  }
}

export function isValidBlendMode(value: unknown): value is BlendMode {
  return (
    value === "normal" ||
    value === "multiply" ||
    value === "screen" ||
    value === "overlay" ||
    value === "difference" ||
    value === "exclusion"
  );
}

export function resolveLayerBlendMode(mode?: BlendMode): BlendMode {
  return isValidBlendMode(mode) ? mode : "normal";
}

export function isValidGradientDirection(value: unknown): value is GradientDirection {
  return (
    value === "linear-h" ||
    value === "linear-left" ||
    value === "linear-v" ||
    value === "linear-up" ||
    value === "diag-45" ||
    value === "diag-135" ||
    value === "diag-nw" ||
    value === "diag-sw" ||
    value === "radial"
  );
}

export function reverseGradientStops(grad: GradientFill): GradientFill {
  const norm = normalizeGradientFill(grad);
  const reversed = norm.stops
    .map((st) => ({ offset: 100 - st.offset, color: st.color }))
    .sort((a, b) => a.offset - b.offset);
  return { direction: norm.direction, stops: reversed };
}

export function normalizeGradientFill(grad: GradientFill): GradientFill {
  const direction: GradientDirection = isValidGradientDirection(grad.direction)
    ? grad.direction
    : "linear-h";
  const rawStops = Array.isArray(grad.stops) ? grad.stops : [];
  const cleaned: GradientStop[] = rawStops
    .slice(0, 4)
    .map((s, idx) => ({
      offset: Number.isFinite(s.offset)
        ? Math.max(0, Math.min(100, Math.round(s.offset)))
        : Math.round((idx / Math.max(1, rawStops.length - 1)) * 100),
      color: normalizeHexColor(s.color) ?? "#1e88e5",
      ...(typeof s.opacity === "number" && Number.isFinite(s.opacity)
        ? { opacity: Math.max(0, Math.min(1, Number(s.opacity.toFixed(2)))) }
        : {}),
    }));

  if (cleaned.length < 2) {
    return {
      direction,
      stops: [
        { offset: 0, color: cleaned[0]?.color ?? "#1e88e5" },
        { offset: 100, color: "#d8f36a" },
      ],
    };
  }

  cleaned.sort((a, b) => a.offset - b.offset);
  return { direction, stops: cleaned };
}

export function getGradientDefId(grad: GradientFill): string {
  const norm = normalizeGradientFill(grad);
  const sig = `${norm.direction}-${norm.stops
    .map((s) => `${s.offset}_${s.color.replace("#", "")}_${s.opacity ?? 1}`)
    .join("-")}`;
  let hash = 2166136261;
  for (let i = 0; i < sig.length; i++) {
    hash ^= sig.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `nirmana-grad-${(hash >>> 0).toString(36)}`;
}

export function getLinearGradientCoords(direction: Exclude<GradientDirection, "radial">): {
  x1: string;
  y1: string;
  x2: string;
  y2: string;
} {
  // 0% (x1,y1) = posisi sumber cahaya; 100% (x2,y2) = arah bayangan
  switch (direction) {
    case "diag-nw":
      return { x1: "0%", y1: "0%", x2: "100%", y2: "100%" };
    case "linear-up":
      return { x1: "0%", y1: "0%", x2: "0%", y2: "100%" };
    case "diag-135":
      return { x1: "100%", y1: "0%", x2: "0%", y2: "100%" };
    case "linear-left":
      return { x1: "0%", y1: "0%", x2: "100%", y2: "0%" };
    case "linear-h":
      return { x1: "100%", y1: "0%", x2: "0%", y2: "0%" };
    case "diag-sw":
      return { x1: "0%", y1: "100%", x2: "100%", y2: "0%" };
    case "linear-v":
      return { x1: "0%", y1: "100%", x2: "0%", y2: "0%" };
    case "diag-45":
    default:
      return { x1: "100%", y1: "100%", x2: "0%", y2: "0%" };
  }
}

export function gradientToCss(grad: GradientFill): string {
  const norm = normalizeGradientFill(grad);
  const stopList = norm.stops.map((s) => `${s.color} ${s.offset}%`).join(", ");
  if (norm.direction === "radial") {
    return `radial-gradient(ellipse 72% 72% at 50% 50%, ${stopList})`;
  }
  // CSS linear-gradient angle: 0% berada di sisi berlawanan arah panah (sumber cahaya)
  const angleMap: Record<Exclude<GradientDirection, "radial">, string> = {
    "diag-nw": "135deg",
    "linear-up": "180deg",
    "diag-135": "225deg",
    "linear-left": "90deg",
    "linear-h": "270deg",
    "diag-sw": "45deg",
    "linear-v": "0deg",
    "diag-45": "315deg",
  };
  return `linear-gradient(${angleMap[norm.direction]}, ${stopList})`;
}

export function buildGradientSvgMarkup(grad: GradientFill): string {
  const norm = normalizeGradientFill(grad);
  const id = getGradientDefId(norm);
  const stopsXml = norm.stops
    .map((s) => {
      const opAttr = s.opacity !== undefined && s.opacity < 1 ? ` stop-opacity="${s.opacity}"` : "";
      return `<stop offset="${s.offset}%" stop-color="${s.color}"${opAttr} />`;
    })
    .join("");
  if (norm.direction === "radial") {
    return `<radialGradient id="${id}" cx="50%" cy="50%" r="72%" fx="50%" fy="50%" spreadMethod="pad">${stopsXml}</radialGradient>`;
  }
  const coords = getLinearGradientCoords(norm.direction);
  return `<linearGradient id="${id}" x1="${coords.x1}" y1="${coords.y1}" x2="${coords.x2}" y2="${coords.y2}">${stopsXml}</linearGradient>`;
}

export function collectUniqueGradients(
  objects: readonly DocumentObject[],
  extra?: GradientFill | null,
): { id: string; gradient: GradientFill }[] {
  const map = new Map<string, GradientFill>();
  const register = (g?: GradientFill | null) => {
    if (!g) return;
    const norm = normalizeGradientFill(g);
    const id = getGradientDefId(norm);
    if (!map.has(id)) map.set(id, norm);
  };
  for (const obj of objects) {
    if (obj.fillGradient) register(obj.fillGradient);
  }
  if (extra) register(extra);
  return Array.from(map.entries()).map(([id, gradient]) => ({ id, gradient }));
}

export interface DiagonalSegment {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function generateDiagonalLineSegments(
  width: number,
  height: number,
  spacingMm: number,
  mode: DiagonalPatternMode = "cross",
): DiagonalSegment[] {
  const sp = Math.max(4, spacingMm);
  const cx = width / 2;
  const cy = height / 2;
  const span = Math.max(width, height) * 1.5;
  const maxK = Math.ceil((width + height) / sp) + 1;
  const segments: DiagonalSegment[] = [];

  for (let k = -maxK; k <= maxK; k++) {
    const off = k * sp;
    if (mode === "cross" || mode === "backslash") {
      segments.push({
        key: `diag-bs-${k}`,
        x1: cx - span,
        y1: cy - span + off,
        x2: cx + span,
        y2: cy + span + off,
      });
    }
    if (mode === "cross" || mode === "slash") {
      segments.push({
        key: `diag-sl-${k}`,
        x1: cx - span,
        y1: cy + span + off,
        x2: cx + span,
        y2: cy - span + off,
      });
    }
  }
  return segments;
}
