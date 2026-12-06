#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUST_DIR="$ROOT_DIR/rust-engine"
TARGET_WASM="$RUST_DIR/target/wasm32-unknown-unknown/release/nirmana_engine.wasm"
OUT_WASM="$ROOT_DIR/public/nirmana_engine.wasm"

if ! command -v cargo >/dev/null 2>&1; then
  echo "[build:wasm] Error: cargo tidak ditemukan. Install Rust terlebih dahulu (https://rustup.rs)." >&2
  exit 1
fi

if command -v rustup >/dev/null 2>&1; then
  if ! rustup target list --installed | grep -q "^wasm32-unknown-unknown$"; then
    echo "[build:wasm] Menambahkan target wasm32-unknown-unknown..."
    rustup target add wasm32-unknown-unknown
  fi
fi

echo "[build:wasm] Mengompilasi nirmana_engine (release)..."
(cd "$RUST_DIR" && cargo build --target wasm32-unknown-unknown --release)

if [ ! -f "$TARGET_WASM" ]; then
  echo "[build:wasm] Error: hasil kompilasi tidak ditemukan di $TARGET_WASM" >&2
  exit 1
fi

mkdir -p "$(dirname "$OUT_WASM")"
cp "$TARGET_WASM" "$OUT_WASM"

if command -v wasm-opt >/dev/null 2>&1; then
  echo "[build:wasm] Mengoptimalkan ukuran dengan wasm-opt -Oz..."
  wasm-opt -Oz "$OUT_WASM" -o "$OUT_WASM"
fi

SIZE_BYTES=$(wc -c < "$OUT_WASM" | tr -d ' ')
SIZE_KB=$(awk "BEGIN { printf \"%.1f\", $SIZE_BYTES / 1024 }")
echo "[build:wasm] Selesai -> public/nirmana_engine.wasm (${SIZE_KB} KB)"
