import { ArrowUpRight, BookOpen } from "lucide-react";
import { useLang } from "../lib/i18n";

interface LearnNirmanaProps {
  onStartPractice: (title: string) => void;
}

const MODULES = [
  {
    codeId: "01 · ELEMEN DASAR",
    codeEn: "01 · CORE ELEMENTS",
    titleId: "Titik, Garis, dan Bidang",
    titleEn: "Points, Lines, and Planes",
    summaryId:
      "Titik adalah unit visual terkecil yang membentuk arah saat berderet menjadi garis, lalu membentuk bidang tertutup saat saling bertemu.",
    summaryEn:
      "Points are the smallest visual units that create direction when aligned into lines, and form enclosed planes when they intersect.",
    tipId: "Gunakan tool Point, Line, Rectangle, dan Polygon untuk melatih ritme pengulangan dari bentuk sederhana.",
    tipEn: "Use Point, Line, Rectangle, and Polygon tools to practice rhythmic repetition from simple geometric forms.",
    practiceTitleId: "Latihan 01 — Titik & Garis",
    practiceTitleEn: "Practice 01 — Points & Lines",
    svg: (
      <svg viewBox="0 0 240 120" className="learn-card-svg" aria-hidden="true">
        <rect width="240" height="120" fill="#16181d" />
        {[28, 52, 76, 100].map((x, i) => (
          <circle key={x} cx={x} cy={60} r={3 + i * 2} fill="#60a5fa" />
        ))}
        <line x1="124" y1="24" x2="124" y2="96" stroke="#f59e0b" strokeWidth="2.5" />
        <line x1="136" y1="24" x2="136" y2="96" stroke="#f59e0b" strokeWidth="1.5" opacity="0.7" />
        <rect x="156" y="28" width="56" height="64" fill="#ff6b4a" opacity="0.9" />
        <polygon points="184,42 212,92 156,92" fill="#10b981" opacity="0.85" />
      </svg>
    ),
  },
  {
    codeId: "02 · SKALA NILAI",
    codeEn: "02 · VALUE SCALE",
    titleId: "Gradasi 11 Turunan Warna",
    titleEn: "11-Step Color Gradation",
    summaryId:
      "Skala 11 tingkat dari terang (tint) ke gelap (shade) membantu menciptakan kedalaman ruang, fokus visual, dan transisi halus tanpa warna bertabrakan.",
    summaryEn:
      "An 11-step scale from tint to shade creates spatial depth, visual hierarchy, and smooth tonal transitions without clashing colors.",
    tipId: "Buka Palet Warna → pilih Monochrome untuk melatih kontras nilai, lalu beralih ke mode Warna untuk harmoni monokromatik.",
    tipEn: "Open the Color Palette → pick Monochrome to practice value contrast, then switch to Color mode for monochromatic harmony.",
    practiceTitleId: "Latihan 02 — Gradasi 11 Warna",
    practiceTitleEn: "Practice 02 — 11-Step Gradation",
    svg: (
      <svg viewBox="0 0 240 120" className="learn-card-svg" aria-hidden="true">
        <rect width="240" height="120" fill="#16181d" />
        {[
          "#f8fafc",
          "#e2e8f0",
          "#cbd5e1",
          "#94a3b8",
          "#64748b",
          "#475569",
          "#334155",
          "#1e293b",
          "#0f172a",
        ].map((c, idx) => (
          <rect key={c} x={18 + idx * 22.5} y={24} width={22.5} height={72} fill={c} />
        ))}
      </svg>
    ),
  },
  {
    codeId: "03 · KOMPOSISI",
    codeEn: "03 · COMPOSITION",
    titleId: "Irama, Simetri, & Radial",
    titleEn: "Rhythm, Symmetry, & Radial",
    summaryId:
      "Pengulangan terukur menghasilkan irama; sumbu simetri menciptakan stabilitas, sedangkan pola radial memusatkan perhatian ke satu titik fokus.",
    summaryEn:
      "Measured repetition builds rhythm; symmetry axes create stability, while radial structures draw the eye toward a central focal point.",
    tipId: "Coba panel Layout → Preset Komposisi (2×2, 3×3, Simetri, Radial) lalu warnai setiap sektor dengan tool Fill.",
    tipEn: "Try the Layout panel → Composition Presets (2×2, 3×3, Symmetry, Radial), then color each enclosed sector with the Fill tool.",
    practiceTitleId: "Latihan 03 — Komposisi Radial",
    practiceTitleEn: "Practice 03 — Radial Composition",
    svg: (
      <svg viewBox="0 0 240 120" className="learn-card-svg" aria-hidden="true">
        <rect width="240" height="120" fill="#16181d" />
        <circle cx="120" cy="60" r="46" fill="none" stroke="#3b82f6" strokeWidth="6" />
        <circle cx="120" cy="60" r="32" fill="none" stroke="#f59e0b" strokeWidth="6" />
        <circle cx="120" cy="60" r="18" fill="#ff6b4a" />
        <line x1="62" y1="60" x2="178" y2="60" stroke="rgba(255,255,255,0.4)" strokeWidth="1.2" />
        <line x1="120" y1="10" x2="120" y2="110" stroke="rgba(255,255,255,0.4)" strokeWidth="1.2" />
      </svg>
    ),
  },
  {
    codeId: "04 · OP-ART",
    codeEn: "04 · OP-ART",
    titleId: "Ilusi Optik & Efek 3D",
    titleEn: "Optical Illusion & 3D Depth",
    summaryId:
      "Kontras tinggi antar-bidang dipadukan dengan bayangan lembut (shadow) di tepi garis atau titik bintang-4 di sudut kotak mampu menipu persepsi kedalaman mata.",
    summaryEn:
      "High contrast combined with soft shadows along curves or 4-point star accents at grid intersections tricks the eye into perceiving 3D motion and depth.",
    tipId: "Gunakan Auto Grid 20 mm + Point model Bintang 4 (✦) warna hitam-putih, atau oleskan Brush mode Shadow 3D di tepi garis lengkung.",
    tipEn: "Combine Auto Grid 20 mm + 4-Point Star (✦) dots in black & white, or paint Shadow 3D brush strokes along curved lines.",
    practiceTitleId: "Latihan 04 — Ilusi Optik 3D",
    practiceTitleEn: "Practice 04 — 3D Optical Illusion",
    svg: (
      <svg viewBox="0 0 240 120" className="learn-card-svg" aria-hidden="true">
        <rect width="240" height="120" fill="#16181d" />
        {[0, 1, 2, 3, 4, 5].map((c) =>
          [0, 1, 2].map((r) => (
            <rect
              key={`${c}-${r}`}
              x={30 + c * 30}
              y={15 + r * 30}
              width="30"
              height="30"
              fill={(c + r) % 2 === 0 ? "#60a5fa" : "#93c5fd"}
            />
          )),
        )}
        {[1, 2, 3, 4, 5].map((c) =>
          [1, 2].map((r) => {
            const cx = 30 + c * 30;
            const cy = 15 + r * 30;
            const fill = (c + r) % 2 === 0 ? "#111317" : "#ffffff";
            return (
              <path
                key={`s-${c}-${r}`}
                d={`M ${cx} ${cy - 5} Q ${cx + 1.5} ${cy - 1.5} ${cx + 5} ${cy} Q ${cx + 1.5} ${cy + 1.5} ${cx} ${cy + 5} Q ${cx - 1.5} ${cy + 1.5} ${cx - 5} ${cy} Q ${cx - 1.5} ${cy - 1.5} ${cx} ${cy - 5} Z`}
                fill={fill}
              />
            );
          }),
        )}
      </svg>
    ),
  },
];

export default function LearnNirmana({ onStartPractice }: LearnNirmanaProps) {
  const { pick } = useLang();

  return (
    <div className="content pro-home-content">
      <section className="section-heading">
        <div>
          <span className="eyebrow">
            <BookOpen size={13} /> {pick("PANDUAN FUNDAMENTAL", "FUNDAMENTALS GUIDE")}
          </span>
          <h1 className="projects-title">
            {pick(<>Belajar <em>Nirmana.</em></>, <>Learn <em>Nirmana &amp; Op-Art.</em></>)}
          </h1>
          <p className="projects-subtitle">
            {pick(
              "Ringkasan prinsip komposisi visual, skala warna 11 tingkat, dan teknik ilusi optik yang bisa langsung Anda praktikkan di kanvas.",
              "Core visual composition principles, 11-step value scales, and optical illusion techniques ready to practice directly on canvas.",
            )}
          </p>
        </div>
      </section>

      <section className="learn-grid">
        {MODULES.map((mod) => (
          <article key={mod.codeId} className="learn-card">
            <div className="learn-card-media">{mod.svg}</div>
            <div className="learn-card-body">
              <span className="pro-feature-tag">{pick(mod.codeId, mod.codeEn)}</span>
              <h3>{pick(mod.titleId, mod.titleEn)}</h3>
              <p>{pick(mod.summaryId, mod.summaryEn)}</p>
              <div className="learn-tip">
                <strong>{pick("Praktik di Studio:", "Studio Practice:")}</strong> {pick(mod.tipId, mod.tipEn)}
              </div>
              <button
                type="button"
                className="learn-action-btn"
                onClick={() => onStartPractice(pick(mod.practiceTitleId, mod.practiceTitleEn))}
              >
                {pick("Latihan di Kanvas", "Practice on Canvas")} <ArrowUpRight size={15} />
              </button>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
