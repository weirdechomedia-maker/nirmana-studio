import type { PolygonPoint } from "../types/document";

/** Batas maksimum snapshot Undo/Redo agar RAM browser HP tetap stabil pada karya padat. */
export const MAX_HISTORY = 60;

export type SaveStatus = "saving" | "saved" | "error";

export interface HistoryUpdateResult<T> {
  history: T[];
  index: number;
  evicted: number;
}

/**
 * Menambahkan entri history baru secara deterministik dengan batas MAX_HISTORY.
 * - Memotong cabang redo setelah currentIndex.
 * - Jika melebihi maxHistory, membuang state tertua secara FIFO tanpa menghilangkan state terbaru.
 */
export function pushHistoryEntry<T>(
  history: readonly T[],
  currentIndex: number,
  entry: T,
  maxHistory = MAX_HISTORY,
): HistoryUpdateResult<T> {
  const safeMax = Math.max(1, Math.floor(maxHistory));
  const safeIdx = Math.max(-1, Math.min(currentIndex, history.length - 1));
  const next = history.slice(0, safeIdx + 1);
  next.push(entry);

  if (next.length > safeMax) {
    const evicted = next.length - safeMax;
    const capped = next.slice(evicted);
    return {
      history: capped,
      index: capped.length - 1,
      evicted,
    };
  }

  return {
    history: next,
    index: next.length - 1,
    evicted: 0,
  };
}

/**
 * Menentukan apakah peringatan browser `beforeunload` perlu ditampilkan.
 * Hanya aktif jika dokumen benar-benar memiliki perubahan belum tersimpan (dirty)
 * atau penyimpanan terakhir gagal (`error`).
 */
export function shouldWarnBeforeUnload(
  isDirty: boolean,
  saveStatus: SaveStatus,
): boolean {
  return isDirty || saveStatus === "error";
}

export interface SafeFillResult {
  ok: boolean;
  points: PolygonPoint[] | null;
  reason?: "open" | "error";
}

/**
 * Pembungkus aman untuk pemanggilan mesin Fill agar error internal tidak merusak
 * interaksi kanvas maupun menyamarkan kegagalan sebagai keberhasilan.
 */
export function safeRunRegionFill(
  finder: () => PolygonPoint[] | null,
): SafeFillResult {
  try {
    const pts = finder();
    if (!pts || pts.length < 3) {
      return { ok: false, points: null, reason: "open" };
    }
    return { ok: true, points: pts };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("[Nirmana Fill] Gagal memproses area tertutup:", msg.slice(0, 160));
    return { ok: false, points: null, reason: "error" };
  }
}
