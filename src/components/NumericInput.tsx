import { useState, type InputHTMLAttributes } from "react";

export function parseNumericDraft(
  raw: string,
  options: {
    min?: number;
    max?: number;
    fallback: number;
    integer?: boolean;
  },
): number {
  const normalized = raw.trim().replace(",", ".");
  if (normalized === "" || normalized === "-" || normalized === "." || normalized === "-.") {
    return options.fallback;
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return options.fallback;
  let val = options.integer ? Math.round(parsed) : parsed;
  if (typeof options.min === "number") val = Math.max(options.min, val);
  if (typeof options.max === "number") val = Math.min(options.max, val);
  return val;
}

export interface NumericInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "type" | "value" | "onChange" | "min" | "max" | "step"
  > {
  value: number;
  onCommit: (nextValue: number) => void;
  min?: number;
  max?: number;
  step?: number | "any";
  integer?: boolean;
  fallback?: number;
}

/**
 * Input angka ramah HP & desktop:
 * - Saat fokus, pengguna bebas menghapus sampai kosong atau mengetik tanda minus/desimal
 *   tanpa langsung dipaksa ke angka minimum.
 * - Nilai divalidasi & di-clamp rapi saat selesai mengetik (onBlur / Enter),
 *   dan langsung update live jika input saat ini sudah berupa angka valid dalam rentang.
 */
export default function NumericInput({
  value,
  onCommit,
  min,
  max,
  integer = false,
  fallback,
  onBlur,
  onFocus,
  onKeyDown,
  ...rest
}: NumericInputProps) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string>(String(value));

  const displayValue = focused ? draft : String(value);

  const commitDraft = (rawText: string) => {
    const safeVal = parseNumericDraft(rawText, {
      min,
      max,
      fallback: fallback ?? value,
      integer,
    });
    onCommit(safeVal);
    setDraft(String(safeVal));
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode={integer && (min === undefined || min >= 0) ? "numeric" : "decimal"}
      value={displayValue}
      onFocus={(e) => {
        setFocused(true);
        setDraft(String(value));
        onFocus?.(e);
      }}
      onChange={(e) => {
        const raw = e.currentTarget.value;
        // Izinkan karakter angka, minus, titik, dan koma saat mengetik
        if (!/^-?[0-9]*[.,]?[0-9]*$/.test(raw)) return;
        setDraft(raw);
        // Jika angka valid dan dalam rentang, sinkronkan live tanpa memaksa saat masih kosong/sebagian
        const normalized = raw.trim().replace(",", ".");
        if (normalized !== "" && normalized !== "-" && normalized !== "." && !normalized.endsWith(".")) {
          const parsed = Number(normalized);
          if (
            Number.isFinite(parsed) &&
            (min === undefined || parsed >= min) &&
            (max === undefined || parsed <= max)
          ) {
            onCommit(integer ? Math.round(parsed) : parsed);
          }
        }
      }}
      onBlur={(e) => {
        commitDraft(draft);
        setFocused(false);
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          commitDraft(draft);
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          setDraft(String(value));
          setFocused(false);
          e.currentTarget.blur();
        }
        onKeyDown?.(e);
      }}
    />
  );
}
