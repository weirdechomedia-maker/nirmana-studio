export type Lang = "id" | "en";

/**
 * Menentukan bahasa awal berdasarkan pilihan tersimpan di localStorage,
 * lalu fallback ke bahasa browser (pengunjung luar negeri otomatis mendapat "en",
 * pengunjung Indonesia/Melayu mendapat "id").
 */
export function detectPreferredLanguage(
  stored?: string | null,
  browserLanguages?: readonly string[] | string | null,
): Lang {
  if (stored === "id" || stored === "en") return stored;

  const list = Array.isArray(browserLanguages)
    ? browserLanguages
    : typeof browserLanguages === "string" && browserLanguages.trim()
      ? [browserLanguages]
      : [];

  for (const raw of list) {
    if (typeof raw !== "string") continue;
    const code = raw.trim().toLowerCase();
    if (!code) continue;
    if (code === "id" || code.startsWith("id-") || code === "ms" || code.startsWith("ms-")) {
      return "id";
    }
    return "en";
  }

  return "id";
}
