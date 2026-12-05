import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Check,
  Heart,
  ImagePlus,
  Lightbulb,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useLang } from "../lib/i18n";
import {
  GALLERY_CATEGORIES,
  compressImageFileToDataUrl,
  renderProjectToGalleryDataUrl,
  validateGallerySubmission,
  type GalleryArtwork,
  type GalleryCategory,
} from "../lib/galleryValidation";
import type { NirmanaDocument, Orientation, PaperSize } from "../types/document";

interface InspirationGalleryProps {
  projects?: NirmanaDocument[];
  onUseIdea: (paperSize: PaperSize, orientation: Orientation, title: string) => void;
}

const IDEAS: {
  id: string;
  tagId: string;
  tagEn: string;
  titleId: string;
  titleEn: string;
  recipeId: string;
  recipeEn: string;
  paper: PaperSize;
  orientation: Orientation;
  svg: ReactNode;
}[] = [
  {
    id: "opart-relief-3d",
    tagId: "KARYA UNGGULAN · OP-ART 3D",
    tagEn: "FEATURED · 3D OP-ART",
    titleId: "Relief Op-Art Monokrom 3D",
    titleEn: "3D Monochrome Op-Art Relief",
    recipeId: "Auto Grid + Live Mirror ¼ Kuadran + Fill Inversi + Brush Shadow 3D",
    recipeEn: "Auto Grid + ¼ Quadrant Live Mirror + Inverted Fill + 3D Shadow Brush",
    paper: "A4",
    orientation: "portrait",
    svg: (
      <img
        src="/references/opart-relief-3d.png"
        alt="Relief Op-Art Monokrom 3D — Nirmana Studio"
        className="insp-ref-img"
      />
    ),
  },
  {
    id: "radial-prism",
    tagId: "RADIAL · WARNA",
    tagEn: "RADIAL · COLOR",
    titleId: "Prisma Radial 11 Turunan",
    titleEn: "11-Step Radial Prism",
    recipeId: "Preset Radial + Fill Irisan + Sembunyikan Semua Garis",
    recipeEn: "Radial Preset + Region Fill + Hide All Lines",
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
    tagId: "ILUSI OPTIK · TITIK",
    tagEn: "OPTICAL ILLUSION · POINTS",
    titleId: "Gelombang Papan Catur Bintang 4",
    titleEn: "4-Point Star Checkerboard Wave",
    recipeId: "Auto Grid 20 mm + Fill 2 Warna + Point Bintang 4 (✦) Hitam-Putih",
    recipeEn: "Auto Grid 20 mm + 2-Tone Fill + Black & White 4-Point Stars (✦)",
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
    tagId: "MONOCHROME · GRID",
    tagEn: "MONOCHROME · GRID",
    titleId: "Mozaik Nilai 11 Tingkat",
    titleEn: "11-Level Value Mosaic",
    recipeId: "Auto Grid 15 mm + Palet Monochrome 11 Step + Sembunyikan Garis",
    recipeEn: "Auto Grid 15 mm + 11-Step Monochrome Palette + Hide Lines",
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
    tagId: "SHADOW 3D · OP-ART",
    tagEn: "3D SHADOW · OP-ART",
    titleId: "Pita Gelombang 3D Berbayang",
    titleEn: "Shaded 3D Wave Ribbons",
    recipeId: "Garis Vertikal + Arc Lengkung + Brush Mode Shadow 3D (Blur 3 mm)",
    recipeEn: "Vertical Lines + Curved Arcs + 3D Shadow Brush (3 mm Blur)",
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
    tagId: "SIMETRI · GEOMETRIS",
    tagEn: "SYMMETRY · GEOMETRIC",
    titleId: "Simetri Diagonal Bauhaus",
    titleEn: "Bauhaus Diagonal Symmetry",
    recipeId: "Preset Simetri + Palet Warna Primer + Export PNG 200 DPI",
    recipeEn: "Symmetry Preset + Primary Color Palette + 200 DPI PNG Export",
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
    tagId: "BIDANG · OVERLAP",
    tagEn: "PLANES · OVERLAP",
    titleId: "Tumpukan Bidang Transparan",
    titleEn: "Overlapping Translucent Planes",
    recipeId: "Rectangle Bertumpuk + Fill Irisan + Gradasi Merah & Biru",
    recipeEn: "Overlapping Rectangles + Region Fill + Red & Blue Gradients",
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

const CATEGORY_LABELS: Record<GalleryCategory, { id: string; en: string }> = {
  "op-art": { id: "Op-Art", en: "Op-Art" },
  garis: { id: "Garis", en: "Lines" },
  bidang: { id: "Bidang", en: "Planes" },
  titik: { id: "Titik", en: "Points" },
  warna: { id: "Warna", en: "Color" },
  simetri: { id: "Simetri", en: "Symmetry" },
  radial: { id: "Radial", en: "Radial" },
};

const LIKED_STORAGE_KEY = "nirmana-gallery-liked";
const ADMIN_SESSION_KEY = "nirmana-curator-key";

function loadLikedSet(): Set<string> {
  try {
    const raw = window.localStorage.getItem(LIKED_STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export default function InspirationGallery({ projects = [], onUseIdea }: InspirationGalleryProps) {
  const { lang, pick } = useLang();
  const [activeTab, setActiveTab] = useState<"community" | "recipes">("community");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [items, setItems] = useState<GalleryArtwork[]>([]);
  const [loading, setLoading] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [likedIds, setLikedIds] = useState<Set<string>>(() => loadLikedSet());
  const [previewItem, setPreviewItem] = useState<GalleryArtwork | null>(null);

  // Submit modal state
  const [showSubmit, setShowSubmit] = useState(false);
  const [submitTitle, setSubmitTitle] = useState("");
  const [submitAuthor, setSubmitAuthor] = useState("");
  const [submitCategory, setSubmitCategory] = useState<GalleryCategory>("op-art");
  const [submitTechnique, setSubmitTechnique] = useState("");
  const [submitImageData, setSubmitImageData] = useState("");
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitNotice, setSubmitNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Curator modal state
  const [showCurator, setShowCurator] = useState(false);
  const [adminKey, setAdminKey] = useState(() => {
    try {
      return window.sessionStorage.getItem(ADMIN_SESSION_KEY) || "";
    } catch {
      return "";
    }
  });
  const [curatorStatus, setCuratorStatus] = useState<"pending" | "approved" | "rejected">("pending");
  const [curatorItems, setCuratorItems] = useState<GalleryArtwork[]>([]);
  const [curatorCounts, setCuratorCounts] = useState({ pending: 0, approved: 0, rejected: 0 });
  const [curatorBusy, setCuratorBusy] = useState(false);
  const [curatorMsg, setCuratorMsg] = useState("");
  const [curatorAuthed, setCuratorAuthed] = useState(false);
  const curatorTapRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });

  function handleSecretCuratorTap() {
    const now = Date.now();
    const prev = curatorTapRef.current;
    const nextCount = now - prev.lastAt < 1800 ? prev.count + 1 : 1;
    if (nextCount >= 5) {
      curatorTapRef.current = { count: 0, lastAt: 0 };
      setShowCurator(true);
      if (adminKey.trim()) {
        void loadCuratorQueue(adminKey, curatorStatus);
      }
    } else {
      curatorTapRef.current = { count: nextCount, lastAt: now };
    }
  }

async function parseApiJson(res: Response) {
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("application/json")) {
    throw new Error("API_OFFLINE_PREVIEW");
  }
  return res.json();
}

  const loadCommunityGallery = useCallback(async (cat: string) => {
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await fetch(`/api/gallery?category=${encodeURIComponent(cat)}&limit=40`);
      const data = await parseApiJson(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to load gallery");
      }
      setConfigured(data.configured !== false);
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      if (err instanceof Error && err.message === "API_OFFLINE_PREVIEW") {
        setErrorMsg(
          pick(
            "Galeri komunitas hanya aktif di versi online (nirmana.aispora.my.id). Di preview lokal, gunakan tab Resep Studio.",
            "Community gallery requires the live deployment (nirmana.aispora.my.id). In local preview, use Studio Recipes.",
          ),
        );
      } else {
        setErrorMsg(err instanceof Error ? err.message : "Gagal memuat galeri.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "community") {
      void loadCommunityGallery(categoryFilter);
    }
  }, [activeTab, categoryFilter, loadCommunityGallery]);

  async function handleLike(item: GalleryArtwork) {
    if (likedIds.has(item.id)) return;
    const nextLiked = new Set(likedIds);
    nextLiked.add(item.id);
    setLikedIds(nextLiked);
    try {
      window.localStorage.setItem(LIKED_STORAGE_KEY, JSON.stringify([...nextLiked]));
    } catch {
      // ignore storage errors
    }
    setItems((prev) =>
      prev.map((x) => (x.id === item.id ? { ...x, likes: (x.likes || 0) + 1 } : x)),
    );
    try {
      const res = await fetch("/api/gallery/like", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });
      const data = await parseApiJson(res);
      if (res.ok && data.ok && typeof data.likes === "number") {
        setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, likes: data.likes } : x)));
      }
    } catch {
      // keep optimistic count
    }
  }

  async function handlePickProject(projectId: string) {
    const project = projects.find((p) => p.id === projectId);
    if (!project) return;
    setSubmitBusy(true);
    setSubmitNotice(null);
    try {
      const dataUrl = await renderProjectToGalleryDataUrl(project, 800);
      setSubmitImageData(dataUrl);
      if (!submitTitle.trim()) {
        setSubmitTitle(project.settings.name.slice(0, 80));
      }
    } catch (err) {
      setSubmitNotice({
        kind: "err",
        text: err instanceof Error ? err.message : pick("Gagal merender proyek.", "Failed to render project."),
      });
    } finally {
      setSubmitBusy(false);
    }
  }

  async function handleUploadImage(file: File) {
    setSubmitBusy(true);
    setSubmitNotice(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 800);
      setSubmitImageData(dataUrl);
    } catch (err) {
      setSubmitNotice({
        kind: "err",
        text: err instanceof Error ? err.message : pick("Gagal memproses gambar.", "Failed to process image."),
      });
    } finally {
      setSubmitBusy(false);
    }
  }

  async function handleSubmitArtwork(e: React.FormEvent) {
    e.preventDefault();
    setSubmitNotice(null);
    const check = validateGallerySubmission({
      title: submitTitle,
      authorName: submitAuthor,
      category: submitCategory,
      technique: submitTechnique,
      imageData: submitImageData,
    });
    if (!check.ok) {
      setSubmitNotice({ kind: "err", text: check.error });
      return;
    }

    setSubmitBusy(true);
    try {
      const res = await fetch("/api/gallery/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(check.data),
      });
      const data = await parseApiJson(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || pick("Gagal mengirim karya.", "Failed to submit artwork."));
      }
      setSubmitNotice({
        kind: "ok",
        text: pick(
          "Karya berhasil dikirim! Menunggu kurasi admin sebelum tampil di Galeri Komunitas.",
          "Artwork submitted! It is now awaiting curator approval before appearing publicly.",
        ),
      });
      setSubmitTitle("");
      setSubmitTechnique("");
      setSubmitImageData("");
    } catch (err) {
      setSubmitNotice({
        kind: "err",
        text:
          err instanceof Error && err.message === "API_OFFLINE_PREVIEW"
            ? pick("Server galeri belum tersedia di mode preview lokal.", "Gallery server is unavailable in local preview mode.")
            : err instanceof Error
              ? err.message
              : pick("Gagal mengirim karya.", "Submission failed."),
      });
    } finally {
      setSubmitBusy(false);
    }
  }

  async function loadCuratorQueue(keyToUse: string, statusToLoad: "pending" | "approved" | "rejected") {
    const cleanKey = keyToUse.trim();
    if (!cleanKey) {
      setCuratorMsg(pick("Masukkan kunci kurator terlebih dahulu.", "Please enter the curator key."));
      return;
    }
    setCuratorBusy(true);
    setCuratorMsg("");
    try {
      const res = await fetch(`/api/gallery/admin/list?status=${encodeURIComponent(statusToLoad)}`, {
        headers: { "x-admin-key": cleanKey },
      });
      const data = await parseApiJson(res);
      if (!res.ok || !data.ok) {
        setCuratorAuthed(false);
        throw new Error(data.error || "Unauthorized");
      }
      try {
        window.sessionStorage.setItem(ADMIN_SESSION_KEY, cleanKey);
      } catch {
        // ignore
      }
      setCuratorAuthed(true);
      setCuratorItems(Array.isArray(data.items) ? data.items : []);
      if (data.counts) setCuratorCounts(data.counts);
    } catch (err) {
      setCuratorMsg(
        err instanceof Error && err.message === "API_OFFLINE_PREVIEW"
          ? pick("Server kurasi belum tersedia di mode preview lokal.", "Curator server is unavailable in local preview mode.")
          : err instanceof Error
            ? err.message
            : "Gagal membuka antrean kurasi.",
      );
    } finally {
      setCuratorBusy(false);
    }
  }

  async function handleCuratorAction(id: string, action: "approve" | "reject" | "delete") {
    setCuratorBusy(true);
    setCuratorMsg("");
    try {
      const res = await fetch("/api/gallery/admin/review", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-admin-key": adminKey.trim(),
        },
        body: JSON.stringify({ id, action }),
      });
      const data = await parseApiJson(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Gagal memproses aksi kurasi.");
      }
      await loadCuratorQueue(adminKey, curatorStatus);
      void loadCommunityGallery(categoryFilter);
    } catch (err) {
      setCuratorMsg(
        err instanceof Error && err.message === "API_OFFLINE_PREVIEW"
          ? pick("Server kurasi belum tersedia di mode preview lokal.", "Curator server is unavailable in local preview mode.")
          : err instanceof Error
            ? err.message
            : "Aksi kurasi gagal.",
      );
    } finally {
      setCuratorBusy(false);
    }
  }

  return (
    <div className="content pro-home-content">
      <section className="section-heading gallery-top-head">
        <div>
          <span className="eyebrow">
            <Lightbulb size={13} /> {pick("GALERI KOMUNITAS & INSPIRASI", "COMMUNITY GALLERY & INSPIRATION")}
          </span>
          <h1 className="projects-title" onClick={handleSecretCuratorTap} style={{ userSelect: "none" }}>
            {pick(<>Galeri <em>Nirmana.</em></>, <>Nirmana <em>Gallery.</em></>)}
          </h1>
          <p className="projects-subtitle">
            {pick(
              "Pamerkan karya Nirmana & Op-Art terkurasi dari komunitas, atau mulai cepat dari resep komposisi studio.",
              "Explore curated community Nirmana & Op-Art works, submit your own piece, or start from studio composition recipes.",
            )}
          </p>
        </div>

        <div className="gallery-top-actions">
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              setSubmitNotice(null);
              setShowSubmit(true);
            }}
          >
            <ImagePlus size={16} /> {pick("Kirim Karya", "Submit Artwork")}
          </button>
          {((typeof window !== "undefined" &&
            new URLSearchParams(window.location.search).get("curator") === "1") ||
            Boolean(adminKey.trim())) && (
            <button
              type="button"
              className="project-refresh"
              onClick={() => {
                setShowCurator(true);
                if (adminKey.trim()) {
                  void loadCuratorQueue(adminKey, curatorStatus);
                }
              }}
            >
              <ShieldCheck size={16} /> {pick("Kurator", "Curator")}
            </button>
          )}
        </div>
      </section>

      <div className="gallery-mode-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "community"}
          className={`gallery-tab-btn ${activeTab === "community" ? "active" : ""}`}
          onClick={() => setActiveTab("community")}
        >
          <Sparkles size={15} /> {pick("Galeri Komunitas", "Community Gallery")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "recipes"}
          className={`gallery-tab-btn ${activeTab === "recipes" ? "active" : ""}`}
          onClick={() => setActiveTab("recipes")}
        >
          <Lightbulb size={15} /> {pick("Resep & Ide Studio", "Studio Recipes")}
        </button>
      </div>

      {activeTab === "community" ? (
        <>
          <div className="gallery-filter-row">
            <button
              type="button"
              className={`gallery-chip ${categoryFilter === "all" ? "active" : ""}`}
              onClick={() => setCategoryFilter("all")}
            >
              {pick("Semua", "All")}
            </button>
            {GALLERY_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`gallery-chip ${categoryFilter === cat ? "active" : ""}`}
                onClick={() => setCategoryFilter(cat)}
              >
                {lang === "en" ? CATEGORY_LABELS[cat].en : CATEGORY_LABELS[cat].id}
              </button>
            ))}
            <button
              type="button"
              className="gallery-chip is-refresh"
              onClick={() => void loadCommunityGallery(categoryFilter)}
              disabled={loading}
              title={pick("Muat ulang galeri", "Refresh gallery")}
            >
              <RefreshCw size={13} />
            </button>
          </div>

          {!configured && (
            <div className="gallery-setup-banner">
              <strong>{pick("Database D1 Galeri Komunitas belum diaktifkan.", "Community Gallery D1 database is not bound yet.")}</strong>
              <span>
                {pick(
                  "Jalankan setup Cloudflare D1 gratis di terminal PRoot agar kiriman karya dan sistem kurasi aktif secara live.",
                  "Bind the free Cloudflare D1 database (GALLERY_DB) and GALLERY_ADMIN_KEY secret to activate live submissions and curation.",
                )}
              </span>
            </div>
          )}

          {loading ? (
            <div className="projects-message">{pick("Memuat Galeri Komunitas...", "Loading Community Gallery...")}</div>
          ) : errorMsg ? (
            <div className="projects-message">
              {errorMsg}
              <button className="project-retry" onClick={() => void loadCommunityGallery(categoryFilter)}>
                {pick("Coba lagi", "Retry")}
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="projects-empty">
              <Sparkles size={32} />
              <h2>{pick("Belum ada karya terkurasi di kategori ini", "No curated artworks in this category yet")}</h2>
              <p>
                {pick(
                  "Jadilah kreator pertama yang mengirim karya Nirmana atau Op-Art Anda untuk dikurasi dan dipajang di sini.",
                  "Be the first creator to submit your Nirmana or Op-Art artwork for curation and showcase.",
                )}
              </p>
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  setSubmitNotice(null);
                  setShowSubmit(true);
                }}
              >
                <ImagePlus size={17} /> {pick("Kirim Karya Pertama", "Submit First Artwork")}
              </button>
            </div>
          ) : (
            <section className="insp-grid community-grid">
              {items.map((item) => {
                const liked = likedIds.has(item.id);
                return (
                  <article key={item.id} className="insp-card community-card">
                    <button
                      type="button"
                      className="insp-media community-media-btn"
                      onClick={() => setPreviewItem(item)}
                      aria-label={item.title}
                    >
                      <img src={item.image_data} alt={item.title} className="insp-ref-img" loading="lazy" />
                    </button>
                    <div className="insp-body">
                      <div className="community-card-top">
                        <span className="pro-feature-tag">
                          {lang === "en"
                            ? CATEGORY_LABELS[item.category]?.en || item.category
                            : CATEGORY_LABELS[item.category]?.id || item.category}
                        </span>
                        <button
                          type="button"
                          className={`community-like-btn ${liked ? "is-liked" : ""}`}
                          onClick={() => void handleLike(item)}
                          disabled={liked}
                          aria-label={pick("Sukai karya", "Like artwork")}
                        >
                          <Heart size={13} fill={liked ? "currentColor" : "none"} />
                          <span>{item.likes || 0}</span>
                        </button>
                      </div>
                      <h3>{item.title}</h3>
                      <span className="community-author">
                        {pick("oleh", "by")} <strong>{item.author_name}</strong>
                      </span>
                      {item.technique && <p>{item.technique}</p>}
                    </div>
                  </article>
                );
              })}
            </section>
          )}
        </>
      ) : (
        <section className="insp-grid">
          {IDEAS.map((idea) => (
            <article key={idea.id} className="insp-card">
              <div className="insp-media">{idea.svg}</div>
              <div className="insp-body">
                <span className="pro-feature-tag">{pick(idea.tagId, idea.tagEn)}</span>
                <h3>{pick(idea.titleId, idea.titleEn)}</h3>
                <p>{pick(idea.recipeId, idea.recipeEn)}</p>
                <button
                  type="button"
                  className="learn-action-btn"
                  onClick={() => onUseIdea(idea.paper, idea.orientation, pick(idea.titleId, idea.titleEn))}
                >
                  {pick("Mulai dari Ide Ini", "Start from This Idea")} <ArrowUpRight size={15} />
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      {/* Lightbox Preview */}
      {previewItem && (
        <div
          className="studio-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewItem(null)}
        >
          <div className="studio-modal-card gallery-lightbox-card" onClick={(e) => e.stopPropagation()}>
            <div className="studio-modal-head">
              <h3>{previewItem.title}</h3>
              <button
                type="button"
                className="studio-modal-close"
                aria-label={pick("Tutup", "Close")}
                onClick={() => setPreviewItem(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="studio-modal-body">
              <img src={previewItem.image_data} alt={previewItem.title} className="gallery-lightbox-img" />
              <div className="gallery-lightbox-meta">
                <span>
                  {pick("Kreator:", "Artist:")} <strong>{previewItem.author_name}</strong>
                </span>
                {previewItem.technique && <span>{previewItem.technique}</span>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Submit Artwork Modal */}
      {showSubmit && (
        <div
          className="studio-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowSubmit(false)}
        >
          <div className="studio-modal-card gallery-submit-card" onClick={(e) => e.stopPropagation()}>
            <div className="studio-modal-head">
              <h3>{pick("Kirim Karya ke Galeri Komunitas", "Submit to Community Gallery")}</h3>
              <button
                type="button"
                className="studio-modal-close"
                aria-label={pick("Tutup", "Close")}
                onClick={() => setShowSubmit(false)}
              >
                <X size={16} />
              </button>
            </div>

            <form className="studio-modal-body gallery-form" onSubmit={(e) => void handleSubmitArtwork(e)}>
              <p className="gallery-form-hint">
                {pick(
                  "Setiap kiriman akan ditinjau oleh kurator sebelum tampil di galeri publik.",
                  "Every submission is reviewed by a curator before appearing in the public gallery.",
                )}
              </p>

              <div className="gallery-source-row">
                {projects.length > 0 && (
                  <label className="gallery-field">
                    <span>{pick("Ambil dari Proyek Saya", "Pick from My Projects")}</span>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) void handlePickProject(e.target.value);
                      }}
                    >
                      <option value="">{pick("— Pilih proyek lokal —", "— Choose local project —")}</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.settings.name} ({p.objects.length} obj)
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="gallery-upload-btn">
                  <Upload size={15} />
                  <span>{pick("Upload PNG / JPG", "Upload PNG / JPG")}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadImage(f);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>

              {submitImageData && (
                <div className="gallery-preview-box">
                  <img src={submitImageData} alt="Preview" />
                </div>
              )}

              <label className="gallery-field">
                <span>{pick("Judul Karya", "Artwork Title")}</span>
                <input
                  type="text"
                  maxLength={80}
                  required
                  value={submitTitle}
                  onChange={(e) => setSubmitTitle(e.target.value)}
                  placeholder={pick("Contoh: Gelombang Op-Art 15mm", "e.g., 15mm Op-Art Wave")}
                />
              </label>

              <div className="gallery-two-col">
                <label className="gallery-field">
                  <span>{pick("Nama Kreator / Handle", "Artist Name / Handle")}</span>
                  <input
                    type="text"
                    maxLength={40}
                    required
                    value={submitAuthor}
                    onChange={(e) => setSubmitAuthor(e.target.value)}
                    placeholder={pick("Nama Anda", "Your name")}
                  />
                </label>

                <label className="gallery-field">
                  <span>{pick("Kategori", "Category")}</span>
                  <select
                    value={submitCategory}
                    onChange={(e) => setSubmitCategory(e.target.value as GalleryCategory)}
                  >
                    {GALLERY_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {lang === "en" ? CATEGORY_LABELS[cat].en : CATEGORY_LABELS[cat].id}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="gallery-field">
                <span>{pick("Resep / Teknik (opsional)", "Recipe / Technique (optional)")}</span>
                <input
                  type="text"
                  maxLength={160}
                  value={submitTechnique}
                  onChange={(e) => setSubmitTechnique(e.target.value)}
                  placeholder={pick(
                    "Contoh: Auto Grid 10mm + Live Mirror + Shadow 3D",
                    "e.g., Auto Grid 10mm + Live Mirror + 3D Shadow",
                  )}
                />
              </label>

              {submitNotice && (
                <div className={`sync-status-note ${submitNotice.kind === "err" ? "is-error" : ""}`}>
                  {submitNotice.text}
                </div>
              )}

              <button type="submit" className="studio-modal-primary" disabled={submitBusy || !submitImageData}>
                <ImagePlus size={16} />
                {submitBusy
                  ? pick("Mengirim...", "Submitting...")
                  : pick("Kirim untuk Kurasi", "Submit for Curation")}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Curator Admin Moderation Modal */}
      {showCurator && (
        <div
          className="studio-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowCurator(false)}
        >
          <div className="studio-modal-card gallery-curator-card" onClick={(e) => e.stopPropagation()}>
            <div className="studio-modal-head">
              <h3>{pick("Panel Kurator Galeri", "Gallery Curator Panel")}</h3>
              <button
                type="button"
                className="studio-modal-close"
                aria-label={pick("Tutup", "Close")}
                onClick={() => setShowCurator(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="studio-modal-body">
              <div className="curator-auth-row">
                <input
                  type="password"
                  value={adminKey}
                  onChange={(e) => setAdminKey(e.target.value)}
                  placeholder={pick("Masukkan GALLERY_ADMIN_KEY", "Enter GALLERY_ADMIN_KEY")}
                />
                <button
                  type="button"
                  className="studio-modal-primary"
                  disabled={curatorBusy}
                  onClick={() => void loadCuratorQueue(adminKey, curatorStatus)}
                >
                  {pick("Buka", "Unlock")}
                </button>
              </div>

              {curatorMsg && <div className="sync-status-note is-error">{curatorMsg}</div>}

              {curatorAuthed && (
                <>
                  <div className="curator-status-tabs">
                    {(["pending", "approved", "rejected"] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        className={`gallery-chip ${curatorStatus === st ? "active" : ""}`}
                        onClick={() => {
                          setCuratorStatus(st);
                          void loadCuratorQueue(adminKey, st);
                        }}
                      >
                        {st === "pending"
                          ? pick(`Menunggu (${curatorCounts.pending})`, `Pending (${curatorCounts.pending})`)
                          : st === "approved"
                            ? pick(`Disetujui (${curatorCounts.approved})`, `Approved (${curatorCounts.approved})`)
                            : pick(`Ditolak (${curatorCounts.rejected})`, `Rejected (${curatorCounts.rejected})`)}
                      </button>
                    ))}
                  </div>

                  {curatorItems.length === 0 ? (
                    <p className="gallery-form-hint">
                      {pick("Tidak ada kiriman di status ini.", "No submissions in this queue.")}
                    </p>
                  ) : (
                    <div className="curator-queue-list">
                      {curatorItems.map((item) => (
                        <div key={item.id} className="curator-item-row">
                          <img src={item.image_data} alt={item.title} className="curator-thumb" />
                          <div className="curator-item-info">
                            <strong>{item.title}</strong>
                            <span>
                              {item.author_name} · {item.category}
                            </span>
                            {item.technique && <small>{item.technique}</small>}
                          </div>
                          <div className="curator-item-actions">
                            {item.status !== "approved" && (
                              <button
                                type="button"
                                className="curator-btn is-approve"
                                disabled={curatorBusy}
                                title={pick("Setujui", "Approve")}
                                onClick={() => void handleCuratorAction(item.id, "approve")}
                              >
                                <Check size={14} />
                              </button>
                            )}
                            {item.status !== "rejected" && (
                              <button
                                type="button"
                                className="curator-btn is-reject"
                                disabled={curatorBusy}
                                title={pick("Tolak", "Reject")}
                                onClick={() => void handleCuratorAction(item.id, "reject")}
                              >
                                <X size={14} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="curator-btn is-delete"
                              disabled={curatorBusy}
                              title={pick("Hapus permanen", "Delete permanently")}
                              onClick={() => void handleCuratorAction(item.id, "delete")}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
