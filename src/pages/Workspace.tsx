import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import type { ChangeEvent, PointerEvent, MouseEvent, TouchEvent } from "react";
import {
  ArrowLeft,
  ChevronUp,
  Circle,
  Grid3X3,
  Hand,
  MousePointer2,
  Minus,
  Save,
  Square,
  Dot,
  Trash2,
  Copy,
  Undo2,
  Redo2,
  Lock,
  History,
  RotateCcw,
  LockKeyhole,
  Eraser, Hexagon,
  Spline,
  Type,
  PaintBucket,
  Download,
  ImageDown,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Sun,
  Moon,
  Paintbrush,
  Palette,
  Layers as LayersIcon,
  SlidersHorizontal,
  FileText,
  LayoutGrid,
  Sparkles,
  Eye,
  EyeOff,
  HelpCircle,
  X,
} from "lucide-react";
import { HELP_TREE_DATA, type HelpTreeNode } from "../data/helpTree";
import {
  PAPER_DIMENSIONS,
  type DocumentLayer,
  type DocumentObject,
  type NirmanaDocument,
  type Orientation,
  type PaperSize,
  type PointShape,
  type BlendMode,
  type BrushLightingPreset,
  type BrushTexture,
  type GradientFill,
  type PaperTextureMode,
} from "../types/document";
import {
  ALL_BLEND_MODES,
  DIAGONAL_PATTERN_MODES,
  collectUniqueGradients,
  generateDiagonalLineSegments,
  getGradientDefId,
  getLinearGradientCoords,
  gradientToCss,
  loadRecentColors,
  normalizeGradientFill,
  pushRecentColor,
  resolveLayerBlendMode,
  saveRecentColors,
  type DiagonalPatternMode,
} from "../lib/stage1ColorLayer";
import {
  getPointShapePath,
  getSmoothBrushPath,
} from "../lib/pointShapes";
import {
  BRUSH_LIGHTING_MODES,
  BRUSH_TEXTURES,
  buildTaperedStrokePath,
  collectUniqueAirbrushGradients,
  collectUniqueBrushFilters,
  computeInvertBlendColor,
  computeInvertIntersectionColor,
  findOrCreateLightingLayer,
  getAirbrushGradientId,
  getBloomLayerBlurIds,
  getBrushFilterSpec,
  lightenForCore,
  sampleAirbrushDabs,
} from "../lib/stage2BrushLighting";
import {
  AUTO_SHADING_MODES,
  DYNAMIC_DEFORM_MODES,
  LIGHT_DIRECTION_PRESETS,
  applyDynamicPatternDeformation,
  computeAuto3DShading,
  type AutoShadingMode,
  type DynamicDeformMode,
} from "../lib/stage3SpecialEffects";
import { applyManualVectorEraser, applyObjectEraser } from "../lib/smartEraser";
import {
  computeAlignmentGuides,
  findSmartSnapPoint,
  generateAutoTilePattern,
  generateRadialFanLines,
  smartGroupObjectsByColor,
  type AlignmentGuides,
  type GridStyle,
} from "../lib/nirmanaAdvanced";
import {
  aiTraceImageToVectorObjects,
  traceImageToVectorObjects,
  type VectorTraceMode,
} from "../lib/imageToVector";
import { exportDocumentAsTimelapse } from "../lib/exportTimelapse";
import ColorPalettePanel from "../components/ColorPalettePanel";
import { useLang } from "../lib/i18n";
import NumericInput from "../components/NumericInput";
import { findEnclosedRegionAt, pointInPolygon, polygonArea } from "../lib/regionFill";
import { castRayNearestWithWasm, nearestStructuralVertexWithWasm } from "../lib/wasmEngine";
import {
  computeGridNumberLabels,
  type GridNumberLayout,
  type GridNumberMode,
} from "../lib/gridNumbers";
import {
  GENERATOR_COLOR_PRESETS,
  GENERATOR_STYLES,
  createRandomRecipe,
  generateNirmanaArtwork,
  parsePromptToRecipe,
  type GeneratorDensity,
  type NirmanaGeneratorStyle,
  type NirmanaRecipe,
} from "../lib/nirmanaGenerator";
import {
  generateAutoGridObjects,
  type AutoGridMode,
} from "../lib/autoGridGenerator";
import {
  extendLineToBoundaries,
  generateProportionalRepeat,
  type ProportionalRepeatMode,
} from "../lib/creativeTools";
import {
  pushHistoryEntry,
  safeRunRegionFill,
  shouldWarnBeforeUnload,
} from "../lib/recoveryGuardrails";
import {
  exportDocumentAsFramedPng,
  exportDocumentAsPdf,
  exportDocumentAsPng,
  exportDocumentAsSvg,
  type FramedPngStyle,
} from "../lib/exportArtwork";
import {
  expandObjectWithMirror,
  generatePatternRepeat,
  getMirrorPoints,
  type MirrorMode,
  type RepeatPatternMode,
} from "../lib/symmetry";
import { createDefaultLayer } from "../engine/documentFactory";
import { saveDocument } from "../storage/documentStorage";
import { generateUuid } from "../lib/uuid";
import "./Workspace.css";

interface Props {
  document: NirmanaDocument;
  onBack: () => void;
}

type Tool = "select" | "hand" | "point" | "line" | "rectangle" | "circle" | "arc" | "polygon" | "brush" | "text" | "fill" | "eyedropper" | "eraser";
type RightDrawerTab = "layout" | "grid" | "palette" | "brush" | "effects" | "layers" | "inspector" | "document";

interface Coordinate {
  x: number;
  y: number;
}

interface DragState {
  object: DocumentObject;
  start: Coordinate;
  originalObjects: DocumentObject[];
  selectedIds: string[];
}

interface MarqueeState {
  start: Coordinate;
  current: Coordinate;
}

interface PendingTap {
  id: string;
  position: Coordinate;
  time: number;
}

interface RotationPreview {
  id: string;
  rotation: number;
  pivotX: number;
  pivotY: number;
}

interface RotationGesture {
  pivotX: number;
  pivotY: number;
  startAngle: number;
  initial: RotationPreview[];
}

interface HistoryEntry {
  id: string;
  label: string;
  objects: DocumentObject[];
  layers: DocumentLayer[];
  time: string;
}

interface Checkpoint {
  id: string;
  name: string;
  objects: DocumentObject[];
  layers: DocumentLayer[];
  createdAt: string;
}

const GRID_SIZE = 10;
const HIT_TOLERANCE_PX = 10;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_SLOP_MM = 3;
const CANVAS_ROTATION_ENABLED = false;

// Navigasi canvas: 100% zoom = 96 DPI (794 x 1123 px untuk A4).
const PIXELS_PER_MM = 96 / 25.4;
const ZOOM_VIEWPORT_SLACK_PX = 16; // margem aman untuk hindari scrollbar saat Fit
const FIT_RATIO_MIN = 0.05;
const FIT_RATIO_MAX = 8;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function distanceToSegment(
  point: Coordinate,
  start: Coordinate,
  end: Coordinate,
) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) {
    return Math.hypot(point.x - start.x, point.y - start.y);
  }

  const t = clamp(
    ((point.x - start.x) * dx + (point.y - start.y) * dy) /
      lengthSquared,
    0,
    1,
  );

  return Math.hypot(
    point.x - (start.x + t * dx),
    point.y - (start.y + t * dy),
  );
}

const POSITION_INTERVAL_MM = 0.5;

function deg2rad(deg: number) {
  return (deg * Math.PI) / 180;
}

function wrap180(deg: number) {
  let value = deg % 360;
  if (value > 180) value -= 360;
  if (value < -180) value += 360;
  return value;
}

function getRotation(object: DocumentObject) {
  const value = object.rotation;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function getPivot(object: DocumentObject): Coordinate {
  if (
    typeof object.pivotX === "number" &&
    Number.isFinite(object.pivotX) &&
    typeof object.pivotY === "number" &&
    Number.isFinite(object.pivotY)
  ) {
    return { x: object.pivotX, y: object.pivotY };
  }

  const bounds = getCanonicalBounds(object);
  return {
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2,
  };
}

function normalizeRotation(value: number): number {
  return ((value % 360) + 360) % 360;
}

function getRotationSelectableIds(
  objects: DocumentObject[],
  layers: DocumentLayer[],
  selectedIds: string[],
): Set<string> {
  const selected = new Set(selectedIds);
  const ids = new Set<string>();

  for (const object of objects) {
    if (!selected.has(object.id)) continue;
    const layer = layers.find((item) => item.id === object.layerId);
    if (layer && layer.visible && !layer.locked) ids.add(object.id);
  }

  return ids;
}

function rotatePoint(
  x: number,
  y: number,
  pivotX: number,
  pivotY: number,
  deg: number,
): Coordinate {
  if (deg === 0) return { x, y };

  const rad = deg2rad(deg);
  const dx = x - pivotX;
  const dy = y - pivotY;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  return {
    x: pivotX + dx * cos - dy * sin,
    y: pivotY + dx * sin + dy * cos,
  };
}

function getArcExtremePoints(object: Extract<DocumentObject, { type: "arc" }>) {
  const points: Coordinate[] = [
    { x: object.x1, y: object.y1 },
    { x: object.xm, y: object.ym },
    { x: object.x2, y: object.y2 },
  ];

  const geometry = getArcGeometry(
    { x: object.x1, y: object.y1 },
    { x: object.xm, y: object.ym },
    { x: object.x2, y: object.y2 },
  );

  if (!geometry) return points;

  const totalAngle =
    geometry.sweep === 1
      ? positiveAngle(geometry.endAngle - geometry.startAngle)
      : positiveAngle(geometry.startAngle - geometry.endAngle);

  const steps = 16;
  for (let index = 0; index <= steps; index += 1) {
    const ratio = index / steps;
    const angle =
      geometry.sweep === 1
        ? geometry.startAngle + totalAngle * ratio
        : geometry.startAngle - totalAngle * ratio;

    points.push({
      x: geometry.cx + geometry.radius * Math.cos(angle),
      y: geometry.cy + geometry.radius * Math.sin(angle),
    });
  }

  return points;
}

function getCanonicalBounds(object: DocumentObject) {
  if (object.type === "point") {
    return {
      minX: object.x,
      maxX: object.x,
      minY: object.y,
      maxY: object.y,
    };
  }
  if (object.type === "arc") {
    const points = getArcExtremePoints(object);
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);

    return {
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
    };
  }
  if (object.type === "line") {
    return {
      minX: Math.min(object.x1, object.x2),
      maxX: Math.max(object.x1, object.x2),
      minY: Math.min(object.y1, object.y2),
      maxY: Math.max(object.y1, object.y2),
    };
  }

  if (object.type === "rectangle") {
    return {
      minX: object.x,
      maxX: object.x + object.width,
      minY: object.y,
      maxY: object.y + object.height,
    };
  }

  if (object.type === "polygon" || object.type === "brush") {
    const xs = object.points.map((point) => point.x);
    const ys = object.points.map((point) => point.y);

    return {
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minY: Math.min(...ys),
      maxY: Math.max(...ys),
    };
  }

  if (object.type === "text") {
    const textWidth = object.content.length * object.fontSize * 0.6;

    return {
      minX: object.x,
      maxX: object.x + textWidth,
      minY: object.y - object.fontSize,
      maxY: object.y,
    };
  }

  return {
    minX: object.cx - object.radius,
    maxX: object.cx + object.radius,
    minY: object.cy - object.radius,
    maxY: object.cy + object.radius,
  };
}

function getCanonicalPoints(object: DocumentObject): Coordinate[] {
  if (object.type === "point") {
    return [{ x: object.x, y: object.y }];
  }

  if (object.type === "line") {
    return [
      { x: object.x1, y: object.y1 },
      { x: object.x2, y: object.y2 },
    ];
  }

  if (object.type === "rectangle") {
    return [
      { x: object.x, y: object.y },
      { x: object.x + object.width, y: object.y },
      { x: object.x + object.width, y: object.y + object.height },
      { x: object.x, y: object.y + object.height },
    ];
  }

  if (object.type === "circle") {
    return [
      { x: object.cx - object.radius, y: object.cy - object.radius },
      { x: object.cx + object.radius, y: object.cy + object.radius },
    ];
  }

  if (object.type === "arc") {
    return getArcExtremePoints(object);
  }

  if (object.type === "polygon" || object.type === "brush") {
    return object.points.map((point) => ({ x: point.x, y: point.y }));
  }

  const textWidth = object.content.length * object.fontSize * 0.6;
  return [
    { x: object.x, y: object.y - object.fontSize },
    { x: object.x + textWidth, y: object.y - object.fontSize },
    { x: object.x + textWidth, y: object.y },
    { x: object.x, y: object.y },
  ];
}

function getObjectBounds(object: DocumentObject) {
  const rotation = getRotation(object);
  const pivot = getPivot(object);
  const points = getCanonicalPoints(object).map((point) =>
    rotatePoint(point.x, point.y, pivot.x, pivot.y, rotation),
  );

  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);

  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

function withRotationDefaults(object: DocumentObject): DocumentObject {
  const rotation = getRotation(object);
  const pivot = getPivot(object);

  return {
    ...object,
    rotation,
    pivotX: pivot.x,
    pivotY: pivot.y,
  };
}

function getPreviewBounds(
  objects: DocumentObject[],
  preview: RotationPreview[],
) {
  const map = new Map(objects.map((object) => [object.id, object]));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let found = false;

  for (const item of preview) {
    const object = map.get(item.id);
    if (!object) continue;

    found = true;
    const points = getCanonicalPoints(object).map((point) =>
      rotatePoint(point.x, point.y, item.pivotX, item.pivotY, item.rotation),
    );

    for (const point of points) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
  }

  if (!found) return null;

  return { minX, maxX, minY, maxY };
}

function getUnionBounds(objects: DocumentObject[]) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const object of objects) {
    const bounds = getObjectBounds(object);
    minX = Math.min(minX, bounds.minX);
    maxX = Math.max(maxX, bounds.maxX);
    minY = Math.min(minY, bounds.minY);
    maxY = Math.max(maxY, bounds.maxY);
  }

  if (!Number.isFinite(minX)) return null;

  return { minX, maxX, minY, maxY };
}

function translateGeometry(
  object: DocumentObject,
  dx: number,
  dy: number,
): DocumentObject {
  if (object.type === "point") {
    return { ...object, x: object.x + dx, y: object.y + dy };
  }

  if (object.type === "arc") {
    return {
      ...object,
      x1: object.x1 + dx,
      y1: object.y1 + dy,
      xm: object.xm + dx,
      ym: object.ym + dy,
      x2: object.x2 + dx,
      y2: object.y2 + dy,
    };
  }

  if (object.type === "line") {
    return {
      ...object,
      x1: object.x1 + dx,
      y1: object.y1 + dy,
      x2: object.x2 + dx,
      y2: object.y2 + dy,
    };
  }

  if (object.type === "rectangle") {
    return { ...object, x: object.x + dx, y: object.y + dy };
  }

  if (object.type === "polygon" || object.type === "brush") {
    return {
      ...object,
      points: object.points.map((point) => ({
        x: point.x + dx,
        y: point.y + dy,
      })),
    };
  }

  if (object.type === "text") {
    return { ...object, x: object.x + dx, y: object.y + dy };
  }

  return { ...object, cx: object.cx + dx, cy: object.cy + dy };
}

function translateObject(
  object: DocumentObject,
  dx: number,
  dy: number,
): DocumentObject {
  const translated = translateGeometry(object, dx, dy);
  const { pivotX, pivotY } = translated;
  if (
    typeof pivotX === "number" &&
    typeof pivotY === "number" &&
    Number.isFinite(pivotX) &&
    Number.isFinite(pivotY)
  ) {
    return {
      ...translated,
      pivotX: pivotX + dx,
      pivotY: pivotY + dy,
    };
  }
  return translated;
}

function translateObjectScreen(
  object: DocumentObject,
  dxScreen: number,
  dyScreen: number,
): DocumentObject {
  return translateObject(object, dxScreen, dyScreen);
}

function getLineLength(object: Extract<DocumentObject, { type: "line" }>) {
  return Math.hypot(object.x2 - object.x1, object.y2 - object.y1);
}

function getLineAngle(object: Extract<DocumentObject, { type: "line" }>) {
  const degrees =
    (Math.atan2(object.y2 - object.y1, object.x2 - object.x1) * 180) /
    Math.PI;

  return (degrees + 360) % 360;
}

function cloneObjects(objects: DocumentObject[]): DocumentObject[] {
  return objects.map((object) =>
    object.type === "polygon" || object.type === "brush"
      ? {
          ...object,
          points: object.points.map((point) => ({ ...point })),
        }
      : { ...object },
  );
}

function createHistoryEntry(
  label: string,
  objects: DocumentObject[],
  layers: DocumentLayer[],
): HistoryEntry {
  return {
    id: generateUuid(),
    label,
    objects: cloneObjects(objects),
    layers: layers.map((layer) => ({ ...layer })),
    time: new Date().toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
  };
}

export default function Workspace({ document, onBack }: Props) {
  const { lang, toggleLang, pick } = useLang();
  const [showGrid, setShowGrid] = useState(true);
  const [showGridNumbers, setShowGridNumbers] = useState(false);
  const [gridNumberMode, setGridNumberMode] = useState<GridNumberMode>("symmetry");
  const [gridNumberLayout, setGridNumberLayout] = useState<GridNumberLayout>("axes");
  const [gridNumberOpacity, setGridNumberOpacity] = useState(0.55);
  const [rectScalePct, setRectScalePct] = useState(100);
  const [genPrompt, setGenPrompt] = useState("");
  const [genStyle, setGenStyle] = useState<NirmanaGeneratorStyle>("opart-relief");
  const [genColor, setGenColor] = useState("#ef4444");
  const [genMonochrome, setGenMonochrome] = useState(false);
  const [genDensity, setGenDensity] = useState<GeneratorDensity>("medium");
  const [genWithShadows, setGenWithShadows] = useState(true);
  const [genReplaceCanvas, setGenReplaceCanvas] = useState(true);
  const [genBusy, setGenBusy] = useState(false);
  const [genStatusMsg, setGenStatusMsg] = useState("");
  // --- Stage 3.2: Grid System (per-dokumen; snapping OFF default) ---
  const [gridSpacing, setGridSpacing] = useState<number>(() => {
    const v = document.settings.gridSpacing;
    return typeof v === "number" && isFinite(v) && v > 0 ? v : 5;
  });
  const [gridUnit, setGridUnit] = useState<"mm" | "cm">(
    () => document.settings.gridUnit ?? "mm",
  );
  const [snapEnabled, setSnapEnabled] = useState<boolean>(
    () => document.settings.snapEnabled ?? false,
  );
  const [canvasBackground, setCanvasBackground] = useState<string>(
    () => document.settings.background || "#ffffff",
  );
  const [activeFill, setActiveFill] = useState<string>("none");
  const [activeFillGradient, setActiveFillGradient] = useState<GradientFill | null>(null);
  const [recentColors, setRecentColors] = useState<string[]>(() => loadRecentColors());
  const [lastSampledColor, setLastSampledColor] = useState<string | null>(null);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState<boolean>(false);
  const downloadMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!downloadMenuOpen) return;
    function handleOutside(e: globalThis.MouseEvent) {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(e.target as Node)) {
        setDownloadMenuOpen(false);
      }
    }
    function handleEsc(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") setDownloadMenuOpen(false);
    }
    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleEsc);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleEsc);
    };
  }, [downloadMenuOpen]);
  const [diagonalPatternMode, setDiagonalPatternMode] = useState<DiagonalPatternMode>("cross");
  const [activeStroke, setActiveStroke] = useState<string>("#202820");

  function recordRecentColor(color: string) {
    setRecentColors((prev) => {
      const next = pushRecentColor(prev, color);
      if (next.length !== prev.length || next[0] !== prev[0]) {
        saveRecentColors(next);
      }
      return next;
    });
  }

  function clearRecentColors() {
    setRecentColors([]);
    saveRecentColors([]);
  }
  const [activeStrokeWidth, setActiveStrokeWidth] = useState<number>(0.7);
  const [activeOpacity, setActiveOpacity] = useState<number>(1);
  const [activeBlendMode, setActiveBlendMode] = useState<BlendMode>("normal");
  const [autoGridMode, setAutoGridMode] = useState<AutoGridMode>("square");
  const [autoGridSize, setAutoGridSize] = useState<number>(20);
  const [autoGridMargin, setAutoGridMargin] = useState<number>(0);
  const [autoGridNewLayer, setAutoGridNewLayer] = useState<boolean>(true);
  const [exportingPng, setExportingPng] = useState<boolean>(false);
  const [panelCollapsed, setPanelCollapsed] = useState<boolean>(false);
  const [leftToolbarCollapsed, setLeftToolbarCollapsed] = useState<boolean>(false);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const panStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const pinchStateRef = useRef<{
    startDist: number;
    startZoom: number;
    startMidX: number;
    startMidY: number;
    startScrollLeft: number;
    startScrollTop: number;
    lastScale: number;
    isZooming: boolean;
  } | null>(null);
  const pendingZoomAnchorRef = useRef<{
    fx: number;
    fy: number;
    vpCenterX: number;
    vpCenterY: number;
  } | null>(null);
  const [docPaperSize, setDocPaperSize] = useState<PaperSize>(() => document.settings.paperSize);
  const [docOrientation, setDocOrientation] = useState<Orientation>(() => document.settings.orientation);
  const [docWidth, setDocWidth] = useState<number>(() => document.settings.width);
  const [docHeight, setDocHeight] = useState<number>(() => document.settings.height);
  const [layoutMargin, setLayoutMargin] = useState<number>(15);
  const [mirrorMode, setMirrorMode] = useState<MirrorMode>("off");
  const [repeatCount, setRepeatCount] = useState<number>(8);
  const [autoExtendLine, setAutoExtendLine] = useState<boolean>(false);
  const [autoExtendArc, setAutoExtendArc] = useState<boolean>(false);
  const [autoExtendArcDir, setAutoExtendArcDir] = useState<"auto" | "h" | "v" | "d1" | "d2">("auto");
  const [autoExtendArcFlip, setAutoExtendArcFlip] = useState<boolean>(false);
  const [autoExtendArcSpacingMm, setAutoExtendArcSpacingMm] = useState<number>(2);
  const [autoExtendArcFillAll, setAutoExtendArcFillAll] = useState<boolean>(false);
  const [autoHatchLine, setAutoHatchLine] = useState<boolean>(false);
  const [autoHatchLineMode, setAutoHatchLineMode] = useState<"parallel" | "fan">("fan");
  const [autoHatchLineDir, setAutoHatchLineDir] = useState<"auto" | "h" | "v" | "d1" | "d2">("auto");
  const [autoHatchLineSpacingMm, setAutoHatchLineSpacingMm] = useState<number>(2);
  const [autoHatchPivot, setAutoHatchPivot] = useState<Coordinate | null>(null);
  const [propRepeatMode, setPropRepeatMode] = useState<ProportionalRepeatMode>("grid");
  const [propRepeatCols, setPropRepeatCols] = useState<number>(3);
  const [propRepeatRows, setPropRepeatRows] = useState<number>(3);
  const [propRepeatGap, setPropRepeatGap] = useState<number>(0);
  const [propRepeatSteps, setPropRepeatSteps] = useState<number>(6);
  const [propRepeatScalePct, setPropRepeatScalePct] = useState<number>(85);
  const [canvasBackdrop, setCanvasBackdrop] = useState<"dark" | "light">(() => {
    try {
      return window.localStorage.getItem("nirmana-canvas-backdrop") === "light"
        ? "light"
        : "dark";
    } catch {
      return "dark";
    }
  });
  const [activeRightDrawer, setActiveRightDrawer] = useState<RightDrawerTab | null>(null);
  const [longPressHelp, setLongPressHelp] = useState<{
    kind: "menu" | "tools";
    node: HelpTreeNode;
    activeSubId: string | null;
  } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef<boolean>(false);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressOpenedAtRef = useRef<number>(0);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  const handleLongPressMove = (clientX: number, clientY: number) => {
    if (!longPressOriginRef.current) return;
    const dist = Math.hypot(
      clientX - longPressOriginRef.current.x,
      clientY - longPressOriginRef.current.y,
    );
    if (dist > 14) {
      clearLongPressTimer();
    }
  };

  const openLongPressHelpNow = (kind: "menu" | "tools", rawId: string) => {
    clearLongPressTimer();
    const mappedId =
      kind === "menu"
        ? rawId === "brush"
          ? "brush-menu"
          : rawId === "document"
            ? "info"
            : rawId === "inspector"
              ? "object"
              : rawId
        : rawId;
    const node = HELP_TREE_DATA[kind].find((item) => item.id === mappedId);
    if (!node) return;
    longPressTriggeredRef.current = true;
    longPressOpenedAtRef.current = Date.now();
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(18);
    }
    setLongPressHelp({
      kind,
      node,
      activeSubId: node.subs[0]?.id ?? null,
    });
  };

  const startLongPressHelp = (
    kind: "menu" | "tools",
    rawId: string,
    clientX = 0,
    clientY = 0,
  ) => {
    clearLongPressTimer();
    longPressTriggeredRef.current = false;
    longPressOriginRef.current = { x: clientX, y: clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      openLongPressHelpNow(kind, rawId);
    }, 320);
  };
  const [brushPoints, setBrushPoints] = useState<Coordinate[]>([]);
  const [brushMode, setBrushMode] = useState<"solid" | "shadow">("shadow");
  const [brushTexture, setBrushTexture] = useState<BrushTexture>("spray");
  const [brushTextureIntensity, setBrushTextureIntensity] = useState<number>(0.7);
  const [brushLightingPreset, setBrushLightingPreset] = useState<BrushLightingPreset>("shadow");
  const [autoLightingLayer, setAutoLightingLayer] = useState<boolean>(true);
  const [brushSize, setBrushSize] = useState<number>(5);
  const [brushBlur, setBrushBlur] = useState<number>(3.5);
  const [brushOpacity, setBrushOpacity] = useState<number>(0.42);
  const [brushBlendMode, setBrushBlendMode] = useState<BlendMode>("multiply");
  const [brushColor, setBrushColor] = useState<string>("#0f172a");
  const [brushInvertSoft, setBrushInvertSoft] = useState<boolean>(false);
  const [brushStraightLine, setBrushStraightLine] = useState<boolean>(false);
  const [brushDualStripe, setBrushDualStripe] = useState<boolean>(false);
  const [brushEdgeSnapEnabled, setBrushEdgeSnapEnabled] = useState<boolean>(false);
  const [brushSecondColor, setBrushSecondColor] = useState<string>("#facc15");
  const [brushDualSide, setBrushDualSide] = useState<1 | -1>(1);
  const brushEdgeSnapRef = useRef<{
    ax: number;
    ay: number;
    bx: number;
    by: number;
    ux: number;
    uy: number;
    ox: number;
    oy: number;
  } | null>(null);

  function toggleBrushStraightLine(enabled: boolean) {
    setBrushStraightLine(enabled);
    setActiveTool("brush");
    if (enabled && (brushLightingPreset !== "none" || brushTexture === "spray")) {
      // Otomatis pindah ke Solid Pen yang tegas (opasitas 100%, tanpa blur) agar langsung siap buat aksen garis Op-Art
      setBrushLightingPreset("none");
      setBrushMode("solid");
      setBrushTexture("smooth");
      setBrushOpacity(1);
      setBrushBlendMode("normal");
    }
  }

  function computeDualStripeOffset(
    start: Coordinate,
    end: Coordinate,
    strokeW: number,
    side: 1 | -1,
  ): Coordinate | null {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) return null;
    return {
      x: (-dy / len) * strokeW * side,
      y: (dx / len) * strokeW * side,
    };
  }

  function snapGridWithoutBrush(point: Coordinate): Coordinate {
    // Snap ketat ke sudut kotak/garis/grid sambil MENGABAIKAN objek kuas agar ujung pita 2 warna
    // yang sudah digeser tidak menarik garis baru menjadi miring, over, atau kurang!
    const nonBrushObjects = objects.filter((o) => o.type !== "brush");
    const magneticTol = snapEnabled ? Math.max(4.5, gridSpacingMm * 0.45) : 4.2;
    const smartPt = findSmartSnapPoint(point, nonBrushObjects, magneticTol, width, height, snapEnabled ? gridSpacingMm : 0);
    if (smartPt) return smartPt;
    if (!snapEnabled) {
      return { x: clamp(point.x, 0, width), y: clamp(point.y, 0, height) };
    }
    const sp = gridSpacingMm;
    if (!(sp > 0) || !isFinite(sp)) return point;
    const snappedX = Math.abs(point.x - width) <= sp * 0.45 ? width : clamp(Math.round(point.x / sp) * sp, 0, width);
    const snappedY = Math.abs(point.y - height) <= sp * 0.45 ? height : clamp(Math.round(point.y / sp) * sp, 0, height);
    return { x: snappedX, y: snappedY };
  }

  function snapStraightBrushStart(rawPoint: Coordinate, activeStrokeW: number): Coordinate {
    brushEdgeSnapRef.current = null;
    if (!brushEdgeSnapEnabled) {
      return snapGridWithoutBrush(rawPoint);
    }
    // Saat Tempel Sisi Garis (Edge-to-Edge) aktif secara eksplisit:
    // Hanya tangkap sisi badan garis kuas lurus yang sudah ada (tanpa nyangkut ke baris atas/bawah)
    let bestScore = Infinity;
    let bestStart: Coordinate | null = null;
    let bestMeta: {
      ax: number;
      ay: number;
      bx: number;
      by: number;
      ux: number;
      uy: number;
      ox: number;
      oy: number;
    } | null = null;

    for (const obj of objects) {
      if (obj.type !== "brush" || obj.points.length !== 2) continue;
      const layer = layers.find((l) => l.id === obj.layerId);
      if (layer && !layer.visible) continue;
      const a = obj.points[0];
      const b = obj.points[1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 0.5) continue;
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;

      const relX = rawPoint.x - a.x;
      const relY = rawPoint.y - a.y;
      const along = relX * ux + relY * uy;
      const perp = relX * nx + relY * ny;

      // Ketat di sepanjang badan segmen saja agar tidak nyangkut ke garis baris atas/bawah
      if (along < -1.0 || along > len + 1.0) continue;

      const idealOffset = (obj.strokeWidth + activeStrokeW) / 2;
      const absPerp = Math.abs(perp);
      if (absPerp < 0.35) continue;
      const distFromIdeal = Math.abs(absPerp - idealOffset);
      const maxTol = Math.max(2.4, Math.min(gridSpacingMm * 0.65, idealOffset + 2.0));
      if (distFromIdeal > maxTol) continue;

      const sideSign = perp >= 0 ? 1 : -1;
      const ox = nx * idealOffset * sideSign;
      const oy = ny * idealOffset * sideSign;

      // Kunci ujung awal persis rata dengan ujung A atau B garis referensi (atau kelipatan grid)
      let snappedAlong = clamp(along, 0, len);
      const endSnapTol = Math.max(2.8, gridSpacingMm * 0.48);
      if (Math.abs(along) <= endSnapTol) {
        snappedAlong = 0;
      } else if (Math.abs(along - len) <= endSnapTol) {
        snappedAlong = len;
      } else if (snapEnabled && gridSpacingMm > 0) {
        const isDiag = Math.abs(ux) > 0.25 && Math.abs(uy) > 0.25;
        const step = isDiag ? gridSpacingMm * Math.SQRT2 : gridSpacingMm;
        snappedAlong = clamp(Math.round(along / step) * step, 0, len);
      }

      if (distFromIdeal < bestScore) {
        bestScore = distFromIdeal;
        bestStart = {
          x: clamp(a.x + ux * snappedAlong + ox, 0, width),
          y: clamp(a.y + uy * snappedAlong + oy, 0, height),
        };
        bestMeta = { ax: a.x, ay: a.y, bx: b.x, by: b.y, ux, uy, ox, oy };
      }
    }

    if (bestStart && bestMeta) {
      brushEdgeSnapRef.current = bestMeta;
      return bestStart;
    }
    return snapGridWithoutBrush(rawPoint);
  }

  function getStraightBrushEnd(start: Coordinate, rawEnd: Coordinate): Coordinate {
    const edgeSnap = brushEdgeSnapRef.current;
    if (edgeSnap) {
      // Paralel sempurna di sisi garis referensi, ujung otomatis rata 100% dengan ujung A/B garis sebelah
      const { ax, ay, bx, by, ux, uy, ox, oy } = edgeSnap;
      const refLen = Math.hypot(bx - ax, by - ay);
      const rawAlong = (rawEnd.x - (ax + ox)) * ux + (rawEnd.y - (ay + oy)) * uy;

      let snappedAlong = rawAlong;
      const endSnapTol = Math.max(3.2, gridSpacingMm * 0.55);
      if (Math.abs(rawAlong) <= endSnapTol) {
        snappedAlong = 0;
      } else if (Math.abs(rawAlong - refLen) <= endSnapTol) {
        snappedAlong = refLen;
      } else if (snapEnabled && gridSpacingMm > 0) {
        const isDiag = Math.abs(ux) > 0.25 && Math.abs(uy) > 0.25;
        const step = isDiag ? gridSpacingMm * Math.SQRT2 : gridSpacingMm;
        snappedAlong = Math.round(rawAlong / step) * step;
      }

      return {
        x: clamp(ax + ox + ux * snappedAlong, 0, width),
        y: clamp(ay + oy + uy * snappedAlong, 0, height),
      };
    }

    // Mode Grid Ketat (default): arah 0/45/90 derajat dan ujung persis di sudut kotak/grid
    // tanpa pernah tertarik ke ujung pita kuas yang tergeser!
    const nonBrushObjects = objects.filter((o) => o.type !== "brush");
    const magneticTol = snapEnabled ? Math.max(4.5, gridSpacingMm * 0.45) : 4.2;
    const smartEnd = findSmartSnapPoint(rawEnd, nonBrushObjects, magneticTol, width, height, snapEnabled ? gridSpacingMm : 0);
    if (smartEnd) {
      // Pastikan tetap lurus 0°/45°/90° jika smartEnd selaras dengan salah satu sumbu dari start
      const sdx = smartEnd.x - start.x;
      const sdy = smartEnd.y - start.y;
      if (Math.abs(sdx) < 0.05 || Math.abs(sdy) < 0.05 || Math.abs(Math.abs(sdx) - Math.abs(sdy)) < 0.15) {
        return smartEnd;
      }
    }
    if (!snapEnabled) {
      return { x: clamp(rawEnd.x, 0, width), y: clamp(rawEnd.y, 0, height) };
    }
    const dx = rawEnd.x - start.x;
    const dy = rawEnd.y - start.y;
    if (Math.hypot(dx, dy) < 0.1) return start;
    const angle = Math.atan2(dy, dx);
    const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
    const dirX = Math.round(Math.cos(snappedAngle));
    const dirY = Math.round(Math.sin(snappedAngle));
    const diagonal = dirX !== 0 && dirY !== 0;
    const stepLength = diagonal ? gridSpacingMm * Math.SQRT2 : gridSpacingMm;
    const projection = dx * Math.cos(snappedAngle) + dy * Math.sin(snappedAngle);
    let maxSteps = Infinity;
    if (dirX > 0) maxSteps = Math.min(maxSteps, Math.floor((width - start.x) / gridSpacingMm));
    else if (dirX < 0) maxSteps = Math.min(maxSteps, Math.floor(start.x / gridSpacingMm));
    if (dirY > 0) maxSteps = Math.min(maxSteps, Math.floor((height - start.y) / gridSpacingMm));
    else if (dirY < 0) maxSteps = Math.min(maxSteps, Math.floor(start.y / gridSpacingMm));
    const steps = clamp(Math.round(projection / stepLength), 0, maxSteps);
    return {
      x: start.x + dirX * gridSpacingMm * steps,
      y: start.y + dirY * gridSpacingMm * steps,
    };
  }
  const [fxLightDir, setFxLightDir] = useState<string>("se");
  const [fxShadingMode, setFxShadingMode] = useState<AutoShadingMode>("bevel-gradient");
  const [fxShadingIntensity, setFxShadingIntensity] = useState<number>(0.65);
  const [fxShadowDist, setFxShadowDist] = useState<number>(3);
  const [fxDeformMode, setFxDeformMode] = useState<DynamicDeformMode>("wave-h");
  const [fxDeformStrength, setFxDeformStrength] = useState<number>(0.55);
  const [fxDeformFreq, setFxDeformFreq] = useState<number>(2);

  function selectBrushLightingPreset(preset: BrushLightingPreset) {
    const meta = BRUSH_LIGHTING_MODES.find((m) => m.id === preset);
    setBrushLightingPreset(preset);
    setBrushMode(preset === "none" ? "solid" : "shadow");
    setActiveTool("brush");
    if (meta) {
      setBrushTexture(meta.defaultTexture);
      setBrushColor(meta.defaultColor);
      if (meta.defaultBlur > 0) setBrushBlur(meta.defaultBlur);
      setBrushOpacity(meta.defaultOpacity);
      setBrushBlendMode(meta.blendMode);
    }
  }

  function ensureLightingLayerNow(preset: Exclude<BrushLightingPreset, "none">) {
    const result = findOrCreateLightingLayer(layers, preset, generateUuid);
    if (result.created || result.targetLayer.id !== activeLayerId) {
      setLayers(result.layers);
      setActiveLayerId(result.targetLayer.id);
      if (result.created) {
        commitDocumentState(objects, result.layers, `Layer ${result.targetLayer.name} dibuat`);
      }
      clearSelection();
    }
  }
  const [eraserMode, setEraserMode] = useState<"manual" | "object">("manual");
  const [eraserSize, setEraserSize] = useState<number>(6);
  const [eraserPoints, setEraserPoints] = useState<Coordinate[]>([]);
  const [eraserProtectBaseGrid, setEraserProtectBaseGrid] = useState<boolean>(true);
  const [gridStyle, setGridStyle] = useState<GridStyle>("square");
  const [radialSpokes, setRadialSpokes] = useState<number>(16);
  const [alignmentGuides, setAlignmentGuides] = useState<AlignmentGuides>({ verticalX: null, horizontalY: null, snapDx: 0, snapDy: 0 });
  const [floatingPaletteOpen, setFloatingPaletteOpen] = useState<boolean>(false);
  const [paperTexture, setPaperTexture] = useState<PaperTextureMode>(document.settings.paperTexture ?? "none");
  const [paperTextureOpacity, setPaperTextureOpacity] = useState<number>(document.settings.paperTextureOpacity ?? 0.22);
  const [drawCrosshair, setDrawCrosshair] = useState<Coordinate | null>(null);
  const [pointShape, setPointShape] = useState<PointShape>("star4");
  const [pointSize, setPointSize] = useState<number>(2.5);
  const [refImageUrl, setRefImageUrl] = useState<string | null>(null);
  const [refImageName, setRefImageName] = useState<string>("");
  const [refImageOpacity, setRefImageOpacity] = useState<number>(0.35);
  const [refImageVisible, setRefImageVisible] = useState<boolean>(true);
  const [refImageScale, setRefImageScale] = useState<number>(1);
  const [refImageOffsetX, setRefImageOffsetX] = useState<number>(0);
  const [refImageOffsetY, setRefImageOffsetY] = useState<number>(0);
  const [refImageFit, setRefImageFit] = useState<"contain" | "cover">("contain");
  const [traceMode, setTraceMode] = useState<VectorTraceMode>("contour");
  const [traceSensitivity, setTraceSensitivity] = useState<number>(3);
  const [tracingImage, setTracingImage] = useState<boolean>(false);
  const [aiTraceBusy, setAiTraceBusy] = useState<boolean>(false);
  const [aiTraceError, setAiTraceError] = useState<string | null>(null);
  const [aiIncludeColors, setAiIncludeColors] = useState<boolean>(false);
  const [timelapseProgress, setTimelapseProgress] = useState<number | null>(null);
  const refImageInputRef = useRef<HTMLInputElement | null>(null);
  const [zoomMode, setZoomMode] = useState<"fit" | "manual">("fit");
  const [zoom, setZoom] = useState(1);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number } | null>(null);
  const canvasAreaRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [saveStatus, setSaveStatus] = useState<"saving" | "saved" | "error">("saved");
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const isDirtyRef = useRef<boolean>(false);
  const saveStatusRef = useRef<"saving" | "saved" | "error">("saved");
  const hasMountedAutosaveRef = useRef<boolean>(false);
  const [fillNotice, setFillNotice] = useState<string | null>(null);
  const fillNoticeTimerRef = useRef<number | null>(null);
  const [textModal, setTextModal] = useState<{
    mode: "create" | "edit";
    id?: string;
    x: number;
    y: number;
    content: string;
    fontSize: number;
    color: string;
  } | null>(null);
  const [layers, setLayers] = useState<DocumentLayer[]>(() => {
    const initial = document.layers?.length
      ? document.layers.map((layer) => ({ ...layer }))
      : [createDefaultLayer()];
    return initial;
  });
  const [activeLayerId, setActiveLayerId] = useState(
    () => document.layers?.[0]?.id ?? "",
  );
  const [showHistory, setShowHistory] = useState(true);
  const [activeTool, setActiveTool] = useState<Tool>("select");

  const [objects, setObjects] = useState<DocumentObject[]>(() => {
    const initialLayers = document.layers?.length
      ? document.layers
      : [createDefaultLayer()];
    const defaultLayerId = initialLayers[0].id;
    return cloneObjects(document.objects).map((object) => ({
      ...withRotationDefaults(object),
      ...object,
      layerId: object.layerId ?? defaultLayerId,
    }));
  });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [marquee, setMarquee] = useState<MarqueeState | null>(null);
  const [pendingTap, setPendingTap] = useState<PendingTap | null>(null);
  const tapTimerRef = useRef<number | null>(null);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const spacePanPrevToolRef = useRef<Tool | null>(null);
  const keyDownHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {});
  const keyUpHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {});
  const pointerDownRef = useRef(false);
  const [rotationPreview, setRotationPreview] = useState<RotationPreview[] | null>(null);
  const [rotationSnap, setRotationSnap] = useState(false);
  const rotationGestureRef = useRef<RotationGesture | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [draggedLayerId, setDraggedLayerId] = useState<string | null>(null);
  const [dragOverLayerId, setDragOverLayerId] = useState<string | null>(null);
  const [lineStart, setLineStart] = useState<Coordinate | null>(null);
  const [linePreview, setLinePreview] = useState<Coordinate | null>(null);
  const [shapeStart, setShapeStart] = useState<Coordinate | null>(null);
  const [shapePreview, setShapePreview] = useState<Coordinate | null>(null);
  const [polygonPoints, setPolygonPoints] = useState<Coordinate[]>([]);
  const [polygonPreview, setPolygonPreview] = useState<Coordinate | null>(null);
  const [arcStart, setArcStart] = useState<Coordinate | null>(null);
  const [arcEnd, setArcEnd] = useState<Coordinate | null>(null);
  const [arcPreview, setArcPreview] = useState<Coordinate | null>(null);
  const [arcHandleDrag, setArcHandleDrag] = useState<{
    objectId: string;
    handle: "start" | "middle" | "end";
    originalObjects: DocumentObject[];
    changed: boolean;
  } | null>(null);

  const [history, setHistory] = useState<HistoryEntry[]>(() => [
    createHistoryEntry(
      "Dokumen dibuat",
      document.objects.map((object) => ({
        ...object,
        layerId: object.layerId ?? document.layers?.[0]?.id,
      })),
      document.layers?.length ? document.layers : [createDefaultLayer()],
    ),
  ]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);

  const { name } = document.settings;
  const width = docWidth;
  const height = docHeight;
  const paperSize = docPaperSize;
  const orientation = docOrientation;

  const currentDocument: NirmanaDocument = {
    ...document,
    settings: {
      ...document.settings,
      paperSize: docPaperSize,
      orientation: docOrientation,
      width: docWidth,
      height: docHeight,
      background: canvasBackground,
      gridSpacing,
      gridUnit,
      snapEnabled,
      paperTexture,
      paperTextureOpacity,
    },
    objects,
    layers,
  };

  // Autosave mencakup perubahan gambar, Layer, Undo, dan Redo.
  useEffect(() => {
    if (!hasMountedAutosaveRef.current) {
      hasMountedAutosaveRef.current = true;
      return;
    }

    let cancelled = false;
    isDirtyRef.current = true;

    const timer = window.setTimeout(async () => {
      saveStatusRef.current = "saving";
      setSaveStatus("saving");

      try {
        await saveDocument(currentDocument);
        if (!cancelled) {
          isDirtyRef.current = false;
          saveStatusRef.current = "saved";
          setSaveStatus("saved");
        }
      } catch (error) {
        console.error("Nirmana autosave gagal:", error);
        if (!cancelled) {
          isDirtyRef.current = true;
          saveStatusRef.current = "error";
          setSaveStatus("error");
        }
      }
    }, 700);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [document, objects, layers, docPaperSize, docOrientation, docWidth, docHeight, canvasBackground, gridSpacing, gridUnit, snapEnabled]);

  // Phase 2B: Peringatan browser sebelum tutup/refresh tab hanya jika ada perubahan belum tersimpan.
  useEffect(() => {
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (shouldWarnBeforeUnload(isDirtyRef.current, saveStatusRef.current)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      if (fillNoticeTimerRef.current !== null) {
        window.clearTimeout(fillNoticeTimerRef.current);
      }
    };
  }, []);

  function clearFillNotice() {
    if (fillNoticeTimerRef.current !== null) {
      window.clearTimeout(fillNoticeTimerRef.current);
      fillNoticeTimerRef.current = null;
    }
    setFillNotice(null);
  }

  function showFillNotice(message: string) {
    if (fillNoticeTimerRef.current !== null) {
      window.clearTimeout(fillNoticeTimerRef.current);
      fillNoticeTimerRef.current = null;
    }
    setFillNotice(message);
    fillNoticeTimerRef.current = window.setTimeout(() => {
      setFillNotice(null);
      fillNoticeTimerRef.current = null;
    }, 2800);
  }

  async function handleSave() {
    saveStatusRef.current = "saving";
    setSaveStatus("saving");

    try {
      await saveDocument(currentDocument);
      isDirtyRef.current = false;
      saveStatusRef.current = "saved";
      setSaveStatus("saved");
    } catch (error) {
      console.error("Nirmana save gagal:", error);
      isDirtyRef.current = true;
      saveStatusRef.current = "error";
      setSaveStatus("error");
      window.alert("Dokumen gagal disimpan. Periksa penyimpanan browser.");
    }
  }

  const currentLayer = layers.find((layer) => layer.id === activeLayerId) ?? layers[0];
  const selectedObject =
    objects.find((object) => object.id === selectedId) ?? null;
  const selectedObjects = objects.filter((object) => selectedIds.includes(object.id));
  const pendingTapObject = pendingTap
    ? objects.find((object) => object.id === pendingTap.id) ?? null
    : null;
  const pendingTapBounds = pendingTapObject ? getObjectBounds(pendingTapObject) : null;
  const rotationHandleBounds = rotationPreview
    ? getPreviewBounds(objects, rotationPreview)
    : selectedObjects.length > 0
      ? getUnionBounds(selectedObjects)
      : null;
  const selectedLayer = selectedObject
    ? layers.find((layer) => layer.id === selectedObject.layerId)
    : undefined;

  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;

  const arcPreviewPath =
    arcStart && arcEnd && arcPreview
      ? getArcPath(arcStart, arcPreview, arcEnd)
      : null;

  const tools = [
    { id: "select" as Tool, label: "Select", icon: MousePointer2 },
    { id: "hand" as Tool, label: "Hand", icon: Hand },
    { id: "point" as Tool, label: "Point", icon: Dot },
    { id: "line" as Tool, label: "Line", icon: Minus },
    { id: "rectangle" as Tool, label: "Rectangle", icon: Square },
    { id: "circle" as Tool, label: "Circle", icon: Circle },
    { id: "arc" as Tool, label: "Arc", icon: Spline },
    { id: "polygon" as Tool, label: "Polygon", icon: Hexagon },
    { id: "brush" as Tool, label: "Brush", icon: Paintbrush },
    { id: "text" as Tool, label: "Text", icon: Type },
    { id: "fill" as Tool, label: "Fill", icon: PaintBucket },
    { id: "eraser" as Tool, label: "Eraser", icon: Eraser },
  ];

  // Snapshot mencakup objek dan susunan Layer.
  function commitDocumentState(
    nextObjects: DocumentObject[],
    nextLayers: DocumentLayer[],
    label: string,
  ) {
    const entry = createHistoryEntry(label, nextObjects, nextLayers);
    const updated = pushHistoryEntry(history, historyIndex, entry);
    setObjects(cloneObjects(nextObjects));
    setLayers(nextLayers.map((layer) => ({ ...layer })));
    setHistory(updated.history);
    setHistoryIndex(updated.index);
  }

  function commitObjects(nextObjects: DocumentObject[], label: string) {
    commitDocumentState(nextObjects, layers, label);
  }

  function selectOnly(id: string | null) {
    setSelectedId(id);
    setSelectedIds(id ? [id] : []);
  }

  function toggleSelectedId(id: string) {
    if (selectedIds.includes(id)) {
      const next = selectedIds.filter((item) => item !== id);
      setSelectedIds(next);
      setSelectedId(next[0] ?? null);
      return;
    }

    setSelectedIds((current) => [...current, id]);
    setSelectedId(id);
  }

  function clearSelection() {
    setSelectedId(null);
    setSelectedIds([]);
  }

  function cancelPendingTap() {
    if (tapTimerRef.current !== null) {
      window.clearTimeout(tapTimerRef.current);
      tapTimerRef.current = null;
    }
    setPendingTap(null);
  }

  function schedulePendingTap(id: string, position: Coordinate) {
    cancelPendingTap();

    setPendingTap({ id, position, time: Date.now() });
    tapTimerRef.current = window.setTimeout(() => {
      tapTimerRef.current = null;
      setPendingTap(null);

      if (activeTool !== "select") return;

      const target = objects.find((item) => item.id === id);
      if (!target) return;

      const alreadySelected = selectedIds.includes(id);
      const draggableIds = alreadySelected ? selectedIds : [id];

      if (!alreadySelected) {
        selectOnly(id);
      }

      if (pointerDownRef.current) {
        setDragState({
          object: target,
          start: position,
          originalObjects: cloneObjects(objects),
          selectedIds: draggableIds,
        });
      }
    }, DOUBLE_TAP_MS);
  }

  function commitPendingTapAsDouble(id: string) {
    cancelPendingTap();

    if (activeTool !== "select") return;

    toggleSelectedId(id);
    setDragState(null);
  }

  function handleRotateStart(event: PointerEvent<SVGGElement>) {
    if (activeTool !== "select") return;

    const ids = selectedIds.length > 0 ? selectedIds : [];
    if (ids.length === 0) return;

    const targets = objects.filter((object) => ids.includes(object.id));
    const locked = targets.some((object) => {
      const layer = layers.find((item) => item.id === object.layerId);
      return !layer || layer.locked;
    });
    if (locked) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const object of targets) {
      const bounds = getObjectBounds(object);
      minX = Math.min(minX, bounds.minX);
      maxX = Math.max(maxX, bounds.maxX);
      minY = Math.min(minY, bounds.minY);
      maxY = Math.max(maxY, bounds.maxY);
    }

    const pivotX = (minX + maxX) / 2;
    const pivotY = (minY + maxY) / 2;
    const startPointer = getRawCoordinate(event);
    const startAngle =
      (Math.atan2(startPointer.y - pivotY, startPointer.x - pivotX) * 180) /
      Math.PI;

    const initial: RotationPreview[] = targets.map((object) => {
      const pivot = getPivot(object);

      return {
        id: object.id,
        rotation: getRotation(object),
        pivotX: pivot.x,
        pivotY: pivot.y,
      };
    });

    rotationGestureRef.current = { pivotX, pivotY, startAngle, initial };
    setRotationPreview(initial);

    cancelPendingTap();
    setDragState(null);
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleRotateMove(event: PointerEvent<SVGElement>) {
    const gesture = rotationGestureRef.current;
    if (!gesture) return;

    const pointer = getRawCoordinate(event);
    const nowAngle =
      (Math.atan2(pointer.y - gesture.pivotY, pointer.x - gesture.pivotX) * 180) /
      Math.PI;
    let delta = wrap180(nowAngle - gesture.startAngle);

    if (rotationSnap) {
      delta = Math.round(delta / 15) * 15;
    }

    const preview = gesture.initial.map((item) => {
      const rotatedPivot = rotatePoint(
        item.pivotX,
        item.pivotY,
        gesture.pivotX,
        gesture.pivotY,
        delta,
      );

      return {
        id: item.id,
        rotation: item.rotation + delta,
        pivotX: rotatedPivot.x,
        pivotY: rotatedPivot.y,
      };
    });

    setRotationPreview(preview);
  }

  function handleRotateEnd() {
    const gesture = rotationGestureRef.current;
    if (!gesture) return;

    const preview = rotationPreview;
    rotationGestureRef.current = null;
    setRotationPreview(null);

    if (!preview || preview.length === 0) return;

    const previewMap = new Map(preview.map((item) => [item.id, item]));
    let changed = false;

    const next = objects.map((object) => {
      const item = previewMap.get(object.id);
      if (!item) return object;

      const currentPivot = getPivot(object);
      const rotated =
        Math.abs(item.rotation - getRotation(object)) > 0.001 ||
        Math.abs(item.pivotX - currentPivot.x) > 0.001 ||
        Math.abs(item.pivotY - currentPivot.y) > 0.001;

      if (!rotated) return object;

      changed = true;
      return {
        ...object,
        rotation: item.rotation,
        pivotX: item.pivotX,
        pivotY: item.pivotY,
      };
    });

    if (changed) {
      commitObjects(next, "Objek diputar");
    }
  }

  function handleRotateCancel() {
    rotationGestureRef.current = null;
    setRotationPreview(null);
  }

  function handleLayerDragStart(
    event: PointerEvent<HTMLButtonElement>,
    layerId: string,
  ) {
    if (event.pointerType === "mouse" && event.button !== 0) return;

    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDraggedLayerId(layerId);
    setDragOverLayerId(layerId);
  }

  function handleLayerDragMove(event: PointerEvent<HTMLButtonElement>) {
    if (!draggedLayerId) return;

    const element = window.document.elementFromPoint(event.clientX, event.clientY);
    const row = element?.closest<HTMLElement>("[data-layer-id]");
    const targetId = row?.dataset.layerId;

    if (targetId && layers.some((layer) => layer.id === targetId)) {
      setDragOverLayerId(targetId);
    }
  }

  function handleLayerDragEnd() {
    if (!draggedLayerId || !dragOverLayerId) {
      setDraggedLayerId(null);
      setDragOverLayerId(null);
      return;
    }

    const reordered = [...layers].sort((a, b) => b.order - a.order);
    const fromIndex = reordered.findIndex((layer) => layer.id === draggedLayerId);
    const toIndex = reordered.findIndex((layer) => layer.id === dragOverLayerId);

    if (fromIndex !== -1 && toIndex !== -1 && fromIndex !== toIndex) {
      const [movedLayer] = reordered.splice(fromIndex, 1);
      reordered.splice(toIndex, 0, movedLayer);

      const nextLayers = reordered.map((layer, index) => ({
        ...layer,
        order: reordered.length - index - 1,
      }));

      commitDocumentState(objects, nextLayers, "Urutan Layer diubah");
    }

    setDraggedLayerId(null);
    setDragOverLayerId(null);
  }

  function handleLayerDragCancel() {
    setDraggedLayerId(null);
    setDragOverLayerId(null);
  }

  function addLayer() {
    const base = "Layer";
    let number = layers.length + 1;
    let layerName = `${base} ${number}`;
    while (layers.some((layer) => layer.name === layerName)) {
      number += 1;
      layerName = `${base} ${number}`;
    }

    const layer: DocumentLayer = {
      ...createDefaultLayer(),
      name: layerName,
      order: Math.max(-1, ...layers.map((item) => item.order)) + 1,
    };

    commitDocumentState(objects, [...layers, layer], "Layer dibuat");
    setActiveLayerId(layer.id);
    clearSelection();
  }

  function renameLayer(layer: DocumentLayer) {
    const name = window.prompt("Nama Layer:", layer.name)?.trim();
    if (!name || name === layer.name) return;
    if (layers.some((item) => item.id !== layer.id &&
      item.name.toLowerCase() === name.toLowerCase())) {
      window.alert("Nama Layer sudah digunakan.");
      return;
    }
    commitDocumentState(
      objects,
      layers.map((item) => item.id === layer.id ? { ...item, name } : item),
      "Layer diubah nama",
    );
  }

  function toggleLayerVisibility(layer: DocumentLayer) {
    commitDocumentState(
      objects,
      layers.map((item) => item.id === layer.id
        ? { ...item, visible: !item.visible }
        : item),
      layer.visible ? "Layer disembunyikan" : "Layer ditampilkan",
    );
    if (layer.id === activeLayerId && layer.visible) {
      clearSelection();
    }
  }

  function toggleLayerLock(layer: DocumentLayer) {
    commitDocumentState(
      objects,
      layers.map((item) => item.id === layer.id
        ? { ...item, locked: !item.locked }
        : item),
      layer.locked ? "Layer dibuka" : "Layer dikunci",
    );
    if (layer.id === selectedObject?.layerId && !layer.locked) {
      clearSelection();
    }
  }

  function updateLayerBlendMode(layer: DocumentLayer, nextMode: BlendMode) {
    commitDocumentState(
      objects,
      layers.map((item) =>
        item.id === layer.id ? { ...item, blendMode: nextMode } : item,
      ),
      `Blend mode ${layer.name} diubah ke ${nextMode}`,
    );
  }

  function mergeLayerDown() {
    const source = layers.find((layer) => layer.id === activeLayerId);
    if (!source) {
      window.alert("Pilih Layer yang akan digabung terlebih dahulu.");
      return;
    }

    const lower = layers
      .filter((layer) => layer.order < source.order)
      .sort((a, b) => b.order - a.order)[0];

    if (!lower) {
      window.alert("Tidak ada Layer di bawah Layer aktif.");
      return;
    }

    if (!source.visible || !lower.visible) {
      window.alert("Merge Down hanya berlaku untuk Layer yang terlihat.");
      return;
    }

    if (source.locked || lower.locked) {
      window.alert("Buka kunci kedua Layer sebelum menggabungkannya.");
      return;
    }

    if (!window.confirm(`Gabungkan ${source.name} ke ${lower.name}?`)) return;

    const nextObjects = objects.map((object) =>
      object.layerId === source.id
        ? { ...object, layerId: lower.id }
        : object,
    );
    const nextLayers = layers.filter((layer) => layer.id !== source.id);

    commitDocumentState(nextObjects, nextLayers, "Merge Down");
    setActiveLayerId(lower.id);
    clearSelection();
    cancelInteraction();
  }

  function mergeAllVisibleLayers() {
    const visibleLayers = [...layers]
      .filter((layer) => layer.visible)
      .sort((a, b) => a.order - b.order);

    if (visibleLayers.length < 2) {
      window.alert("Diperlukan minimal dua Layer terlihat.");
      return;
    }

    if (visibleLayers.some((layer) => layer.locked)) {
      window.alert("Ada Layer terlihat yang terkunci. Buka kuncinya terlebih dahulu.");
      return;
    }

    const target = visibleLayers[0];
    const mergedIds = new Set(visibleLayers.map((layer) => layer.id));

    if (!window.confirm(`Gabungkan ${visibleLayers.length} Layer terlihat menjadi ${target.name}? Layer tersembunyi akan dipertahankan.`)) return;

    const nextObjects = objects.map((object) =>
      object.layerId && mergedIds.has(object.layerId)
        ? { ...object, layerId: target.id }
        : object,
    );
    const nextLayers = layers.filter(
      (layer) => !mergedIds.has(layer.id) || layer.id === target.id,
    );

    commitDocumentState(nextObjects, nextLayers, "Merge All Visible");
    setActiveLayerId(target.id);
    clearSelection();
    cancelInteraction();
  }

  function deleteLayer(layer: DocumentLayer) {
    if (layers.length <= 1) {
      window.alert("Dokumen harus memiliki minimal satu Layer.");
      return;
    }
    const confirmed = window.confirm(
      `Hapus ${layer.name}? Objeknya akan dipindahkan ke Layer lain.`,
    );
    if (!confirmed) return;

    const destination = layers.find((item) => item.id !== layer.id)!;
    const nextLayers = layers
      .filter((item) => item.id !== layer.id)
      .map((item, index) => ({ ...item, order: index }));

    const nextObjects = objects.map((object) =>
      object.layerId === layer.id
        ? { ...object, layerId: destination.id }
        : object,
    );

    commitDocumentState(nextObjects, nextLayers, "Layer dihapus");
    if (activeLayerId === layer.id) setActiveLayerId(destination.id);
    if (selectedObject?.layerId === layer.id) clearSelection();
  }

  function moveSelectedToLayer(layerId: string) {
    cancelPendingTap();

    if (!selectedObject || selectedObject.layerId === layerId) return;
    const destination = layers.find((layer) => layer.id === layerId);
    if (!destination || destination.locked || !destination.visible) return;

    const movable = selectedObjects.filter((object) => {
      const layer = layers.find((item) => item.id === object.layerId);
      return layer && !layer.locked;
    });

    if (movable.length === 0) return;

    const movableIds = new Set(movable.map((object) => object.id));

    commitObjects(
      objects.map((object) => movableIds.has(object.id)
        ? { ...object, layerId }
        : object),
      "Objek dipindahkan ke Layer lain",
    );
  }

  function undo() {
    if (!canUndo) return;

    const nextIndex = historyIndex - 1;
    setHistoryIndex(nextIndex);
    setObjects(cloneObjects(history[nextIndex].objects));
    setLayers(history[nextIndex].layers.map((layer) => ({ ...layer })));
    if (!history[nextIndex].layers.some((layer) => layer.id === activeLayerId)) {
      setActiveLayerId(history[nextIndex].layers[0]?.id ?? "");
    }
    clearSelection();
    cancelInteraction();
  }

  function redo() {
    if (!canRedo) return;

    const nextIndex = historyIndex + 1;
    setHistoryIndex(nextIndex);
    setObjects(cloneObjects(history[nextIndex].objects));
    setLayers(history[nextIndex].layers.map((layer) => ({ ...layer })));
    if (!history[nextIndex].layers.some((layer) => layer.id === activeLayerId)) {
      setActiveLayerId(history[nextIndex].layers[0]?.id ?? "");
    }
    clearSelection();
    cancelInteraction();
  }

  // Checkpoint menyimpan snapshot independen dari Undo/Redo.
  function createCheckpoint() {
    const checkpoint: Checkpoint = {
      id: generateUuid(),
      name: `CP-${String(checkpoints.length + 1).padStart(2, "0")}`,
      objects: cloneObjects(objects),
      layers: layers.map((layer) => ({ ...layer })),
      createdAt: new Date().toLocaleString("id-ID"),
    };

    setCheckpoints((current) => [...current, checkpoint]);
  }

  function restoreCheckpoint(checkpoint: Checkpoint) {
    const confirmed = window.confirm(
      `Kembalikan desain ke ${checkpoint.name}?\nPerubahan setelah checkpoint akan digantikan.`,
    );

    if (!confirmed) return;

    commitDocumentState(
      checkpoint.objects,
      checkpoint.layers,
      `Restore ${checkpoint.name}`,
    );
    clearSelection();
    cancelInteraction();
  }

  // Shortcut keyboard PC lengkap (tool, edit, zoom, Space pan, dan modal bantuan ?).
  keyDownHandlerRef.current = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    const isTyping =
      target?.tagName === "INPUT" ||
      target?.tagName === "TEXTAREA" ||
      target?.tagName === "SELECT" ||
      target?.isContentEditable;

    if (event.key === "Escape") {
      if (polygonPoints.length > 0 || arcStart || arcEnd) {
        event.preventDefault();
        setPolygonPoints([]);
        setPolygonPreview(null);
        setArcStart(null);
        setArcEnd(null);
        setArcPreview(null);
        return;
      }
      if (showShortcutsModal) {
        event.preventDefault();
        setShowShortcutsModal(false);
        return;
      }
      if (!isTyping && selectedIds.length > 0) {
        event.preventDefault();
        clearSelection();
        return;
      }
    }

    if (isTyping) return;

    const hasMod = event.ctrlKey || event.metaKey;
    const lowerKey = event.key.toLowerCase();

    // Tahan Space untuk pan (Hand) sementara.
    if ((event.code === "Space" || event.key === " ") && !hasMod && !event.altKey) {
      event.preventDefault();
      if (!event.repeat && spacePanPrevToolRef.current === null && activeTool !== "hand") {
        spacePanPrevToolRef.current = activeTool;
        setActiveTool("hand");
      }
      return;
    }

    // Undo / Redo / Duplicate / Reset Zoom / Zoom In-Out dengan modifier.
    if (hasMod && !event.altKey) {
      if (lowerKey === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }
      if (lowerKey === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (lowerKey === "d") {
        event.preventDefault();
        duplicateSelected();
        return;
      }
      if (event.key === "0") {
        event.preventDefault();
        handleZoomFit();
        return;
      }
      if (event.key === "=" || event.key === "+") {
        event.preventDefault();
        handleZoomStep(0.25);
        return;
      }
      if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        handleZoomStep(-0.25);
        return;
      }
      return;
    }

    if (event.altKey) return;

    // Bantuan daftar shortcut (?).
    if (event.key === "?" || (event.key === "/" && event.shiftKey)) {
      event.preventDefault();
      setShowShortcutsModal((prev) => !prev);
      return;
    }

    // Zoom cepat (+ / -).
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      handleZoomStep(0.25);
      return;
    }
    if (event.key === "-") {
      event.preventDefault();
      handleZoomStep(-0.25);
      return;
    }

    // Hapus objek terpilih.
    if ((event.key === "Delete" || event.key === "Backspace") && selectedObjects.length > 0) {
      event.preventDefault();
      deleteSelected();
      return;
    }

    // Nudge objek terpilih (1mm, atau 5mm dengan Shift).
    if (selectedObjects.length > 0) {
      const step = event.shiftKey ? 5 : 1;
      if (event.key === "ArrowUp") {
        event.preventDefault();
        nudgeSelected(0, -step);
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        nudgeSelected(0, step);
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        nudgeSelected(-step, 0);
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        nudgeSelected(step, 0);
        return;
      }
    }

    // Semua 13 tool (tanpa modifier).
    if (!event.shiftKey) {
      const toolShortcutMap: Record<string, Tool> = {
        v: "select",
        h: "hand",
        d: "point",
        l: "line",
        r: "rectangle",
        o: "circle",
        a: "arc",
        p: "polygon",
        b: "brush",
        t: "text",
        g: "fill",
        i: "eyedropper",
        e: "eraser",
      };
      const nextTool = toolShortcutMap[lowerKey];
      if (nextTool) {
        event.preventDefault();
        spacePanPrevToolRef.current = null;
        setActiveTool(nextTool);
      }
    }
  };

  keyUpHandlerRef.current = (event: KeyboardEvent) => {
    if ((event.code === "Space" || event.key === " ") && spacePanPrevToolRef.current !== null) {
      setActiveTool(spacePanPrevToolRef.current);
      spacePanPrevToolRef.current = null;
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => keyDownHandlerRef.current(event);
    const onKeyUp = (event: KeyboardEvent) => keyUpHandlerRef.current(event);
    const onBlur = () => {
      if (spacePanPrevToolRef.current !== null) {
        setActiveTool(spacePanPrevToolRef.current);
        spacePanPrevToolRef.current = null;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // --- Navigasi canvas: ukur viewport (ResizeObserver + fallback). ---
  useLayoutEffect(() => {
    const measure = () => {
      const area = canvasAreaRef.current;
      if (!area) return;

      const style = getComputedStyle(area);
      const paddingLeft = parseFloat(style.paddingLeft) || 0;
      const paddingRight = parseFloat(style.paddingRight) || 0;
      const paddingTop = parseFloat(style.paddingTop) || 0;
      const paddingBottom = parseFloat(style.paddingBottom) || 0;

      const next = {
        w: area.clientWidth - paddingLeft - paddingRight,
        h: area.clientHeight - paddingTop - paddingBottom,
      };

      setViewportSize((current) =>
        current && current.w === next.w && current.h === next.h ? current : next,
      );
    };

    measure();

    const observer = new ResizeObserver(measure);
    if (canvasAreaRef.current) observer.observe(canvasAreaRef.current);
    window.addEventListener("resize", measure);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  // Reset navigasi + grid preference saat berganti dokumen.
  useEffect(() => {
    setZoomMode("fit");
    setZoom(1);
    const s = document.settings;
    const v = s.gridSpacing;
    setGridSpacing(typeof v === "number" && isFinite(v) && v > 0 ? v : 5);
    setGridUnit(s.gridUnit ?? "mm");
    setSnapEnabled(s.snapEnabled ?? false);
    setCanvasBackground(s.background || "#ffffff");
    setDocPaperSize(s.paperSize);
    setDocOrientation(s.orientation);
    setDocWidth(s.width);
    setDocHeight(s.height);
  }, [document.id]);

  // Recalculate fit zoom saat panel Properties disembunyikan/ditampilkan.
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      window.dispatchEvent(new Event("resize"));
    });
    return () => window.cancelAnimationFrame(id);
  }, [panelCollapsed]);

  // Bersihkan timer double-tap saat komponen unmount.
  useEffect(() => {
    return () => {
      if (tapTimerRef.current !== null) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
    };
  }, []);

  // Bersihkan Object URL gambar referensi saat diganti atau unmount.
  useEffect(() => {
    return () => {
      if (refImageUrl) URL.revokeObjectURL(refImageUrl);
    };
  }, [refImageUrl]);

  function handleImportRefImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const allowedRefImageTypes = [
      "image/png",
      "image/jpeg",
      "image/webp",
      "image/gif",
      "image/svg+xml",
    ];
    if (!allowedRefImageTypes.includes(file.type) && !file.name.toLowerCase().endsWith(".svg")) {
      alert("Pilih file gambar PNG, JPG, WebP, GIF, atau SVG.");
      event.target.value = "";
      return;
    }
    const url = URL.createObjectURL(file);
    setRefImageUrl(url);
    setRefImageName(file.name);
    setRefImageVisible(true);
    setRefImageScale(1);
    setRefImageOffsetX(0);
    setRefImageOffsetY(0);
    setRefImageFit("contain");
    event.target.value = "";
  }

  function handleClearRefImage() {
    setRefImageUrl(null);
    setRefImageName("");
    setRefImageScale(1);
    setRefImageOffsetX(0);
    setRefImageOffsetY(0);
    setRefImageFit("contain");
  }

  function getRawCoordinate(
    event: {
      clientX: number;
      clientY: number;
      currentTarget: Element;
    },
  ): Coordinate {
    const rect = event.currentTarget.getBoundingClientRect();

    return {
      x: clamp(((event.clientX - rect.left) / rect.width) * width, 0, width),
      y: clamp(((event.clientY - rect.top) / rect.height) * height, 0, height),
    };
  }

  // Koordinat bebas (tanpa jepit tepi kertas) khusus Kuas agar goresan menembus tepi kertas lurus dan tidak berbelok
  function getUnclampedCoordinate(
    event: {
      clientX: number;
      clientY: number;
      currentTarget: Element;
    },
  ): Coordinate {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * width,
      y: ((event.clientY - rect.top) / rect.height) * height,
    };
  }

  // Konversi spacing ke mm (untuk penggunaan internal).
  const gridSpacingMm = gridUnit === "cm" ? gridSpacing * 10 : gridSpacing;

  // Stage 3.2 — Snap kondisional: OFF → bebas (tidak ada pembulatan tersembunyi),
  // ON → kelipatan gridSpacing (dalam mm) dengan clamp batas dokumen.
  function snapToGrid(point: Coordinate): Coordinate {
    // Magnet sudut kanvas (termasuk pojok bawah A4 297mm), pusat kanvas, & ujung objek selalu aktif
    // baik saat Snap to Grid ON maupun OFF agar garis sudut-ke-sudut presisi tanpa berlebih/kurang.
    const magneticTol =
      gridSpacingMm < 5
        ? Math.max(0.45, gridSpacingMm * 0.45)
        : snapEnabled
          ? Math.max(5.5, gridSpacingMm * 0.5)
          : 4.5;
    const smartPt = findSmartSnapPoint(point, objects, magneticTol, width, height, snapEnabled ? gridSpacingMm : 0);
    if (smartPt) return smartPt;
    if (!snapEnabled) {
      return {
        x: clamp(point.x, 0, width),
        y: clamp(point.y, 0, height),
      };
    }
    const sp = gridSpacingMm;
    if (!(sp > 0) || !isFinite(sp)) return point;
    const snappedX = Math.abs(point.x - width) <= sp * 0.45 ? width : clamp(Math.round(point.x / sp) * sp, 0, width);
    const snappedY = Math.abs(point.y - height) <= sp * 0.45 ? height : clamp(Math.round(point.y / sp) * sp, 0, height);
    return { x: snappedX, y: snappedY };
  }

  function getOctilinearEnd(
    start: Coordinate,
    rawEnd: Coordinate,
  ): Coordinate {
    // Prioritaskan magnet ke 4 sudut kanvas (memungkinkan diagonal sudut-ke-sudut A4 54.7°!),
    // titik tengah sisi, pusat kanvas, atau ujung garis lain — baik saat Snap ON maupun OFF!
    const magneticTol =
      gridSpacingMm < 5
        ? Math.max(0.45, gridSpacingMm * 0.48)
        : snapEnabled
          ? Math.max(6, gridSpacingMm * 0.55)
          : 4.8;
    const smartEnd = findSmartSnapPoint(rawEnd, objects, magneticTol, width, height, snapEnabled ? gridSpacingMm : 0);
    if (smartEnd) return smartEnd;
    // Snap OFF → garis bebas (dengan clamp tepi kertas).
    if (!snapEnabled) {
      return {
        x: clamp(rawEnd.x, 0, width),
        y: clamp(rawEnd.y, 0, height),
      };
    }
    const dx = rawEnd.x - start.x;
    const dy = rawEnd.y - start.y;

    if (Math.hypot(dx, dy) < 0.1) return start;

    const angle = Math.atan2(dy, dx);
    const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
    const dirX = Math.round(Math.cos(snappedAngle));
    const dirY = Math.round(Math.sin(snappedAngle));
    const diagonal = dirX !== 0 && dirY !== 0;
    const stepLength = diagonal ? gridSpacingMm * Math.SQRT2 : gridSpacingMm;

    const projection =
      dx * Math.cos(snappedAngle) + dy * Math.sin(snappedAngle);

    let maxSteps = Infinity;

    if (dirX > 0) {
      maxSteps = Math.min(maxSteps, Math.floor((width - start.x) / gridSpacingMm));
    } else if (dirX < 0) {
      maxSteps = Math.min(maxSteps, Math.floor(start.x / gridSpacingMm));
    }

    if (dirY > 0) {
      maxSteps = Math.min(maxSteps, Math.floor((height - start.y) / gridSpacingMm));
    } else if (dirY < 0) {
      maxSteps = Math.min(maxSteps, Math.floor(start.y / gridSpacingMm));
    }

    const steps = clamp(Math.round(projection / stepLength), 0, maxSteps);

    return {
      x: start.x + dirX * gridSpacingMm * steps,
      y: start.y + dirY * gridSpacingMm * steps,
    };
  }

  function findObjectAt(point: Coordinate, svg: SVGSVGElement) {
    const rect = svg.getBoundingClientRect();
    const tolerance = (HIT_TOLERANCE_PX * width) / rect.width;

    for (let index = objects.length - 1; index >= 0; index--) {
      const object = objects[index];
      const objectLayer = layers.find((layer) => layer.id === object.layerId);
      if (!objectLayer || !objectLayer.visible || objectLayer.locked) continue;

      // Inverse rotation: kembalikan pointer ke ruang canonical objek.
      const rotation = getRotation(object);
      let localPoint = point;
      if (rotation !== 0) {
        const pivot = getPivot(object);
        localPoint = rotatePoint(point.x, point.y, pivot.x, pivot.y, -rotation);
      }

      if (object.type === "point") {
        const distance = Math.hypot(
          localPoint.x - object.x,
          localPoint.y - object.y,
        );
        const pointRadius = object.size ?? 1.5;
        if (distance <= Math.max(tolerance, pointRadius)) return object;
      } else if (object.type === "brush") {
        const hitTol = Math.max(tolerance, object.strokeWidth / 2 + 1);
        if (object.points.length === 1) {
          if (Math.hypot(localPoint.x - object.points[0].x, localPoint.y - object.points[0].y) <= hitTol) {
            return object;
          }
        } else {
          for (let i = 0; i < object.points.length - 1; i++) {
            if (distanceToSegment(localPoint, object.points[i], object.points[i + 1]) <= hitTol) {
              return object;
            }
          }
        }
      } else if (object.type === "arc") {
        const distance = distanceToArc(
          localPoint,
          { x: object.x1, y: object.y1 },
          { x: object.xm, y: object.ym },
          { x: object.x2, y: object.y2 },
        );
        if (distance <= tolerance) return object;
      } else if (object.type === "line") {
        const distance = distanceToSegment(
          localPoint,
          { x: object.x1, y: object.y1 },
          { x: object.x2, y: object.y2 },
        );
        if (distance <= tolerance) return object;
      } else if (object.type === "rectangle") {
        const insideX =
          localPoint.x >= object.x - tolerance &&
          localPoint.x <= object.x + object.width + tolerance;
        const insideY =
          localPoint.y >= object.y - tolerance &&
          localPoint.y <= object.y + object.height + tolerance;
        if (insideX && insideY) return object;
      } else if (object.type === "polygon") {
        const vertices = object.points;
        let inside = false;

        for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
          const a = vertices[i];
          const b = vertices[j];

          if (distanceToSegment(localPoint, a, b) <= tolerance) {
            inside = true;
            break;
          }

          const intersects =
            (a.y > localPoint.y) !== (b.y > localPoint.y) &&
            localPoint.x <
              ((b.x - a.x) * (localPoint.y - a.y)) / (b.y - a.y) + a.x;

          if (intersects) inside = !inside;
        }

        if (inside) return object;
      } else if (object.type === "circle") {
        const distance = Math.hypot(
          localPoint.x - object.cx,
          localPoint.y - object.cy,
        );
        if (distance <= object.radius + tolerance) return object;
      } else if (object.type === "text") {
        const insideX =
          localPoint.x >= object.x - tolerance &&
          localPoint.x <=
            object.x + object.content.length * object.fontSize * 0.6 + tolerance;
        const insideY =
          localPoint.y >= object.y - object.fontSize - tolerance &&
          localPoint.y <= object.y + tolerance;
        if (insideX && insideY) return object;
      }
    }

    return null;
  }

  function handleCanvasClick(event: MouseEvent<SVGSVGElement>) {
    if (activeRightDrawer !== null) {
      setActiveRightDrawer(null);
    }
    if (showHistory) {
      setShowHistory(false);
    }
    if (showHistory) {
      setShowHistory(false);
    }
    if (activeTool === "eyedropper") {
      const position = getRawCoordinate(event);
      const hit = findObjectAt(position, event.currentTarget);
      // Jika ketukan mengenai garis grid tipis di atas bidang berwarna, prioritaskan objek berwarna di titik yang sama
      let colorHit = hit;
      if (hit && hit.type !== "text" && (!hit.fill || hit.fill === "none") && !hit.fillGradient) {
        const filledUnder = [...objects].reverse().find((obj) => {
          if (obj.id === hit.id || obj.type === "line" || obj.type === "arc") return false;
          const layer = layers.find((l) => l.id === obj.layerId);
          if (!layer || !layer.visible || layer.locked) return false;
          const hasColor = Boolean(obj.fillGradient) || (obj.type === "text" ? Boolean(obj.color) : Boolean(obj.fill && obj.fill !== "none"));
          if (!hasColor) return false;
          if (obj.type === "rectangle") {
            return position.x >= obj.x && position.x <= obj.x + obj.width && position.y >= obj.y && position.y <= obj.y + obj.height;
          }
          if (obj.type === "circle") {
            return Math.hypot(position.x - obj.cx, position.y - obj.cy) <= obj.radius;
          }
          if (obj.type === "polygon" && obj.points.length >= 3) {
            let inside = false;
            for (let i = 0, j = obj.points.length - 1; i < obj.points.length; j = i++) {
              const xi = obj.points[i].x, yi = obj.points[i].y;
              const xj = obj.points[j].x, yj = obj.points[j].y;
              const intersect = (yi > position.y) !== (yj > position.y) && position.x < ((xj - xi) * (position.y - yi)) / (yj - yi + 1e-9) + xi;
              if (intersect) inside = !inside;
            }
            return inside;
          }
          return false;
        });
        if (filledUnder) colorHit = filledUnder;
      }

      if (colorHit) {
        if (colorHit.fillGradient) {
          const normGrad = normalizeGradientFill(colorHit.fillGradient);
          setActiveFillGradient(normGrad);
          const firstColor = normGrad.stops[0]?.color ?? "#1e88e5";
          setActiveFill(firstColor);
          for (const st of normGrad.stops) {
            recordRecentColor(st.color);
          }
          setLastSampledColor(`grad:${normGrad.direction}`);
          showFillNotice(pick("💧 Gradasi disalin! Ketuk area untuk Fill.", "💧 Gradient copied! Tap a region to Fill."));
        } else {
          const sampled =
            colorHit.type === "text"
              ? colorHit.color
              : colorHit.fill && colorHit.fill !== "none"
                ? colorHit.fill
                : colorHit.stroke && colorHit.stroke !== "none"
                  ? colorHit.stroke
                  : "#202820";
          setActiveFillGradient(null);
          setActiveFill(sampled);
          setBrushColor(sampled);
          recordRecentColor(sampled);
          setLastSampledColor(sampled);
          showFillNotice(pick(`💧 Warna ${sampled.toUpperCase()} disalin! Siap untuk Fill / Kuas.`, `💧 Color ${sampled.toUpperCase()} copied! Ready for Fill / Brush.`));
        }
      } else {
        setActiveFillGradient(null);
        setActiveFill(canvasBackground);
        recordRecentColor(canvasBackground);
        setLastSampledColor(canvasBackground);
        showFillNotice(pick(`💧 Warna latar ${canvasBackground.toUpperCase()} disalin!`, `💧 Background ${canvasBackground.toUpperCase()} copied!`));
      }
      setActiveTool("fill");
      return;
    }

    if (activeTool === "eraser" && eraserMode === "object") {
      const position = getRawCoordinate(event);
      const target = findObjectAt(position, event.currentTarget);

      if (!target) return;

      const eraseRes = applyObjectEraser({
        objects,
        layers,
        targetId: target.id,
        protectBaseGrid: eraserProtectBaseGrid,
      });

      if (eraseRes.action === "protected-grid") {
        showFillNotice(
          pick(
            "Base Grid dilindungi — matikan 'Lindungi Garis & Base Grid' untuk menghapus sel grid.",
            "Base Grid is protected — turn off 'Protect Lines & Base Grid' to delete grid cells.",
          ),
        );
        return;
      }

      if (eraseRes.changed) {
        commitObjects(
          eraseRes.objects,
          eraseRes.action === "cleared-fill"
            ? pick("Warna sel grid dibersihkan", "Grid cell fill cleared")
            : pick("Objek dihapus dengan Eraser", "Object erased"),
        );
        clearFillNotice();
        clearSelection();
      }
      return;
    }

    if (activeTool === "fill") {
      if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;

      const position = getRawCoordinate(event);

      // Jika tool Fill mengetuk langsung pada objek Point/Dot, langsung timpa warna titik tersebut
      const hitPoint = [...objects].reverse().find((obj) => {
        if (obj.type !== "point") return false;
        const layer = layers.find((l) => l.id === obj.layerId);
        if (!layer || !layer.visible || layer.locked) return false;
        const hitRadius = Math.max(obj.size ?? 1.5, 2.2);
        return Math.hypot(position.x - obj.x, position.y - obj.y) <= hitRadius;
      });
      const resolvedFill = activeFillGradient
        ? (activeFillGradient.stops[0]?.color ?? "#1e88e5")
        : activeFill;
      if (hitPoint && hitPoint.type === "point" && (resolvedFill !== "none" || activeFillGradient)) {
        const next = objects.map((obj) =>
          obj.id === hitPoint.id
            ? { ...obj, fill: resolvedFill, fillGradient: activeFillGradient, opacity: activeOpacity }
            : obj,
        );
        commitObjects(next, "Warna titik diubah");
        clearFillNotice();
        clearSelection();
        return;
      }

      // Fast path: jika klik berada di dalam kotak (RectangleObject) yang tidak dipotong
      // oleh garis/bentuk lain, langsung isi warna kotak tersebut (< 1 ms, instan di grid 5 mm).
      const visibleLayerIds = new Set(
        layers.filter((l) => l.visible).map((l) => l.id),
      );
      const hitRect = [...objects]
        .reverse()
        .find((obj) => {
          if (obj.type !== "rectangle") return false;
          const layer = layers.find((l) => l.id === obj.layerId);
          if (!layer || !layer.visible || layer.locked) return false;
          const rot = getRotation(obj);
          const localPt =
            rot !== 0
              ? rotatePoint(
                  position.x,
                  position.y,
                  getPivot(obj).x,
                  getPivot(obj).y,
                  -rot,
                )
              : position;
          return (
            localPt.x > obj.x + 0.05 &&
            localPt.x < obj.x + obj.width - 0.05 &&
            localPt.y > obj.y + 0.05 &&
            localPt.y < obj.y + obj.height - 0.05
          );
        });

      if (hitRect && hitRect.type === "rectangle" && getRotation(hitRect) === 0) {
        const innerMinX = hitRect.x + 0.05;
        const innerMaxX = hitRect.x + hitRect.width - 0.05;
        const innerMinY = hitRect.y + 0.05;
        const innerMaxY = hitRect.y + hitRect.height - 0.05;

        const hasCrossingObject = objects.some((other) => {
          if (other.id === hitRect.id) return false;
          if (other.layerId && !visibleLayerIds.has(other.layerId)) return false;
          if (other.type === "point" || other.type === "text" || other.type === "brush") return false;
          if (other.type === "polygon" && other.stroke === "none") return false;
          const b = getObjectBounds(other);
          return !(
            b.maxX <= innerMinX ||
            b.minX >= innerMaxX ||
            b.maxY <= innerMinY ||
            b.minY >= innerMaxY
          );
        });

        if (!hasCrossingObject) {
          const mirrorPts = getMirrorPoints(position, mirrorMode, width, height);
          const targetRectIds = new Set<string>([hitRect.id]);

          if (mirrorMode !== "off") {
            for (const mpt of mirrorPts.slice(1)) {
              const mRect = [...objects].reverse().find((obj) => {
                if (obj.type !== "rectangle" || getRotation(obj) !== 0) return false;
                const layer = layers.find((l) => l.id === obj.layerId);
                if (!layer || !layer.visible || layer.locked) return false;
                return (
                  mpt.x > obj.x + 0.05 &&
                  mpt.x < obj.x + obj.width - 0.05 &&
                  mpt.y > obj.y + 0.05 &&
                  mpt.y < obj.y + obj.height - 0.05
                );
              });
              if (mRect) targetRectIds.add(mRect.id);
            }
          }

          const next = objects.map((obj) =>
            targetRectIds.has(obj.id)
              ? { ...obj, fill: resolvedFill, fillGradient: activeFillGradient, opacity: activeOpacity }
              : obj,
          );
          commitObjects(
            next,
            activeFill === "none"
              ? "Isi kotak dihapus"
              : targetRectIds.size > 1
                ? `Kotak diisi warna (${targetRectIds.size}× Mirror)`
                : "Kotak diisi warna",
          );
          clearFillNotice();
          clearSelection();
          return;
        }
      }

      const fillResult = safeRunRegionFill(() =>
        findEnclosedRegionAt(position, objects, layers),
      );
      const regionPoints = fillResult.ok ? fillResult.points : null;
      if (!regionPoints || regionPoints.length < 3) {
        const directTarget = [...objects].reverse().find((obj) => {
          if (obj.layerId && !visibleLayerIds.has(obj.layerId)) return false;
          const layer = layers.find((l) => l.id === obj.layerId);
          if (layer && layer.locked) return false;
          if (obj.type === "circle") {
            return Math.hypot(position.x - obj.cx, position.y - obj.cy) <= obj.radius;
          }
          if (obj.type === "rectangle") {
            return (
              position.x >= obj.x &&
              position.x <= obj.x + obj.width &&
              position.y >= obj.y &&
              position.y <= obj.y + obj.height
            );
          }
          if (obj.type === "polygon") {
            return pointInPolygon(position, obj.points);
          }
          return false;
        });
        if (!directTarget) {
          showFillNotice(
            fillResult.reason === "error"
              ? "Area Fill gagal diproses — coba ketuk ulang."
              : "Area belum tertutup rapat — cek sambungan garis.",
          );
          return;
        }
        const next = objects.map((obj) =>
          obj.id === directTarget.id
            ? { ...obj, fill: resolvedFill, fillGradient: activeFillGradient, opacity: activeOpacity }
            : obj,
        );
        commitObjects(
          next,
          activeFill === "none" ? "Isi bidang dihapus" : "Bidang diisi warna",
        );
        clearFillNotice();
        clearSelection();
        return;
      }

      const targetArea = polygonArea(regionPoints);
      let existingFillIndex = -1;
      for (let idx = objects.length - 1; idx >= 0; idx--) {
        const obj = objects[idx];
        if (
          obj.type !== "polygon" ||
          obj.stroke !== "none" ||
          obj.layerId !== activeLayerId
        ) {
          continue;
        }
        if (!pointInPolygon(position, obj.points)) continue;
        const area = polygonArea(obj.points);
        if (Math.abs(area - targetArea) <= Math.max(targetArea * 0.05, 0.2)) {
          existingFillIndex = idx;
          break;
        }
      }

      if (existingFillIndex !== -1) {
        if (activeFill === "none") {
          const next = objects.filter((_, idx) => idx !== existingFillIndex);
          commitObjects(next, "Isi bidang dihapus");
        } else {
          const next = objects.map((obj, idx) =>
            idx === existingFillIndex
              ? { ...obj, fill: resolvedFill, fillGradient: activeFillGradient, opacity: activeOpacity }
              : obj,
          );
          commitObjects(next, "Warna bidang diubah");
        }
        clearFillNotice();
        clearSelection();
        return;
      }

      if (activeFill === "none") return;

      const regionPoly: DocumentObject = {
        id: generateUuid(),
        type: "polygon",
        layerId: activeLayerId,
        points: regionPoints,
        fill: resolvedFill,
        fillGradient: activeFillGradient,
        stroke: "none",
        strokeWidth: 0,
        opacity: activeOpacity,
      };

      // Sisipkan tepat di atas bidang berwarna yang sudah ada di titik klik (agar belahan baru
      // tidak tertimpa warna lama di bawahnya), tetapi tetap di bawah garis pembelah di atasnya.
      const mirroredFills = expandObjectWithMirror(
        regionPoly,
        mirrorMode,
        width,
        height,
        generateUuid,
      );
      let insertAfterIdx = -1;
      for (let idx = objects.length - 1; idx >= 0; idx--) {
        const obj = objects[idx];
        if (obj.layerId && !visibleLayerIds.has(obj.layerId)) continue;
        const hasVisibleFill =
          (obj.type === "polygon" || obj.type === "rectangle" || obj.type === "circle") &&
          obj.fill &&
          obj.fill !== "none";
        if (!hasVisibleFill) continue;
        let contains = false;
        if (obj.type === "polygon") {
          contains = pointInPolygon(position, obj.points);
        } else if (obj.type === "rectangle") {
          contains =
            position.x >= obj.x &&
            position.x <= obj.x + obj.width &&
            position.y >= obj.y &&
            position.y <= obj.y + obj.height;
        } else if (obj.type === "circle") {
          contains = Math.hypot(position.x - obj.cx, position.y - obj.cy) <= obj.radius;
        }
        if (contains) {
          insertAfterIdx = idx;
          break;
        }
      }
      const nextObjects =
        insertAfterIdx >= 0
          ? [
              ...objects.slice(0, insertAfterIdx + 1),
              ...mirroredFills,
              ...objects.slice(insertAfterIdx + 1),
            ]
          : [...mirroredFills, ...objects];
      commitObjects(
        nextObjects,
        mirroredFills.length > 1
          ? `Bidang diisi warna (${mirroredFills.length}× Mirror)`
          : "Bidang diisi warna",
      );
      clearFillNotice();
      clearSelection();
      return;
    }

    if (activeTool === "polygon") {
      if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;

      const position = snapToGrid(getRawCoordinate(event));
      const rect = event.currentTarget.getBoundingClientRect();
      const closeTolerance = (HIT_TOLERANCE_PX * width) / rect.width;

      if (
        polygonPoints.length >= 3 &&
        Math.hypot(
          position.x - polygonPoints[0].x,
          position.y - polygonPoints[0].y,
        ) <= closeTolerance
      ) {
        const polygon: DocumentObject = {
          id: generateUuid(),
          type: "polygon",
          layerId: activeLayerId,
          points: polygonPoints.map((point) => ({ ...point })),
          fill: activeFillGradient ? (activeFillGradient.stops[0]?.color ?? "#1e88e5") : activeFill,
          fillGradient: activeFillGradient,
          stroke: activeStroke,
          strokeWidth: activeStrokeWidth,
          opacity: activeOpacity,
          blendMode: activeBlendMode,
        };

        const mirroredPolys = expandObjectWithMirror(polygon, mirrorMode, width, height, generateUuid);
        commitObjects([...objects, ...mirroredPolys], mirroredPolys.length > 1 ? `Polygon dibuat (${mirroredPolys.length}× Mirror)` : "Polygon dibuat");
        selectOnly(polygon.id);
        setPolygonPoints([]);
        setPolygonPreview(null);
        return;
      }

      const lastPoint = polygonPoints[polygonPoints.length - 1];

      if (
        lastPoint &&
        lastPoint.x === position.x &&
        lastPoint.y === position.y
      ) {
        return;
      }

      setPolygonPoints((current) => [...current, position]);
      setPolygonPreview(position);
      return;
    }

    if (activeTool === "line" && autoHatchLine) {
      if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;
      createAutoHatchLineAtTap(getRawCoordinate(event));
      return;
    }

    if (activeTool === "arc") {
      if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;

      if (autoExtendArc) {
        const rawPos = getRawCoordinate(event);
        createAutoExtendArcAtTap(rawPos);
        return;
      }

      const position = snapToGrid(getRawCoordinate(event));

      if (!arcStart) {
        setArcStart(position);
        setArcPreview(position);
        return;
      }

      if (!arcEnd) {
        // Threshold minimal saat Snap ON = gridSpacing; OFF = bebas.
        const minDist = snapEnabled ? gridSpacingMm : 0.5;
        if (Math.hypot(position.x - arcStart.x, position.y - arcStart.y) < minDist) {
          return;
        }

        setArcEnd(position);
        return;
      }

      if (!getArcGeometry(arcStart, position, arcEnd)) {
        return;
      }

      const arc: DocumentObject = {
        id: generateUuid(),
        type: "arc",
        layerId: activeLayerId,
        x1: arcStart.x,
        y1: arcStart.y,
        xm: position.x,
        ym: position.y,
        x2: arcEnd.x,
        y2: arcEnd.y,
        fill: "none",
        stroke: activeStroke === "none" ? "#202820" : activeStroke,
        strokeWidth: activeStrokeWidth,
        opacity: activeOpacity,
        blendMode: activeBlendMode,
      };

      const mirroredArcs = expandObjectWithMirror(arc, mirrorMode, width, height, generateUuid);
      commitObjects([...objects, ...mirroredArcs], mirroredArcs.length > 1 ? `Arc dibuat (${mirroredArcs.length}× Mirror)` : "Arc dibuat");
      selectOnly(arc.id);
      setArcStart(null);
      setArcEnd(null);
      setArcPreview(null);
      return;
    }

    if (activeTool === "text") {
      if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;

      const rawPos = getRawCoordinate(event);
      const hitText = [...objects]
        .reverse()
        .find((obj) => {
          if (obj.type !== "text") return false;
          const layer = layers.find((l) => l.id === obj.layerId);
          if (layer && (!layer.visible || layer.locked)) return false;
          const approxW = Math.max(12, obj.content.length * obj.fontSize * 0.6);
          const approxH = Math.max(8, obj.fontSize * 1.2);
          return (
            rawPos.x >= obj.x - 4 &&
            rawPos.x <= obj.x + approxW + 4 &&
            rawPos.y >= obj.y - approxH &&
            rawPos.y <= obj.y + 6
          );
        });

      if (hitText && hitText.type === "text") {
        selectOnly(hitText.id);
        setTextModal({
          mode: "edit",
          id: hitText.id,
          x: hitText.x,
          y: hitText.y,
          content: hitText.content,
          fontSize: hitText.fontSize,
          color: hitText.color,
        });
        return;
      }

      const position = snapToGrid(rawPos);
      setTextModal({
        mode: "create",
        x: position.x,
        y: position.y,
        content: "",
        fontSize: 10,
        color: activeFill !== "none" ? activeFill : (activeStroke !== "none" ? activeStroke : "#202820"),
      });
      return;
    }

    if (activeTool !== "point") return;
    if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;

    const position = snapToGrid(getRawCoordinate(event));
    const pointColor =
      activeFill !== "none"
        ? activeFill
        : activeStroke !== "none"
          ? activeStroke
          : "#202820";

    // Jika mengetuk tepat di atas titik yang sudah ada, timpa warna/bentuk titik lama (tidak menumpuk duplikat)
    const mirrorCoords = getMirrorPoints(position, mirrorMode, width, height);
    const replaceIds = new Set<string>();
    const hitTol = Math.max(pointSize, 2.0);
    for (const mc of mirrorCoords) {
      const existingPt = [...objects].reverse().find((obj) => {
        if (obj.type !== "point") return false;
        const layer = layers.find((l) => l.id === obj.layerId);
        if (!layer || !layer.visible || layer.locked) return false;
        return Math.hypot(mc.x - obj.x, mc.y - obj.y) <= Math.max(obj.size ?? 1.5, hitTol);
      });
      if (existingPt) replaceIds.add(existingPt.id);
    }

    if (replaceIds.size > 0) {
      const next = objects.map((obj) =>
        replaceIds.has(obj.id) && obj.type === "point"
          ? {
              ...obj,
              fill: pointColor,
              size: pointSize,
              shape: pointShape,
              opacity: activeOpacity,
              blendMode: activeBlendMode,
            }
          : obj,
      );
      commitObjects(
        next,
        replaceIds.size > 1
          ? `Warna titik ditimpa (${replaceIds.size}× Mirror)`
          : "Warna titik ditimpa",
      );
      clearSelection();
      return;
    }

    const point: DocumentObject = {
      id: generateUuid(),
      type: "point",
      layerId: activeLayerId,
      x: position.x,
      y: position.y,
      size: pointSize,
      shape: pointShape,
      fill: activeFillGradient ? (activeFillGradient.stops[0]?.color ?? pointColor) : pointColor,
      fillGradient: activeFillGradient,
      opacity: activeOpacity,
      blendMode: activeBlendMode,
    };

    const mirroredPts = expandObjectWithMirror(point, mirrorMode, width, height, generateUuid);
    commitObjects([...objects, ...mirroredPts], mirroredPts.length > 1 ? `Point dibuat (${mirroredPts.length}× Mirror)` : "Point dibuat");
    clearSelection();
  }

  function handlePointerDown(event: PointerEvent<SVGSVGElement>) {
    if (pinchStateRef.current) return;
    if (
      activeRightDrawer !== null &&
      (activeTool === "brush" ||
        activeTool === "line" ||
        activeTool === "rectangle" ||
        activeTool === "circle" ||
        activeTool === "hand" ||
        (activeTool === "eraser" && eraserMode === "manual"))
    ) {
      setActiveRightDrawer(null);
    }
    if (activeTool === "hand") {
      const area = canvasAreaRef.current;
      if (!area) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      panStateRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        scrollLeft: area.scrollLeft,
        scrollTop: area.scrollTop,
      };
      setIsPanning(true);
      return;
    }

    if (activeTool === "brush") {
      if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      if (brushStraightLine) {
        const start = snapStraightBrushStart(getRawCoordinate(event), brushSize);
        setBrushPoints([start, start]);
        setDrawCrosshair(start);
      } else {
        const start = getUnclampedCoordinate(event);
        setBrushPoints([start]);
      }
      return;
    }

    if (activeTool === "eraser" && eraserMode === "manual") {
      if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      const start = getRawCoordinate(event);
      setEraserPoints([start]);
      return;
    }

    if (activeTool === "line") {
      if (autoHatchLine) return;
      if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);

      const start = snapToGrid(getRawCoordinate(event));
      setLineStart(start);
      setLinePreview(start);
      return;
    }

    if (activeTool === "rectangle" || activeTool === "circle") {
      if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);

      const start = snapToGrid(getRawCoordinate(event));
      setShapeStart(start);
      setShapePreview(start);
      return;
    }

    if (activeTool === "select") {
      const position = getRawCoordinate(event);
      if (selectedObject?.type === "arc" && selectedIds.length === 1) {
        const arcLayer = layers.find((l) => l.id === selectedObject.layerId);
        if (arcLayer && arcLayer.visible && !arcLayer.locked) {
          const rect = event.currentTarget.getBoundingClientRect();
          const handleTol = Math.max(4.5, (16 * width) / Math.max(1, rect.width));
          const rot = getRotation(selectedObject);
          const pivot = getPivot(selectedObject);
          const toScreenPt = (pt: Coordinate) =>
            rot !== 0 ? rotatePoint(pt.x, pt.y, pivot.x, pivot.y, rot) : pt;
          const handleCandidates: { key: "start" | "middle" | "end"; pt: Coordinate }[] = [
            { key: "middle", pt: toScreenPt({ x: selectedObject.xm, y: selectedObject.ym }) },
            { key: "start", pt: toScreenPt({ x: selectedObject.x1, y: selectedObject.y1 }) },
            { key: "end", pt: toScreenPt({ x: selectedObject.x2, y: selectedObject.y2 }) },
          ];
          const hitHandle = handleCandidates.find(
            (c) => Math.hypot(position.x - c.pt.x, position.y - c.pt.y) <= handleTol,
          );
          if (hitHandle) {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            setArcHandleDrag({
              objectId: selectedObject.id,
              handle: hitHandle.key,
              originalObjects: objects,
              changed: false,
            });
            return;
          }
        }
      }
      const object = findObjectAt(position, event.currentTarget);
      const isTouch = event.pointerType !== "mouse";
      pointerDownRef.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);

      // Marquee: drag pada area kosong.
      if (!object) {
        const marqueeLayer = currentLayer;
        if (event.shiftKey) {
          // Shift+click area kosong: tambah semua objek yang bisa dipilih.
          const ids = objects
            .filter((item) => {
              const layer = layers.find((entry) => entry.id === item.layerId);
              return layer && layer.visible && !layer.locked;
            })
            .map((item) => item.id);
          setSelectedIds((current) => Array.from(new Set([...current, ...ids])));
          setSelectedId((current) => current ?? ids[0] ?? null);
          return;
        }

        if (!marqueeLayer || !marqueeLayer.visible || marqueeLayer.locked) return;

        cancelPendingTap();
        setMarquee({ start: position, current: position });
        event.currentTarget.setPointerCapture(event.pointerId);
        return;
      }

      // Objek di layer tersembunyi/terkunci tidak bisa dipilih.
      const objectLayer = layers.find((layer) => layer.id === object.layerId);
      if (!objectLayer || !objectLayer.visible || objectLayer.locked) {
        cancelPendingTap();
        if (!event.shiftKey) clearSelection();
        return;
      }

      // Shift+click: tambah/keluarkan dari seleksi.
      if (event.shiftKey) {
        cancelPendingTap();
        toggleSelectedId(object.id);
        setDragState(null);
        return;
      }

      // Touch/pen: double-tap gesture.
      if (isTouch) {
        const now = Date.now();
        const isDouble =
          pendingTap !== null &&
          pendingTap.id === object.id &&
          now - pendingTap.time <= DOUBLE_TAP_MS &&
          Math.hypot(
            position.x - pendingTap.position.x,
            position.y - pendingTap.position.y,
          ) <= DOUBLE_TAP_SLOP_MM;

        if (isDouble) {
          commitPendingTapAsDouble(object.id);
          return;
        }

        // Tap pada objek lain: commit pending sebelumnya sebagai single-tap.
        if (pendingTap && pendingTap.id !== object.id) {
          const previousId = pendingTap.id;
          cancelPendingTap();
          selectOnly(previousId);
        }

        schedulePendingTap(object.id, position);
        setDragState(null);
        return;
      }

      // Mouse: klik biasa pada objek yang sudah terpilih = drag massal;
      // klik pada objek baru = pilih objek itu saja.
      cancelPendingTap();
      if (!selectedIds.includes(object.id)) {
        selectOnly(object.id);
      }

      const draggableIds = selectedIds.includes(object.id)
        ? selectedIds
        : [object.id];

      setDragState({
        object,
        start: position,
        originalObjects: cloneObjects(objects),
        selectedIds: draggableIds,
      });

      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }

  function handlePointerMove(event: PointerEvent<SVGSVGElement>) {
    if (pinchStateRef.current) return;
    if (activeTool === "hand" && panStateRef.current) {
      const area = canvasAreaRef.current;
      if (area) {
        const dx = event.clientX - panStateRef.current.startX;
        const dy = event.clientY - panStateRef.current.startY;
        area.scrollLeft = panStateRef.current.scrollLeft - dx;
        area.scrollTop = panStateRef.current.scrollTop - dy;
      }
      return;
    }

    if (rotationGestureRef.current) {
      handleRotateMove(event);
      return;
    }

    const position = getRawCoordinate(event);

    if (activeTool === "brush" && brushPoints.length > 0) {
      if (brushStraightLine) {
        const endPt = getStraightBrushEnd(brushPoints[0], position);
        setBrushPoints([brushPoints[0], endPt]);
        setDrawCrosshair(endPt);
        return;
      }
      const freePos = getUnclampedCoordinate(event);
      const last = brushPoints[brushPoints.length - 1];
      if (Math.hypot(freePos.x - last.x, freePos.y - last.y) >= 0.6) {
        setBrushPoints((prev) => [...prev, freePos]);
      }
      return;
    }

    if (activeTool === "eraser" && eraserMode === "manual" && eraserPoints.length > 0) {
      const last = eraserPoints[eraserPoints.length - 1];
      if (Math.hypot(position.x - last.x, position.y - last.y) >= 0.5) {
        setEraserPoints((prev) => [...prev, position]);
      }
      return;
    }

    if (activeTool === "polygon" && polygonPoints.length > 0) {
      const snapped = snapToGrid(position);
      setPolygonPreview(snapped);
      setDrawCrosshair(snapped);
      return;
    }

    if (activeTool === "line" && lineStart) {
      const endPt = getOctilinearEnd(lineStart, position);
      setLinePreview(endPt);
      setDrawCrosshair(endPt);
      return;
    }

    if (activeTool === "select" && arcHandleDrag) {
      const targetPt = snapEnabled
        ? snapToGrid(position)
        : { x: clamp(position.x, 0, width), y: clamp(position.y, 0, height) };
      setDrawCrosshair(targetPt);
      let didUpdate = false;
      const nextObjects = arcHandleDrag.originalObjects.map((obj) => {
        if (obj.id !== arcHandleDrag.objectId || obj.type !== "arc") return obj;
        const rot = getRotation(obj);
        const pivot = getPivot(obj);
        const localPt = rot !== 0 ? rotatePoint(targetPt.x, targetPt.y, pivot.x, pivot.y, -rot) : targetPt;
        const patched =
          arcHandleDrag.handle === "start"
            ? { ...obj, x1: localPt.x, y1: localPt.y }
            : arcHandleDrag.handle === "end"
              ? { ...obj, x2: localPt.x, y2: localPt.y }
              : { ...obj, xm: localPt.x, ym: localPt.y };
        if (
          !getArcGeometry(
            { x: patched.x1, y: patched.y1 },
            { x: patched.xm, y: patched.ym },
            { x: patched.x2, y: patched.y2 },
          )
        ) {
          return obj;
        }
        didUpdate = true;
        return patched;
      });
      if (didUpdate) {
        setObjects(nextObjects);
        if (!arcHandleDrag.changed) {
          setArcHandleDrag((prev) => (prev ? { ...prev, changed: true } : prev));
        }
      }
      return;
    }

    if (activeTool === "arc" && arcStart) {
      const snapped = snapToGrid(position);
      setArcPreview(snapped);
      setDrawCrosshair(snapped);
      return;
    }

    if (
      (activeTool === "rectangle" || activeTool === "circle") &&
      shapeStart
    ) {
      const snapped = snapToGrid(position);
      setShapePreview(snapped);
      setDrawCrosshair(snapped);
      return;
    }

    if (activeTool !== "select") return;

    // Marquee selection.
    if (marquee) {
      setMarquee({ ...marquee, current: position });
      return;
    }

    // Touch: gerakan signifikan membatalkan pending tap dan memulai drag.
    if (pendingTap && event.pointerType !== "mouse") {
      const moved = Math.hypot(
        position.x - pendingTap.position.x,
        position.y - pendingTap.position.y,
      );

      if (moved > DOUBLE_TAP_SLOP_MM) {
        const id = pendingTap.id;
        cancelPendingTap();

        const target = objects.find((item) => item.id === id);
        if (target) {
          const alreadySelected = selectedIds.includes(id);
          const draggableIds = alreadySelected ? selectedIds : [id];

          if (!alreadySelected) {
            selectOnly(id);
          }

          setDragState({
            object: target,
            start: pendingTap.position,
            originalObjects: cloneObjects(objects),
            selectedIds: draggableIds,
          });
        }
      }
    }

    if (!dragState) return;

    const rawDx = position.x - dragState.start.x;
    const rawDy = position.y - dragState.start.y;

    // Snap ON → snap ke gridSpacing; OFF → bebas (tanpa quantisasi tersembunyi).
    let dx: number, dy: number;
    if (snapEnabled) {
      const sp = gridSpacingMm;
      dx = sp > 0 && isFinite(sp) ? Math.round(rawDx / sp) * sp : rawDx;
      dy = sp > 0 && isFinite(sp) ? Math.round(rawDy / sp) * sp : rawDy;
    } else {
      dx = rawDx;
      dy = rawDy;
    }

    // Clamp terhadap bounds semua objek yang ikut drag.
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const id of dragState.selectedIds) {
      const target = dragState.originalObjects.find((object) => object.id === id);
      if (!target) continue;
      const bounds = getObjectBounds(target);
      minX = Math.min(minX, bounds.minX);
      maxX = Math.max(maxX, bounds.maxX);
      minY = Math.min(minY, bounds.minY);
      maxY = Math.max(maxY, bounds.maxY);
    }

    if (Number.isFinite(minX)) {
      dx = clamp(dx, -minX, width - maxX);
      dy = clamp(dy, -minY, height - maxY);
    }

    const dragIdSet = new Set(dragState.selectedIds);
    let movedObjects = dragState.originalObjects.map((object) =>
      dragIdSet.has(object.id)
        ? translateObjectScreen(object, dx, dy)
        : object,
    );
    const guides = computeAlignmentGuides(dragIdSet, movedObjects, width, height, 2.5);
    if (guides.snapDx !== 0 || guides.snapDy !== 0) {
      const snappedDx = Number.isFinite(minX)
        ? clamp(dx + guides.snapDx, -minX, width - maxX)
        : dx + guides.snapDx;
      const snappedDy = Number.isFinite(minY)
        ? clamp(dy + guides.snapDy, -minY, height - maxY)
        : dy + guides.snapDy;
      movedObjects = dragState.originalObjects.map((object) =>
        dragIdSet.has(object.id)
          ? translateObjectScreen(object, snappedDx, snappedDy)
          : object,
      );
    }
    setObjects(movedObjects);
    setAlignmentGuides(guides);
  }

  function handlePointerUp(event: PointerEvent<SVGSVGElement>) {
    pointerDownRef.current = false;
    setDrawCrosshair(null);
    setAlignmentGuides({ verticalX: null, horizontalY: null, snapDx: 0, snapDy: 0 });

    if (panStateRef.current) {
      panStateRef.current = null;
      setIsPanning(false);
      return;
    }

    if (rotationGestureRef.current) {
      handleRotateEnd();
      return;
    }

    if (activeTool === "brush" && brushPoints.length > 0) {
      let pts: Coordinate[];
      if (brushStraightLine) {
        const start = brushPoints[0];
        const end = getStraightBrushEnd(start, getRawCoordinate(event));
        brushEdgeSnapRef.current = null;
        setDrawCrosshair(null);
        if (Math.hypot(end.x - start.x, end.y - start.y) < 0.5) {
          setBrushPoints([]);
          return;
        }
        pts = [start, end];
      } else {
        const end = getUnclampedCoordinate(event);
        pts =
          Math.hypot(
            end.x - brushPoints[brushPoints.length - 1].x,
            end.y - brushPoints[brushPoints.length - 1].y,
          ) >= 0.3
            ? [...brushPoints, end]
            : brushPoints;
      }

      let targetLayerId = activeLayerId;
      let nextLayersForStroke = layers;
      let layerWasCreated = false;

      if (autoLightingLayer && brushLightingPreset !== "none") {
        const res = findOrCreateLightingLayer(layers, brushLightingPreset, generateUuid);
        targetLayerId = res.targetLayer.id;
        nextLayersForStroke = res.layers;
        layerWasCreated = res.created;
      }

      const effectiveBlur =
        brushLightingPreset !== "none" ||
        brushMode === "shadow" ||
        brushTexture === "glow" ||
        brushTexture === "spray"
          ? brushBlur
          : 0;

      const isInvertBrush = brushTexture === "invert";
      const routedToLightingLayer =
        !isInvertBrush && autoLightingLayer && brushLightingPreset !== "none";
      const effectiveTargetLayerId = isInvertBrush ? activeLayerId : targetLayerId;
      const effectiveStrokeColor = isInvertBrush
        ? computeInvertBlendColor(brushColor, canvasBackground)
        : brushColor;
      const strokeObj: DocumentObject = {
        id: generateUuid(),
        type: "brush",
        layerId: effectiveTargetLayerId,
        points: pts,
        stroke: effectiveStrokeColor,
        strokeWidth: brushSize,
        lineCap: brushStraightLine ? "butt" : "round",
        blur: isInvertBrush ? 0 : effectiveBlur,
        texture: brushTexture,
        textureIntensity: brushTextureIntensity,
        lightingPreset: isInvertBrush ? "none" : brushLightingPreset,
        opacity: isInvertBrush ? 1 : brushOpacity,
        // Mode Inversi memakai difference/exclusion langsung di layer kerja agar warna saling berbalik saat bertemu
        blendMode: isInvertBrush
          ? brushInvertSoft
            ? "exclusion"
            : "difference"
          : routedToLightingLayer
            ? "normal"
            : brushBlendMode,
      };
      const createdBaseStrokes: DocumentObject[] = [strokeObj];
      if (brushStraightLine && brushDualStripe && pts.length === 2) {
        const dualOff = computeDualStripeOffset(pts[0], pts[1], brushSize, brushDualSide);
        if (dualOff) {
          const secondStrokeColor = isInvertBrush
            ? computeInvertBlendColor(brushSecondColor, canvasBackground)
            : brushSecondColor;
          createdBaseStrokes.push({
            ...strokeObj,
            id: generateUuid(),
            points: [
              { x: clamp(pts[0].x + dualOff.x, 0, width), y: clamp(pts[0].y + dualOff.y, 0, height) },
              { x: clamp(pts[1].x + dualOff.x, 0, width), y: clamp(pts[1].y + dualOff.y, 0, height) },
            ],
            stroke: secondStrokeColor,
          });
        }
      }
      const mirroredStrokes = createdBaseStrokes.flatMap((baseObj) =>
        expandObjectWithMirror(baseObj, mirrorMode, width, height, generateUuid),
      );
      const nextObjectsForStroke = [...objects, ...mirroredStrokes];
      const strokeLabel = brushStraightLine
        ? brushDualStripe
          ? "Pita Kuas 2 Warna"
          : "Garis Kuas Lurus"
        : brushLightingPreset === "highlight"
          ? "Sorot Cahaya 3D"
          : brushLightingPreset === "rim"
            ? "Rim Light Tepi"
            : brushMode === "shadow"
              ? "Shadow 3D"
              : brushTexture !== "smooth"
                ? `Kuas ${brushTexture}`
                : "Goresan kuas";
      const mirrorFactor = Math.round(mirroredStrokes.length / createdBaseStrokes.length);
      const fullLabel =
        mirrorFactor > 1
          ? `${strokeLabel} (${mirrorFactor}× Mirror)`
          : `${strokeLabel} dibuat`;

      // Jangan membajak activeLayerId pengguna agar tool Fill/Garis tetap di layer kerja utamanya
      if (layerWasCreated) {
        commitDocumentState(nextObjectsForStroke, nextLayersForStroke, fullLabel);
      } else {
        commitObjects(nextObjectsForStroke, fullLabel);
      }
      setBrushPoints([]);
      return;
    }

    if (activeTool === "eraser" && eraserMode === "manual" && eraserPoints.length > 0) {
      const end = getRawCoordinate(event);
      let pts =
        Math.hypot(
          end.x - eraserPoints[eraserPoints.length - 1].x,
          end.y - eraserPoints[eraserPoints.length - 1].y,
        ) >= 0.3
          ? [...eraserPoints, end]
          : eraserPoints;
      if (pts.length === 1) {
        pts = [pts[0], { x: pts[0].x + 0.1, y: pts[0].y + 0.1 }];
      }

      // Bangun jalur eraser (termasuk Mirror jika aktif) tanpa menimpa kanvas dengan cat putih
      const mirrorSampleCount = getMirrorPoints(pts[0], mirrorMode, width, height).length;
      const eraserPaths: Coordinate[][] = Array.from({ length: mirrorSampleCount }, () => []);
      for (const pt of pts) {
        const mPts = getMirrorPoints(pt, mirrorMode, width, height);
        for (let mIdx = 0; mIdx < eraserPaths.length; mIdx++) {
          eraserPaths[mIdx].push(mPts[mIdx] ?? pt);
        }
      }

      const eraseRes = applyManualVectorEraser({
        objects,
        layers,
        eraserPaths,
        eraserSize,
        protectBaseGrid: eraserProtectBaseGrid,
        generateId: generateUuid,
      });

      if (eraseRes.changed) {
        commitObjects(
          eraseRes.objects,
          eraserPaths.length > 1
            ? pick(`Hapus manual (${eraserPaths.length}× Mirror)`, `Manual erase (${eraserPaths.length}× Mirror)`)
            : pick("Hapus manual", "Manual erase"),
        );
        clearFillNotice();
        clearSelection();
      } else if (eraseRes.protectedSkipped) {
        showFillNotice(
          pick(
            "Garis & Base Grid dilindungi — matikan 'Lindungi Garis & Base Grid' untuk menghapus garis.",
            "Lines & Base Grid protected — turn off 'Protect Lines & Base Grid' to erase lines.",
          ),
        );
      }
      setEraserPoints([]);
      return;
    }

    if (activeTool === "line" && lineStart) {
      const end = getOctilinearEnd(lineStart, getRawCoordinate(event));

      // Panjang minimal garis: saat Auto-Extend aktif cukup tarikan pendek >= 2 mm untuk tentukan arah!
      const minLineLen = autoExtendLine ? Math.min(2, Math.max(0.8, gridSpacingMm)) : snapEnabled ? gridSpacingMm : 0.5;
      if (Math.hypot(end.x - lineStart.x, end.y - lineStart.y) >= minLineLen) {
        const seg = autoExtendLine
          ? extendLineToBoundaries(lineStart, end, objects, width, height)
          : { x1: lineStart.x, y1: lineStart.y, x2: end.x, y2: end.y };
        const line: DocumentObject = {
          id: generateUuid(),
          type: "line",
          layerId: activeLayerId,
          x1: seg.x1,
          y1: seg.y1,
          x2: seg.x2,
          y2: seg.y2,
          stroke: activeStroke === "none" ? "#202820" : activeStroke,
          strokeWidth: activeStrokeWidth,
          opacity: activeOpacity,
          blendMode: activeBlendMode,
        };

        const mirroredLines = expandObjectWithMirror(line, mirrorMode, width, height, generateUuid);
        const baseLabel = autoExtendLine ? "Garis Auto-Extend" : "Line dibuat";
        commitObjects([...objects, ...mirroredLines], mirroredLines.length > 1 ? `${baseLabel} (${mirroredLines.length}× Mirror)` : baseLabel);
        selectOnly(line.id);
      }

      setLineStart(null);
      setLinePreview(null);
      return;
    }

    if (
      (activeTool === "rectangle" || activeTool === "circle") &&
      shapeStart
    ) {
      const end = snapToGrid(getRawCoordinate(event));
      const dx = end.x - shapeStart.x;
      const dy = end.y - shapeStart.y;

      if (activeTool === "rectangle") {
        const rectWidth = Math.abs(dx);
        const rectHeight = Math.abs(dy);

        // Ukuran minimal rectangle: Snap ON = gridSpacing; OFF = 0.5 mm.
        const minRectSize = snapEnabled ? gridSpacingMm : 0.5;
        if (rectWidth >= minRectSize && rectHeight >= minRectSize) {
          const rectangle: DocumentObject = {
            id: generateUuid(),
            type: "rectangle",
            layerId: activeLayerId,
            x: Math.min(shapeStart.x, end.x),
            y: Math.min(shapeStart.y, end.y),
            width: rectWidth,
            height: rectHeight,
            fill: activeFillGradient ? (activeFillGradient.stops[0]?.color ?? "#1e88e5") : activeFill,
            fillGradient: activeFillGradient,
            stroke: activeStroke,
            strokeWidth: activeStrokeWidth,
            opacity: activeOpacity,
            blendMode: activeBlendMode,
          };

          const mirroredRects = expandObjectWithMirror(rectangle, mirrorMode, width, height, generateUuid);
          commitObjects([...objects, ...mirroredRects], mirroredRects.length > 1 ? `Rectangle dibuat (${mirroredRects.length}× Mirror)` : "Rectangle dibuat");
          selectOnly(rectangle.id);
        }
      } else {
        const rawRadius = Math.hypot(dx, dy);
        const maxRadius = Math.min(
          shapeStart.x,
          width - shapeStart.x,
          shapeStart.y,
          height - shapeStart.y,
        );
        // Snap ON → radius kelipatan gridSpacing; OFF → radius persis seperti drag.
        const radius = snapEnabled
          ? Math.min(
              Math.round(rawRadius / gridSpacingMm) * gridSpacingMm,
              Math.floor(maxRadius / gridSpacingMm) * gridSpacingMm,
            )
          : Math.min(rawRadius, maxRadius);

        const minRadius = snapEnabled ? gridSpacingMm : 0.5;
        if (radius >= minRadius) {
          const circle: DocumentObject = {
            id: generateUuid(),
            type: "circle",
            layerId: activeLayerId,
            cx: shapeStart.x,
            cy: shapeStart.y,
            radius,
            fill: activeFillGradient ? (activeFillGradient.stops[0]?.color ?? "#1e88e5") : activeFill,
            fillGradient: activeFillGradient,
            stroke: activeStroke,
            strokeWidth: activeStrokeWidth,
            opacity: activeOpacity,
            blendMode: activeBlendMode,
          };

          const mirroredCircles = expandObjectWithMirror(circle, mirrorMode, width, height, generateUuid);
          commitObjects([...objects, ...mirroredCircles], mirroredCircles.length > 1 ? `Circle dibuat (${mirroredCircles.length}× Mirror)` : "Circle dibuat");
          selectOnly(circle.id);
        }
      }

      setShapeStart(null);
      setShapePreview(null);
      return;
    }

    if (activeTool === "select" && arcHandleDrag) {
      setDrawCrosshair(null);
      if (arcHandleDrag.changed) {
        commitObjects(objects, "Lengkungan kurva diubah");
      } else {
        setObjects(arcHandleDrag.originalObjects);
      }
      setArcHandleDrag(null);
      return;
    }

    if (activeTool === "select" && dragState) {
      const position = getRawCoordinate(event);
      const rawDx = position.x - dragState.start.x;
      const rawDy = position.y - dragState.start.y;

      // Snap ON → snap ke gridSpacing; OFF → bebas.
      let dx: number, dy: number;
      if (snapEnabled) {
        const sp = gridSpacingMm;
        dx = sp > 0 && isFinite(sp) ? Math.round(rawDx / sp) * sp : rawDx;
        dy = sp > 0 && isFinite(sp) ? Math.round(rawDy / sp) * sp : rawDy;
      } else {
        dx = rawDx;
        dy = rawDy;
      }

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;

      for (const id of dragState.selectedIds) {
        const target = dragState.originalObjects.find((object) => object.id === id);
        if (!target) continue;
        const bounds = getObjectBounds(target);
        minX = Math.min(minX, bounds.minX);
        maxX = Math.max(maxX, bounds.maxX);
        minY = Math.min(minY, bounds.minY);
        maxY = Math.max(maxY, bounds.maxY);
      }

      if (Number.isFinite(minX)) {
        dx = clamp(dx, -minX, width - maxX);
        dy = clamp(dy, -minY, height - maxY);
      }

      const nextObjects = dragState.originalObjects.map((object) =>
        dragState.selectedIds.includes(object.id)
          ? translateObjectScreen(object, dx, dy)
          : object,
      );

      const changed = dx !== 0 || dy !== 0;

      if (changed) {
        commitObjects(nextObjects, "Objek dipindahkan");
      } else {
        setObjects(dragState.originalObjects);
      }

      setDragState(null);
    }

    // Marquee selesai: pilih objek yang beririsan dengan area.
    if (marquee) {
      const left = Math.min(marquee.start.x, marquee.current.x);
      const right = Math.max(marquee.start.x, marquee.current.x);
      const top = Math.min(marquee.start.y, marquee.current.y);
      const bottom = Math.max(marquee.start.y, marquee.current.y);

      const ids = objects
        .filter((object) => {
          if (object.layerId !== activeLayerId) return false;

          const bounds = getObjectBounds(object);
          return (
            bounds.minX <= right &&
            bounds.maxX >= left &&
            bounds.minY <= bottom &&
            bounds.maxY >= top
          );
        })
        .map((object) => object.id);

      setMarquee(null);
      setSelectedIds(ids);
      setSelectedId(ids[0] ?? null);
    }
  }

  function cancelInteraction() {
    pointerDownRef.current = false;
    if (dragState) {
      setObjects(dragState.originalObjects);
    }

    cancelPendingTap();
    handleRotateCancel();
    setMarquee(null);
    setLineStart(null);
    setLinePreview(null);
    setShapeStart(null);
    setShapePreview(null);
    setPolygonPoints([]);
    setPolygonPreview(null);
    setArcStart(null);
    setArcEnd(null);
    setArcPreview(null);
    setBrushPoints([]);
    setEraserPoints([]);
    setDrawCrosshair(null);
    setAlignmentGuides({ verticalX: null, horizontalY: null, snapDx: 0, snapDy: 0 });
    panStateRef.current = null;
    setIsPanning(false);
    clearSelection();
    if (arcHandleDrag) {
      setObjects(arcHandleDrag.originalObjects);
      setArcHandleDrag(null);
      setDrawCrosshair(null);
    }
    setDragState(null);
  }



  function handleApplyAuto3DShading() {
    const visibleLayerIds = new Set(
      layers.filter((l) => l.visible && !l.locked).map((l) => l.id),
    );
    const targetIds = new Set(
      selectedIds.length > 0
        ? selectedIds
        : objects
            .filter((o) => !o.layerId || visibleLayerIds.has(o.layerId))
            .map((o) => o.id),
    );
    if (targetIds.size === 0) return;

    const result = computeAuto3DShading(objects, layers, targetIds, {
      lightDirId: fxLightDir,
      mode: fxShadingMode,
      intensity: fxShadingIntensity,
      shadowDistanceMm: fxShadowDist,
      genId: generateUuid,
    });
    if (result.shadedCount === 0 && result.createdEffectsCount === 0) return;

    const dirLabel =
      LIGHT_DIRECTION_PRESETS.find((d) => d.id === fxLightDir)?.icon ?? "↖";
    commitDocumentState(
      result.objects,
      result.layers,
      `Auto-Shading 3D (${dirLabel}) diterapkan`,
    );
  }

  function handleApplyDynamicDeform() {
    const visibleLayerIds = new Set(
      layers.filter((l) => l.visible && !l.locked).map((l) => l.id),
    );
    const targetIds = new Set(
      selectedIds.length > 0
        ? selectedIds
        : objects
            .filter((o) => !o.layerId || visibleLayerIds.has(o.layerId))
            .map((o) => o.id),
    );
    if (targetIds.size === 0) return;

    const next = applyDynamicPatternDeformation(objects, targetIds, {
      mode: fxDeformMode,
      strength: fxDeformStrength,
      frequency: fxDeformFreq,
      canvasWidth: width,
      canvasHeight: height,
    });
    const modeLabel =
      DYNAMIC_DEFORM_MODES.find((m) => m.id === fxDeformMode)?.label ?? "Deformasi Optik";
    commitObjects(next, `Deformasi ${modeLabel} diterapkan`);
  }

  function handleProportionalRepeat() {
    if (selectedObjects.length === 0) return;
    const generated = generateProportionalRepeat(selectedObjects, {
      mode: propRepeatMode,
      cols: propRepeatCols,
      rows: propRepeatRows,
      gapMm: propRepeatGap,
      steps: propRepeatSteps,
      scalePercent: propRepeatScalePct,
      canvasWidth: width,
      canvasHeight: height,
      genId: generateUuid,
    });
    if (generated.length === 0) return;
    const labelMap: Record<ProportionalRepeatMode, string> = {
      grid: `Duplikasi Grid ${propRepeatCols}×${propRepeatRows}`,
      "step-scale": `Duplikasi Skala ${propRepeatScalePct}% (${propRepeatSteps}×)`,
      radial: `Duplikasi Putar (${propRepeatSteps}×)`,
    };
    commitObjects([...objects, ...generated], `${labelMap[propRepeatMode]} (+${generated.length} obj)`);
  }

  function handleAutoTilePattern() {
    if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;
    const baseObjs =
      selectedIds.length > 0
        ? objects.filter((o) => selectedIds.includes(o.id))
        : objects.slice(-1);
    if (baseObjs.length === 0) return;
    const tiled = generateAutoTilePattern(baseObjs, width, height, gridSpacingMm, generateUuid);
    if (tiled.length === 0) return;
    commitObjects([...objects, ...tiled], `Auto Pattern (${tiled.length} objek)`);
  }

  async function handleAiVisionTrace() {
    if (!refImageUrl || aiTraceBusy) return;
    if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;
    setAiTraceBusy(true);
    setAiTraceError(null);
    try {
      const aiResult = await aiTraceImageToVectorObjects(refImageUrl, {
        canvasWidth: width,
        canvasHeight: height,
        gridSpacingMm,
        layerId: activeLayerId,
        strokeColor: activeStroke !== "none" ? activeStroke : "#202820",
        strokeWidth: activeStrokeWidth,
        pointShape,
        includeColors: aiIncludeColors,
        genId: generateUuid,
      });
      if (aiResult.modeUsed === "modular_grid" && aiResult.recommendedGrid) {
        const rg = aiResult.recommendedGrid;
        setShowGrid(true);
        setGridStyle(rg.style);
        const convertedSpacing = gridUnit === "cm" ? rg.spacingMm / 10 : rg.spacingMm;
        if (convertedSpacing > 0) setGridSpacing(convertedSpacing);
        if (rg.radialSpokes && rg.radialSpokes >= 8 && rg.radialSpokes <= 48) {
          setRadialSpokes(rg.radialSpokes);
        }
      }
      if (aiResult.objects.length > 0) {
        commitObjects(
          [...objects, ...aiResult.objects],
          aiResult.modeUsed === "artwork_trace"
            ? `AI Hybrid → Sketsa Vektor Halus (${aiResult.objects.length} garis)`
            : `AI Vision → Pola Geometris + Grid (${aiResult.objects.length} objek)`,
        );
        if (aiIncludeColors) {
          setRefImageVisible(false);
        } else {
          setRefImageOpacity((prev) => (prev > 0.35 ? 0.28 : prev));
          setRefImageVisible(true);
        }
        setActiveRightDrawer(null);
      } else {
        setAiTraceError("Tidak ada pola geometris yang terdeteksi dari gambar ini.");
      }
    } catch (err) {
      setAiTraceError(
        err instanceof Error ? err.message : "Gagal menganalisis gambar dengan AI.",
      );
    } finally {
      setAiTraceBusy(false);
    }
  }

  async function handleTraceRefImageToVector() {
    if (!refImageUrl || tracingImage) return;
    if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;
    setTracingImage(true);
    try {
      const traced = await traceImageToVectorObjects(refImageUrl, {
        mode: traceMode,
        sensitivity: traceSensitivity,
        canvasWidth: width,
        canvasHeight: height,
        gridSpacingMm,
        layerId: activeLayerId,
        strokeColor: activeStroke !== "none" ? activeStroke : "#202820",
        strokeWidth: activeStrokeWidth,
        pointShape,
        includeColors: aiIncludeColors,
        genId: generateUuid,
      });
      if (traced.length > 0) {
        const modeLabel =
          traceMode === "contour"
            ? "Garis Kontur"
            : traceMode === "grid-rect"
              ? "Mozaik Grid"
              : "Titik Halftone";
        commitObjects(
          [...objects, ...traced],
          `Konversi Gambar → ${modeLabel} (${traced.length} vektor)`,
        );
        if (aiIncludeColors) {
          setRefImageVisible(false);
        } else {
          setRefImageOpacity((prev) => (prev > 0.35 ? 0.28 : prev));
          setRefImageVisible(true);
        }
        setActiveRightDrawer(null);
      }
    } catch (err) {
      console.warn("[imageToVector] Gagal mengonversi gambar:", err);
    } finally {
      setTracingImage(false);
    }
  }

  function handleSmartGroupByColor() {
    if (objects.length === 0) return;
    const grouped = smartGroupObjectsByColor(objects, generateUuid);
    setLayers(grouped.layers);
    setActiveLayerId(grouped.layers[grouped.layers.length - 1].id);
    commitObjects(grouped.objects, `Smart Grouping (${grouped.layers.length} layer warna)`);
  }

  function handleGenerateRadialFan() {
    if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;
    const strokeCol = activeStroke !== "none" ? activeStroke : "#202820";
    const lines = generateRadialFanLines(width, height, radialSpokes, strokeCol, activeStrokeWidth, activeLayerId, generateUuid);
    commitObjects([...objects, ...lines], `Pola Radial Kipas (${lines.length} garis)`);
  }

  function handleToolChange(tool: Tool) {
    cancelInteraction();
    if (tool === activeTool) {
      if (tool === "brush" || tool === "point" || tool === "eraser" || tool === "line" || tool === "rectangle" || tool === "circle" || tool === "arc" || tool === "polygon") {
        setActiveRightDrawer((prev) => (prev === "brush" ? null : "brush"));
      }
      return;
    }
    if (tool === "fill" && activeFill === "none") {
      setActiveFill("#4d4d4d");
    }
    // Auto-close panel saat berpindah tool agar kanvas langsung lega di HP/desktop.
    setActiveRightDrawer(null);
    setActiveTool(tool);
  }

  // --- Stage 3.2: Handlers untuk Grid Settings (validasi ketat) ---
  function handleGridSpacingChange(raw: string) {
    if (raw.trim() === "") return;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) return;
    setGridSpacing(value);
  }

  function handleGridUnitChange(newUnit: "mm" | "cm") {
    if (newUnit === gridUnit) return;
    // Konversi nilai agar jarak fisik tetap sama saat satuan berganti.
    const factor = newUnit === "cm" ? 1 / 10 : 10;
    setGridSpacing((prev) => prev * factor);
    setGridUnit(newUnit);
  }

  function updateSelectedGeometry(field: string, raw: string) {
    if (!selectedId || selectedLayer?.locked) return;

    const value = Number(raw);
    if (!Number.isFinite(value)) return;

    // Stage 3.2 — Snap ON: nilai dibulatkan ke kelipatan gridSpacing.
    // Snap OFF: interval 0,5 mm (POSITION_INTERVAL_MM) tetap dipakai untuk
    // input posisi sesuai batasan Master (snapping dasar input posisi tidak diubah).
    const sp = gridSpacingMm;
    const step = snapEnabled && sp > 0 && isFinite(sp) ? sp : POSITION_INTERVAL_MM;
    const snap = (n: number) => Math.round(n / step) * step;
    const clamp = (n: number, min: number, max: number) =>
      Math.min(Math.max(n, min), max);
    // Minimum geometri = step (gridSpacing saat Snap ON, 0,5 mm saat OFF).
    const geomMin = step;

    // Stage 3.3 A — Pivot follow-up: geser pivotX/pivotY sebesar delta
    // perubahan posisi agar pivot tetap relatif terhadap objek (tidak dipaksa
    // kembali ke pusat). Dipakai untuk field posisional (x/y/cx/cy).
    function getOldValue(obj: DocumentObject, key: "x" | "y" | "cx" | "cy"): number | undefined {
      if (key === "x" && "x" in obj) return obj.x as number;
      if (key === "y" && "y" in obj) return obj.y as number;
      if (key === "cx" && "cx" in obj) return obj.cx as number;
      if (key === "cy" && "cy" in obj) return obj.cy as number;
      return undefined;
    }
    function shiftPivotBy(
      obj: DocumentObject,
      key: "x" | "y" | "cx" | "cy",
      newValue: number,
    ): DocumentObject {
      const oldValue = getOldValue(obj, key);
      if (typeof oldValue !== "number") return { ...obj, [key]: newValue } as DocumentObject;
      const delta = newValue - oldValue;
      if (
        delta !== 0 &&
        typeof obj.pivotX === "number" &&
        typeof obj.pivotY === "number" &&
        Number.isFinite(obj.pivotX) &&
        Number.isFinite(obj.pivotY)
      ) {
        const axis: "x" | "y" = key === "x" || key === "cx" ? "x" : "y";
        return {
          ...obj,
          [key]: newValue,
          pivotX: obj.pivotX + (axis === "x" ? delta : 0),
          pivotY: obj.pivotY + (axis === "y" ? delta : 0),
        } as DocumentObject;
      }
      return { ...obj, [key]: newValue } as DocumentObject;
    }

    const next = objects.map((object) => {
      if (object.id !== selectedId) return object;

      if (object.type === "point") {
        if (field === "x") return shiftPivotBy(object, "x", clamp(snap(value), 0, width));
        if (field === "y") return shiftPivotBy(object, "y", clamp(snap(value), 0, height));
      }

      if (object.type === "line") {
        // Tahap 1A — Pivot follow-up untuk Line: geser pivot eksplisit sebesar
        // perubahan titik tengah line, deltaPivot = ((newX1-oldX1)+(newX2-oldX2))/2.
        // Karena update per-field, hanya satu endpoint yang berubah per commit
        // (delta endpoint lain = 0), sehingga pergeseran = delta/2 pada sumbu field.
        // Hanya bila pivotX & pivotY keduanya finite; pivot baru TIDAK dibuat.
        const hasExplicitPivot =
          typeof object.pivotX === "number" &&
          typeof object.pivotY === "number" &&
          Number.isFinite(object.pivotX) &&
          Number.isFinite(object.pivotY);
        const withLinePivot = (patched: DocumentObject, axis: "x" | "y", delta: number): DocumentObject => {
          if (!hasExplicitPivot) return patched;
          return axis === "x"
            ? { ...patched, pivotX: (object.pivotX as number) + delta }
            : { ...patched, pivotY: (object.pivotY as number) + delta };
        };
        if (field === "x1") {
          const v = clamp(snap(value), 0, width);
          return withLinePivot({ ...object, x1: v }, "x", (v - object.x1) / 2);
        }
        if (field === "y1") {
          const v = clamp(snap(value), 0, height);
          return withLinePivot({ ...object, y1: v }, "y", (v - object.y1) / 2);
        }
        if (field === "x2") {
          const v = clamp(snap(value), 0, width);
          return withLinePivot({ ...object, x2: v }, "x", (v - object.x2) / 2);
        }
        if (field === "y2") {
          const v = clamp(snap(value), 0, height);
          return withLinePivot({ ...object, y2: v }, "y", (v - object.y2) / 2);
        }
      }

      if (object.type === "rectangle") {
        if (field === "x") return shiftPivotBy(object, "x", clamp(snap(value), 0, width - object.width));
        if (field === "y") return shiftPivotBy(object, "y", clamp(snap(value), 0, height - object.height));
        if (field === "width") return { ...object, width: clamp(snap(value), geomMin, width - object.x) };
        if (field === "height") return { ...object, height: clamp(snap(value), geomMin, height - object.y) };
      }

      if (object.type === "circle") {
        if (field === "cx") return shiftPivotBy(object, "cx", clamp(snap(value), object.radius, width - object.radius));
        if (field === "cy") return shiftPivotBy(object, "cy", clamp(snap(value), object.radius, height - object.radius));

        if (field === "radius") {
          // Max radius diklik ke boundaries dokumen; snapping (jika ON) kelipatan gridSpacing.
          const rawMax = Math.min(object.cx, width - object.cx, object.cy, height - object.cy);
          const maxRadius = step > 0
            ? Math.floor(rawMax / step) * step
            : rawMax;
          if (maxRadius < geomMin) return object;
          return { ...object, radius: clamp(snap(value), geomMin, maxRadius) };
        }
      }

      if (object.type === "text") {
        if (field === "x") return shiftPivotBy(object, "x", clamp(snap(value), 0, width));
        if (field === "y") return shiftPivotBy(object, "y", clamp(snap(value), 0, height));
      }

      return object;
    });

    if (JSON.stringify(next) !== JSON.stringify(objects)) {
      commitObjects(next, `Properti ${field} diubah`);
    }
  }

  // Stage 3.3 B — Edit koordinat Arc melalui Properties Panel.
  // Validasi: nilai harus finite, kurva tidak boleh degeneratif (koliner).
  // Jika validasi gagal, geometri lama dipertahankan (tidak rusak).
  function updateSelectedArc(field: string, raw: string) {
    if (!selectedId || selectedLayer?.locked) return;
    if (raw.trim() === "") return;

    const value = Number(raw);
    if (!Number.isFinite(value)) return;

    // Konsisten dengan aturan input posisi: Snap ON → kelipatan gridSpacing;
    // OFF → interval 0,5 mm (POSITION_INTERVAL_MM).
    const sp = gridSpacingMm;
    const step = snapEnabled && sp > 0 && isFinite(sp) ? sp : POSITION_INTERVAL_MM;
    const snap = (n: number) => Math.round(n / step) * step;
    const clamp = (n: number, min: number, max: number) =>
      Math.min(Math.max(n, min), max);

    const next = objects.map((object) => {
      if (object.id !== selectedId || object.type !== "arc") return object;

      const v =
        field === "x1" || field === "x2" || field === "xm"
          ? clamp(snap(value), 0, width)
          : clamp(snap(value), 0, height);

      let patched: DocumentObject;
      switch (field) {
        case "x1": patched = { ...object, x1: v }; break;
        case "y1": patched = { ...object, y1: v }; break;
        case "xm": patched = { ...object, xm: v }; break;
        case "ym": patched = { ...object, ym: v }; break;
        case "x2": patched = { ...object, x2: v }; break;
        case "y2": patched = { ...object, y2: v }; break;
        default: return object;
      }

      // Validasi geometri: start/middle/end tidak boleh koliner.
      const geometry = getArcGeometry(
        { x: (patched as DocumentObject & { x1: number }).x1, y: (patched as DocumentObject & { y1: number }).y1 },
        { x: (patched as DocumentObject & { xm: number }).xm, y: (patched as DocumentObject & { ym: number }).ym },
        { x: (patched as DocumentObject & { x2: number }).x2, y: (patched as DocumentObject & { y2: number }).y2 },
      );
      if (!geometry) return object;

      // Tahap 1A — Pivot follow-up untuk Arc. Anchor aktual getPivot() adalah
      // pusat canonical bounds (getCanonicalBounds case "arc" via
      // getArcExtremePoints), sehingga delta pivot = perubahan pusat bounding
      // box arc sebelum/sesudah perubahan koordinat. Hanya bila pivotX & pivotY
      // keduanya finite; pivot baru TIDAK dibuat.
      const oldBounds = getCanonicalBounds(object);
      const newBounds = getCanonicalBounds(patched);
      if (
        typeof patched.pivotX === "number" &&
        typeof patched.pivotY === "number" &&
        Number.isFinite(patched.pivotX) &&
        Number.isFinite(patched.pivotY)
      ) {
        return {
          ...patched,
          pivotX:
            patched.pivotX +
            ((newBounds.minX + newBounds.maxX) / 2 -
              (oldBounds.minX + oldBounds.maxX) / 2),
          pivotY:
            patched.pivotY +
            ((newBounds.minY + newBounds.maxY) / 2 -
              (oldBounds.minY + oldBounds.maxY) / 2),
        };
      }

      return patched;
    });

    if (JSON.stringify(next) !== JSON.stringify(objects)) {
      commitObjects(next, `Properti ${field} arc diubah`);
    }
  }

  function getArcBulgeMm(arc: Extract<DocumentObject, { type: "arc" }>): number {
    const dx = arc.x2 - arc.x1;
    const dy = arc.y2 - arc.y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) return 0;
    const mx = (arc.x1 + arc.x2) / 2;
    const my = (arc.y1 + arc.y2) / 2;
    const nx = -dy / len;
    const ny = dx / len;
    return Math.round(((arc.xm - mx) * nx + (arc.ym - my) * ny) * 10) / 10;
  }

  function applyArcBulgeMm(newBulge: number, label = "Lengkungan kurva diubah") {
    if (!selectedId || selectedLayer?.locked) return;
    const next = objects.map((object) => {
      if (object.id !== selectedId || object.type !== "arc") return object;
      const dx = object.x2 - object.x1;
      const dy = object.y2 - object.y1;
      const len = Math.hypot(dx, dy);
      if (len < 0.01) return object;
      const safeBulge = Math.abs(newBulge) < 0.4 ? (newBulge >= 0 ? 0.5 : -0.5) : newBulge;
      const mx = (object.x1 + object.x2) / 2;
      const my = (object.y1 + object.y2) / 2;
      const nx = -dy / len;
      const ny = dx / len;
      const xm = clamp(Math.round((mx + nx * safeBulge) * 100) / 100, 0, width);
      const ym = clamp(Math.round((my + ny * safeBulge) * 100) / 100, 0, height);
      if (!getArcGeometry({ x: object.x1, y: object.y1 }, { x: xm, y: ym }, { x: object.x2, y: object.y2 })) {
        return object;
      }
      return { ...object, xm, ym };
    });
    commitObjects(next, label);
  }

  type AutoCurveSeg = { a: Coordinate; b: Coordinate; isObj: boolean };

  function getAutoCurveBoundarySegs(): AutoCurveSeg[] {
    const segs: AutoCurveSeg[] = [
      { a: { x: 0, y: 0 }, b: { x: width, y: 0 }, isObj: false },
      { a: { x: width, y: 0 }, b: { x: width, y: height }, isObj: false },
      { a: { x: width, y: height }, b: { x: 0, y: height }, isObj: false },
      { a: { x: 0, y: height }, b: { x: 0, y: 0 }, isObj: false },
    ];
    for (const obj of objects) {
      const layer = layers.find((l) => l.id === obj.layerId);
      if (layer && !layer.visible) continue;
      if (obj.type === "line") {
        if (obj.isHatch) continue;
        segs.push({ a: { x: obj.x1, y: obj.y1 }, b: { x: obj.x2, y: obj.y2 }, isObj: true });
      } else if (obj.type === "rectangle" && obj.stroke !== "none") {
        const p0 = { x: obj.x, y: obj.y };
        const p1 = { x: obj.x + obj.width, y: obj.y };
        const p2 = { x: obj.x + obj.width, y: obj.y + obj.height };
        const p3 = { x: obj.x, y: obj.y + obj.height };
        segs.push({ a: p0, b: p1, isObj: true }, { a: p1, b: p2, isObj: true }, { a: p2, b: p3, isObj: true }, { a: p3, b: p0, isObj: true });
      } else if (obj.type === "polygon" && !(obj.stroke === "none" && obj.strokeWidth === 0)) {
        for (let k = 0; k < obj.points.length; k++) {
          segs.push({ a: obj.points[k], b: obj.points[(k + 1) % obj.points.length], isObj: true });
        }
      }
    }
    return segs;
  }

  function castAutoCurveRay(
    origin: Coordinate,
    ux: number,
    uy: number,
    segs: AutoCurveSeg[],
  ): { t: number; pt: Coordinate; seg: AutoCurveSeg } | null {
    const wasmHit = castRayNearestWithWasm(origin, ux, uy, segs);
    if (wasmHit !== undefined) {
      return wasmHit ? { t: wasmHit.t, pt: wasmHit.pt, seg: segs[wasmHit.segIndex] } : null;
    }
    let bestT = Infinity;
    let bestHit: { t: number; pt: Coordinate; seg: AutoCurveSeg } | null = null;
    for (const s of segs) {
      const sx = s.b.x - s.a.x;
      const sy = s.b.y - s.a.y;
      const denom = ux * sy - uy * sx;
      if (Math.abs(denom) < 1e-6) continue;
      const qx = s.a.x - origin.x;
      const qy = s.a.y - origin.y;
      const t = (qx * sy - qy * sx) / denom;
      const u = (qx * uy - qy * ux) / denom;
      if (t > 0.4 && u >= -0.002 && u <= 1.002 && t < bestT) {
        bestT = t;
        bestHit = { t, pt: { x: origin.x + ux * t, y: origin.y + uy * t }, seg: s };
      }
    }
    return bestHit;
  }

  function findAutoCurveChordAtPoint(tapPt: Coordinate): {
    p1: Coordinate;
    p2: Coordinate;
    outwardDir: Coordinate;
    cornerCenter?: Coordinate;
    seg1?: AutoCurveSeg;
    seg2?: AutoCurveSeg;
  } | null {
    type Seg = AutoCurveSeg;
    const segs = getAutoCurveBoundarySegs();

    const castRay = (ux: number, uy: number): { t: number; pt: Coordinate; seg: Seg } | null => {
      let bestT = Infinity;
      let bestHit: { t: number; pt: Coordinate; seg: Seg } | null = null;
      for (const s of segs) {
        const sx = s.b.x - s.a.x;
        const sy = s.b.y - s.a.y;
        const denom = ux * sy - uy * sx;
        if (Math.abs(denom) < 1e-6) continue;
        const qx = s.a.x - tapPt.x;
        const qy = s.a.y - tapPt.y;
        const t = (qx * sy - qy * sx) / denom;
        const u = (qx * uy - qy * ux) / denom;
        if (t > 0.4 && u >= -0.002 && u <= 1.002 && t < bestT) {
          bestT = t;
          bestHit = { t, pt: { x: tapPt.x + ux * t, y: tapPt.y + uy * t }, seg: s };
        }
      }
      return bestHit;
    };

    let bestObjPair: { len: number; pos: { t: number; pt: Coordinate; seg: Seg }; neg: { t: number; pt: Coordinate; seg: Seg } } | null = null;
    let bestAnyPair: { len: number; pos: { t: number; pt: Coordinate; seg: Seg }; neg: { t: number; pt: Coordinate; seg: Seg } } | null = null;

    const anglesToTest: number[] =
      autoExtendArcDir === "h"
        ? [0]
        : autoExtendArcDir === "v"
          ? [Math.PI / 2]
          : autoExtendArcDir === "d1"
            ? [Math.PI / 4]
            : autoExtendArcDir === "d2"
              ? [(3 * Math.PI) / 4]
              : Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 24);

    for (const ang of anglesToTest) {
      const ux = Math.cos(ang);
      const uy = Math.sin(ang);
      const hitPos = castRay(ux, uy);
      const hitNeg = castRay(-ux, -uy);
      if (!hitPos || !hitNeg) continue;
      const totalLen = hitPos.t + hitNeg.t;
      if (totalLen < 0.8) continue;

      if (hitPos.seg.isObj && hitNeg.seg.isObj) {
        if (!bestObjPair || totalLen < bestObjPair.len) {
          bestObjPair = { len: totalLen, pos: hitPos, neg: hitNeg };
        }
      }
      if (!bestAnyPair || totalLen < bestAnyPair.len) {
        bestAnyPair = { len: totalLen, pos: hitPos, neg: hitNeg };
      }
    }

    const chosen = bestObjPair ?? bestAnyPair;
    if (!chosen) return null;

    const p1 = chosen.neg.pt;
    const p2 = chosen.pos.pt;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return null;
    let nx = -dy / len;
    let ny = dx / len;
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;

    let cornerCenter: Coordinate | undefined;
    if (autoExtendArcDir !== "auto") {
      // Mode arah terkunci (↔, ↕, ╲, ╱): gunakan orientasi normal yang 100% konsisten
      // agar arah cembung TIDAK pernah berganti haluan saat berpindah sudut/segitiga!
      const refDir =
        autoExtendArcDir === "h"
          ? { x: 0, y: -1 }
          : autoExtendArcDir === "v"
            ? { x: 1, y: 0 }
            : autoExtendArcDir === "d1"
              ? { x: Math.SQRT1_2, y: -Math.SQRT1_2 }
              : { x: -Math.SQRT1_2, y: -Math.SQRT1_2 };
      if (refDir.x * nx + refDir.y * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
    } else {
      // Mode Auto: hitung titik temu kedua garis batas (jika konvergen seperti jaring laba-laba)
      // agar cembungnya mengarah ke LUAR (menjauhi titik temu)
      const s1 = chosen.neg.seg;
      const s2 = chosen.pos.seg;
      const a1 = s1.b.y - s1.a.y;
      const b1 = s1.a.x - s1.b.x;
      const c1 = a1 * s1.a.x + b1 * s1.a.y;
      const a2 = s2.b.y - s2.a.y;
      const b2 = s2.a.x - s2.b.x;
      const c2 = a2 * s2.a.x + b2 * s2.a.y;
      const det = a1 * b2 - a2 * b1;

      if (Math.abs(det) > 1e-4) {
        const vx = (b2 * c1 - b1 * c2) / det;
        const vy = (a1 * c2 - a2 * c1) / det;
        const awayX = mx - vx;
        const awayY = my - vy;
        if (awayX * nx + awayY * ny < 0) {
          nx = -nx;
          ny = -ny;
        }
        if (!autoExtendArcFlip && Number.isFinite(vx) && Number.isFinite(vy)) {
          cornerCenter = { x: vx, y: vy };
        }
      } else {
        const awayX = mx - width / 2;
        const awayY = my - height / 2;
        if (Math.hypot(awayX, awayY) > 5) {
          if (awayX * nx + awayY * ny < 0) {
            nx = -nx;
            ny = -ny;
          }
        } else if (ny > 0 || (Math.abs(ny) < 1e-3 && nx < 0)) {
          nx = -nx;
          ny = -ny;
        }
      }
    }

    if (autoExtendArcFlip) {
      nx = -nx;
      ny = -ny;
    }

    return { p1, p2, outwardDir: { x: nx, y: ny }, cornerCenter, seg1: chosen.neg.seg, seg2: chosen.pos.seg };
  }

  function tryBuildCornerCircleArc(
    tapPt: Coordinate,
    chord: { p1: Coordinate; p2: Coordinate; outwardDir: Coordinate; cornerCenter?: Coordinate },
  ): { p1: Coordinate; mid: Coordinate; p2: Coordinate } | null | undefined {
    const V = chord.cornerCenter;
    if (!V) return undefined;
    const d1 = Math.hypot(chord.p1.x - V.x, chord.p1.y - V.y);
    const d2 = Math.hypot(chord.p2.x - V.x, chord.p2.y - V.y);
    if (d1 < 0.4 || d2 < 0.4 || d1 > 220 || d2 > 220) return undefined;
    const u1 = { x: (chord.p1.x - V.x) / d1, y: (chord.p1.y - V.y) / d1 };
    const u2 = { x: (chord.p2.x - V.x) / d2, y: (chord.p2.y - V.y) / d2 };
    const dot = clamp(u1.x * u2.x + u1.y * u2.y, -1, 1);
    const theta = Math.acos(dot);
    if (theta < 0.25 || theta > Math.PI * 0.92) return undefined;

    const bxRaw = u1.x + u2.x;
    const byRaw = u1.y + u2.y;
    const bLen = Math.hypot(bxRaw, byRaw);
    if (bLen < 1e-4) return undefined;
    const bisector = { x: bxRaw / bLen, y: byRaw / bLen };
    if (bisector.x * chord.outwardDir.x + bisector.y * chord.outwardDir.y <= 0.15) return undefined;

    const segs = getAutoCurveBoundarySegs();
    const probe = { x: V.x + bisector.x * 0.4, y: V.y + bisector.y * 0.4 };
    const hit1 = castAutoCurveRay(probe, u1.x, u1.y, segs);
    const hit2 = castAutoCurveRay(probe, u2.x, u2.y, segs);
    const projOffset = 0.4 * (bisector.x * u1.x + bisector.y * u1.y);
    const maxR1 = hit1 ? hit1.t + projOffset : Math.max(d1, d2) * 1.4;
    const maxR2 = hit2 ? hit2.t + projOffset : Math.max(d1, d2) * 1.4;
    const maxR = Math.min(maxR1, maxR2);
    const tapR = Math.hypot(tapPt.x - V.x, tapPt.y - V.y);
    if (tapR > maxR + 0.5) return undefined;

    const sp = autoExtendArcSpacingMm;
    const buildAtR = (r: number) => ({
      p1: { x: Math.round((V.x + u1.x * r) * 100) / 100, y: Math.round((V.y + u1.y * r) * 100) / 100 },
      mid: { x: Math.round((V.x + bisector.x * r) * 100) / 100, y: Math.round((V.y + bisector.y * r) * 100) / 100 },
      p2: { x: Math.round((V.x + u2.x * r) * 100) / 100, y: Math.round((V.y + u2.y * r) * 100) / 100 },
    });

    if (!(sp > 0) || !Number.isFinite(sp)) {
      const r = clamp(tapR, 0.6, Math.max(0.6, maxR - 0.15));
      return buildAtR(r);
    }

    const kMin = 1;
    const kMax = Math.floor((maxR - Math.min(0.4, sp * 0.15)) / sp);
    if (kMax < kMin) return null;

    const startK = clamp(Math.round(tapR / sp), kMin, kMax);
    const stepOrder: number[] = [];
    for (let k = startK; k <= kMax; k++) stepOrder.push(k);
    for (let k = startK - 1; k >= kMin; k--) stepOrder.push(k);

    const apexTol = Math.max(sp * 0.72, 0.8);
    for (const k of stepOrder) {
      const r = k * sp;
      const arcPts = buildAtR(r);
      const occupied = objects.some((o) => {
        if (o.type !== "arc") return false;
        return Math.hypot(arcPts.mid.x - o.xm, arcPts.mid.y - o.ym) < apexTol;
      });
      if (!occupied) return arcPts;
    }
    return null;
  }

  function quantizeTapWithSpacing(tapPt: Coordinate): Coordinate | null {
    const sp = autoExtendArcSpacingMm;
    if (!(sp > 0) || !Number.isFinite(sp)) return tapPt;
    const firstChord = findAutoCurveChordAtPoint(tapPt);
    if (!firstChord) return tapPt;

    const { outwardDir } = firstChord;
    const segs = getAutoCurveBoundarySegs();
    const hitPos = castAutoCurveRay(tapPt, outwardDir.x, outwardDir.y, segs);
    const hitNeg = castAutoCurveRay(tapPt, -outwardDir.x, -outwardDir.y, segs);
    const tPos = hitPos ? hitPos.t : 0;
    const tNeg = hitNeg ? hitNeg.t : 0;
    const margin = Math.min(0.6, sp * 0.25);
    const minT = -tNeg + margin;
    const maxT = tPos - margin;
    if (maxT <= minT) return tapPt;

    const baseProj = tapPt.x * outwardDir.x + tapPt.y * outwardDir.y;
    const kMin = Math.ceil((baseProj + minT) / sp);
    const kMax = Math.floor((baseProj + maxT) / sp);
    if (kMax < kMin) return null;

    const startK = clamp(Math.round(baseProj / sp), kMin, kMax);
    const stepOrder: number[] = [];
    for (let k = startK; k <= kMax; k++) stepOrder.push(k);
    for (let k = startK - 1; k >= kMin; k--) stepOrder.push(k);

    const occTol = Math.max(sp * 0.82, 0.85);
    const minChordLen = Math.max(1.0, sp * 0.9);
    const apexTol = Math.max(sp * 0.82, 0.85);
    for (const k of stepOrder) {
      const targetApex = k * sp;
      let t = targetApex - baseProj;
      if (t < minT || t > maxT) continue;

      let bestCandidate: Coordinate | null = null;
      let bestCmx = 0;
      let bestCmy = 0;
      let bestCxm = 0;
      let bestCym = 0;

      // Converge t so the curve APEX (not just chord midpoint) lands on targetApex = k * sp
      for (let iter = 0; iter < 4; iter++) {
        const candidate: Coordinate = {
          x: clamp(tapPt.x + outwardDir.x * t, 0.1, width - 0.1),
          y: clamp(tapPt.y + outwardDir.y * t, 0.1, height - 0.1),
        };
        const candChord = findAutoCurveChordAtPoint(candidate);
        if (!candChord) {
          bestCandidate = null;
          break;
        }
        const candLen = Math.hypot(candChord.p2.x - candChord.p1.x, candChord.p2.y - candChord.p1.y);
        if (candLen < minChordLen) {
          bestCandidate = null;
          break;
        }
        const cmx = (candChord.p1.x + candChord.p2.x) / 2;
        const cmy = (candChord.p1.y + candChord.p2.y) / 2;
        const candBulge = Math.max(
          0.12,
          Math.min(candLen * 0.42, Math.min(26, Math.round(candLen * 0.2071 * 100) / 100)),
        );
        const cxm = cmx + candChord.outwardDir.x * candBulge;
        const cym = cmy + candChord.outwardDir.y * candBulge;
        const apexProj = cxm * outwardDir.x + cym * outwardDir.y;

        bestCandidate = candidate;
        bestCmx = cmx;
        bestCmy = cmy;
        bestCxm = cxm;
        bestCym = cym;

        const err = targetApex - apexProj;
        if (Math.abs(err) < 0.05) break;
        const nextT = clamp(t + err, minT, maxT);
        if (Math.abs(nextT - t) < 0.01) break;
        t = nextT;
      }

      if (!bestCandidate) continue;
      const occupied = objects.some((o) => {
        if (o.type !== "arc") return false;
        const omx = (o.x1 + o.x2) / 2;
        const omy = (o.y1 + o.y2) / 2;
        if (Math.hypot(bestCmx - omx, bestCmy - omy) < occTol) return true;
        return Math.hypot(bestCxm - o.xm, bestCym - o.ym) < apexTol;
      });
      if (!occupied) {
        return bestCandidate;
      }
    }

    return null;
  }

  function createAutoExtendArcAtTap(rawTapPt: Coordinate) {
    if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;

    if (autoExtendArcFillAll && autoExtendArcSpacingMm > 0) {
      const sp = autoExtendArcSpacingMm;
      const apexTol = Math.max(sp * 0.65, 0.7);
      const addedArcs: DocumentObject[] = [];
      const existingMidPts: Coordinate[] = objects
        .filter((o): o is Extract<DocumentObject, { type: "arc" }> => o.type === "arc")
        .map((o) => ({ x: o.xm, y: o.ym }));

      const isPtInCell = (pt: Coordinate, segsList: AutoCurveSeg[]) => {
        if (pt.x < -0.1 || pt.x > width + 0.1 || pt.y < -0.1 || pt.y > height + 0.1) return false;
        const dx = pt.x - rawTapPt.x;
        const dy = pt.y - rawTapPt.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.25) return true;
        const hit = castAutoCurveRay(rawTapPt, dx / dist, dy / dist, segsList);
        return !hit || hit.t >= dist - 0.22;
      };

      const pushArcIfValid = (p1: Coordinate, mid: Coordinate, p2: Coordinate) => {
        if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 0.7) return false;
        const xm = clamp(mid.x, 0, width);
        const ym = clamp(mid.y, 0, height);
        if (existingMidPts.some((m) => Math.hypot(xm - m.x, ym - m.y) < apexTol)) return false;
        const g = getArcGeometry(p1, { x: xm, y: ym }, p2);
        if (!g) return false;
        const allSegs = getAutoCurveBoundarySegs();
        if (!isPtInCell(p1, allSegs) || !isPtInCell({ x: xm, y: ym }, allSegs) || !isPtInCell(p2, allSegs)) {
          return false;
        }
        // Also check 25% and 75% points on the arc so curved belly never pokes outside cell
        const pAng = (a: number) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const span = g.sweep === 1 ? pAng(g.endAngle - g.startAngle) : -pAng(g.startAngle - g.endAngle);
        const q1 = { x: g.cx + Math.cos(g.startAngle + span * 0.25) * g.radius, y: g.cy + Math.sin(g.startAngle + span * 0.25) * g.radius };
        const q2 = { x: g.cx + Math.cos(g.startAngle + span * 0.75) * g.radius, y: g.cy + Math.sin(g.startAngle + span * 0.75) * g.radius };
        if (!isPtInCell(q1, allSegs) || !isPtInCell(q2, allSegs)) return false;
        const arc: DocumentObject = {
          id: generateUuid(),
          type: "arc",
          layerId: activeLayerId,
          x1: Math.round(p1.x * 100) / 100,
          y1: Math.round(p1.y * 100) / 100,
          xm: Math.round(xm * 100) / 100,
          ym: Math.round(ym * 100) / 100,
          x2: Math.round(p2.x * 100) / 100,
          y2: Math.round(p2.y * 100) / 100,
          fill: "none",
          stroke: activeStroke === "none" ? "#202820" : activeStroke,
          strokeWidth: activeStrokeWidth,
          opacity: activeOpacity,
          blendMode: activeBlendMode,
        };
        const mirrored = expandObjectWithMirror(arc, mirrorMode, width, height, generateUuid);
        addedArcs.push(...mirrored);
        for (const m of mirrored) {
          if (m.type === "arc") existingMidPts.push({ x: m.xm, y: m.ym });
        }
        return true;
      };

      const rawChord = findAutoCurveChordAtPoint(rawTapPt);
      if (!rawChord) return;
      const segs = getAutoCurveBoundarySegs();

      const intersectCircleSeg = (V: Coordinate, r: number, seg: AutoCurveSeg, nearPt: Coordinate): Coordinate | null => {
        const dx = seg.b.x - seg.a.x;
        const dy = seg.b.y - seg.a.y;
        const l = Math.hypot(dx, dy);
        if (l < 1e-6) return null;
        const ux = dx / l;
        const uy = dy / l;
        const t0 = (V.x - seg.a.x) * ux + (V.y - seg.a.y) * uy;
        const dSq = (seg.a.x + t0 * ux - V.x) ** 2 + (seg.a.y + t0 * uy - V.y) ** 2;
        if (dSq >= r * r - 0.04) return null;
        const dt = Math.sqrt(r * r - dSq);
        const cands = [t0 - dt, t0 + dt]
          .filter((tv) => tv >= -0.25 && tv <= l + 0.25)
          .map((tv) => ({
            x: seg.a.x + clamp(tv, 0, l) * ux,
            y: seg.a.y + clamp(tv, 0, l) * uy,
          }));
        if (cands.length === 0) return null;
        if (cands.length === 1) return cands[0];
        return Math.hypot(cands[0].x - nearPt.x, cands[0].y - nearPt.y) <=
          Math.hypot(cands[1].x - nearPt.x, cands[1].y - nearPt.y)
          ? cands[0]
          : cands[1];
      };

      // Case A: Corner-Circle Full Mode (locked to THIS single corner V — never switches corners!)
      let handled = false;
      if (rawChord.cornerCenter) {
        const V = rawChord.cornerCenter;
        const d1 = Math.hypot(rawChord.p1.x - V.x, rawChord.p1.y - V.y);
        const d2 = Math.hypot(rawChord.p2.x - V.x, rawChord.p2.y - V.y);
        if (d1 >= 0.4 && d2 >= 0.4 && d1 <= 220 && d2 <= 220) {
          const u1 = { x: (rawChord.p1.x - V.x) / d1, y: (rawChord.p1.y - V.y) / d1 };
          const u2 = { x: (rawChord.p2.x - V.x) / d2, y: (rawChord.p2.y - V.y) / d2 };
          const theta = Math.acos(clamp(u1.x * u2.x + u1.y * u2.y, -1, 1));
          const bx = u1.x + u2.x;
          const by = u1.y + u2.y;
          const bLen = Math.hypot(bx, by);
          if (theta >= 0.25 && theta <= Math.PI * 0.92 && bLen > 1e-4) {
            const bisector = { x: bx / bLen, y: by / bLen };
            if (bisector.x * rawChord.outwardDir.x + bisector.y * rawChord.outwardDir.y > 0.15) {
              const probe = { x: V.x + bisector.x * 0.4, y: V.y + bisector.y * 0.4 };
              const hit1 = castAutoCurveRay(probe, u1.x, u1.y, segs);
              const hit2 = castAutoCurveRay(probe, u2.x, u2.y, segs);
              const hitDiag = castAutoCurveRay(probe, bisector.x, bisector.y, segs);
              const projOff = 0.4 * (bisector.x * u1.x + bisector.y * u1.y);
              const maxR1 = hit1 ? hit1.t + projOff : Math.max(d1, d2) * 1.4;
              const maxR2 = hit2 ? hit2.t + projOff : Math.max(d1, d2) * 1.4;
              const maxR = Math.min(maxR1, maxR2);
              const maxDiagR = hitDiag ? hitDiag.t + 0.4 : maxR * 1.5;

              // Inner rings (R <= maxR)
              const kInnerMax = Math.floor((maxR - Math.min(0.35, sp * 0.12)) / sp);
              for (let k = 1; k <= kInnerMax; k++) {
                const r = k * sp;
                pushArcIfValid(
                  { x: V.x + u1.x * r, y: V.y + u1.y * r },
                  { x: V.x + bisector.x * r, y: V.y + bisector.y * r },
                  { x: V.x + u2.x * r, y: V.y + u2.y * r },
                );
              }

              // Outer corner rings (R > maxR up to diagonal tip) intersecting far walls s3 & s4
              if (hit1 && hit2) {
                const farCorner1 = hit1.pt;
                const farCorner2 = hit2.pt;
                const kOuterMax = Math.floor((maxDiagR - 0.25) / sp);
                for (let k = kInnerMax + 1; k <= kOuterMax; k++) {
                  const r = k * sp;
                  const cp1 = intersectCircleSeg(V, r, hit1.seg, farCorner1);
                  const cp2 = intersectCircleSeg(V, r, hit2.seg, farCorner2);
                  if (!cp1 || !cp2) break;
                  const mx = (cp1.x + cp2.x) / 2 - V.x;
                  const my = (cp1.y + cp2.y) / 2 - V.y;
                  const mLen = Math.hypot(mx, my);
                  if (mLen < 1e-4) break;
                  const mid = { x: V.x + (mx / mLen) * r, y: V.y + (my / mLen) * r };
                  // Ensure mid does not cross far walls
                  const dirMid = { x: mx / mLen, y: my / mLen };
                  const rayMid = castAutoCurveRay(probe, dirMid.x, dirMid.y, segs);
                  if (rayMid && rayMid.t + 0.4 < r - 0.15) break;
                  pushArcIfValid(cp1, mid, cp2);
                }
              }
              handled = true;
            }
          }
        }
      }

      // Case B: Parallel / Dome Full Mode (locked direction, clips dome cleanly at top & bottom walls!)
      if (!handled) {
        const dir = rawChord.outwardDir;
        const chordVec = { x: rawChord.p2.x - rawChord.p1.x, y: rawChord.p2.y - rawChord.p1.y };
        const chordVecLen = Math.hypot(chordVec.x, chordVec.y);
        if (chordVecLen >= 0.8) {
          const perp = { x: chordVec.x / chordVecLen, y: chordVec.y / chordVecLen };
          const hitPos = castAutoCurveRay(rawTapPt, dir.x, dir.y, segs);
          const hitNeg = castAutoCurveRay(rawTapPt, -dir.x, -dir.y, segs);
          const tMin = -(hitNeg ? hitNeg.t : 0);
          const tMax = hitPos ? hitPos.t : 0;

          const baseProj = rawTapPt.x * dir.x + rawTapPt.y * dir.y;
          const minProj = baseProj + tMin;
          const maxProj = baseProj + tMax;

          // Detect converging diagonal corners (e.g. ╲ or ╱ on square grid)
          const probeNearMin = {
            x: clamp(rawTapPt.x + dir.x * (tMin + 0.6), 0.1, width - 0.1),
            y: clamp(rawTapPt.y + dir.y * (tMin + 0.6), 0.1, height - 0.1),
          };
          const probeNearMax = {
            x: clamp(rawTapPt.x + dir.x * (tMax - 0.6), 0.1, width - 0.1),
            y: clamp(rawTapPt.y + dir.y * (tMax - 0.6), 0.1, height - 0.1),
          };
          const hLMin = castAutoCurveRay(probeNearMin, -perp.x, -perp.y, segs);
          const hRMin = castAutoCurveRay(probeNearMin, perp.x, perp.y, segs);
          const hLMax = castAutoCurveRay(probeNearMax, -perp.x, -perp.y, segs);
          const hRMax = castAutoCurveRay(probeNearMax, perp.x, perp.y, segs);
          const lenNearMin = hLMin && hRMin ? hLMin.t + hRMin.t : chordVecLen;
          const lenNearMax = hLMax && hRMax ? hLMax.t + hRMax.t : chordVecLen;
          const isConvergingCorner =
            autoExtendArcDir === "d1" ||
            autoExtendArcDir === "d2" ||
            (lenNearMin < chordVecLen * 0.45 && lenNearMax < chordVecLen * 0.45);

          if (isConvergingCorner) {
            const kApexStart = Math.ceil((minProj + 0.2) / sp);
            const kApexEnd = Math.floor((maxProj - 0.2) / sp);
            for (let k = kApexStart; k <= kApexEnd; k++) {
              const targetApex = k * sp;
              let t = clamp(targetApex - baseProj, tMin + 0.25, tMax - 0.25);
              let bestArc: { p1: Coordinate; mid: Coordinate; p2: Coordinate } | null = null;
              for (let iter = 0; iter < 5; iter++) {
                const probeOrigin = {
                  x: clamp(rawTapPt.x + dir.x * t, 0.1, width - 0.1),
                  y: clamp(rawTapPt.y + dir.y * t, 0.1, height - 0.1),
                };
                const hL = castAutoCurveRay(probeOrigin, -perp.x, -perp.y, segs);
                const hR = castAutoCurveRay(probeOrigin, perp.x, perp.y, segs);
                if (!hL || !hR) {
                  bestArc = null;
                  break;
                }
                const len = hL.t + hR.t;
                if (len < Math.max(1.0, sp * 0.8)) {
                  bestArc = null;
                  break;
                }
                const bulge = Math.max(0.12, Math.min(len * 0.42, Math.min(26, Math.round(len * 0.2071 * 100) / 100)));
                const cmx = (hL.pt.x + hR.pt.x) / 2;
                const cmy = (hL.pt.y + hR.pt.y) / 2;
                const mid = { x: cmx + dir.x * bulge, y: cmy + dir.y * bulge };
                const apexProj = mid.x * dir.x + mid.y * dir.y;
                bestArc = { p1: hL.pt, mid, p2: hR.pt };
                const err = targetApex - apexProj;
                if (Math.abs(err) < 0.05) break;
                const nextT = clamp(t + err, tMin + 0.25, tMax - 0.25);
                if (Math.abs(nextT - t) < 0.01) break;
                t = nextT;
              }
              if (bestArc) {
                const mProj = bestArc.mid.x * dir.x + bestArc.mid.y * dir.y;
                if (mProj <= maxProj - 0.1) {
                  pushArcIfValid(bestArc.p1, bestArc.mid, bestArc.p2);
                }
              }
            }
          } else {
          // Sweep from below minProj (for bottom crescent) up to maxProj - 0.2
          const maxPossibleBulge = chordVecLen * 0.25;
          const kStart = Math.ceil((minProj - maxPossibleBulge) / sp);
          const kEnd = Math.floor((maxProj - 0.2) / sp);

          for (let k = kStart; k <= kEnd; k++) {
            const targetMidProj = k * sp;
            const tChord = targetMidProj - baseProj;
            // Probe chord within [tMin + 0.25, tMax - 0.25]; if below tMin, use chord near tMin + 0.25 to project
            const clampedT = clamp(tChord, tMin + 0.25, tMax - 0.25);
            const probeOrigin = {
              x: clamp(rawTapPt.x + dir.x * clampedT, 0.1, width - 0.1),
              y: clamp(rawTapPt.y + dir.y * clampedT, 0.1, height - 0.1),
            };
            const hL = castAutoCurveRay(probeOrigin, -perp.x, -perp.y, segs);
            const hR = castAutoCurveRay(probeOrigin, perp.x, perp.y, segs);
            if (!hL || !hR) continue;
            const len = hL.t + hR.t;
            if (len < 0.8) continue;

            const bulge = Math.max(0.12, Math.min(len * 0.42, Math.min(26, Math.round(len * 0.2071 * 100) / 100)));
            const chordCenter = {
              x: (hL.pt.x + hR.pt.x) / 2 + dir.x * (tChord - clampedT),
              y: (hL.pt.y + hR.pt.y) / 2 + dir.y * (tChord - clampedT),
            };
            const p1 = { x: hL.pt.x + dir.x * (tChord - clampedT), y: hL.pt.y + dir.y * (tChord - clampedT) };
            const p2 = { x: hR.pt.x + dir.x * (tChord - clampedT), y: hR.pt.y + dir.y * (tChord - clampedT) };
            const mid = { x: chordCenter.x + dir.x * bulge, y: chordCenter.y + dir.y * bulge };

            const p1Proj = p1.x * dir.x + p1.y * dir.y;
            const midProj = mid.x * dir.x + mid.y * dir.y;

            if (p1Proj >= minProj - 0.05 && midProj <= maxProj + 0.05) {
              pushArcIfValid(p1, mid, p2);
            } else {
              // Clip the circular arc against topWall (hitPos) or botWall (hitNeg) so corners & bottom fill cleanly!
              const geom = getArcGeometry(p1, mid, p2);
              if (!geom) continue;
              const C = { x: geom.cx, y: geom.cy };
              const R = geom.radius;

              const posAngle = (a: number) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
              const arcSpan =
                geom.sweep === 1
                  ? posAngle(geom.endAngle - geom.startAngle)
                  : -posAngle(geom.startAngle - geom.endAngle);

              const relOnArc = (pt: Coordinate): number | null => {
                const a = Math.atan2(pt.y - C.y, pt.x - C.x);
                if (arcSpan >= 0) {
                  const rel = posAngle(a - geom.startAngle);
                  return rel > 0.01 && rel < arcSpan - 0.01 ? rel : null;
                } else {
                  const rel = -posAngle(geom.startAngle - a);
                  return rel < -0.01 && rel > arcSpan + 0.01 ? rel : null;
                }
              };

              const onArc = (pt: Coordinate) => relOnArc(pt) !== null;

              const midOnArc = (aPt: Coordinate, bPt: Coordinate): Coordinate | null => {
                const r1 = aPt === p1 ? 0 : (relOnArc(aPt) ?? null);
                const r2 = bPt === p2 ? arcSpan : (relOnArc(bPt) ?? null);
                if (r1 === null || r2 === null) return null;
                const da = r2 - r1;
                if (Math.abs(da) < 0.02 || Math.abs(da) > Math.abs(arcSpan) + 0.02) return null;
                const am = geom.startAngle + (r1 + r2) * 0.5;
                return { x: C.x + Math.cos(am) * R, y: C.y + Math.sin(am) * R };
              };

              const intersectWallSegArc = (wallSeg: AutoCurveSeg) => {
                const wx = wallSeg.b.x - wallSeg.a.x;
                const wy = wallSeg.b.y - wallSeg.a.y;
                const wl = Math.hypot(wx, wy);
                if (wl < 1e-6) return [];
                const ux = wx / wl;
                const uy = wy / wl;
                const t0 = (C.x - wallSeg.a.x) * ux + (C.y - wallSeg.a.y) * uy;
                const projX = wallSeg.a.x + t0 * ux;
                const projY = wallSeg.a.y + t0 * uy;
                const dSq = (projX - C.x) ** 2 + (projY - C.y) ** 2;
                if (dSq >= R * R - 0.04) return [];
                const dt = Math.sqrt(R * R - dSq);
                return [t0 - dt, t0 + dt]
                  .filter((tv) => tv >= -0.25 && tv <= wl + 0.25)
                  .map((tv) => ({
                    x: wallSeg.a.x + clamp(tv, 0, wl) * ux,
                    y: wallSeg.a.y + clamp(tv, 0, wl) * uy,
                  }))
                  .filter(onArc)
                  .sort((a, b) => (a.x - b.x) * perp.x + (a.y - b.y) * perp.y);
              };

              if (midProj > maxProj + 0.05 && p1Proj < maxProj - 0.25 && hitPos) {
                const hits = intersectWallSegArc(hitPos.seg);
                if (hits.length === 2) {
                  const mL = midOnArc(p1, hits[0]);
                  const mR = midOnArc(hits[1], p2);
                  if (mL) pushArcIfValid(p1, mL, hits[0]);
                  if (mR) pushArcIfValid(hits[1], mR, p2);
                } else if (hits.length === 1) {
                  const mL = midOnArc(p1, hits[0]);
                  const mR = midOnArc(hits[0], p2);
                  if (mL) pushArcIfValid(p1, mL, hits[0]);
                  if (mR) pushArcIfValid(hits[0], mR, p2);
                }
              } else if (p1Proj < minProj - 0.05 && midProj > minProj + 0.15 && hitNeg) {
                const hits = intersectWallSegArc(hitNeg.seg);
                if (hits.length === 2) {
                  const mC = midOnArc(hits[0], hits[1]);
                  if (mC) pushArcIfValid(hits[0], mC, hits[1]);
                }
              }
            }
          }
          }
        }
      }

      if (addedArcs.length > 0) {
        commitObjects([...objects, ...addedArcs], `Kurva Penuh Sel (${addedArcs.length}×)`);
        clearSelection();
        setArcStart(null);
        setArcEnd(null);
        setArcPreview(null);
      }
      return;
    }

    const rawChord = findAutoCurveChordAtPoint(rawTapPt);
    if (!rawChord) return;

    let p1: Coordinate;
    let p2: Coordinate;
    let xm: number;
    let ym: number;

    const tryBuildOuterCornerCircleArc = (): { p1: Coordinate; mid: Coordinate; p2: Coordinate } | null | undefined => {
      if (!rawChord.seg1 || !rawChord.seg2) return undefined;
      const segs = getAutoCurveBoundarySegs();
      const bx = -rawChord.outwardDir.x;
      const by = -rawChord.outwardDir.y;
      const cosA = Math.cos(0.38); // ~22 deg
      const sinA = Math.sin(0.38);
      const hitL = castAutoCurveRay(rawTapPt, bx * cosA - by * sinA, bx * sinA + by * cosA, segs);
      const hitR = castAutoCurveRay(rawTapPt, bx * cosA + by * sinA, -bx * sinA + by * cosA, segs);
      if (!hitL || !hitR) return undefined;

      const sL = hitL.seg;
      const sR = hitR.seg;
      const a1 = sL.b.y - sL.a.y;
      const b1 = sL.a.x - sL.b.x;
      const c1 = a1 * sL.a.x + b1 * sL.a.y;
      const a2 = sR.b.y - sR.a.y;
      const b2 = sR.a.x - sR.b.x;
      const c2 = a2 * sR.a.x + b2 * sR.a.y;
      const det = a1 * b2 - a2 * b1;
      if (Math.abs(det) <= 1e-4) return undefined;

      const vx = (b2 * c1 - b1 * c2) / det;
      const vy = (a1 * c2 - a2 * c1) / det;
      if (!Number.isFinite(vx) || !Number.isFinite(vy)) return undefined;
      const V = { x: vx, y: vy };
      const tapR = Math.hypot(rawTapPt.x - vx, rawTapPt.y - vy);
      if (tapR < 2.0 || tapR > 220) return undefined;
      if ((rawTapPt.x - vx) * rawChord.outwardDir.x + (rawTapPt.y - vy) * rawChord.outwardDir.y <= 1.0) {
        return undefined;
      }

      const intersectCircleSeg = (r: number, seg: AutoCurveSeg, nearPt: Coordinate): Coordinate | null => {
        const dx = seg.b.x - seg.a.x;
        const dy = seg.b.y - seg.a.y;
        const len = Math.hypot(dx, dy);
        if (len < 1e-6) return null;
        const ux = dx / len;
        const uy = dy / len;
        const fx = V.x - seg.a.x;
        const fy = V.y - seg.a.y;
        const t0 = fx * ux + fy * uy;
        const px = seg.a.x + t0 * ux;
        const py = seg.a.y + t0 * uy;
        const dPerpSq = (px - V.x) ** 2 + (py - V.y) ** 2;
        const rSq = r * r;
        if (dPerpSq >= rSq - 0.04) return null;
        const dt = Math.sqrt(rSq - dPerpSq);
        const cands = [t0 - dt, t0 + dt]
          .filter((t) => t >= -0.25 && t <= len + 0.25)
          .map((t) => ({
            x: Math.round((seg.a.x + clamp(t, 0, len) * ux) * 100) / 100,
            y: Math.round((seg.a.y + clamp(t, 0, len) * uy) * 100) / 100,
          }));
        if (cands.length === 0) return null;
        if (cands.length === 1) return cands[0];
        return Math.hypot(cands[0].x - nearPt.x, cands[0].y - nearPt.y) <=
          Math.hypot(cands[1].x - nearPt.x, cands[1].y - nearPt.y)
          ? cands[0]
          : cands[1];
      };

      const sp = autoExtendArcSpacingMm;
      const buildAtR = (r: number): { p1: Coordinate; mid: Coordinate; p2: Coordinate } | null => {
        const cp1 = intersectCircleSeg(r, rawChord.seg1!, rawChord.p1);
        const cp2 = intersectCircleSeg(r, rawChord.seg2!, rawChord.p2);
        if (!cp1 || !cp2) return null;
        if (Math.hypot(cp2.x - cp1.x, cp2.y - cp1.y) < Math.max(0.8, sp > 0 ? sp * 0.65 : 0.8)) return null;
        const mx = (cp1.x + cp2.x) / 2 - V.x;
        const my = (cp1.y + cp2.y) / 2 - V.y;
        const mLen = Math.hypot(mx, my);
        if (mLen < 1e-4) return null;
        const mid = {
          x: Math.round((V.x + (mx / mLen) * r) * 100) / 100,
          y: Math.round((V.y + (my / mLen) * r) * 100) / 100,
        };
        if ((mid.x - V.x) * rawChord.outwardDir.x + (mid.y - V.y) * rawChord.outwardDir.y <= 0) return null;
        return { p1: cp1, mid, p2: cp2 };
      };

      if (!(sp > 0) || !Number.isFinite(sp)) {
        return buildAtR(tapR) ?? undefined;
      }

      const startK = Math.max(1, Math.round(tapR / sp));
      const maxSearchK = startK + 40;
      const minSearchK = Math.max(1, startK - 40);
      const stepOrder: number[] = [];
      for (let k = startK; k <= maxSearchK; k++) stepOrder.push(k);
      for (let k = startK - 1; k >= minSearchK; k--) stepOrder.push(k);

      let anyValid = false;
      const apexTol = Math.max(sp * 0.72, 0.8);
      for (const k of stepOrder) {
        const arcPts = buildAtR(k * sp);
        if (!arcPts) {
          if (k > startK && anyValid) continue;
          continue;
        }
        anyValid = true;
        const occupied = objects.some((o) => {
          if (o.type !== "arc") return false;
          return Math.hypot(arcPts.mid.x - o.xm, arcPts.mid.y - o.ym) < apexTol;
        });
        if (!occupied) return arcPts;
      }
      return anyValid ? null : undefined;
    };

    let cornerArc = tryBuildCornerCircleArc(rawTapPt, rawChord);
    if (cornerArc === null) return;
    if (cornerArc === undefined) {
      cornerArc = tryBuildOuterCornerCircleArc();
    }
    if (cornerArc === null) return;
    if (cornerArc !== undefined) {
      p1 = cornerArc.p1;
      p2 = cornerArc.p2;
      xm = clamp(cornerArc.mid.x, 0, width);
      ym = clamp(cornerArc.mid.y, 0, height);
    } else {
      const tapPt = quantizeTapWithSpacing(rawTapPt);
      if (!tapPt) return;
      const chord = findAutoCurveChordAtPoint(tapPt);
      if (!chord) return;
      p1 = chord.p1;
      p2 = chord.p2;
      const { outwardDir } = chord;
      const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (len < 0.8) return;
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const bulge = Math.max(
        0.12,
        Math.min(len * 0.42, Math.min(26, Math.round(len * 0.2071 * 100) / 100)),
      );
      xm = clamp(Math.round((mx + outwardDir.x * bulge) * 100) / 100, 0, width);
      ym = clamp(Math.round((my + outwardDir.y * bulge) * 100) / 100, 0, height);
      if (Math.hypot(xm - mx, ym - my) < 0.1) {
        xm = clamp(Math.round((mx - outwardDir.x * bulge) * 100) / 100, 0, width);
        ym = clamp(Math.round((my - outwardDir.y * bulge) * 100) / 100, 0, height);
      }
    }
    if (!getArcGeometry(p1, { x: xm, y: ym }, p2)) return;

    const arc: DocumentObject = {
      id: generateUuid(),
      type: "arc",
      layerId: activeLayerId,
      x1: p1.x,
      y1: p1.y,
      xm,
      ym,
      x2: p2.x,
      y2: p2.y,
      fill: "none",
      stroke: activeStroke === "none" ? "#202820" : activeStroke,
      strokeWidth: activeStrokeWidth,
      opacity: activeOpacity,
      blendMode: activeBlendMode,
    };
    const mirroredArcs = expandObjectWithMirror(arc, mirrorMode, width, height, generateUuid);
    commitObjects(
      [...objects, ...mirroredArcs],
      mirroredArcs.length > 1
        ? `Kurva Auto-Tepi (${mirroredArcs.length}× Mirror)`
        : "Kurva Auto-Tepi dibuat",
    );
    clearSelection();
    setArcStart(null);
    setArcEnd(null);
    setArcPreview(null);
  }

  function createAutoHatchLineAtTap(rawTapPt: Coordinate) {
    if (!currentLayer || !currentLayer.visible || currentLayer.locked) return;
    const sp = autoHatchLineSpacingMm > 0 && Number.isFinite(autoHatchLineSpacingMm) ? autoHatchLineSpacingMm : 2;
    const segs = getAutoCurveBoundarySegs();

    const commitLineSeg = (p1: Coordinate, p2: Coordinate, labelPrefix: string) => {
      if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 0.8) return;
      const line: DocumentObject = {
        id: generateUuid(),
        type: "line",
        layerId: activeLayerId,
        x1: Math.round(p1.x * 100) / 100,
        y1: Math.round(p1.y * 100) / 100,
        x2: Math.round(p2.x * 100) / 100,
        y2: Math.round(p2.y * 100) / 100,
        isHatch: true,
        stroke: activeStroke === "none" ? "#202820" : activeStroke,
        strokeWidth: activeStrokeWidth,
        opacity: activeOpacity,
        blendMode: activeBlendMode,
      };
      const mirroredLines = expandObjectWithMirror(line, mirrorMode, width, height, generateUuid);
      commitObjects(
        [...objects, ...mirroredLines],
        mirroredLines.length > 1 ? `${labelPrefix} (${mirroredLines.length}× Mirror)` : labelPrefix,
      );
      selectOnly(line.id);
    };

    if (autoHatchLineMode === "fan") {
      const localSegsForVerts = segs.filter(
        (s) =>
          Math.max(s.a.x, s.b.x) >= rawTapPt.x - 30 &&
          Math.min(s.a.x, s.b.x) <= rawTapPt.x + 30 &&
          Math.max(s.a.y, s.b.y) >= rawTapPt.y - 30 &&
          Math.min(s.a.y, s.b.y) <= rawTapPt.y + 30,
      );
      const vertSearchSegs = localSegsForVerts.length > 0 ? localSegsForVerts : segs;
      const wasmNearest = nearestStructuralVertexWithWasm(rawTapPt, vertSearchSegs);
      if (wasmNearest !== undefined) {
        if (!autoHatchPivot) {
          if (wasmNearest) setAutoHatchPivot(wasmNearest);
          return;
        }
        if (wasmNearest && Math.hypot(wasmNearest.x - rawTapPt.x, wasmNearest.y - rawTapPt.y) < 2.5 && Math.hypot(wasmNearest.x - autoHatchPivot.x, wasmNearest.y - autoHatchPivot.y) > 4) {
          setAutoHatchPivot(wasmNearest);
          return;
        }
      } else {
      // Kumpulkan titik sudut struktural (bukan garis arsir) di sekitar area ketukan
      const rawVerts: Coordinate[] = [];
      for (const s of vertSearchSegs) {
        rawVerts.push(s.a, s.b);
      }
      for (let i = 0; i < vertSearchSegs.length; i++) {
        const s1 = vertSearchSegs[i];
        for (let j = i + 1; j < vertSearchSegs.length; j++) {
          const s2 = vertSearchSegs[j];
          const a1 = s1.b.y - s1.a.y;
          const b1 = s1.a.x - s1.b.x;
          const c1 = a1 * s1.a.x + b1 * s1.a.y;
          const a2 = s2.b.y - s2.a.y;
          const b2 = s2.a.x - s2.b.x;
          const c2 = a2 * s2.a.x + b2 * s2.a.y;
          const det = a1 * b2 - a2 * b1;
          if (Math.abs(det) < 1e-5) continue;
          const ix = (b2 * c1 - b1 * c2) / det;
          const iy = (a1 * c2 - a2 * c1) / det;
          const on1 = ix >= Math.min(s1.a.x, s1.b.x) - 0.1 && ix <= Math.max(s1.a.x, s1.b.x) + 0.1 && iy >= Math.min(s1.a.y, s1.b.y) - 0.1 && iy <= Math.max(s1.a.y, s1.b.y) + 0.1;
          const on2 = ix >= Math.min(s2.a.x, s2.b.x) - 0.1 && ix <= Math.max(s2.a.x, s2.b.x) + 0.1 && iy >= Math.min(s2.a.y, s2.b.y) - 0.1 && iy <= Math.max(s2.a.y, s2.b.y) + 0.1;
          if (on1 && on2) {
            rawVerts.push({ x: ix, y: iy });
          }
        }
      }

      const verts: Coordinate[] = [];
      for (const v of rawVerts) {
        if (!verts.some((u) => Math.hypot(u.x - v.x, u.y - v.y) < 0.5)) {
          verts.push(v);
        }
      }
      verts.sort((a, b) => Math.hypot(a.x - rawTapPt.x, a.y - rawTapPt.y) - Math.hypot(b.x - rawTapPt.x, b.y - rawTapPt.y));

      // Jika belum ada sudut pusat terkunci, ketukan pertama mengunci sudut terdekat!
      if (!autoHatchPivot) {
        const nearest = verts[0];
        if (nearest) {
          setAutoHatchPivot(nearest);
        }
        return;
      }

      // Jika pengguna mengetuk tepat di sudut lain (< 2.5 mm dari sudut baru dan > 4 mm dari pivot lama), pindahkan pivot ke sudut baru
      const nearest = verts[0];
      if (nearest && Math.hypot(nearest.x - rawTapPt.x, nearest.y - rawTapPt.y) < 2.5 && Math.hypot(nearest.x - autoHatchPivot.x, nearest.y - autoHatchPivot.y) > 4) {
        setAutoHatchPivot(nearest);
        return;
      }
      }

      const pivot = autoHatchPivot;
      const dTap = Math.hypot(rawTapPt.x - pivot.x, rawTapPt.y - pivot.y);
      if (dTap < 0.8) return;

      const isOnExistingWall = (p1: Coordinate, p2: Coordinate) => {
        const samples = [0.25, 0.5, 0.75];
        return samples.every((frac) => {
          const mx = p1.x + (p2.x - p1.x) * frac;
          const my = p1.y + (p2.y - p1.y) * frac;
          return segs.some((s) => {
            const slx = s.b.x - s.a.x;
            const sly = s.b.y - s.a.y;
            const slen2 = slx * slx + sly * sly;
            if (slen2 < 1e-4) return false;
            const t = clamp(((mx - s.a.x) * slx + (my - s.a.y) * sly) / slen2, 0, 1);
            const px = s.a.x + t * slx;
            const py = s.a.y + t * sly;
            return Math.hypot(mx - px, my - py) < 0.55;
          });
        });
      };

      const pTol = 0.8;
      const eTol = Math.max(sp * 0.45, 0.35);
      const isOccupied = (candPt: Coordinate) =>
        objects.some((o) => {
          if (o.type !== "line") return false;
          const matchA = Math.hypot(o.x1 - pivot.x, o.y1 - pivot.y) < pTol && Math.hypot(o.x2 - candPt.x, o.y2 - candPt.y) < eTol;
          const matchB = Math.hypot(o.x2 - pivot.x, o.y2 - pivot.y) < pTol && Math.hypot(o.x1 - candPt.x, o.y1 - candPt.y) < eTol;
          return matchA || matchB;
        });

      // Raycast cepat ke sisi seberang & mulai mengisi urut dari pinggir (0 -> maxSteps) dengan jarak rata
      const dirX = (rawTapPt.x - pivot.x) / dTap;
      const dirY = (rawTapPt.y - pivot.y) / dTap;
      const oppHit = castAutoCurveRay(pivot, dirX, dirY, segs);
      if (!oppHit) return;

      const targetSeg = oppHit.seg;
      const sLen = Math.hypot(targetSeg.b.x - targetSeg.a.x, targetSeg.b.y - targetSeg.a.y);
      if (sLen < 1) return;
      const uxSeg = (targetSeg.b.x - targetSeg.a.x) / sLen;
      const uySeg = (targetSeg.b.y - targetSeg.a.y) / sLen;
      const probe: Coordinate = {
        x: oppHit.pt.x - dirX * 0.35,
        y: oppHit.pt.y - dirY * 0.35,
      };
      const otherSegs = segs.filter((s) => s !== targetSeg);
      const wallPos = castAutoCurveRay(probe, uxSeg, uySeg, otherSegs);
      const wallNeg = castAutoCurveRay(probe, -uxSeg, -uySeg, otherSegs);
      const projHit = (oppHit.pt.x - targetSeg.a.x) * uxSeg + (oppHit.pt.y - targetSeg.a.y) * uySeg;
      const minS = Math.max(0, wallNeg ? projHit - wallNeg.t : 0);
      const maxS = Math.min(sLen, wallPos ? projHit + wallPos.t : sLen);
      const cellEdgeLen = maxS - minS;
      if (cellEdgeLen < 0.8) return;
      const maxSteps = Math.max(1, Math.round(cellEdgeLen / sp));

      for (let k = 0; k <= maxSteps; k++) {
        const sDist = minS + (k / maxSteps) * cellEdgeLen;
        const candPt: Coordinate = {
          x: targetSeg.a.x + uxSeg * sDist,
          y: targetSeg.a.y + uySeg * sDist,
        };
        if (Math.hypot(candPt.x - pivot.x, candPt.y - pivot.y) < 1.2) continue;
        if (isOnExistingWall(pivot, candPt)) continue;
        if (!isOccupied(candPt)) {
          commitLineSeg(pivot, candPt, "Garis Kipas");
          return;
        }
      }
      return;
    }

    // Mode Sejajar: garis arsir (isHatch) tidak membelah kotak, sehingga jarak sp tetap konsisten di dalam kotak
    const anglesToTest: number[] =
      autoHatchLineDir === "h"
        ? [0]
        : autoHatchLineDir === "v"
          ? [Math.PI / 2]
          : autoHatchLineDir === "d1"
            ? [Math.PI / 4]
            : autoHatchLineDir === "d2"
              ? [(3 * Math.PI) / 4]
              : Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 24);

    const findLineChord = (pt: Coordinate) => {
      let bestObjPair: { len: number; p1: Coordinate; p2: Coordinate } | null = null;
      let bestAnyPair: { len: number; p1: Coordinate; p2: Coordinate } | null = null;
      for (const ang of anglesToTest) {
        const ux = Math.cos(ang);
        const uy = Math.sin(ang);
        const hitPos = castAutoCurveRay(pt, ux, uy, segs);
        const hitNeg = castAutoCurveRay(pt, -ux, -uy, segs);
        if (!hitPos || !hitNeg) continue;
        const totalLen = hitPos.t + hitNeg.t;
        if (totalLen < 1.5) continue;
        if (hitPos.seg.isObj && hitNeg.seg.isObj) {
          if (!bestObjPair || totalLen < bestObjPair.len) {
            bestObjPair = { len: totalLen, p1: hitNeg.pt, p2: hitPos.pt };
          }
        }
        if (!bestAnyPair || totalLen < bestAnyPair.len) {
          bestAnyPair = { len: totalLen, p1: hitNeg.pt, p2: hitPos.pt };
        }
      }
      return bestObjPair ?? bestAnyPair;
    };

    const first = findLineChord(rawTapPt);
    if (!first) return;
    const dx = first.p2.x - first.p1.x;
    const dy = first.p2.y - first.p1.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return;
    const nx = -dy / len;
    const ny = dx / len;
    const hitPos = castAutoCurveRay(rawTapPt, nx, ny, segs);
    const hitNeg = castAutoCurveRay(rawTapPt, -nx, -ny, segs);
    const tPos = hitPos ? hitPos.t : 0;
    const tNeg = hitNeg ? hitNeg.t : 0;
    const margin = Math.min(0.6, sp * 0.25);
    const minT = -tNeg + margin;
    const maxT = tPos - margin;
    const maxSteps = Math.floor((tNeg + tPos - margin) / sp);
    if (maxSteps < 1 || maxT <= minT) {
      commitLineSeg(first.p1, first.p2, "Garis Auto-Arsir");
      return;
    }

    const startStep = clamp(Math.round(tNeg / sp), 1, maxSteps);
    const order: number[] = [];
    for (let k = startStep; k <= maxSteps; k++) order.push(k);
    for (let k = startStep - 1; k >= 1; k--) order.push(k);

    const occTol = Math.max(sp * 0.48, 0.35);
    for (const k of order) {
      const t = k * sp - tNeg;
      if (t < minT || t > maxT) continue;
      const candPt: Coordinate = {
        x: clamp(rawTapPt.x + nx * t, 0.1, width - 0.1),
        y: clamp(rawTapPt.y + ny * t, 0.1, height - 0.1),
      };
      const chord = findLineChord(candPt);
      if (!chord) continue;
      const cmx = (chord.p1.x + chord.p2.x) / 2;
      const cmy = (chord.p1.y + chord.p2.y) / 2;
      const occupied = objects.some((o) => {
        if (o.type !== "line") return false;
        const omx = (o.x1 + o.x2) / 2;
        const omy = (o.y1 + o.y2) / 2;
        return Math.hypot(cmx - omx, cmy - omy) < occTol;
      });
      if (!occupied) {
        commitLineSeg(chord.p1, chord.p2, "Garis Auto-Arsir");
        return;
      }
    }
  }

  function saveTextModal() {
    if (!textModal) return;
    const trimmed = textModal.content.trim();
    if (!trimmed) {
      setTextModal(null);
      return;
    }
    const safeSize = clamp(Math.round(Number(textModal.fontSize) || 10), 4, 200);
    if (textModal.mode === "create") {
      if (!currentLayer || !currentLayer.visible || currentLayer.locked) {
        setTextModal(null);
        return;
      }
      const newText: DocumentObject = {
        id: generateUuid(),
        type: "text",
        layerId: activeLayerId,
        x: textModal.x,
        y: textModal.y,
        content: trimmed,
        fontSize: safeSize,
        color: textModal.color || "#202820",
        opacity: activeOpacity,
        blendMode: activeBlendMode,
      };
      commitObjects([...objects, newText], "Teks dibuat");
      selectOnly(newText.id);
    } else if (textModal.id) {
      const next = objects.map((obj) =>
        obj.id === textModal.id && obj.type === "text"
          ? {
              ...obj,
              content: trimmed,
              fontSize: safeSize,
              color: textModal.color || obj.color,
            }
          : obj,
      );
      commitObjects(next, "Teks diubah");
    }
    setTextModal(null);
  }

  function updateSelectedText(field: string, raw: string) {
    if (!selectedId || selectedLayer?.locked) return;

    const next = objects.map((object) => {
      if (object.id !== selectedId || object.type !== "text") return object;

      if (field === "content") {
        const value = raw.trim();
        if (!value) return object;
        return { ...object, content: value };
      }

      if (field === "fontSize") {
        const value = Number(raw);
        if (!Number.isFinite(value) || value < 4) return object;
        return { ...object, fontSize: Math.round(value) };
      }

      if (field === "color") {
        if (!/^#[0-9a-fA-F]{6}$/.test(raw)) return object;
        return { ...object, color: raw };
      }

      return object;
    });

    if (JSON.stringify(next) !== JSON.stringify(objects)) {
      commitObjects(next, `Properti ${field} diubah`);
    }
  }

  function updateSelectedRotation(raw: string) {
    if (selectedObjects.length === 0) return;

    const value = Number(raw);
    if (!Number.isFinite(value)) return;

    let rotation = normalizeRotation(value);
    if (rotationSnap) {
      rotation = normalizeRotation(Math.round(rotation / 15) * 15);
    }

    const selectableIds = getRotationSelectableIds(objects, layers, selectedIds);
    if (selectableIds.size === 0) return;

    const next = objects.map((object) =>
      selectableIds.has(object.id) ? { ...object, rotation } : object,
    );

    if (JSON.stringify(next) !== JSON.stringify(objects)) {
      commitObjects(next, "Properti rotasi diubah");
    }
  }

  function adjustSelectedRotation(delta: number) {
    if (selectedObjects.length === 0) return;

    const selectableIds = getRotationSelectableIds(objects, layers, selectedIds);
    if (selectableIds.size === 0) return;

    const next = objects.map((object) =>
      selectableIds.has(object.id)
        ? { ...object, rotation: normalizeRotation(getRotation(object) + delta) }
        : object,
    );

    if (JSON.stringify(next) !== JSON.stringify(objects)) {
      commitObjects(next, "Rotasi diubah");
    }
  }

  function resetSelectedRotation() {
    if (selectedObjects.length === 0) return;

    const selectableIds = getRotationSelectableIds(objects, layers, selectedIds);
    if (selectableIds.size === 0) return;

    const next = objects.map((object) =>
      selectableIds.has(object.id) ? { ...object, rotation: 0 } : object,
    );

    if (JSON.stringify(next) !== JSON.stringify(objects)) {
      commitObjects(next, "Rotasi direset");
    }
  }

  function duplicateSelected() {
    cancelPendingTap();

    if (selectedObjects.length === 0) return;

    const locked = selectedObjects.some((object) => {
      const layer = layers.find((item) => item.id === object.layerId);
      return !layer || layer.locked;
    });
    if (locked) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const object of selectedObjects) {
      const bounds = getObjectBounds(object);
      minX = Math.min(minX, bounds.minX);
      maxX = Math.max(maxX, bounds.maxX);
      minY = Math.min(minY, bounds.minY);
      maxY = Math.max(maxY, bounds.maxY);
    }

    let dx = GRID_SIZE;
    let dy = GRID_SIZE;

    if (maxX + dx > width) dx = -GRID_SIZE;
    if (maxY + dy > height) dy = -GRID_SIZE;

    const copies: DocumentObject[] = selectedObjects.map((object) => ({
      ...translateObject(object, dx, dy),
      id: generateUuid(),
      layerId: object.layerId ?? activeLayerId,
    }));

    commitObjects([...objects, ...copies], "Objek diduplikasi");
    setSelectedIds(copies.map((object) => object.id));
    setSelectedId(copies[0]?.id ?? null);
  }

  function deleteSelected() {
    cancelPendingTap();

    if (selectedObjects.length === 0) return;

    const locked = selectedObjects.some((object) => {
      const layer = layers.find((item) => item.id === object.layerId);
      return !layer || layer.locked;
    });
    if (locked) return;

    const nextObjects = objects.filter(
      (object) => !selectedIds.includes(object.id),
    );

    commitObjects(nextObjects, "Objek dihapus");
    clearSelection();
  }

  function nudgeSelected(dx: number, dy: number) {
    if (selectedObjects.length === 0) return;
    const locked = selectedObjects.some((object) => {
      const layer = layers.find((item) => item.id === object.layerId);
      return !layer || layer.locked;
    });
    if (locked) return;
    const selectedSet = new Set(selectedIds);
    const nextObjects = objects.map((object) =>
      selectedSet.has(object.id) ? translateObject(object, dx, dy) : object,
    );
    commitObjects(nextObjects, "Geser objek");
  }

  async function handleWorkspaceBack() {
    try {
      saveStatusRef.current = "saving";
      setSaveStatus("saving");
      await saveDocument(currentDocument);
      isDirtyRef.current = false;
      saveStatusRef.current = "saved";
      setSaveStatus("saved");
      onBack();
    } catch (error) {
      console.error("Gagal menyimpan sebelum keluar:", error);
      isDirtyRef.current = true;
      saveStatusRef.current = "error";
      setSaveStatus("error");
      const leave = window.confirm(
        "Penyimpanan terakhir gagal. Tetap keluar dari Workspace?"
      );
      if (leave) onBack();
    }
  }


  function getEditableSelectedIds(): string[] {
    return selectedIds.filter((id) => {
      const obj = objects.find((item) => item.id === id);
      if (!obj) return false;
      const layer = layers.find((l) => l.id === obj.layerId);
      return !layer?.locked;
    });
  }

  function runArtworkGenerator(recipe: NirmanaRecipe, labelPrefix = "Karya Otomatis") {
    if (!currentLayer || !currentLayer.visible || currentLayer.locked) {
      setGenStatusMsg("Pilih layer aktif yang tidak terkunci.");
      return;
    }
    const generated = generateNirmanaArtwork(
      recipe,
      width,
      height,
      activeLayerId,
      generateUuid,
    );
    const nextObjects = genReplaceCanvas ? generated : [...objects, ...generated];
    commitObjects(nextObjects, `${labelPrefix} (${generated.length} objek)`);
    clearSelection();
    setGenStyle(recipe.style);
    setGenColor(recipe.baseColor);
    setGenMonochrome(recipe.monochrome);
    setGenDensity(recipe.density);
    setGenWithShadows(recipe.withShadows);
    setGenStatusMsg(`Selesai! ${generated.length} objek vektor siap diedit di kanvas.`);
  }

  async function handleGenerateFromPrompt() {
    const clean = genPrompt.trim();
    if (!clean) {
      setGenStatusMsg("Ketik ide karya dulu, misalnya: wajik gradasi merah atau ilusi bintang biru.");
      return;
    }
    setGenBusy(true);
    setGenStatusMsg("Menerjemahkan ide ke komposisi vektor...");
    try {
      const res = await fetch("/api/ai-generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: clean }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok && data.recipe) {
        runArtworkGenerator(data.recipe as NirmanaRecipe, "Karya AI");
      } else {
        const localRecipe = parsePromptToRecipe(clean, Date.now());
        runArtworkGenerator(localRecipe, "Karya Generator");
      }
    } catch {
      const localRecipe = parsePromptToRecipe(clean, Date.now());
      runArtworkGenerator(localRecipe, "Karya Generator");
    } finally {
      setGenBusy(false);
    }
  }

  function applyRectangleScale(percent: number) {
    if (!selectedObject || selectedObject.type !== "rectangle") return;
    if (!Number.isFinite(percent) || percent <= 0) return;
    const factor = Math.max(0.05, Math.min(20, percent / 100));
    const newW = Math.max(1, Number((selectedObject.width * factor).toFixed(2)));
    const newH = Math.max(1, Number((selectedObject.height * factor).toFixed(2)));
    const cx = selectedObject.x + selectedObject.width / 2;
    const cy = selectedObject.y + selectedObject.height / 2;
    const nextX = Number((cx - newW / 2).toFixed(2));
    const nextY = Number((cy - newH / 2).toFixed(2));
    const next = objects.map((obj) =>
      obj.id === selectedObject.id && obj.type === "rectangle"
        ? { ...obj, x: nextX, y: nextY, width: newW, height: newH }
        : obj,
    );
    commitObjects(next, `Skala kotak ${Math.round(percent)}%`);
  }

  function applyFillColor(color: string) {
    setActiveFill(color);
    setActiveFillGradient(null);
    if (color !== "none") recordRecentColor(color);
    const editableIds = getEditableSelectedIds();
    if (editableIds.length === 0) return;

    const editableSet = new Set(editableIds);
    const next = objects.map((obj) => {
      if (!editableSet.has(obj.id)) return obj;
      if (obj.type === "text") {
        return { ...obj, color: color === "none" ? "#202820" : color, fillGradient: null };
      }
      return { ...obj, fill: color, fillGradient: null };
    });
    commitObjects(next, "Warna isi diubah");
  }

  function applyFillGradient(gradient: GradientFill | null) {
    if (!gradient) {
      setActiveFillGradient(null);
      const editableIds = getEditableSelectedIds();
      if (editableIds.length === 0) return;
      const editableSet = new Set(editableIds);
      const next = objects.map((obj) =>
        editableSet.has(obj.id) ? { ...obj, fillGradient: null } : obj,
      );
      commitObjects(next, "Gradasi isi dimatikan");
      return;
    }

    const norm = normalizeGradientFill(gradient);
    setActiveFillGradient(norm);
    const fallbackColor = norm.stops[0]?.color ?? "#1e88e5";
    setActiveFill(fallbackColor);
    for (const st of norm.stops) {
      recordRecentColor(st.color);
    }

    const editableIds = getEditableSelectedIds();
    if (editableIds.length === 0) return;
    const editableSet = new Set(editableIds);
    const next = objects.map((obj) => {
      if (!editableSet.has(obj.id)) return obj;
      if (obj.type === "text") {
        return { ...obj, color: fallbackColor, fillGradient: norm };
      }
      return { ...obj, fill: fallbackColor, fillGradient: norm };
    });
    commitObjects(next, "Multi-Stop Gradient diterapkan");
  }

  function applyStrokeColor(color: string) {
    setActiveStroke(color);
    if (color !== "none") {
      setBrushColor(color);
      recordRecentColor(color);
    }
    const editableIds = getEditableSelectedIds();
    if (editableIds.length === 0) return;

    const editableSet = new Set(editableIds);
    const next = objects.map((obj) => {
      if (!editableSet.has(obj.id)) return obj;
      if (obj.type === "text") {
        return { ...obj, color: color === "none" ? "#202820" : color };
      }
      return { ...obj, stroke: color };
    });
    commitObjects(next, "Warna garis diubah");
  }

  function applyStrokeWidthValue(nextWidth: number) {
    if (!Number.isFinite(nextWidth) || nextWidth < 0) return;
    setActiveStrokeWidth(nextWidth);
    const editableIds = getEditableSelectedIds();
    if (editableIds.length === 0) return;

    const editableSet = new Set(editableIds);
    const next = objects.map((obj) =>
      editableSet.has(obj.id) ? { ...obj, strokeWidth: nextWidth } : obj,
    );
    commitObjects(next, "Tebal garis diubah");
  }

  function applyOpacityValue(nextOpacity: number) {
    if (!Number.isFinite(nextOpacity)) return;
    const clampedOpacity = clamp(nextOpacity, 0.1, 1);
    setActiveOpacity(clampedOpacity);
    const editableIds = getEditableSelectedIds();
    if (editableIds.length === 0) return;

    const editableSet = new Set(editableIds);
    const next = objects.map((obj) =>
      editableSet.has(obj.id) ? { ...obj, opacity: clampedOpacity } : obj,
    );
    commitObjects(next, "Opasitas diubah");
  }

  function runAutoGridWithOptions(opts: {
    mode: AutoGridMode;
    sizeMm: number;
    marginMm: number;
    spokes: number;
    layerTitlePrefix?: string;
  }) {
    if (!autoGridNewLayer && (!currentLayer || !currentLayer.visible || currentLayer.locked)) {
      return;
    }

    const size = clamp(Math.round(opts.sizeMm), 5, 300);
    const maxMargin = Math.max(0, Math.floor(Math.min(width, height) / 2) - 1);
    const margin = clamp(
      Number.isFinite(opts.marginMm) ? opts.marginMm : 0,
      0,
      maxMargin,
    );

    const modeLabels: Record<AutoGridMode, string> = {
      square: "Kotak",
      diagonal: "Diagonal",
      isometric: "Isometrik",
      radial: "Radial",
    };
    const modeLabel = modeLabels[opts.mode];
    const layerTitle = opts.layerTitlePrefix ?? `Auto Grid ${modeLabel} ${size} mm`;

    let targetLayerId = activeLayerId;
    let nextLayers = layers;

    if (autoGridNewLayer) {
      const nextOrder =
        layers.length > 0 ? Math.max(...layers.map((l) => l.order)) + 1 : 0;
      const gridLayer: DocumentLayer = {
        id: generateUuid(),
        name: layerTitle,
        visible: true,
        locked: false,
        order: nextOrder,
      };
      targetLayerId = gridLayer.id;
      nextLayers = [...layers, gridLayer];
    }

    const strokeColor = activeStroke === "none" ? "#202820" : activeStroke;
    const newCells = generateAutoGridObjects({
      mode: opts.mode,
      sizeMm: size,
      marginMm: margin,
      canvasWidth: width,
      canvasHeight: height,
      radialSpokes: opts.spokes,
      layerId: targetLayerId,
      strokeColor,
      strokeWidth: activeStrokeWidth,
      opacity: activeOpacity,
      genId: generateUuid,
    });

    if (newCells.length === 0) return;

    const historyLabel = `${layerTitle} (${newCells.length} sel)`;
    const nextObjects = [...objects, ...newCells];
    if (autoGridNewLayer) {
      setLayers(nextLayers);
      setActiveLayerId(targetLayerId);
      setObjects(nextObjects);
      const entry = createHistoryEntry(historyLabel, nextObjects, nextLayers);
      const updated = pushHistoryEntry(history, historyIndex, entry);
      setHistory(updated.history);
      setHistoryIndex(updated.index);
    } else {
      commitObjects(nextObjects, historyLabel);
    }
    clearSelection();
  }

  function generateAutoGrid() {
    runAutoGridWithOptions({
      mode: autoGridMode,
      sizeMm: autoGridSize,
      marginMm: autoGridMargin,
      spokes: radialSpokes,
    });
  }

  function applyStarterAutoGridPreset(
    preset: "square4x4" | "square6x6" | "diagonal4x4" | "radial12",
  ) {
    const maxMargin = Math.max(0, Math.floor(Math.min(width, height) / 2) - 1);
    const margin = clamp(
      Number.isFinite(autoGridMargin) ? autoGridMargin : 0,
      0,
      maxMargin,
    );
    const innerSpan = Math.max(20, Math.min(width - margin * 2, height - margin * 2));

    if (preset === "square4x4") {
      const cell = clamp(Math.floor(innerSpan / 4), 5, 300);
      setAutoGridMode("square");
      setAutoGridSize(cell);
      runAutoGridWithOptions({
        mode: "square",
        sizeMm: cell,
        marginMm: margin,
        spokes: radialSpokes,
        layerTitlePrefix: `Preset Kotak 4×4 (${cell} mm)`,
      });
    } else if (preset === "square6x6") {
      const cell = clamp(Math.floor(innerSpan / 6), 5, 300);
      setAutoGridMode("square");
      setAutoGridSize(cell);
      runAutoGridWithOptions({
        mode: "square",
        sizeMm: cell,
        marginMm: margin,
        spokes: radialSpokes,
        layerTitlePrefix: `Preset Kotak 6×6 (${cell} mm)`,
      });
    } else if (preset === "diagonal4x4") {
      const cell = clamp(Math.floor(innerSpan / 4), 5, 300);
      setAutoGridMode("diagonal");
      setAutoGridSize(cell);
      runAutoGridWithOptions({
        mode: "diagonal",
        sizeMm: cell,
        marginMm: margin,
        spokes: radialSpokes,
        layerTitlePrefix: `Preset Diagonal 45° (${cell} mm)`,
      });
    } else {
      const ringSize = clamp(Math.floor(innerSpan / 8), 8, 300);
      setAutoGridMode("radial");
      setAutoGridSize(ringSize);
      setRadialSpokes(12);
      runAutoGridWithOptions({
        mode: "radial",
        sizeMm: ringSize,
        marginMm: margin,
        spokes: 12,
        layerTitlePrefix: "Preset Radial Kipas 12",
      });
    }
  }

  const isStrokeableObject = (obj: DocumentObject) => {
    if (obj.type === "point" || obj.type === "text" || obj.type === "brush") return false;
    // Poligon isi murni hasil tool Fill (strokeWidth === 0) bukan garis rangka
    if (obj.type === "polygon" && obj.stroke === "none" && obj.strokeWidth === 0) {
      return false;
    }
    const layer = layers.find((l) => l.id === obj.layerId);
    return !layer || (layer.visible && !layer.locked);
  };

  const editableStrokeObjects = objects.filter(isStrokeableObject);
  const hasVisibleOutlines = editableStrokeObjects.some(
    (obj) => (obj.stroke ?? "#202820") !== "none",
  );

  function toggleAllOutlines() {
    if (editableStrokeObjects.length === 0) return;

    const shouldHide = hasVisibleOutlines;
    const restoredStroke = activeStroke === "none" ? "#202820" : activeStroke;
    const restoredWidth = activeStrokeWidth > 0 ? activeStrokeWidth : 0.7;

    const next = objects.map((obj) => {
      if (!isStrokeableObject(obj)) return obj;
      return shouldHide
        ? { ...obj, stroke: "none" }
        : {
            ...obj,
            stroke: restoredStroke,
            strokeWidth:
              typeof obj.strokeWidth === "number" && obj.strokeWidth > 0
                ? obj.strokeWidth
                : restoredWidth,
          };
    });

    commitObjects(
      next,
      shouldHide ? "Semua garis disembunyikan" : "Semua garis ditampilkan",
    );
  }

  function handleExportSvg() {
    exportDocumentAsSvg(currentDocument);
  }

  function handlePatternRepeat(mode: RepeatPatternMode) {
    if (!selectedObject || selectedLayer?.locked) return;
    const copies = generatePatternRepeat(
      selectedObject,
      mode,
      repeatCount,
      width,
      height,
      generateUuid,
    );
    if (copies.length === 0) return;
    const labelMap: Record<RepeatPatternMode, string> = {
      radial: `Duplikasi Radial (${repeatCount}×)`,
      linear: `Duplikasi Deret Gradasi (${repeatCount}×)`,
      spin: `Duplikasi Putar (${repeatCount}×)`,
    };
    commitObjects([...objects, ...copies], labelMap[mode]);
  }

  async function handleExportTimelapse() {
    if (timelapseProgress !== null) return;
    setTimelapseProgress(1);
    try {
      await exportDocumentAsTimelapse(currentDocument, (pct) => {
        setTimelapseProgress(pct);
      });
    } catch (err) {
      window.alert(
        err instanceof Error ? err.message : "Gagal merekam video timelapse.",
      );
    } finally {
      setTimelapseProgress(null);
    }
  }

  async function handleExportFramedPng(frameStyle: FramedPngStyle = "gallery") {
    if (exportingPng) return;
    setExportingPng(true);
    try {
      await exportDocumentAsFramedPng(currentDocument, 300, frameStyle);
    } catch (error) {
      console.error("Export PNG Bingkai gagal:", error);
      alert("Gagal mengekspor PNG Bingkai.");
    } finally {
      setExportingPng(false);
    }
  }

  async function handleExportPng() {
    if (exportingPng) return;
    setExportingPng(true);
    try {
      await exportDocumentAsPng(currentDocument, 300);
    } catch (error) {
      console.error("Export PNG gagal:", error);
      alert("Gagal mengekspor PNG. Coba lagi atau gunakan Export SVG.");
    } finally {
      setExportingPng(false);
    }
  }

  async function handleExportPdf() {
    if (exportingPng) return;
    setExportingPng(true);
    try {
      await exportDocumentAsPdf(currentDocument, 300);
    } catch (error) {
      console.error("Export PDF gagal:", error);
      alert("Gagal mengekspor PDF. Coba lagi atau gunakan Export SVG.");
    } finally {
      setExportingPng(false);
    }
  }

  function handleChangePaperSize(nextSize: "A4" | "A3") {
    const base = PAPER_DIMENSIONS[nextSize];
    const nextW = docOrientation === "portrait" ? base.width : base.height;
    const nextH = docOrientation === "portrait" ? base.height : base.width;
    setDocPaperSize(nextSize);
    setDocWidth(nextW);
    setDocHeight(nextH);
  }

  function handleChangeOrientation(nextOrientation: Orientation) {
    if (nextOrientation === docOrientation) return;
    setDocOrientation(nextOrientation);
    setDocWidth(docHeight);
    setDocHeight(docWidth);
  }

  function applyCompositionPreset(
    preset: "grid2x2" | "grid3x3" | "symmetry" | "radial",
  ) {
    const maxMargin = Math.max(0, Math.floor(Math.min(width, height) / 3));
    const m = clamp(Number.isFinite(layoutMargin) ? layoutMargin : 15, 0, maxMargin);
    const x0 = m;
    const y0 = m;
    const w = Number((width - m * 2).toFixed(3));
    const h = Number((height - m * 2).toFixed(3));
    if (w <= 2 || h <= 2) return;

    const strokeColor = activeStroke === "none" ? "#202820" : activeStroke;
    const sw = activeStrokeWidth > 0 ? activeStrokeWidth : 0.7;

    const labelMap: Record<typeof preset, string> = {
      grid2x2: "Layout 2×2",
      grid3x3: "Layout 3×3",
      symmetry: "Layout Simetri",
      radial: "Layout Radial",
    };

    const nextOrder =
      layers.length > 0 ? Math.max(...layers.map((l) => l.order)) + 1 : 0;
    const layoutLayer: DocumentLayer = {
      id: generateUuid(),
      name: labelMap[preset],
      visible: true,
      locked: false,
      order: nextOrder,
    };
    const nextLayers = [...layers, layoutLayer];
    const newObjs: DocumentObject[] = [];

    if (preset === "grid2x2" || preset === "grid3x3") {
      const n = preset === "grid2x2" ? 2 : 3;
      const cw = Number((w / n).toFixed(3));
      const ch = Number((h / n).toFixed(3));
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          newObjs.push({
            id: generateUuid(),
            type: "rectangle",
            layerId: layoutLayer.id,
            x: Number((x0 + c * cw).toFixed(3)),
            y: Number((y0 + r * ch).toFixed(3)),
            width: cw,
            height: ch,
            fill: "none",
            stroke: strokeColor,
            strokeWidth: sw,
            opacity: activeOpacity,
          });
        }
      }
    } else if (preset === "symmetry") {
      const cx = Number((x0 + w / 2).toFixed(3));
      const cy = Number((y0 + h / 2).toFixed(3));
      const x1 = Number((x0 + w).toFixed(3));
      const y1 = Number((y0 + h).toFixed(3));
      newObjs.push(
        {
          id: generateUuid(),
          type: "rectangle",
          layerId: layoutLayer.id,
          x: x0,
          y: y0,
          width: w,
          height: h,
          fill: "none",
          stroke: strokeColor,
          strokeWidth: sw,
          opacity: activeOpacity,
        },
        {
          id: generateUuid(),
          type: "line",
          layerId: layoutLayer.id,
          x1: cx,
          y1: y0,
          x2: cx,
          y2: y1,
          stroke: strokeColor,
          strokeWidth: sw,
          opacity: activeOpacity,
        },
        {
          id: generateUuid(),
          type: "line",
          layerId: layoutLayer.id,
          x1: x0,
          y1: cy,
          x2: x1,
          y2: cy,
          stroke: strokeColor,
          strokeWidth: sw,
          opacity: activeOpacity,
        },
        {
          id: generateUuid(),
          type: "line",
          layerId: layoutLayer.id,
          x1: x0,
          y1: y0,
          x2: x1,
          y2: y1,
          stroke: strokeColor,
          strokeWidth: sw,
          opacity: activeOpacity,
        },
        {
          id: generateUuid(),
          type: "line",
          layerId: layoutLayer.id,
          x1: x1,
          y1: y0,
          x2: x0,
          y2: y1,
          stroke: strokeColor,
          strokeWidth: sw,
          opacity: activeOpacity,
        },
      );
    } else {
      const cx = Number((x0 + w / 2).toFixed(3));
      const cy = Number((y0 + h / 2).toFixed(3));
      const maxR = Number((Math.min(w, h) / 2).toFixed(3));
      const rings = 4;
      for (let i = 1; i <= rings; i++) {
        newObjs.push({
          id: generateUuid(),
          type: "circle",
          layerId: layoutLayer.id,
          cx,
          cy,
          radius: Number(((maxR * i) / rings).toFixed(3)),
          fill: "none",
          stroke: strokeColor,
          strokeWidth: sw,
          opacity: activeOpacity,
        });
      }
      const spokes = 4;
      for (let i = 0; i < spokes; i++) {
        const angle = (Math.PI * i) / spokes;
        const dx = Math.cos(angle) * maxR;
        const dy = Math.sin(angle) * maxR;
        newObjs.push({
          id: generateUuid(),
          type: "line",
          layerId: layoutLayer.id,
          x1: Number((cx - dx).toFixed(3)),
          y1: Number((cy - dy).toFixed(3)),
          x2: Number((cx + dx).toFixed(3)),
          y2: Number((cy + dy).toFixed(3)),
          stroke: strokeColor,
          strokeWidth: sw,
          opacity: activeOpacity,
        });
      }
    }

    const nextObjects = [...objects, ...newObjs];
    setLayers(nextLayers);
    setActiveLayerId(layoutLayer.id);
    setObjects(nextObjects);
    const entry = createHistoryEntry(
      `${labelMap[preset]} ditambahkan`,
      nextObjects,
      nextLayers,
    );
    const updated = pushHistoryEntry(history, historyIndex, entry);
    setHistory(updated.history);
    setHistoryIndex(updated.index);
    clearSelection();
  }

  const autoGridPresets = [5, 10, 20, 50, 100, 200, 300];
  const autoGridEstimatedCols = Math.max(
    1,
    Math.ceil(Math.max(0, width - autoGridMargin * 2) / clamp(autoGridSize, 5, 300)),
  );
  const autoGridEstimatedRows = Math.max(
    1,
    Math.ceil(Math.max(0, height - autoGridMargin * 2) / clamp(autoGridSize, 5, 300)),
  );

  const displayedFill = selectedObject
    ? selectedObject.type === "text"
      ? selectedObject.color
      : (selectedObject.fill ?? (selectedObject.type === "point" ? "#202820" : "none"))
    : activeFill;

  const displayedStroke = selectedObject
    ? (selectedObject.stroke ?? "#202820")
    : activeStroke;

  const displayedStrokeWidth = selectedObject
    ? (selectedObject.strokeWidth ?? 0.7)
    : activeStrokeWidth;

  function applyBlendModeValue(nextMode: BlendMode) {
    setActiveBlendMode(nextMode);
    const editableIds = getEditableSelectedIds();
    if (editableIds.length === 0) return;

    const editableSet = new Set(editableIds);
    const next = objects.map((obj) =>
      editableSet.has(obj.id) ? { ...obj, blendMode: nextMode } : obj,
    );
    commitObjects(next, "Mode pertemuan warna diubah");
  }

  const displayedOpacity = selectedObject
    ? (selectedObject.opacity ?? 1)
    : activeOpacity;

  const displayedBlendMode: BlendMode = selectedObject
    ? (selectedObject.blendMode ?? "normal")
    : activeBlendMode;

  const displayedFillGradient: GradientFill | null = selectedObject
    ? (selectedObject.fillGradient ?? null)
    : activeFillGradient;

  const canvasUniqueGradients = useMemo(
    () => collectUniqueGradients(objects, activeFillGradient),
    [objects, activeFillGradient],
  );

  // --- Navigasi canvas: ukuran & zoom turunan (100% = 96 DPI). ---
  const paperWidthPx = width * PIXELS_PER_MM;
  const paperHeightPx = height * PIXELS_PER_MM;

  const horizontalSlack =
    (leftToolbarCollapsed ? 24 : 76) + (panelCollapsed ? 24 : 76) + ZOOM_VIEWPORT_SLACK_PX;
  const verticalSlack = 48;

  const fitRatio =
    viewportSize && viewportSize.w > 0 && viewportSize.h > 0
      ? clamp(
          Math.min(
            Math.max(40, viewportSize.w - horizontalSlack) / paperWidthPx,
            Math.max(40, viewportSize.h - verticalSlack) / paperHeightPx,
          ),
          FIT_RATIO_MIN,
          FIT_RATIO_MAX,
        )
      : 0.45;

  const effectiveZoom = zoomMode === "fit" ? fitRatio : zoom;

  function handleTouchStartArea(event: TouchEvent<HTMLDivElement>) {
    if (event.touches.length !== 2) return;
    const area = canvasAreaRef.current;
    if (!area) return;

    // Batalkan interaksi 1-jari yang sedang berjalan agar tidak menggambar garis nyasar saat mencubit/geser 2 jari
    cancelInteraction();

    const t0 = event.touches[0];
    const t1 = event.touches[1];
    const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
    if (dist < 10) return;

    const currentZoom = zoomMode === "fit" ? fitRatio : zoom;
    pinchStateRef.current = {
      startDist: dist,
      startZoom: currentZoom,
      startMidX: (t0.clientX + t1.clientX) / 2,
      startMidY: (t0.clientY + t1.clientY) / 2,
      startScrollLeft: area.scrollLeft,
      startScrollTop: area.scrollTop,
      lastScale: 1,
      isZooming: false,
    };
  }

  function handleTouchMoveArea(event: TouchEvent<HTMLDivElement>) {
    const pinch = pinchStateRef.current;
    if (!pinch || event.touches.length !== 2) return;
    const area = canvasAreaRef.current;
    if (!area) return;

    event.preventDefault();
    const t0 = event.touches[0];
    const t1 = event.touches[1];
    const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
    const midX = (t0.clientX + t1.clientX) / 2;
    const midY = (t0.clientY + t1.clientY) / 2;

    // Geser 2 jari langsung ke scrollLeft/scrollTop tanpa re-render React (mulus 120fps seperti tool Hand)
    const dx = midX - pinch.startMidX;
    const dy = midY - pinch.startMidY;
    area.scrollLeft = pinch.startScrollLeft - dx;
    area.scrollTop = pinch.startScrollTop - dy;

    // Deadzone 5% agar geser 2 jari murni tidak memicu zoom bergetar; saat mencubit, scale lewat GPU transform
    const rawRatio = dist / pinch.startDist;
    if (!pinch.isZooming && Math.abs(rawRatio - 1) > 0.05) {
      pinch.isZooming = true;
    }
    if (pinch.isZooming && frameRef.current) {
      const targetZoom = clamp(pinch.startZoom * rawRatio, 0.2, 4);
      const scaleFactor = targetZoom / pinch.startZoom;
      pinch.lastScale = scaleFactor;
      frameRef.current.style.willChange = "transform";
      frameRef.current.style.transform = `scale(${scaleFactor})`;
    }
  }

  function handleTouchEndArea(event: TouchEvent<HTMLDivElement>) {
    if (event.touches.length < 2) {
      const pinch = pinchStateRef.current;
      pinchStateRef.current = null;
      const area = canvasAreaRef.current;
      const frame = frameRef.current;
      if (pinch && pinch.isZooming && area && frame && frame.getBoundingClientRect().width > 0) {
        const endRect = frame.getBoundingClientRect();
        const areaRect = area.getBoundingClientRect();
        const vpCenterX = areaRect.left + areaRect.width / 2;
        const vpCenterY = areaRect.top + areaRect.height / 2;
        pendingZoomAnchorRef.current = {
          fx: (vpCenterX - endRect.left) / endRect.width,
          fy: (vpCenterY - endRect.top) / endRect.height,
          vpCenterX,
          vpCenterY,
        };
      }
      if (frame) {
        frame.style.transform = "";
        frame.style.willChange = "";
      }
      if (pinch && pinch.isZooming) {
        const nextZoom = clamp(Number((pinch.startZoom * pinch.lastScale).toFixed(3)), 0.2, 4);
        setZoomMode("manual");
        setZoom(nextZoom);
      }
    }
  }

  useLayoutEffect(() => {
    const anchor = pendingZoomAnchorRef.current;
    if (!anchor) return;
    pendingZoomAnchorRef.current = null;
    const area = canvasAreaRef.current;
    const frame = frameRef.current;
    if (!area || !frame) return;
    const newRect = frame.getBoundingClientRect();
    const targetX = newRect.left + anchor.fx * newRect.width;
    const targetY = newRect.top + anchor.fy * newRect.height;
    area.scrollLeft += targetX - anchor.vpCenterX;
    area.scrollTop += targetY - anchor.vpCenterY;
  }, [zoom, zoomMode]);

  function handleZoomStep(delta: number) {
    const base = zoomMode === "fit" ? fitRatio : zoom;
    const next = clamp(Number((base + delta).toFixed(2)), 0.15, 4);
    setZoomMode("manual");
    setZoom(next);
  }

  function setAndSaveCanvasBackdrop(mode: "dark" | "light") {
    setCanvasBackdrop(mode);
    try {
      window.localStorage.setItem("nirmana-canvas-backdrop", mode);
    } catch {
      // ignore storage errors
    }
  }

  function handleZoomFit() {
    setZoomMode("fit");
    setZoom(1);
  }
  const paperFrameWidth = Math.max(1, Math.round(paperWidthPx * effectiveZoom));

  const liveBrushBlur =
    brushLightingPreset !== "none" ||
    brushMode === "shadow" ||
    brushTexture === "glow" ||
    brushTexture === "spray"
      ? brushBlur
      : 0;
  const liveBrushFilterSpec =
    brushPoints.length > 0
      ? getBrushFilterSpec(brushTexture, liveBrushBlur, brushTextureIntensity)
      : null;
  const liveBloomSpec =
    brushPoints.length > 0 && brushTexture === "glow"
      ? { blur: liveBrushBlur || 3.2, intensity: brushTextureIntensity }
      : null;
  const activeBrushFilters = useMemo(
    () => collectUniqueBrushFilters(objects, liveBrushFilterSpec, liveBloomSpec),
    [objects, liveBrushFilterSpec, liveBloomSpec],
  );
  const activeAirbrushGradients = useMemo(
    () =>
      collectUniqueAirbrushGradients(
        objects,
        brushPoints.length > 0
          ? { texture: brushTexture, color: brushColor, intensity: brushTextureIntensity }
          : null,
      ),
    [objects, brushPoints.length, brushTexture, brushColor, brushTextureIntensity],
  );

  return (
    <main className={`workspace ${canvasBackdrop === "dark" ? "is-dark-canvas" : "is-light-canvas"}`}>
      <header className="workspace-topbar">
        <div className="workspace-brand">
          <button className="ws-back" onClick={() => void handleWorkspaceBack()} title="Kembali">
            <ArrowLeft size={18} />
          </button>
          <div>
            <div className="ws-brand-name">NIRMANA</div>
            <div className="ws-brand-subtitle">nirmanastudy.my.id</div>
          </div>
        </div>

        <div className="ws-document-name">
          <strong>{name}</strong>
          <span>{width} × {height} mm</span>
        </div>

        <div className={`ws-status ${!isOnline ? "ws-status-offline" : ""}`}>
          <span className="ws-status-dot" />
          <span>
            {objects.length} {pick("objek", "objects")} · {
              saveStatus === "saving" ? pick("Menyimpan...", "Saving...") :
              saveStatus === "saved"
                ? (isOnline ? pick("Tersimpan lokal", "Saved locally") : pick("Offline · Tersimpan aman", "Offline · Saved safely"))
                : pick("Gagal menyimpan", "Save failed")
            }
          </span>
          <button
            type="button"
            className="ws-save ws-lang-btn"
            title={pick("Ganti bahasa (ID / EN)", "Switch language (ID / EN)")}
            onClick={toggleLang}
          >
            {lang.toUpperCase()}
          </button>
          <div className="ws-download-menu-wrap" ref={downloadMenuRef}>
            <button
              type="button"
              className={`ws-save ${downloadMenuOpen ? "active" : ""}`}
              title="Menu Unduhan (PNG, SVG, Simpan Poster / Bingkai Pameran, Timelapse)"
              aria-haspopup="menu"
              aria-expanded={downloadMenuOpen}
              onClick={() => setDownloadMenuOpen((v) => !v)}
            >
              <Download size={16} />
              {exportingPng ? pick("Memproses...", "Exporting...") : pick("Unduh ▾", "Download ▾")}
            </button>
            {downloadMenuOpen && (
              <div className="ws-download-menu" role="menu" aria-label="Menu Unduhan">
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportingPng}
                  onClick={() => {
                    setDownloadMenuOpen(false);
                    void handleExportPng();
                  }}
                >
                  <ImageDown size={15} />
                  <span>{pick("Unduh PNG 300 DPI (Siap Cetak)", "Download PNG 300 DPI (Print-Ready)")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportingPng}
                  onClick={() => {
                    setDownloadMenuOpen(false);
                    void handleExportPdf();
                  }}
                >
                  <Download size={15} />
                  <span>{pick("Unduh PDF 300 DPI (Skala 1:1 mm)", "Download Print-Ready PDF (1:1 mm)")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setDownloadMenuOpen(false);
                    handleExportSvg();
                  }}
                >
                  <Download size={15} />
                  <span>{pick("Unduh SVG (Vektor Asli)", "Download SVG (Pure Vector)")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportingPng}
                  onClick={() => {
                    setDownloadMenuOpen(false);
                    void handleExportFramedPng("gallery");
                  }}
                >
                  <ImageDown size={15} />
                  <span>{pick("Bingkai Paspartu Pameran (300 DPI)", "Exhibition Passe-Partout Frame (300 DPI)")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportingPng}
                  onClick={() => {
                    setDownloadMenuOpen(false);
                    void handleExportFramedPng("spiral");
                  }}
                >
                  <ImageDown size={15} />
                  <span>{pick("Buku Gambar Spiral (300 DPI)", "Spiral Sketchbook (300 DPI)")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportingPng}
                  onClick={() => {
                    setDownloadMenuOpen(false);
                    void handleExportFramedPng("taped");
                  }}
                >
                  <ImageDown size={15} />
                  <span>{pick("Kertas + Masking Tape (300 DPI)", "Paper + Masking Tape (300 DPI)")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportingPng}
                  onClick={() => {
                    setDownloadMenuOpen(false);
                    void handleExportFramedPng("drafting");
                  }}
                >
                  <ImageDown size={15} />
                  <span>{pick("Kertas Etiket Tugas (300 DPI)", "Drafting Title-Block Sheet (300 DPI)")}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={timelapseProgress !== null || objects.length === 0}
                  onClick={() => {
                    setDownloadMenuOpen(false);
                    void handleExportTimelapse();
                  }}
                >
                  <span>
                    {timelapseProgress !== null
                      ? pick(`Merekam Timelapse ${timelapseProgress}%...`, `Recording Timelapse ${timelapseProgress}%...`)
                      : pick("▶ Video Timelapse (TikTok / Reels)", "▶ Timelapse Video (TikTok / Reels)")}
                  </span>
                </button>
              </div>
            )}
          </div>
          <button
            className="ws-save"
            title="Simpan"
            onClick={() => void handleSave()}
          >
            <Save size={16} />
            {pick("Simpan", "Save")}
          </button>
        </div>
      </header>

      <section className={`workspace-body ${panelCollapsed ? "panel-collapsed" : ""}`}>
        {!leftToolbarCollapsed && (
        <aside className="workspace-toolbar">
          <div className="ws-toolbar-label">TOOLS</div>

          {tools.map((tool) => {
            const Icon = tool.icon;

            return (
              <button
                key={tool.id}
                className={`ws-tool ${activeTool === tool.id ? "active" : ""}`}
                onPointerDown={(e) => startLongPressHelp("tools", tool.id, e.clientX, e.clientY)}
                onPointerMove={(e) => handleLongPressMove(e.clientX, e.clientY)}
                onPointerUp={clearLongPressTimer}
                onPointerLeave={clearLongPressTimer}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openLongPressHelpNow("tools", tool.id);
                }}
                onClick={() => {
                  if (longPressTriggeredRef.current) {
                    longPressTriggeredRef.current = false;
                    return;
                  }
                  handleToolChange(tool.id);
                }}
                title={tool.label}
                aria-label={tool.label}
              >
                <Icon size={19} />
                <span>{tool.label}</span>
              </button>
            );
          })}

          <div className="ws-toolbar-divider" />
          <div className="ws-toolbar-color-dots" title="Buka Palet Warna">
            <button
              type="button"
              className="ws-color-dot"
              style={{
                background: displayedFillGradient
                  ? gradientToCss(displayedFillGradient)
                  : displayedFill === "none"
                    ? "transparent"
                    : displayedFill,
              }}
              title={`Isi: ${displayedFill}`}
              aria-label="Warna Isi"
              onClick={() => setActiveRightDrawer((d) => (d === "palette" ? null : "palette"))}
            />
            <button
              type="button"
              className="ws-color-dot"
              style={{
                background: displayedStroke === "none" ? "transparent" : displayedStroke,
              }}
              title={`Garis: ${displayedStroke}`}
              aria-label="Warna Garis"
              onClick={() => setActiveRightDrawer((d) => (d === "palette" ? null : "palette"))}
            />
            <button
              type="button"
              className="ws-color-dot"
              style={{ background: canvasBackground }}
              title={`Latar: ${canvasBackground}`}
              aria-label="Warna Latar"
              onClick={() => setActiveRightDrawer((d) => (d === "palette" ? null : "palette"))}
            />
          </div>
        </aside>
        )}

        <section className="workspace-stage">
          <div className="ws-stage-toolbar">
            <div className="ws-stage-info">
              <span>{paperSize}</span>
              <span className="ws-info-separator">/</span>
              <span>{orientation}</span>
              <label className="ws-topbar-grid-select" title="Atur cepat ukuran Base Grid">
                <span>GRID</span>
                <select
                  value={gridSpacing}
                  onChange={(e) => handleGridSpacingChange(e.currentTarget.value)}
                  aria-label="Ukuran Base Grid"
                >
                  {[1, 2, 2.5, 5, 10, 15, 20, 25, 30].map((v) => (
                    <option key={v} value={v}>
                      {v} {gridUnit}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="ws-grid-style-btn"
                title="Ganti Pola Grid (Kotak / Diagonal / Isometrik / Radial)"
                onClick={() =>
                  setGridStyle((prev) =>
                    prev === "square"
                      ? "diagonal"
                      : prev === "diagonal"
                        ? "isometric"
                        : prev === "isometric"
                          ? "radial"
                          : "square",
                  )
                }
              >
                {gridStyle === "square"
                  ? "Kotak"
                  : gridStyle === "diagonal"
                    ? "Diagonal"
                    : gridStyle === "isometric"
                      ? "Isometrik"
                      : `Radial ${radialSpokes}`}
              </button>
              {activeTool === "line" && (
                <button
                  type="button"
                  className="ws-grid-style-btn"
                  style={autoExtendLine ? { borderColor: "#8bbd45", color: "#d8f36a", background: "rgba(139,189,69,0.16)" } : undefined}
                  title="Perpanjang otomatis ujung-ke-ujung garis solid / tepi kertas"
                  onClick={() => setAutoExtendLine((v) => !v)}
                >
                  {autoExtendLine ? "Auto-Extend ON" : "Auto-Extend"}
                </button>
              )}
              {mirrorMode !== "off" && (
                <span className="ws-mirror-badge">
                  {mirrorMode === "quad" ? "MIRROR ¼"
                    : mirrorMode === "radial8" ? "MIRROR 8×"
                    : mirrorMode === "horizontal" ? "MIRROR H"
                    : mirrorMode === "vertical" ? "MIRROR V"
                    : mirrorMode === "diag-main" ? "MIRROR ╲"
                    : mirrorMode === "diag-anti" ? "MIRROR ╱"
                    : mirrorMode === "diag-x" ? "MIRROR ✕"
                    : mirrorMode === "repeat-h" ? "GESER ⇄"
                    : mirrorMode === "repeat-v" ? "GESER ⇅"
                    : mirrorMode === "repeat-quad" ? "GESER ⊞"
                    : mirrorMode === "rot-2" ? "PUTAR 2×"
                    : "PUTAR 4×"}
                </span>
              )}
            </div>

            <div className="ws-history-controls">
              <button
                onClick={undo}
                disabled={!canUndo}
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
              >
                <Undo2 size={17} />
              </button>
              <button
                onClick={redo}
                disabled={!canRedo}
                title="Redo (Ctrl+Y)"
                aria-label="Redo"
              >
                <Redo2 size={17} />
              </button>
              <button
                onClick={createCheckpoint}
                title="Buat Checkpoint"
                aria-label="Buat Checkpoint"
              >
                <LockKeyhole size={16} />
              </button>
              <button
                onClick={() => setShowHistory((value) => !value)}
                className={showHistory ? "active" : ""}
                title="History Panel"
                aria-label="History Panel"
              >
                <History size={17} />
              </button>
              <button
                className={`ws-grid-toggle ${showGrid ? "active" : ""}`}
                onClick={() => setShowGrid((value) => !value)}
              >
                <Grid3X3 size={16} />
                Grid {showGrid ? "On" : "Off"}
              </button>
            </div>
          </div>

          <button
            type="button"
            className="ws-left-toggle-tab"
            title={leftToolbarCollapsed ? "Tampilkan Menu Kiri" : "Sembunyikan Menu Kiri"}
            aria-label={leftToolbarCollapsed ? "Tampilkan Menu Kiri" : "Sembunyikan Menu Kiri"}
            onClick={() => setLeftToolbarCollapsed((v) => !v)}
          >
            {leftToolbarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>

          {!activeRightDrawer && (activeTool === "arc" || selectedObject?.type === "arc" || activeTool === "line") && (
            <div className="ws-curve-context-bar" role="toolbar" aria-label="Kontrol Otomatis">
              {activeTool === "line" && (
                <>
                  <button
                    type="button"
                    className={`ws-glass-btn ${autoHatchLine ? "active" : ""}`}
                    onClick={() => {
                      setAutoHatchLine((v) => !v);
                      setLineStart(null);
                      setLinePreview(null);
                    }}
                    title={pick("Ketuk 1× di dalam kotak/segitiga untuk membuat garis rapat otomatis", "Tap 1× inside a cell/triangle to auto-fill dense lines")}
                  >
                    {autoHatchLine ? pick("Auto-Arsir ON", "Auto-Hatch ON") : pick("Auto-Arsir", "Auto-Hatch")}
                  </button>
                  {autoHatchLine && (
                    <div className="ws-curve-dir-group" role="group" aria-label={pick("Pengaturan Auto-Arsir", "Auto-Hatch Settings")}>
                      <button
                        type="button"
                        className={`ws-glass-btn ${autoHatchLineMode === "fan" ? "active" : ""}`}
                        onClick={() => setAutoHatchLineMode("fan")}
                        title={pick("Pola kipas memancar dari sudut segitiga", "Fanning pattern radiating from a corner")}
                      >
                        {pick("Kipas", "Fan")}
                      </button>
                      {autoHatchLineMode === "fan" && autoHatchPivot && (
                        <button
                          type="button"
                          className="ws-glass-btn"
                          onClick={() => setAutoHatchPivot(null)}
                          title={pick("Pilih ulang sudut pusat kipas", "Pick a new fan corner")}
                        >
                          {pick("Ganti Sudut", "New Corner")}
                        </button>
                      )}
                      <button
                        type="button"
                        className={`ws-glass-btn ${autoHatchLineMode === "parallel" ? "active" : ""}`}
                        onClick={() => setAutoHatchLineMode("parallel")}
                        title={pick("Garis sejajar tersusun rapi", "Evenly spaced parallel lines")}
                      >
                        {pick("Sejajar", "Parallel")}
                      </button>
                      {autoHatchLineMode === "parallel" && ([
                        { id: "auto", label: "Auto", title: pick("Otomatis semua sudut", "Auto all angles") },
                        { id: "h", label: "↔", title: pick("Horizontal", "Horizontal") },
                        { id: "v", label: "↕", title: pick("Vertikal", "Vertical") },
                        { id: "d1", label: "╲", title: pick("Diagonal ╲", "Diagonal ╲") },
                        { id: "d2", label: "╱", title: pick("Diagonal /", "Diagonal /") },
                      ] as const).map((dir) => (
                        <button
                          key={dir.id}
                          type="button"
                          className={`ws-glass-btn ws-curve-dir-btn ${autoHatchLineDir === dir.id ? "active" : ""}`}
                          title={dir.title}
                          onClick={() => setAutoHatchLineDir(dir.id)}
                        >
                          {dir.label}
                        </button>
                      ))}
                      <label className="ws-curve-spacing-input" title={pick("Jarak antar garis otomatis (mm)", "Auto-line spacing (mm)")}>
                        <span>{pick("Jarak", "Gap")}</span>
                        <NumericInput
                          min={0.5}
                          max={25}
                          fallback={2}
                          value={autoHatchLineSpacingMm}
                          onCommit={(val) => setAutoHatchLineSpacingMm(clamp(val, 0.5, 25))}
                        />
                        <span>mm</span>
                      </label>
                    </div>
                  )}
                </>
              )}
              {activeTool === "arc" && (
                <>
                  <button
                    type="button"
                    className={`ws-glass-btn ${autoExtendArc ? "active" : ""}`}
                    onClick={() => {
                      setAutoExtendArc((v) => !v);
                      setArcStart(null);
                      setArcEnd(null);
                      setArcPreview(null);
                    }}
                    title="Ketuk 1× di antara 2 garis untuk langsung membuat kurva tepi-ke-tepi"
                  >
                    {autoExtendArc ? pick("Auto-Tepi ON", "Auto-Edge ON") : pick("Auto-Tepi", "Auto-Edge")}
                  </button>
                  {autoExtendArc && (
                    <div className="ws-curve-dir-group" role="group" aria-label={pick("Arah Auto-Tepi", "Auto-Edge Direction")}>
                      <button
                        type="button"
                        className={`ws-glass-btn ws-curve-dir-btn ${autoExtendArcFillAll ? "active" : ""}`}
                        title={pick("Isi seluruh sel sekaligus dengan 1 tap", "Fill entire cell in 1 tap")}
                        onClick={() => setAutoExtendArcFillAll((v) => !v)}
                        style={{ width: "auto", padding: "0 8px", fontSize: "11px", flexShrink: 0 }}
                      >
                        {pick("Penuh", "Full")}
                      </button>
                      {([
                        { id: "auto", label: "Auto", title: pick("Otomatis semua sudut", "Auto all angles") },
                        { id: "h", label: "↔", title: pick("Horizontal", "Horizontal") },
                        { id: "v", label: "↕", title: pick("Vertikal", "Vertical") },
                        { id: "d1", label: "╲", title: pick("Diagonal ╲", "Diagonal ╲") },
                        { id: "d2", label: "╱", title: pick("Diagonal /", "Diagonal /") },
                      ] as const).map((dir) => (
                        <button
                          key={dir.id}
                          type="button"
                          className={`ws-glass-btn ws-curve-dir-btn ${autoExtendArcDir === dir.id ? "active" : ""}`}
                          title={dir.title}
                          onClick={() => setAutoExtendArcDir(dir.id)}
                        >
                          {dir.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        className={`ws-glass-btn ws-curve-dir-btn ${autoExtendArcFlip ? "active" : ""}`}
                        title={pick("Balik sisi cembung (kiri/kanan atau atas/bawah)", "Flip default bulge side")}
                        onClick={() => setAutoExtendArcFlip((f) => !f)}
                      >
                        {autoExtendArcFlip ? "↺" : "↻"}
                      </button>
                      <label className="ws-curve-spacing-input" title={pick("Jarak antar kurva otomatis (0 = bebas)", "Auto-curve spacing in mm (0 = free)")}>
                        <span>{pick("Jarak", "Gap")}</span>
                        <NumericInput
                          min={0}
                          max={25}
                          fallback={0}
                          value={autoExtendArcSpacingMm}
                          onCommit={(val) => setAutoExtendArcSpacingMm(clamp(val, 0, 25))}
                        />
                        <span>mm</span>
                      </label>
                    </div>
                  )}
                </>
              )}
              {selectedObject?.type === "arc" && !(activeTool === "arc" && autoExtendArc) && (
                <>
                  {activeTool === "arc" && <span className="ws-zoom-sep" aria-hidden="true" />}
                  <label className="ws-curve-bulge-inline">
                    <span>{pick("Lengkung", "Bulge")}</span>
                    <input
                      type="range"
                      min={-Math.max(40, Math.round(Math.hypot(selectedObject.x2 - selectedObject.x1, selectedObject.y2 - selectedObject.y1)))}
                      max={Math.max(40, Math.round(Math.hypot(selectedObject.x2 - selectedObject.x1, selectedObject.y2 - selectedObject.y1)))}
                      step={0.5}
                      value={getArcBulgeMm(selectedObject)}
                      onChange={(e) => applyArcBulgeMm(Number(e.currentTarget.value))}
                    />
                    <strong>{getArcBulgeMm(selectedObject)}mm</strong>
                  </label>
                  <button
                    type="button"
                    className="ws-glass-btn"
                    title={pick("Balik arah lengkungan", "Flip curve direction")}
                    onClick={() => applyArcBulgeMm(-getArcBulgeMm(selectedObject), "Arah kurva dibalik")}
                  >
                    ⇄
                  </button>
                </>
              )}
            </div>
          )}

          {!activeRightDrawer && (
          <div className="ws-zoom-pill" role="group" aria-label="Kontrol Zoom">
            <button type="button" title="Perkecil (Zoom Out)" aria-label="Zoom Out" onClick={() => handleZoomStep(-0.25)}>
              <ZoomOut size={14} />
            </button>
            <button type="button" className="ws-zoom-readout" title="Sesuaikan Layar (Fit)" onClick={handleZoomFit}>
              {Math.round(effectiveZoom * 100)}%
            </button>
            <button type="button" title="Perbesar (Zoom In)" aria-label="Zoom In" onClick={() => handleZoomStep(0.25)}>
              <ZoomIn size={14} />
            </button>
            <button type="button" title="Fit ke Layar" aria-label="Fit" onClick={handleZoomFit}>
              <Maximize2 size={13} />
            </button>
            <span className="ws-zoom-sep" aria-hidden="true" />
            <button
              type="button"
              title={canvasBackdrop === "dark" ? "Meja Kanvas Terang (Light)" : "Meja Kanvas Gelap (Dark)"}
              aria-label="Ganti Tema Meja Kanvas"
              onClick={() => setAndSaveCanvasBackdrop(canvasBackdrop === "dark" ? "light" : "dark")}
            >
              {canvasBackdrop === "dark" ? <Sun size={14} /> : <Moon size={14} />}
            </button>
            <button
              type="button"
              title={pick("Pintasan Keyboard (?)", "Keyboard Shortcuts (?)")}
              aria-label={pick("Pintasan Keyboard", "Keyboard Shortcuts")}
              onClick={() => setShowShortcutsModal((prev) => !prev)}
              style={{ fontWeight: 700, fontSize: 12 }}
            >
              ?
            </button>
            <span className="ws-zoom-sep" aria-hidden="true" />
            <button
              type="button"
              title={floatingPaletteOpen ? "Tutup Palet Melayang" : "Buka Palet Warna Melayang (Ukuran Statis)"}
              aria-label="Palet Warna Melayang"
              style={floatingPaletteOpen ? { color: "#a3e635" } : undefined}
              onClick={() => setFloatingPaletteOpen((v) => !v)}
            >
              <Palette size={14} />
            </button>
            {refImageUrl && (
              <>
                <span className="ws-zoom-sep" aria-hidden="true" />
                <button
                  type="button"
                  title={refImageVisible ? "Sembunyikan Acuan Warna Background" : "Tampilkan Acuan Warna Background"}
                  aria-label="Tampil/Sembunyi Acuan Warna"
                  style={refImageVisible ? { color: "#a3e635" } : undefined}
                  onClick={() => setRefImageVisible((v) => !v)}
                >
                  {refImageVisible ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
              </>
            )}
          </div>
          )}

          {floatingPaletteOpen && (
            <div className="ws-floating-palette" role="toolbar" aria-label="Palet Warna Melayang">
              <button
                type="button"
                className={`ws-fp-swatch ${activeTool === "eyedropper" ? "active" : ""}`}
                title="Pipet Warna: aktifkan lalu tap warna di kanvas"
                onClick={() => {
                  const nextTool = activeTool === "eyedropper" ? "select" : "eyedropper";
                  setActiveTool(nextTool);
                  if (nextTool === "eyedropper") {
                    showFillNotice(pick("💧 Mode Pipet aktif — tap warna/bidang di kanvas.", "💧 Eyedropper active — tap any color on canvas."));
                  }
                }}
              >
                💧
              </button>
              <button
                type="button"
                className={`ws-fp-swatch ${!activeFillGradient && activeFill === "none" ? "active" : ""}`}
                title="Tanpa Isi (Transparan)"
                onClick={() => applyFillColor("none")}
              >
                ∅
              </button>

              <span className="ws-fp-divider" aria-hidden="true" />
              <span className="ws-fp-tag">{pick("Riwayat", "Recent")}</span>
              {recentColors.length === 0 ? (
                <span className="ws-fp-empty-tag">{pick("Belum ada", "None yet")}</span>
              ) : (
                recentColors.slice(0, 8).map((hex) => (
                  <button
                    key={`recent-${hex}`}
                    type="button"
                    className={`ws-fp-swatch ws-fp-recent ${(activeTool === "brush" ? brushColor : activeFill).toLowerCase() === hex ? "active" : ""}`}
                    style={{ background: hex }}
                    title={`Riwayat: ${hex.toUpperCase()}`}
                    onClick={() => {
                      if (activeTool === "brush") {
                        setBrushColor(hex);
                        recordRecentColor(hex);
                      } else {
                        applyFillColor(hex);
                      }
                    }}
                  />
                ))
              )}

              <span className="ws-fp-divider" aria-hidden="true" />
              <span className="ws-fp-tag">{pick("Dasar", "Basic")}</span>
              {["#111827", "#ffffff", "#ef4444", "#f59e0b", "#22c55e", "#3b82f6"].map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className={`ws-fp-swatch ${(activeTool === "brush" ? brushColor : activeFill).toLowerCase() === hex ? "active" : ""}`}
                  style={{ background: hex }}
                  title={`Warna Dasar: ${hex.toUpperCase()}`}
                  onClick={() => {
                    if (activeTool === "brush") {
                      setBrushColor(hex);
                      recordRecentColor(hex);
                    } else {
                      applyFillColor(hex);
                    }
                  }}
                />
              ))}
              <button
                type="button"
                className="ws-fp-close"
                title="Tutup Palet Melayang"
                aria-label="Tutup Palet Melayang"
                onClick={() => setFloatingPaletteOpen(false)}
              >
                <X size={12} />
              </button>
            </div>
          )}

          <button
            type="button"
            className="ws-panel-toggle-tab"
            title={panelCollapsed ? "Tampilkan Menu Kanan" : "Focus Mode (Sembunyikan Menu)"}
            aria-label={panelCollapsed ? "Tampilkan Menu Kanan" : "Focus Mode"}
            onClick={() => {
              setPanelCollapsed((v) => {
                if (!v) setActiveRightDrawer(null);
                return !v;
              });
            }}
          >
            {panelCollapsed ? <PanelRightOpen size={16} /> : <PanelRightClose size={16} />}
          </button>

          <div
            className={`ws-canvas-area ${canvasBackdrop === "light" ? "is-light-backdrop" : ""} ${activeTool === "hand" ? (isPanning ? "is-hand-tool is-panning" : "is-hand-tool") : "is-drawing-tool"} ${zoomMode === "manual" ? "is-zoomed" : ""}`}
            ref={canvasAreaRef}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                if (activeRightDrawer !== null) setActiveRightDrawer(null);
                if (showHistory) setShowHistory(false);
              }
            }}
            onPointerDown={(e) => {
              if (activeTool !== "hand") return;
              const area = canvasAreaRef.current;
              if (!area) return;
              e.preventDefault();
              try { area.setPointerCapture(e.pointerId); } catch {}
              panStateRef.current = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                scrollLeft: area.scrollLeft,
                scrollTop: area.scrollTop,
              };
              setIsPanning(true);
            }}
            onPointerMove={(e) => {
              if (activeTool !== "hand" || !panStateRef.current) return;
              const area = canvasAreaRef.current;
              if (!area) return;
              e.preventDefault();
              const dx = e.clientX - panStateRef.current.startX;
              const dy = e.clientY - panStateRef.current.startY;
              area.scrollLeft = panStateRef.current.scrollLeft - dx;
              area.scrollTop = panStateRef.current.scrollTop - dy;
            }}
            onPointerUp={(e) => {
              if (panStateRef.current) {
                try { canvasAreaRef.current?.releasePointerCapture(e.pointerId); } catch {}
                panStateRef.current = null;
                setIsPanning(false);
              }
            }}
            onPointerCancel={() => {
              if (panStateRef.current) {
                panStateRef.current = null;
                setIsPanning(false);
              }
            }}
            onTouchStart={handleTouchStartArea}
            onTouchMove={handleTouchMoveArea}
            onTouchEnd={handleTouchEndArea}
            onTouchCancel={handleTouchEndArea}
          >
            <div
              ref={frameRef}
              className="ws-paper-frame"
              style={
                {
                  "--paper-aspect":
                    width > 0 && height > 0 ? width / height : 0.7071,
                  width: `${paperFrameWidth}px`,
                } as CSSProperties
              }
            >
              <svg
                style={{ isolation: "isolate" }}
                className={`ws-paper ${activeTool === "point" || activeTool === "line" || activeTool === "rectangle" || activeTool === "circle" || activeTool === "polygon" || activeTool === "arc" || activeTool === "text" || activeTool === "fill" || activeTool === "brush" || (activeTool === "eraser" && eraserMode === "manual") ? "drawing-mode" : ""} ${activeTool === "hand" ? (isPanning ? "pan-mode is-panning" : "pan-mode") : ""}`}
                xmlns="http://www.w3.org/2000/svg"
                viewBox={`0 0 ${width} ${height}`}
                role="img"
                aria-label={`Lembar kerja ${paperSize}, ${width} kali ${height} milimeter`}
                onClick={handleCanvasClick}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={cancelInteraction}
              >
                <defs>
                  {activeBrushFilters.map((spec) => {
                    if (spec.texture === "smooth") {
                      return (
                        <filter key={spec.id} id={spec.id} x="-60%" y="-60%" width="220%" height="220%">
                          <feGaussianBlur stdDeviation={spec.blur} />
                        </filter>
                      );
                    }
                    if (spec.texture === "charcoal") {
                      const scale = Number((1.2 + spec.intensity * 3.2).toFixed(2));
                      return (
                        <filter key={spec.id} id={spec.id} x="-35%" y="-35%" width="170%" height="170%">
                          <feTurbulence type="fractalNoise" baseFrequency="0.68" numOctaves={3} seed={11} result="noise" />
                          <feDisplacementMap in="SourceGraphic" in2="noise" scale={scale} xChannelSelector="R" yChannelSelector="G" result="displaced" />
                          {spec.blur > 0 && (
                            <feGaussianBlur in="displaced" stdDeviation={Number((spec.blur * 0.55).toFixed(2))} />
                          )}
                        </filter>
                      );
                    }
                    if (spec.texture === "spray") {
                      const scale = Number((1.8 + spec.intensity * 4.5).toFixed(2));
                      const softBlur = Number(Math.max(0.35, spec.blur * 0.5 + spec.intensity * 0.45).toFixed(2));
                      return (
                        <filter key={spec.id} id={spec.id} x="-40%" y="-40%" width="180%" height="180%">
                          <feTurbulence type="turbulence" baseFrequency="1.15" numOctaves={2} seed={19} result="grain" />
                          <feDisplacementMap in="SourceGraphic" in2="grain" scale={scale} xChannelSelector="R" yChannelSelector="B" result="sprayed" />
                          <feGaussianBlur in="sprayed" stdDeviation={softBlur} />
                        </filter>
                      );
                    }
                    if (spec.texture === "ink") {
                      const scale = Number((0.9 + spec.intensity * 2.1).toFixed(2));
                      return (
                        <filter key={spec.id} id={spec.id} x="-30%" y="-30%" width="160%" height="160%">
                          <feTurbulence type="fractalNoise" baseFrequency="0.28" numOctaves={4} seed={5} result="fiber" />
                          <feDisplacementMap in="SourceGraphic" in2="fiber" scale={scale} xChannelSelector="G" yChannelSelector="R" result="inked" />
                          {spec.blur > 0 && (
                            <feGaussianBlur in="inked" stdDeviation={Number((spec.blur * 0.35).toFixed(2))} />
                          )}
                        </filter>
                      );
                    }
                    const haloStd = Number((Math.max(1.2, spec.blur || 2.2) * (0.65 + spec.intensity * 0.85)).toFixed(2));
                    const softCore = Number(Math.max(0.35, haloStd * 0.32).toFixed(2));
                    return (
                      <filter key={spec.id} id={spec.id} x="-50%" y="-50%" width="200%" height="200%">
                        <feGaussianBlur in="SourceGraphic" stdDeviation={haloStd} result="halo" />
                        <feGaussianBlur in="SourceGraphic" stdDeviation={softCore} result="core" />
                        <feMerge>
                          <feMergeNode in="halo" />
                          <feMergeNode in="core" />
                          <feMergeNode in="SourceGraphic" />
                        </feMerge>
                      </filter>
                    );
                  })}
                  <pattern
                    id="nirmana-grid"
                    width={gridSpacingMm}
                    height={gridSpacingMm}
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d={`M ${gridSpacingMm} 0 L 0 0 0 ${gridSpacingMm}`}
                      fill="none"
                      stroke="#dce2df"
                      strokeWidth="0.25"
                    />
                  </pattern>
                  <clipPath id="nirmana-ref-clip">
                    <rect x={0} y={0} width={width} height={height} />
                  </clipPath>
                  {paperTexture === "sketch" && (
                    <filter id="nirmana-tex-sketch" x="0%" y="0%" width="100%" height="100%">
                      <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" stitchTiles="stitch" result="noise" />
                      <feColorMatrix type="saturate" values="0" in="noise" result="gray" />
                      <feComponentTransfer in="gray">
                        <feFuncR type="linear" slope="0.45" intercept="0.55" />
                        <feFuncG type="linear" slope="0.45" intercept="0.55" />
                        <feFuncB type="linear" slope="0.45" intercept="0.55" />
                      </feComponentTransfer>
                    </filter>
                  )}
                  {paperTexture === "watercolor" && (
                    <filter id="nirmana-tex-watercolor" x="0%" y="0%" width="100%" height="100%">
                      <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="5" seed="7" stitchTiles="stitch" result="noise" />
                      <feDiffuseLighting in="noise" lightingColor="#f7f4eb" surfaceScale="2.2">
                        <feDistantLight azimuth="45" elevation="58" />
                      </feDiffuseLighting>
                    </filter>
                  )}
                  {paperTexture === "linen" && (
                    <pattern id="nirmana-tex-linen" width="3" height="3" patternUnits="userSpaceOnUse">
                      <rect width="3" height="3" fill="#f8f6f0" />
                      <path d="M 0 0.75 H 3 M 0 2.25 H 3" stroke="#d6cfc2" strokeWidth="0.35" opacity="0.7" />
                      <path d="M 0.75 0 V 3 M 2.25 0 V 3" stroke="#cbc3b4" strokeWidth="0.35" opacity="0.65" />
                    </pattern>
                  )}
                  {activeAirbrushGradients.map((ab) => {
                    const midStop = Math.round(30 + (1 - ab.softness) * 28);
                    const midOpacity = Number((0.35 + (1 - ab.softness) * 0.25).toFixed(2));
                    return (
                      <radialGradient key={ab.id} id={ab.id} cx="50%" cy="50%" r="50%">
                        <stop offset="0%" stopColor={ab.color} stopOpacity={1} />
                        <stop offset={`${midStop}%`} stopColor={ab.color} stopOpacity={midOpacity} />
                        <stop offset="100%" stopColor={ab.color} stopOpacity={0} />
                      </radialGradient>
                    );
                  })}
                  {canvasUniqueGradients.map(({ id, gradient }) =>
                    gradient.direction === "radial" ? (
                      <radialGradient key={id} id={id} cx="50%" cy="50%" r="72%" fx="50%" fy="50%" spreadMethod="pad">
                        {gradient.stops.map((st, idx) => (
                          <stop key={idx} offset={`${st.offset}%`} stopColor={st.color} stopOpacity={st.opacity ?? 1} />
                        ))}
                      </radialGradient>
                    ) : (() => {
                      const coords = getLinearGradientCoords(gradient.direction);
                      return (
                        <linearGradient
                          key={id}
                          id={id}
                          x1={coords.x1}
                          y1={coords.y1}
                          x2={coords.x2}
                          y2={coords.y2}
                        >
                          {gradient.stops.map((st, idx) => (
                            <stop key={idx} offset={`${st.offset}%`} stopColor={st.color} stopOpacity={st.opacity ?? 1} />
                          ))}
                        </linearGradient>
                      );
                    })(),
                  )}
                </defs>

                <rect width={width} height={height} fill={canvasBackground} />
                {refImageUrl && refImageVisible && (
                  <g clipPath="url(#nirmana-ref-clip)" pointerEvents="none">
                    <image
                      href={refImageUrl}
                      x={width / 2 - (width * refImageScale) / 2 + refImageOffsetX}
                      y={height / 2 - (height * refImageScale) / 2 + refImageOffsetY}
                      width={width * refImageScale}
                      height={height * refImageScale}
                      preserveAspectRatio={refImageFit === "cover" ? "xMidYMid slice" : "xMidYMid meet"}
                      opacity={refImageOpacity}
                      pointerEvents="none"
                    />
                  </g>
                )}

                {showGrid && gridStyle === "square" && (
                  <rect
                    width={width}
                    height={height}
                    fill="url(#nirmana-grid)"
                    pointerEvents="none"
                  />
                )}
                {showGrid && gridStyle === "diagonal" && (() => {
                  const segs = generateDiagonalLineSegments(width, height, gridSpacingMm, diagonalPatternMode);
                  return (
                    <g clipPath="url(#nirmana-ref-clip)" pointerEvents="none" stroke="#dce2df" strokeWidth="0.25">
                      {segs.map((seg) => (
                        <line key={seg.key} x1={seg.x1} y1={seg.y1} x2={seg.x2} y2={seg.y2} />
                      ))}
                    </g>
                  );
                })()}
                {showGrid && gridStyle === "isometric" && (() => {
                  const sp = Math.max(4, gridSpacingMm);
                  const cx = width / 2;
                  const cy = height / 2;
                  const colStep = sp * (Math.sqrt(3) / 2);
                  const maxC = Math.ceil(width / (2 * colStep)) + 1;
                  const slope = 1 / Math.sqrt(3);
                  const spanX = width;
                  const maxK = Math.ceil((height + width * slope) / sp) + 1;
                  return (
                    <g clipPath="url(#nirmana-ref-clip)" pointerEvents="none" stroke="#dce2df" strokeWidth="0.25">
                      {Array.from({ length: maxC * 2 + 1 }, (_, idx) => {
                        const c = idx - maxC;
                        const x = cx + c * colStep;
                        return <line key={`isov-${c}`} x1={x} y1={0} x2={x} y2={height} />;
                      })}
                      {Array.from({ length: maxK * 2 + 1 }, (_, idx) => {
                        const k = idx - maxK;
                        const off = k * sp;
                        return (
                          <g key={`isod-${k}`}>
                            <line x1={cx - spanX} y1={cy - spanX * slope + off} x2={cx + spanX} y2={cy + spanX * slope + off} />
                            <line x1={cx - spanX} y1={cy + spanX * slope + off} x2={cx + spanX} y2={cy - spanX * slope + off} />
                          </g>
                        );
                      })}
                    </g>
                  );
                })()}
                {showGrid && gridStyle === "radial" && (
                  <g clipPath="url(#nirmana-ref-clip)" pointerEvents="none" stroke="#d5ddd9" strokeWidth="0.28" fill="none">
                    {Array.from({ length: Math.ceil(Math.hypot(width / 2, height / 2) / Math.max(5, gridSpacingMm)) }, (_, i) => (
                      <circle
                        key={`rc-${i}`}
                        cx={width / 2}
                        cy={height / 2}
                        r={(i + 1) * Math.max(5, gridSpacingMm)}
                      />
                    ))}
                    {Array.from({ length: radialSpokes }, (_, i) => {
                      const a = -Math.PI / 2 + (i / radialSpokes) * Math.PI * 2;
                      const rad = Math.hypot(width / 2, height / 2);
                      return (
                        <line
                          key={`rs-${i}`}
                          x1={width / 2}
                          y1={height / 2}
                          x2={width / 2 + Math.cos(a) * rad}
                          y2={height / 2 + Math.sin(a) * rad}
                        />
                      );
                    })}
                  </g>
                )}

                {showGridNumbers && (() => {
                  const overlay = computeGridNumberLabels(
                    width,
                    height,
                    gridSpacingMm,
                    gridNumberMode,
                    gridNumberLayout,
                  );
                  const fontSize = Number(
                    Math.max(1.8, Math.min(gridSpacingMm * 0.42, 6.2)).toFixed(2),
                  );
                  return (
                    <g
                      pointerEvents="none"
                      className="ws-grid-numbers"
                      opacity={gridNumberOpacity}
                    >
                      {overlay.labels.map((lbl) => (
                        <text
                          key={lbl.key}
                          x={lbl.x}
                          y={lbl.y}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={fontSize}
                          fontWeight="700"
                          fontFamily="'DM Mono', 'JetBrains Mono', monospace"
                          fill="#0f172a"
                          stroke="#ffffff"
                          strokeWidth={Number((fontSize * 0.16).toFixed(2))}
                          paintOrder="stroke"
                        >
                          {lbl.text}
                        </text>
                      ))}
                    </g>
                  );
                })()}

                {mirrorMode !== "off" && (
                  <g pointerEvents="none" className="ws-mirror-guides">
                    {(mirrorMode === "horizontal" ||
                      mirrorMode === "quad" ||
                      mirrorMode === "radial8" ||
                      mirrorMode === "repeat-h" ||
                      mirrorMode === "repeat-quad" ||
                      mirrorMode === "rot-2" ||
                      mirrorMode === "rot-4") && (
                      <line
                        x1={width / 2}
                        y1={0}
                        x2={width / 2}
                        y2={height}
                        stroke="#38bdf8"
                        strokeWidth="0.45"
                        strokeDasharray="3 2"
                        opacity="0.75"
                      />
                    )}
                    {(mirrorMode === "vertical" ||
                      mirrorMode === "quad" ||
                      mirrorMode === "radial8" ||
                      mirrorMode === "repeat-v" ||
                      mirrorMode === "repeat-quad" ||
                      mirrorMode === "rot-2" ||
                      mirrorMode === "rot-4") && (
                      <line
                        x1={0}
                        y1={height / 2}
                        x2={width}
                        y2={height / 2}
                        stroke="#38bdf8"
                        strokeWidth="0.45"
                        strokeDasharray="3 2"
                        opacity="0.75"
                      />
                    )}
                    {(mirrorMode === "diag-main" || mirrorMode === "diag-x") && (
                      <line
                        x1={0}
                        y1={0}
                        x2={width}
                        y2={height}
                        stroke="#38bdf8"
                        strokeWidth="0.45"
                        strokeDasharray="3 2"
                        opacity="0.8"
                      />
                    )}
                    {(mirrorMode === "diag-anti" || mirrorMode === "diag-x") && (
                      <line
                        x1={width}
                        y1={0}
                        x2={0}
                        y2={height}
                        stroke="#38bdf8"
                        strokeWidth="0.45"
                        strokeDasharray="3 2"
                        opacity="0.8"
                      />
                    )}
                    {mirrorMode === "radial8" && (
                      <>
                        <line
                          x1={width / 2 - Math.max(width, height)}
                          y1={height / 2 - Math.max(width, height)}
                          x2={width / 2 + Math.max(width, height)}
                          y2={height / 2 + Math.max(width, height)}
                          stroke="#38bdf8"
                          strokeWidth="0.35"
                          strokeDasharray="2 3"
                          opacity="0.55"
                        />
                        <line
                          x1={width / 2 + Math.max(width, height)}
                          y1={height / 2 - Math.max(width, height)}
                          x2={width / 2 - Math.max(width, height)}
                          y2={height / 2 + Math.max(width, height)}
                          stroke="#38bdf8"
                          strokeWidth="0.35"
                          strokeDasharray="2 3"
                          opacity="0.55"
                        />
                      </>
                    )}
                    <circle
                      cx={width / 2}
                      cy={height / 2}
                      r="1.4"
                      fill="#38bdf8"
                      opacity="0.85"
                    />
                  </g>
                )}

                {marquee && (
                  <rect
                    x={Math.min(marquee.start.x, marquee.current.x)}
                    y={Math.min(marquee.start.y, marquee.current.y)}
                    width={Math.abs(marquee.current.x - marquee.start.x)}
                    height={Math.abs(marquee.current.y - marquee.start.y)}
                    fill="rgba(139,189,69,0.08)"
                    stroke="#8bbd45"
                    strokeWidth="0.7"
                    strokeDasharray="2 1"
                    pointerEvents="none"
                  />
                )}

                {pendingTapBounds && (
                  <rect
                    x={pendingTapBounds.minX}
                    y={pendingTapBounds.minY}
                    width={pendingTapBounds.maxX - pendingTapBounds.minX}
                    height={pendingTapBounds.maxY - pendingTapBounds.minY}
                    fill="none"
                    stroke="#a4d65e"
                    strokeWidth="0.8"
                    strokeDasharray="2 1"
                    pointerEvents="none"
                  />
                )}

                {CANVAS_ROTATION_ENABLED && rotationHandleBounds && activeTool === "select" && (
                  <g
                    onPointerDown={handleRotateStart}
                    style={{ cursor: "grab" }}
                  >
                    <line
                      x1={(rotationHandleBounds.minX + rotationHandleBounds.maxX) / 2}
                      y1={rotationHandleBounds.minY}
                      x2={(rotationHandleBounds.minX + rotationHandleBounds.maxX) / 2}
                      y2={rotationHandleBounds.minY - 20}
                      stroke="#8bbd45"
                      strokeWidth="0.7"
                      strokeDasharray="2 1"
                      pointerEvents="none"
                    />
                    <circle
                      cx={(rotationHandleBounds.minX + rotationHandleBounds.maxX) / 2}
                      cy={rotationHandleBounds.minY - 24}
                      r="12"
                      fill="transparent"
                      pointerEvents="all"
                    />
                    <circle
                      cx={(rotationHandleBounds.minX + rotationHandleBounds.maxX) / 2}
                      cy={rotationHandleBounds.minY - 24}
                      r="6"
                      fill="#ffffff"
                      stroke="#8bbd45"
                      strokeWidth="1.5"
                      pointerEvents="none"
                    />
                    <circle
                      cx={(rotationHandleBounds.minX + rotationHandleBounds.maxX) / 2}
                      cy={rotationHandleBounds.minY - 24}
                      r="2"
                      fill="#8bbd45"
                      pointerEvents="none"
                    />
                  </g>
                )}

                {[...layers]
                .filter((layer) => layer.visible)
                .sort((a, b) => a.order - b.order)
                .map((layer) => {
                  const layerBlend = resolveLayerBlendMode(layer.blendMode);
                  const layerBlendStyle: CSSProperties | undefined =
                    layerBlend !== "normal" ? { mixBlendMode: layerBlend } : undefined;
                  const layerObjects = objects.filter((object) => object.layerId === layer.id);
                  if (layerObjects.length === 0) return null;
                  return (
                    <g key={`layer-group-${layer.id}`} data-layer-id={layer.id} style={layerBlendStyle}>
                      {layerObjects.map((object) => {
                  const selected = selectedIds.includes(object.id);
                  const preview = rotationPreview
                    ? rotationPreview.find((item) => item.id === object.id)
                    : undefined;
                  const rotation = preview ? preview.rotation : getRotation(object);
                  const pivot = preview
                    ? { x: preview.pivotX, y: preview.pivotY }
                    : getPivot(object);
                  const transform = `rotate(${rotation} ${pivot.x} ${pivot.y})`;
                  const blendStyle: CSSProperties | undefined =
                    object.blendMode && object.blendMode !== "normal"
                      ? { mixBlendMode: object.blendMode }
                      : undefined;

                  if (object.type === "point") {
                    const pSize = object.size ?? 1.5;
                    const pFill = selected
                      ? "#8bbd45"
                      : object.fillGradient
                        ? `url(#${getGradientDefId(object.fillGradient)})`
                        : object.fill && object.fill !== "none"
                          ? object.fill
                          : "#202820";
                    const pPath = getPointShapePath(
                      object.x,
                      object.y,
                      pSize,
                      object.shape,
                    );
                    return (
                      <g key={object.id} pointerEvents="none" transform={transform} style={blendStyle}>
                        {selected && (
                          <circle
                            cx={object.x}
                            cy={object.y}
                            r={pSize + 2}
                            fill="none"
                            stroke="#8bbd45"
                            strokeWidth="0.8"
                          />
                        )}
                        {pPath ? (
                          <path
                            d={pPath}
                            fill={pFill}
                            opacity={object.opacity ?? 1}
                          />
                        ) : (
                          <circle
                            cx={object.x}
                            cy={object.y}
                            r={pSize}
                            fill={pFill}
                            opacity={object.opacity ?? 1}
                          />
                        )}
                      </g>
                    );
                  }

                  if (object.type === "brush") {
                    const d = getSmoothBrushPath(object.points);
                    if (!d) return null;
                    const strokeCol = object.stroke && object.stroke !== "none" ? object.stroke : "#202820";
                    const baseOpacity = object.opacity ?? 1;

                    if (object.texture === "spray") {
                      const abId = getAirbrushGradientId(strokeCol, object.textureIntensity ?? 0.65);
                      const dabs = sampleAirbrushDabs(object.points, object.strokeWidth);
                      return (
                        <g key={object.id} pointerEvents="none" transform={transform} style={blendStyle} opacity={baseOpacity}>
                          {selected && (
                            <path d={d} fill="none" stroke="#8bbd45" strokeWidth={object.strokeWidth + 1.5} strokeLinecap="round" opacity={0.45} />
                          )}
                          {dabs.map((dab, idx) => (
                            <circle key={idx} cx={dab.x} cy={dab.y} r={dab.r} fill={`url(#${abId})`} opacity={dab.alpha} />
                          ))}
                        </g>
                      );
                    }

                    if (object.texture === "glow") {
                      const isRim = object.lightingPreset === "rim";
                      const { wideId, midId } = getBloomLayerBlurIds(
                        object.blur ?? (isRim ? 1.4 : 3.2),
                        object.textureIntensity ?? 0.75,
                      );
                      const coreCol = lightenForCore(strokeCol, isRim ? 0.92 : 0.82);
                      const wideRibbon = buildTaperedStrokePath(object.points, object.strokeWidth * (isRim ? 1.65 : 2.8), 0.28);
                      const midRibbon = buildTaperedStrokePath(object.points, object.strokeWidth * (isRim ? 0.95 : 1.35), 0.26);
                      const coreRibbon = buildTaperedStrokePath(object.points, object.strokeWidth * (isRim ? 0.34 : 0.44), 0.24);
                      return (
                        <g key={object.id} pointerEvents="none" transform={transform} style={blendStyle} opacity={baseOpacity}>
                          {selected && (
                            <path d={d} fill="none" stroke="#8bbd45" strokeWidth={object.strokeWidth + 1.5} strokeLinecap="round" opacity={0.45} />
                          )}
                          {wideRibbon && midRibbon && coreRibbon ? (
                            <>
                              <path d={wideRibbon} fill={strokeCol} opacity={isRim ? 0.24 : 0.22} filter={`url(#${wideId})`} />
                              <path d={midRibbon} fill={strokeCol} opacity={isRim ? 0.52 : 0.48} filter={`url(#${midId})`} />
                              <path d={coreRibbon} fill={coreCol} opacity={0.92} />
                            </>
                          ) : (
                            <>
                              <path d={d} fill="none" stroke={strokeCol} strokeWidth={object.strokeWidth * 2.2} strokeLinecap="round" opacity={0.22} filter={`url(#${wideId})`} />
                              <path d={d} fill="none" stroke={strokeCol} strokeWidth={object.strokeWidth} strokeLinecap="round" opacity={0.5} filter={`url(#${midId})`} />
                              <path d={d} fill="none" stroke={coreCol} strokeWidth={Math.max(0.4, object.strokeWidth * 0.35)} strokeLinecap="round" opacity={0.9} />
                            </>
                          )}
                        </g>
                      );
                    }

                    if (object.texture === "charcoal" || object.texture === "ink") {
                      const brushSpec = getBrushFilterSpec(object.texture, object.blur, object.textureIntensity);
                      const filterUrl = brushSpec ? `url(#${brushSpec.id})` : undefined;
                      const ribbon = buildTaperedStrokePath(object.points, object.strokeWidth, object.texture === "ink" ? 0.32 : 0.22);
                      if (ribbon) {
                        return (
                          <g key={object.id} pointerEvents="none" transform={transform} style={blendStyle}>
                            {selected && (
                              <path d={d} fill="none" stroke="#8bbd45" strokeWidth={object.strokeWidth + 1.8} strokeLinecap="round" opacity={0.5} />
                            )}
                            <path d={ribbon} fill={strokeCol} filter={filterUrl} opacity={baseOpacity} />
                          </g>
                        );
                      }
                    }

                    const brushCap = object.lineCap ?? "round";
                    const brushSpec = getBrushFilterSpec(
                      object.texture,
                      object.blur,
                      object.textureIntensity,
                    );
                    const filterUrl = brushSpec ? `url(#${brushSpec.id})` : undefined;
                    return (
                      <g key={object.id} pointerEvents="none" transform={transform} style={blendStyle}>
                        {selected && (
                          <path
                            d={d}
                            fill="none"
                            stroke="#8bbd45"
                            strokeWidth={object.strokeWidth + 1.8}
                            strokeLinecap={brushCap}
                            strokeLinejoin="round"
                            opacity={0.55}
                          />
                        )}
                        <path
                          d={d}
                          fill="none"
                          stroke={strokeCol}
                          strokeWidth={object.strokeWidth}
                          strokeLinecap={brushCap}
                          strokeLinejoin="round"
                          filter={filterUrl}
                          opacity={baseOpacity}
                        />
                      </g>
                    );
                  }

                  if (object.type === "rectangle") {
                    return (
                      <g key={object.id} pointerEvents="none" transform={transform} style={blendStyle}>
                        {selected && (
                          <rect
                            x={object.x}
                            y={object.y}
                            width={object.width}
                            height={object.height}
                            fill="none"
                            stroke="#8bbd45"
                            strokeWidth="2.5"
                          />
                        )}
                        <rect
                          x={object.x}
                          y={object.y}
                          width={object.width}
                          height={object.height}
                          fill={
                            object.fillGradient
                              ? `url(#${getGradientDefId(object.fillGradient)})`
                              : (object.fill ?? "none")
                          }
                          stroke={
                            !object.fillGradient &&
                            object.stroke === "none" &&
                            object.fill &&
                            object.fill !== "none"
                              ? object.fill
                              : (object.stroke ?? "#202820")
                          }
                          strokeWidth={
                            !object.fillGradient &&
                            object.stroke === "none" &&
                            object.fill &&
                            object.fill !== "none"
                              ? 0.18
                              : (object.strokeWidth ?? 0.7)
                          }
                          opacity={object.opacity ?? 1}
                        />
                      </g>
                    );
                  }

                  if (object.type === "polygon") {
                    const polygonPointsText = object.points
                      .map((point) => `${point.x},${point.y}`)
                      .join(" ");

                    return (
                      <g key={object.id} pointerEvents="none" transform={transform} style={blendStyle}>
                        {selected && (
                          <polygon
                            points={polygonPointsText}
                            fill="none"
                            stroke="#8bbd45"
                            strokeWidth="2.5"
                            strokeLinejoin="round"
                          />
                        )}
                        <polygon
                          points={polygonPointsText}
                          fill={
                            object.fillGradient
                              ? `url(#${getGradientDefId(object.fillGradient)})`
                              : (object.fill ?? "none")
                          }
                          stroke={
                            !object.fillGradient &&
                            object.stroke === "none" &&
                            object.fill &&
                            object.fill !== "none"
                              ? object.fill
                              : (object.stroke ?? "#202820")
                          }
                          strokeWidth={
                            !object.fillGradient &&
                            object.stroke === "none" &&
                            object.fill &&
                            object.fill !== "none"
                              ? 0.22
                              : (object.strokeWidth ?? 0.7)
                          }
                          strokeLinejoin="round"
                          opacity={object.opacity ?? 1}
                        />
                        {selected && object.points.map((point, index) => (
                          <circle
                            key={index}
                            cx={point.x}
                            cy={point.y}
                            r="1.8"
                            fill="#8bbd45"
                          />
                        ))}
                      </g>
                    );
                  }

                  if (object.type === "circle") {
                    return (
                      <g key={object.id} pointerEvents="none" transform={transform} style={blendStyle}>
                        {selected && (
                          <circle
                            cx={object.cx}
                            cy={object.cy}
                            r={object.radius}
                            fill="none"
                            stroke="#8bbd45"
                            strokeWidth="2.5"
                          />
                        )}
                        <circle
                          cx={object.cx}
                          cy={object.cy}
                          r={object.radius}
                          fill={
                            object.fillGradient
                              ? `url(#${getGradientDefId(object.fillGradient)})`
                              : (object.fill ?? "none")
                          }
                          stroke={object.stroke ?? "#202820"}
                          strokeWidth={object.strokeWidth ?? 0.7}
                          opacity={object.opacity ?? 1}
                        />
                      </g>
                    );
                  }

                  if (object.type === "arc") {
                    const arcPath = getArcPath(
                      { x: object.x1, y: object.y1 },
                      { x: object.xm, y: object.ym },
                      { x: object.x2, y: object.y2 },
                    );

                    if (!arcPath) return null;

                    return (
                      <g key={object.id} pointerEvents="none" transform={transform} style={blendStyle}>
                        {selected && (
                          <path
                            d={arcPath}
                            fill="none"
                            stroke="#8bbd45"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                          />
                        )}
                        <path
                          d={arcPath}
                          fill={
                            object.fillGradient
                              ? `url(#${getGradientDefId(object.fillGradient)})`
                              : (object.fill ?? "none")
                          }
                          stroke={object.stroke ?? "#202820"}
                          strokeWidth={object.strokeWidth ?? 0.7}
                          strokeLinecap="round"
                          opacity={object.opacity ?? 1}
                        />
                        {selected && (
                          <>
                            <line
                              x1={object.x1}
                              y1={object.y1}
                              x2={object.x2}
                              y2={object.y2}
                              stroke="#8bbd45"
                              strokeWidth="0.45"
                              strokeDasharray="1.8 1.5"
                              opacity={0.55}
                            />
                            <circle cx={object.x1} cy={object.y1} r="2.2" fill="#ffffff" stroke="#8bbd45" strokeWidth="0.85" />
                            <circle cx={object.x2} cy={object.y2} r="2.2" fill="#ffffff" stroke="#8bbd45" strokeWidth="0.85" />
                            <circle cx={object.xm} cy={object.ym} r="2.5" fill="#facc15" stroke="#141518" strokeWidth="0.85" />
                          </>
                        )}
                      </g>
                    );
                  }

                  if (object.type === "text") {
                    const textWidth = object.content.length * object.fontSize * 0.6;

                    return (
                      <g key={object.id} pointerEvents="none" transform={transform} style={blendStyle}>
                        {selected && (
                          <rect
                            x={object.x}
                            y={object.y - object.fontSize}
                            width={textWidth}
                            height={object.fontSize * 1.2}
                            fill="none"
                            stroke="#8bbd45"
                            strokeWidth="0.8"
                            strokeDasharray="2 1"
                          />
                        )}
                        <text
                          x={object.x}
                          y={object.y}
                          fontSize={object.fontSize}
                          fill={
                            object.fillGradient
                              ? `url(#${getGradientDefId(object.fillGradient)})`
                              : object.color
                          }
                          opacity={object.opacity ?? 1}
                          fontFamily="'DM Sans', sans-serif"
                        >
                          {object.content}
                        </text>
                      </g>
                    );
                  }

                  return (
                    <g key={object.id} pointerEvents="none" transform={transform} style={blendStyle}>
                      {selected && (
                        <line
                          x1={object.x1}
                          y1={object.y1}
                          x2={object.x2}
                          y2={object.y2}
                          stroke="#8bbd45"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                        />
                      )}
                      <line
                        x1={object.x1}
                        y1={object.y1}
                        x2={object.x2}
                        y2={object.y2}
                        stroke={object.stroke ?? "#202820"}
                        strokeWidth={object.strokeWidth ?? 0.7}
                        strokeLinecap="round"
                        opacity={object.opacity ?? 1}
                      />
                      {selected && (
                        <>
                          <circle cx={object.x1} cy={object.y1} r="1.8" fill="#8bbd45" />
                          <circle cx={object.x2} cy={object.y2} r="1.8" fill="#8bbd45" />
                        </>
                      )}
                    </g>
                  );
                })}
                    </g>
                  );
                })}

                {eraserPoints.length > 0 && (
                  <g pointerEvents="none">
                    <path
                      d={getSmoothBrushPath(eraserPoints)}
                      fill="none"
                      stroke="rgba(239, 68, 68, 0.24)"
                      strokeWidth={eraserSize}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <circle
                      cx={eraserPoints[eraserPoints.length - 1].x}
                      cy={eraserPoints[eraserPoints.length - 1].y}
                      r={eraserSize / 2}
                      fill="none"
                      stroke="#ef4444"
                      strokeWidth={0.5}
                      strokeDasharray="1.5 1.5"
                    />
                  </g>
                )}

                {brushPoints.length > 0 && (() => {
                  if (brushTexture === "invert") {
                    const invStroke = computeInvertBlendColor(brushColor, canvasBackground);
                    const invMode = brushInvertSoft ? "exclusion" : "difference";
                    return (
                      <g pointerEvents="none" style={{ mixBlendMode: invMode }}>
                        <path
                          d={getSmoothBrushPath(brushPoints)}
                          fill="none"
                          stroke={invStroke}
                          strokeWidth={brushSize}
                          strokeLinecap={brushStraightLine ? "butt" : "round"}
                          strokeLinejoin="round"
                          opacity={1}
                        />
                      </g>
                    );
                  }
                  const previewBlend = brushBlendMode !== "normal" ? { mixBlendMode: brushBlendMode } : undefined;
                  if (brushTexture === "spray") {
                    const abId = getAirbrushGradientId(brushColor, brushTextureIntensity);
                    const dabs = sampleAirbrushDabs(brushPoints, brushSize);
                    return (
                      <g pointerEvents="none" style={previewBlend} opacity={brushOpacity}>
                        {dabs.map((dab, idx) => (
                          <circle key={idx} cx={dab.x} cy={dab.y} r={dab.r} fill={`url(#${abId})`} opacity={dab.alpha} />
                        ))}
                      </g>
                    );
                  }
                  if (brushTexture === "glow") {
                    const isRim = brushLightingPreset === "rim";
                    const { wideId, midId } = getBloomLayerBlurIds(liveBrushBlur || (isRim ? 1.4 : 3.2), brushTextureIntensity);
                    const coreCol = lightenForCore(brushColor, isRim ? 0.92 : 0.82);
                    const wideRibbon = buildTaperedStrokePath(brushPoints, brushSize * (isRim ? 1.65 : 2.8), 0.28);
                    const midRibbon = buildTaperedStrokePath(brushPoints, brushSize * (isRim ? 0.95 : 1.35), 0.26);
                    const coreRibbon = buildTaperedStrokePath(brushPoints, brushSize * (isRim ? 0.34 : 0.44), 0.24);
                    return (
                      <g pointerEvents="none" style={previewBlend} opacity={brushOpacity}>
                        {wideRibbon && midRibbon && coreRibbon ? (
                          <>
                            <path d={wideRibbon} fill={brushColor} opacity={isRim ? 0.24 : 0.22} filter={`url(#${wideId})`} />
                            <path d={midRibbon} fill={brushColor} opacity={isRim ? 0.52 : 0.48} filter={`url(#${midId})`} />
                            <path d={coreRibbon} fill={coreCol} opacity={0.92} />
                          </>
                        ) : (
                          <path d={getSmoothBrushPath(brushPoints)} fill="none" stroke={brushColor} strokeWidth={brushSize} strokeLinecap="round" opacity={0.7} />
                        )}
                      </g>
                    );
                  }
                  const dualPreviewOff =
                    brushStraightLine && brushDualStripe && brushPoints.length === 2
                      ? computeDualStripeOffset(brushPoints[0], brushPoints[1], brushSize, brushDualSide)
                      : null;
                  const dualPreviewPts = dualPreviewOff
                    ? [
                        { x: brushPoints[0].x + dualPreviewOff.x, y: brushPoints[0].y + dualPreviewOff.y },
                        { x: brushPoints[1].x + dualPreviewOff.x, y: brushPoints[1].y + dualPreviewOff.y },
                      ]
                    : null;
                  return (
                    <g pointerEvents="none" style={previewBlend}>
                      <path
                        d={getSmoothBrushPath(brushPoints)}
                        fill="none"
                        stroke={brushColor}
                        strokeWidth={brushSize}
                        strokeLinecap={brushStraightLine ? "butt" : "round"}
                        strokeLinejoin="round"
                        filter={liveBrushFilterSpec ? `url(#${liveBrushFilterSpec.id})` : undefined}
                        opacity={brushOpacity}
                      />
                      {dualPreviewPts && (
                        <path
                          d={getSmoothBrushPath(dualPreviewPts)}
                          fill="none"
                          stroke={brushSecondColor}
                          strokeWidth={brushSize}
                          strokeLinecap="butt"
                          strokeLinejoin="round"
                          filter={liveBrushFilterSpec ? `url(#${liveBrushFilterSpec.id})` : undefined}
                          opacity={brushOpacity}
                        />
                      )}
                    </g>
                  );
                })()}

                {polygonPoints.length > 0 && polygonPreview && (
                  <g pointerEvents="none">
                    <polyline
                      points={[
                        ...polygonPoints,
                        polygonPreview,
                      ].map((point) => `${point.x},${point.y}`).join(" ")}
                      fill="none"
                      stroke="#8bbd45"
                      strokeWidth="0.7"
                      strokeDasharray="2 1"
                      strokeLinejoin="round"
                    />
                    {polygonPoints.length >= 2 && (
                      <line
                        x1={polygonPreview.x}
                        y1={polygonPreview.y}
                        x2={polygonPoints[0].x}
                        y2={polygonPoints[0].y}
                        stroke="#8bbd45"
                        strokeWidth="0.7"
                        strokeDasharray="2 1"
                      />
                    )}
                    {polygonPoints.map((point, index) => (
                      <circle
                        key={index}
                        cx={point.x}
                        cy={point.y}
                        r="1.5"
                        fill="#8bbd45"
                      />
                    ))}
                    <circle
                      cx={polygonPreview.x}
                      cy={polygonPreview.y}
                      r="1.2"
                      fill="#8bbd45"
                    />
                  </g>
                )}

                {activeTool === "line" && autoHatchLine && autoHatchLineMode === "fan" && autoHatchPivot && (
                  <g pointerEvents="none">
                    <circle cx={autoHatchPivot.x} cy={autoHatchPivot.y} r="3.2" fill="none" stroke="#8bbd45" strokeWidth="0.9" />
                    <circle cx={autoHatchPivot.x} cy={autoHatchPivot.y} r="1.4" fill="#d8f36a" stroke="#202820" strokeWidth="0.4" />
                  </g>
                )}

                {lineStart && linePreview && (() => {
                  const prevSeg = autoExtendLine && Math.hypot(linePreview.x - lineStart.x, linePreview.y - lineStart.y) >= 2
                    ? extendLineToBoundaries(lineStart, linePreview, objects, width, height)
                    : { x1: lineStart.x, y1: lineStart.y, x2: linePreview.x, y2: linePreview.y };
                  const lenMm = Math.hypot(prevSeg.x2 - prevSeg.x1, prevSeg.y2 - prevSeg.y1);
                  const cells = (lenMm / Math.max(0.5, gridSpacingMm)).toFixed(1).replace(/\.0$/, "");
                  const midX = (prevSeg.x1 + prevSeg.x2) / 2;
                  const midY = (prevSeg.y1 + prevSeg.y2) / 2 - 4;
                  const hudText = `${lenMm.toFixed(1).replace(/\.0$/, "")} mm · ${cells} kotak`;
                  const hudW = Math.max(28, hudText.length * 2.15 + 6);
                  return (
                    <>
                      <circle cx={prevSeg.x1} cy={prevSeg.y1} r="1.5" fill="#8bbd45" />
                      <line
                        x1={prevSeg.x1}
                        y1={prevSeg.y1}
                        x2={prevSeg.x2}
                        y2={prevSeg.y2}
                        stroke="#8bbd45"
                        strokeWidth="0.7"
                        strokeDasharray="2 1"
                      />
                      <circle cx={prevSeg.x2} cy={prevSeg.y2} r="1.2" fill="#8bbd45" />
                      {lenMm >= 1 && (
                        <g pointerEvents="none">
                          <rect
                            x={Math.max(2, Math.min(width - hudW - 2, midX - hudW / 2))}
                            y={Math.max(2, midY - 4)}
                            width={hudW}
                            height={7.5}
                            rx={2}
                            fill="rgba(17, 24, 39, 0.88)"
                          />
                          <text
                            x={Math.max(2, Math.min(width - hudW - 2, midX - hudW / 2)) + hudW / 2}
                            y={Math.max(2, midY - 4) + 3.9}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fontSize="3.4"
                            fontWeight="600"
                            fill="#d8f36a"
                          >
                            {hudText}
                          </text>
                        </g>
                      )}
                    </>
                  );
                })()}

                {activeTool === "arc" && arcStart && arcPreview && !arcEnd && (
                  <>
                    <circle cx={arcStart.x} cy={arcStart.y} r="1.5" fill="#8bbd45" />
                    <line
                      x1={arcStart.x}
                      y1={arcStart.y}
                      x2={arcPreview.x}
                      y2={arcPreview.y}
                      stroke="#8bbd45"
                      strokeWidth="0.7"
                      strokeDasharray="2 1"
                    />
                    <circle cx={arcPreview.x} cy={arcPreview.y} r="1.2" fill="#8bbd45" />
                  </>
                )}

                {activeTool === "arc" && arcPreviewPath && arcStart && arcEnd && arcPreview && (
                  <>
                    <path
                      d={arcPreviewPath}
                      fill="none"
                      stroke="#8bbd45"
                      strokeWidth="0.7"
                      strokeDasharray="2 1"
                    />
                    <circle cx={arcStart.x} cy={arcStart.y} r="1.5" fill="#8bbd45" />
                    <circle cx={arcEnd.x} cy={arcEnd.y} r="1.5" fill="#8bbd45" />
                    <circle cx={arcPreview.x} cy={arcPreview.y} r="1.2" fill="#8bbd45" />
                  </>
                )}

                {shapeStart && shapePreview && activeTool === "rectangle" && (() => {
                  const rx = Math.min(shapeStart.x, shapePreview.x);
                  const ry = Math.min(shapeStart.y, shapePreview.y);
                  const rw = Math.abs(shapePreview.x - shapeStart.x);
                  const rh = Math.abs(shapePreview.y - shapeStart.y);
                  const cW = (rw / Math.max(0.5, gridSpacingMm)).toFixed(1).replace(/\.0$/, "");
                  const cH = (rh / Math.max(0.5, gridSpacingMm)).toFixed(1).replace(/\.0$/, "");
                  const hudText = `${rw.toFixed(0)}×${rh.toFixed(0)} mm · ${cW}×${cH} kotak`;
                  const hudW = Math.max(36, hudText.length * 2.15 + 6);
                  const hudX = Math.max(2, Math.min(width - hudW - 2, rx + rw / 2 - hudW / 2));
                  const hudY = ry >= 10 ? ry - 9.5 : ry + rh + 2;
                  return (
                    <g pointerEvents="none">
                      <rect
                        x={rx}
                        y={ry}
                        width={rw}
                        height={rh}
                        fill="rgba(139,189,69,0.08)"
                        stroke="#8bbd45"
                        strokeWidth="0.7"
                        strokeDasharray="2 1"
                      />
                      {(rw >= 1 || rh >= 1) && (
                        <>
                          <rect x={hudX} y={hudY} width={hudW} height={7.5} rx={2} fill="rgba(17, 24, 39, 0.88)" />
                          <text
                            x={hudX + hudW / 2}
                            y={hudY + 3.9}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fontSize="3.4"
                            fontWeight="600"
                            fill="#d8f36a"
                          >
                            {hudText}
                          </text>
                        </>
                      )}
                    </g>
                  );
                })()}

                {shapeStart && shapePreview && activeTool === "circle" && (
                  <circle
                    cx={shapeStart.x}
                    cy={shapeStart.y}
                    r={Math.hypot(
                      shapePreview.x - shapeStart.x,
                      shapePreview.y - shapeStart.y,
                    )}
                    fill="rgba(139,189,69,0.08)"
                    stroke="#8bbd45"
                    strokeWidth="0.7"
                    strokeDasharray="2 1"
                    pointerEvents="none"
                  />
                )}
                {alignmentGuides.verticalX !== null && (
                  <line
                    x1={alignmentGuides.verticalX}
                    y1={0}
                    x2={alignmentGuides.verticalX}
                    y2={height}
                    stroke="#ec4899"
                    strokeWidth={0.45}
                    strokeDasharray="2 2"
                    pointerEvents="none"
                  />
                )}
                {alignmentGuides.horizontalY !== null && (
                  <line
                    x1={0}
                    y1={alignmentGuides.horizontalY}
                    x2={width}
                    y2={alignmentGuides.horizontalY}
                    stroke="#ec4899"
                    strokeWidth={0.45}
                    strokeDasharray="2 2"
                    pointerEvents="none"
                  />
                )}
                {drawCrosshair && (
                  <g pointerEvents="none">
                    <line
                      x1={drawCrosshair.x - 5}
                      y1={drawCrosshair.y}
                      x2={drawCrosshair.x + 5}
                      y2={drawCrosshair.y}
                      stroke="#8bbd45"
                      strokeWidth={0.45}
                    />
                    <line
                      x1={drawCrosshair.x}
                      y1={drawCrosshair.y - 5}
                      x2={drawCrosshair.x}
                      y2={drawCrosshair.y + 5}
                      stroke="#8bbd45"
                      strokeWidth={0.45}
                    />
                    <circle
                      cx={drawCrosshair.x}
                      cy={drawCrosshair.y}
                      r={1.6}
                      fill="none"
                      stroke="#8bbd45"
                      strokeWidth={0.45}
                    />
                    <g transform={`translate(${Math.min(width - 26, Math.max(4, drawCrosshair.x - 10))}, ${Math.max(8, drawCrosshair.y - 10)})`}>
                      <rect x={-1} y={-4.5} width={24} height={6} rx={1.5} fill="rgba(17,20,18,0.82)" />
                      <text x={11} y={-0.6} textAnchor="middle" fontSize="3.2" fill="#d8f36a" fontFamily="monospace">
                        {Math.round(drawCrosshair.x)},{Math.round(drawCrosshair.y)}
                      </text>
                    </g>
                  </g>
                )}
                {paperTexture !== "none" && (
                  paperTexture === "spiral" || paperTexture === "taped" || paperTexture === "drafting" ? (
                    <image
                      href={`/frames/frame-${paperTexture}.jpg`}
                      x={0}
                      y={0}
                      width={width}
                      height={height}
                      preserveAspectRatio="xMidYMid slice"
                      opacity={paperTextureOpacity}
                      style={{ mixBlendMode: "multiply" }}
                      pointerEvents="none"
                    />
                  ) : (
                    <rect
                      x={0}
                      y={0}
                      width={width}
                      height={height}
                      fill={paperTexture === "linen" ? "url(#nirmana-tex-linen)" : "#ffffff"}
                      filter={
                        paperTexture === "sketch"
                          ? "url(#nirmana-tex-sketch)"
                          : paperTexture === "watercolor"
                            ? "url(#nirmana-tex-watercolor)"
                            : undefined
                      }
                      opacity={paperTextureOpacity}
                      style={{ mixBlendMode: "multiply" }}
                      pointerEvents="none"
                    />
                  )
                )}
              </svg>
            </div>
          </div>

          <footer className="ws-bottom-bar">
            <span className="ws-tool-hint">
              <span className="ws-tool-hint-track">
              {activeTool === "select"
                ? "Pilih & geser objek (garis bantu sejajar muncul otomatis)"
                : activeTool === "hand"
                  ? "Geser kanvas bebas · cubit 2 jari untuk zoom stabil"
                  : activeTool === "arc"
                    ? pick(
                        `Lengkung · Tebal ${activeStrokeWidth.toFixed(1)} mm · ketuk 2× untuk ubah`,
                        `Arc · Stroke ${activeStrokeWidth.toFixed(1)} mm · double-tap to adjust`,
                      )
                    : activeTool === "line"
                      ? pick(
                          `Garis · Tebal ${activeStrokeWidth.toFixed(1)} mm · ketuk 2× untuk ubah`,
                          `Line · Stroke ${activeStrokeWidth.toFixed(1)} mm · double-tap to adjust`,
                        )
                      : activeTool === "rectangle" || activeTool === "circle" || activeTool === "polygon"
                        ? pick(
                            `${activeTool === "rectangle" ? "Kotak" : activeTool === "circle" ? "Lingkaran" : "Poligon"} · Tebal ${activeStrokeWidth.toFixed(1)} mm · ketuk 2× untuk ubah`,
                            `${activeTool === "rectangle" ? "Rectangle" : activeTool === "circle" ? "Circle" : "Polygon"} · Stroke ${activeStrokeWidth.toFixed(1)} mm · double-tap to adjust`,
                          )
                      : activeTool === "eraser"
                        ? fillNotice ??
                          (eraserMode === "manual"
                            ? pick(
                                `Hapus Manual ${eraserSize} mm${eraserProtectBaseGrid ? " · Base Grid Aman" : ""} · ketuk 2× untuk atur`,
                                `Manual Erase ${eraserSize} mm${eraserProtectBaseGrid ? " · Base Grid Safe" : ""} · double-tap to adjust`,
                              )
                            : pick(
                                `Hapus 1 Objek${eraserProtectBaseGrid ? " · Base Grid Aman" : ""} · ketuk objek untuk hapus`,
                                `Erase Object${eraserProtectBaseGrid ? " · Base Grid Safe" : ""} · tap object to erase`,
                              ))
                        : activeTool === "brush"
                          ? `Kuas ${BRUSH_LIGHTING_MODES.find((m) => m.id === brushLightingPreset)?.label ?? "Solid"}${brushTexture !== "smooth" ? ` · ${BRUSH_TEXTURES.find((t) => t.id === brushTexture)?.label ?? brushTexture}` : ""} ${brushSize} mm · ketuk 2× untuk atur`
                          : activeTool === "point"
                            ? `Titik ${pointShape} ${pointSize} mm · ketuk 2× untuk ubah`
                            : activeTool === "fill"
                              ? fillNotice ?? "Ketuk ruang tertutup untuk mengisi warna otomatis"
                              : `${width} × ${height} mm · ${objects.length} objek`}
              </span>
            </span>
            <div className="ws-bottom-meta">
              <span className="ws-longpress-hint">
                {pick("Tahan menu/alat: info", "Hold menu/tool: info")}
              </span>
              <span>{objects.length} obj · {activeTool.toUpperCase()}</span>
            </div>
          </footer>
        </section>

        {!panelCollapsed && (
          <nav className="ws-right-rail" aria-label="Menu Properti">
            {([
              { id: "layout", label: "Layout", icon: LayoutGrid },
              { id: "grid", label: "Grid", icon: Grid3X3 },
              { id: "palette", label: pick("Palet", "Palette"), icon: Palette },
              { id: "brush", label: activeTool === "eraser" ? pick("Hapus", "Eraser") : activeTool === "point" ? pick("Titik", "Point") : (activeTool === "line" || activeTool === "rectangle" || activeTool === "circle" || activeTool === "arc" || activeTool === "polygon") ? pick("Tebal", "Stroke") : pick("Kuas", "Brush"), icon: Paintbrush },
              { id: "effects", label: pick("Efek", "Effects"), icon: Sparkles },
              { id: "layers", label: "Layers", icon: LayersIcon },
              { id: "inspector", label: pick("Objek", "Object"), icon: SlidersHorizontal },
              { id: "document", label: "Info", icon: FileText },
            ] as const).map((item) => {
              const Icon = item.icon;
              const isActive = activeRightDrawer === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`ws-rail-btn ${isActive ? "active" : ""}`}
                  title={item.label}
                  aria-label={item.label}
                  onPointerDown={(e) => startLongPressHelp("menu", item.id, e.clientX, e.clientY)}
                  onPointerMove={(e) => handleLongPressMove(e.clientX, e.clientY)}
                  onPointerUp={clearLongPressTimer}
                  onPointerLeave={clearLongPressTimer}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openLongPressHelpNow("menu", item.id);
                  }}
                  onClick={() => {
                    if (longPressTriggeredRef.current) {
                      longPressTriggeredRef.current = false;
                      return;
                    }
                    setActiveRightDrawer((prev) =>
                      prev === item.id ? null : item.id,
                    );
                  }}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        )}

        <aside className={`workspace-properties ws-floating-drawer ${activeRightDrawer ? "is-open" : ""}`}>
          <div
            className="ws-drawer-topbar"
            onPointerDown={(e) => {
              if (activeRightDrawer) {
                startLongPressHelp("menu", activeRightDrawer, e.clientX, e.clientY);
              }
            }}
            onPointerMove={(e) => handleLongPressMove(e.clientX, e.clientY)}
            onPointerUp={clearLongPressTimer}
            onPointerLeave={clearLongPressTimer}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (activeRightDrawer) {
                openLongPressHelpNow("menu", activeRightDrawer);
              }
            }}
          >
            <span className="ws-panel-heading">
              {activeRightDrawer === "layout"
                ? pick("LAYOUT & KOMPOSISI", "LAYOUT & COMPOSITION")
                : activeRightDrawer === "grid"
                  ? "GRID & AUTO GRID"
                  : activeRightDrawer === "palette"
                    ? pick("PALET WARNA", "COLOR PALETTE")
                    : activeRightDrawer === "brush"
                      ? activeTool === "eraser"
                        ? pick("PENGHAPUS (ERASER)", "ERASER")
                        : activeTool === "point"
                          ? pick("MODEL TITIK (ILUSI OPTIK)", "POINT SHAPES (OP-ART)")
                          : pick("KUAS, TEKSTUR & PENCAHAYAAN", "BRUSH, TEXTURE & LIGHTING")
                      : activeRightDrawer === "effects"
                        ? pick("SPECIAL EFFECTS (3D & OPTIK)", "SPECIAL EFFECTS (3D & OPTICS)")
                        : activeRightDrawer === "layers"
                          ? "LAYERS"
                        : activeRightDrawer === "inspector"
                          ? "INSPECTOR & HISTORY"
                          : pick("DOKUMEN", "DOCUMENT")}
            </span>
            <div className="ws-drawer-topbar-actions">
              {activeRightDrawer && (
                <button
                  type="button"
                  className="ws-drawer-close"
                  title={pick("Informasi menu ini", "Menu info")}
                  aria-label={pick("Informasi menu ini", "Menu info")}
                  onClick={(e) => {
                    e.stopPropagation();
                    openLongPressHelpNow("menu", activeRightDrawer);
                  }}
                >
                  <HelpCircle size={15} />
                </button>
              )}
              <button
                type="button"
                className="ws-drawer-close"
                title="Tutup panel"
                aria-label="Tutup panel"
                onClick={() => setActiveRightDrawer(null)}
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {activeRightDrawer === "effects" && (
            <section className="ws-property-section ws-effects-panel">
              <div className="ws-layout-body">
                {/* 1. Auto-Shading 3D Otomatis */}
                <div className="ws-fx-card">
                  <div className="ws-autogrid-header">
                    <span>{pick("✦ Auto-Shading 3D Otomatis", "✦ Auto 3D Shading")}</span>
                    <strong>{LIGHT_DIRECTION_PRESETS.find((d) => d.id === fxLightDir)?.icon ?? "↖"}</strong>
                  </div>
                  <span className="ws-fx-hint">
                    {pick("Arah panah = arah jatuhnya bayangan (mis. → terang di kiri, bayangan di kanan) untuk", "Arrow = shadow fall direction (e.g. → lights left, shadows right) for")} ({selectedIds.length > 0 ? pick(`${selectedIds.length} objek terpilih`, `${selectedIds.length} selected`) : pick("semua bidang terlihat", "all visible shapes")}).
                  </span>

                  <div className="ws-fx-compass-3x3" role="group" aria-label="Arah Cahaya 3D">
                    {([
                      "nw", "n", "ne",
                      "w", "center", "e",
                      "sw", "s", "se",
                    ] as const).map((slot) => {
                      if (slot === "center") {
                        return (
                          <div key="center" className="ws-fx-compass-sun" title="Sumber Cahaya 3D">
                            <Sun size={14} />
                          </div>
                        );
                      }
                      const preset = LIGHT_DIRECTION_PRESETS.find((d) => d.id === slot)!;
                      return (
                        <button
                          key={slot}
                          type="button"
                          className={`ws-brush-pill ws-fx-dir-btn ${fxLightDir === slot ? "active" : ""}`}
                          title={preset.label}
                          aria-label={preset.label}
                          onClick={() => setFxLightDir(slot)}
                        >
                          {preset.icon}
                        </button>
                      );
                    })}
                  </div>

                  <div className="ws-brush-tex-grid">
                    {AUTO_SHADING_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`ws-brush-pill ${fxShadingMode === m.id ? "active" : ""}`}
                        title={m.desc}
                        onClick={() => setFxShadingMode(m.id)}
                      >
                        {pick(m.label, m.id === "bevel-gradient" ? "3D Bevel" : m.id === "directional-layers" ? "Shadow + Rim" : "Full 3D Combo")}
                      </button>
                    ))}
                  </div>

                  <div className="ws-layout-group">
                    <div className="ws-autogrid-header">
                      <span>{pick("Intensitas 3D", "3D Intensity")}</span>
                      <strong>{Math.round(fxShadingIntensity * 100)}%</strong>
                    </div>
                    <input
                      type="range"
                      className="ws-autogrid-slider"
                      min={20}
                      max={100}
                      step={5}
                      value={Math.round(fxShadingIntensity * 100)}
                      onChange={(e) => setFxShadingIntensity(Number(e.currentTarget.value) / 100)}
                    />
                  </div>

                  {fxShadingMode !== "bevel-gradient" && (
                    <div className="ws-layout-group">
                      <div className="ws-autogrid-header">
                        <span>{pick("Jarak Bayangan", "Shadow Distance")}</span>
                        <strong>{fxShadowDist} mm</strong>
                      </div>
                      <input
                        type="range"
                        className="ws-autogrid-slider"
                        min={1}
                        max={8}
                        step={0.5}
                        value={fxShadowDist}
                        onChange={(e) => setFxShadowDist(Number(e.currentTarget.value))}
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    className="ws-autogrid-btn"
                    disabled={objects.length === 0}
                    onClick={handleApplyAuto3DShading}
                  >
                    {pick("✦ Terapkan Auto-Shading 3D", "✦ Apply Auto 3D Shading")}
                  </button>
                </div>

                {/* 2. Deformasi Pola Dinamis (Distorsi Optik) */}
                <div className="ws-fx-card">
                  <div className="ws-autogrid-header">
                    <span>{pick("◎ Deformasi Pola Dinamis", "◎ Dynamic Pattern Deformation")}</span>
                    <strong>{DYNAMIC_DEFORM_MODES.find((m) => m.id === fxDeformMode)?.label}</strong>
                  </div>
                  <span className="ws-fx-hint">
                    {pick("Lengkungkan grid & bidang vektor secara halus untuk efek distorsi optik Op-Art (dapat di-Undo).", "Smoothly bend vector grids & shapes for Op-Art optical distortion (Undo supported).")}
                  </span>

                  <div className="ws-brush-mode-grid">
                    {DYNAMIC_DEFORM_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`ws-brush-pill ${fxDeformMode === m.id ? "active" : ""}`}
                        title={m.desc}
                        onClick={() => setFxDeformMode(m.id)}
                      >
                        {pick(m.label, m.id === "wave-h" ? "Wave ↔" : m.id === "wave-v" ? "Wave ↕" : m.id === "ripple" ? "Ripple ◎" : m.id === "bulge" ? "Bulge" : m.id === "pinch" ? "Pinch" : "Swirl")}
                      </button>
                    ))}
                  </div>

                  <div className="ws-layout-group">
                    <div className="ws-autogrid-header">
                      <span>{pick("Kekuatan Distorsi", "Distortion Strength")}</span>
                      <strong>{Math.round(fxDeformStrength * 100)}%</strong>
                    </div>
                    <input
                      type="range"
                      className="ws-autogrid-slider"
                      min={10}
                      max={100}
                      step={5}
                      value={Math.round(fxDeformStrength * 100)}
                      onChange={(e) => setFxDeformStrength(Number(e.currentTarget.value) / 100)}
                    />
                  </div>

                  {(fxDeformMode === "wave-h" || fxDeformMode === "wave-v" || fxDeformMode === "ripple" || fxDeformMode === "swirl") && (
                    <div className="ws-layout-group">
                      <div className="ws-autogrid-header">
                        <span>{pick("Frekuensi Gelombang", "Wave Frequency")}</span>
                        <strong>{fxDeformFreq}×</strong>
                      </div>
                      <input
                        type="range"
                        className="ws-autogrid-slider"
                        min={1}
                        max={6}
                        step={1}
                        value={fxDeformFreq}
                        onChange={(e) => setFxDeformFreq(Number(e.currentTarget.value))}
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    className="ws-autogrid-btn"
                    disabled={objects.length === 0}
                    onClick={handleApplyDynamicDeform}
                  >
                    {pick("◎ Terapkan Deformasi Optik", "◎ Apply Optical Deformation")}
                  </button>
                </div>

                {/* 3. Tekstur Kertas Kanvas */}
                <div className="ws-fx-card">
                  <div className="ws-autogrid-header">
                    <span>{pick("Tekstur Kertas Kanvas", "Canvas Paper Texture")}</span>
                    <strong>{paperTexture === "none" ? "Polos" : `${Math.round(paperTextureOpacity * 100)}%`}</strong>
                  </div>
                  <div className="ws-brush-mode-grid">
                    {([
                      { id: "none", label: pick("Polos", "Plain") },
                      { id: "sketch", label: pick("Sketsa", "Sketch") },
                      { id: "watercolor", label: pick("Aquarel", "Watercolor") },
                      { id: "linen", label: pick("Kanvas Linen", "Linen Canvas") },
                      { id: "spiral", label: pick("Buku Spiral", "Spiral Book") },
                      { id: "taped", label: pick("Kertas Selotip", "Taped Paper") },
                      { id: "drafting", label: pick("Meja Gambar", "Drafting Table") },
                    ] as const).map((tex) => (
                      <button
                        key={tex.id}
                        type="button"
                        className={`ws-brush-pill ${paperTexture === tex.id ? "active" : ""}`}
                        onClick={() => setPaperTexture(tex.id)}
                      >
                        {tex.label}
                      </button>
                    ))}
                  </div>
                  {paperTexture !== "none" && (
                    <div className="ws-layout-group">
                      <div className="ws-autogrid-header">
                        <span>{pick("Intensitas Tekstur Kertas", "Paper Texture Intensity")}</span>
                        <strong>{Math.round(paperTextureOpacity * 100)}%</strong>
                      </div>
                      <input
                        type="range"
                        className="ws-autogrid-slider"
                        min={5}
                        max={80}
                        step={5}
                        value={Math.round(paperTextureOpacity * 100)}
                        onChange={(e) => setPaperTextureOpacity(Number(e.currentTarget.value) / 100)}
                      />
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {activeRightDrawer === "brush" && (
            <section className="ws-property-section ws-brush-panel">
              <div className="ws-layout-body">
                <div className="ws-layout-segmented ws-tool-context-tabs">
                  <button
                    type="button"
                    className={activeTool === "brush" ? "active" : ""}
                    onClick={() => setActiveTool("brush")}
                  >
                    {pick("Kuas", "Brush")}
                  </button>
                  <button
                    type="button"
                    className={activeTool === "line" || activeTool === "rectangle" || activeTool === "circle" || activeTool === "arc" || activeTool === "polygon" ? "active" : ""}
                    onClick={() => {
                      if (
                        activeTool !== "line" &&
                        activeTool !== "rectangle" &&
                        activeTool !== "circle" &&
                        activeTool !== "arc" &&
                        activeTool !== "polygon"
                      ) {
                        setActiveTool("line");
                      }
                    }}
                  >
                    {pick("Tebal", "Stroke")}
                  </button>
                  <button
                    type="button"
                    className={activeTool === "point" ? "active" : ""}
                    onClick={() => setActiveTool("point")}
                  >
                    {pick("Titik", "Point")}
                  </button>
                  <button
                    type="button"
                    className={activeTool === "eraser" ? "active" : ""}
                    onClick={() => setActiveTool("eraser")}
                  >
                    {pick("Hapus", "Eraser")}
                  </button>
                </div>

                {activeTool === "line" || activeTool === "rectangle" || activeTool === "circle" || activeTool === "arc" || activeTool === "polygon" ? (
                <div className="ws-autogrid-box">
                  <div className="ws-autogrid-header">
                    <span>{pick("Ketebalan Garis & Bentuk", "Line & Shape Thickness")}</span>
                    <strong>{displayedStrokeWidth.toFixed(1)} mm</strong>
                  </div>
                  <div
                    style={{
                      height: 30,
                      borderRadius: 8,
                      background: "rgba(255,255,255,0.94)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: "0 14px",
                      margin: "6px 0 10px",
                      border: "1px solid rgba(0,0,0,0.08)",
                    }}
                    aria-hidden="true"
                  >
                    <div
                      style={{
                        width: "100%",
                        height: `${Math.min(20, Math.max(1, displayedStrokeWidth * 1.4))}px`,
                        borderRadius: 999,
                        background: activeStroke === "none" ? "#111827" : activeStroke,
                      }}
                    />
                  </div>
                  <div className="ws-brush-mode-grid" style={{ marginBottom: 10 }}>
                    {[0.3, 0.7, 1.5, 3, 6, 10].map((presetW) => (
                      <button
                        key={presetW}
                        type="button"
                        className={`ws-brush-pill ${Math.abs(displayedStrokeWidth - presetW) < 0.05 ? "active" : ""}`}
                        onClick={() => applyStrokeWidthValue(presetW)}
                      >
                        {presetW} mm
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    className="ws-autogrid-slider"
                    min={0.2}
                    max={20}
                    step={0.1}
                    value={Math.min(20, Math.max(0.2, displayedStrokeWidth))}
                    onChange={(e) => applyStrokeWidthValue(Number(e.currentTarget.value))}
                  />
                  <span className="ws-layout-label" style={{ opacity: 0.8, fontWeight: 400, marginTop: 6 }}>
                    {pick(
                      "Berlaku untuk Garis, Kotak, Lingkaran, Lengkung, Poligon, serta objek yang sedang dipilih.",
                      "Applies to Line, Rectangle, Circle, Arc, Polygon, and currently selected shapes.",
                    )}
                  </span>
                </div>
                ) : activeTool === "eraser" ? (
                <div className="ws-layout-group">
                  <span className="ws-layout-label">{pick("Mode Penghapus", "Eraser Mode")}</span>
                  <div className="ws-layout-segmented">
                    <button
                      type="button"
                      className={eraserMode === "manual" ? "active" : ""}
                      onClick={() => setEraserMode("manual")}
                    >
                      {pick("Hapus Manual", "Manual Erase")}
                    </button>
                    <button
                      type="button"
                      className={eraserMode === "object" ? "active" : ""}
                      onClick={() => setEraserMode("object")}
                    >
                      {pick("Hapus 1 Objek", "Erase Object")}
                    </button>
                  </div>
                  <div className="ws-layout-group" style={{ marginTop: 10 }}>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: "pointer",
                        padding: "6px 8px",
                        borderRadius: 8,
                        background: eraserProtectBaseGrid
                          ? "rgba(16, 185, 129, 0.14)"
                          : "rgba(239, 68, 68, 0.10)",
                        border: eraserProtectBaseGrid
                          ? "1px solid rgba(16, 185, 129, 0.4)"
                          : "1px solid rgba(239, 68, 68, 0.3)",
                      }}
                    >
                      <span>{pick("Lindungi Garis & Base Grid", "Protect Lines & Base Grid")}</span>
                      <input
                        type="checkbox"
                        checked={eraserProtectBaseGrid}
                        onChange={(e) => setEraserProtectBaseGrid(e.currentTarget.checked)}
                      />
                    </label>
                    <span className="ws-layout-label" style={{ opacity: 0.78, fontWeight: 400, marginTop: 4 }}>
                      {eraserProtectBaseGrid
                        ? pick(
                            "Hanya menghapus warna isi & goresan kuas — Base Grid & garis pembatas tetap utuh agar bisa di-Fill lagi.",
                            "Erases only fills & brush strokes — Base Grid & boundary lines stay intact so you can Fill again.",
                          )
                        : pick(
                            "Mode hapus penuh: dapat menghapus garis, bidang, dan sel Auto Grid.",
                            "Full erase mode: can delete lines, shapes, and Auto Grid cells.",
                          )}
                    </span>
                  </div>
                  {eraserMode === "manual" ? (
                    <div className="ws-layout-group" style={{ marginTop: 10 }}>
                      <div className="ws-autogrid-header">
                        <span>{pick("Ukuran Penghapus", "Eraser Size")}</span>
                        <strong>{eraserSize} mm</strong>
                      </div>
                      <input
                        type="range"
                        className="ws-autogrid-slider"
                        min={1}
                        max={30}
                        step={0.5}
                        value={eraserSize}
                        onChange={(e) => setEraserSize(Number(e.currentTarget.value))}
                      />
                      <span className="ws-layout-label" style={{ opacity: 0.78, fontWeight: 400 }}>
                        {pick(
                          "Gosok area warna atau goresan kuas untuk menghapusnya bersih (mendukung Mirror & Undo).",
                          "Rub over color fills or brush strokes to erase cleanly (supports Mirror & Undo).",
                        )}
                      </span>
                    </div>
                  ) : (
                    <span className="ws-layout-label" style={{ marginTop: 8, opacity: 0.78, fontWeight: 400 }}>
                      {pick(
                        "Ketuk 1 objek untuk menghapusnya (sel Auto Grid hanya dibersihkan warnanya saat perlindungan aktif).",
                        "Tap 1 object to erase it (Auto Grid cells only clear their fill while protection is active).",
                      )}
                    </span>
                  )}
                </div>
                ) : activeTool !== "point" ? (
                <>
                <div className="ws-layout-group">
                  <span className="ws-layout-label">{pick("Bentuk Goresan Kuas", "Brush Stroke Path")}</span>
                  <div className="ws-lighting-layer-actions">
                    <button
                      type="button"
                      className={`ws-brush-pill ${!brushStraightLine ? "active" : ""}`}
                      onClick={() => toggleBrushStraightLine(false)}
                    >
                      {pick("Bebas (Freehand)", "Freehand")}
                    </button>
                    <button
                      type="button"
                      className={`ws-brush-pill ${brushStraightLine ? "active" : ""}`}
                      onClick={() => toggleBrushStraightLine(true)}
                    >
                      {pick("Garis Lurus (Snap)", "Straight Line (Snap)")}
                    </button>
                  </div>
                  {brushStraightLine && (
                    <div style={{ marginTop: 8, display: "flex", flexDirection: "column", gap: 8 }}>
                      <div className="ws-lighting-layer-actions">
                        <button
                          type="button"
                          className={`ws-brush-pill ${!brushDualStripe ? "active" : ""}`}
                          onClick={() => setBrushDualStripe(false)}
                        >
                          {pick("1 Warna", "Single Color")}
                        </button>
                        <button
                          type="button"
                          className={`ws-brush-pill ${brushDualStripe ? "active" : ""}`}
                          onClick={() => setBrushDualStripe(true)}
                        >
                          {pick("2 Warna (Pita)", "2-Color Ribbon")}
                        </button>
                      </div>

                      {brushDualStripe && (
                        <div className="ws-invert-preview-box" style={{ padding: "8px 10px", display: "flex", flexDirection: "column", gap: 8 }}>
                          <div className="ws-autogrid-header">
                            <span>{pick("Warna Pita ke-2", "2nd Ribbon Color")}</span>
                            <label className="ws-palette-custom-picker">
                              <input
                                type="color"
                                value={brushSecondColor}
                                onChange={(e) => {
                                  setBrushSecondColor(e.currentTarget.value);
                                  recordRecentColor(e.currentTarget.value);
                                }}
                              />
                              <span>{brushSecondColor.toUpperCase()}</span>
                            </label>
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", borderRadius: 4, overflow: "hidden", border: "1px solid rgba(255,255,255,0.14)" }}>
                            <div style={{ height: 8, background: brushDualSide === 1 ? brushColor : brushSecondColor }} />
                            <div style={{ height: 8, background: brushDualSide === 1 ? brushSecondColor : brushColor }} />
                          </div>
                          <div className="ws-shadow-presets">
                            {["#facc15", "#ef4444", "#22c55e", "#38bdf8", "#f97316", "#ffffff", "#000000"].map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                className={`ws-shadow-dot ${brushSecondColor.toLowerCase() === hex ? "active" : ""}`}
                                style={{ background: hex }}
                                title={hex}
                                onClick={() => {
                                  setBrushSecondColor(hex);
                                  recordRecentColor(hex);
                                }}
                              />
                            ))}
                          </div>
                          <div className="ws-lighting-layer-actions">
                            <button
                              type="button"
                              className="ws-brush-pill"
                              onClick={() => setBrushDualSide((s) => (s === 1 ? -1 : 1))}
                            >
                              {pick("⇄ Balik Sisi", "⇄ Flip Side")}
                            </button>
                            <button
                              type="button"
                              className="ws-brush-pill"
                              onClick={() => {
                                const c1 = brushColor;
                                setBrushColor(brushSecondColor);
                                setBrushSecondColor(c1);
                              }}
                            >
                              {pick("⇅ Tukar Warna", "⇅ Swap Colors")}
                            </button>
                          </div>
                        </div>
                      )}

                      <label className="ws-property ws-property-toggle" style={{ marginTop: 2 }}>
                        <span>{pick("Tempel Sisi Garis (Edge-to-Edge)", "Edge-to-Edge Snap")}</span>
                        <input
                          type="checkbox"
                          checked={brushEdgeSnapEnabled}
                          onChange={(e) => setBrushEdgeSnapEnabled(e.currentTarget.checked)}
                        />
                      </label>

                      <span className="ws-layout-label" style={{ opacity: 0.8, fontWeight: 400, lineHeight: 1.35 }}>
                        {brushEdgeSnapEnabled
                          ? pick(
                              "Aktif: menyentuh samping badan garis kuas lain akan menempel rapat (0 celah) dengan ujung sejajar.",
                              "On: starting beside an existing straight brush snaps flush (0 gap) with aligned ends.",
                            )
                          : pick(
                              "Kunci ketat ke sudut grid/kotak (bebas over/kurang). Nyalakan Tempel Sisi Garis hanya saat ingin mendempetkan garis manual.",
                              "Locked strictly to grid/cell corners (zero overshoot). Enable Edge-to-Edge Snap only when stacking lines manually.",
                            )}
                      </span>
                    </div>
                  )}
                </div>

                <div className="ws-layout-group">
                  <span className="ws-layout-label">{pick("Mode Kuas & Pencahayaan", "Brush & Lighting Mode")}</span>
                  <div className="ws-brush-mode-grid">
                    {BRUSH_LIGHTING_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`ws-brush-pill ${brushLightingPreset === m.id ? "active" : ""}`}
                        onClick={() => selectBrushLightingPreset(m.id)}
                      >
                        {pick(m.label, m.id === "none" ? "Solid Pen" : m.id === "shadow" ? "Shadow 3D" : m.id === "highlight" ? "Light Glow" : "Rim Light")}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="ws-layout-group">
                  <span className="ws-layout-label">{pick("Tekstur Kuas", "Brush Texture")}</span>
                  <div className="ws-brush-tex-grid">
                    {BRUSH_TEXTURES.map((tex) => (
                      <button
                        key={tex.id}
                        type="button"
                        className={`ws-brush-pill ${brushTexture === tex.id ? "active" : ""}`}
                        title={tex.desc}
                        onClick={() => {
                          setBrushTexture(tex.id);
                          setActiveTool("brush");
                        }}
                      >
                        {pick(tex.label, tex.id === "smooth" ? "Smooth" : tex.id === "charcoal" ? "Charcoal" : tex.id === "spray" ? "Airbrush" : tex.id === "ink" ? "Ink" : tex.id === "glow" ? "3D Glow" : "Invert")}
                      </button>
                    ))}
                  </div>
                </div>

                {brushTexture === "invert" && (
                  <div className="ws-layout-group ws-invert-preview-box">
                    <div className="ws-autogrid-header">
                      <span>{pick("Pratinjau Pertemuan Inversi", "Invert Overlap Preview")}</span>
                      <strong>{brushInvertSoft ? pick("Halus", "Soft") : pick("Tajam", "Sharp")}</strong>
                    </div>
                    <div className="ws-invert-swatches">
                      <div className="ws-invert-swatch-item">
                        <span className="ws-invert-dot" style={{ background: brushColor }} />
                        <span>{pick("Goresan", "Stroke")}</span>
                      </div>
                      <span className="ws-invert-arrow">+</span>
                      <div className="ws-invert-swatch-item">
                        <span className="ws-invert-dot" style={{ background: brushColor }} />
                        <span>{pick("Goresan", "Stroke")}</span>
                      </div>
                      <span className="ws-invert-arrow">→</span>
                      <div className="ws-invert-swatch-item">
                        <span
                          className="ws-invert-dot"
                          style={{
                            background: computeInvertIntersectionColor(
                              brushColor,
                              canvasBackground,
                              brushInvertSoft,
                            ),
                          }}
                        />
                        <span>{pick("Bertemu", "Overlap")}</span>
                      </div>
                    </div>
                    <div className="ws-lighting-layer-actions">
                      <button
                        type="button"
                        className={`ws-brush-pill ${!brushInvertSoft ? "active" : ""}`}
                        onClick={() => setBrushInvertSoft(false)}
                      >
                        {pick("Tajam (Difference)", "Sharp (Difference)")}
                      </button>
                      <button
                        type="button"
                        className={`ws-brush-pill ${brushInvertSoft ? "active" : ""}`}
                        onClick={() => setBrushInvertSoft(true)}
                      >
                        {pick("Halus (Exclusion)", "Soft (Exclusion)")}
                      </button>
                    </div>
                  </div>
                )}

                {brushTexture !== "smooth" && brushTexture !== "invert" && (
                  <div className="ws-layout-group">
                    <div className="ws-autogrid-header">
                      <span>{pick("Intensitas Tekstur / Cahaya", "Texture / Glow Intensity")}</span>
                      <strong>{Math.round(brushTextureIntensity * 100)}%</strong>
                    </div>
                    <input
                      type="range"
                      className="ws-autogrid-slider"
                      min={10}
                      max={100}
                      step={5}
                      value={Math.round(brushTextureIntensity * 100)}
                      onChange={(e) =>
                        setBrushTextureIntensity(Number(e.currentTarget.value) / 100)
                      }
                    />
                  </div>
                )}

                <div className="ws-layout-group ws-lighting-layer-box">
                  <label className="ws-property ws-property-toggle">
                    <span>{pick("Auto Layer Pencahayaan", "Auto Lighting Layer")}</span>
                    <input
                      type="checkbox"
                      checked={autoLightingLayer}
                      onChange={(e) => setAutoLightingLayer(e.currentTarget.checked)}
                    />
                  </label>
                  <div className="ws-lighting-layer-actions">
                    <button
                      type="button"
                      className="ws-brush-pill"
                      onClick={() => ensureLightingLayerNow("highlight")}
                      title="Buat atau aktifkan Layer Pencahayaan (Screen)"
                    >
                      {pick("✦ Layer Cahaya", "✦ Light Layer")}
                    </button>
                    <button
                      type="button"
                      className="ws-brush-pill"
                      onClick={() => ensureLightingLayerNow("shadow")}
                      title="Buat atau aktifkan Layer Bayangan 3D (Multiply)"
                    >
                      {pick("◐ Layer Bayangan", "◐ Shadow Layer")}
                    </button>
                  </div>
                </div>

                <div className="ws-layout-group">
                  <div className="ws-autogrid-header">
                    <span>{pick("Warna Kuas / Cahaya", "Brush / Light Color")}</span>
                    <label className="ws-palette-custom-picker">
                      <input
                        type="color"
                        value={brushColor}
                        onChange={(e) => {
                          setBrushColor(e.currentTarget.value);
                          recordRecentColor(e.currentTarget.value);
                        }}
                      />
                      <span>{brushColor.toUpperCase()}</span>
                    </label>
                  </div>
                  <div className="ws-shadow-presets">
                    {["#000000", "#ef4444", "#facc15", "#22c55e", "#38bdf8", "#1a1a1a", "#ffffff"].map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        className={`ws-shadow-dot ${brushColor.toLowerCase() === hex ? "active" : ""}`}
                        style={{ background: hex }}
                        title={hex}
                        onClick={() => {
                          setBrushColor(hex);
                          recordRecentColor(hex);
                        }}
                      />
                    ))}
                  </div>
                </div>

                <div className="ws-layout-group">
                  <div className="ws-autogrid-header">
                    <span>{pick("Ukuran Kuas", "Brush Size")}</span>
                    <strong>{brushSize} mm</strong>
                  </div>
                  <input
                    type="range"
                    className="ws-autogrid-slider"
                    min={0.5}
                    max={20}
                    step={0.5}
                    value={brushSize}
                    onChange={(e) => setBrushSize(Number(e.currentTarget.value))}
                  />
                </div>

                {(brushLightingPreset !== "none" || brushMode === "shadow" || brushTexture === "glow" || brushTexture === "spray") && (
                  <div className="ws-layout-group">
                    <div className="ws-autogrid-header">
                      <span>{pick("Kelembutan / Radius Cahaya", "Softness / Glow Radius")}</span>
                      <strong>{brushBlur} mm</strong>
                    </div>
                    <input
                      type="range"
                      className="ws-autogrid-slider"
                      min={0.5}
                      max={10}
                      step={0.5}
                      value={brushBlur}
                      onChange={(e) => setBrushBlur(Number(e.currentTarget.value))}
                    />
                  </div>
                )}

                <div className="ws-layout-group">
                  <div className="ws-autogrid-header">
                    <span>{pick("Opasitas Kuas / Cahaya", "Brush / Light Opacity")}</span>
                    <strong>{Math.round(brushOpacity * 100)}%</strong>
                  </div>
                  <input
                    type="range"
                    className="ws-autogrid-slider"
                    min={10}
                    max={100}
                    step={5}
                    value={Math.round(brushOpacity * 100)}
                    onChange={(e) => setBrushOpacity(Number(e.currentTarget.value) / 100)}
                  />
                </div>

                </>
                ) : (
                <div className="ws-autogrid-box">
                  <div className="ws-autogrid-header">
                    <span>Model Titik (Ilusi Optik)</span>
                    <strong>{pointSize} mm</strong>
                  </div>
                  <div className="ws-point-shapes-grid">
                    {([
                      { id: "star4", label: "Bintang 4", glyph: "✦" },
                      { id: "circle", label: "Bulat", glyph: "●" },
                      { id: "diamond", label: "Diamond", glyph: "◆" },
                      { id: "plus", label: "Plus", glyph: "✚" },
                      { id: "square", label: "Kotak", glyph: "■" },
                    ] as const).map((shape) => (
                      <button
                        key={shape.id}
                        type="button"
                        className={`ws-point-shape-btn ${pointShape === shape.id ? "active" : ""}`}
                        onClick={() => {
                          setPointShape(shape.id);
                          setActiveTool("point");
                        }}
                        title={shape.label}
                      >
                        <span className="ws-point-glyph">{shape.glyph}</span>
                        <span>{shape.label}</span>
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    className="ws-autogrid-slider"
                    min={0.8}
                    max={10}
                    step={0.2}
                    value={pointSize}
                    onChange={(e) => setPointSize(Number(e.currentTarget.value))}
                  />
                </div>
                )}
              </div>
            </section>
          )}

          <div className={activeRightDrawer === "document" ? "ws-drawer-section-visible" : "ws-drawer-section-hidden"}>
          <section className="ws-property-section ws-collapsible">
            <details open>

            <summary><span>Document</span><span className="ws-collapse-icon" aria-hidden="true"><ChevronUp size={14} strokeWidth={2.5} /></span></summary>
              <div className="ws-collapsible-content">
            <div className="ws-property"><span>Nama</span><strong>{name}</strong></div>
            <div className="ws-property"><span>Ukuran</span><strong>{paperSize}</strong></div>
            <div className="ws-property"><span>Orientasi</span><strong>{orientation}</strong></div>
            <div className="ws-property"><span>Lebar</span><strong>{width} mm</strong></div>
            <div className="ws-property"><span>Tinggi</span><strong>{height} mm</strong></div>
          </div>
            </details>
          </section>

          </div>
          <div className={activeRightDrawer === "layout" ? "ws-drawer-section-visible" : "ws-drawer-section-hidden"}>
          <section className="ws-property-section ws-collapsible ws-layout-panel">
            <details open>
              <summary><span>Layout</span><span className="ws-collapse-icon" aria-hidden="true"><ChevronUp size={14} strokeWidth={2.5} /></span></summary>
              <div className="ws-collapsible-content ws-layout-body">
                <div className="ws-layout-group">
                  <span className="ws-layout-label">Meja Kerja Kanvas</span>
                  <div className="ws-layout-segmented">
                    <button
                      type="button"
                      className={canvasBackdrop === "dark" ? "active" : ""}
                      onClick={() => setAndSaveCanvasBackdrop("dark")}
                    >
                      Dark
                    </button>
                    <button
                      type="button"
                      className={canvasBackdrop === "light" ? "active" : ""}
                      onClick={() => setAndSaveCanvasBackdrop("light")}
                    >
                      Light
                    </button>
                  </div>
                </div>

                <div className="ws-layout-group">
                  <span className="ws-layout-label">Orientasi</span>
                  <div className="ws-layout-segmented">
                    <button
                      type="button"
                      className={orientation === "portrait" ? "active" : ""}
                      onClick={() => handleChangeOrientation("portrait")}
                    >
                      Portrait
                    </button>
                    <button
                      type="button"
                      className={orientation === "landscape" ? "active" : ""}
                      onClick={() => handleChangeOrientation("landscape")}
                    >
                      Landscape
                    </button>
                  </div>
                </div>

                <div className="ws-layout-group">
                  <span className="ws-layout-label">Ukuran Kertas</span>
                  <div className="ws-layout-segmented">
                    <button
                      type="button"
                      className={paperSize === "A4" ? "active" : ""}
                      onClick={() => handleChangePaperSize("A4")}
                    >
                      A4
                    </button>
                    <button
                      type="button"
                      className={paperSize === "A3" ? "active" : ""}
                      onClick={() => handleChangePaperSize("A3")}
                    >
                      A3
                    </button>
                  </div>
                </div>

                <div className="ws-layout-group">
                  <div className="ws-autogrid-header">
                    <span>Margin Komposisi</span>
                    <strong>{layoutMargin} mm</strong>
                  </div>
                  <input
                    type="range"
                    className="ws-autogrid-slider"
                    min={0}
                    max={50}
                    step={1}
                    value={layoutMargin}
                    onChange={(e) => setLayoutMargin(Number(e.currentTarget.value))}
                  />
                </div>

                <div className="ws-layout-group">
                  <div className="ws-autogrid-header">
                    <span>Live Mirror (Simetri Langsung)</span>
                    <strong>
                      {mirrorMode === "off" ? "Off"
                        : mirrorMode === "quad" ? "¼ Kuadran"
                        : mirrorMode === "radial8" ? "8× Mandala"
                        : mirrorMode === "horizontal" ? "½ H"
                        : mirrorMode === "vertical" ? "½ V"
                        : mirrorMode === "diag-main" ? "╲ Diagonal"
                        : mirrorMode === "diag-anti" ? "╱ Diagonal"
                        : mirrorMode === "diag-x" ? "✕ Silang X"
                        : mirrorMode === "repeat-h" ? "⇄ Geser H"
                        : mirrorMode === "repeat-v" ? "⇅ Geser V"
                        : mirrorMode === "repeat-quad" ? "⊞ Geser ¼"
                        : mirrorMode === "rot-2" ? "↻ Putar 2×"
                        : "↻ Putar 4×"}
                    </strong>
                  </div>
                  <div className="ws-mirror-grid">
                    {([
                      { id: "off", label: "Off" },
                      { id: "horizontal", label: "½ Kiri-Kanan" },
                      { id: "vertical", label: "½ Atas-Bawah" },
                      { id: "quad", label: "¼ Kuadran" },
                      { id: "diag-main", label: "╲ Diagonal" },
                      { id: "diag-anti", label: "╱ Diagonal" },
                      { id: "diag-x", label: "✕ Silang X" },
                      { id: "radial8", label: "⅛ Radial 8×" },
                      { id: "repeat-h", label: "⇄ Sama H" },
                      { id: "repeat-v", label: "⇅ Sama V" },
                      { id: "repeat-quad", label: "⊞ Sama ¼" },
                      { id: "rot-2", label: "↻ Putar 2×" },
                      { id: "rot-4", label: "↻ Putar 4×" },
                    ] as const).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`ws-autogrid-preset-btn ${mirrorMode === m.id ? "active" : ""}`}
                        onClick={() => setMirrorMode(m.id)}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="ws-autogrid-box" style={{ marginBottom: 8 }}>
                  <div className="ws-autogrid-header">
                    <span>Duplikasi Pola Proporsional</span>
                    <strong>{selectedObjects.length > 0 ? `${selectedObjects.length} terpilih` : "Pilih objek"}</strong>
                  </div>
                  <div className="ws-layout-segmented" style={{ marginBottom: 6 }}>
                    {([
                      { id: "grid", label: "Grid" },
                      { id: "step-scale", label: "Skala 3D" },
                      { id: "radial", label: "Putar" },
                    ] as const).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={propRepeatMode === m.id ? "active" : ""}
                        onClick={() => setPropRepeatMode(m.id)}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  {propRepeatMode === "grid" ? (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6, marginBottom: 6 }}>
                      <label className="ws-property ws-property-edit" style={{ flexDirection: "column", alignItems: "stretch", gap: 2 }}>
                        <span>Kolom</span>
                        <NumericInput min={1} max={20} integer value={propRepeatCols} onCommit={setPropRepeatCols} />
                      </label>
                      <label className="ws-property ws-property-edit" style={{ flexDirection: "column", alignItems: "stretch", gap: 2 }}>
                        <span>Baris</span>
                        <NumericInput min={1} max={20} integer value={propRepeatRows} onCommit={setPropRepeatRows} />
                      </label>
                      <label className="ws-property ws-property-edit" style={{ flexDirection: "column", alignItems: "stretch", gap: 2 }}>
                        <span>Jarak</span>
                        <NumericInput min={-50} max={100} value={propRepeatGap} onCommit={setPropRepeatGap} />
                      </label>
                    </div>
                  ) : propRepeatMode === "step-scale" ? (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 6 }}>
                      <label className="ws-property ws-property-edit" style={{ flexDirection: "column", alignItems: "stretch", gap: 2 }}>
                        <span>Jumlah ({propRepeatSteps}×)</span>
                        <NumericInput min={1} max={24} integer value={propRepeatSteps} onCommit={setPropRepeatSteps} />
                      </label>
                      <label className="ws-property ws-property-edit" style={{ flexDirection: "column", alignItems: "stretch", gap: 2 }}>
                        <span>Skala ({propRepeatScalePct}%)</span>
                        <NumericInput min={40} max={150} integer value={propRepeatScalePct} onCommit={setPropRepeatScalePct} />
                      </label>
                    </div>
                  ) : (
                    <label className="ws-property ws-property-edit" style={{ marginBottom: 6 }}>
                      <span>Jumlah Putar ({propRepeatSteps}×)</span>
                      <NumericInput min={2} max={36} integer value={propRepeatSteps} onCommit={setPropRepeatSteps} />
                    </label>
                  )}
                  <button
                    type="button"
                    className="ws-autogrid-btn"
                    disabled={selectedObjects.length === 0}
                    onClick={handleProportionalRepeat}
                  >
                    + Duplikasi Pola Terpilih
                  </button>
                </div>

                <div className="ws-layout-group">
                  <span className="ws-layout-label">Generator Pola &amp; Distorsi Op-Art</span>
                  <div className="ws-mirror-grid">
                    <button
                      type="button"
                      className="ws-autogrid-preset-btn"
                      title="Susun bentuk terpilih otomatis memenuhi kanvas sesuai Base Grid"
                      onClick={handleAutoTilePattern}
                    >
                      Auto Tile Grid
                    </button>
                    <button
                      type="button"
                      className="ws-autogrid-preset-btn"
                      title="Buat garis radial kipas dari pusat kanvas"
                      onClick={handleGenerateRadialFan}
                    >
                      Radial Kipas ({radialSpokes})
                    </button>
                    <button
                      type="button"
                      className="ws-autogrid-preset-btn"
                      title="Buka Menu Khusus Special Effects (Auto-Shading 3D & Deformasi Optik)"
                      onClick={() => setActiveRightDrawer("effects")}
                    >
                      ✨ Special Effects (3D &amp; Optik)
                    </button>
                  </div>
                  <div className="ws-autogrid-header" style={{ marginTop: 6 }}>
                    <span>Jumlah Garis Radial</span>
                    <strong>{radialSpokes}</strong>
                  </div>
                  <input
                    type="range"
                    className="ws-autogrid-slider"
                    min={8}
                    max={48}
                    step={4}
                    value={radialSpokes}
                    onChange={(e) => setRadialSpokes(Number(e.currentTarget.value))}
                  />
                </div>

                <div className="ws-layout-group">
                  <span className="ws-layout-label">{pick("AI & Generator Karya Otomatis", "AI & Auto Artwork Generator")}</span>
                  <div className="ws-autogrid-box">
                    <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                      <input
                        type="text"
                        value={genPrompt}
                        onChange={(e) => setGenPrompt(e.currentTarget.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void handleGenerateFromPrompt();
                        }}
                        placeholder="Contoh: wajik gradasi merah, ilusi bintang biru..."
                        style={{
                          flex: 1,
                          minWidth: 0,
                          padding: "7px 9px",
                          borderRadius: 8,
                          border: "1px solid rgba(255,255,255,0.14)",
                          background: "rgba(15,17,21,0.8)",
                          color: "#f8fafc",
                          fontSize: 12,
                        }}
                      />
                      <button
                        type="button"
                        className="ws-btn-small"
                        disabled={genBusy}
                        onClick={() => void handleGenerateFromPrompt()}
                        style={{ whiteSpace: "nowrap" }}
                      >
                        {genBusy ? "..." : "AI Buat"}
                      </button>
                    </div>

                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: 5,
                        marginBottom: 7,
                      }}
                    >
                      {GENERATOR_STYLES.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          className={`ws-btn-small ${genStyle === st.id ? "active" : ""}`}
                          title={st.desc}
                          onClick={() => setGenStyle(st.id)}
                          style={{
                            textAlign: "left",
                            padding: "6px 8px",
                            background:
                              genStyle === st.id ? "rgba(216, 243, 106, 0.18)" : undefined,
                            borderColor:
                              genStyle === st.id ? "rgba(216, 243, 106, 0.55)" : undefined,
                            color: genStyle === st.id ? "#e9f9a2" : undefined,
                          }}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap", marginBottom: 7 }}>
                      {GENERATOR_COLOR_PRESETS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => {
                            setGenColor(hex);
                            setGenMonochrome(hex === "#18181b");
                          }}
                          title={hex}
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: 999,
                            background: hex,
                            border:
                              !genMonochrome && genColor.toLowerCase() === hex
                                ? "2px solid #d8f36a"
                                : "1px solid rgba(255,255,255,0.25)",
                            cursor: "pointer",
                            padding: 0,
                          }}
                        />
                      ))}
                      <button
                        type="button"
                        className="ws-btn-small"
                        onClick={() => setGenMonochrome((v) => !v)}
                        style={{
                          padding: "3px 8px",
                          fontSize: 11,
                          background: genMonochrome ? "rgba(216,243,106,0.18)" : undefined,
                          color: genMonochrome ? "#e9f9a2" : undefined,
                        }}
                      >
                        Mono
                      </button>
                    </div>

                    <div className="ws-layout-segmented" style={{ marginBottom: 6 }}>
                      {([
                        { id: "low", label: "Ringkas" },
                        { id: "medium", label: "Sedang" },
                        { id: "high", label: "Padat" },
                      ] as const).map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          className={genDensity === d.id ? "active" : ""}
                          onClick={() => setGenDensity(d.id)}
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>

                    <label className="ws-property ws-property-toggle" style={{ marginBottom: 4 }}>
                      <span>Efek Shadow 3D</span>
                      <input
                        type="checkbox"
                        checked={genWithShadows}
                        onChange={(e) => setGenWithShadows(e.currentTarget.checked)}
                      />
                    </label>
                    <label className="ws-property ws-property-toggle" style={{ marginBottom: 7 }}>
                      <span>Ganti isi kanvas</span>
                      <input
                        type="checkbox"
                        checked={genReplaceCanvas}
                        onChange={(e) => setGenReplaceCanvas(e.currentTarget.checked)}
                      />
                    </label>

                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="ws-btn-small"
                        style={{
                          flex: 1,
                          background: "#d8f36a",
                          color: "#141712",
                          fontWeight: 700,
                          padding: "8px 10px",
                        }}
                        onClick={() =>
                          runArtworkGenerator(
                            {
                              style: genStyle,
                              baseColor: genColor,
                              monochrome: genMonochrome,
                              density: genDensity,
                              withShadows: genWithShadows,
                              seed: Date.now(),
                            },
                            "Karya Generator",
                          )
                        }
                      >
                        {pick("✨ Buat Karya", "✨ Generate Artwork")}
                      </button>
                      <button
                        type="button"
                        className="ws-btn-small"
                        style={{ padding: "8px 10px" }}
                        onClick={() => runArtworkGenerator(createRandomRecipe(), "Karya Acak")}
                      >
                        {pick("🎲 Acak", "🎲 Surprise Me")}
                      </button>
                    </div>

                    {genStatusMsg && (
                      <div style={{ marginTop: 6, fontSize: 11, color: "#a7f3d0" }}>
                        {genStatusMsg}
                      </div>
                    )}
                  </div>
                </div>

                <div className="ws-layout-group">
                  <span className="ws-layout-label">Preset Komposisi</span>
                  <div className="ws-layout-presets">
                    <button type="button" className="ws-layout-preset-card" onClick={() => applyCompositionPreset("grid2x2")}>
                      <span className="ws-preset-icon">⊞</span>
                      <span>2×2 Grid</span>
                    </button>
                    <button type="button" className="ws-layout-preset-card" onClick={() => applyCompositionPreset("grid3x3")}>
                      <span className="ws-preset-icon">▦</span>
                      <span>3×3 Grid</span>
                    </button>
                    <button type="button" className="ws-layout-preset-card" onClick={() => applyCompositionPreset("symmetry")}>
                      <span className="ws-preset-icon">⧖</span>
                      <span>Simetri</span>
                    </button>
                    <button type="button" className="ws-layout-preset-card" onClick={() => applyCompositionPreset("radial")}>
                      <span className="ws-preset-icon">◎</span>
                      <span>Radial</span>
                    </button>
                  </div>
                </div>

                <div className="ws-autogrid-box">
                  <div className="ws-autogrid-header">
                    <span>Gambar Background (Acuan Warna)</span>
                    <strong>{refImageUrl ? `${Math.round(refImageOpacity * 100)}%` : "Kosong"}</strong>
                  </div>
                  <input
                    ref={refImageInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg"
                    style={{ display: "none" }}
                    onChange={handleImportRefImage}
                  />
                  <button
                    type="button"
                    className="ws-autogrid-btn"
                    onClick={() => refImageInputRef.current?.click()}
                  >
                    {refImageUrl ? "Ganti Screenshot / Gambar" : "+ Upload Screenshot / Gambar"}
                  </button>
                  {refImageUrl && (
                    <>
                      <div className="ws-autogrid-meta">{refImageName}</div>
                      <div className="ws-autogrid-header" style={{ marginTop: 4 }}>
                        <span>Transparansi Acuan</span>
                        <strong>{Math.round(refImageOpacity * 100)}%</strong>
                      </div>
                      <input
                        type="range"
                        className="ws-autogrid-slider"
                        min={5}
                        max={100}
                        step={5}
                        value={Math.round(refImageOpacity * 100)}
                        onChange={(e) => setRefImageOpacity(Number(e.currentTarget.value) / 100)}
                      />
                      <div className="ws-autogrid-header" style={{ marginTop: 4 }}>
                        <span>Ukuran Background</span>
                        <strong>{Math.round(refImageScale * 100)}%</strong>
                      </div>
                      <input
                        type="range"
                        className="ws-autogrid-slider"
                        min={30}
                        max={250}
                        step={2}
                        value={Math.round(refImageScale * 100)}
                        onChange={(e) => setRefImageScale(Number(e.currentTarget.value) / 100)}
                      />
                      <div className="ws-autogrid-header" style={{ marginTop: 4 }}>
                        <span>Geser Posisi (X / Y)</span>
                        <strong>{refImageOffsetX} / {refImageOffsetY} mm</strong>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                        <input
                          type="range"
                          className="ws-autogrid-slider"
                          aria-label="Geser Horizontal Background"
                          min={-120}
                          max={120}
                          step={1}
                          value={refImageOffsetX}
                          onChange={(e) => setRefImageOffsetX(Number(e.currentTarget.value))}
                        />
                        <input
                          type="range"
                          className="ws-autogrid-slider"
                          aria-label="Geser Vertikal Background"
                          min={-120}
                          max={120}
                          step={1}
                          value={refImageOffsetY}
                          onChange={(e) => setRefImageOffsetY(Number(e.currentTarget.value))}
                        />
                      </div>
                      <div className="ws-layout-segmented" style={{ marginTop: 4 }}>
                        <button
                          type="button"
                          className={refImageFit === "contain" ? "active" : ""}
                          onClick={() => setRefImageFit("contain")}
                        >
                          Pas Kanvas
                        </button>
                        <button
                          type="button"
                          className={refImageFit === "cover" ? "active" : ""}
                          onClick={() => setRefImageFit("cover")}
                        >
                          Isi Penuh
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRefImageScale(1);
                            setRefImageOffsetX(0);
                            setRefImageOffsetY(0);
                            setRefImageFit("contain");
                          }}
                        >
                          Reset
                        </button>
                      </div>
                      <div className="ws-layout-segmented" style={{ marginTop: 4 }}>
                        <button
                          type="button"
                          className={refImageVisible ? "active" : ""}
                          onClick={() => setRefImageVisible((v) => !v)}
                        >
                          {refImageVisible ? "Tampil" : "Sembunyi"}
                        </button>
                        <button
                          type="button"
                          onClick={handleClearRefImage}
                        >
                          Hapus
                        </button>
                      </div>

                      <div className="ws-layout-group" style={{ marginTop: 8 }}>
                        <span className="ws-layout-label">AI Vision v2 (1:1 &amp; 4-Kuadran)</span>
                        <div className="ws-layout-segmented" style={{ marginBottom: 4 }}>
                          <button
                            type="button"
                            className={!aiIncludeColors ? "active" : ""}
                            onClick={() => setAiIncludeColors(false)}
                          >
                            Hanya Garis
                          </button>
                          <button
                            type="button"
                            className={aiIncludeColors ? "active" : ""}
                            onClick={() => setAiIncludeColors(true)}
                          >
                            + Warna Asli
                          </button>
                        </div>
                        <button
                          type="button"
                          className="ws-autogrid-btn"
                          style={{ background: "#8bbd45", color: "#111412", fontWeight: 700 }}
                          disabled={aiTraceBusy || tracingImage}
                          onClick={() => void handleAiVisionTrace()}
                        >
                          {aiTraceBusy ? "AI Membaca Pola..." : "✦ AI Baca Pola (Gemini Vision)"}
                        </button>
                        {aiTraceError && (
                          <div style={{ fontSize: 11, color: "#fca5a5", lineHeight: 1.4, marginTop: 4 }}>
                            {aiTraceError}
                          </div>
                        )}
                      </div>

                      <div className="ws-layout-group" style={{ marginTop: 8 }}>
                        <span className="ws-layout-label">Mode Offline (Tanpa AI)</span>
                        <div className="ws-layout-segmented">
                          <button
                            type="button"
                            className={traceMode === "contour" ? "active" : ""}
                            onClick={() => setTraceMode("contour")}
                          >
                            Kontur
                          </button>
                          <button
                            type="button"
                            className={traceMode === "grid-rect" ? "active" : ""}
                            onClick={() => setTraceMode("grid-rect")}
                          >
                            Grid
                          </button>
                          <button
                            type="button"
                            className={traceMode === "grid-dot" ? "active" : ""}
                            onClick={() => setTraceMode("grid-dot")}
                          >
                            Titik
                          </button>
                        </div>
                        <div className="ws-autogrid-header" style={{ marginTop: 4 }}>
                          <span>Detail Deteksi</span>
                          <strong>Level {traceSensitivity}</strong>
                        </div>
                        <input
                          type="range"
                          className="ws-autogrid-slider"
                          min={1}
                          max={5}
                          step={1}
                          value={traceSensitivity}
                          onChange={(e) => setTraceSensitivity(Number(e.currentTarget.value))}
                        />
                        <button
                          type="button"
                          className="ws-autogrid-btn"
                          disabled={tracingImage}
                          onClick={() => void handleTraceRefImageToVector()}
                        >
                          {tracingImage ? "Menganalisis Gambar..." : "Konversi ke Pola Dasar Vektor"}
                        </button>
                      </div>
                    </>
                  )}
                </div>

                <div className="ws-autogrid-meta" style={{ marginTop: 4 }}>
                  {pick("Simpan Poster / Bingkai Pameran & Video Timelapse kini tersedia di tombol", "Save Poster / Exhibition Frame & Timelapse Video are now in the")} <strong>{pick("Unduh ▾", "Download ▾")}</strong> {pick("di bilah atas.", "menu above.")}
                </div>

                <button
                  type="button"
                  className="ws-autogrid-toggle-stroke-btn"
                  onClick={() => setPanelCollapsed(true)}
                >
                  {pick("Masuk Focus Mode (Kanvas Penuh)", "Enter Focus Mode (Full Canvas)")}
                </button>
              </div>
            </details>
          </section>

          </div>
          <div className={activeRightDrawer === "document" ? "ws-drawer-section-visible" : "ws-drawer-section-hidden"}>
          <section className="ws-property-section ws-collapsible">
            <details open>

            <summary><span>Drawing Engine</span><span className="ws-collapse-icon" aria-hidden="true"><ChevronUp size={14} strokeWidth={2.5} /></span></summary>
              <div className="ws-collapsible-content">
            <div className="ws-property"><span>Base Grid</span><strong>{gridSpacing} {gridUnit}</strong></div>
            <div className="ws-property"><span>Line mode</span><strong>{snapEnabled ? "Octilinear (snap)" : "Free"}</strong></div>
            <div className="ws-property"><span>Objek</span><strong>{objects.length}</strong></div>
            <div className="ws-property"><span>Tool aktif</span><strong>{activeTool}</strong></div>
          </div>
            </details>
          </section>

          </div>
          <div className={activeRightDrawer === "grid" ? "ws-drawer-section-visible" : "ws-drawer-section-hidden"}>
          <section className="ws-property-section ws-collapsible">
            <details open>

            <summary><span>Grid</span><span className="ws-collapse-icon" aria-hidden="true"><ChevronUp size={14} strokeWidth={2.5} /></span></summary>
              <div className="ws-collapsible-content">
                <label className="ws-property ws-property-toggle">
                  <span>Tampilkan Grid</span>
                  <input
                    type="checkbox"
                    checked={showGrid}
                    onChange={(e) => setShowGrid(e.currentTarget.checked)}
                  />
                </label>
                <label className="ws-property ws-property-toggle">
                  <span>Snap to Grid</span>
                  <input
                    type="checkbox"
                    checked={snapEnabled}
                    onChange={(e) => setSnapEnabled(e.currentTarget.checked)}
                  />
                </label>
                <label className="ws-property ws-property-edit">
                  <span>Jarak Grid ({gridUnit})</span>
                  <NumericInput
                    min={0.5}
                    max={300}
                    value={gridSpacing}
                    onCommit={(v) => handleGridSpacingChange(String(v))}
                  />
                </label>
                <div className="ws-property">
                  <span>Satuan</span>
                  <select
                    value={gridUnit}
                    onChange={(e) => handleGridUnitChange(e.currentTarget.value as "mm" | "cm")}
                  >
                    <option value="mm">mm</option>
                    <option value="cm">cm</option>
                  </select>
                </div>

                <div className="ws-autogrid-box" style={{ marginBottom: 8 }}>
                  <label className="ws-property ws-property-toggle" style={{ marginBottom: showGridNumbers ? 6 : 0 }}>
                    <span>Angka &amp; Peta Grid (Panduan)</span>
                    <input
                      type="checkbox"
                      checked={showGridNumbers}
                      onChange={(e) => setShowGridNumbers(e.currentTarget.checked)}
                    />
                  </label>
                  {showGridNumbers && (
                    <>
                      <div className="ws-layout-segmented" style={{ marginBottom: 6 }}>
                        {([
                          { id: "symmetry", label: "1..0..1" },
                          { id: "sequential", label: "1,2,3" },
                          { id: "mm", label: "mm" },
                        ] as const).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            className={gridNumberMode === m.id ? "active" : ""}
                            onClick={() => setGridNumberMode(m.id)}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                      <div className="ws-layout-segmented" style={{ marginBottom: 6 }}>
                        {([
                          { id: "axes", label: "Tepi" },
                          { id: "diag-slash", label: "Diag /" },
                          { id: "diag-backslash", label: "Diag \\" },
                          { id: "pyramid", label: "Wajik" },
                        ] as const).map((ly) => (
                          <button
                            key={ly.id}
                            type="button"
                            className={gridNumberLayout === ly.id ? "active" : ""}
                            onClick={() => setGridNumberLayout(ly.id)}
                          >
                            {ly.label}
                          </button>
                        ))}
                      </div>
                      <label className="ws-property ws-property-edit" style={{ marginBottom: 2 }}>
                        <span>Opasitas ({Math.round(gridNumberOpacity * 100)}%)</span>
                        <input
                          type="range"
                          className="ws-autogrid-slider"
                          min={20}
                          max={90}
                          step={5}
                          value={Math.round(gridNumberOpacity * 100)}
                          onChange={(e) => setGridNumberOpacity(Number(e.currentTarget.value) / 100)}
                        />
                      </label>
                    </>
                  )}
                </div>

                <div className="ws-autogrid-box">
                  <div className="ws-autogrid-header">
                    <span>{pick("Preset Grid Siap Fill (1-Klik)", "1-Click Fill-Ready Presets")}</span>
                  </div>
                  <div className="ws-mirror-grid" style={{ marginBottom: 10 }}>
                    <button
                      type="button"
                      className="ws-autogrid-preset-btn"
                      disabled={!autoGridNewLayer && (!currentLayer || !currentLayer.visible || currentLayer.locked)}
                      onClick={() => applyStarterAutoGridPreset("square4x4")}
                    >
                      ⊞ Kotak 4×4
                    </button>
                    <button
                      type="button"
                      className="ws-autogrid-preset-btn"
                      disabled={!autoGridNewLayer && (!currentLayer || !currentLayer.visible || currentLayer.locked)}
                      onClick={() => applyStarterAutoGridPreset("square6x6")}
                    >
                      ▦ Kotak 6×6
                    </button>
                    <button
                      type="button"
                      className="ws-autogrid-preset-btn"
                      disabled={!autoGridNewLayer && (!currentLayer || !currentLayer.visible || currentLayer.locked)}
                      onClick={() => applyStarterAutoGridPreset("diagonal4x4")}
                    >
                      ◩ Diagonal 45°
                    </button>
                    <button
                      type="button"
                      className="ws-autogrid-preset-btn"
                      disabled={!autoGridNewLayer && (!currentLayer || !currentLayer.visible || currentLayer.locked)}
                      onClick={() => applyStarterAutoGridPreset("radial12")}
                    >
                      ✺ Radial 12
                    </button>
                  </div>

                  <div className="ws-autogrid-header">
                    <span>{pick("Auto Grid (Garis Nyata)", "Auto Grid (Vector Cells)")}</span>
                    <strong>{autoGridSize} mm</strong>
                  </div>

                  <div className="ws-layout-segmented" style={{ marginBottom: 6 }}>
                    {([
                      { id: "square", label: "Kotak" },
                      { id: "diagonal", label: "Diagonal" },
                      { id: "isometric", label: "Isometrik" },
                      { id: "radial", label: "Radial" },
                    ] as const).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={autoGridMode === m.id ? "active" : ""}
                        onClick={() => setAutoGridMode(m.id)}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {(gridStyle === "diagonal" || autoGridMode === "diagonal") && (
                    <div className="ws-diag-pattern-box" style={{ marginBottom: 6 }}>
                      <div className="ws-autogrid-header">
                        <span>{pick("Pola Garis Diagonal", "Diagonal Pattern")}</span>
                      </div>
                      <div className="ws-layout-segmented">
                        {DIAGONAL_PATTERN_MODES.map((dm) => (
                          <button
                            key={dm.id}
                            type="button"
                            className={diagonalPatternMode === dm.id ? "active" : ""}
                            onClick={() => {
                              setDiagonalPatternMode(dm.id);
                              setGridStyle("diagonal");
                              setShowGrid(true);
                            }}
                          >
                            {dm.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {autoGridMode === "radial" && (
                    <label className="ws-property ws-property-edit" style={{ marginBottom: 4 }}>
                      <span>Sektor Radial ({radialSpokes})</span>
                      <input
                        type="range"
                        className="ws-autogrid-slider"
                        min={6}
                        max={48}
                        step={2}
                        value={radialSpokes}
                        onChange={(e) => setRadialSpokes(Number(e.currentTarget.value))}
                      />
                    </label>
                  )}

                  <input
                    type="range"
                    className="ws-autogrid-slider"
                    min={5}
                    max={300}
                    step={1}
                    value={autoGridSize}
                    onChange={(e) => setAutoGridSize(Number(e.currentTarget.value))}
                  />

                  <div className="ws-autogrid-presets">
                    {autoGridPresets.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={`ws-autogrid-preset-btn ${autoGridSize === preset ? "active" : ""}`}
                        onClick={() => setAutoGridSize(preset)}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  <label className="ws-property ws-property-edit">
                    <span>{pick("Ukuran (5–300 mm)", "Cell Size (5–300 mm)")}</span>
                    <NumericInput
                      min={5}
                      max={300}
                      integer
                      value={autoGridSize}
                      onCommit={setAutoGridSize}
                    />
                  </label>

                  <label className="ws-property ws-property-edit">
                    <span>{pick("Margin Tepi (mm)", "Edge Margin (mm)")}</span>
                    <NumericInput
                      min={0}
                      max={Math.max(0, Math.floor(Math.min(width, height) / 2) - 1)}
                      integer
                      value={autoGridMargin}
                      onCommit={setAutoGridMargin}
                    />
                  </label>

                  <label className="ws-property ws-property-toggle">
                    <span>{pick("Buat di Layer Baru", "Create on New Layer")}</span>
                    <input
                      type="checkbox"
                      checked={autoGridNewLayer}
                      onChange={(e) => setAutoGridNewLayer(e.currentTarget.checked)}
                    />
                  </label>

                  <div className="ws-autogrid-meta">
                    Estimasi {autoGridEstimatedCols} × {autoGridEstimatedRows} kotak · tap langsung untuk pilih/warnai
                  </div>

                  <button
                    type="button"
                    className="ws-autogrid-btn"
                    disabled={!autoGridNewLayer && (!currentLayer || !currentLayer.visible || currentLayer.locked)}
                    onClick={generateAutoGrid}
                  >
                    + Buat Auto Grid {autoGridMode === "square" ? "Kotak" : autoGridMode === "diagonal" ? "Diagonal" : autoGridMode === "isometric" ? "Isometrik" : "Radial"} ({autoGridSize} mm)
                  </button>

                  {editableStrokeObjects.length > 0 && (
                    <button
                      type="button"
                      className="ws-autogrid-toggle-stroke-btn"
                      onClick={toggleAllOutlines}
                    >
                      {hasVisibleOutlines
                        ? pick("Sembunyikan Semua Garis", "Hide All Outlines")
                        : pick("Tampilkan Semua Garis", "Show All Outlines")}
                    </button>
                  )}
                </div>
          </div>
            </details>
          </section>

          </div>
          <div className={activeRightDrawer === "palette" ? "ws-drawer-section-visible" : "ws-drawer-section-hidden"}>
          <ColorPalettePanel
            activeFill={displayedFill}
            activeFillGradient={displayedFillGradient}
            activeStroke={displayedStroke}
            activeStrokeWidth={displayedStrokeWidth}
            activeOpacity={displayedOpacity}
            activeBlendMode={displayedBlendMode}
            canvasBackground={canvasBackground}
            selectedCount={selectedIds.length}
            disabled={selectedIds.length > 0 && getEditableSelectedIds().length === 0}
            recentColors={recentColors}
            lastSampledColor={lastSampledColor}
            onClearRecentColors={clearRecentColors}
            onApplyFill={applyFillColor}
            onApplyFillGradient={applyFillGradient}
            onApplyStroke={applyStrokeColor}
            onApplyStrokeWidth={applyStrokeWidthValue}
            onApplyOpacity={applyOpacityValue}
            onApplyBlendMode={applyBlendModeValue}
            onApplyBackground={(color) => {
              setCanvasBackground(color);
              recordRecentColor(color);
            }}
            eyedropperActive={activeTool === "eyedropper"}
            onToggleEyedropper={() =>
              setActiveTool((t) => (t === "eyedropper" ? "select" : "eyedropper"))
            }
          />

          </div>
          <div className={activeRightDrawer === "layers" ? "ws-drawer-section-visible" : "ws-drawer-section-hidden"}>
          <section className="ws-property-section ws-collapsible ws-layer-panel">
            <details open>
              <summary><span>Layers ({layers.length})</span><span className="ws-collapse-icon" aria-hidden="true"><ChevronUp size={14} strokeWidth={2.5} /></span></summary>
              <div className="ws-collapsible-content">
                <button className="ws-layer-add" onClick={addLayer}>{pick("＋ Tambah Layer", "＋ Add Layer")}</button>
                <div className="ws-layer-actions">
                  <button className="ws-layer-add" onClick={mergeLayerDown} title="Gabungkan Layer aktif ke Layer di bawahnya">Merge Down</button>
                  <button className="ws-layer-add" onClick={mergeAllVisibleLayers} title="Gabungkan semua Layer yang terlihat">Merge All Visible</button>
                </div>
                <button
                  type="button"
                  className="ws-layer-add"
                  style={{ marginTop: 4 }}
                  onClick={handleSmartGroupByColor}
                  title="Kelompokkan semua objek vektor secara otomatis ke layer berdasarkan warnanya"
                >
                  {pick("✦ Smart Grouping (Kelompokkan per Warna)", "✦ Smart Grouping (Group by Color)")}
                </button>
                <div className="ws-layer-list">
                  {[...layers].sort((a, b) => b.order - a.order).map((layer) => {
                    const count = objects.filter((object) => object.layerId === layer.id).length;
                    return (
                      <div
                      key={layer.id}
                      data-layer-id={layer.id}
                      className={`ws-layer-row ${activeLayerId === layer.id ? "active" : ""} ${draggedLayerId === layer.id ? "is-dragging" : ""} ${dragOverLayerId === layer.id && draggedLayerId !== layer.id ? "drop-target" : ""}`}
                    >
                        <button
                          type="button"
                          className="ws-layer-drag-handle"
                          title="Tahan dan geser untuk mengubah urutan Layer"
                          aria-label={`Geser ${layer.name}`}
                          onPointerDown={(event) => handleLayerDragStart(event, layer.id)}
                          onPointerMove={handleLayerDragMove}
                          onPointerUp={handleLayerDragEnd}
                          onPointerCancel={handleLayerDragCancel}
                        >
                          ⠿
                        </button>
                        <button
                          className="ws-layer-name"
                          onClick={() => {
                            setActiveLayerId(layer.id);
                            clearSelection();
                          }}
                          title="Pilih Layer aktif"
                        >
                          <strong>{layer.name}</strong>
                          <small>{count} {pick("objek", "objects")}</small>
                        </button>
                        <button title={layer.visible ? "Sembunyikan" : "Tampilkan"} onClick={() => toggleLayerVisibility(layer)}>
                          {layer.visible ? "◉" : "○"}
                        </button>
                        <button title={layer.locked ? "Buka kunci" : "Kunci"} onClick={() => toggleLayerLock(layer)}>
                          {layer.locked ? "🔒" : "🔓"}
                        </button>
                        <button title="Rename Layer" onClick={() => renameLayer(layer)}>✎</button>
                        <button title="Hapus Layer" onClick={() => deleteLayer(layer)}>×</button>
                        <select
                          className="ws-layer-blend-select"
                          title={`Blending mode untuk ${layer.name}`}
                          aria-label={`Blending mode ${layer.name}`}
                          value={resolveLayerBlendMode(layer.blendMode)}
                          onChange={(e) =>
                            updateLayerBlendMode(layer, e.currentTarget.value as BlendMode)
                          }
                        >
                          {ALL_BLEND_MODES.map((bm) => (
                            <option key={bm.id} value={bm.id}>
                              {bm.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
                <div className="ws-property">
                  <span>{pick("Layer aktif", "Active layer")}</span>
                  <strong>{currentLayer?.name ?? "Tidak ada"}</strong>
                </div>
              </div>
            </details>
          </section>

          </div>
          <div className={activeRightDrawer === "inspector" ? "ws-drawer-section-visible" : "ws-drawer-section-hidden"}>
          <section className="ws-property-section ws-collapsible">
            <details open>

            <summary><span>Selection Inspector</span><span className="ws-collapse-icon" aria-hidden="true"><ChevronUp size={14} strokeWidth={2.5} /></span></summary>
              <div className="ws-collapsible-content">

            {selectedObject ? (
              <>
                <div className="ws-property">
                  <span>{pick("Jenis", "Type")}</span>
                  <strong>{selectedObject.type}</strong>
                </div>
                {selectedIds.length > 1 && (
                  <div className="ws-property">
                    <span>{pick("Terpilih", "Selected")}</span>
                    <strong>{selectedIds.length} objek</strong>
                  </div>
                )}
                <label className="ws-property ws-property-edit">
                  <span>Layer</span>
                  <select
                    value={selectedObject.layerId ?? ""}
                    onChange={(event) => moveSelectedToLayer(event.target.value)}
                  >
                    {layers.filter((layer) => layer.visible && !layer.locked).map((layer) => (
                      <option key={layer.id} value={layer.id}>{layer.name}</option>
                    ))}
                  </select>
                </label>

                {selectedObject.type === "point" ? (
                  <>
                    <label className="ws-property ws-property-edit">
                      <span>X (mm)</span>
                      <input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.x} key={`px-${selectedObject.id}-${selectedObject.x}`} onBlur={(e) => updateSelectedGeometry("x", e.currentTarget.value)} />
                    </label>
                    <label className="ws-property ws-property-edit">
                      <span>Y (mm)</span>
                      <input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.y} key={`py-${selectedObject.id}-${selectedObject.y}`} onBlur={(e) => updateSelectedGeometry("y", e.currentTarget.value)} />
                    </label>
                  </>
                ) : selectedObject.type === "line" ? (
                  <>
                    <label className="ws-property ws-property-edit"><span>X1 (mm)</span><input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.x1} key={`lx1-${selectedObject.id}-${selectedObject.x1}`} onBlur={(e) => updateSelectedGeometry("x1", e.currentTarget.value)} /></label>
                    <label className="ws-property ws-property-edit"><span>Y1 (mm)</span><input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.y1} key={`ly1-${selectedObject.id}-${selectedObject.y1}`} onBlur={(e) => updateSelectedGeometry("y1", e.currentTarget.value)} /></label>
                    <label className="ws-property ws-property-edit"><span>X2 (mm)</span><input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.x2} key={`lx2-${selectedObject.id}-${selectedObject.x2}`} onBlur={(e) => updateSelectedGeometry("x2", e.currentTarget.value)} /></label>
                    <label className="ws-property ws-property-edit"><span>Y2 (mm)</span><input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.y2} key={`ly2-${selectedObject.id}-${selectedObject.y2}`} onBlur={(e) => updateSelectedGeometry("y2", e.currentTarget.value)} /></label>
                    <div className="ws-property"><span>Panjang</span><strong>{getLineLength(selectedObject).toFixed(2)} mm</strong></div>
                    <div className="ws-property"><span>Sudut</span><strong>{getLineAngle(selectedObject).toFixed(0)}°</strong></div>
                  </>
                ) : selectedObject.type === "rectangle" ? (
                  <>
                    <label className="ws-property ws-property-edit"><span>X (mm)</span><input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.x} key={`rx-${selectedObject.id}-${selectedObject.x}`} onBlur={(e) => updateSelectedGeometry("x", e.currentTarget.value)} /></label>
                    <label className="ws-property ws-property-edit"><span>Y (mm)</span><input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.y} key={`ry-${selectedObject.id}-${selectedObject.y}`} onBlur={(e) => updateSelectedGeometry("y", e.currentTarget.value)} /></label>
                    <label className="ws-property ws-property-edit">
                      <span>{pick("Lebar (mm)", "Width (mm)")}</span>
                      <NumericInput min={1} max={2000} value={selectedObject.width} onCommit={(v) => updateSelectedGeometry("width", String(v))} />
                    </label>
                    <label className="ws-property ws-property-edit">
                      <span>{pick("Tinggi (mm)", "Height (mm)")}</span>
                      <NumericInput min={1} max={2000} value={selectedObject.height} onCommit={(v) => updateSelectedGeometry("height", String(v))} />
                    </label>
                    <label className="ws-property ws-property-edit">
                      <span>Lebar (kotak · {gridSpacingMm}mm)</span>
                      <NumericInput
                        min={0.5}
                        max={200}
                        value={Number((selectedObject.width / Math.max(0.5, gridSpacingMm)).toFixed(2))}
                        onCommit={(cells) => updateSelectedGeometry("width", String(Number((cells * gridSpacingMm).toFixed(2))))}
                      />
                    </label>
                    <label className="ws-property ws-property-edit">
                      <span>Tinggi (kotak · {gridSpacingMm}mm)</span>
                      <NumericInput
                        min={0.5}
                        max={200}
                        value={Number((selectedObject.height / Math.max(0.5, gridSpacingMm)).toFixed(2))}
                        onCommit={(cells) => updateSelectedGeometry("height", String(Number((cells * gridSpacingMm).toFixed(2))))}
                      />
                    </label>
                    <div className="ws-autogrid-box" style={{ marginTop: 6 }}>
                      <div className="ws-autogrid-header">
                        <span>{pick("Skala Kotak (%)", "Box Scale (%)")}</span>
                      </div>
                      <div className="ws-layout-segmented" style={{ marginBottom: 6 }}>
                        {[50, 75, 125, 150, 200].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => applyRectangleScale(pct)}
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>
                      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <NumericInput
                          min={10}
                          max={500}
                          integer
                          value={rectScalePct}
                          onCommit={setRectScalePct}
                        />
                        <button
                          type="button"
                          className="ws-btn-small"
                          style={{ whiteSpace: "nowrap" }}
                          onClick={() => applyRectangleScale(rectScalePct)}
                        >
                          {pick("Terapkan %", "Apply %")}
                        </button>
                      </div>
                    </div>
                  </>
                ) : selectedObject.type === "circle" ? (
                  <>
                    <label className="ws-property ws-property-edit"><span>Pusat X (mm)</span><input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.cx} key={`cx-${selectedObject.id}-${selectedObject.cx}`} onBlur={(e) => updateSelectedGeometry("cx", e.currentTarget.value)} /></label>
                    <label className="ws-property ws-property-edit"><span>Pusat Y (mm)</span><input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.cy} key={`cy-${selectedObject.id}-${selectedObject.cy}`} onBlur={(e) => updateSelectedGeometry("cy", e.currentTarget.value)} /></label>
                    <label className="ws-property ws-property-edit"><span>Radius (mm)</span><input type="number" min={snapEnabled ? gridSpacingMm : POSITION_INTERVAL_MM} step={snapEnabled ? gridSpacingMm : POSITION_INTERVAL_MM} defaultValue={selectedObject.radius} key={`cr-${selectedObject.id}-${selectedObject.radius}`} onBlur={(e) => updateSelectedGeometry("radius", e.currentTarget.value)} /></label>
                    <div className="ws-property"><span>Diameter</span><strong>{selectedObject.radius * 2} mm</strong></div>
                  </>
                ) : selectedObject.type === "polygon" ? (
                  <>
                    <div className="ws-property">
                      <span>Jenis objek</span>
                      <strong>Polygon</strong>
                    </div>
                    <div className="ws-property">
                      <span>Jumlah vertex</span>
                      <strong>{selectedObject.points.length} titik</strong>
                    </div>
                    <p className="ws-empty-selection">
                      Pengeditan koordinat vertex akan tersedia pada tahap berikutnya.
                    </p>
                  </>
                ) : selectedObject.type === "text" ? (
                  <>
                    <button
                      type="button"
                      className="ws-autogrid-btn"
                      style={{ marginBottom: 8 }}
                      onClick={() =>
                        setTextModal({
                          mode: "edit",
                          id: selectedObject.id,
                          x: selectedObject.x,
                          y: selectedObject.y,
                          content: selectedObject.content,
                          fontSize: selectedObject.fontSize,
                          color: selectedObject.color,
                        })
                      }
                    >
                      ✏️ {pick("Ubah Teks", "Edit Text")}
                    </button>
                    <label className="ws-property ws-property-edit">
                      <span>Konten</span>
                      <textarea
                        className="ws-text-input"
                        defaultValue={selectedObject.content}
                        key={`tcontent-${selectedObject.id}-${selectedObject.content}`}
                        onBlur={(e) => updateSelectedText("content", e.currentTarget.value)}
                        rows={2}
                      />
                    </label>
                    <label className="ws-property ws-property-edit">
                      <span>Ukuran (mm)</span>
                      <input type="number" min={4} step={1} defaultValue={selectedObject.fontSize} key={`tfs-${selectedObject.id}-${selectedObject.fontSize}`} onBlur={(e) => updateSelectedText("fontSize", e.currentTarget.value)} />
                    </label>
                    <label className="ws-property ws-property-edit">
                      <span>Warna</span>
                      <input type="color" className="ws-color-input" defaultValue={selectedObject.color} key={`tcol-${selectedObject.id}-${selectedObject.color}`} onBlur={(e) => updateSelectedText("color", e.currentTarget.value)} />
                    </label>
                    <label className="ws-property ws-property-edit">
                      <span>X (mm)</span>
                      <input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.x} key={`tx-${selectedObject.id}-${selectedObject.x}`} onBlur={(e) => updateSelectedGeometry("x", e.currentTarget.value)} />
                    </label>
                    <label className="ws-property ws-property-edit">
                      <span>Y (mm)</span>
                      <input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.y} key={`ty-${selectedObject.id}-${selectedObject.y}`} onBlur={(e) => updateSelectedGeometry("y", e.currentTarget.value)} />
                    </label>
                  </>
                ) : selectedObject.type === "arc" ? (
                  <>
                    <div className="ws-property">
                      <span>Jenis objek</span>
                      <strong>{pick("Kurva / Arc", "Curve / Arc")}</strong>
                    </div>
                    <div className="ws-layout-group" style={{ marginTop: 6, marginBottom: 8 }}>
                      <div className="ws-autogrid-header">
                        <span>{pick("Kelengkungan Kurva", "Curve Bulge")}</span>
                        <strong>{getArcBulgeMm(selectedObject)} mm</strong>
                      </div>
                      <input
                        type="range"
                        className="ws-autogrid-slider"
                        min={-Math.max(40, Math.round(Math.hypot(selectedObject.x2 - selectedObject.x1, selectedObject.y2 - selectedObject.y1)))}
                        max={Math.max(40, Math.round(Math.hypot(selectedObject.x2 - selectedObject.x1, selectedObject.y2 - selectedObject.y1)))}
                        step={0.5}
                        value={getArcBulgeMm(selectedObject)}
                        onChange={(e) => applyArcBulgeMm(Number(e.currentTarget.value))}
                      />
                      <div className="ws-lighting-layer-actions" style={{ marginTop: 6 }}>
                        <button
                          type="button"
                          className="ws-brush-pill"
                          onClick={() => applyArcBulgeMm(-getArcBulgeMm(selectedObject), "Arah kurva dibalik")}
                        >
                          {pick("⇄ Balik Arah", "⇄ Flip Curve")}
                        </button>
                        <button
                          type="button"
                          className="ws-brush-pill"
                          onClick={() => {
                            const chord = Math.hypot(selectedObject.x2 - selectedObject.x1, selectedObject.y2 - selectedObject.y1);
                            const sign = getArcBulgeMm(selectedObject) >= 0 ? 1 : -1;
                            applyArcBulgeMm(sign * Math.max(1, Math.round((chord / 2) * 10) / 10), "Kurva setengah lingkaran");
                          }}
                        >
                          {pick("⌒ 1/2 Lingkaran", "⌒ Half Circle")}
                        </button>
                      </div>
                      <span className="ws-layout-label" style={{ marginTop: 6, opacity: 0.78, fontWeight: 400 }}>
                        {pick(
                          "Atau seret langsung titik kuning/putih di kanvas dengan alat Pilih.",
                          "Or drag the yellow/white control points directly on canvas with Select.",
                        )}
                      </span>
                    </div>
                    <label className="ws-property ws-property-edit"><span>X1 (mm)</span><input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.x1} key={`ax1-${selectedObject.id}-${selectedObject.x1}`} onBlur={(e) => updateSelectedArc("x1", e.currentTarget.value)} /></label>
                    <label className="ws-property ws-property-edit"><span>Y1 (mm)</span><input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.y1} key={`ay1-${selectedObject.id}-${selectedObject.y1}`} onBlur={(e) => updateSelectedArc("y1", e.currentTarget.value)} /></label>
                    <label className="ws-property ws-property-edit"><span>Xm (mm)</span><input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.xm} key={`axm-${selectedObject.id}-${selectedObject.xm}`} onBlur={(e) => updateSelectedArc("xm", e.currentTarget.value)} /></label>
                    <label className="ws-property ws-property-edit"><span>Ym (mm)</span><input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.ym} key={`aym-${selectedObject.id}-${selectedObject.ym}`} onBlur={(e) => updateSelectedArc("ym", e.currentTarget.value)} /></label>
                    <label className="ws-property ws-property-edit"><span>X2 (mm)</span><input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.x2} key={`ax2-${selectedObject.id}-${selectedObject.x2}`} onBlur={(e) => updateSelectedArc("x2", e.currentTarget.value)} /></label>
                    <label className="ws-property ws-property-edit"><span>Y2 (mm)</span><input type="number" step={POSITION_INTERVAL_MM} defaultValue={selectedObject.y2} key={`ay2-${selectedObject.id}-${selectedObject.y2}`} onBlur={(e) => updateSelectedArc("y2", e.currentTarget.value)} /></label>
                  </>
                ) : (
                  <>
                    <div className="ws-property">
                      <span>Jenis objek</span>
                      <strong>{selectedObject.blur && selectedObject.blur > 0 ? "Shadow 3D" : "Brush"}</strong>
                    </div>
                    <div className="ws-property">
                      <span>Titik jalur</span>
                      <strong>{selectedObject.points.length}</strong>
                    </div>
                    <div className="ws-property">
                      <span>Tebal</span>
                      <strong>{selectedObject.strokeWidth} mm</strong>
                    </div>
                    <div className="ws-property">
                      <span>Blur</span>
                      <strong>{selectedObject.blur ?? 0} mm</strong>
                    </div>
                  </>
                )}

                <div className="ws-property ws-property-edit">
                  <span>Rotasi (°)</span>
                  <input
                    type="number"
                    step="0.1"
                    defaultValue={getRotation(selectedObject)}
                    key={`rot-${selectedObject.id}-${getRotation(selectedObject)}`}
                    onBlur={(e) => updateSelectedRotation(e.currentTarget.value)}
                  />
                </div>
                <div className="ws-selection-actions">
                  <button onClick={() => adjustSelectedRotation(-15)}>−15°</button>
                  <button onClick={() => adjustSelectedRotation(-1)}>−1°</button>
                  <button onClick={() => adjustSelectedRotation(1)}>+1°</button>
                  <button onClick={() => adjustSelectedRotation(15)}>+15°</button>
                </div>
                <div className="ws-property ws-property-edit">
                  <span>Snap 15°</span>
                  <input
                    type="checkbox"
                    className="ws-snap-input"
                    checked={rotationSnap}
                    onChange={(event) => setRotationSnap(event.target.checked)}
                  />
                </div>
                <div className="ws-property">
                  <span>Reset</span>
                  <button className="ws-rotation-reset" onClick={resetSelectedRotation}>
                    0°
                  </button>
                </div>

                <div className="ws-autogrid-box">
                  <div className="ws-autogrid-header">
                    <span>Duplikasi Berpola (Irama)</span>
                    <strong>{repeatCount}×</strong>
                  </div>
                  <input
                    type="range"
                    className="ws-autogrid-slider"
                    min={3}
                    max={20}
                    step={1}
                    value={repeatCount}
                    onChange={(e) => setRepeatCount(Number(e.currentTarget.value))}
                  />
                  <div className="ws-repeat-grid">
                    <button
                      type="button"
                      className="ws-autogrid-preset-btn"
                      disabled={selectedLayer?.locked}
                      onClick={() => handlePatternRepeat("radial")}
                    >
                      Radial
                    </button>
                    <button
                      type="button"
                      className="ws-autogrid-preset-btn"
                      disabled={selectedLayer?.locked}
                      onClick={() => handlePatternRepeat("linear")}
                    >
                      Gradasi
                    </button>
                    <button
                      type="button"
                      className="ws-autogrid-preset-btn"
                      disabled={selectedLayer?.locked}
                      onClick={() => handlePatternRepeat("spin")}
                    >
                      Putar
                    </button>
                  </div>
                </div>

                <div className="ws-selection-actions">
                  <button onClick={duplicateSelected}>
                    <Copy size={15} /> Duplicate
                  </button>
                  <button onClick={deleteSelected} className="ws-delete-button">
                    <Trash2 size={15} /> Delete
                  </button>
                </div>
              </>
            ) : (
              <p className="ws-empty-selection">
                {activeTool === "select"
                  ? "Klik titik atau garis untuk memilih objek."
                  : activeTool === "point"
                    ? "Klik kertas untuk menambahkan titik pada grid."
                    : activeTool === "line"
                      ? "Tarik garis mengikuti delapan arah Octilinear."
                      : activeTool === "rectangle"
                        ? "Tarik dari sudut pertama ke sudut berlawanan."
                        : activeTool === "circle"
                          ? "Mulai dari pusat lingkaran, lalu tarik untuk menentukan radius."
                          : activeTool === "arc"
                            ? "Klik tiga titik: awal, akhir, lalu titik kelengkungan."
                          : activeTool === "text"
                            ? "Klik kertas untuk menambahkan teks, lalu edit isi/ukuran/warna di panel."
                          : "Pilih objek untuk melihat propertinya."}
              </p>
            )}
          </div>
            </details>
          </section>

          {showHistory && (
            <section className="ws-property-section ws-history-panel ws-collapsible">
            <details open>

              <summary><span>History · {history.length} aksi</span><span className="ws-collapse-icon" aria-hidden="true"><ChevronUp size={14} strokeWidth={2.5} /></span></summary>
              <div className="ws-collapsible-content">

              <div className="ws-history-buttons">
                <button onClick={undo} disabled={!canUndo}>
                  <Undo2 size={14} /> Undo
                </button>
                <button onClick={redo} disabled={!canRedo}>
                  <Redo2 size={14} /> Redo
                </button>
              </div>

              <div className="ws-history-list">
                {history.map((entry, index) => (
                  <button
                    key={entry.id}
                    className={`ws-history-entry ${index === historyIndex ? "current" : ""}`}
                    onClick={() => {
                      setHistoryIndex(index);
                      setObjects(cloneObjects(entry.objects));
                      clearSelection();
                      cancelInteraction();
                    }}
                    title={`Kembali ke: ${entry.label}`}
                  >
                    <span className="ws-history-marker">
                      {index === historyIndex ? "●" : "○"}
                    </span>
                    <span className="ws-history-label">{entry.label}</span>
                    <span className="ws-history-time">{entry.time}</span>
                  </button>
                ))}
              </div>

              <div className="ws-checkpoint-heading">
                <Lock size={15} />
                <strong>Checkpoints</strong>
                <span>{checkpoints.length}</span>
              </div>

              {checkpoints.length === 0 ? (
                <p className="ws-empty-selection">
                  Belum ada checkpoint. Tekan ikon gembok untuk menyimpan kondisi desain.
                </p>
              ) : (
                <div className="ws-checkpoint-list">
                  {checkpoints.map((checkpoint) => (
                    <div className="ws-checkpoint-item" key={checkpoint.id}>
                      <div className="ws-checkpoint-info">
                        <LockKeyhole size={15} />
                        <div>
                          <strong>{checkpoint.name}</strong>
                          <span>{checkpoint.objects.length} objek</span>
                        </div>
                      </div>
                      <button
                        onClick={() => restoreCheckpoint(checkpoint)}
                        title={`Restore ${checkpoint.name}`}
                      >
                        <RotateCcw size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <button className="ws-create-checkpoint" onClick={createCheckpoint}>
                <LockKeyhole size={15} />
                Buat Checkpoint
              </button>
            </div>
            </details>
          </section>
          )}
          </div>
        </aside>
      </section>

      {textModal && createPortal(
        <div
          className="ws-longpress-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setTextModal(null)}
        >
          <div
            className="ws-longpress-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <strong style={{ fontSize: 14 }}>
                {textModal.mode === "create" ? pick("Tambah Teks", "Add Text") : pick("Ubah Teks", "Edit Text")}
              </strong>
              <span style={{ fontSize: 11, opacity: 0.7 }}>
                {Math.round(textModal.x)} × {Math.round(textModal.y)} mm
              </span>
            </div>
            <textarea
              autoFocus
              rows={3}
              value={textModal.content}
              placeholder={pick("Ketik teks di sini...", "Type your text here...")}
              onChange={(e) => {
                const val = e.currentTarget.value;
                setTextModal((prev) => (prev ? { ...prev, content: val } : prev));
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setTextModal(null);
                } else if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  saveTextModal();
                }
              }}
              style={{
                width: "100%",
                padding: "10px 12px",
                borderRadius: 10,
                border: "1px solid rgba(148,163,184,0.35)",
                background: "rgba(15,23,42,0.35)",
                color: "inherit",
                fontSize: 14,
                marginBottom: 10,
                resize: "vertical",
                boxSizing: "border-box",
              }}
            />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11 }}>
                <span>{pick("Ukuran (mm)", "Size (mm)")}</span>
                <input
                  type="number"
                  min={4}
                  max={200}
                  value={textModal.fontSize}
                  onChange={(e) => {
                    const val = Number(e.currentTarget.value);
                    setTextModal((prev) => (prev ? { ...prev, fontSize: val } : prev));
                  }}
                  style={{
                    padding: "6px 8px",
                    borderRadius: 8,
                    border: "1px solid rgba(148,163,184,0.35)",
                    background: "rgba(15,23,42,0.35)",
                    color: "inherit",
                  }}
                />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11 }}>
                <span>{pick("Warna", "Color")}</span>
                <input
                  type="color"
                  value={textModal.color}
                  onChange={(e) => {
                    const val = e.currentTarget.value;
                    setTextModal((prev) => (prev ? { ...prev, color: val } : prev));
                  }}
                  style={{ width: "100%", height: 32, borderRadius: 8, border: "none", background: "transparent", cursor: "pointer" }}
                />
              </label>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                className="ws-brush-pill"
                onClick={() => setTextModal(null)}
              >
                {pick("Batal", "Cancel")}
              </button>
              <button
                type="button"
                className="ws-autogrid-btn"
                style={{ width: "auto", padding: "8px 16px", marginTop: 0 }}
                onClick={saveTextModal}
              >
                {pick("Simpan Teks", "Save Text")}
              </button>
            </div>
          </div>
        </div>,
        window.document.body,
      )}

      {longPressHelp && createPortal(
        <div
          className="ws-longpress-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={pick(longPressHelp.node.labelId, longPressHelp.node.labelEn)}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget && Date.now() - longPressOpenedAtRef.current >= 250) {
              setLongPressHelp(null);
            }
          }}
        >
          <div
            className="ws-longpress-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ws-longpress-header">
              <div className="ws-longpress-title-wrap">
                <span className="ws-longpress-badge">
                  {longPressHelp.kind === "menu" ? "MENU" : "TOOL"}
                </span>
                <h3>{pick(longPressHelp.node.labelId, longPressHelp.node.labelEn)}</h3>
              </div>
              <button
                type="button"
                className="ws-longpress-close"
                aria-label={pick("Tutup informasi", "Close info")}
                onClick={() => setLongPressHelp(null)}
              >
                <X size={16} />
              </button>
            </div>

            <p className="ws-longpress-desc">
              {pick(longPressHelp.node.descId, longPressHelp.node.descEn)}
            </p>

            {longPressHelp.node.subs.length > 0 && (
              <div className="ws-longpress-subs">
                <div className="ws-longpress-sub-chips">
                  {longPressHelp.node.subs.map((sub) => {
                    const isSubActive = longPressHelp.activeSubId === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        className={`ws-longpress-chip ${isSubActive ? "active" : ""}`}
                        onClick={() =>
                          setLongPressHelp((prev) =>
                            prev ? { ...prev, activeSubId: sub.id } : null,
                          )
                        }
                      >
                        {pick(sub.labelId, sub.labelEn)}
                      </button>
                    );
                  })}
                </div>
                {(() => {
                  const activeSub =
                    longPressHelp.node.subs.find(
                      (s) => s.id === longPressHelp.activeSubId,
                    ) ?? longPressHelp.node.subs[0];
                  if (!activeSub) return null;
                  return (
                    <div className="ws-longpress-subdetail">
                      <strong>{pick(activeSub.labelId, activeSub.labelEn)}</strong>
                      <p>{pick(activeSub.descId, activeSub.descEn)}</p>
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="ws-longpress-footer">
              <button
                type="button"
                className="ws-longpress-action"
                onClick={() => {
                  if (longPressHelp.kind === "tools") {
                    handleToolChange(longPressHelp.node.id as Tool);
                  } else {
                    const drawerMap: Record<string, RightDrawerTab> = {
                      layout: "layout",
                      grid: "grid",
                      palette: "palette",
                      "brush-menu": "brush",
                      effects: "effects",
                      layers: "layers",
                      object: "inspector",
                      info: "document",
                    };
                    const targetDrawer = drawerMap[longPressHelp.node.id];
                    if (targetDrawer) {
                      setActiveRightDrawer(targetDrawer);
                    }
                  }
                  setLongPressHelp(null);
                }}
              >
                {longPressHelp.kind === "tools"
                  ? pick("Pakai Alat Ini", "Use This Tool")
                  : pick("Buka Menu Ini", "Open This Menu")}
              </button>
              <button
                type="button"
                className="ws-longpress-dismiss"
                onClick={() => setLongPressHelp(null)}
              >
                {pick("Tutup", "Close")}
              </button>
            </div>
          </div>
        </div>,
        window.document.body,
      )}

      {showShortcutsModal && createPortal(
        <div
          className="ws-longpress-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={pick("Pintasan Keyboard", "Keyboard Shortcuts")}
          onClick={() => setShowShortcutsModal(false)}
        >
          <div
            className="ws-longpress-card"
            style={{ maxWidth: 520, width: "min(92vw, 520px)", maxHeight: "84vh", overflowY: "auto" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ws-longpress-header" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <strong style={{ fontSize: 15 }}>{pick("Pintasan Keyboard (PC)", "Keyboard Shortcuts (PC)")}</strong>
              <button
                type="button"
                className="ws-brush-pill"
                style={{ padding: "4px 10px" }}
                onClick={() => setShowShortcutsModal(false)}
                aria-label={pick("Tutup", "Close")}
              >
                ×
              </button>
            </div>
            <div style={{ display: "grid", gap: 14, fontSize: 12 }}>
              <div>
                <div style={{ fontWeight: 700, marginBottom: 6, opacity: 0.75 }}>{pick("Alat Gambar (Tools)", "Drawing Tools")}</div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px 14px" }}>
                  {[
                    ["V", "Select"],
                    ["H / Space", pick("Hand / Pan sementara", "Hand / Hold Space to pan")],
                    ["D", "Point"],
                    ["L", "Line"],
                    ["R", "Rectangle"],
                    ["O", "Circle"],
                    ["A", "Arc"],
                    ["P", "Polygon"],
                    ["B", "Brush"],
                    ["T", "Text"],
                    ["G", "Fill"],
                    ["I", "Eyedropper"],
                    ["E", "Eraser"],
                  ].map(([k, desc]) => (
                    <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "4px 0", borderBottom: "1px solid rgba(148,163,184,0.14)" }}>
                      <span style={{ opacity: 0.85 }}>{desc}</span>
                      <kbd style={{ fontFamily: "monospace", fontWeight: 700, padding: "1px 6px", borderRadius: 5, background: "rgba(148,163,184,0.18)" }}>{k}</kbd>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div style={{ fontWeight: 700, marginBottom: 6, opacity: 0.75 }}>{pick("Edit & Kanvas", "Edit & Canvas")}</div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px 14px" }}>
                  {[
                    ["Ctrl/Cmd + Z", "Undo"],
                    ["Ctrl/Cmd + Shift + Z / Y", "Redo"],
                    ["Ctrl/Cmd + D", pick("Duplikat objek", "Duplicate")],
                    ["Del / Backspace", pick("Hapus objek", "Delete")],
                    ["← ↑ → ↓", pick("Geser 1 mm", "Nudge 1 mm")],
                    ["Shift + ← ↑ → ↓", pick("Geser 5 mm", "Nudge 5 mm")],
                    ["Esc", pick("Batal / Lepas seleksi", "Cancel / Deselect")],
                  ].map(([k, desc]) => (
                    <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "4px 0", borderBottom: "1px solid rgba(148,163,184,0.14)" }}>
                      <span style={{ opacity: 0.85 }}>{desc}</span>
                      <kbd style={{ fontFamily: "monospace", fontWeight: 700, padding: "1px 6px", borderRadius: 5, background: "rgba(148,163,184,0.18)", whiteSpace: "nowrap" }}>{k}</kbd>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div style={{ fontWeight: 700, marginBottom: 6, opacity: 0.75 }}>{pick("Zoom & Bantuan", "Zoom & Help")}</div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px 14px" }}>
                  {[
                    ["+ / Ctrl + =", "Zoom In"],
                    ["- / Ctrl + -", "Zoom Out"],
                    ["Ctrl/Cmd + 0", pick("Reset Zoom (Fit)", "Reset Zoom (Fit)")],
                    ["?", pick("Buka/tutup bantuan ini", "Toggle this modal")],
                  ].map(([k, desc]) => (
                    <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "4px 0", borderBottom: "1px solid rgba(148,163,184,0.14)" }}>
                      <span style={{ opacity: 0.85 }}>{desc}</span>
                      <kbd style={{ fontFamily: "monospace", fontWeight: 700, padding: "1px 6px", borderRadius: 5, background: "rgba(148,163,184,0.18)", whiteSpace: "nowrap" }}>{k}</kbd>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>,
        window.document.body,
      )}
    </main>
  );
}
function getArcGeometry(
  start: Coordinate,
  middle: Coordinate,
  end: Coordinate,
) {
  const determinant =
    2 * (
      start.x * (middle.y - end.y) +
      middle.x * (end.y - start.y) +
      end.x * (start.y - middle.y)
    );

  if (Math.abs(determinant) < 0.000001) return null;

  const a =
    start.x * start.x + start.y * start.y;
  const b =
    middle.x * middle.x + middle.y * middle.y;
  const c =
    end.x * end.x + end.y * end.y;

  const cx =
    (a * (middle.y - end.y) +
      b * (end.y - start.y) +
      c * (start.y - middle.y)) / determinant;

  const cy =
    (a * (end.x - middle.x) +
      b * (start.x - end.x) +
      c * (middle.x - start.x)) / determinant;

  const radius = Math.hypot(start.x - cx, start.y - cy);
  const startAngle = Math.atan2(start.y - cy, start.x - cx);
  const middleAngle = Math.atan2(middle.y - cy, middle.x - cx);
  const endAngle = Math.atan2(end.y - cy, end.x - cx);

  const positive = (angle: number) =>
    (angle + Math.PI * 2) % (Math.PI * 2);

  const middleOffset = positive(middleAngle - startAngle);
  const endOffset = positive(endAngle - startAngle);
  const sweep = middleOffset <= endOffset ? 1 : 0;

  return {
    cx,
    cy,
    radius,
    startAngle,
    endAngle,
    sweep,
  };
}

function getArcPath(
  start: Coordinate,
  middle: Coordinate,
  end: Coordinate,
) {
  const geometry = getArcGeometry(start, middle, end);
  if (!geometry) return null;

  const largeArc =
    geometry.sweep === 1
      ? positiveAngle(geometry.endAngle - geometry.startAngle) > Math.PI
      : positiveAngle(geometry.startAngle - geometry.endAngle) > Math.PI;

  return `M ${start.x} ${start.y} A ${geometry.radius} ${geometry.radius} 0 ${largeArc ? 1 : 0} ${geometry.sweep} ${end.x} ${end.y}`;
}

function positiveAngle(angle: number) {
  return (angle + Math.PI * 2) % (Math.PI * 2);
}

function distanceToArc(
  point: Coordinate,
  start: Coordinate,
  middle: Coordinate,
  end: Coordinate,
) {
  const geometry = getArcGeometry(start, middle, end);
  if (!geometry) return Infinity;

  const pointAngle = Math.atan2(
    point.y - geometry.cy,
    point.x - geometry.cx,
  );

  const totalAngle =
    geometry.sweep === 1
      ? positiveAngle(geometry.endAngle - geometry.startAngle)
      : positiveAngle(geometry.startAngle - geometry.endAngle);

  const pointOffset =
    geometry.sweep === 1
      ? positiveAngle(pointAngle - geometry.startAngle)
      : positiveAngle(geometry.startAngle - pointAngle);

  const distance = Math.hypot(
    point.x - geometry.cx,
    point.y - geometry.cy,
  );

  if (pointOffset <= totalAngle) {
    return Math.abs(distance - geometry.radius);
  }

  return Math.min(
    Math.hypot(point.x - start.x, point.y - start.y),
    Math.hypot(point.x - end.x, point.y - end.y),
  );
}
