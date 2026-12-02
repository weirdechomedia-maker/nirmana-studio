import type { DocumentObject, PolygonPoint } from "../types/document";

export type NirmanaGeneratorStyle =
  | "opart-relief"
  | "diamond-gradient"
  | "illusion-wave"
  | "concentric-tunnel"
  | "radial-prism"
  | "folded-paper";

export type GeneratorDensity = "low" | "medium" | "high";

export interface NirmanaRecipe {
  style: NirmanaGeneratorStyle;
  baseColor: string;
  monochrome: boolean;
  density: GeneratorDensity;
  withShadows: boolean;
  seed: number;
  title?: string;
}

export const GENERATOR_STYLES: { id: NirmanaGeneratorStyle; label: string; desc: string }[] = [
  { id: "opart-relief", label: "Relief 3D", desc: "Modul kotak bevel Op-Art simetris" },
  { id: "diamond-gradient", label: "Wajik 11 Warna", desc: "Gradasi wajik 11 turunan warna" },
  { id: "illusion-wave", label: "Ilusi Bintang", desc: "Papan catur gelombang bintang 4" },
  { id: "concentric-tunnel", label: "Lorong 3D", desc: "Kotak konsentris ilusi kedalaman" },
  { id: "radial-prism", label: "Prisma Radial", desc: "Sektor melingkar gradasi harmonis" },
  { id: "folded-paper", label: "Lipatan 3D", desc: "Relief kertas terlipat berbayang" },
];

export const GENERATOR_COLOR_PRESETS = [
  "#ef4444",
  "#f59e0b",
  "#10b981",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#14b8a6",
  "#18181b",
] as const;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function r2(n: number): number {
  return Number(n.toFixed(2));
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return [59, 130, 246];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (c: number) => clamp(Math.round(c), 0, 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function mixHex(hexA: string, hexB: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2v, g2, b2] = hexToRgb(hexB);
  const k = clamp(t, 0, 1);
  return rgbToHex(r1 + (r2v - r1) * k, g1 + (g2 - g1) * k, b1 + (b2 - b1) * k);
}

/**
 * Menghasilkan 11 langkah gradasi warna (indeks 0 = paling terang, 5 = warna inti, 10 = paling gelap).
 */
export function buildElevenStepScale(baseHex: string, monochrome: boolean): string[] {
  if (monochrome) {
    return [
      "#f8fafc",
      "#e2e8f0",
      "#cbd5e1",
      "#94a3b8",
      "#64748b",
      "#475569",
      "#334155",
      "#1e293b",
      "#111827",
      "#090d16",
      "#030712",
    ];
  }
  const scale: string[] = [];
  for (let i = 0; i < 11; i++) {
    if (i < 5) {
      const t = (5 - i) / 5.5;
      scale.push(mixHex(baseHex, "#ffffff", t));
    } else if (i === 5) {
      scale.push(baseHex.toLowerCase());
    } else {
      const t = (i - 5) / 5.8;
      scale.push(mixHex(baseHex, "#0b0f17", t));
    }
  }
  return scale;
}

/**
 * Parser prompt lokal dwibahasa (ID & EN) agar fitur Prompt-to-Nirmana selalu bekerja
 * secara instan di localhost maupun saat offline/kuota API penuh.
 */
export function parsePromptToRecipe(prompt: string, seed = Date.now()): NirmanaRecipe {
  const text = (prompt || "").toLowerCase();

  let style: NirmanaGeneratorStyle = "opart-relief";
  if (/wajik|diamond|belah ketupat|gradasi|gradient|kotak miring/.test(text)) {
    style = "diamond-gradient";
  } else if (/bintang|star|gelombang|wave|catur|checker|titik|dot|ilusi/.test(text)) {
    style = "illusion-wave";
  } else if (/lorong|tunnel|konsentris|concentric|kotak dalam|pusaran/.test(text)) {
    style = "concentric-tunnel";
  } else if (/radial|lingkaran|circle|prisma|prism|matahari|mandala/.test(text)) {
    style = "radial-prism";
  } else if (/lipat|fold|kertas|paper|origami|kuning|oranye|orange|yellow/.test(text)) {
    style = "folded-paper";
  } else if (/relief|bevel|3d|kotak|box|op-art|opart/.test(text)) {
    style = "opart-relief";
  } else {
    const idx = Math.abs(seed) % GENERATOR_STYLES.length;
    style = GENERATOR_STYLES[idx].id;
  }

  let monochrome = /hitam|putih|monokrom|monochrome|bw|black|white|abu|gray|grey/.test(text);
  let baseColor = "#3b82f6";

  if (/merah|red|crimson|maroon|marun/.test(text)) {
    baseColor = "#ef4444";
    monochrome = false;
  } else if (/oranye|orange|jingga|amber|emas|gold|kuning|yellow/.test(text)) {
    baseColor = "#f59e0b";
    monochrome = false;
  } else if (/hijau|green|emerald|lime/.test(text)) {
    baseColor = "#10b981";
    monochrome = false;
  } else if (/biru|blue|cobalt|navy|cyan|laut/.test(text)) {
    baseColor = "#3b82f6";
    monochrome = false;
  } else if (/ungu|purple|violet|indigo/.test(text)) {
    baseColor = "#8b5cf6";
    monochrome = false;
  } else if (/pink|magenta|rose|merah muda/.test(text)) {
    baseColor = "#ec4899";
    monochrome = false;
  } else if (/toska|teal|turq/.test(text)) {
    baseColor = "#14b8a6";
    monochrome = false;
  } else if (monochrome) {
    baseColor = "#18181b";
  } else if (style === "opart-relief" || style === "concentric-tunnel") {
    monochrome = true;
    baseColor = "#18181b";
  } else if (style === "folded-paper") {
    baseColor = "#f59e0b";
  } else if (style === "diamond-gradient") {
    baseColor = "#ef4444";
  }

  let density: GeneratorDensity = "medium";
  if (/besar|jarang|simple|simpel|sedikit|low|minimal/.test(text)) {
    density = "low";
  } else if (/padat|rapat|kecil|detail|kompleks|banyak|high|dense/.test(text)) {
    density = "high";
  }

  const withShadows = !/tanpa bayangan|no shadow|flat|polos/.test(text);

  return {
    style,
    baseColor,
    monochrome,
    density,
    withShadows,
    seed,
  };
}

export function createRandomRecipe(seed = Math.floor(Math.random() * 100000)): NirmanaRecipe {
  const style = GENERATOR_STYLES[Math.abs(seed) % GENERATOR_STYLES.length].id;
  const colorIdx = Math.abs(Math.floor(seed / 7)) % GENERATOR_COLOR_PRESETS.length;
  const baseColor = GENERATOR_COLOR_PRESETS[colorIdx];
  const monochrome = baseColor === "#18181b" || (style === "opart-relief" && seed % 2 === 0);
  const densities: GeneratorDensity[] = ["low", "medium", "high"];
  const density = densities[Math.abs(Math.floor(seed / 13)) % densities.length];
  return {
    style,
    baseColor,
    monochrome,
    density,
    withShadows: true,
    seed,
  };
}

function makePoly(
  points: PolygonPoint[],
  fill: string,
  layerId: string,
  genId: () => string,
  stroke = "none",
  strokeWidth = 0,
  opacity = 1,
): DocumentObject {
  return {
    id: genId(),
    type: "polygon",
    layerId,
    points: points.map((p) => ({ x: r2(p.x), y: r2(p.y) })),
    fill,
    stroke,
    strokeWidth,
    opacity,
  };
}

function makeShadowStroke(
  p1: PolygonPoint,
  p2: PolygonPoint,
  strokeWidth: number,
  blur: number,
  opacity: number,
  layerId: string,
  genId: () => string,
  color = "#000000",
): DocumentObject {
  const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  return {
    id: genId(),
    type: "brush",
    layerId,
    points: [
      { x: r2(p1.x), y: r2(p1.y) },
      { x: r2(mid.x), y: r2(mid.y) },
      { x: r2(p2.x), y: r2(p2.y) },
    ],
    stroke: color,
    strokeWidth: r2(strokeWidth),
    blur: r2(blur),
    opacity: r2(opacity),
    blendMode: "multiply",
  };
}

/**
 * Menghasilkan objek vektor Nirmana & Op-Art utuh yang bisa langsung diedit di kanvas.
 */
export function generateNirmanaArtwork(
  recipe: NirmanaRecipe,
  canvasWidth: number,
  canvasHeight: number,
  layerId: string,
  genId: () => string,
): DocumentObject[] {
  const w = Math.max(40, canvasWidth);
  const h = Math.max(40, canvasHeight);
  const scale = buildElevenStepScale(recipe.baseColor, recipe.monochrome);
  const objs: DocumentObject[] = [];

  if (recipe.style === "opart-relief") {
    const cols = recipe.density === "low" ? 4 : recipe.density === "high" ? 6 : 4;
    const rows =
      recipe.density === "low"
        ? Math.max(4, Math.round((cols * h) / w))
        : recipe.density === "high"
          ? Math.max(6, Math.round((cols * h) / w))
          : Math.max(4, Math.round((cols * h) / w));
    const cellW = w / cols;
    const cellH = h / rows;
    const light = recipe.monochrome ? "#ffffff" : scale[1];
    const dark = recipe.monochrome ? "#0b0d12" : scale[9];
    const mid = recipe.monochrome ? "#94a3b8" : scale[4];
    const rings = [0, 0.2, 0.36];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x0 = c * cellW;
        const y0 = r * cellH;
        const flipX = c >= cols / 2;
        const flipY = r >= rows / 2;
        const invert = (flipX ? 1 : 0) ^ (flipY ? 1 : 0);

        for (let step = 0; step < rings.length; step++) {
          const m = rings[step];
          const xL = x0 + cellW * m;
          const xR = x0 + cellW * (1 - m);
          const yT = y0 + cellH * m;
          const yB = y0 + cellH * (1 - m);
          const cA = (step + invert) % 2 === 0 ? dark : light;
          const cB = (step + invert) % 2 === 0 ? light : dark;

          if (!flipX) {
            objs.push(makePoly([{ x: xL, y: yT }, { x: xR, y: yT }, { x: xR, y: yB }], cA, layerId, genId));
            objs.push(makePoly([{ x: xL, y: yT }, { x: xR, y: yB }, { x: xL, y: yB }], cB, layerId, genId));
          } else {
            objs.push(makePoly([{ x: xL, y: yT }, { x: xR, y: yT }, { x: xL, y: yB }], cA, layerId, genId));
            objs.push(makePoly([{ x: xR, y: yT }, { x: xR, y: yB }, { x: xL, y: yB }], cB, layerId, genId));
          }
        }

        if (recipe.withShadows) {
          const p1 = flipX ? { x: x0 + cellW, y: y0 } : { x: x0, y: y0 };
          const p2 = flipX ? { x: x0, y: y0 + cellH } : { x: x0 + cellW, y: y0 + cellH };
          objs.push(
            makeShadowStroke(p1, p2, Math.min(cellW, cellH) * 0.12, Math.min(cellW, cellH) * 0.08, 0.28, layerId, genId, mid),
          );
        }
      }
    }
    return objs;
  }

  if (recipe.style === "diamond-gradient") {
    const cols = recipe.density === "low" ? 3 : recipe.density === "high" ? 6 : 4;
    const stepX = w / cols;
    const stepY = stepX;
    const rows = Math.ceil(h / stepY) + 1;
    const layersPerDiamond = 6;

    for (let r = -1; r <= rows; r++) {
      for (let c = -1; c <= cols + 1; c++) {
        const cx = (c + (r % 2 === 0 ? 0.5 : 0)) * stepX;
        const cy = r * (stepY * 0.65);
        for (let k = 0; k < layersPerDiamond; k++) {
          const frac = 1 - k * (0.82 / layersPerDiamond);
          const rx = (stepX * 0.48) * frac;
          const ry = (stepY * 0.48) * frac;
          const dyShift = k * (stepY * 0.065);
          const colorIdx = clamp(Math.round((k / (layersPerDiamond - 1)) * 9) + 1, 0, 10);
          objs.push(
            makePoly(
              [
                { x: cx, y: cy - ry + dyShift },
                { x: cx + rx, y: cy + dyShift },
                { x: cx, y: cy + ry + dyShift },
                { x: cx - rx, y: cy + dyShift },
              ],
              scale[colorIdx],
              layerId,
              genId,
            ),
          );
        }
      }
    }
    return objs;
  }

  if (recipe.style === "illusion-wave") {
    const cols = recipe.density === "low" ? 8 : recipe.density === "high" ? 14 : 10;
    const cell = w / cols;
    const rows = Math.max(6, Math.ceil(h / cell));
    const toneA = recipe.monochrome ? "#334155" : scale[4];
    const toneB = recipe.monochrome ? "#cbd5e1" : scale[2];
    const dotSize = Math.max(1.4, cell * 0.2);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        objs.push({
          id: genId(),
          type: "rectangle",
          layerId,
          x: r2(c * cell),
          y: r2(r * cell),
          width: r2(cell),
          height: r2(cell),
          fill: (r + c) % 2 === 0 ? toneA : toneB,
          stroke: "none",
          strokeWidth: 0,
          opacity: 1,
        });
      }
    }

    for (let r = 1; r < rows; r++) {
      for (let c = 1; c < cols; c++) {
        const wave = Math.sin((c / cols) * Math.PI * 2) + Math.cos((r / rows) * Math.PI * 2);
        const isDark = ((r + c) % 2 === 0) !== (wave > 0.35);
        objs.push({
          id: genId(),
          type: "point",
          layerId,
          x: r2(c * cell),
          y: r2(r * cell),
          size: r2(dotSize),
          shape: "star4",
          fill: isDark ? "#0f172a" : "#ffffff",
          opacity: 1,
        });
      }
    }
    return objs;
  }

  if (recipe.style === "concentric-tunnel") {
    const steps = recipe.density === "low" ? 7 : recipe.density === "high" ? 15 : 11;
    const bands = recipe.density === "low" ? 4 : 6;
    const light = recipe.monochrome ? "#ffffff" : scale[1];
    const dark = recipe.monochrome ? "#090b10" : scale[9];

    for (let i = 0; i < steps; i++) {
      const frac = 1 - i / (steps + 0.5);
      const rw = w * frac;
      const rh = h * frac;
      const rx = (w - rw) / 2;
      const ry = (h - rh) / 2;
      const isDark = i % 2 === 0;
      const fill = recipe.monochrome ? (isDark ? dark : light) : scale[clamp(Math.round((i / steps) * 10), 0, 10)];

      objs.push({
        id: genId(),
        type: "rectangle",
        layerId,
        x: r2(rx),
        y: r2(ry),
        width: r2(rw),
        height: r2(rh),
        fill,
        stroke: dark,
        strokeWidth: 0.45,
        opacity: 1,
      });

      if (recipe.withShadows && i > 0 && i % 2 === 0) {
        objs.push(
          makeShadowStroke(
            { x: rx, y: ry },
            { x: rx + rw, y: ry + rh },
            Math.max(1.5, w * 0.015),
            Math.max(1.2, w * 0.012),
            0.22,
            layerId,
            genId,
          ),
        );
      }
    }

    // Diagonal optical lines crossing the tunnel
    for (let b = 1; b < bands; b++) {
      const t = b / bands;
      objs.push({
        id: genId(),
        type: "line",
        layerId,
        x1: r2(w * t),
        y1: 0,
        x2: w,
        y2: r2(h * (1 - t)),
        stroke: dark,
        strokeWidth: 0.6,
        opacity: 0.85,
      });
      objs.push({
        id: genId(),
        type: "line",
        layerId,
        x1: 0,
        y1: r2(h * t),
        x2: r2(w * (1 - t)),
        y2: h,
        stroke: dark,
        strokeWidth: 0.6,
        opacity: 0.85,
      });
    }
    return objs;
  }

  if (recipe.style === "radial-prism") {
    const cx = w / 2;
    const cy = h / 2;
    const maxR = Math.hypot(cx, cy);
    const rings = recipe.density === "low" ? 5 : recipe.density === "high" ? 11 : 8;
    const spokes = recipe.density === "low" ? 8 : recipe.density === "high" ? 20 : 12;

    for (let ri = rings; ri >= 1; ri--) {
      const rOuter = (maxR * ri) / rings;
      const rInner = (maxR * (ri - 1)) / rings;
      for (let s = 0; s < spokes; s++) {
        const a0 = (s / spokes) * Math.PI * 2;
        const a1 = ((s + 1) / spokes) * Math.PI * 2;
        const aMid = (a0 + a1) / 2;
        const colorIdx = (ri + s) % 11;
        const pts: PolygonPoint[] = [
          { x: cx + Math.cos(a0) * rOuter, y: cy + Math.sin(a0) * rOuter },
          { x: cx + Math.cos(aMid) * rOuter, y: cy + Math.sin(aMid) * rOuter },
          { x: cx + Math.cos(a1) * rOuter, y: cy + Math.sin(a1) * rOuter },
          { x: cx + Math.cos(a1) * rInner, y: cy + Math.sin(a1) * rInner },
          { x: cx + Math.cos(a0) * rInner, y: cy + Math.sin(a0) * rInner },
        ];
        objs.push(makePoly(pts, scale[colorIdx], layerId, genId));
      }
    }
    return objs;
  }

  // Default / "folded-paper": Relief lipatan kertas 3D (terinspirasi referensi kuning-oranye)
  const cols = recipe.density === "low" ? 3 : recipe.density === "high" ? 6 : 4;
  const cellW = w / cols;
  const rows = Math.max(4, Math.round(h / cellW));
  const cellH = h / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x0 = c * cellW;
      const y0 = r * cellH;
      const x1 = x0 + cellW;
      const y1 = y0 + cellH;
      const xm = x0 + cellW * 0.5;
      const ym = y0 + cellH * 0.5;

      // Pencahayaan dari kiri-atas menuju kanan-bawah
      const lightProgress = clamp((c / Math.max(1, cols - 1) + r / Math.max(1, rows - 1)) / 2, 0, 1);
      const baseIdx = clamp(Math.round(lightProgress * 5) + 1, 1, 6);
      const brightTone = scale[clamp(baseIdx - 1, 0, 10)];
      const midTone = scale[clamp(baseIdx + 1, 0, 10)];
      const deepTone = scale[clamp(baseIdx + 3, 0, 10)];

      const flipDiag = (r + c) % 2 === 1;
      if (!flipDiag) {
        objs.push(makePoly([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: xm, y: ym }], brightTone, layerId, genId));
        objs.push(makePoly([{ x: x0, y: y0 }, { x: xm, y: ym }, { x: x0, y: y1 }], midTone, layerId, genId));
        objs.push(makePoly([{ x: x1, y: y0 }, { x: x1, y: y1 }, { x: xm, y: ym }], midTone, layerId, genId));
        objs.push(makePoly([{ x: x0, y: y1 }, { x: xm, y: ym }, { x: x1, y: y1 }], deepTone, layerId, genId));
      } else {
        objs.push(makePoly([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }], midTone, layerId, genId));
        objs.push(makePoly([{ x: x0, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], deepTone, layerId, genId));
        objs.push(
          makePoly(
            [
              { x: x0, y: y0 },
              { x: xm, y: y0 },
              { x: xm + cellW * 0.16, y: ym - cellH * 0.16 },
              { x: x0, y: ym },
            ],
            brightTone,
            layerId,
            genId,
          ),
        );
      }

      if (recipe.withShadows) {
        objs.push(
          makeShadowStroke(
            { x: x0, y: y0 },
            { x: x1, y: y1 },
            Math.min(cellW, cellH) * 0.1,
            Math.min(cellW, cellH) * 0.08,
            0.22,
            layerId,
            genId,
            scale[9],
          ),
        );
      }
    }
  }

  return objs;
}
