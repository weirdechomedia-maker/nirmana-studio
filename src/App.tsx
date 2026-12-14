import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Plus,
  FolderOpen,
  BookOpen,
  Lightbulb,
  Settings,
  Grid2X2,
  CircleHelp,
  Sparkles,
  MoveRight,
  Trash2,
  RefreshCw,
  Download,
  Upload,
  Coffee,
  X,
  ExternalLink,
  Cloud,
  LogOut,
  LogIn,
  Globe,
  Sun,
  Moon,
  Users,
  ChevronDown,
} from "lucide-react";
const loadNewDocument = () => import("./pages/NewDocument");
const loadWorkspace = () => import("./pages/Workspace");
const loadLearnNirmana = () => import("./pages/LearnNirmana");
const loadInspirationGallery = () => import("./pages/InspirationGallery");

const NewDocument = lazy(loadNewDocument);
const Workspace = lazy(loadWorkspace);
const LearnNirmana = lazy(loadLearnNirmana);
const InspirationGallery = lazy(loadInspirationGallery);

let workspacePrefetched = false;
let newDocPrefetched = false;
function prefetchWorkspaceChunk() {
  if (!workspacePrefetched) {
    workspacePrefetched = true;
    void loadWorkspace();
  }
}
function prefetchNewDocumentChunk() {
  if (!newDocPrefetched) {
    newDocPrefetched = true;
    void loadNewDocument();
  }
  prefetchWorkspaceChunk();
}
import type { NirmanaDocument, Orientation, PaperSize } from "./types/document";
import {
  getAllDocuments,
  getDocument,
  deleteDocument,
  saveDocument,
} from "./storage/documentStorage";
import { createNirmanaFile, readNirmanaFile } from "./engine/nirmanaFile";
import { createDocumentSettings, createNirmanaDocument, formatNirmanaTimestampName, getDisplayProjectName } from "./engine/documentFactory";
import { generateUuid } from "./lib/uuid";
import { getPointShapePath, getSmoothBrushPath } from "./lib/pointShapes";
import { SUPPORT_CONFIG } from "./config/support";
import { HELP_TREE_DATA } from "./data/helpTree";
import { initWasmEngine, isWasmEngineActive } from "./lib/wasmEngine";
import { useLang } from "./lib/i18n";
import {
  backupProjectsToDrive,
  restoreProjectsFromDrive,
  signInWithGoogle,
  signOutGoogle,
  loadStoredGoogleSession,
  saveGoogleSession,
  clearStoredGoogleSession,
  refreshGoogleAccessToken,
  type GoogleAuthSession,
} from "./lib/googleDriveSync";
import "./styles/main.css";

const menuItems = [
  { id: "home", labelId: "Beranda", labelEn: "Home", shortId: "Beranda", shortEn: "Home", icon: Grid2X2 },
  { id: "projects", labelId: "Proyek Saya", labelEn: "My Projects", shortId: "Proyek", shortEn: "Projects", icon: FolderOpen },
  { id: "learn", labelId: "Belajar Nirmana", labelEn: "Learn Nirmana", shortId: "Belajar", shortEn: "Learn", icon: BookOpen },
  { id: "inspiration", labelId: "Galeri & Inspirasi", labelEn: "Gallery & Ideas", shortId: "Galeri", shortEn: "Gallery", icon: Lightbulb },
] as const;

function getThumbnailArcPath(
  p1: { x: number; y: number },
  pm: { x: number; y: number },
  p2: { x: number; y: number },
): string | null {
  const d =
    2 * (p1.x * (pm.y - p2.y) + pm.x * (p2.y - p1.y) + p2.x * (p1.y - pm.y));
  if (Math.abs(d) < 1e-6) return null;

  const p1Sq = p1.x * p1.x + p1.y * p1.y;
  const pmSq = pm.x * pm.x + pm.y * pm.y;
  const p2Sq = p2.x * p2.x + p2.y * p2.y;

  const cx =
    (p1Sq * (pm.y - p2.y) + pmSq * (p2.y - p1.y) + p2Sq * (p1.y - pm.y)) / d;
  const cy =
    (p1Sq * (p2.x - pm.x) + pmSq * (p1.x - p2.x) + p2Sq * (pm.x - p1.x)) / d;
  const r = Math.hypot(p1.x - cx, p1.y - cy);
  if (!Number.isFinite(r) || r < 1e-6) return null;

  const a1 = Math.atan2(p1.y - cy, p1.x - cx);
  const am = Math.atan2(pm.y - cy, pm.x - cx);
  const a2 = Math.atan2(p2.y - cy, p2.x - cx);
  const pos = (a: number) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

  const sweepCw = pos(a2 - a1);
  const midCw = pos(am - a1);
  const sweepFlag = midCw <= sweepCw ? 1 : 0;
  const span = sweepFlag === 1 ? sweepCw : pos(a1 - a2);
  const largeArcFlag = span > Math.PI ? 1 : 0;

  return `M ${p1.x} ${p1.y} A ${r} ${r} 0 ${largeArcFlag} ${sweepFlag} ${p2.x} ${p2.y}`;
}

function ProjectThumbnail({ project }: { project: NirmanaDocument }) {
  const { width, height } = project.settings;

  const visibleIds = new Set(
    project.layers.filter(layer => layer.visible).map(layer => layer.id)
  );

  const items = project.objects
    .filter(object => visibleIds.has(object.layerId ?? ""))
    .sort((a, b) => {
      const ao = project.layers.find(layer => layer.id === a.layerId)?.order ?? 0;
      const bo = project.layers.find(layer => layer.id === b.layerId)?.order ?? 0;
      return ao - bo;
    });

  return (
    <svg
      className="project-thumbnail-svg"
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`Preview ${project.settings.name}`}
    >
      <rect width={width} height={height} fill={project.settings.background || "#ffffff"} />

      {items.map(object => {
        const rotation = typeof object.rotation === "number" && Number.isFinite(object.rotation) ? object.rotation : 0;
        const pivotX = typeof object.pivotX === "number" && Number.isFinite(object.pivotX) ? object.pivotX : 0;
        const pivotY = typeof object.pivotY === "number" && Number.isFinite(object.pivotY) ? object.pivotY : 0;
        const transform = rotation !== 0 ? `rotate(${rotation} ${pivotX} ${pivotY})` : undefined;
        const opacity = object.opacity ?? 1;
        const blendStyle =
          object.blendMode && object.blendMode !== "normal"
            ? ({ mixBlendMode: object.blendMode } as const)
            : undefined;

        if (object.type === "point") {
          const fill = object.fill && object.fill !== "none" ? object.fill : "#202820";
          const size = object.size ?? 1.5;
          const shapePath = getPointShapePath(object.x, object.y, size, object.shape);
          return shapePath ? (
            <path key={object.id} d={shapePath} transform={transform} fill={fill} opacity={opacity} style={blendStyle} />
          ) : (
            <circle key={object.id} cx={object.x} cy={object.y} transform={transform}
              r={size} fill={fill} opacity={opacity} style={blendStyle} />
          );
        }

        if (object.type === "brush") {
          const d = getSmoothBrushPath(object.points);
          if (!d) return null;
          return (
            <path key={object.id} d={d} transform={transform}
              fill="none"
              stroke={object.stroke && object.stroke !== "none" ? object.stroke : "#202820"}
              strokeWidth={object.strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={opacity} style={blendStyle}
            />
          );
        }

        if (object.type === "rectangle") {
          return (
            <rect key={object.id} transform={transform}
              x={object.x} y={object.y}
              width={object.width} height={object.height}
              fill={object.fill ?? "none"} stroke={object.stroke ?? "#202820"}
              strokeWidth={object.strokeWidth ?? 0.7} opacity={opacity} style={blendStyle} />
          );
        }

        if (object.type === "polygon") {
          const points = object.points
            .map(point => `${point.x},${point.y}`)
            .join(" ");

          const polySeamless =
            object.stroke === "none" && object.fill && object.fill !== "none";
          return (
            <polygon key={object.id} transform={transform}
              points={points}
              fill={object.fill ?? "none"}
              stroke={polySeamless ? object.fill : (object.stroke ?? "#202820")}
              strokeWidth={polySeamless ? 0.22 : (object.strokeWidth ?? 0.7)}
              strokeLinejoin="round"
              opacity={opacity} style={blendStyle}
            />
          );
        }

        if (object.type === "circle") {
          return (
            <circle key={object.id} transform={transform}
              cx={object.cx} cy={object.cy} r={object.radius}
              fill={object.fill ?? "none"} stroke={object.stroke ?? "#202820"}
              strokeWidth={object.strokeWidth ?? 0.7} opacity={opacity} style={blendStyle} />
          );
        }

        if (object.type === "arc") {
          const arcPath = getThumbnailArcPath(
            { x: object.x1, y: object.y1 },
            { x: object.xm, y: object.ym },
            { x: object.x2, y: object.y2 },
          );
          if (!arcPath) return null;
          return (
            <path key={object.id} transform={transform}
              d={arcPath}
              fill={object.fill ?? "none"}
              stroke={object.stroke ?? "#202820"}
              strokeWidth={object.strokeWidth ?? 0.7}
              strokeLinecap="round"
              opacity={opacity} style={blendStyle}
            />
          );
        }

        if (object.type === "text") {
          return (
            <text key={object.id} transform={transform}
              x={object.x} y={object.y}
              fontSize={object.fontSize}
              fill={object.color}
              opacity={opacity} style={blendStyle}
              fontFamily="'DM Sans', sans-serif">
              {object.content}
            </text>
          );
        }

        return (
          <line key={object.id} transform={transform}
            x1={object.x1} y1={object.y1}
            x2={object.x2} y2={object.y2}
            stroke={object.stroke ?? "#202820"} strokeWidth={object.strokeWidth ?? 0.7}
            strokeLinecap="round" opacity={opacity} style={blendStyle} />
        );
      })}
    </svg>
  );
}

interface PresenceCountryStat {
  country: string;
  visitCount: number;
  lastVisitAt?: number;
}

interface PresenceVisitorItem {
  country: string;
  city: string;
  device: string;
  currentView: string;
  lastSeen: number;
}

interface PresenceSnapshot {
  configured: boolean;
  onlineCount: number;
  totalVisits: number;
  todayVisits: number;
  countries: PresenceCountryStat[];
  recentVisitors: PresenceVisitorItem[];
}

const PRESENCE_SESSION_KEY = "nirmana-presence-session-id";
const PRESENCE_VISITED_KEY = "nirmana-presence-visited";

function countryCodeToFlagEmoji(code: string): string {
  const clean = (code || "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(clean) || clean === "UN") return "🌐";
  const base = 127397;
  return String.fromCodePoint(base + clean.charCodeAt(0), base + clean.charCodeAt(1));
}

function getCountryLabel(code: string, lang: "id" | "en"): string {
  const clean = (code || "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(clean) || clean === "UN") {
    return lang === "en" ? "Unknown" : "Lainnya";
  }
  try {
    const dn = new Intl.DisplayNames([lang === "en" ? "en" : "id"], { type: "region" });
    return dn.of(clean) || clean;
  } catch {
    return clean;
  }
}

function formatPresenceAgo(lastSeen: number, lang: "id" | "en"): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - lastSeen) / 1000));
  if (diffSec < 60) return lang === "en" ? "Just now" : "Baru saja";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return lang === "en" ? `${diffMin}m ago` : `${diffMin} mnt lalu`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return lang === "en" ? `${diffHour}h ago` : `${diffHour} jam lalu`;
  const diffDay = Math.floor(diffHour / 24);
  return lang === "en" ? `${diffDay}d ago` : `${diffDay} hr lalu`;
}

function getOrCreatePresenceSession(): { sessionId: string; shouldCountNewVisit: boolean } {
  try {
    let sessionId = window.sessionStorage.getItem(PRESENCE_SESSION_KEY) || "";
    if (!sessionId) {
      sessionId = generateUuid();
      window.sessionStorage.setItem(PRESENCE_SESSION_KEY, sessionId);
    }
    const alreadyVisited = window.sessionStorage.getItem(PRESENCE_VISITED_KEY) === "1";
    return { sessionId, shouldCountNewVisit: !alreadyVisited };
  } catch {
    return { sessionId: generateUuid(), shouldCountNewVisit: false };
  }
}

function App() {
  const [wasmReady, setWasmReady] = useState(false);
  useEffect(() => {
    void initWasmEngine().then((ok) => {
      if (ok) setWasmReady(true);
    });
  }, []);
  const { lang, setLang, toggleLang, pick } = useLang();
  const [appTheme, setAppTheme] = useState<"dark" | "light">(() => {
    try {
      const saved = window.localStorage.getItem("nirmana-studio-theme");
      return saved === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });
  useEffect(() => {
    window.document.documentElement.dataset.theme = appTheme;
    window.document.documentElement.style.colorScheme = appTheme === "light" ? "light" : "dark";
    const themeMeta = window.document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute("content", appTheme === "light" ? "#e6ebf2" : "#111418");
    }
    try {
      window.localStorage.setItem("nirmana-studio-theme", appTheme);
    } catch {
      // ignore storage failure
    }
  }, [appTheme]);
  function toggleTheme() {
    setAppTheme((prev) => (prev === "dark" ? "light" : "dark"));
  }
  const menu = menuItems.map((m) => ({ ...m, label: pick(m.labelId, m.labelEn), shortLabel: pick(m.shortId, m.shortEn) }));
  const [page, setPage] = useState<"home" | "new-document" | "workspace" | "projects" | "learn" | "inspiration">("home");
  const [returnPage, setReturnPage] = useState<"home" | "projects">("home");
  const [newDocumentBackPage, setNewDocumentBackPage] = useState<"home" | "projects">("home");
  const [document, setDocument] = useState<NirmanaDocument | null>(null);
  const [projects, setProjects] = useState<NirmanaDocument[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState("");
  const importInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [activeModal, setActiveModal] = useState<"settings" | "help" | "donate" | "account" | null>(null);
  const [helpTreeTab, setHelpTreeTab] = useState<"tools" | "menu">("menu");
  const [presence, setPresence] = useState<PresenceSnapshot>({
    configured: true,
    onlineCount: 0,
    totalVisits: 0,
    todayVisits: 0,
    countries: [],
    recentVisitors: [],
  });
  const [visitorListOpen, setVisitorListOpen] = useState(false);
  const presenceSessionRef = useRef<{ sessionId: string; shouldCountNewVisit: boolean } | null>(null);
  const currentPageRef = useRef(page);
  currentPageRef.current = page;

  useEffect(() => {
    if (!presenceSessionRef.current) {
      presenceSessionRef.current = getOrCreatePresenceSession();
    }
    let cancelled = false;
    const isMobileDevice =
      typeof window !== "undefined" &&
      (window.matchMedia?.("(max-width: 900px)").matches || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent));
    const deviceLabel = isMobileDevice ? "Mobile" : "Desktop";

    const sendHeartbeat = async () => {
      if (window.document.visibilityState !== "visible") return;
      const session = presenceSessionRef.current;
      if (!session) return;
      const isNewVisit = session.shouldCountNewVisit;
      try {
        const res = await fetch("/api/presence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: session.sessionId,
            view: currentPageRef.current,
            device: deviceLabel,
            isNewVisit,
          }),
        });
        if (!res.ok) return;
        const contentType = res.headers.get("content-type") || "";
        if (!contentType.includes("application/json")) return;
        const data = await res.json();
        if (cancelled || !data || typeof data !== "object") return;
        if (isNewVisit && data.configured !== false) {
          session.shouldCountNewVisit = false;
          try {
            window.sessionStorage.setItem(PRESENCE_VISITED_KEY, "1");
          } catch {
            // ignore storage error
          }
        }
        setPresence({
          configured: data.configured !== false,
          onlineCount: Number(data.onlineCount) || 0,
          totalVisits: Number(data.totalVisits) || 0,
          todayVisits: Number(data.todayVisits) || 0,
          countries: Array.isArray(data.countries) ? data.countries : [],
          recentVisitors: Array.isArray(data.recentVisitors) ? data.recentVisitors : [],
        });
      } catch {
        // graceful fallback when D1 / worker endpoint is unavailable in local dev
      }
    };

    void sendHeartbeat();
    const timer = window.setInterval(() => {
      void sendHeartbeat();
    }, 60_000);
    const onVisibilityChange = () => {
      if (window.document.visibilityState === "visible") {
        void sendHeartbeat();
      }
    };
    window.document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [page]);
  const [helpNodeId, setHelpNodeId] = useState<string>("layout");
  const [helpSubId, setHelpSubId] = useState<string>("layout-backdrop");
  const [showDonateQris, setShowDonateQris] = useState(false);
  const [googleSession, setGoogleSession] = useState<GoogleAuthSession | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [defaultBackdrop, setDefaultBackdrop] = useState<"dark" | "light">(() => {
    try {
      return window.localStorage.getItem("nirmana-canvas-backdrop") === "light"
        ? "light"
        : "dark";
    } catch {
      return "dark";
    }
  });

  function handleChangeDefaultBackdrop(mode: "dark" | "light") {
    setDefaultBackdrop(mode);
    try {
      window.localStorage.setItem("nirmana-canvas-backdrop", mode);
    } catch {
      // ignore storage errors
    }
  }

  async function loadProjects() {
    setProjectsLoading(true);
    setProjectsError("");
    try {
      const saved = await getAllDocuments();
      saved.sort((a, b) => b.settings.updatedAt.localeCompare(a.settings.updatedAt));
      setProjects(saved);
    } catch (error) {
      console.error("Gagal memuat proyek:", error);
      setProjectsError("Tidak dapat membaca dokumen tersimpan.");
    } finally {
      setProjectsLoading(false);
    }
  }

  useEffect(() => {
    if (page === "projects" || page === "home") void loadProjects();
  }, [page]);

  useEffect(() => {
    // Pulihkan sesi Google dari localStorage agar akun tetap terhubung saat refresh.
    const stored = loadStoredGoogleSession();
    if (stored) setGoogleSession(stored);
  }, []);

  function startNewDocument(from: "home" | "projects") {
    setNewDocumentBackPage(from);
    setPage("new-document");
  }

  async function handleQuickStart(
    paperSize: PaperSize,
    orientation: Orientation,
    title: string,
  ) {
    const uniqueTitle = formatNirmanaTimestampName(new Date(), title);
    const settings = createDocumentSettings(paperSize, orientation, uniqueTitle);
    const created = createNirmanaDocument(settings);
    try {
      await saveDocument(created);
    } catch (error) {
      console.error("Gagal menyimpan quick-start dokumen:", error);
    }
    setDocument(created);
    setReturnPage("home");
    setPage("workspace");
  }

  async function handleExportProject(doc: NirmanaDocument) {
    try {
      const bytes = await createNirmanaFile(doc);
      const buffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength
      ) as ArrayBuffer;

      const blob = new Blob([buffer], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement("a");

      const safeName = doc.settings.name
        .replace(/[\\/:*?"<>|]/g, "-")
        .trim() || "nirmana-project";

      anchor.href = url;
      anchor.download = `${safeName}.nirmana`;
      anchor.click();

      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      console.error("Gagal mengekspor proyek:", error);
      window.alert("Proyek gagal diekspor.");
    }
  }

  async function handleImportFile(file: File) {
    setImporting(true);

    try {
      const lowerName = file.name.toLowerCase();
      if (/\.(png|jpe?g|webp|gif|bmp)$/i.test(lowerName) || (file.type.startsWith("image/") && file.type !== "image/svg+xml")) {
        window.alert(
          "File PNG/JPG adalah gambar datar (bukan vektor), jadi garisnya tidak bisa di-Fill warna.\n\nUntuk melanjutkan proyek agar bisa di-Fill dan diedit lagi, impor file .nirmana atau .svg.\nJika hanya ingin menjiplak PNG sebagai panduan, buka kanvas lalu unggah lewat menu Gambar Referensi."
        );
        return;
      }

      let imported: NirmanaDocument;
      let isSvgImport = false;
      if (lowerName.endsWith(".svg") || file.type === "image/svg+xml") {
        const svgText = await file.text();
        const { readSvgAsNirmanaDocument } = await import("./engine/svgImport");
        imported = readSvgAsNirmanaDocument(svgText, file.name);
        isSvgImport = true;
      } else {
        const buffer = await file.arrayBuffer();
        imported = await readNirmanaFile(buffer);
      }

      const existing = await getDocument(imported.id);

      if (existing) {
        imported.id = generateUuid();
      }

      await saveDocument(imported);
      await loadProjects();

      window.alert(
        isSvgImport
          ? `Proyek SVG berhasil diimpor (${imported.objects.length} objek vektor) dan siap di-Fill / diedit.`
          : existing
            ? "Proyek berhasil diimpor dengan ID baru karena ID sebelumnya sudah digunakan."
            : "Proyek berhasil diimpor."
      );
    } catch (error) {
      console.error("Gagal mengimpor proyek:", error);
      window.alert(
        error instanceof Error
          ? `Import gagal: ${error.message}`
          : "File gagal diimpor."
      );
    } finally {
      setImporting(false);
      if (importInputRef.current) {
        importInputRef.current.value = "";
      }
    }
  }

  async function handleDeleteProject(id: string, name: string) {
    if (!window.confirm(`Hapus proyek "${name}" secara permanen?`)) return;
    try {
      await deleteDocument(id);
      await loadProjects();
    } catch (error) {
      console.error("Gagal menghapus proyek:", error);
      window.alert("Proyek gagal dihapus.");
    }
  }

  function handleOpenProject(doc: NirmanaDocument) {
    setDocument(doc);
    setReturnPage("projects");
    setPage("workspace");
  }

  function handleCreate(doc: NirmanaDocument) {
    setDocument(doc);
    setReturnPage(newDocumentBackPage);
    setPage("workspace");
  }

  function storeRefreshedSession(
    current: GoogleAuthSession,
    accessToken: string,
    expiresAt: number,
  ) {
    const next: GoogleAuthSession = { ...current, accessToken, expiresAt };
    saveGoogleSession(next);
    setGoogleSession(next);
  }

  async function refreshActiveGoogleSession(): Promise<string> {
    if (!googleSession) throw new Error("Belum masuk dengan Google.");
    const fresh = await refreshGoogleAccessToken(SUPPORT_CONFIG.googleClientId);
    storeRefreshedSession(googleSession, fresh.accessToken, fresh.expiresAt);
    return fresh.accessToken;
  }

  async function ensureUsableGoogleToken(): Promise<string> {
    if (!googleSession) throw new Error("Belum masuk dengan Google.");
    // Token Google umumnya berlaku ~1 jam; ambil margin 1 menit.
    if (Date.now() < googleSession.expiresAt - 60_000) {
      return googleSession.accessToken;
    }
    return refreshActiveGoogleSession();
  }

  async function runGoogleDriveAction<T>(
    action: (accessToken: string) => Promise<T>,
  ): Promise<T> {
    let token = await ensureUsableGoogleToken();
    try {
      return await action(token);
    } catch (error) {
      const status = (error as { status?: number } | null)?.status;
      if (status !== 401) throw error;
      // Token ditolak Drive API: minta token baru lalu ulangi sekali.
      token = await refreshActiveGoogleSession();
      return await action(token);
    }
  }

  async function handleGoogleLogin() {
    setAuthBusy(true);
    setSyncMessage("");
    try {
      const session = await signInWithGoogle(SUPPORT_CONFIG.googleClientId);
      setGoogleSession(session);
      setSyncMessage(`Masuk sebagai ${session.user.email}. Siap backup ke Google Drive.`);
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : "Login Google gagal.");
    } finally {
      setAuthBusy(false);
    }
  }

  function handleGoogleLogout() {
    signOutGoogle(googleSession?.accessToken);
    clearStoredGoogleSession();
    setGoogleSession(null);
    setSyncMessage("Berhasil keluar. Mode tamu (lokal) tetap aktif.");
  }

  async function handleCloudBackup() {
    if (!googleSession) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSyncMessage(
        pick(
          "Perangkat sedang offline. Semua proyek tetap tersimpan aman di perangkat dan bisa dicadangkan ke Google Drive saat online kembali.",
          "Device is offline. All projects remain safely stored locally and can be backed up to Google Drive once online.",
        ),
      );
      return;
    }
    setSyncBusy(true);
    setSyncMessage("Mengunggah backup JSON & pratinjau PNG ke Google Drive...");
    try {
      const allDocs = await getAllDocuments();
      if (allDocs.length === 0) {
        setSyncMessage(
          pick(
            "Belum ada proyek lokal untuk dicadangkan. Gunakan Pulihkan dari Drive jika ingin mengambil proyek lama Anda.",
            "No local projects to back up yet. Use Restore from Drive to retrieve existing cloud backups.",
          ),
        );
        return;
      }
      const result = await runGoogleDriveAction((token) =>
        backupProjectsToDrive(token, allDocs),
      );
      setSyncMessage(
        `Berhasil mencadangkan ${result.count} proyek (JSON + ${result.pngCount} gambar PNG) ke folder "Nirmana Studio Cloud" di Google Drive.`,
      );
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : "Backup ke Google Drive gagal.");
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleCloudRestore() {
    if (!googleSession) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setSyncMessage(
        pick(
          "Perangkat sedang offline. Tidak dapat mengunduh dari Google Drive saat ini.",
          "Device is offline. Cannot restore from Google Drive right now.",
        ),
      );
      return;
    }
    setSyncBusy(true);
    setSyncMessage("Mengunduh backup dari Google Drive...");
    try {
      const remoteDocs = await runGoogleDriveAction((token) =>
        restoreProjectsFromDrive(token),
      );
      let restoredCount = 0;
      let keptLocalNewerCount = 0;
      for (const remoteDoc of remoteDocs) {
        const localDoc = await getDocument(remoteDoc.id);
        const remoteTs = new Date(remoteDoc.settings.updatedAt).getTime() || 0;
        const localTs = localDoc ? new Date(localDoc.settings.updatedAt).getTime() || 0 : -1;
        if (!localDoc || remoteTs > localTs) {
          await saveDocument(remoteDoc);
          restoredCount++;
        } else if (localTs > remoteTs) {
          keptLocalNewerCount++;
        }
      }
      await loadProjects();
      if (restoredCount > 0) {
        setSyncMessage(
          keptLocalNewerCount > 0
            ? `Berhasil memulihkan ${restoredCount} proyek dari Google Drive (${keptLocalNewerCount} proyek lokal yang lebih baru tetap dipertahankan).`
            : `Berhasil memulihkan ${restoredCount} proyek dari Google Drive.`,
        );
      } else if (keptLocalNewerCount > 0) {
        setSyncMessage(
          `${keptLocalNewerCount} proyek lokal lebih baru dari versi Google Drive sehingga tetap dipertahankan.`,
        );
      } else {
        setSyncMessage(`Semua ${remoteDocs.length} proyek lokal sudah versi terbaru.`);
      }
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : "Gagal memulihkan dari Google Drive.");
    } finally {
      setSyncBusy(false);
    }
  }

  const langToggleButton = (
    <button
      type="button"
      className="lang-toggle-btn"
      onClick={toggleLang}
      title={pick("Ganti ke Bahasa Inggris (EN)", "Switch to Indonesian (ID)")}
      aria-label={pick("Ganti Bahasa", "Switch Language")}
    >
      <Globe size={13} />
      <span>{lang.toUpperCase()}</span>
    </button>
  );

  const themeToggleButton = (
    <button
      type="button"
      className={`theme-toggle-btn ${appTheme === "light" ? "is-light" : ""}`}
      onClick={toggleTheme}
      title={appTheme === "dark" ? pick("Ganti ke Tema Terang", "Switch to Light Theme") : pick("Ganti ke Tema Gelap", "Switch to Dark Theme")}
      aria-label={pick("Ganti Tema Terang atau Gelap", "Toggle Light or Dark Theme")}
    >
      {appTheme === "dark" ? <Sun size={13} /> : <Moon size={13} />}
      <span>{appTheme === "dark" ? pick("Terang", "Light") : pick("Gelap", "Dark")}</span>
    </button>
  );

  const accountButton = (
    <button
      type="button"
      className={`avatar account-trigger ${googleSession ? "is-signed-in" : "is-cloud-pill"}`}
      title={
        googleSession
          ? `${googleSession.user.name} (${googleSession.user.email}) — Cloud Sync`
          : pick("Sinkronisasi Cloud (Google Drive)", "Cloud Sync (Google Drive)")
      }
      aria-label={pick("Akun Google dan Cloud Sync", "Google Account and Cloud Sync")}
      onClick={() => setActiveModal("account")}
    >
      {googleSession?.user.picture ? (
        <img
          src={googleSession.user.picture}
          alt={googleSession.user.name}
          className="avatar-photo"
          referrerPolicy="no-referrer"
        />
      ) : googleSession ? (
        googleSession.user.name.charAt(0).toUpperCase()
      ) : (
        <>
          <Cloud size={15} />
          <span className="account-trigger-label">{pick("Cloud", "Cloud")}</span>
        </>
      )}
    </button>
  );

  const mobileHeaderQuickActions = (
    <div className="mobile-header-actions">
      <button
        type="button"
        className="mobile-header-icon-btn"
        title={pick("Dukung & Donasi", "Support & Donate")}
        aria-label={pick("Dukung & Donasi", "Support & Donate")}
        onClick={() => setActiveModal("donate")}
      >
        <Coffee size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="mobile-header-icon-btn"
        title={pick("Bantuan & Panduan Cepat", "Help & Quick Guide")}
        aria-label={pick("Bantuan & Panduan Cepat", "Help & Quick Guide")}
        onClick={() => setActiveModal("help")}
      >
        <CircleHelp size={17} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="mobile-header-icon-btn"
        title={pick("Pengaturan", "Settings")}
        aria-label={pick("Pengaturan", "Settings")}
        onClick={() => setActiveModal("settings")}
      >
        <Settings size={17} aria-hidden="true" />
      </button>
    </div>
  );

  const studioModal = activeModal ? (
    <div
      className="studio-modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={() => { setActiveModal(null); setShowDonateQris(false); }}
    >
      <div className="studio-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="studio-modal-head">
          <h3>
            {activeModal === "donate"
              ? "Donate for Dev"
              : activeModal === "settings"
                ? pick("Pengaturan Studio", "Studio Settings")
                : activeModal === "account"
                  ? pick("Akun Google & Cloud Sync", "Google Account & Cloud Sync")
                  : pick("Panduan Cepat Nirmana Studio", "Nirmana Studio Quick Guide")}
          </h3>
          <button
            type="button"
            className="studio-modal-close"
            aria-label="Tutup"
            onClick={() => { setActiveModal(null); setShowDonateQris(false); }}
          >
            <X size={16} />
          </button>
        </div>

        {activeModal === "account" && (
          <div className="studio-modal-body">
            {googleSession ? (
              <>
                <div className="account-profile-row">
                  {googleSession.user.picture ? (
                    <img
                      src={googleSession.user.picture}
                      alt={googleSession.user.name}
                      className="account-profile-img"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="account-profile-fallback">
                      {googleSession.user.name.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="account-profile-info">
                    <strong>{googleSession.user.name}</strong>
                    <span>{googleSession.user.email}</span>
                  </div>
                </div>

                <p>
                  Proyek Anda dicadangkan ke folder <strong>Nirmana Studio Cloud</strong> di Google Drive pribadi Anda agar bisa dibuka di HP maupun laptop.
                </p>

                <div className="studio-modal-actions">
                  <button
                    type="button"
                    className="studio-modal-primary is-cloud"
                    disabled={syncBusy}
                    onClick={() => void handleCloudBackup()}
                  >
                    <Cloud size={16} />
                    {syncBusy ? "Menyinkronkan..." : "Backup Semua Proyek ke Drive"}
                  </button>
                  <button
                    type="button"
                    className="studio-modal-secondary"
                    disabled={syncBusy}
                    onClick={() => void handleCloudRestore()}
                  >
                    <Download size={15} /> Pulihkan Proyek dari Drive
                  </button>
                  <button
                    type="button"
                    className="studio-modal-secondary is-danger"
                    disabled={syncBusy}
                    onClick={handleGoogleLogout}
                  >
                    <LogOut size={15} /> Keluar Akun Google
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="account-guest-banner">
                  <Cloud size={19} />
                  <span>Guest Mode aktif — Login Google opsional untuk backup lintas perangkat</span>
                </div>
                <p>
                  Masuk dengan Google untuk mencadangkan dan memulihkan seluruh proyek Nirmana langsung ke <strong>Google Drive pribadi Anda</strong> (gratis, tanpa server pihak ketiga).
                </p>

                {SUPPORT_CONFIG.googleClientId ? (
                  <button
                    type="button"
                    className="studio-modal-primary is-cloud"
                    disabled={authBusy}
                    onClick={() => void handleGoogleLogin()}
                  >
                    <LogIn size={16} />
                    {authBusy ? "Menghubungkan Google..." : "Masuk dengan Google"}
                  </button>
                ) : (
                  <div className="account-setup-note">
                    <strong>Client ID Google belum dipasang.</strong>
                    <span>
                      Tambahkan <code>VITE_GOOGLE_CLIENT_ID</code> di Cloudflare Pages (lihat panduan di <code>GOOGLE_LOGIN_SETUP.md</code>) untuk mengaktifkan tombol Login Google.
                    </span>
                  </div>
                )}
              </>
            )}

            {syncMessage && <div className="sync-status-note">{syncMessage}</div>}
          </div>
        )}

        {activeModal === "donate" && (
          <div className="studio-modal-body">
            <div className="donate-hero-badge">
              <Coffee size={20} />
              <span>Traktir kopi untuk pengembangan fitur berikutnya</span>
            </div>
            <p>
              Nirmana Studio gratis dipakai langsung di browser tanpa instalasi. Dukungan Anda membantu biaya server, domain <strong>{SUPPORT_CONFIG.appDomain}</strong>, serta pengembangan fitur Cloud Sync &amp; AI bersama ekosistem <strong>{SUPPORT_CONFIG.ecosystemName}</strong>.
            </p>
            <div className="studio-modal-actions">
              <button
                type="button"
                className="studio-modal-primary"
                onClick={() => setShowDonateQris((v) => !v)}
              >
                <Coffee size={16} /> {showDonateQris ? "Sembunyikan QRIS" : "Dukung via QRIS (GoPay / Bank / E-Wallet)"}
              </button>
              {showDonateQris && (
                <div className="donate-qris-card">
                  <img
                    src={SUPPORT_CONFIG.qrisImageUrl}
                    alt={`QRIS ${SUPPORT_CONFIG.qrisDisplayName}`}
                    className="donate-qris-img"
                  />
                  <div className="donate-qris-caption">
                    <strong>QRIS {SUPPORT_CONFIG.qrisDisplayName}</strong>
                    <span>
                      Scan via GoPay, BCA, Mandiri, BNI, BRI, DANA, OVO, atau e-wallet lainnya.
                      {" "}Atas nama terdaftar sementara: <em>{SUPPORT_CONFIG.qrisRegisteredName}</em>.
                    </span>
                  </div>
                  <a
                    href={SUPPORT_CONFIG.qrisImageUrl}
                    download="QRIS-Nirmana-Studio.png"
                    className="studio-modal-secondary"
                  >
                    <Download size={15} /> Simpan Gambar QRIS
                  </a>
                </div>
              )}
              <a
                href={SUPPORT_CONFIG.donateUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="studio-modal-secondary"
              >
                <Coffee size={15} /> Dukung via {SUPPORT_CONFIG.donatePlatformLabel} <ExternalLink size={14} />
              </a>
              <a
                href={SUPPORT_CONFIG.paypalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="studio-modal-secondary"
              >
                Dukung via PayPal.Me <ExternalLink size={14} />
              </a>
              <a
                href={SUPPORT_CONFIG.ecosystemUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="studio-modal-secondary"
              >
                Kunjungi {SUPPORT_CONFIG.ecosystemName}
              </a>
            </div>
          </div>
        )}

        {activeModal === "settings" && (
          <div className="studio-modal-body">
            <div className="settings-row">
              <div>
                <strong>{pick("Tema Antarmuka", "Interface Theme")}</strong>
                <span>{pick("Pilih tampilan gelap atau terang lembut (Neumorphic Embossed).", "Choose dark mode or soft light Neumorphic Embossed mode.")}</span>
              </div>
              <div className="settings-segmented">
                <button
                  type="button"
                  className={appTheme === "dark" ? "active" : ""}
                  onClick={() => setAppTheme("dark")}
                >
                  {pick("Gelap", "Dark")}
                </button>
                <button
                  type="button"
                  className={appTheme === "light" ? "active" : ""}
                  onClick={() => setAppTheme("light")}
                >
                  {pick("Terang", "Light")}
                </button>
              </div>
            </div>
            <div className="settings-row">
              <div>
                <strong>{pick("Bahasa Antarmuka", "Interface Language")}</strong>
                <span>{pick("Otomatis mengikuti bahasa browser, bisa diubah kapan saja.", "Auto-detects your browser language; switch anytime.")}</span>
              </div>
              <div className="settings-segmented">
                <button
                  type="button"
                  className={lang === "id" ? "active" : ""}
                  onClick={() => setLang("id")}
                >
                  ID
                </button>
                <button
                  type="button"
                  className={lang === "en" ? "active" : ""}
                  onClick={() => setLang("en")}
                >
                  EN
                </button>
              </div>
            </div>

            <div className="settings-row">
              <div>
                <strong>{pick("Meja Kerja Kanvas Default", "Default Canvas Backdrop")}</strong>
                <span>{pick("Pilih latar di luar kertas saat membuka Workspace.", "Choose the desk backdrop around the canvas.")}</span>
              </div>
              <div className="settings-segmented">
                <button
                  type="button"
                  className={defaultBackdrop === "dark" ? "active" : ""}
                  onClick={() => handleChangeDefaultBackdrop("dark")}
                >
                  Dark
                </button>
                <button
                  type="button"
                  className={defaultBackdrop === "light" ? "active" : ""}
                  onClick={() => handleChangeDefaultBackdrop("light")}
                >
                  Light
                </button>
              </div>
            </div>

            <div className="settings-row">
              <div>
                <strong>{pick("Penyimpanan Lokal", "Local Storage")}</strong>
                <span>{pick(`${projects.length} proyek tersimpan aman di IndexedDB perangkat ini.`, `${projects.length} projects saved locally in IndexedDB on this device.`)}</span>
              </div>
              <button
                type="button"
                className="studio-modal-secondary"
                onClick={() => {
                  setActiveModal(null);
                  setPage("projects");
                }}
              >
                {pick("Kelola Proyek", "Manage Projects")}
              </button>
            </div>

            <div className="settings-meta">
              Nirmana Studio v38 · {SUPPORT_CONFIG.appDomain} · {pick("Ekosistem", "Ecosystem")} {SUPPORT_CONFIG.ecosystemName}
            </div>
          </div>
        )}

        {activeModal === "help" && (() => {
          const nodes = HELP_TREE_DATA[helpTreeTab];
          const activeNode = nodes.find((n) => n.id === helpNodeId) ?? nodes[0];
          const activeSub = activeNode.subs.find((s) => s.id === helpSubId) ?? activeNode.subs[0];

          return (
            <div className="studio-modal-body help-tree-modal">
              <div className="help-tree-tabs">
                <button
                  type="button"
                  className={`help-tree-tab ${helpTreeTab === "menu" ? "active" : ""}`}
                  onClick={() => {
                    setHelpTreeTab("menu");
                    setHelpNodeId(HELP_TREE_DATA.menu[0].id);
                    setHelpSubId(HELP_TREE_DATA.menu[0].subs[0].id);
                  }}
                >
                  {pick("Menu Tree (8 Panel)", "Menu Tree (8 Panels)")}
                </button>
                <button
                  type="button"
                  className={`help-tree-tab ${helpTreeTab === "tools" ? "active" : ""}`}
                  onClick={() => {
                    setHelpTreeTab("tools");
                    setHelpNodeId(HELP_TREE_DATA.tools[0].id);
                    setHelpSubId(HELP_TREE_DATA.tools[0].subs[0].id);
                  }}
                >
                  {pick("Tools Tree (12 Alat)", "Tools Tree (12 Tools)")}
                </button>
              </div>

              <div className="help-tree-section">
                <span className="help-tree-label">
                  {helpTreeTab === "menu"
                    ? pick("1. Pilih Menu Utama:", "1. Select Main Menu:")
                    : pick("1. Pilih Alat (Tool):", "1. Select Tool:")}
                </span>
                <div className="help-tree-nodes">
                  {nodes.map((node) => (
                    <button
                      key={node.id}
                      type="button"
                      className={`help-tree-node ${helpTreeTab === "tools" ? "is-tool" : "is-menu"} ${activeNode.id === node.id ? "active" : ""}`}
                      onClick={() => {
                        setHelpNodeId(node.id);
                        setHelpSubId(node.subs[0].id);
                      }}
                    >
                      {pick(node.labelId, node.labelEn)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="help-tree-branch">
                <span className="help-tree-label">
                  {pick(`2. Menu di dalam "${activeNode.labelId}":`, `2. Inside "${activeNode.labelEn}":`)}
                </span>
                <p className="help-tree-parent-desc">{pick(activeNode.descId, activeNode.descEn)}</p>
                <div className="help-tree-subs">
                  {activeNode.subs.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      className={`help-tree-sub ${activeSub.id === sub.id ? "active" : ""}`}
                      onClick={() => setHelpSubId(sub.id)}
                    >
                      {pick(sub.labelId, sub.labelEn)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="help-tree-detail">
                <strong>{pick(activeSub.labelId, activeSub.labelEn)}</strong>
                <p>{pick(activeSub.descId, activeSub.descEn)}</p>
              </div>

              <div className="help-quick-gestures">
                <span><strong>{pick("Gestur 2 Jari:", "2-Finger Gesture:")}</strong> {pick("Cubit untuk zoom, geser 2 jari untuk pindah area kanvas.", "Pinch to zoom, 2-finger drag to pan anytime.")}</span>
                <small style={{ display: "block", marginTop: 4, opacity: 0.85 }}>
                  {pick("Info tree ini juga menjadi referensi cepat saat menekan & menahan menu/alat.", "This tree also serves as the quick reference for press-and-hold menu/tool tooltips.")}
                </small>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  ) : null;

  const splashFallback = (
    <div className="ns-splash" aria-label="Loading Nirmana Studio">
      <div className="ns-splash-mark" aria-hidden="true">
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
          <rect x="2" y="2" width="11" height="11" rx="2.5" fill="#f3f4f6" />
          <rect x="15" y="2" width="11" height="11" rx="2.5" stroke="#38bdf8" strokeWidth="2" />
          <rect x="2" y="15" width="11" height="11" rx="2.5" stroke="#a78bfa" strokeWidth="2" />
          <rect x="15" y="15" width="11" height="11" rx="2.5" fill="#f3f4f6" fillOpacity="0.88" />
        </svg>
      </div>
      <div className="ns-splash-title">Nirmana Studio</div>
      <div className="ns-splash-sub">Vector &amp; Op-Art Engine</div>
      <div className="ns-splash-bar" />
    </div>
  );

  if (page === "new-document") {
    return (
      <Suspense fallback={splashFallback}>
        <NewDocument
          defaultName={formatNirmanaTimestampName()}
          onBack={() => setPage(newDocumentBackPage)}
          onCreate={handleCreate}
        />
      </Suspense>
    );
  }

  if (page === "workspace" && document) {
    return (
      <Suspense fallback={splashFallback}>
        <Workspace document={document} onBack={() => setPage(returnPage)} />
      </Suspense>
    );
  }


  if (page === "projects") {
    return (
      <main className="app-shell">
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-mark">N</div>
            <div><strong>nirmana</strong><span>studio belajar</span></div>
          </div>
          <div className="nav-label">WORKSPACE</div>
          <nav>
            {menu.map(({ label, shortLabel, icon: Icon }, index) => (
            <button
              className={`nav-item ${index === 1 ? "active" : ""}`}
              key={label}
              title={label}
              aria-label={label}
              onClick={() => setPage(index === 0 ? "home" : index === 1 ? "projects" : index === 2 ? "learn" : "inspiration")}
            >
              <Icon size={18} aria-hidden="true" />
              <span className="nav-label-full">{label}</span>
              <span className="nav-label-short">{shortLabel}</span>
            </button>
          ))}
          </nav>
          <div className="sidebar-bottom">
            <button
              type="button"
              className="nav-item nav-donate"
              title={pick("Donate for Dev — Dukung pengembangan Nirmana Studio", "Donate for Dev — Support Nirmana Studio")}
              aria-label={pick("Donate for Dev — Dukung pengembangan Nirmana Studio", "Donate for Dev — Support Nirmana Studio")}
              onClick={() => setActiveModal("donate")}
            >
              <Coffee size={18} /><span>Donate for Dev</span>
            </button>
            <button
              type="button"
              className="nav-item"
              title={pick("Pengaturan", "Settings")}
              aria-label={pick("Pengaturan", "Settings")}
              onClick={() => setActiveModal("settings")}
            >
              <Settings size={18} /><span>{pick("Pengaturan", "Settings")}</span>
            </button>
            <button
              type="button"
              className="nav-item nav-help-mobile"
              title={pick("Bantuan & Panduan Cepat", "Help & Quick Guide")}
              aria-label={pick("Bantuan & Panduan Cepat", "Help & Quick Guide")}
              onClick={() => setActiveModal("help")}
            >
              <CircleHelp size={18} /><span>{pick("Bantuan", "Help")}</span>
            </button>
            <div
              className="help-card is-clickable"
              role="button"
              tabIndex={0}
              title={pick("Bantuan & Panduan Cepat", "Help & Quick Guide")}
              aria-label={pick("Bantuan & Panduan Cepat", "Help & Quick Guide")}
              onClick={() => setActiveModal("help")}
              onKeyDown={(e) => e.key === "Enter" && setActiveModal("help")}
            >
              <CircleHelp size={20} />
              <strong>{pick("Butuh bantuan?", "Need help?")}</strong>
              <p>{pick("Panduan cepat gestur, Auto Grid, Mirror & Export.", "Quick guide for gestures, Auto Grid, Mirror & Export.")}</p>
            </div>
            <div className="version">NIRMANA STUDIO · v46.62{wasmReady || isWasmEngineActive() ? " · WASM" : ""}</div>
          </div>
        </aside>

        <section className="main-area">
          <header className="topbar">
            <div className="breadcrumb">Workspace <span>/</span> {pick("Proyek Saya", "My Projects")}</div>
            <div className="top-actions">
              <span className="status"><i /> {pick("Ruang lokal", "Local workspace")}</span>
              {mobileHeaderQuickActions}
              {themeToggleButton}
              {langToggleButton}
              {accountButton}
            </div>
          </header>

          <div className="content projects-content">
            <div className="projects-heading">
              <div>
                <span className="eyebrow">YOUR CREATIVE LIBRARY</span>
                <h1>{pick(<>Proyek <em>saya.</em></>, <>My <em>Projects.</em></>)}</h1>
                <p>{pick("Semua dokumen tersimpan di perangkat ini. Unduh .nirmana untuk cadangan proyek dan buka lagi lewat menu Import.", "All documents saved locally on this device. Download .nirmana to back up a project and reopen it via Import.")}</p>
              </div>
              <div className="projects-actions">
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".nirmana,.svg,application/zip,image/svg+xml"
                  hidden
                  onChange={event => {
                    const file = event.target.files?.[0];
                    if (file) void handleImportFile(file);
                  }}
                />
                <button
                  className="project-refresh"
                  onClick={() => void loadProjects()}
                  disabled={projectsLoading || importing}
                >
                  <RefreshCw size={16} /> Refresh
                </button>
                <button
                  className="project-import"
                  onClick={() => importInputRef.current?.click()}
                  disabled={importing}
                >
                  <Upload size={16} /> {importing ? "Mengimpor..." : "Import"}
                </button>
                <button className="primary-button" onClick={() => startNewDocument("projects")}>
                  <Plus size={18} /> {pick("Proyek baru", "New Project")}
                </button>
              </div>
            </div>

            {projectsLoading ? (
              <div className="projects-message">Memuat dokumen...</div>
            ) : projectsError ? (
              <div className="projects-message">
                {projectsError}
                <button className="project-retry" onClick={() => void loadProjects()}>Coba lagi</button>
              </div>
            ) : projects.length === 0 ? (
              <div className="projects-empty">
                <FolderOpen size={34} />
                <h2>{pick("Belum ada proyek", "No projects yet")}</h2>
                <p>{pick("Dokumen yang kamu buat dan simpan akan muncul di sini.", "Documents you create and save will appear here.")}</p>
                <button className="primary-button" onClick={() => startNewDocument("projects")}>
                  <Plus size={18} /> {pick("Buat proyek pertama", "Create first project")}
                </button>
              </div>
            ) : (
              <>
                <div className="projects-count">{projects.length} {pick("dokumen tersimpan", "saved documents")}</div>
                <div className="projects-grid">
                  {projects.map((project) => (
                    <article className="project-card" key={project.id}>
                      <div className="project-card-preview">
                        <ProjectThumbnail project={project} />
                        <span>{project.settings.paperSize}</span>
                      </div>
                      <div className="project-card-body">
                        <h3>{getDisplayProjectName(project)}</h3>
                        <p>{project.settings.width} × {project.settings.height} mm · {project.objects.length} objek</p>
                        <span className="project-date">
                          Diperbarui {new Date(project.settings.updatedAt).toLocaleString("id-ID")}
                        </span>
                        <div className="project-card-actions">
                          <button onClick={() => handleOpenProject(project)}>{pick("Buka proyek", "Open project")}</button>
                          <button
                            className="project-export"
                            title={pick("Unduh cadangan .nirmana (buka lagi di menu Import)", "Download .nirmana backup (reopen via Import)")}
                            aria-label={`Export ${project.settings.name} (.nirmana)`}
                            onClick={() => void handleExportProject(project)}
                          >
                            <Download size={14} />
                            <span>.nirmana</span>
                          </button>
                          <button
                            className="project-delete"
                            title="Hapus proyek"
                            aria-label={`Hapus ${project.settings.name}`}
                            onClick={() => void handleDeleteProject(project.id, project.settings.name)}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                        <p className="project-export-hint">
                          {pick(
                            "Unduh .nirmana untuk cadangan proyek · buka lagi di menu Import (Proyek Saya).",
                            "Download .nirmana for project backup · reopen via Import (My Projects)."
                          )}
                        </p>
                      </div>
                    </article>
                  ))}
                </div>
              </>
            )}
          </div>
        </section>
        {studioModal}
      </main>
    );
  }

  if (page === "learn" || page === "inspiration") {
    const activeIndex = page === "learn" ? 2 : 3;
    const crumbLabel = page === "learn" ? pick("Belajar Nirmana", "Learn Nirmana") : pick("Galeri & Inspirasi", "Gallery & Ideas");

    return (
      <main className="app-shell">
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-mark">N</div>
            <div><strong>nirmana</strong><span>studio belajar</span></div>
          </div>

          <div className="nav-label">WORKSPACE</div>
          <nav>
            {menu.map(({ label, shortLabel, icon: Icon }, index) => (
            <button
              className={`nav-item ${index === activeIndex ? "active" : ""}`}
              key={label}
              title={label}
              aria-label={label}
              onClick={() =>
                  setPage(
                    index === 0
                      ? "home"
                      : index === 1
                        ? "projects"
                        : index === 2
                          ? "learn"
                          : "inspiration",
                  )
                }
            >
              <Icon size={18} aria-hidden="true" />
              <span className="nav-label-full">{label}</span>
              <span className="nav-label-short">{shortLabel}</span>
            </button>
          ))}
          </nav>

          <div className="sidebar-bottom">
            <button
              type="button"
              className="nav-item nav-donate"
              title={pick("Donate for Dev — Dukung pengembangan Nirmana Studio", "Donate for Dev — Support Nirmana Studio")}
              aria-label={pick("Donate for Dev — Dukung pengembangan Nirmana Studio", "Donate for Dev — Support Nirmana Studio")}
              onClick={() => setActiveModal("donate")}
            >
              <Coffee size={18} /><span>Donate for Dev</span>
            </button>
            <button
              type="button"
              className="nav-item"
              title={pick("Pengaturan", "Settings")}
              aria-label={pick("Pengaturan", "Settings")}
              onClick={() => setActiveModal("settings")}
            >
              <Settings size={18} /><span>{pick("Pengaturan", "Settings")}</span>
            </button>
            <button
              type="button"
              className="nav-item nav-help-mobile"
              title={pick("Bantuan & Panduan Cepat", "Help & Quick Guide")}
              aria-label={pick("Bantuan & Panduan Cepat", "Help & Quick Guide")}
              onClick={() => setActiveModal("help")}
            >
              <CircleHelp size={18} /><span>{pick("Bantuan", "Help")}</span>
            </button>
            <div
              className="help-card is-clickable"
              role="button"
              tabIndex={0}
              title={pick("Bantuan & Panduan Cepat", "Help & Quick Guide")}
              aria-label={pick("Bantuan & Panduan Cepat", "Help & Quick Guide")}
              onClick={() => setActiveModal("help")}
              onKeyDown={(e) => e.key === "Enter" && setActiveModal("help")}
            >
              <CircleHelp size={20} />
              <strong>{pick("Butuh bantuan?", "Need help?")}</strong>
              <p>{pick("Panduan cepat gestur, Auto Grid, Mirror & Export.", "Quick guide for gestures, Auto Grid, Mirror & Export.")}</p>
            </div>
            <div className="version">NIRMANA STUDIO · v46.62{wasmReady || isWasmEngineActive() ? " · WASM" : ""}</div>
          </div>
        </aside>

        <section className="main-area">
          <header className="topbar">
            <div className="breadcrumb">Workspace <span>/</span> {crumbLabel}</div>
            <div className="top-actions">
              <span className="status"><i /> {pick("Ruang lokal", "Local workspace")}</span>
              {mobileHeaderQuickActions}
              {themeToggleButton}
              {langToggleButton}
              {accountButton}
            </div>
          </header>

          <Suspense fallback={splashFallback}>
            {page === "learn" ? (
              <LearnNirmana
                onStartPractice={(title) =>
                  void handleQuickStart("A4", "portrait", title)
                }
              />
            ) : (
              <InspirationGallery
                projects={projects}
                onUseIdea={(paper, orientation, title) =>
                  void handleQuickStart(paper, orientation, title)
                }
              />
            )}
          </Suspense>
        </section>
        {studioModal}
      </main>
    );
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">N</div>
          <div><strong>nirmana</strong><span>studio belajar</span></div>
        </div>

        <div className="nav-label">WORKSPACE</div>
        <nav>
          {menu.map(({ label, shortLabel, icon: Icon }, index) => (
            <button
              className={`nav-item ${index === 0 ? "active" : ""}`}
              key={label}
              title={label}
              aria-label={label}
              onClick={() => setPage(index === 0 ? "home" : index === 1 ? "projects" : index === 2 ? "learn" : "inspiration")}
            >
              <Icon size={18} aria-hidden="true" />
              <span className="nav-label-full">{label}</span>
              <span className="nav-label-short">{shortLabel}</span>
            </button>
          ))}
        </nav>

          <div className="sidebar-bottom">
            <button
              type="button"
              className="nav-item nav-donate"
              title={pick("Donate for Dev — Dukung pengembangan Nirmana Studio", "Donate for Dev — Support Nirmana Studio")}
              aria-label={pick("Donate for Dev — Dukung pengembangan Nirmana Studio", "Donate for Dev — Support Nirmana Studio")}
              onClick={() => setActiveModal("donate")}
            >
              <Coffee size={18} /><span>Donate for Dev</span>
            </button>
            <button
              type="button"
              className="nav-item"
              title={pick("Pengaturan", "Settings")}
              aria-label={pick("Pengaturan", "Settings")}
              onClick={() => setActiveModal("settings")}
            >
              <Settings size={18} /><span>{pick("Pengaturan", "Settings")}</span>
            </button>
            <button
              type="button"
              className="nav-item nav-help-mobile"
              title={pick("Bantuan & Panduan Cepat", "Help & Quick Guide")}
              aria-label={pick("Bantuan & Panduan Cepat", "Help & Quick Guide")}
              onClick={() => setActiveModal("help")}
            >
              <CircleHelp size={18} /><span>{pick("Bantuan", "Help")}</span>
            </button>
            <div
              className="help-card is-clickable"
              role="button"
              tabIndex={0}
              title={pick("Bantuan & Panduan Cepat", "Help & Quick Guide")}
              aria-label={pick("Bantuan & Panduan Cepat", "Help & Quick Guide")}
              onClick={() => setActiveModal("help")}
              onKeyDown={(e) => e.key === "Enter" && setActiveModal("help")}
            >
              <CircleHelp size={20} />
              <strong>{pick("Butuh bantuan?", "Need help?")}</strong>
              <p>{pick("Panduan cepat gestur, Auto Grid, Mirror & Export.", "Quick guide for gestures, Auto Grid, Mirror & Export.")}</p>
            </div>
            <div className="version">NIRMANA STUDIO · v46.62{wasmReady || isWasmEngineActive() ? " · WASM" : ""}</div>
          </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> {pick("Beranda", "Home")}</div>
          <div className="top-actions">
            <span className="status"><i /> {pick("Ruang lokal", "Local workspace")}</span>
            {mobileHeaderQuickActions}
            {themeToggleButton}
              {langToggleButton}
            {accountButton}
          </div>
        </header>

        <div className="content pro-home-content">
          <section className="pro-hero-card">
            <div className="pro-hero-glow" aria-hidden="true" />
            <div className="pro-hero-copy">
              <div className="pro-hero-badge">
                <span className="pro-live-dot" />
                <Sparkles size={12} />
                <span>NIRMANA STUDIO · OP-ART ENGINE</span>
              </div>
              <h1 className="pro-hero-title">
                {pick(
                  <>Ruang presisi untuk<br /><em>berkarya Nirmana.</em></>,
                  <>Precision studio for<br /><em>Nirmana &amp; Op-Art.</em></>,
                )}
              </h1>
              <p className="pro-hero-desc">
                {pick(
                  "Bangun komposisi titik, garis, bidang, Auto Grid, palet 11 turunan warna, hingga efek shadow 3D & ilusi optik langsung di browser.",
                  "Create geometric point, line, and plane compositions with Auto Grid, 11-step color harmony palettes, 3D shadows, and optical illusions right in your browser.",
                )}
              </p>
              <div className="pro-hero-actions">
                <button className="primary-button pro-cta-primary" onMouseEnter={prefetchNewDocumentChunk} onTouchStart={prefetchNewDocumentChunk} onClick={() => startNewDocument("home")}>
                  <Plus size={18} aria-hidden="true" /> <span>{pick("Kanvas Baru", "New Canvas")}</span> <ArrowUpRight size={16} className="pro-cta-arrow" aria-hidden="true" />
                </button>
                <button className="pro-cta-secondary" onClick={() => setPage("projects")}>
                  <FolderOpen size={16} aria-hidden="true" /> <span>{pick("Proyek Saya", "My Projects")}</span>
                  {projects.length > 0 && <span className="pro-count-pill">{projects.length}</span>}
                </button>
              </div>
            </div>

            <div className="pro-hero-showcase" aria-label="Komposisi Geometris Nirmana Studio">
              <div className="studio-hero-artwork">
                <svg viewBox="0 0 360 240" className="studio-hero-svg" role="img" aria-label="Komposisi Nirmana Geometris">
                  <defs>
                    <pattern id="hero-micro-grid" width="18" height="18" patternUnits="userSpaceOnUse">
                      <path d="M 18 0 L 0 0 0 18" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="0.7" />
                    </pattern>
                    <linearGradient id="hero-grad-coral" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#ff6b4a" />
                      <stop offset="100%" stopColor="#e53935" />
                    </linearGradient>
                    <linearGradient id="hero-grad-cobalt" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#3b82f6" />
                      <stop offset="100%" stopColor="#1d4ed8" />
                    </linearGradient>
                    <linearGradient id="hero-grad-amber" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#fbbf24" />
                      <stop offset="100%" stopColor="#f59e0b" />
                    </linearGradient>
                    <linearGradient id="hero-grad-emerald" x1="0%" y1="100%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#10b981" />
                      <stop offset="100%" stopColor="#8bbd45" />
                    </linearGradient>
                  </defs>
                  <rect width="360" height="240" fill="#181a1f" />
                  <rect width="360" height="240" fill="url(#hero-micro-grid)" />
                  {/* Concentric Bauhaus / Nirmana Radial Composition */}
                  <g className="hero-ring-outer">
                    <circle cx="132" cy="120" r="88" fill="url(#hero-grad-cobalt)" opacity="0.92" />
                    <path d="M 132 32 A 88 88 0 0 1 220 120 L 132 120 Z" fill="url(#hero-grad-amber)" />
                    <path d="M 132 120 L 220 120 A 88 88 0 0 1 132 208 Z" fill="url(#hero-grad-coral)" />
                  </g>
                  <circle cx="132" cy="120" r="56" fill="#181a1f" />
                  <g className="hero-ring-inner">
                    <circle cx="132" cy="120" r="42" fill="url(#hero-grad-emerald)" />
                    <path d="M 132 78 A 42 42 0 0 0 90 120 L 132 120 Z" fill="#f4f5f7" />
                  </g>
                  <circle cx="132" cy="120" r="16" fill="#181a1f" />
                  {/* Overlapping Geometric Grid & Op-Art Accents */}
                  <rect x="216" y="34" width="108" height="108" fill="url(#hero-grad-coral)" opacity="0.92" />
                  <rect x="216" y="34" width="54" height="54" fill="url(#hero-grad-amber)" />
                  <rect x="270" y="88" width="54" height="54" fill="url(#hero-grad-cobalt)" />
                  <polygon points="216,208 270,142 324,208" fill="url(#hero-grad-emerald)" />
                  <circle cx="270" cy="88" r="7" fill="#ffffff" />
                  <path d="M 216 88 L 324 88 M 270 34 L 270 142" stroke="#181a1f" strokeWidth="2" />
                  <line className="hero-guide-line" x1="32" y1="208" x2="328" y2="32" stroke="rgba(255,255,255,0.45)" strokeWidth="1.2" strokeDasharray="4 4" />
                  {/* Illusion 4-point star accents */}
                  <path className="hero-sparkle" d="M 60 44 Q 63 51 70 54 Q 63 57 60 64 Q 57 57 50 54 Q 57 51 60 44 Z" fill="#fbbf24" />
                  <path className="hero-sparkle" d="M 304 170 Q 307 177 314 180 Q 307 183 304 190 Q 301 183 294 180 Q 301 177 304 170 Z" fill="#ffffff" />
                </svg>
              </div>
              <div className="pro-showcase-bar">
                <div className="pro-showcase-head">
                  <span className="studio-art-tag-inline">COMPOSITION STUDY · NIRMANA</span>
                  <span className="pro-showcase-meta">11-STEP HARMONY</span>
                </div>
                <div className="pro-swatch-strip is-spectrum" aria-hidden="true">
                  {["#ef4444","#f97316","#f59e0b","#eab308","#8bbd45","#10b981","#06b6d4","#3b82f6","#6366f1","#8b5cf6","#ec4899"].map((c) => (
                    <span key={c} style={{ background: c }} />
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="section-heading pro-section-head">
            <div>
              <span className="eyebrow">QUICK START</span>
              <h2>{pick("Mulai Cepat", "Quick Start")}</h2>
            </div>
            <span className="muted">{pick("1 klik langsung masuk kanvas", "1 click straight to canvas")}</span>
          </section>

          <section className="pro-quickstart-grid">
            <button
              type="button"
              className="pro-qs-card"
              onMouseEnter={prefetchWorkspaceChunk}
              onTouchStart={prefetchWorkspaceChunk}
              onClick={() => void handleQuickStart("A4", "portrait", "Nirmana A4 Portrait")}
            >
              <div className="pro-qs-thumb is-portrait" />
              <div className="pro-qs-info">
                <strong>A4 Portrait</strong>
                <span>210 × 297 mm · {pick("Standar Dwimatra", "2D Composition Standard")}</span>
              </div>
              <ArrowUpRight size={15} className="pro-qs-arrow" />
            </button>

            <button
              type="button"
              className="pro-qs-card"
              onMouseEnter={prefetchWorkspaceChunk}
              onTouchStart={prefetchWorkspaceChunk}
              onClick={() => void handleQuickStart("A4", "landscape", "Nirmana A4 Landscape")}
            >
              <div className="pro-qs-thumb is-landscape" />
              <div className="pro-qs-info">
                <strong>A4 Landscape</strong>
                <span>297 × 210 mm · {pick("Komposisi Lebar", "Wide Composition")}</span>
              </div>
              <ArrowUpRight size={15} className="pro-qs-arrow" />
            </button>

            <button
              type="button"
              className="pro-qs-card"
              onMouseEnter={prefetchWorkspaceChunk}
              onTouchStart={prefetchWorkspaceChunk}
              onClick={() => void handleQuickStart("A3", "portrait", "Nirmana A3 Studio")}
            >
              <div className="pro-qs-thumb is-a3" />
              <div className="pro-qs-info">
                <strong>A3 Studio</strong>
                <span>297 × 420 mm · {pick("Kanvas Besar", "Large Canvas")}</span>
              </div>
              <ArrowUpRight size={15} className="pro-qs-arrow" />
            </button>

            <button
              type="button"
              className="pro-qs-card is-accent"
              onMouseEnter={prefetchNewDocumentChunk}
              onTouchStart={prefetchNewDocumentChunk}
              onClick={() => startNewDocument("home")}
            >
              <div className="pro-qs-thumb is-custom"><Plus size={18} /></div>
              <div className="pro-qs-info">
                <strong>{pick("Ukuran Custom", "Custom Size")}</strong>
                <span>{pick("Atur lebar & tinggi bebas (mm)", "Set custom width & height (mm)")}</span>
              </div>
              <ArrowUpRight size={15} className="pro-qs-arrow" />
            </button>
          </section>

          {projects.length > 0 && (
            <>
              <section className="section-heading pro-section-head">
                <div>
                  <span className="eyebrow">RECENT WORKS</span>
                  <h2>{pick("Lanjutkan Karya Terbaru", "Continue Recent Works")}</h2>
                </div>
                <button type="button" className="pro-link-btn" onClick={() => setPage("projects")}>
                  {pick("Lihat semua", "View all")} ({projects.length}) <MoveRight size={15} />
                </button>
              </section>

              <section className="pro-recent-grid">
                {projects.slice(0, 4).map((project) => (
                  <article
                    className="pro-recent-card"
                    key={project.id}
                    onMouseEnter={prefetchWorkspaceChunk}
                    onTouchStart={prefetchWorkspaceChunk}
                    onClick={() => handleOpenProject(project)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === "Enter" && handleOpenProject(project)}
                  >
                    <div className="pro-recent-preview">
                      <ProjectThumbnail project={project} />
                      <span className="pro-recent-badge">{project.settings.paperSize}</span>
                    </div>
                    <div className="pro-recent-meta">
                      <strong>{getDisplayProjectName(project)}</strong>
                      <span>
                        {project.settings.width}×{project.settings.height} mm · {project.objects.length} {pick("objek", "objects")}
                      </span>
                    </div>
                  </article>
                ))}
              </section>
            </>
          )}

          <section className="section-heading pro-section-head">
            <div>
              <span className="eyebrow">STUDIO CAPABILITIES</span>
              <h2>{pick("Alat Desain Lengkap", "Complete Vector Toolkit")}</h2>
            </div>
            <span className="muted">{pick("Siap pakai tanpa instalasi", "Ready in browser, zero install")}</span>
          </section>

          <section className="pro-features-bento">
            <div className="pro-feature-tile">
              <span className="pro-feature-tag">01 · COLOR</span>
              <h3>{pick("Palet 11 Turunan", "11-Step Color Palette")}</h3>
              <p>{pick("Mode Monochrome & Warna dengan gradasi tint–shade presisi untuk harmoni Nirmana.", "Monochrome & Color modes with precise tint-to-shade gradations for balanced harmony.")}</p>
            </div>
            <div className="pro-feature-tile">
              <span className="pro-feature-tag">02 · GEOMETRY</span>
              <h3>{pick("Auto Grid & Fill Irisan", "Auto Grid & Region Fill")}</h3>
              <p>{pick("Buat grid 5–300 mm otomatis dan warnai tiap ruang irisan dengan anti-celah halus.", "Generate 5–300 mm fillable grids and color enclosed intersections with micro-gap healing.")}</p>
            </div>
            <div className="pro-feature-tile">
              <span className="pro-feature-tag">03 · OP-ART</span>
              <h3>{pick("Shadow 3D & Titik Ilusi", "3D Shadow & Illusion Points")}</h3>
              <p>{pick("Kuas airbrush berbayang lembut dan 5 model titik (termasuk bintang 4 ilusi optik).", "Soft airbrush 3D shadow strokes and 5 geometric point styles including 4-point optical stars.")}</p>
            </div>
            <div className="pro-feature-tile">
              <span className="pro-feature-tag">04 · EXPORT</span>
              <h3>PNG 300 DPI, PDF &amp; SVG</h3>
              <p>{pick("Unduh karya bersih tanpa garis panduan, siap cetak atau simpan ulang sebagai .nirmana.", "Export clean print-ready artwork without guide lines, or save editable .nirmana project files.")}</p>
            </div>
          </section>

          <section className="pro-visitor-widget" aria-label={pick("Statistik Pengunjung Langsung", "Live Visitor Statistics")}>
            <div className="pro-visitor-top">
              <div className="pro-visitor-live-stats">
                <span className="pro-visitor-live-pill">
                  <span className="pro-visitor-pulse-dot" aria-hidden="true" />
                  <strong>{presence.onlineCount.toLocaleString()}</strong> {pick("Online", "Online")}
                </span>
                <span className="pro-visitor-stat-chip">
                  <strong>{presence.todayVisits.toLocaleString()}</strong> {pick("Hari Ini", "Today")}
                </span>
                <span className="pro-visitor-stat-chip">
                  <strong>{presence.totalVisits.toLocaleString()}</strong> {pick("Total Kunjungan", "Total Visits")}
                </span>
              </div>
              <button
                type="button"
                className="pro-visitor-toggle-btn"
                onClick={() => setVisitorListOpen((prev) => !prev)}
                aria-expanded={visitorListOpen}
              >
                <Users size={14} />
                <span>{pick("Pengunjung Terbaru", "Recent Visitors")}</span>
                <ChevronDown size={14} className={visitorListOpen ? "rotated" : ""} />
              </button>
            </div>

            {presence.countries.length > 0 && (
              <div className="pro-visitor-flags" aria-label={pick("Bendera Negara Pengunjung", "Visitor Country Flags")}>
                {presence.countries.map((item) => (
                  <span
                    key={item.country}
                    className="pro-visitor-flag-chip"
                    title={`${getCountryLabel(item.country, lang)} (${item.country}): ${item.visitCount}`}
                  >
                    <span className="pro-visitor-flag-emoji" aria-hidden="true">
                      {countryCodeToFlagEmoji(item.country)}
                    </span>
                    <span className="pro-visitor-flag-code">{getCountryLabel(item.country, lang)}</span>
                    <span className="pro-visitor-flag-count">{item.visitCount.toLocaleString()}</span>
                  </span>
                ))}
              </div>
            )}

            {visitorListOpen && (
              <div className="pro-visitor-list">
                {presence.recentVisitors.length === 0 ? (
                  <div className="pro-visitor-empty">
                    {presence.configured
                      ? pick("Belum ada aktivitas pengunjung tercatat.", "No recent visitor activity yet.")
                      : pick("Statistik D1 aktif saat dijalankan melalui Cloudflare Worker.", "D1 live stats activate on Cloudflare Worker.")}
                  </div>
                ) : (
                  presence.recentVisitors.map((visitor, idx) => (
                    <div key={`${visitor.country}-${visitor.lastSeen}-${idx}`} className="pro-visitor-row">
                      <span className="pro-visitor-row-loc">
                        <span aria-hidden="true">{countryCodeToFlagEmoji(visitor.country)}</span>
                        <span>{getCountryLabel(visitor.country, lang)}</span>
                      </span>
                      <span className="pro-visitor-row-meta">
                        <span>{formatPresenceAgo(visitor.lastSeen, lang)}</span>
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>

          <footer className="pro-legal-footer">
            <span>
              {pick(
                "© 2026 Nirmana Studio · nirmanastudy.my.id · Platform Belajar & Desain Nirmana",
                "© 2026 Nirmana Studio · nirmanastudy.my.id · Independent Nirmana Learning Studio",
              )}
            </span>
            <nav className="pro-guide-links" aria-label={pick("Panduan Nirmana", "Nirmana Guides")}>
              <span className="pro-guide-label">{pick("Panduan Nirmana:", "Nirmana Guides:")}</span>
              <a href="/nirmana-generator.html">{pick("Generator", "Generator")}</a>
              <a href="/nirmana-garis.html">{pick("Garis", "Line")}</a>
              <a href="/nirmana-bidang.html">{pick("Bidang", "Plane")}</a>
              <a href="/nirmana-titik.html">{pick("Titik", "Point")}</a>
              <a href="/nirmana-warna.html">{pick("Warna", "Color")}</a>
              <a href="/contoh-gambar-nirmana.html">{pick("Contoh Gambar", "Examples")}</a>
            </nav>
            <nav className="pro-legal-links">
              <a href="/privacy">{pick("Kebijakan Privasi", "Privacy Policy")}</a>
              <a href="/terms">{pick("Ketentuan Layanan", "Terms of Service")}</a>
            </nav>
            <div className="pro-mobile-version">
              NIRMANA STUDIO · v46.62{wasmReady || isWasmEngineActive() ? " · WASM" : ""}
            </div>
          </footer>
        </div>
      </section>
      {studioModal}
    </main>
  );
}

export default App;
