export interface HelpTreeSubItem {
  id: string;
  labelId: string;
  labelEn: string;
  descId: string;
  descEn: string;
}

export interface HelpTreeNode {
  id: string;
  labelId: string;
  labelEn: string;
  descId: string;
  descEn: string;
  subs: HelpTreeSubItem[];
}

export const HELP_TREE_DATA: Record<"menu" | "tools", HelpTreeNode[]> = {
  menu: [
    {
      id: "layout",
      labelId: "Layout",
      labelEn: "Layout",
      descId: "Mengatur tampilan meja kanvas, ukuran kertas, margin, dan simetri gambar.",
      descEn: "Configure canvas backdrop, paper size, margins, and drawing symmetry.",
      subs: [
        {
          id: "layout-backdrop",
          labelId: "Meja Kerja Kanvas",
          labelEn: "Canvas Backdrop",
          descId: "Pilih latar meja di sekitar kertas (Dark atau Light) agar mata nyaman dan kontras objek terlihat jelas.",
          descEn: "Switch the surrounding table backdrop (Dark or Light) for comfortable contrast.",
        },
        {
          id: "layout-orient",
          labelId: "Orientasi",
          labelEn: "Orientation",
          descId: "Ubah posisi kertas antara tegak (Portrait) atau mendatar (Landscape).",
          descEn: "Switch paper orientation between Portrait and Landscape.",
        },
        {
          id: "layout-paper",
          labelId: "Ukuran Kertas",
          labelEn: "Paper Size",
          descId: "Pilih ukuran standar A4, A3, atau atur ukuran panjang dan lebar sendiri (Custom mm).",
          descEn: "Choose A4, A3, or enter custom width and height in millimeters.",
        },
        {
          id: "layout-margin",
          labelId: "Margin Komposisi",
          labelEn: "Composition Margin",
          descId: "Menambahkan garis batas aman di tepi kertas agar komposisi Nirmana tetap rapi saat dicetak.",
          descEn: "Add a safe inner margin border so compositions stay balanced when printed.",
        },
        {
          id: "layout-mirror",
          labelId: "Live Mirror & Rotasi",
          labelEn: "Live Mirror & Rotation",
          descId: "Menggandakan goresan secara simetris otomatis (½, ¼ Kuadran, Radial 8×, Geser, atau Putar 2×/4×).",
          descEn: "Mirror strokes symmetrically in real time (½, ¼ Quad, Radial 8×, Repeat, or Rotate 2×/4×).",
        },
      ],
    },
    {
      id: "grid",
      labelId: "Grid",
      labelEn: "Grid",
      descId: "Mengatur garis bantu presisi dan membuat sel vektor Auto Grid yang bisa diisi warna.",
      descEn: "Configure guide grids and generate fillable vector Auto Grid cells.",
      subs: [
        {
          id: "grid-show",
          labelId: "Tampilkan Grid",
          labelEn: "Show Grid",
          descId: "Menampilkan atau menyembunyikan garis bantu kotak tipis di atas kertas kerja.",
          descEn: "Show or hide thin guide grid lines over the paper.",
        },
        {
          id: "grid-snap",
          labelId: "Snap to Grid",
          labelEn: "Snap to Grid",
          descId: "Membuat ujung garis, titik, dan bentuk otomatis menempel presisi ke perpotongan grid.",
          descEn: "Automatically snap points, lines, and shapes to grid intersections.",
        },
        {
          id: "grid-spacing",
          labelId: "Jarak Grid",
          labelEn: "Grid Spacing",
          descId: "Mengatur ukuran jarak antar garis grid (1–30 mm). Grid halus (< 5 mm) otomatis memperketat magnet snap.",
          descEn: "Set spacing between grid lines (1–30 mm). Fine grids (< 5 mm) tighten magnet snap.",
        },
        {
          id: "grid-unit",
          labelId: "Satuan [mm]",
          labelEn: "Unit [mm]",
          descId: "Menentukan satuan ukur kanvas dan grid dalam milimeter (mm) agar akurat untuk tugas cetak.",
          descEn: "Use millimeters (mm) for accurate print-ready studio measurements.",
        },
        {
          id: "grid-map",
          labelId: "Angka & Peta Panduan",
          labelEn: "Numbers & Guide Map",
          descId: "Menampilkan nomor kolom dan baris di tepi kertas untuk memudahkan membaca koordinat kotak.",
          descEn: "Display column and row numbers along paper edges for easy cell coordinates.",
        },
        {
          id: "grid-auto",
          labelId: "Auto Grid (Garis Nyata)",
          labelEn: "Auto Grid (Vector Cells)",
          descId: "Mencetak pola grid vektor nyata (Kotak, Diagonal, Isometrik, Radial) yang bisa langsung diwarnai dengan Fill.",
          descEn: "Generate real vector grid cells (Square, Diagonal, Isometric, Radial) ready to color with Fill.",
        },
      ],
    },
    {
      id: "palette",
      labelId: "Palet",
      labelEn: "Palette",
      descId: "Pusat pemilihan warna Nirmana, skala nilai, harmoni warna, gradasi, dan garis tepi.",
      descEn: "Nirmana color picker, value scales, harmonies, gradients, and stroke settings.",
      subs: [
        {
          id: "pal-target",
          labelId: "Target Isi / Garis / Latar",
          labelEn: "Fill / Stroke / Canvas",
          descId: "Tentukan apakah warna diterapkan ke isi bidang (Isi), garis tepi (Garis), atau warna kertas (Latar).",
          descEn: "Apply picked colors to object Fill, Stroke outline, or Canvas paper.",
        },
        {
          id: "pal-mono",
          labelId: "Mono (11 Turunan)",
          labelEn: "Mono (11 Steps)",
          descId: "Skala 11 tingkat terang-gelap dari putih ke hitam untuk melatih kontras nilai Nirmana.",
          descEn: "11-step tint-to-shade scale from white to black for value contrast.",
        },
        {
          id: "pal-harmony",
          labelId: "Warna & Harmoni",
          labelEn: "Color & Harmony",
          descId: "Pilih warna dasar lalu dapatkan pasangan otomatis Analog, Komplemen, dan Triadik.",
          descEn: "Pick a base color and get automatic Analogous, Complementary, and Triadic pairs.",
        },
        {
          id: "pal-hotcold",
          labelId: "Hot / Cold",
          labelEn: "Hot / Cold",
          descId: "Kelompok warna panas (merah-kuning) dan warna dingin (biru-ungu) untuk efek kedalaman ruang.",
          descEn: "Warm and cool color groups for spatial depth compositions.",
        },
        {
          id: "pal-grad",
          labelId: "Gradasi Multi-Stop",
          labelEn: "Multi-Stop Gradient",
          descId: "Buat gradasi 2–4 warna lengkap dengan arah cahaya, tombol Balik, dan preset cepat.",
          descEn: "Create 2–4 stop gradients with direction compass, reverse, and quick presets.",
        },
        {
          id: "pal-pipet",
          labelId: "Pipet & Riwayat Warna",
          labelEn: "Eyedropper & History",
          descId: "Ambil warna langsung dari kanvas dengan Pipet atau pilih ulang warna terakhir dari Riwayat.",
          descEn: "Sample colors from canvas with Eyedropper or reuse recent swatches.",
        },
        {
          id: "pal-stroke",
          labelId: "Tanpa Isi / Tanpa Garis",
          labelEn: "No Fill / No Stroke",
          descId: "Hapus warna isi atau hilangkan garis tepi objek agar antar bidang menyatu mulus.",
          descEn: "Clear fill or remove stroke outlines so adjacent shapes blend seamlessly.",
        },
      ],
    },
    {
      id: "brush-menu",
      labelId: "Kuas / Tebal",
      labelEn: "Brush / Stroke",
      descId: "Menyesuaikan ketebalan garis, pengaturan kuas, titik, atau penghapus sesuai tool aktif.",
      descEn: "Context panel for stroke width, brush lighting, point shape, or eraser mode.",
      subs: [
        {
          id: "bm-stroke",
          labelId: "Tebal Garis (0.3–10 mm)",
          labelEn: "Stroke Width (0.3–10 mm)",
          descId: "Muncul saat tool Line, Kotak, Lingkaran, Arc, atau Polygon aktif untuk mengatur tebal garis.",
          descEn: "Appears for Line, Rect, Circle, Arc, or Polygon to set outline thickness.",
        },
        {
          id: "bm-brush",
          labelId: "Mode & Cahaya Kuas",
          labelEn: "Brush Mode & Lighting",
          descId: "Atur mode Solid, Shadow 3D, Glow, ukuran kuas, radius kelembutan, dan opasitas.",
          descEn: "Configure Solid, 3D Shadow, Glow, brush size, blur softness, and opacity.",
        },
        {
          id: "bm-point",
          labelId: "Bentuk & Ukuran Titik",
          labelEn: "Point Shape & Size",
          descId: "Muncul saat tool Point aktif untuk memilih bentuk bulat, kotak, wajik, atau bintang.",
          descEn: "Appears when Point tool is active to choose circle, square, diamond, or star.",
        },
        {
          id: "bm-eraser",
          labelId: "Mode Penghapus",
          labelEn: "Eraser Mode",
          descId: "Pilih hapus per objek atau manual, serta aktifkan perlindungan Base Grid.",
          descEn: "Switch between object or manual erase and protect Base Grid.",
        },
      ],
    },
    {
      id: "effects",
      labelId: "Efek",
      labelEn: "Effects",
      descId: "Deformasi optik Op-Art dan tekstur serat kertas pada kanvas.",
      descEn: "Op-Art optical deformations and canvas paper grain textures.",
      subs: [
        {
          id: "fx-deform",
          labelId: "Wave, Ripple, Bulge, Swirl",
          labelEn: "Wave, Ripple, Bulge, Swirl",
          descId: "Pilih pola distorsi optik, atur kekuatan & frekuensi, lalu tekan Apply Optical Deformation.",
          descEn: "Choose an optical distortion, tune strength & frequency, and apply.",
        },
        {
          id: "fx-paper",
          labelId: "Tekstur Kertas",
          labelEn: "Paper Texture",
          descId: "Menambahkan tekstur serat kertas halus agar karya digital terlihat seperti media gambar asli.",
          descEn: "Add subtle paper grain so artwork feels like physical studio paper.",
        },
      ],
    },
    {
      id: "layers",
      labelId: "Layers",
      labelEn: "Layers",
      descId: "Mengelola lapisan objek agar komposisi bertumpuk mudah diatur.",
      descEn: "Organize object layers for multi-level compositions.",
      subs: [
        {
          id: "lay-add",
          labelId: "Tambah & Pilih Layer",
          labelEn: "Add & Select Layer",
          descId: "Buat layer baru untuk memisahkan sketsa garis, warna dasar, dan efek bayangan.",
          descEn: "Create layers to separate line guides, base fills, and shadow effects.",
        },
        {
          id: "lay-lock",
          labelId: "Tampilkan, Kunci & Blend",
          labelEn: "Show, Lock & Blend",
          descId: "Sembunyikan layer sementara, kunci agar tidak tergeser, atau ubah Blend Mode pencampuran warna.",
          descEn: "Toggle visibility, lock layers against edits, or change layer Blend Mode.",
        },
      ],
    },
    {
      id: "object",
      labelId: "Objek",
      labelEn: "Object",
      descId: "Inspektor angka presisi untuk objek yang sedang dipilih di kanvas.",
      descEn: "Precision numeric inspector for selected canvas objects.",
      subs: [
        {
          id: "obj-pos",
          labelId: "Koordinat & Ukuran",
          labelEn: "Position & Size",
          descId: "Ubah posisi X/Y, lebar, tinggi, atau sudut rotasi objek terpilih secara eksak.",
          descEn: "Adjust exact X/Y position, width, height, or rotation of selected objects.",
        },
        {
          id: "obj-act",
          labelId: "Duplikasi & Hapus",
          labelEn: "Duplicate & Delete",
          descId: "Gandakan objek dengan cepat atau hapus objek yang sedang dipilih.",
          descEn: "Quickly duplicate or delete the currently selected object.",
        },
      ],
    },
    {
      id: "info",
      labelId: "Info",
      labelEn: "Info",
      descId: "Ringkasan metadata dokumen aktif dan riwayat langkah Undo/Redo.",
      descEn: "Active document metadata and Undo/Redo action history.",
      subs: [
        {
          id: "info-doc",
          labelId: "Info Dokumen",
          labelEn: "Document Info",
          descId: "Melihat nama proyek, dimensi kertas (mm), dan total jumlah objek di kanvas.",
          descEn: "Inspect project name, paper dimensions (mm), and total object count.",
        },
        {
          id: "info-hist",
          labelId: "Riwayat Aksi (History)",
          labelEn: "Action History",
          descId: "Menampilkan daftar langkah terakhir agar mudah melacak perubahan sebelum Undo/Redo.",
          descEn: "View recent editing steps to track changes before Undo/Redo.",
        },
      ],
    },
  ],
  tools: [
    {
      id: "select",
      labelId: "Select",
      labelEn: "Select",
      descId: "Memilih, menggeser, dan mengatur objek yang sudah ada di kanvas.",
      descEn: "Select, move, and adjust existing objects on the canvas.",
      subs: [
        { id: "sel-move", labelId: "Pilih & Geser", labelEn: "Select & Move", descId: "Ketuk objek untuk memilih, lalu seret untuk memindahkan posisi.", descEn: "Tap an object to select it, then drag to reposition." },
        { id: "sel-multi", labelId: "Duplikasi / Hapus", labelEn: "Duplicate / Delete", descId: "Gunakan tombol aksi di bawah/panel Objek saat objek sedang terpilih.", descEn: "Use quick action buttons or Object panel when an object is selected." },
      ],
    },
    {
      id: "hand",
      labelId: "Hand",
      labelEn: "Hand",
      descId: "Menggeser area kanvas bebas dengan 1 jari tanpa menggambar.",
      descEn: "Pan the canvas freely with 1 finger without drawing.",
      subs: [
        { id: "hand-1", labelId: "Geser 1 Jari", labelEn: "1-Finger Pan", descId: "Seret di kanvas untuk melihat area lain; saat memakai tool lain Anda tetap bisa geser/zoom dengan 2 jari.", descEn: "Drag to pan; on other tools you can always pan and zoom with 2 fingers." },
      ],
    },
    {
      id: "point",
      labelId: "Point",
      labelEn: "Point",
      descId: "Menempatkan titik geometris untuk komposisi nirmana titik.",
      descEn: "Place geometric points for point-based compositions.",
      subs: [
        { id: "pt-shape", labelId: "5 Bentuk Titik", labelEn: "5 Point Shapes", descId: "Ketuk 2× ikon Point untuk memilih bulat, kotak, wajik, bintang 4, atau bintang 8.", descEn: "Double-tap Point to pick circle, square, diamond, 4-star, or 8-star." },
      ],
    },
    {
      id: "line",
      labelId: "Line",
      labelEn: "Line",
      descId: "Menggambar garis lurus presisi dengan Auto-Extend dan 1-Tap Auto-Arsir.",
      descEn: "Draw straight lines with Auto-Extend and 1-Tap Auto-Hatch.",
      subs: [
        { id: "ln-normal", labelId: "Garis Lurus + Snap", labelEn: "Straight Line + Snap", descId: "Tarik dari titik awal ke akhir; garis otomatis menempel ke grid dan sudut kelipatan 45°.", descEn: "Drag start to end; snaps cleanly to grid and 45° angles." },
        { id: "ln-extend", labelId: "Auto-Extend", labelEn: "Auto-Extend", descId: "Memanjangkan ujung garis otomatis hingga menyentuh garis lain atau tepi kertas.", descEn: "Automatically extends endpoints until they hit another line or paper edge." },
        { id: "ln-fan", labelId: "Auto-Arsir Kipas", labelEn: "Auto-Hatch Fan", descId: "Ketuk 1× di dalam sel tertutup untuk membuat arsir memancar dari sudut sel.", descEn: "Tap once inside a closed cell to draw radiating fan hatch lines." },
        { id: "ln-par", labelId: "Auto-Arsir Sejajar", labelEn: "Auto-Hatch Parallel", descId: "Ketuk 1× di dalam sel tertutup untuk mengisi garis sejajar merata (↔ / ↕ / ╲ / ╱).", descEn: "Tap once inside a closed cell to fill evenly spaced parallel hatch lines." },
      ],
    },
    {
      id: "rectangle",
      labelId: "Rectangle",
      labelEn: "Rectangle",
      descId: "Membuat bidang persegi atau persegi panjang.",
      descEn: "Draw squares and rectangles.",
      subs: [
        { id: "rect-snap", labelId: "Tarik & Snap Grid", labelEn: "Drag & Grid Snap", descId: "Seret sudut ke sudut; aktifkan Snap to Grid agar ukuran kotak pas dengan modul grid.", descEn: "Drag corner to corner; enable Snap to Grid for exact grid modules." },
      ],
    },
    {
      id: "circle",
      labelId: "Circle",
      labelEn: "Circle",
      descId: "Membuat lingkaran atau elips untuk ritme melingkar.",
      descEn: "Draw circles and ellipses.",
      subs: [
        { id: "circ-draw", labelId: "Lingkaran & Elips", labelEn: "Circle & Ellipse", descId: "Seret di kanvas untuk membentuk lingkaran dengan isi atau garis tepi pilihan.", descEn: "Drag on canvas to create circles with chosen fill or stroke." },
      ],
    },
    {
      id: "arc",
      labelId: "Arc",
      labelEn: "Arc",
      descId: "Menggambar kurva lengkung manual maupun Auto-Tepi Curve di dalam sel.",
      descEn: "Draw manual curves or cell-bounded Auto-Edge curves.",
      subs: [
        { id: "arc-man", labelId: "Kurva Manual", labelEn: "Manual Curve", descId: "Buat garis lengkung bebas dan atur tingkat kelengkungannya (Bulge).", descEn: "Draw curved arcs freely and adjust bulge curvature." },
        { id: "arc-auto", labelId: "Auto-Tepi Curve", labelEn: "Auto-Edge Curve", descId: "Ketuk 1× sel tertutup untuk membuat garis lengkung rapat mengikuti batas dinding sel.", descEn: "Tap inside a closed cell to generate curves bounded to cell walls." },
      ],
    },
    {
      id: "polygon",
      labelId: "Polygon",
      labelEn: "Polygon",
      descId: "Membuat bidang segi banyak dari segitiga hingga segi-12.",
      descEn: "Create polygons from triangles up to 12-gons.",
      subs: [
        { id: "poly-sides", labelId: "Jumlah Sisi (3–12)", labelEn: "Side Count (3–12)", descId: "Atur jumlah sisi di bar konteks sebelum menarik bentuk poligon di kanvas.", descEn: "Set side count in the context bar before dragging on canvas." },
      ],
    },
    {
      id: "brush",
      labelId: "Brush",
      labelEn: "Brush",
      descId: "Sapuan kuas bebas dengan mode Solid, Shadow 3D, Glow, dan tekstur.",
      descEn: "Freehand brush with Solid, 3D Shadow, Glow, and texture modes.",
      subs: [
        { id: "br-shadow", labelId: "Shadow 3D & Glow", labelEn: "3D Shadow & Glow", descId: "Beri bayangan lembut di tepi bidang untuk menciptakan efek timbul 3D Op-Art.", descEn: "Paint soft shadows along edges to create 3D Op-Art depth." },
        { id: "br-size", labelId: "Ukuran & Opasitas", labelEn: "Size & Opacity", descId: "Ketuk 2× ikon Kuas untuk mengatur diameter, radius blur, dan transparansi.", descEn: "Double-tap Brush to adjust diameter, blur radius, and opacity." },
      ],
    },
    {
      id: "text",
      labelId: "Text",
      labelEn: "Text",
      descId: "Menambahkan elemen tipografi atau label ke kanvas.",
      descEn: "Add typography or text labels onto the canvas.",
      subs: [
        { id: "txt-add", labelId: "Ketik & Ubah Gaya", labelEn: "Type & Style", descId: "Ketuk kanvas untuk menulis teks, lalu atur warna dan ukuran lewat panel kanan.", descEn: "Tap canvas to add text, then customize color and size in the right panel." },
      ],
    },
    {
      id: "fill",
      labelId: "Fill",
      labelEn: "Fill",
      descId: "Mengisi warna otomatis ke ruang tertutup hasil pertemuan garis atau Auto Grid.",
      descEn: "Auto-fill enclosed spaces created by lines or Auto Grid.",
      subs: [
        { id: "fill-auto", labelId: "Isi Ruang Tertutup", labelEn: "Fill Closed Cell", descId: "Pilih warna atau gradasi di Palet, lalu ketuk bagian dalam kotak/irisan garis.", descEn: "Pick a color or gradient in Palette, then tap inside any enclosed cell." },
      ],
    },
    {
      id: "eraser",
      labelId: "Eraser",
      labelEn: "Eraser",
      descId: "Menghapus objek atau sapuan kuas sambil melindungi Base Grid.",
      descEn: "Erase objects or brush strokes while protecting Base Grid.",
      subs: [
        { id: "er-obj", labelId: "Hapus Objek", labelEn: "Erase Object", descId: "Ketuk 1× pada garis atau bidang untuk menghapusnya tanpa merusak Base Grid.", descEn: "Tap an object once to remove it without harming Base Grid." },
        { id: "er-man", labelId: "Hapus Manual", labelEn: "Manual Eraser", descId: "Sapukan jari di area yang ingin dihapus sesuai ukuran penghapus.", descEn: "Swipe across areas you want to erase." },
      ],
    },
  ],
};
