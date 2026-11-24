# AUDIT TAHAP 1 — Drag objek terrotasi & pivot tertinggal

Status: **AUDIT SAJA** — tidak ada file diubah, tidak ada formatter/refactor.
Proyek: `/root/aispora/nirmana-studio` — `src/pages/Workspace.tsx` (3232 baris).
Baseline build: `node node_modules/typescript/bin/tsc -b` → **exit 0**.

---

## 1. Penyebab bug yang terbukti dari kode

Rumus render (baris 2421): `S(p) = P + R(θ)·(p − P)` dengan `P = getPivot(object)`.
Helper drag (baris 494-502): `Δ = R(−θ)·d`, lalu geometri `p → p + Δ`.

Konsekuensi visual:

| Pivot | Visual shift |
|---|---|
| P **tetap** (titik kanvas, tidak ikut) | `R(θ)·Δ = d` → **benar** |
| P **ikut berpindah** bersama geometri | `Δ = R(−θ)·d` → **salah** |

`getPivot` (149-164): bila `pivotX` **dan** `pivotY` ada → P titik kanvas tetap.
Bila tidak ada → pusat canonical (**dinamis**, ikut geometri).

**Fakta penentu:** objek yang dibuat lewat tool di sesi ini (rectangle/line/circle/dll.)
**tidak punya `pivotX`/`pivotY`**. Objek dibuat polos di `handlePointerUp`
(mis. 1785-1793) dan `commitObjects` (705-707) tidak menambah pivot. Hanya objek
yang di-load dari dokumen yang diberi pivot oleh `withRotationDefaults` (566).

### Penyebab A — terbukti (sesuai laporan)
Untuk objek buatan sesi (pivot dinamis), inverse rotasi di `translateObjectScreen`
menghasilkan visual shift `R(−θ)·d`, bukan `d`. Simulasi (fungsi identik kode):

| θ | drag ke bawah 10mm | drag ke kanan 10mm |
|---|---|---|
| 0° | (0, +10) ✓ | (+10, 0) ✓ |
| 1° | (+0.175, +9.998) — drift ✓ laporan | (+9.998, −0.175) |
| 30° | (+5, +8.66) | (+8.66, −5) |
| 90° | **(+10, 0) = KANAN** | (0, −10) = ATAS |
| 180° | (0, −10) = ATAS | (−10, 0) |
| 270° | (−10, 0) = KIRI | (0, +10) |

θ=90° drag bawah → kanan **persis** laporan ("di geser kebawah di gerak ke kanan");
θ=1° drift 0,175mm/10mm **persis** keluhan "diputar 1° sudah menganggu".

### Penyebab B — terbukti (terpisah)
`translateObject` (442-492) **tidak** memindahkan `pivotX`/`pivotY`. Untuk objek
ber-pivot tersimpan, setelah drag pivot tertinggal: simulasi → pusat geometri
(125,120) tapi pivot (125,110); rotasi +30° berikutnya membuat pusat visual jadi
(120, 118.66) — berayun ~5mm. `duplicateSelected` (2137) turut menyalin pivot basi.

### Penyebab C — dikecualikan
`getRawCoordinate` (1252-1265) afine layar→kanvas murni (clamp 0..width/height saja).
`handlePointerDown` (1569) dan `handlePointerMove` (1737-1738) memakai koordinat
kanvas yang konsisten. Tidak ada rotasi di jalur pemetaan → bukan penyebab.

---

## 2. Fungsi & baris terlibat

| Fungsi | Baris | Peran |
|---|---|---|
| `getRotation` | 144-147 | fallback 0 bila `rotation` bukan angka finite |
| `getPivot` | 149-164 | pivot tersimpan bila ada; else pusat canonical (dinamis) |
| `rotatePoint` | 187-206 | matriks sama dengan SVG `rotate` |
| `withRotationDefaults` | 378-388 | memberi pivot pada objek load (566) |
| `getObjectBounds` | 360-376 | AABB terrotasi (dipakai clamp/marquee) |
| `translateObject` | 442-492 | translasi canonical — **tidak** pindahkan pivot |
| `translateObjectScreen` | 494-502 | inverse rotasi — **berasumsi pivot tetap** |
| `getRawCoordinate` | 1252-1265 | pemetaan pointer (dikecualikan) |
| `findObjectAt` | 1318-1405 | hit-test, inverse rotasi (−rotation) — **jangan dihapus** |
| `handlePointerDown` | 1547-1664 | `dragState.start`, `originalObjects`, `selectedIds` |
| `handlePointerMove` | 1666-1771 | drag 1735-1770 → `translateObjectScreen` (1767) |
| `handlePointerUp` | 1773-1933 | drag 1863-1906 → `translateObjectScreen` (1893) |
| `duplicateSelected` | 2106-2145 | `translateObject(object, dx, dy)` (2137) |
| `updateSelectedRotation` | 2051-2072 | ubah `rotation` absolut; pivot tidak diubah |
| `adjustSelectedRotation` | 2074-2089 | delta rotasi per objek; pivot tidak diubah |
| `resetSelectedRotation` | 2091-2104 | rotasi → 0; pivot tidak diubah |
| `handleRotateStart/Move/End` | 779-903 | gesture rotasi (dinonaktifkan flag 99) |
| `commitObjects`/`commitDocumentState` | 705-707 / 690-703 | history + setObjects |
| render `transform` | 2412-2421 | `rotate(${rotation} ${pivot.x} ${pivot.y})` |
| state `objects` | 560-570 | `withRotationDefaults` saat load |

---

## 3. Alur koordinat pointer → posisi objek

1. Pointer (clientX/Y) → `getRawCoordinate` (1252-1265): `(client − rect) / rect.size × kanvas`, di-clamp.
2. `handlePointerDown` (1569): `position = getRawCoordinate(event)`; `findObjectAt` (1570)
   meng-inverse-rotasi pointer ke ruang canonical (1330-1333); `dragState.start = position`.
3. `handlePointerMove` (1737-1738): `rawDx = position.x − dragState.start.x` (koordinat **kanvas/layar**).
4. Snap (1740-1741): `POSITION_INTERVAL_MM` 0,5mm → `dx, dy`.
5. Clamp (1749-1762): bounds gabungan `getObjectBounds` (AABB **terrotasi**) → `dx, dy`.
6. `translateObjectScreen(object, dx, dy)` (1767 / 1893): `Δ = R(−θ)·d`; `translateObject`
   menggeser geometri canonical sebesar Δ; **`pivotX`/`pivotY` tidak diubah**.
7. Render: `rotate(rotation pivot.x pivot.y)` (2421) → `S(p) = P + R(θ)·(p − P)`.

Titik ketidakcocokan: langkah 6 memutar delta ke frame canonical dengan asumsi P tetap;
realita P dinamis (objek sesi) atau P basi (objek tersimpan).

---

## 4. Pemakaian `translateObject()`

- `translateObjectScreen` (501) → drag **move** (1767) dan **up** (1893).
- `duplicateSelected` (2137) → `translateObject(object, dx, dy)` dengan `dx=dy=GRID_SIZE`.
- Tidak ada pemakaian lain.
- **Multi-select** memakai `translateObjectScreen` per objek (1767/1893) dengan `dx/dy`
  **yang sama** → dengan pivot dinamis, tiap objek bergerak ke arah berbeda (grup terurai);
  dengan pivot tersimpan, semua benar. Ini menjelaskan kenapa multi-select rotasi beda
  "terurai".

---

## 5. Rancangan patch minimal & alasan teknis

**Desain 1 — pivot ikut berpindah bersama geometri (tanpa inverse rotasi).**

1. `translateObject` (442-492): ikut memindahkan `pivotX`/`pivotY` sebesar `(dx, dy)`
   bila keduanya `number` & `Number.isFinite`. Semua cabang sudah mengembalikan objek baru
   dengan spread `...object`, sehingga cukup 1 helper (mis. `shiftPivot`) yang diterapkan
   setelah cabang mana pun. Nama `translateObject` dipertahankan → call site tak berubah.
2. `translateObjectScreen` (494-502): **hapus inverse rotasi** → `return translateObject(object, dxScreen, dyScreen);`
   (alternatif: hapus helper ini, panggil `translateObject` langsung di 1767/1893 —
   diff sedikit lebih besar tapi lebih jujur secara nama).

**Alasan:** bila P ikut berpindah, `S'(p') − S(p) = (P+Δ) + R(θ)·(p−P) − [P + R(θ)·(p−P)] = Δ = d`.
Jadi translasi kanonik = translasi layar = `d`, visual shift = `d` untuk **semua θ**,
dan berlaku baik pivot dinamis maupun tersimpan. Ini sekaligus memperbaiki
`duplicateSelected` (karena memakai `translateObject`).

Validasi simulasi Desain 1 (drag 10mm, semua θ 0/1/30/90/180/270, pivot dinamis **dan** tersimpan):
- bawah → `(0, +10)`; kanan → `(+10, 0)`; multi-select rotasi beda → `(0, +10)` identik;
- duplikat → offset visual `(10,10)`; pasca-drag pivot = (125,120) → rotasi +30° → pusat visual tetap (125,120).

---

## 6. Risiko

- **Rotasi:** membaik — pivot tidak lagi basi; rotasi berputar di tempat.
- **Hit-test:** `findObjectAt` (1318-1405) **tidak diubah**; inverse rotasi yang di sana
  tetap diperlukan dan sudah benar (kompensasi sudut saja, translasi komutatif).
- **Snapping:** penemuan terpisah, pre-existing — `handlePointerUp` snap `GRID_SIZE` (10mm,
  1868-1869) vs `handlePointerMove` `POSITION_INTERVAL_MM` (0,5mm, 1740-1741). Efek: posisi
  meloncat ke grid 10mm saat pointer dilepas. Tidak disebabkan patch ini; rekomendasi
  terpisah (samakan ke 0,5mm) — perlu persetujuan.
- **Undo/redo:** aman — `commitDocumentState` menyimpan objek (termasuk pivot) ke history;
  pivot yang berpindah ikut tersimpan.
- **Duplikasi:** membaik — pivot duplikat ikut bergeser, offset visual (10,10) benar untuk semua θ.
- **Dokumen lama:** aman — `pivotX`/`pivotY` opsional; guard `Number.isFinite` menjaga objek
  tanpa pivot; `withRotationDefaults` (566) tidak diubah.
- **Panel rotasi:** tidak terdampak — `updateSelectedRotation`/`adjustSelectedRotation`/
  `resetSelectedRotation` hanya mengubah `rotation`, pivot sudah ikut mengikuti geometri.
- **Panel posisi (di luar scope, perlu keputusan):** `updateSelectedGeometry` (1962-2018)
  mengeset X/Y **absolut**, pivot tidak ikut → pivot bisa basi setelah edit X/Y panel.
  Kelas bug sama dengan B; tidak menyentuhnya di patch minimal ini.

---

## 7. Skenario pengujian setelah perbaikan

1. Buat rectangle baru (rotasi 0°) → drag bawah 10mm → turun 10mm.
2. Panel rotasi 90° → drag bawah → **turun** (bukan kanan).
3. Rotasi 270°/−90° → drag bawah → turun.
4. Rotasi 180° → drag bawah → turun (bukan atas).
5. Rotasi 1° → drag bawah 10mm → turun ~10mm, tanpa drift sideways.
6. Rotasi 30° → drag bawah → turun.
7. Drag kanan di θ 0/30/90/180/270 → kanan.
8. Multi-select: objek A rotasi 0° + B rotasi 90° → drag bawah → keduanya turun sama besar (grup kaku).
9. Duplikasi objek rotasi 90° → duplikat di kanan-bawah (10,10) visual.
10. Drag objek ber-pivot tersimpan → lalu rotasi panel +30° → berputar di tempat, tidak berayun.
11. Hit-test: klik objek terrotasi pada posisi visualnya → terpilih benar.
12. Undo/redo setelah drag → posisi & pivot konsisten.
13. Buka dokumen tersimpan (objek ber-pivot) → drag benar.
14. Presisi: drag 0,5mm → objek bergeser 0,5mm (dan tidak meloncat ke 10mm saat lepas —
    bila inkonsistensi snap disetujui diperbaiki).

---

**Kesimpulan:** dua penyebab terbukti — (A) inverse rotasi dengan pivot dinamis pada
objek buatan sesi, (B) pivot tersimpan tidak ikut berpindah. Pemetaan pointer (C) dikecualikan.
Patch minimal: `translateObject` memindahkan pivot + `translateObjectScreen` menghapus
inverse rotasi. Menunggu persetujuan Master sebelum implementasi.
