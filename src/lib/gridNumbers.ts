export type GridNumberMode = "sequential" | "symmetry" | "mm";
export type GridNumberLayout = "axes" | "diag-slash" | "diag-backslash" | "pyramid";

export interface GridNumberLabel {
  key: string;
  x: number;
  y: number;
  text: string;
}

export interface GridNumberOverlayResult {
  cols: number;
  rows: number;
  labels: GridNumberLabel[];
  fellBackToAxes: boolean;
}

export const MAX_MATRIX_LABEL_CELLS = 2500;

/**
 * Menghasilkan angka simetris/palindrom 1 digit (1..9..0..9..1) dari tepi menuju pusat.
 * Contoh untuk 19 kotak: 1 2 3 4 5 6 7 8 9 0 9 8 7 6 5 4 3 2 1
 */
export function formatSymmetryDigit(index0: number, totalCells: number): string {
  const safeTotal = Math.max(1, Math.floor(totalCells));
  const clamped = Math.max(0, Math.min(safeTotal - 1, Math.floor(index0)));
  const step = Math.min(clamped, safeTotal - 1 - clamped) + 1;
  return String(step % 10);
}

function formatIndexValue(
  index0: number,
  total: number,
  spacingMm: number,
  mode: GridNumberMode,
): string {
  if (mode === "symmetry") return formatSymmetryDigit(index0, total);
  if (mode === "mm") return String(Math.round((index0 + 1) * spacingMm));
  return String(index0 + 1);
}

/**
 * Menghitung posisi & teks angka panduan grid (hanya untuk overlay layar, tidak diekspor).
 */
export function computeGridNumberLabels(
  canvasWidth: number,
  canvasHeight: number,
  spacingMm: number,
  mode: GridNumberMode,
  layout: GridNumberLayout,
): GridNumberOverlayResult {
  const safeSpacing = Math.max(1, Number.isFinite(spacingMm) ? spacingMm : 10);
  const cols = Math.max(1, Math.floor(canvasWidth / safeSpacing));
  const rows = Math.max(1, Math.floor(canvasHeight / safeSpacing));

  let effectiveLayout = layout;
  let fellBackToAxes = false;
  if (layout !== "axes" && cols * rows > MAX_MATRIX_LABEL_CELLS) {
    effectiveLayout = "axes";
    fellBackToAxes = true;
  }

  const labels: GridNumberLabel[] = [];

  if (effectiveLayout === "axes") {
    for (let c = 0; c < cols; c++) {
      labels.push({
        key: `col-${c}`,
        x: Number(((c + 0.5) * safeSpacing).toFixed(2)),
        y: Number((safeSpacing * 0.5).toFixed(2)),
        text: formatIndexValue(c, cols, safeSpacing, mode),
      });
    }
    for (let r = 1; r < rows; r++) {
      labels.push({
        key: `row-${r}`,
        x: Number((safeSpacing * 0.5).toFixed(2)),
        y: Number(((r + 0.5) * safeSpacing).toFixed(2)),
        text: formatIndexValue(r, rows, safeSpacing, mode),
      });
    }
    return { cols, rows, labels, fellBackToAxes };
  }

  const diagTotal = cols + rows - 1;
  for (let r = 0; r < rows; r++) {
    const cy = Number(((r + 0.5) * safeSpacing).toFixed(2));
    for (let c = 0; c < cols; c++) {
      const cx = Number(((c + 0.5) * safeSpacing).toFixed(2));
      let text: string;
      if (effectiveLayout === "diag-slash") {
        const diagIdx = r + c;
        text = formatIndexValue(diagIdx, diagTotal, safeSpacing, mode);
      } else if (effectiveLayout === "diag-backslash") {
        const diagIdx = c - r + (rows - 1);
        text = formatIndexValue(diagIdx, diagTotal, safeSpacing, mode);
      } else {
        const ring = Math.min(c, cols - 1 - c, r, rows - 1 - r) + 1;
        text =
          mode === "symmetry"
            ? String(ring % 10)
            : mode === "mm"
              ? String(Math.round(ring * safeSpacing))
              : String(ring);
      }
      labels.push({ key: `cell-${r}-${c}`, x: cx, y: cy, text });
    }
  }

  return { cols, rows, labels, fellBackToAxes };
}
