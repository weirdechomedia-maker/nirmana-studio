import type { ReactNode } from "react";
import { ArrowUpRight, Lightbulb } from "lucide-react";
import type { Orientation, PaperSize } from "../types/document";

interface InspirationGalleryProps {
  onUseIdea: (paperSize: PaperSize, orientation: Orientation, title: string) => void;
}

const IDEAS: {
  id: string;
  tag: string;
  title: string;
  recipe: string;
  paper: PaperSize;
  orientation: Orientation;
  svg: ReactNode;
}[] = [
  {
    id: "opart-relief-3d",
    tag: "KARYA UNGGULAN · OP-ART 3D",
    title: "Relief Op-Art Monokrom 3D",
    recipe: "Auto Grid + Live Mirror ¼ Kuadran + Fill Inversi + Brush Shadow 3D",
    paper: "A4",
    orientation: "portrait",
    svg: (
      <img
        src="/references/opart-relief-3d.png"
        alt="Referensi Karya Relief Op-Art Monokrom 3D — Nirmana Studio"
        className="insp-ref-img"
      />
    ),
  },
  {
    id: "radial-prism",
    tag: "RADIAL · WARNA",
    title: "Prisma Radial 11 Turunan",
    recipe: "Preset Radial + Fill Irisan + Sembunyikan Semua Garis",
    paper: "A4",
    orientation: "portrait",
    svg: (
      <svg viewBox="0 0 260 170" className="insp-svg" aria-hidden="true">
        <rect width="260" height="170" fill="#f8fafc" />
        <circle cx="130" cy="85" r="68" fill="#1d4ed8" />
        <path d="M 130 17 A 68 68 0 0 1 198 85 L 130 85 Z" fill="#f59e0b" />
        <path d="M 130 85 L 198 85 A 68 68 0 0 1 130 153 Z" fill="#ef4444" />
        <circle cx="130" cy="85" r="44" fill="#10b981" />
        <path d="M 130 41 A 44 44 0 0 0 86 85 L 130 85 Z" fill="#93c5fd" />
        <circle cx="130" cy="85" r="20" fill="#111827" />
      </svg>
    ),
  },
  {
    id: "opart-checker",
    tag: "ILUSI OPTIK · TITIK",
    title: "Gelombang Papan Catur Bintang 4",
    recipe: "Auto Grid 20 mm + Fill 2 Warna + Point Bintang 4 (✦) Hitam-Putih",
    paper: "A4",
    orientation: "portrait",
    svg: (
      <svg viewBox="0 0 260 170" className="insp-svg" aria-hidden="true">
        <rect width="260" height="170" fill="#e0f2fe" />
        {[0, 1, 2, 3, 4, 5, 6].map((c) =>
          [0, 1, 2, 3, 4].map((r) => (
            <rect
              key={`${c}-${r}`}
              x={22 + c * 31}
              y={8 + r * 31}
              width="31"
              height="31"
              fill={(c + r) % 2 === 0 ? "#5ba4cf" : "#9bd1c8"}
            />
          )),
        )}
        {[1, 2, 3, 4, 5, 6].map((c) =>
          [1, 2, 3, 4].map((r) => {
            const x = 22 + c * 31;
            const y = 8 + r * 31;
            const fill = (c + r) % 2 === 0 ? "#111317" : "#ffffff";
            return (
              <path
                key={`p-${c}-${r}`}
                d={`M ${x} ${y - 4.5} Q ${x + 1.4} ${y - 1.4} ${x + 4.5} ${y} Q ${x + 1.4} ${y + 1.4} ${x} ${y + 4.5} Q ${x - 1.4} ${y + 1.4} ${x - 4.5} ${y} Q ${x - 1.4} ${y - 1.4} ${x} ${y - 4.5} Z`}
                fill={fill}
              />
            );
          }),
        )}
      </svg>
    ),
  },
  {
    id: "mono-mosaic",
    tag: "MONOCHROME · GRID",
    title: "Mozaik Nilai 11 Tingkat",
    recipe: "Auto Grid 15 mm + Palet Monochrome 11 Step + Sembunyikan Garis",
    paper: "A4",
    orientation: "portrait",
    svg: (
      <svg viewBox="0 0 260 170" className="insp-svg" aria-hidden="true">
        <rect width="260" height="170" fill="#ffffff" />
        {[
          "#111111", "#2b2b2b", "#474747", "#666666", "#888888", "#adadad", "#d4d4d4",
        ].map((shade, idx) => (
          <g key={shade}>
            <rect x={26 + idx * 30} y={20} width="30" height="44" fill={shade} />
            <rect x={26 + (6 - idx) * 30} y={64} width="30" height="44" fill={shade} />
            <rect x={26 + idx * 30} y={108} width="30" height="44" fill={shade} />
          </g>
        ))}
      </svg>
    ),
  },
  {
    id: "wave-shadow-3d",
    tag: "SHADOW 3D · OP-ART",
    title: "Pita Gelombang 3D Berbayang",
    recipe: "Garis Vertikal + Arc Lengkung + Brush Mode Shadow 3D (Blur 3 mm)",
    paper: "A4",
    orientation: "portrait",
    svg: (
      <svg viewBox="0 0 260 170" className="insp-svg" aria-hidden="true">
        <defs>
          <filter id="insp-blur" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3.5" />
          </filter>
        </defs>
        <rect width="260" height="170" fill="#ffffff" />
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => (
          <rect key={i} x={i * 20} y={0} width={10} height={170} fill="#18181b" />
        ))}
        <path
          d="M 0 55 Q 65 20 130 58 T 260 55"
          fill="none"
          stroke="#000000"
          strokeWidth="12"
          opacity="0.45"
          filter="url(#insp-blur)"
        />
        <path
          d="M 0 115 Q 65 80 130 118 T 260 115"
          fill="none"
          stroke="#000000"
          strokeWidth="12"
          opacity="0.45"
          filter="url(#insp-blur)"
        />
      </svg>
    ),
  },
  {
    id: "bauhaus-symmetry",
    tag: "SIMETRI · GEOMETRIS",
    title: "Simetri Diagonal Bauhaus",
    recipe: "Preset Simetri + Palet Warna Primer + Export PNG 200 DPI",
    paper: "A4",
    orientation: "landscape",
    svg: (
      <svg viewBox="0 0 260 170" className="insp-svg" aria-hidden="true">
        <rect width="260" height="170" fill="#f8fafc" />
        <polygon points="35,20 130,85 35,150" fill="#ef4444" />
        <polygon points="225,20 130,85 225,150" fill="#2563eb" />
        <polygon points="35,20 225,20 130,85" fill="#fbbf24" />
        <polygon points="35,150 225,150 130,85" fill="#10b981" />
        <circle cx="130" cy="85" r="24" fill="#111827" />
      </svg>
    ),
  },
  {
    id: "overlapping-planes",
    tag: "BIDANG · OVERLAP",
    title: "Tumpukan Bidang Transparan",
    recipe: "Rectangle Bertumpuk + Fill Irisan + Gradasi Merah & Biru",
    paper: "A4",
    orientation: "portrait",
    svg: (
      <svg viewBox="0 0 260 170" className="insp-svg" aria-hidden="true">
        <rect width="260" height="170" fill="#ffffff" />
        <rect x="46" y="22" width="120" height="44" fill="#3b82f6" opacity="0.88" />
        <rect x="74" y="50" width="120" height="44" fill="#60a5fa" opacity="0.85" />
        <rect x="102" y="78" width="112" height="44" fill="#f87171" opacity="0.88" />
        <rect x="64" y="104" width="112" height="44" fill="#ef4444" opacity="0.9" />
      </svg>
    ),
  },
];

export default function InspirationGallery({ onUseIdea }: InspirationGalleryProps) {
  return (
    <div className="content pro-home-content">
      <section className="section-heading">
        <div>
          <span className="eyebrow">
            <Lightbulb size={13} /> GALERI EKSPLORASI
          </span>
          <h1 className="projects-title">
            Inspirasi <em>Karya.</em>
          </h1>
          <p className="projects-subtitle">
            Enam pola komposisi Nirmana siap pakai lengkap dengan resep tool-nya — klik kartu mana saja untuk langsung membuka kanvas baru.
          </p>
        </div>
      </section>

      <section className="insp-grid">
        {IDEAS.map((idea) => (
          <article key={idea.id} className="insp-card">
            <div className="insp-media">{idea.svg}</div>
            <div className="insp-body">
              <span className="pro-feature-tag">{idea.tag}</span>
              <h3>{idea.title}</h3>
              <p>{idea.recipe}</p>
              <button
                type="button"
                className="learn-action-btn"
                onClick={() => onUseIdea(idea.paper, idea.orientation, idea.title)}
              >
                Mulai dari Ide Ini <ArrowUpRight size={15} />
              </button>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
