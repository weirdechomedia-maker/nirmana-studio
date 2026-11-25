import { useMemo, useState } from "react";
import type { BlendMode } from "../types/document";
import "./ColorPalettePanel.css";

export type PaletteMode = "monochrome" | "color" | "hotcold";
export type PaletteTarget = "fill" | "stroke" | "background";

export interface ColorPalettePanelProps {
  activeFill: string;
  activeStroke: string;
  activeStrokeWidth: number;
  activeOpacity: number;
  activeBlendMode: BlendMode;
  canvasBackground: string;
  selectedCount: number;
  disabled?: boolean;
  onApplyFill: (color: string) => void;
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

function getHarmonies(baseHex: string): { label: string; hex: string }[] {
  const rgb = hexToRgb(baseHex) ?? { r: 30, g: 136, b: 229 };
  const { h, s, l } = rgbToHsl(rgb.r, rgb.g, rgb.b);
  return [
    { label: "Analog −", hex: hslToHex(h - 30, s, l) },
    { label: "Analog +", hex: hslToHex(h + 30, s, l) },
    { label: "Komplemen", hex: hslToHex(h + 180, s, l) },
    { label: "Triadik 1", hex: hslToHex(h + 120, s, l) },
    { label: "Triadik 2", hex: hslToHex(h + 240, s, l) },
  ];
}

function normalizeHex(value: string): string {
  return value.trim().toLowerCase();
}

export default function ColorPalettePanel({
  activeFill,
  activeStroke,
  activeStrokeWidth,
  activeOpacity,
  activeBlendMode,
  canvasBackground,
  selectedCount,
  disabled = false,
  onApplyFill,
  onApplyStroke,
  onApplyStrokeWidth,
  onApplyOpacity,
  onApplyBlendMode,
  onApplyBackground,
  eyedropperActive = false,
  onToggleEyedropper,
}: ColorPalettePanelProps) {
  const [mode, setMode] = useState<PaletteMode>("monochrome");
  const [target, setTarget] = useState<PaletteTarget>("fill");
  const [baseHue, setBaseHue] = useState<string>("#1e88e5");

  const steps = useMemo(
    () =>
      mode === "monochrome"
        ? MONOCHROME_STEPS
        : generate11ColorSteps(baseHue),
    [mode, baseHue],
  );

  const harmonies = useMemo(() => getHarmonies(baseHue), [baseHue]);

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

  const normalizedCurrent = normalizeHex(currentColor);
  const opacityPercent = Math.round(activeOpacity * 100);

  return (
    <section className="ws-property-section ws-collapsible ws-palette-panel">
      <details open>
        <summary>
          <span>Palet Warna</span>
          <span className="ws-collapse-icon">🔼</span>
        </summary>
        <div className="ws-collapsible-content ws-palette-body">
          {/* Status scope + Pipet Warna */}
          <div className="ws-palette-scope-row">
            <div className="ws-palette-scope">
              {selectedCount > 0
                ? `${selectedCount} objek terpilih`
                : "Default objek baru"}
            </div>
            {onToggleEyedropper && (
              <button
                type="button"
                className={`ws-eyedropper-btn ${eyedropperActive ? "active" : ""}`}
                title="Pipet Warna: tap objek di kanvas untuk menyalin warnanya"
                onClick={onToggleEyedropper}
              >
                {eyedropperActive ? "Tap Objek..." : "Pipet"}
              </button>
            )}
          </div>

          {/* 2 Pilihan Mode: Monochrome & Warna */}
          <div className="ws-palette-segmented" role="tablist" aria-label="Mode Palet">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "monochrome"}
              className={mode === "monochrome" ? "active" : ""}
              onClick={() => setMode("monochrome")}
            >
              Monochrome
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "color"}
              className={mode === "color" ? "active" : ""}
              onClick={() => setMode("color")}
            >
              Warna
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "hotcold"}
              className={mode === "hotcold" ? "active" : ""}
              onClick={() => setMode("hotcold")}
            >
              Hot &amp; Cold
            </button>
          </div>

          <div className="ws-basic-colors-row" aria-label="Warna Dasar Cepat">
            {BASIC_PRIMARY_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                className={`ws-basic-color-chip ${normalizedCurrent === normalizeHex(c.hex) ? "active" : ""}`}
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
                className={`ws-palette-chip ${activeFill === "none" ? "is-none" : ""}`}
                style={activeFill !== "none" ? { background: activeFill } : undefined}
              />
              <span>Isi</span>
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
              <span>Garis</span>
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
              <span>Latar</span>
            </button>
          </div>

          {/* Pemilih Warna Dasar (khusus mode Warna) */}
          {mode === "color" && (
            <div className="ws-palette-hue-box">
              <div className="ws-palette-subhead">
                <span>Warna Dasar</span>
                <label className="ws-palette-custom-picker" title="Pilih warna dasar kustom">
                  <input
                    type="color"
                    value={baseHue}
                    onChange={(e) => setBaseHue(e.currentTarget.value)}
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
                  <span>Harmoni (Analog · Komplemen · Triadik)</span>
                </div>
                <div className="ws-harmony-row">
                  {harmonies.map((h) => (
                    <button
                      key={h.label}
                      type="button"
                      className="ws-harmony-btn"
                      title={`${h.label} (${h.hex.toUpperCase()})`}
                      onClick={() => handleSelectSwatch(h.hex)}
                    >
                      <span className="ws-harmony-swatch" style={{ background: h.hex }} />
                      <span>{h.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {mode === "hotcold" ? (
            <div className="ws-hotcold-box">
              <div className="ws-hotcold-group">
                <div className="ws-palette-subhead">
                  <span>Warna Panas (Hot)</span>
                </div>
                <div className="ws-hotcold-grid">
                  {HOT_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      className={`ws-hotcold-swatch ${normalizedCurrent === normalizeHex(c.hex) ? "active" : ""}`}
                      style={{ background: c.hex }}
                      title={`${c.label} (${c.hex.toUpperCase()})`}
                      onClick={() => handleSelectSwatch(c.hex)}
                    />
                  ))}
                </div>
              </div>
              <div className="ws-hotcold-group">
                <div className="ws-palette-subhead">
                  <span>Warna Dingin (Cold)</span>
                </div>
                <div className="ws-hotcold-grid">
                  {COLD_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      className={`ws-hotcold-swatch ${normalizedCurrent === normalizeHex(c.hex) ? "active" : ""}`}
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
                  ? "11 Skala Monokrom"
                  : "11 Turunan Warna"}
              </span>
              <span className="ws-palette-hex-readout">
                {currentColor === "none" ? "NONE" : currentColor.toUpperCase()}
              </span>
            </div>

            <div className="ws-palette-steps-grid" role="list">
              {steps.map((step, index) => {
                const isSelected = normalizedCurrent === normalizeHex(step.hex);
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

            {target !== "background" && (
              <button
                type="button"
                className={`ws-palette-none-btn ${
                  currentColor === "none" ? "active" : ""
                }`}
                disabled={disabled}
                onClick={() => handleSelectSwatch("none")}
              >
                Tanpa {target === "fill" ? "Isi (Transparan)" : "Garis"}
              </button>
            )}
          </div>
          )}

          {/* Ketebalan Garis & Opasitas */}
          <div className="ws-palette-controls">
            <div className="ws-palette-subhead">
              <span>Tebal Garis (mm)</span>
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
                <span>Opasitas</span>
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

            <div className="ws-palette-blend-box">
              <div className="ws-palette-subhead">
                <span>Mode Pertemuan Warna</span>
                <span className="ws-palette-hex-readout">{activeBlendMode.toUpperCase()}</span>
              </div>
              <div className="ws-palette-blend-grid">
                {([
                  { id: "normal", label: "Normal" },
                  { id: "difference", label: "Inversi Irisan" },
                  { id: "multiply", label: "Campur Pigmen" },
                  { id: "screen", label: "Campur Terang" },
                ] as const).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`ws-palette-width-btn ${activeBlendMode === m.id ? "active" : ""}`}
                    disabled={disabled}
                    onClick={() => onApplyBlendMode(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              {activeBlendMode === "difference" && (
                <div className="ws-palette-blend-hint">
                  Tip: di kertas putih, pakai warna Putih agar 1 garis tampil hitam dan perpotongannya otomatis berbalik putih.
                </div>
              )}
            </div>
          </div>
        </div>
      </details>
    </section>
  );
}
