# Nirmana Studio

Studio desain vektor, pola geometris, dan Op-Art berbasis web untuk eksplorasi prinsip nirmana — dapat diakses langsung di **[https://nirmanastudy.my.id](https://nirmanastudy.my.id)**.

---

## Fitur Utama

- **Auto Grid** — Sistem grid matematis otomatis (persegi, diagonal, isometrik, dan radial) untuk komposisi presisi.
- **Palet 11 Turunan Warna** — Generator palet warna harmonis dengan 11 tingkat turunan warna (tint, tone, dan shade) untuk studi warna nirmana.
- **Rust / WebAssembly Engine** — Mesin geometri dan pemrosesan berkinerja tinggi (`rust-engine/`) yang dikompilasi ke `public/nirmana_engine.wasm`.
- **Progressive Web App (PWA)** — Mendukung instalasi langsung ke perangkat desktop maupun mobile lengkap dengan manifest, ikon, dan service worker.
- **Bingkai Drawing Paper Realistis** — Pilihan bingkai dan tekstur kertas gambar realistis (spiral, taped, dan drafting paper) untuk presentasi karya.
- **Shortcut Keyboard PC** — Dukungan penuh pintasan keyboard untuk alur kerja cepat di desktop, dilengkapi modal cheat-sheet interaktif.
- **Live Visitor** — Widget indikator pengunjung aktif yang ringkas, responsif di mobile, dan ramah privasi.

---

## Stack Teknologi

- **Frontend:** React 19, TypeScript, Vite 8
- **Compute Engine:** Rust (`wasm32-unknown-unknown`) -> WebAssembly
- **Runtime & Hosting:** Cloudflare Workers (`worker/index.js`, `wrangler.jsonc`) & Cloudflare D1

---

## Panduan Build Lokal

### Prasyarat

- **Node.js** (disarankan v20+ / npm)
- **Rust & Cargo** ([rustup.rs](https://rustup.rs)) — hanya diperlukan jika ingin mengompilasi ulang modul WebAssembly (`rust-engine/`)

### Langkah Build

1. **Instalasi dependensi:**

   ```bash
   npm install
   ```

2. **Menjalankan server pengembangan (dev):**

   ```bash
   npm run dev
   ```

3. **Build produksi (Frontend & TypeScript):**

   ```bash
   npm run build
   ```

4. **Build lengkap (termasuk kompilasi ulang Rust/Wasm ke `public/nirmana_engine.wasm`):**

   ```bash
   npm run build:all
   ```

   *(Skrip `build:wasm` akan otomatis menambahkan target `wasm32-unknown-unknown` jika belum terpasang, lalu menjalankan `wasm-opt -Oz` apabila tersedia.)*

---

## Lisensi

Proyek ini dilisensikan di bawah **GNU Affero General Public License v3.0 (AGPL-3.0)**. Lihat file [LICENSE](./LICENSE) untuk teks lisensi lengkap.
