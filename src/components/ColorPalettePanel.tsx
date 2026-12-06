import { ChevronUp } from "lucide-react";
import { useMemo, useState } from "react";
import type {
  BlendMode,
  GradientDirection,
  GradientFill,
  GradientStop,
} from "../types/document";
import {
  GRADIENT_DIRECTIONS,
  GRADIENT_PRESETS,
  gradientToCss,
  normalizeGradientFill,
  reverseGradientStops,
} from "../lib/stage1ColorLayer";
import { useLang } from "../lib/i18n";
import "./ColorPalettePanel.css";

export type PaletteMode = "monochrome" | "color" | "hotcold" | "gradient";
export type PaletteTarget = "fill" | "stroke" | "background";

export interface ColorPalettePanelProps {
  activeFill: string;
  activeFillGradient?: GradientFill | null;
  activeStroke: string;
  activeStrokeWidth: number;
  activeOpacity: number;
  activeBlendMode: BlendMode;
  canvasBackground: string;
  selectedCount: number;
  disabled?: boolean;
  recentColors?: string[];
  lastSampledColor?: string | null;
  onClearRecentColors?: () => void;
  onApplyFill: (color: string) => void;
  onApplyFillGradient?: (gradient: GradientFill | null) => void;
  onApplyStroke: (color: string) => void;
  onApplyStrokeWidth: (width: number) => void;
  onApplyOpacity: (opacity: number) => void;
  onApplyBlendMode: (mode: BlendMode) => void;
  onApplyBackground: (color: string) => void;
  eyedropperActive?: boolean;
  onToggleEyedropper?: () => void;
}

/** 11 turunan skala nilai monokrom (0% Putih -> 100% Hitam, interval 10%). */
export const MONOCHROME_STEPS: readonly { label: string; hex: string }[] = [
  { label: "0%", hex: "#ffffff" },
  { label: "10%", hex: "#e6e6e6" },
  { label: "20%", hex: "#cccccc" },
  { label: "30%", hex: "#b3b3b3" },
  { label: "40%", hex: "#999999" },
  { label: "50%", hex: "#808080" },
  { label: "60%", hex: "#666666" },
  { label: "70%", hex: "#4d4d4d" },
  { label: "80%", hex: "#333333" },
  { label: "90%", hex: "#1a1a1a" },
  { label: "100%", hex: "#000000" },
];

/** 12 warna dasar roda warna Nirmana untuk mode Warna. */
export const BASE_HUES: readonly { name: string; hex: string }[] = [
  { name: "Merah", hex: "#e53935" },
  { name: "Merah Oranye", hex: "#f4511e" },
  { name: "Oranye", hex: "#fb8c00" },
  { name: "Kuning Oranye", hex: "#ffb300" },
  { name: "Kuning", hex: "#fdd835" },
  { name: "Kuning Hijau", hex: "#8bbd45" },
  { name: "Hijau", hex: "#43a047" },
  { name: "Teal", hex: "#00897b" },
  { name: "Biru", hex: "#1e88e5" },
  { name: "Indigo", hex: "#3949ab" },
  { name: "Ungu", hex: "#8e24aa" },
  { name: "Magenta", hex: "#d81b60" },
];

const STROKE_WIDTH_PRESETS = [0.4, 0.7, 1.2, 2, 3];

export const BASIC_PRIMARY_COLORS: readonly { name: string; hex: string }[] = [
  { name: "Merah", hex: "#e53935" },
  { name: "Kuning", hex: "#fdd835" },
  { name: "Hijau", hex: "#43a047" },
  { name: "Biru", hex: "#1e88e5" },
  { name: "Hitam", hex: "#111111" },
  { name: "Putih", hex: "#ffffff" },
];

export const HOT_COLORS: readonly { label: string; hex: string }[] = [
  { label: "Merah Tua", hex: "#991b1b" },
  { label: "Merah", hex: "#ef4444" },
  { label: "Oranye", hex: "#f97316" },
  { label: "Amber", hex: "#f59e0b" },
  { label: "Kuning", hex: "#facc15" },
  { label: "Krem Hangat", hex: "#fef08a" },
];

export const COLD_COLORS: readonly { label: string; hex: string }[] = [
  { label: "Navy", hex: "#1e3a8a" },
  { label: "Biru", hex: "#2563eb" },
  { label: "Langit", hex: "#0ea5e9" },
  { label: "Cyan", hex: "#06b6d4" },
  { label: "Teal", hex: "#14b8a6" },
  { label: "Ungu Dingin", hex: "#6366f1" },
];

const DEFAULT_GRADIENT: GradientFill = {
  direction: "diag-45",
  stops: [
    { offset: 0, color: "#1e3a8a" },
    { offset: 50, color: "#0ea5e9" },
    { offset: 100, color: "#d8f36a" },
  ],
};

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const cleaned = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  return {
    r: parseInt(cleaned.slice(0, 2), 16),
    g: parseInt(cleaned.slice(2, 4), 16),
    b: parseInt(cleaned.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Menghasilkan tepat 11 turunan warna dari satu warna dasar:
 * - 5 tint (mencampur ke putih: +85%, +70%, +52%, +34%, +17%)
 * - 1 warna murni (indeks 5 / tengah)
 * - 5 shade (mencampur ke hitam: -17%, -34%, -52%, -68%, -82%)
 */
export function generate11ColorSteps(
  baseHex: string,
): { label: string; hex: string }[] {
  const rgb = hexToRgb(baseHex) ?? { r: 139, g: 189, b: 69 };

  const tintWeights = [0.85, 0.7, 0.52, 0.34, 0.17];
  const shadeWeights = [0.17, 0.34, 0.52, 0.68, 0.82];

  const tints = tintWeights.map((w, idx) => ({
    label: `T${5 - idx}`,
    hex: rgbToHex(
      rgb.r + (255 - rgb.r) * w,
      rgb.g + (255 - rgb.g) * w,
      rgb.b + (255 - rgb.b) * w,
    ),
  }));

  const base = {
    label: "Murni",
    hex: rgbToHex(rgb.r, rgb.g, rgb.b),
  };

  const shades = shadeWeights.map((w, idx) => ({
    label: `S${idx + 1}`,
    hex: rgbToHex(rgb.r * (1 - w), rgb.g * (1 - w), rgb.b * (1 - w)),
  }));

  return [...tints, base, ...shades];
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let rn = 0;
  let gn = 0;
  let bn = 0;
  if (hue < 60) { rn = c; gn = x; }
  else if (hue < 120) { rn = x; gn = c; }
  else if (hue < 180) { gn = c; bn = x; }
  else if (hue < 240) { gn = x; bn = c; }
  else if (hue < 300) { rn = x; bn = c; }
  else { rn = c; bn = x; }
  return rgbToHex((rn + m) * 255, (gn + m) * 255, (bn + m) * 255);
}

export type HarmonyMode =
  | "complementary"
  | "analogous"
  | "triadic"
  | "split"
  | "tetradic";

const HARMONY_MODE_DEFS: readonly {
  id: HarmonyMode;
  labelId: string;
  labelEn: string;
  offsets: readonly number[];
}[] = [
  { id: "complementary", labelId: "Komplemen", labelEn: "Complement", offsets: [0, 6] },
  { id: "analogous", labelId: "Analog", labelEn: "Analogous", offsets: [-1, 0, 1] },
  { id: "triadic", labelId: "Triadik", labelEn: "Triadic", offsets: [0, 4, 8] },
  { id: "split", labelId: "Split", labelEn: "Split", offsets: [0, 5, 7] },
  { id: "tetradic", labelId: "Tetradik", labelEn: "Tetradic", offsets: [0, 3, 6, 9] },
];

function polarPoint(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: Number((cx + r * Math.cos(rad)).toFixed(2)),
    y: Number((cy + r * Math.sin(rad)).toFixed(2)),
  };
}

function describeDonutWedge(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  startDeg: number,
  endDeg: number,
): string {
  const pOut0 = polarPoint(cx, cy, rOut, startDeg);
  const pOut1 = polarPoint(cx, cy, rOut, endDeg);
  const pIn1 = polarPoint(cx, cy, rIn, endDeg);
  const pIn0 = polarPoint(cx, cy, rIn, startDeg);
  return `M ${pOut0.x} ${pOut0.y} A ${rOut} ${rOut} 0 0 1 ${pOut1.x} ${pOut1.y} L ${pIn1.x} ${pIn1.y} A ${rIn} ${rIn} 0 0 0 ${pIn0.x} ${pIn0.y} Z`;
}

function getWheelHarmonyItems(
  baseHex: string,
  harmonyMode: HarmonyMode,
): { hex: string; angleDeg: number; roleId: string; roleEn: string }[] {
  const norm = baseHex.trim().toLowerCase();
  const presetIdx = BASE_HUES.findIndex((h) => h.hex.toLowerCase() === norm);
  const def = HARMONY_MODE_DEFS.find((d) => d.id === harmonyMode) ?? HARMONY_MODE_DEFS[2];

  if (presetIdx >= 0) {
    return def.offsets.map((offset, idx) => {
      const targetIdx = ((presetIdx + offset) % 12 + 12) % 12;
      const hueItem = BASE_HUES[targetIdx];
      return {
        hex: hueItem.hex,
        angleDeg: targetIdx * 30,
        roleId: offset === 0 ? "Utama" : `${def.labelId} ${idx}`,
        roleEn: offset === 0 ? "Base" : `${def.labelEn} ${idx}`,
      };
    });
  }

  const rgb = hexToRgb(baseHex) ?? { r: 30, g: 136, b: 229 };
  const { h, s, l } = rgbToHsl(rgb.r, rgb.g, rgb.b);
  return def.offsets.map((offset, idx) => {
    const deg = ((h + offset * 30) % 360 + 360) % 360;
    return {
      hex: offset === 0 ? baseHex : hslToHex(deg, s, l),
      angleDeg: deg,
      roleId: offset === 0 ? "Utama" : `${def.labelId} ${idx}`,
      roleEn: offset === 0 ? "Base" : `${def.labelEn} ${idx}`,
    };
  });
}

function normalizeHex(value: string): string {
  return value.trim().toLowerCase();
}

export default function ColorPalettePanel({
  activeFill,
  activeFillGradient = null,
  activeStroke,
  activeStrokeWidth,
  activeOpacity,
  activeBlendMode: _activeBlendMode,
  canvasBackground,
  selectedCount,
  disabled = false,
  recentColors = [],
  lastSampledColor = null,
  onClearRecentColors,
  onApplyFill,
  onApplyFillGradient,
  onApplyStroke,
  onApplyStrokeWidth,
  onApplyOpacity,
  onApplyBlendMode: _onApplyBlendMode,
  onApplyBackground,
  eyedropperActive = false,
  onToggleEyedropper,
}: ColorPalettePanelProps) {
  const { pick } = useLang();
  const [mode, setMode] = useState<PaletteMode>("monochrome");
  const [target, setTarget] = useState<PaletteTarget>("fill");
  const [baseHue, setBaseHue] = useState<string>("#1e88e5");
  const [harmonyMode, setHarmonyMode] = useState<HarmonyMode>("triadic");
  const [draftGradient, setDraftGradient] = useState<GradientFill>(
    () => (activeFillGradient ? normalizeGradientFill(activeFillGradient) : DEFAULT_GRADIENT),
  );

  // Pertahankan urutan draft saat menggeser slider agar indeks tidak loncat di tengah tarikan
  const effectiveGradient = draftGradient;

  const steps = useMemo(
    () =>
      mode === "monochrome"
        ? MONOCHROME_STEPS
        : generate11ColorSteps(baseHue),
    [mode, baseHue],
  );

  const wheelHarmonies = useMemo(
    () => getWheelHarmonyItems(baseHue, harmonyMode),
    [baseHue, harmonyMode],
  );

  const currentColor =
    target === "fill"
      ? activeFill
      : target === "stroke"
        ? activeStroke
        : canvasBackground;

  function handleSelectSwatch(hex: string) {
    if (target === "background") {
      onApplyBackground(hex);
      return;
    }
    if (disabled) return;
    if (target === "fill") {
      onApplyFill(hex);
    } else {
      onApplyStroke(hex);
    }
  }

  function updateGradient(next: GradientFill, autoApply = true) {
    // Simpan urutan asli di UI slider, kirim salinan ternormalisasi ke kanvas/SVG
    setDraftGradient(next);
    const norm = normalizeGradientFill(next);
    if (autoApply && onApplyFillGradient && !disabled) {
      setTarget("fill");
      onApplyFillGradient(norm);
    }
  }

  function handleGradientDirectionChange(direction: GradientDirection) {
    updateGradient({ ...effectiveGradient, direction });
  }

  function handleGradientStopChange(index: number, patch: Partial<GradientStop>) {
    const nextStops = effectiveGradient.stops.map((s, idx) =>
      idx === index ? { ...s, ...patch } : s,
    );
    updateGradient({ ...effectiveGradient, stops: nextStops });
  }

  function handleAddGradientStop() {
    if (effectiveGradient.stops.length >= 4) return;
    const stops = [...effectiveGradient.stops];
    const last = stops[stops.length - 1];
    const prev = stops[stops.length - 2] ?? stops[0];
    const midOffset = Math.round((prev.offset + last.offset) / 2);
    stops.push({ offset: midOffset, color: "#f59e0b" });
    updateGradient({ ...effectiveGradient, stops });
  }

  function handleRemoveGradientStop(index: number) {
    if (effectiveGradient.stops.length <= 2) return;
    const nextStops = effectiveGradient.stops.filter((_, idx) => idx !== index);
    updateGradient({ ...effectiveGradient, stops: nextStops });
  }

  const normalizedCurrent = normalizeHex(currentColor);
  const opacityPercent = Math.round(activeOpacity * 100);
  const fillChipStyle = activeFillGradient
    ? { background: gradientToCss(activeFillGradient) }
    : activeFill !== "none"
      ? { background: activeFill }
      : undefined;

  return (
    <section className="ws-property-section ws-collapsible ws-palette-panel">
      <details open>
        <summary>
          <span>{pick("Palet Warna", "Color Palette")}</span>
          <span className="ws-collapse-icon" aria-hidden="true"><ChevronUp size={14} strokeWidth={2.5} /></span>
        </summary>
        <div className="ws-collapsible-content ws-palette-body">
          {/* Status scope + Pipet Warna */}
          <div className="ws-palette-scope-row">
            <div className="ws-palette-scope">
              {selectedCount > 0
                ? pick(`${selectedCount} objek terpilih`, `${selectedCount} selected`)
                : pick("Default objek baru", "Default for new objects")}
            </div>
            {onToggleEyedropper && (
              <button
                type="button"
                className={`ws-eyedropper-btn ${eyedropperActive ? "active" : ""}`}
                title="Pipet Warna: tap objek di kanvas untuk menyalin warna solid atau gradasinya"
                onClick={onToggleEyedropper}
              >
                {eyedropperActive ? pick("Tap Objek...", "Tap Object...") : pick("Pipet", "Picker")}
              </button>
            )}
          </div>

          {lastSampledColor && (
            <div className="ws-eyedropper-feedback" role="status">
              <span
                className="ws-eyedropper-feedback-dot"
                style={{
                  background: lastSampledColor.startsWith("grad:")
                    ? gradientToCss(effectiveGradient)
                    : lastSampledColor,
                }}
              />
              <span>
                {lastSampledColor.startsWith("grad:")
                  ? pick("Pipet menyalin Gradasi", "Picked Gradient")
                  : pick(`Pipet menyalin ${lastSampledColor.toUpperCase()}`, `Picked ${lastSampledColor.toUpperCase()}`)}
              </span>
            </div>
          )}

          {/* Palet Warna Riwayat (Recent Colors) */}
          {recentColors.length > 0 && (
            <div className="ws-recent-colors-box" aria-label="Palet Warna Riwayat">
              <div className="ws-palette-subhead">
                <span>{pick(`Warna Riwayat (${recentColors.length})`, `Recent Colors (${recentColors.length})`)}</span>
                {onClearRecentColors && (
                  <button
                    type="button"
                    className="ws-recent-clear-btn"
                    title="Bersihkan riwayat warna"
                    onClick={onClearRecentColors}
                  >
                    {pick("Bersihkan", "Clear")}
                  </button>
                )}
              </div>
              <div className="ws-recent-colors-grid">
                {recentColors.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`ws-recent-color-chip ${
                      !activeFillGradient && normalizedCurrent === normalizeHex(hex)
                        ? "active"
                        : ""
                    }`}
                    style={{ background: hex }}
                    title={`Riwayat: ${hex.toUpperCase()}`}
                    aria-label={`Warna riwayat ${hex}`}
                    onClick={() => handleSelectSwatch(hex)}
                  />
                ))}
              </div>
            </div>
          )}

          {/* 4 Pilihan Mode: Monochrome, Warna, Hot & Cold, Gradasi */}
          <div className="ws-palette-segmented ws-palette-segmented-4" role="tablist" aria-label="Mode Palet">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "monochrome"}
              className={mode === "monochrome" ? "active" : ""}
              onClick={() => setMode("monochrome")}
            >
              Mono
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "color"}
              className={mode === "color" ? "active" : ""}
              onClick={() => setMode("color")}
            >
              {pick("Warna", "Color")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "hotcold"}
              className={mode === "hotcold" ? "active" : ""}
              onClick={() => setMode("hotcold")}
            >
              Hot/Cold
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "gradient"}
              className={mode === "gradient" ? "active" : ""}
              onClick={() => setMode("gradient")}
            >
              {pick("Gradasi", "Gradient")}
            </button>
          </div>

          <div className="ws-basic-colors-row" aria-label="Warna Dasar Cepat">
            {BASIC_PRIMARY_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                className={`ws-basic-color-chip ${
                  !activeFillGradient && normalizedCurrent === normalizeHex(c.hex)
                    ? "active"
                    : ""
                }`}
                style={{ background: c.hex }}
                title={`${c.name} (${c.hex.toUpperCase()})`}
                aria-label={c.name}
                onClick={() => {
                  handleSelectSwatch(c.hex);
                  if (mode === "color" && c.hex !== "#111111" && c.hex !== "#ffffff") {
                    setBaseHue(c.hex);
                  }
                }}
              />
            ))}
          </div>

          {/* Target Penerapan: Isi / Garis / Latar */}
          <div className="ws-palette-targets" role="group" aria-label="Target Warna">
            <button
              type="button"
              className={`ws-palette-target-btn ${target === "fill" ? "active" : ""}`}
              onClick={() => setTarget("fill")}
              title="Warna Isi (Fill)"
            >
              <span
                className={`ws-palette-chip ${
                  !activeFillGradient && activeFill === "none" ? "is-none" : ""
                }`}
                style={fillChipStyle}
              />
              <span>{activeFillGradient ? pick("Isi (Grad)", "Fill (Grad)") : pick("Isi", "Fill")}</span>
            </button>
            <button
              type="button"
              className={`ws-palette-target-btn ${target === "stroke" ? "active" : ""}`}
              onClick={() => setTarget("stroke")}
              title="Warna Garis (Stroke)"
            >
              <span
                className={`ws-palette-chip is-stroke ${activeStroke === "none" ? "is-none" : ""}`}
                style={
                  activeStroke !== "none"
                    ? { borderColor: activeStroke }
                    : undefined
                }
              />
              <span>{pick("Garis", "Stroke")}</span>
            </button>
            <button
              type="button"
              className={`ws-palette-target-btn ${target === "background" ? "active" : ""}`}
              onClick={() => setTarget("background")}
              title="Warna Latar Kanvas"
            >
              <span
                className="ws-palette-chip"
                style={{ background: canvasBackground }}
              />
              <span>{pick("Latar", "Canvas")}</span>
            </button>
          </div>

          {/* Pemilih Warna Dasar (khusus mode Warna) */}
          {mode === "color" && (
            <div className="ws-palette-hue-box">
              <div className="ws-palette-subhead">
                <span>{pick("Warna Dasar", "Base Hue")}</span>
                <label className="ws-palette-custom-picker" title="Pilih warna dasar kustom">
                  <input
                    type="color"
                    value={baseHue}
                    onChange={(e) => {
                      const nextHex = e.currentTarget.value;
                      setBaseHue(nextHex);
                      handleSelectSwatch(nextHex);
                    }}
                    aria-label="Warna dasar kustom"
                  />
                  <span>{baseHue.toUpperCase()}</span>
                </label>
              </div>
              <div className="ws-palette-hue-grid">
                {BASE_HUES.map((hue) => (
                  <button
                    key={hue.hex}
                    type="button"
                    className={`ws-palette-hue-dot ${
                      normalizeHex(baseHue) === normalizeHex(hue.hex)
                        ? "active"
                        : ""
                    }`}
                    style={{ background: hue.hex }}
                    title={hue.name}
                    aria-label={`Warna dasar ${hue.name}`}
                    onClick={() => setBaseHue(hue.hex)}
                  />
                ))}
              </div>

              <div className="ws-harmony-box">
                <div className="ws-palette-subhead">
                  <span>{pick("Roda Warna & Harmoni", "Color Wheel & Harmony")}</span>
                  <span className="ws-palette-hex-readout">
                    {pick(
                      HARMONY_MODE_DEFS.find((d) => d.id === harmonyMode)?.labelId ?? "Triadik",
                      HARMONY_MODE_DEFS.find((d) => d.id === harmonyMode)?.labelEn ?? "Triadic",
                    )}
                  </span>
                </div>

                {/* 5 Ikon Pola Harmoni */}
                <div className="ws-harmony-modes" role="tablist" aria-label="Pola Harmoni Warna">
                  {HARMONY_MODE_DEFS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={harmonyMode === m.id}
                      className={`ws-harmony-mode-btn ${harmonyMode === m.id ? "active" : ""}`}
                      title={pick(m.labelId, m.labelEn)}
                      onClick={() => setHarmonyMode(m.id)}
                    >
                      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                        <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1" />
                        {m.id === "complementary" && (
                          <>
                            <line x1="12" y1="4.5" x2="12" y2="19.5" stroke="currentColor" strokeWidth="1.6" />
                            <circle cx="12" cy="4.5" r="1.8" fill="currentColor" />
                            <circle cx="12" cy="19.5" r="1.8" fill="currentColor" />
                          </>
                        )}
                        {m.id === "analogous" && (
                          <>
                            <path d="M 7.5 17.2 Q 12 20.5 16.5 17.2" fill="none" stroke="currentColor" strokeWidth="1.6" />
                            <circle cx="7.5" cy="17.2" r="1.6" fill="currentColor" />
                            <circle cx="12" cy="18.8" r="1.6" fill="currentColor" />
                            <circle cx="16.5" cy="17.2" r="1.6" fill="currentColor" />
                          </>
                        )}
                        {m.id === "triadic" && (
                          <>
                            <polygon points="12,4.5 5.5,16.5 18.5,16.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                            <circle cx="12" cy="4.5" r="1.7" fill="currentColor" />
                            <circle cx="5.5" cy="16.5" r="1.7" fill="currentColor" />
                            <circle cx="18.5" cy="16.5" r="1.7" fill="currentColor" />
                          </>
                        )}
                        {m.id === "split" && (
                          <>
                            <polyline points="8.5,5.5 12,19 15.5,5.5 8.5,5.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                            <circle cx="8.5" cy="5.5" r="1.6" fill="currentColor" />
                            <circle cx="15.5" cy="5.5" r="1.6" fill="currentColor" />
                            <circle cx="12" cy="19" r="1.7" fill="currentColor" />
                          </>
                        )}
                        {m.id === "tetradic" && (
                          <>
                            <polygon points="12,4.5 19.5,12 12,19.5 4.5,12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                            <circle cx="12" cy="4.5" r="1.5" fill="currentColor" />
                            <circle cx="19.5" cy="12" r="1.5" fill="currentColor" />
                            <circle cx="12" cy="19.5" r="1.5" fill="currentColor" />
                            <circle cx="4.5" cy="12" r="1.5" fill="currentColor" />
                          </>
                        )}
                      </svg>
                    </button>
                  ))}
                </div>

                {/* Roda Warna Interaktif 12 Sektor */}
                <div className="ws-color-wheel-wrap">
                  <svg
                    viewBox="0 0 168 168"
                    className="ws-color-wheel-svg"
                    role="img"
                    aria-label={pick("Roda Warna Interaktif 12 Warna", "Interactive 12-Hue Color Wheel")}
                  >
                    {BASE_HUES.map((hue, idx) => {
                      const startDeg = idx * 30 - 15;
                      const endDeg = idx * 30 + 15;
                      const isActive = normalizeHex(baseHue) === normalizeHex(hue.hex);
                      return (
                        <path
                          key={hue.hex}
                          d={describeDonutWedge(84, 84, 34, 76, startDeg, endDeg)}
                          fill={hue.hex}
                          stroke={isActive ? "#ffffff" : "rgba(15, 23, 42, 0.28)"}
                          strokeWidth={isActive ? 2.2 : 0.9}
                          className="ws-wheel-wedge"
                          onClick={() => {
                            setBaseHue(hue.hex);
                            handleSelectSwatch(hue.hex);
                          }}
                        >
                          <title>{`${hue.name} (${hue.hex.toUpperCase()})`}</title>
                        </path>
                      );
                    })}

                    {/* Garis & Simpul Geometri Harmoni */}
                    {(() => {
                      const pts = wheelHarmonies.map((item) => ({
                        ...item,
                        ...polarPoint(84, 84, 55, item.angleDeg),
                      }));
                      const polyStr = pts.map((p) => `${p.x},${p.y}`).join(" ");
                      return (
                        <g pointerEvents="none">
                          {harmonyMode === "analogous" ? (
                            <polyline
                              points={polyStr}
                              fill="none"
                              stroke="rgba(255,255,255,0.9)"
                              strokeWidth="4.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          ) : harmonyMode === "complementary" ? (
                            <line
                              x1={pts[0].x}
                              y1={pts[0].y}
                              x2={pts[1].x}
                              y2={pts[1].y}
                              stroke="rgba(255,255,255,0.9)"
                              strokeWidth="4.2"
                              strokeLinecap="round"
                            />
                          ) : (
                            <polygon
                              points={polyStr}
                              fill="none"
                              stroke="rgba(255,255,255,0.9)"
                              strokeWidth="4.2"
                              strokeLinejoin="round"
                            />
                          )}

                          {harmonyMode === "analogous" ? (
                            <polyline
                              points={polyStr}
                              fill="none"
                              stroke="#0f172a"
                              strokeWidth="2.1"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          ) : harmonyMode === "complementary" ? (
                            <line
                              x1={pts[0].x}
                              y1={pts[0].y}
                              x2={pts[1].x}
                              y2={pts[1].y}
                              stroke="#0f172a"
                              strokeWidth="2.1"
                              strokeLinecap="round"
                            />
                          ) : (
                            <polygon
                              points={polyStr}
                              fill="none"
                              stroke="#0f172a"
                              strokeWidth="2.1"
                              strokeLinejoin="round"
                            />
                          )}

                          {pts.map((p, i) => (
                            <g key={`${p.hex}-${i}`}>
                              <circle cx={p.x} cy={p.y} r="5.2" fill="#ffffff" />
                              <circle
                                cx={p.x}
                                cy={p.y}
                                r="3.6"
                                fill={p.hex}
                                stroke="#0f172a"
                                strokeWidth="1.6"
                              />
                            </g>
                          ))}
                        </g>
                      );
                    })()}
                  </svg>
                </div>

                {/* Hasil Bulatan Warna Harmoni (Klik untuk Pakai) */}
                <div className="ws-harmony-result-row">
                  {wheelHarmonies.map((h, idx) => (
                    <button
                      key={`${h.hex}-${idx}`}
                      type="button"
                      className={`ws-harmony-circle-btn ${
                        !activeFillGradient && normalizedCurrent === normalizeHex(h.hex)
                          ? "active"
                          : ""
                      }`}
                      title={`${pick(h.roleId, h.roleEn)} (${h.hex.toUpperCase()})`}
                      onClick={() => handleSelectSwatch(h.hex)}
                    >
                      <span className="ws-harmony-circle-dot" style={{ background: h.hex }} />
                      <span className="ws-harmony-circle-label">{pick(h.roleId, h.roleEn)}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {mode === "gradient" ? (
            <div className="ws-gradient-box">
              <div
                className="ws-gradient-preview"
                style={{ background: gradientToCss(effectiveGradient) }}
                title="Pratinjau Multi-Stop Gradient"
              />

              <div className="ws-palette-subhead">
                <span>{pick("Arah Cahaya / Gradasi", "Light / Gradient Direction")}</span>
                <span className="ws-palette-hex-readout">
                  {effectiveGradient.stops.length} stop
                </span>
              </div>
              <div className="ws-gradient-dir-grid ws-gradient-compass-3x3">
                {GRADIENT_DIRECTIONS.map((dir) => (
                  <button
                    key={dir.id}
                    type="button"
                    className={`ws-palette-width-btn ws-gradient-dir-btn ${
                      effectiveGradient.direction === dir.id ? "active" : ""
                    }`}
                    title={dir.label}
                    aria-label={dir.label}
                    disabled={disabled}
                    onClick={() => handleGradientDirectionChange(dir.id)}
                  >
                    {dir.icon}
                  </button>
                ))}
              </div>

              <div className="ws-palette-subhead" style={{ marginTop: 4 }}>
                <span>{pick("Titik Warna (2–4 Stop)", "Color Stops (2–4)")}</span>
                <div className="ws-gradient-stop-tools">
                  <button
                    type="button"
                    className="ws-recent-clear-btn"
                    title="Balik urutan warna (cembung ↔ cekung 3D)"
                    disabled={disabled}
                    onClick={() => updateGradient(reverseGradientStops(effectiveGradient))}
                  >
                    {pick("⇄ Balik", "⇄ Reverse")}
                  </button>
                  <button
                    type="button"
                    className="ws-recent-clear-btn"
                    disabled={disabled || effectiveGradient.stops.length >= 4}
                    onClick={handleAddGradientStop}
                  >
                    + Stop
                  </button>
                </div>
              </div>
              <div className="ws-gradient-stops-list">
                {effectiveGradient.stops.map((stop, idx) => (
                  <div key={idx} className="ws-gradient-stop-row">
                    <input
                      type="color"
                      value={stop.color}
                      disabled={disabled}
                      aria-label={`Warna stop ${idx + 1}`}
                      onChange={(e) =>
                        handleGradientStopChange(idx, { color: e.currentTarget.value })
                      }
                    />
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={stop.offset}
                      disabled={disabled}
                      aria-label={`Posisi stop ${idx + 1}`}
                      onChange={(e) =>
                        handleGradientStopChange(idx, {
                          offset: Number(e.currentTarget.value),
                        })
                      }
                    />
                    <span className="ws-palette-hex-readout">{stop.offset}%</span>
                    {effectiveGradient.stops.length > 2 && (
                      <button
                        type="button"
                        className="ws-gradient-remove-btn"
                        title="Hapus titik warna"
                        disabled={disabled}
                        onClick={() => handleRemoveGradientStop(idx)}
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="ws-palette-subhead" style={{ marginTop: 4 }}>
                <span>{pick("Preset Cepat", "Quick Presets")}</span>
              </div>
              <div className="ws-gradient-presets-grid">
                {GRADIENT_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    className="ws-gradient-preset-btn"
                    disabled={disabled}
                    title={`Terapkan gradasi ${preset.name}`}
                    onClick={() => updateGradient(preset.gradient)}
                  >
                    <span
                      className="ws-gradient-preset-bar"
                      style={{ background: gradientToCss(preset.gradient) }}
                    />
                    <span>{preset.name}</span>
                  </button>
                ))}
              </div>

              <div className="ws-gradient-actions">
                <button
                  type="button"
                  className="ws-palette-width-btn active"
                  disabled={disabled || !onApplyFillGradient}
                  onClick={() => updateGradient(effectiveGradient, true)}
                >
                  {pick("✓ Pakai Gradasi", "✓ Use Gradient")}
                </button>
                <button
                  type="button"
                  className={`ws-palette-width-btn ${!activeFillGradient ? "active" : ""}`}
                  disabled={disabled || !onApplyFillGradient || !activeFillGradient}
                  onClick={() => onApplyFillGradient?.(null)}
                >
                  {pick("Matikan (Solid)", "Switch to Solid")}
                </button>
              </div>
            </div>
          ) : mode === "hotcold" ? (
            <div className="ws-hotcold-box">
              <div className="ws-hotcold-group">
                <div className="ws-palette-subhead">
                  <span>{pick("Warna Panas (Hot)", "Warm Colors (Hot)")}</span>
                </div>
                <div className="ws-hotcold-grid">
                  {HOT_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      className={`ws-hotcold-swatch ${
                        !activeFillGradient && normalizedCurrent === normalizeHex(c.hex)
                          ? "active"
                          : ""
                      }`}
                      style={{ background: c.hex }}
                      title={`${c.label} (${c.hex.toUpperCase()})`}
                      onClick={() => handleSelectSwatch(c.hex)}
                    />
                  ))}
                </div>
              </div>
              <div className="ws-hotcold-group">
                <div className="ws-palette-subhead">
                  <span>{pick("Warna Dingin (Cold)", "Cool Colors (Cold)")}</span>
                </div>
                <div className="ws-hotcold-grid">
                  {COLD_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      className={`ws-hotcold-swatch ${
                        !activeFillGradient && normalizedCurrent === normalizeHex(c.hex)
                          ? "active"
                          : ""
                      }`}
                      style={{ background: c.hex }}
                      title={`${c.label} (${c.hex.toUpperCase()})`}
                      onClick={() => handleSelectSwatch(c.hex)}
                    />
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="ws-palette-steps-box">
              <div className="ws-palette-subhead">
                <span>
                  {mode === "monochrome"
                    ? pick("11 Skala Monokrom", "11 Monochrome Steps")
                    : pick("11 Turunan Warna", "11 Color Shades")}
                </span>
                <span className="ws-palette-hex-readout">
                  {activeFillGradient && target === "fill"
                    ? pick("GRADASI", "GRADIENT")
                    : currentColor === "none"
                      ? "NONE"
                      : currentColor.toUpperCase()}
                </span>
              </div>

              <div className="ws-palette-steps-grid" role="list">
                {steps.map((step, index) => {
                  const isSelected =
                    !activeFillGradient && normalizedCurrent === normalizeHex(step.hex);
                  const isMiddle = index === 5;
                  return (
                    <button
                      key={`${mode}-${index}-${step.hex}`}
                      type="button"
                      role="listitem"
                      className={`ws-palette-swatch ${isSelected ? "active" : ""} ${
                        isMiddle ? "is-center" : ""
                      }`}
                      style={{ background: step.hex }}
                      disabled={disabled && target !== "background"}
                      title={`${step.label} (${step.hex.toUpperCase()})`}
                      aria-label={`Turunan ${index + 1}: ${step.label} ${step.hex}`}
                      onClick={() => handleSelectSwatch(step.hex)}
                    >
                      <span className="ws-palette-swatch-idx">{index + 1}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {target !== "background" && (
            <button
              type="button"
              className={`ws-palette-none-btn ${
                !activeFillGradient && currentColor === "none" ? "active" : ""
              }`}
              disabled={disabled}
              onClick={() => handleSelectSwatch("none")}
            >
              {target === "fill" ? pick("Tanpa Isi (Transparan)", "No Fill (Transparent)") : pick("Tanpa Garis", "No Stroke")}
            </button>
          )}

          {/* Ketebalan Garis & Opasitas */}
          <div className="ws-palette-controls">
            <div className="ws-palette-subhead">
              <span>{pick("Tebal Garis (mm)", "Stroke Width (mm)")}</span>
              <span className="ws-palette-hex-readout">
                {activeStrokeWidth} mm
              </span>
            </div>
            <div className="ws-palette-width-row">
              {STROKE_WIDTH_PRESETS.map((w) => (
                <button
                  key={w}
                  type="button"
                  className={`ws-palette-width-btn ${
                    Math.abs(activeStrokeWidth - w) < 0.01 ? "active" : ""
                  }`}
                  disabled={disabled}
                  onClick={() => onApplyStrokeWidth(w)}
                >
                  {w}
                </button>
              ))}
            </div>

            <label className="ws-palette-opacity-row">
              <div className="ws-palette-subhead">
                <span>{pick("Opasitas", "Opacity")}</span>
                <span className="ws-palette-hex-readout">{opacityPercent}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                step={5}
                value={opacityPercent}
                disabled={disabled}
                onChange={(e) =>
                  onApplyOpacity(Number(e.currentTarget.value) / 100)
                }
              />
            </label>

          </div>
        </div>
      </details>
    </section>
  );
}
