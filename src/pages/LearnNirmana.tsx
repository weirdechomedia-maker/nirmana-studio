import { ArrowUpRight, BookOpen } from "lucide-react";

interface LearnNirmanaProps {
  onStartPractice: (title: string) => void;
}

const MODULES = [
  {
    code: "01 · ELEMEN DASAR",
    title: "Titik, Garis, dan Bidang",
    summary:
      "Titik adalah unit visual terkecil yang membentuk arah saat berderet menjadi garis, lalu membentuk bidang tertutup saat saling bertemu.",
    tip: "Gunakan tool Point, Line, Rectangle, dan Polygon untuk melatih ritme pengulangan dari bentuk sederhana.",
    practiceTitle: "Latihan 01 — Titik & Garis",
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
    code: "02 · SKALA NILAI",
    title: "Gradasi 11 Turunan Warna",
    summary:
      "Skala 11 tingkat dari terang (tint) ke gelap (shade) membantu menciptakan kedalaman ruang, fokus visual, dan transisi halus tanpa warna bertabrakan.",
    tip: "Buka Palet Warna → pilih Monochrome untuk melatih kontras nilai, lalu beralih ke mode Warna untuk harmoni monokromatik.",
    practiceTitle: "Latihan 02 — Gradasi 11 Warna",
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
    code: "03 · KOMPOSISI",
    title: "Irama, Simetri, & Radial",
    summary:
      "Pengulangan terukur menghasilkan irama; sumbu simetri menciptakan stabilitas, sedangkan pola radial memusatkan perhatian ke satu titik fokus.",
    tip: "Coba panel Layout → Preset Komposisi (2×2, 3×3, Simetri, Radial) lalu warnai setiap sektor dengan tool Fill.",
    practiceTitle: "Latihan 03 — Komposisi Radial",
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
    code: "04 · OP-ART",
    title: "Ilusi Optik & Efek 3D",
    summary:
      "Kontras tinggi antar-bidang dipadukan dengan bayangan lembut (shadow) di tepi garis atau titik bintang-4 di sudut kotak mampu menipu persepsi kedalaman mata.",
    tip: "Gunakan Auto Grid 20 mm + Point model Bintang 4 (✦) warna hitam-putih, atau oleskan Brush mode Shadow 3D di tepi garis lengkung.",
    practiceTitle: "Latihan 04 — Ilusi Optik 3D",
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
  return (
    <div className="content pro-home-content">
      <section className="section-heading">
        <div>
          <span className="eyebrow">
            <BookOpen size={13} /> PANDUAN FUNDAMENTAL
          </span>
          <h1 className="projects-title">
            Belajar <em>Nirmana.</em>
          </h1>
          <p className="projects-subtitle">
            Ringkasan prinsip komposisi visual, skala warna 11 tingkat, dan teknik ilusi optik yang bisa langsung Anda praktikkan di kanvas.
          </p>
        </div>
      </section>

      <section className="learn-grid">
        {MODULES.map((mod) => (
          <article key={mod.code} className="learn-card">
            <div className="learn-card-media">{mod.svg}</div>
            <div className="learn-card-body">
              <span className="pro-feature-tag">{mod.code}</span>
              <h3>{mod.title}</h3>
              <p>{mod.summary}</p>
              <div className="learn-tip">
                <strong>Praktik di Studio:</strong> {mod.tip}
              </div>
              <button
                type="button"
                className="learn-action-btn"
                onClick={() => onStartPractice(mod.practiceTitle)}
              >
                Latihan di Kanvas <ArrowUpRight size={15} />
              </button>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
