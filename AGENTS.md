# Panduan Kerja Agen AI — Nirmana Studio

## 1. Bahasa
- Selalu berkomunikasi dengan pengguna dalam Bahasa Indonesia yang ringkas dan jelas.

## 2. Arsitektur
- Stack: **Vite 8 + React 19 + TypeScript + Rust/Wasm** (`rust-engine/`).
- Hosting & Runtime: **Cloudflare Workers** (`worker/index.js` + `wrangler.jsonc`) untuk domain utama `https://nirmanastudy.my.id` (dengan `301` redirect dari `nirmana.aispora.my.id` dan `www.nirmanastudy.my.id`).

## 3. Guardrail Kode
- **Undo/Redo History (`src/pages/Workspace.tsx`):** Pertahankan jumlah panggilan `setHistory(` tetap tepat **3 kali**.
- **SEO & Static Assets (`wrangler.jsonc` & `worker/index.js`):** Pertahankan `html_handling: "none"`, `not_found_handling: "none"`, dan `run_worker_first: true` di `wrangler.jsonc` agar aturan redirect `301` dan respons `404` di `worker/index.js` tetap berjalan.
- **Label Versi (`src/App.tsx`):** Pastikan keempat label versi di `src/App.tsx` selalu konsisten saat menaikkan versi rilis.

## 4. Build & Deploy
- Perubahan frontend/worker: wajib jalankan `npm run build` (`tsc -b && vite build`) sampai exit code `0`.
- Perubahan Rust/Wasm (`rust-engine/`): wajib jalankan `npm run build:all` agar `public/nirmana_engine.wasm` ikut terkompilasi.
- Deploy ke Cloudflare menggunakan `npx wrangler deploy`.
