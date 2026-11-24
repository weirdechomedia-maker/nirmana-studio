import type { PointShape, PolygonPoint } from "../types/document";

/**
 * Menghasilkan SVG path `d` untuk berbagai model titik ilusi optik
 * (star4, diamond, plus, square) berpusat di (x, y) dengan radius `size` (mm).
 * Untuk "circle", kembalikan null agar dirender sebagai <circle>.
 */
export function getPointShapePath(
  x: number,
  y: number,
  size: number,
  shape: PointShape = "circle",
): string | null {
  const r = Math.max(0.4, size);

  if (shape === "circle") return null;

  if (shape === "diamond") {
    return `M ${x} ${y - r} L ${x + r} ${y} L ${x} ${y + r} L ${x - r} ${y} Z`;
  }

  if (shape === "square") {
    return `M ${x - r} ${y - r} L ${x + r} ${y - r} L ${x + r} ${y + r} L ${x - r} ${y + r} Z`;
  }

  if (shape === "star4") {
    // Bintang-4 cekung (klasik ilusi optik papan catur / Café Wall)
    const inner = r * 0.34;
    return [
      `M ${x} ${y - r}`,
      `Q ${x + inner * 0.45} ${y - inner * 0.45} ${x + r} ${y}`,
      `Q ${x + inner * 0.45} ${y + inner * 0.45} ${x} ${y + r}`,
      `Q ${x - inner * 0.45} ${y + inner * 0.45} ${x - r} ${y}`,
      `Q ${x - inner * 0.45} ${y - inner * 0.45} ${x} ${y - r}`,
      "Z",
    ].join(" ");
  }

  // "plus" (tanda tambah tegas)
  const arm = r * 0.36;
  return [
    `M ${x - arm} ${y - r}`,
    `L ${x + arm} ${y - r}`,
    `L ${x + arm} ${y - arm}`,
    `L ${x + r} ${y - arm}`,
    `L ${x + r} ${y + arm}`,
    `L ${x + arm} ${y + arm}`,
    `L ${x + arm} ${y + r}`,
    `L ${x - arm} ${y + r}`,
    `L ${x - arm} ${y + arm}`,
    `L ${x - r} ${y + arm}`,
    `L ${x - r} ${y - arm}`,
    `L ${x - arm} ${y - arm}`,
    "Z",
  ].join(" ");
}

/**
 * Mengubah array titik goresan kuas menjadi SVG path yang halus
 * menggunakan kurva kuadratik (midpoint smoothing).
 */
export function getSmoothBrushPath(points: PolygonPoint[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x} ${p.y} L ${p.x + 0.01} ${p.y + 0.01}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x} ${points[i].y} ${midX} ${midY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

export function getBlurFilterId(blur: number): string {
  const key = Math.round(blur * 10);
  return `nirmana-blur-${key}`;
}
