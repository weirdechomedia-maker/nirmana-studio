/**
 * UUID v4 generator yang kompatibel dengan secure & insecure context.
 *
 * `crypto.randomUUID()` hanya tersedia di secure context (HTTPS, localhost,
 * 127.0.0.1, file://). Saat aplikasi diakses via HTTP LAN (mis.
 * http://192.168.100.5:5173/), method ini hilang dan pemanggilan langsung
 * melempar `TypeError: crypto.randomUUID is not a function`.
 *
 * Fallback memakai `crypto.getRandomValues()` — API legacy yang tetap
 * tersedia di insecure context (Chrome desktop & Android, Firefox,
 * Safari) — dan menghasilkan UUID v4 (RFC 4122) dengan format yang sama.
 */

const UUID_V4_TEMPLATE = "10000000-1000-4000-8000-100000000000";

function generateUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  // Version 4 (bits 12-15 dari byte ke-6 = 0100).
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  // Variant RFC 4122 (bits 14-15 dari byte ke-8 = 10).
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));

  // Gabungkan 32 hex digit menjadi 8-4-4-4-12 dengan template version/variant.
  return UUID_V4_TEMPLATE.split("").map((char, index) => {
    if (char === "0") {
      const position =
        index < 8
          ? index
          : index < 12
            ? index + 2
            : index < 16
              ? index + 4
              : index < 20
                ? index + 6
                : index < 24
                  ? index + 8
                  : index < 28
                    ? index + 10
                    : index + 12;
      return hex[position];
    }
    return char;
  }).join("");
}

export { generateUuid };
