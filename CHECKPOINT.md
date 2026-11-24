# CHECKPOINT — Nirmana Studio

Terakhir diperbarui: 2026-11-18 (v11 — PERSIAPAN PALET WARNA & KONTROL GARIS GEOMETRI: audit READ-ONLY selesai, spesifikasi final; BELUM diimplementasi)

## 1. Lokasi proyek
- Direktori: `/root/aispora/nirmana-studio` (repo git baru, branch `main`, BELUM ada commit — semua file untracked).
- File inti: `src/pages/Workspace.tsx` (3649 baris per 2026-11-18), `src/types/document.ts` (141 baris).
- Build: `npm run build` = `tsc -b && vite build`. Node deps terpasang di `node_modules/` (termasuk `typescript`, `vite`, `lucide-react@1.72.0`).

## 2. Fitur selesai & terverifikasi (statis)
- **Tipe data Arc lengkap**: `ArcObject` di `document.ts` (baris 62–72) dan union `DocumentObject` tunggal berisi `Point|Line|Rectangle|Circle|Arc|Polygon` (baris 86–92) — duplikat union sudah dihapus.
- **Geometri Arc**: helper `getArcGeometry`, `positiveAngle`, `getArcPath`, `distanceToArc` (baris ~2035–2147) — return `null`/`Infinity` saat titik degeneratif (koliner).
- **Hit-testing Arc**: `findObjectAt` baris 800–815 pakai `distanceToArc(point, {x1,y1}, {xm,ym}, {x2,y2}) <= tolerance`; struktur `if/else if` eksplisit per tipe (point→arc→line→rectangle→polygon→circle), tidak ada `else` fallback.
- **Rendering Arc**: `<path d={getArcPath(...)}>` di loop render (baris 1585–1606) + marker titik kontrol saat selected; fallback `<line>` hanya untuk tipe line.
- **`getObjectBounds` & `translateObject`** sudah menangani arc (baris 108–121, 169–180).
- **Tool Arc (3 klik)**: 
  - `Tool` union + `"arc"` (baris 38); ikon `Spline` diimport (baris 22) & entri toolbar (baris 369).
  - State draft `arcStart/arcEnd/arcPreview` (286–288); derived `arcPreviewPath` (357–360).
  - `handleCanvasClick` branch arc (921–963): klik1→start, klik2→end (tolak < GRID_SIZE), klik3→middle + validasi `getArcGeometry` → `commitObjects([...objects, arc], "Arc dibuat")` → reset draft.
  - Preview: garis start→cursor (1713–1727) & kurva `getArcPath` (1729–1742); `handlePointerMove` update (1037–1040).
  - `cancelInteraction` reset arc (1197–1199); Escape batalkan draft arc + deps effect (687–697, 723); `drawing-mode` crosshair (1424); hint panel (1982–1983).
- **Fix TS18047**: guard preview kurva sudah menyertakan `arcPreview &&` (baris 1729).
- Semua perubahan di atas **diverifikasi statis** (grep konsistensi referensi, balance `{}`/`()`/`[]` = 0, read_file per-section).
- **Arc tool diverifikasi langsung**: Master menguji langsung di browser dan mengonfirmasi seluruh fungsi Arc bekerja — membuat arc 3 klik, rendering kurva SVG, hit-testing, history/undo, autosave, dan pembatalan.
- **Text Tool (v3, baru diimplementasikan — BELUM diverifikasi build)**: `TextObject` di `document.ts` (`{id,type:"text",layerId?,x,y,content,fontSize,color}`) + union `DocumentObject` kini 7 tipe; case `"text"` di `validateObject` (nirmanaFile.ts); Workspace.tsx: `Tool` union + `"text"`, ikon `Type`, entri toolbar, branch `handleCanvasClick` (klik → buat "Teks", fontSize 10, color #202820), cabang render `<text>` + marker seleksi `<rect>`, `findObjectAt` (point-in-rect + tolerance), `getObjectBounds` (estimasi lebar = len×fontSize×0.6), `translateObject`, `updateSelectedGeometry` (x/y), handler baru `updateSelectedText` (content/fontSize/color), panel property (textarea + number + color input), `drawing-mode`, hint; `App.tsx` `ProjectThumbnail` cabang `<text>`; CSS `.ws-text-input` + `.ws-color-input`.
- **Text Tool: BUILD TER_VERIFIKASI** (dikonfirmasi Master setelah implementasi).
- **Multi-selection (v4, terverifikasi)**: state `selectedIds: string[]` + `marquee: MarqueeState | null`; helper `selectOnly`/`toggleSelectedId`/`clearSelection`; `DragState.selectedIds`; shift+click toggle objek; shift+click area kosong = tambah semua objek di layer aktif; marquee drag area kosong → pilih objek beririsan (hanya layer aktif, visible, unlocked); drag objek terpilih = drag massal (posisi relatif terjaga, clamp gabungan, 1 history entry "Objek dipindahkan"); duplicate massal (id baru per objek); delete massal; move-to-layer massal; render marker `selectedIds.includes`; overlay marquee; `cancelInteraction` reset marquee + seleksi; guard layer visible/locked di semua jalur seleksi.
- **Mobile double-tap multi-selection (v5, SELESAI & terverifikasi)**: deteksi via `PointerEvent.pointerType` (touch/pen vs mouse); konstanta `DOUBLE_TAP_MS=300`, `DOUBLE_TAP_SLOP_MM=3`; state `pendingTap` + `tapTimerRef` + `pointerDownRef`; helper `cancelPendingTap`/`schedulePendingTap`/`commitPendingTapAsDouble`; touch tap tunggal → pending 300ms → `selectOnly` (ganti seleksi) + dragState bila pointer masih down; double-tap objek → `toggleSelectedId` (tambah/keluarkan, pertahankan sisanya); tap objek lain → commit pending sebagai single-tap dulu; gerakan > 3mm membatalkan pending dan memulai drag; `handlePointerUp` set pointerDownRef=false (timer yang commit single-tap, no dragState); `cancelInteraction` (pointercancel/tool change/undo/redo) membatalkan timer; overlay feedback visual hijau putus-putus pada objek pending; CSS `-webkit-tap-highlight-color: transparent`; desktop (mouse) tetap pakai klik + shift+click existing.
- **Mobile multi-selection (v5): SELESAI & TER_VERIFIKASI** — build production BERHASIL (dikonfirmasi Master, 2026-11-13) dan pengujian Android langsung dikonfirmasi Master: double-tap selection & deselection, marquee selection, drag multi-selection, duplicate & delete multi-selection, undo/redo, autosave & pemulihan proyek, pergantian tool. Pengujian desktop (mouse) aktual **belum dikonfirmasi** (lihat bagian 5).
- **Rotasi via panel luar Canvas (v7, SELESAI & TERVERIFIKASI — 2026-11-13)**: rotation handle di Canvas **dinonaktifkan** (flag `CANVAS_ROTATION_ENABLED = false`, ~baris 98; mesin gesture `handleRotateStart/Move/End/Cancel` dipertahankan agar `noUnusedLocals` lolos dan handle bisa dihidupkan lagi hanya dengan mengubah flag). Rotasi kini penuh lewat **panel Selection Inspector**: input angka absolut `Rotasi (°)` (step 0.1), tombol delta `−15° / −1° / +1° / +15°`, checkbox `Snap 15°`, tombol `Reset 0°`. Semantik: input angka = **absolut sama untuk seluruh selectedIds**; tombol delta = **delta relatif per objek**; normalisasi `[0,360)` via `normalizeRotation`; Reset = 0° untuk semua; **satu `commitObjects` per aksi**. Helper baru `normalizeRotation` (~165) & `getRotationSelectableIds` (~169, filter per objek visible+unlocked). Pivot/render `rotate(rotation pivotX pivotY)`/penyimpanan rotasi/undo-redo/autosave **dipertahankan**. Build: `tsc -b` exit 0 + `vite build` exit 0 (2092 modules, js 311.82 kB / gzip 96.55 kB). Pengujian manual Master (**Android + desktop**) **dikonfirmasi berhasil** — termasuk drag pasca-rotasi (Ops A `translateObjectScreen` divalidasi tidak terbalik). **KOREKSI v8: klaim ini tidak lengkap — lihat entri v8 di bawah.**
- **Drag objek terotasi & pivot tertinggal (v8, FIXED & TESTED — 2026-11-14)**: dua penyebab diperbaiki di `src/pages/Workspace.tsx`. (A) `translateObjectScreen` (516-522) **menghapus inverse rotasi** → `return translateObject(object, dxScreen, dyScreen);` (delta kanvas dipakai langsung). (B) `translateObject` (494-514) kini **pembungkus**: memanggil `translateGeometry` (442-492 — logika geometri asli dipindah utuh: point/arc/line/rectangle/polygon/text/default circle cx,cy) lalu menggeser `pivotX`/`pivotY` sebesar (dx,dy) bila keduanya `number` finite; pivot **tidak** dibuat bila tidak ada/tidak valid, dan tidak digeser dua kali. Efek: pivot ikut berpindah → translasi kanonik = translasi layar = d → visual = d untuk **semua θ** dan semua jenis pivot; `duplicateSelected` (2157) otomatis ikut benar. `findObjectAt` (1338), `getPivot` (149), `getRotation` (144), `rotatePoint` (187), panel rotasi, pemetaan pointer (`getRawCoordinate` 1272), dan snapping **tidak diubah**.
- **Patch Korektif Tahap 1A (v9, FIXED & TESTED — 2026-11-18)**: hanya `src/pages/Workspace.tsx` (3554 → 3608 baris). (A) **Pivot Line** — `updateSelectedGeometry` cabang `line` (L2172-2205): helper `hasExplicitPivot` + `withLinePivot`; pivot eksplisit digeser sebesar **perubahan titik tengah** `((newX1−oldX1)+(newX2−oldX2))/2` per sumbu (update per-field → `(v−old)/2`). (B) **Pivot Arc** — `updateSelectedArc` (L2287-2313): pivot digeser sebesar **perubahan pusat bounds** (`getCanonicalBounds` arc, anchor aktual `getPivot`) sebelum/sesudah edit koordinat. (C) **Pivot baru TIDAK dibuat** — kedua cabang hanya menggeser bila `pivotX` & `pivotY` dua-duanya `number` finite; bila tidak ada/tidak valid, objek dikembalikan apa adanya. (D) **Input ukuran selaras Snap ON/OFF** — Lebar/Tinggi rect (L3283-3284) & Radius (L3290): `min`/`step` = `snapEnabled ? gridSpacingMm : POSITION_INTERVAL_MM` (bukan lagi `GRID_SIZE` 10 mm hardcoded). (E) **Font size** — `min={4} step={1}` (L3321), mengikuti handler `updateSelectedText` (tolak `< 4`, `Math.round`). Build: `tsc -b` exit 0 + `vite build` exit 0 (2093 modules, js 317.62 kB / gzip 98.13 kB). **Pengujian manual Master dikonfirmasi berhasil** (2026-11-18). Rincian: `references/tahap-1a-pivot-minstep-2026-11-16.md`.
- **Pemulihan Auto-Align / BASE GRID 10 MM (v10, FIXED & TESTED — 2026-11-18)**: hanya `src/pages/Workspace.tsx` (3608 → 3649 baris). (A) `BASE_ALIGN_MM = 10` (L104) + `alignmentStepMm` (L1375) — satu aturan: Snap ON → `gridSpacingMm`, Snap OFF → 10 mm; satu hasil kuantisasi (tanpa snapping ganda). (B) Helper baru terpisah dari `snapToGrid`: `alignToBase()` (L1399), `resolveAlignment()` (L1409), `quantizeRadius()` (L1415). (C) `getOctilinearEnd` (L1430): guard `if (!snapEnabled) return rawEnd` dihapus → octilinear 45° selalu aktif, panjang kelipatan `alignmentStepMm`. (D) Pembuatan Point (L1691), Line start (L1710), Rect/Circle start (L1720), preview (L1851), Rect/Circle end (L1976) memakai `resolveAlignment`; ambang line/rect/radius = `alignmentStepMm`. (E) Circle: radius commit (L2003) & preview JSX (L3109) sama-sama `quantizeRadius` (preview = hasil akhir). (F) Panel: `updateSelectedGeometry` step = `alignmentStepMm` (L2158) untuk point/line/rect/circle; **Text & Arc tetap 0,5 mm** (`updateSelectedArc` tidak diubah); JSX step/min point/line/rect/circle ikut `alignmentStepMm`. (G) Label "Line mode" L3156: "Free" → "Octilinear (base 10 mm)". Build: `npm run build` exit 0 (2093 modules, js 317.85 kB / gzip 98.30 kB). **Pengujian manual Master dinyatakan LULUS** (2026-11-18). Rincian: `references/auto-align-restoration-2026-11-18.md`.
## 3. Sedang dikerjakan
Tidak ada pekerjaan implementasi aktif. Audit READ-ONLY Palet Warna + Kontrol Garis Geometri SELESAI dan **spesifikasi final** tersusun (v11, lihat bagian 9) — **BELUM ada izin implementasi, BELUM ada source code diubah**. Pemulihan Auto-Align / BASE GRID (v10) SELESAI — build production exit 0 & pengujian manual Master dinyatakan LULUS (2026-11-18). Patch Korektif Tahap 1A (v9) juga SELESAI. **Rotasi Line masih menjadi pekerjaan tertunda dan sengaja ditunda oleh Master** (status: BELUM selesai). Pekerjaan lama yang masih terbuka: pengujian desktop aktual (mouse) untuk fitur v4/v5 dan uji langsung Text Tool.

## 4. File terakhir diubah
- `CHECKPOINT.md` — update v11 (persiapan Palet Warna & Kontrol Garis Geometri: spesifikasi final, BUKAN fitur selesai).
- `/root/.hermes/skills/nirmana-studio-workspace/SKILL.md` + `references/palette-garis-audit-2026-11-18.md` — Tahap 3 → v11: keputusan Master tercatat; pertanyaan terbuka (a)-(d) selesai.
- `src/pages/Workspace.tsx` — v10 (auto-align): `BASE_ALIGN_MM`, `alignmentStepMm`, `alignToBase`, `resolveAlignment`, `quantizeRadius`; `getOctilinearEnd` guard dihapus; pembuatan/preview/commit Point/Line/Rect/Circle + panel point/line/rect/circle mengikuti aturan alignment. Build exit 0; pengujian manual Master LULUS.
- `/root/.hermes/skills/nirmana-studio-workspace/SKILL.md` + `references/auto-align-restoration-2026-11-18.md` — status Tahap 2A → FIXED & TESTED (v10).
- `CHECKPOINT.md` — update v9 (Patch Korektif Tahap 1A: FIXED & TESTED; rotasi Line tertunda).
- `/root/.hermes/skills/nirmana-studio-workspace/SKILL.md` + `references/tahap-1a-pivot-minstep-2026-11-16.md` — status Tahap 1A → FIXED & TESTED (v9); catatan rotasi Line tertunda.
- `CHECKPOINT.md` — update v8 (drag objek terotasi & pivot tertinggal: FIXED & TESTED).
- `src/pages/Workspace.tsx` — v8 (drag terotasi & pivot): `translateGeometry` baru (442-492, dipisah dari `translateObject`), `translateObject` pembungkus (494-514, geser pivot finite sekali), `translateObjectScreen` (516-522) hapus inverse rotasi. Call site drag 1787/1913 & duplikasi 2157 memakai jalur yang sama. Build `tsc -b && vite build` exit 0; pengujian manual Master dikonfirmasi.
- `CHECKPOINT.md` — update v7 (Rotasi via panel luar Canvas, SELESAI & terverifikasi).
- `src/pages/Workspace.tsx` — v7 (rotasi dipindah ke panel): flag `CANVAS_ROTATION_ENABLED = false` (~98), helper `normalizeRotation` (~165) + `getRotationSelectableIds` (~169), `updateSelectedRotation`/`adjustSelectedRotation`/`resetSelectedRotation` (~2048–2101), gerbang JSX rotation handle (~2355), 4 tombol delta `−15°/−1°/+1°/+15°` (~2978–2983, reuse `.ws-selection-actions`, tanpa CSS baru). Build tsc+vite exit 0; pengujian manual Master dikonfirmasi.
- `src/pages/Workspace.tsx` — Ops A (drag rotated object): helper `translateObjectScreen` (~493–501, inverse-rotasi delta layar → canonical) dipakai di `handlePointerMove` (~1764) & `handlePointerUp` (~1890); `translateObject` (~441–491) dan `duplicateSelected` (~2132) dibiarkan utuh. Presisi layar 0,5 mm (`POSITION_INTERVAL_MM`) dipertahankan.
- `CHECKPOINT.md` — update v6 (finalisasi). Tidak ada kode aplikasi yang diubah pada finalisasi ini.
- `src/pages/Workspace.tsx` — Mobile double-tap (konstanta DOUBLE_TAP_MS/SLOP, state pendingTap/timer/pointerDownRef, helper gesture, pointerdown/move/up select, overlay feedback).
- `CHECKPOINT.md` — update v4.
- `src/types/document.ts` — interface `TextObject` + union 7 tipe.
- `src/engine/nirmanaFile.ts` — case `"text"` di `validateObject`.
- `src/pages/Workspace.tsx` — Text tool (toolbar, click-create, render, hit-test, bounds, translate, edit handlers, panel, hint, drawing-mode).
- `src/App.tsx` — cabang `<text>` di `ProjectThumbnail`.
- `src/pages/Workspace.css` — `.ws-text-input`, `.ws-text-input:focus`, `.ws-color-input`.
- `CHECKPOINT.md` — sistem checkpoint (file ini); pembaruan tidak mengubah kode proyek.
- `src/pages/Workspace.tsx` — 12 titik perubahan (Arc tool + fix TS18047 di baris 1729).
- `src/types/document.ts` — dedup union `DocumentObject`.

## 5. Build & pengujian terakhir
- **v11: TIDAK ada build baru** — murni dokumentasi persiapan (tanpa perubahan source). Build terakhir tetap dari v10: `npm run build` exit 0 (2093 modules, js 317.85 kB / gzip 98.30 kB).
- **Pemulihan Auto-Align / BASE GRID (v10): FIXED & TESTED** — build production **BERHASIL** (`npm run build` exit 0; 2093 modules, js 317.85 kB / gzip 98.30 kB). **Pengujian manual Master dinyatakan LULUS** (2026-11-18) untuk: Snap OFF = base alignment 10 mm (pembuatan & panel), Snap ON = `gridSpacingMm`, Line octilinear 45° (preview = hasil akhir), Rectangle/Circle/Point mengikuti alignment, circle preview = commit, tanpa snapping ganda; Text & Arc tetap 0,5 mm.
- **Patch Korektif Tahap 1A (v9): FIXED & TESTED** — build production **BERHASIL** (`tsc -b && vite build` exit 0; 2093 modules, js 317.62 kB / gzip 98.13 kB). **Pengujian manual Master dikonfirmasi berhasil** (2026-11-18) untuk: pivot Line mengikuti perubahan titik tengah, pivot Arc mengikuti perubahan pusat bounds, pivot tidak dibuat bila sebelumnya tidak tersedia, input ukuran mengikuti aturan Snap ON/OFF, dan font size `min 4` / `step 1`. Build diverifikasi ulang dari repo ini pada 2026-11-18.
- **Drag objek terotasi & pivot tertinggal (v8): FIXED & TESTED** — build production **BERHASIL** (`tsc -b && vite build` exit 0; 2093 modules, js 312.20 kB / gzip 96.73 kB, built in 2.88s). Pengujian manual Master **dikonfirmasi berhasil** untuk perbaikan drag pasca-rotasi & perilaku pivot. Catatan: Master tidak menyertakan rincian per-skenario, jadi **matriks 14 skenario** di audit TAHAP 1 **tidak** diklaim semuanya lulus — hanya yang benar-benar diuji & dikonfirmasi.
- **Mobile multi-selection (double-tap): SELESAI** — build production **BERHASIL** (dikonfirmasi Master, 2026-11-13). Pengujian Android langsung oleh Master terkonfirmasi:
  - Double-tap selection (objek belum terpilih → ditambahkan; seleksi lain tetap).
  - Double-tap deselection (objek sudah terpilih → dikeluarkan; seleksi lain tetap).
  - Marquee selection (drag area kosong).
  - Drag multi-selection (seluruh objek terpilih bergerak bersama).
  - Duplicate & Delete multi-selection.
  - Undo/Redo.
  - Autosave & pemulihan proyek.
  - Pergantian tool.
- **Rotasi via panel luar Canvas (v7): SELESAI & TER_VERIFIKASI** — build production **BERHASIL** dan **pengujian manual Master dikonfirmasi** (2026-11-13, Android + desktop):
  - Handle rotasi Canvas dimatikan via flag; rotasi penuh lewat panel (input absolut + tombol ±1°/±15° + Snap 15° + Reset 0°).
  - Multi-selection: tombol delta = delta relatif per objek; input angka = absolut sama; satu commit per aksi (undo/redo konsisten).
  - Pivot, penyimpanan rotasi, undo/redo, autosave dipertahankan; presisi drag 0,5 mm (Ops A) divalidasi.
  - Build: `tsc -b` exit 0; `vite build` exit 0 (2092 modules, js 311.82 kB / gzip 96.55 kB).
- **Drag pada objek terotasi (Ops A): SELESAI & TERVERIFIKASI** — build production **BERHASIL** + pengujian manual Master dikonfirmasi (drag pasca-rotasi tidak lagi terbalik/berlawanan). `translateObjectScreen` (~493–501) + call site ~1764/~1890; `translateObject` & duplicate utuh. Presisi layar 0,5 mm. **KOREKSI 2026-11-14 (v8): klaim ini TIDAK lengkap** — inverse rotasi hanya benar untuk pivot tersimpan; objek buatan sesi ber-pivot dinamis tetap salah. Lihat entri v8 & `references/drag-pivot-audit-2026-11-14.md`.
- **Pengujian desktop (mouse): BELUM dikonfirmasi** — perilaku klik + shift+click + marquee + drag massal (v4/v5) belum diuji langsung di desktop setelah implementasi v5 (harus dilakukan Master).
- Verifikasi statis terakhir: balance `{}`/`()`/`[]` = 0; helper gesture terdefinisi; `pointerDownRef` mencegah dragState yatim; semua path pointerdown select mempunyai cancel/return yang benar.
- **Production build setelah implementasi Arc: BERHASIL** (dijalankan Master, 2026-11-12):
  - 2092 modules transformed
  - JavaScript bundle: 299.06 kB
  - gzip: 93.11 kB
  - Selesai dalam 4.24 detik
  - Lolos `tsc -b` (0 error TypeScript) + `vite build`.
- **Uji langsung Arc tool oleh Master**: semua fungsi Arc bekerja — 3 klik membuat arc, rendering kurva SVG, hit-testing, history/undo, autosave, pembatalan (Escape/tool-switch).
- **Text Tool: build production BERHASIL** (dikonfirmasi Master setelah implementasi v3).
- **Multi-selection (v4, dasar): terverifikasi** sebagai bagian dari pengujian Android v5 di atas (shift+click toggle, marquee, drag massal, duplicate/delete massal).
- **Text Tool: BELUM diuji langsung Android/desktop** (hanya build yang terkonfirmasi).
- Catatan (DIKOREKSI 2026-11-14): catatan lama "npm run build tidak bisa dijalankan di PRoot" **tidak berlaku** — Node ada di `/root/.hermes/node/bin/node` dan build v8 berhasil dijalankan dari sesi ini (exit 0). Build & uji manual tetap bisa di mesin Master.

## 6. Bug / pekerjaan belum selesai
- Build & uji Mobile multi-selection: **SELESAI** — build production lolos dan pengujian Android dikonfirmasi Master (lihat bagian 5).
- **Terbuka**: pengujian desktop (mouse) aktual — klik + shift+click + marquee + drag massal belum dikonfirmasi langsung.
- **Terbuka**: pengujian langsung Text Tool di Android/desktop (hanya build yang terkonfirmasi).
- **Rotasi Line (TERBUKA — DITUNDA/DEFERRED oleh Master; jangan tandai selesai)**: dilaporkan Master 2026-11-16 — objek Line tidak bisa dirotasi meskipun perintah rotasi telah ditekan. Masih pekerjaan tertunda dan **sengaja ditunda oleh Master**; audit read-only terpisah. Status: BELUM selesai.
- **Temuan v8 (riwayat — kini DITUTUP oleh Tahap 1 / 1A)**:
  - **Inkonsistensi snap drag** (v8): `handlePointerMove` snap `POSITION_INTERVAL_MM` (0,5 mm) vs `handlePointerUp` snap `GRID_SIZE` (10 mm) → posisi final meloncat ke grid 10 mm saat pointer dilepas (drag <5 mm bisa kembali ke 0). **DITUTUP v9**: `handlePointerUp` kini memakai `snapEnabled ? gridSpacingMm : bebas` (L1993-2002), konsisten dengan `handlePointerMove`.
  - **`updateSelectedGeometry` tidak menggeser pivot** (v8): panel posisi mengubah X/Y/dsb. secara absolut tanpa memindahkan `pivotX`/`pivotY` → pivot basi setelah edit panel (kelas bug B). **DITUTUP v9**: `shiftPivotBy` (L2128-2162) untuk point/rect/circle/text + cabang **line** (L2172-2205) & **arc** (L2287-2313) pada Tahap 1A.
- **Kandidat perbaikan (belum dikerjakan, di luar scope)**:
  - ~~`updateSelectedGeometry` belum menangani arc — panel property arc masih read-only~~ **DITUTUP Tahap 1**: panel arc kini editable (6 input X1/Y1/Xm/Ym/X2/Y2, `updateSelectedArc`).
  - Draft arc tidak punya shortcut keyboard khusus (Escape sudah menangani pembatalan).
  - Estimasi bounds teks (len×fontSize×0.6) bisa tidak presisi untuk font proporsional; alternatif akurat = SVG `getBBox` via ref (belum diterapkan).
  - Bug pre-existing (di luar scope): `ProjectThumbnail` di App.tsx masih merender arc sebagai garis lurus (fallback `<line>`).

### Technical debt — Mobile multi-selection (4 risiko minor, non-blocker)
1. **Timer tidak dibersihkan saat komponen unmount** — `tapTimerRef` (baris ~308) tidak punya cleanup `useEffect`. Kalau user menekan Back tepat saat timer pending, timer bisa fire setelah unmount (React 18+: warning konsol, tidak fatal). Mitigasi opsional: `useEffect(() => () => { if (tapTimerRef.current !== null) window.clearTimeout(tapTimerRef.current); }, [])`.
2. **Timer pending + interaksi panel** — `duplicateSelected`, `deleteSelected`, `moveSelectedToLayer` tidak memanggil `cancelPendingTap()`. Dampak ringan: timer fire → `objects.find(id)` bisa `undefined` → return aman. Mitigasi opsional: panggil `cancelPendingTap()` di awal operasi panel.
3. **Marquee vs tap: cakupan layer** — marquee hanya layer aktif (`object.layerId !== activeLayerId` di baris ~1490), tap/double-tap memilih objek di semua layer visible+unlocked (baris ~1184). Perilaku existing; spesifikasi hanya melarang layer tersembunyi/terkunci. Mitigasi: keputusan desain terpisah bila ingin konsistensi.
4. **Guard locked duplicate/delete massal = batal semua** — `.some(layer.locked)` membatalkan seluruh operasi bila sebagian objek terkunci. Perilaku existing (v4). Mitigasi: skip objek terkunci, bukan batal semua (perlu keputusan Master).
- Bukan bug tapi catatan: `patch_nirmana_io.py` & `patch_thumbnail.py` ada di root proyek (untracked) — kemungkinan artefak sesi lain, belum ditinjau.

## 7. Langkah berikutnya (spesifik)
1. **Rotasi Line (DITUNDA oleh Master)**: bug dilaporkan 2026-11-16; masih terbuka dan sengaja ditunda. Audit read-only terpisah bila Master memintanya; jangan tandai selesai.
2. **Uji desktop (mouse)**: klik + shift+click + marquee + drag massal + double-click — pastikan perilaku existing tidak berubah (belum dikonfirmasi).
3. **Uji langsung Text Tool** di Android/desktop (edit konten/ukuran/warna, drag, undo/redo) — build sudah lolos, uji langsung belum.
4. (Opsional) Terapkan mitigation technical debt 1–4 bila Master menyetujui.
5. Commit awal repo (semua file masih untracked — termasuk `src/` dan `CHECKPOINT.md`).

## 8. Instruksi penting untuk melanjutkan
- **Status akhir v11 (2026-11-18)**: **PERSIAPAN** — audit READ-ONLY Palet Warna + Kontrol Garis Geometri selesai; spesifikasi final tercatat (22 swatch = 2×11; target Rectangle/Circle/Polygon; section "Garis Geometri"; Point tetap terlihat; `showLines` preferensi tampilan; thumbnail menampilkan fill & garis). **BELUM diimplementasi; source code tidak berubah; build terakhir v10.** v10 auto-align tetap FIXED & TESTED; rotasi Line tetap tertunda.
- **Status akhir v10 (2026-11-18)**: Pemulihan Auto-Align / BASE GRID **FIXED & TESTED** — build production exit 0 & pengujian manual Master dinyatakan LULUS. Snap OFF = base alignment 10 mm; Snap ON = `gridSpacingMm`; Line octilinear 45°; Rectangle/Circle/Point & panel point/line/rect/circle mengikuti interval alignment; Text & Arc tetap 0,5 mm; circle preview = commit. **Rotasi Line tetap tertunda**. Pengujian desktop (mouse) aktual untuk fitur v4/v5 dan uji langsung Text Tool **belum dikonfirmasi**.
- **Saat sesi/model baru dimulai**: baca skill `nirmana-studio-workspace` dan file `CHECKPOINT.md` ini, lalu periksa kondisi aktual proyek (`grep`, `wc -l`, `read_file`) sebelum melanjutkan.
- **Status akhir v9 (2026-11-18)**: Patch Korektif Tahap 1A **FIXED & TESTED** — build production exit 0 & pengujian manual Master dikonfirmasi. Pivot Line mengikuti perubahan titik tengah; pivot Arc mengikuti perubahan pusat bounds; pivot baru tidak dibuat bila sebelumnya tidak tersedia; input ukuran mengikuti aturan Snap ON/OFF; font size `min 4` / `step 1`. **Rotasi Line tetap tertunda** (pekerjaan terbuka, sengaja ditunda oleh Master). Pengujian desktop (mouse) aktual untuk fitur v4/v5 dan uji langsung Text Tool **belum dikonfirmasi**.
- **Status akhir v8 (2026-11-14)**: Drag objek terotasi & pivot tertinggal (v8) **FIXED & TESTED** — build production exit 0 & pengujian manual Master dikonfirmasi. Rotasi via panel (v7) **SELESAI**; Ops A (`translateObjectScreen`) kini **ditingkatkan** (inverse rotasi dihapus, delta kanvas langsung). Dua temuan v8 **masih terbuka**: snap `handlePointerUp` 10 mm vs move 0,5 mm; `updateSelectedGeometry` tidak menggeser pivot. Pengujian desktop (mouse) aktual untuk fitur v4/v5 dan uji langsung Text Tool **belum dikonfirmasi**. Empat risiko minor v5 tercatat sebagai technical debt di bagian 6.
- **Node ADA di PRoot** di `/root/.hermes/node/bin/node` (v22.23.4) — build (`tsc -b`, `vite build`) bisa dijalankan dari sesi ini. Catatan lama "Node tidak tersedia" (v6) sudah tidak berlaku; jangan andalkan klaim itu.
- Struktur kode & pola penamaan lihat skill (tool system, `cancelInteraction`, `commitObjects`, guard layer, snap grid, pola preview JSX dashed `#8bbd45`).
- Jangan mengubah geometri/hit-testing arc atau tool lain saat mengerjakan fitur baru — pisahkan scope.
- Kode kompleks di luar Workspace.tsx (engine/documentFactory, storage/documentStorage) belum diaudit — baca dulu sebelum mengubah.

## 9. Rencana v11 — Persiapan Palet Warna & Kontrol Garis Geometri (SPESIFIKASI FINAL)
Status: **PERSIAPAN / SPESIFIKASI** — bukan fitur selesai. Tidak ada izin implementasi; source code tidak berubah; build terakhir tetap v10. Menunggu persetujuan implementasi Master.

Keputusan Master (2026-11-18):
- **Palet Warna**: Monochrome 11 tingkat + Colored 11 tingkat = **22 swatch**; lokasi **panel kanan workspace**; target pewarnaan **Rectangle, Circle, Polygon**; warna mengisi bidang (**fill**); **Text tetap memakai kontrol warna yang sudah tersedia**; **Point, Line, Arc bukan target fill**.
- **Kontrol Garis Geometri**: section baru **"Garis Geometri"** di panel kanan; tombol **Tampilkan Garis** dan **Sembunyikan Garis**; berlaku untuk **seluruh garis dan bentuk geometri**; default **Tampilkan Garis**; **Point tetap terlihat** saat garis disembunyikan; **fill bidang tetap terlihat**; highlight seleksi, preview, handle rotasi, dan marquee **tidak terpengaruh**; **Base Grid dikontrol secara terpisah**.
- **Penyimpanan**: properti **fill disimpan pada objek**; undo/redo mendukung perubahan warna; IndexedDB dan ".nirmana" mempertahankan warna; dokumen lama kompatibel; `showLines` adalah **preferensi tampilan global**, bukan properti objek.
- **Thumbnail**: menampilkan warna **fill**; garis konstruksi **selalu ditampilkan**; **tidak mengikuti status showLines** workspace.

File yang diperkirakan berubah saat implementasi:
- `src/types/document.ts` — tambah `fill?: string` pada RectangleObject / CircleObject / PolygonObject.
- `src/pages/Workspace.tsx` — render fill, state `showLines` + guard garis, konstanta palet 2×11, panel palet + section "Garis Geometri", handler apply fill (reuse `commitObjects`).
- `src/pages/Workspace.css` — styling swatch palet & tombol Tampilkan/Sembunyikan Garis.
- `src/engine/nirmanaFile.ts` — validasi opsional hex `fill`.
- `src/App.tsx` — thumbnail menampilkan fill.

Titik lanjut: Master meninjau & memberikan persetujuan implementasi. Setelah persetujuan eksplisit: READ-ONLY baseline check → implementasi terbatas → build → laporan → pengujian manual Master. Jangan nyatakan fitur selesai sebelum uji manual berhasil. Detail audit & nomor baris: `/root/.hermes/skills/nirmana-studio-workspace/references/palette-garis-audit-2026-11-18.md`.
