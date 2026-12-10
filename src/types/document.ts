export type PaperSize = "A4" | "A3" | "CUSTOM";
export type Orientation = "portrait" | "landscape";
export type MeasurementUnit = "mm";
export type PointShape = "circle" | "star4" | "diamond" | "plus" | "square";
export type BrushTexture = "smooth" | "charcoal" | "spray" | "ink" | "glow" | "invert";
export type BrushLightingPreset = "none" | "highlight" | "shadow" | "rim";
export type BlendMode =
  | "normal"
  | "multiply"
  | "screen"
  | "overlay"
  | "difference"
  | "exclusion";

export type GradientDirection =
  | "linear-h"
  | "linear-left"
  | "linear-v"
  | "linear-up"
  | "diag-45"
  | "diag-135"
  | "diag-nw"
  | "diag-sw"
  | "radial";

export interface GradientStop {
  offset: number; // 0..100
  color: string;
  opacity?: number; // 0..1 (opsional, untuk overlay pencahayaan non-destruktif)
}

export interface GradientFill {
  direction: GradientDirection;
  stops: GradientStop[]; // 2..4 titik warna
}

export type PaperTextureMode =
  | "none"
  | "sketch"
  | "watercolor"
  | "linen"
  | "spiral"
  | "taped"
  | "drafting";

export interface DocumentSettings {
  name: string;
  paperSize: PaperSize;
  orientation: Orientation;
  width: number;
  height: number;
  unit: MeasurementUnit;
  background: string;
  createdAt: string;
  updatedAt: string;
  // --- Stage 3.2: Grid System (optional; default diinterpretasikan saat load) ---
  gridSpacing?: number; // dalam mm
  gridUnit?: "mm" | "cm";
  snapEnabled?: boolean; // Snap to Grid ON/OFF
  paperTexture?: PaperTextureMode;
  paperTextureOpacity?: number;
}

export interface DocumentLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  order: number;
  blendMode?: BlendMode;
}

export interface ObjectStyle {
  fill?: string;
  fillGradient?: GradientFill | null;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  blendMode?: BlendMode;
}

export interface PointObject extends ObjectStyle {
  id: string;
  type: "point";
  layerId?: string;
  x: number;
  y: number;
  size?: number;
  shape?: PointShape;
  rotation?: number;
  pivotX?: number;
  pivotY?: number;
}

export interface LineObject extends ObjectStyle {
  id: string;
  type: "line";
  layerId?: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isHatch?: boolean;
  rotation?: number;
  pivotX?: number;
  pivotY?: number;
}

export interface RectangleObject extends ObjectStyle {
  id: string;
  type: "rectangle";
  layerId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  pivotX?: number;
  pivotY?: number;
}

export interface CircleObject extends ObjectStyle {
  id: string;
  type: "circle";
  layerId?: string;
  cx: number;
  cy: number;
  radius: number;
  rotation?: number;
  pivotX?: number;
  pivotY?: number;
}

export interface ArcObject extends ObjectStyle {
  id: string;
  type: "arc";
  layerId?: string;
  x1: number;
  y1: number;
  xm: number;
  ym: number;
  x2: number;
  y2: number;
  rotation?: number;
  pivotX?: number;
  pivotY?: number;
}

export interface PolygonPoint {
  x: number;
  y: number;
}

export interface PolygonObject extends ObjectStyle {
  id: string;
  type: "polygon";
  layerId?: string;
  points: PolygonPoint[];
  rotation?: number;
  pivotX?: number;
  pivotY?: number;
}

export interface BrushObject extends ObjectStyle {
  id: string;
  type: "brush";
  layerId?: string;
  points: PolygonPoint[];
  strokeWidth: number;
  lineCap?: "round" | "butt" | "square";
  blur?: number;
  texture?: BrushTexture;
  textureIntensity?: number;
  lightingPreset?: BrushLightingPreset;
  rotation?: number;
  pivotX?: number;
  pivotY?: number;
}

export interface TextObject extends ObjectStyle {
  id: string;
  type: "text";
  layerId?: string;
  x: number;
  y: number;
  content: string;
  fontSize: number;
  color: string;
  rotation?: number;
  pivotX?: number;
  pivotY?: number;
}

export type DocumentObject =
  | PointObject
  | LineObject
  | RectangleObject
  | CircleObject
  | ArcObject
  | PolygonObject
  | BrushObject
  | TextObject;

export interface NirmanaDocument {
  id: string;
  version: 1;
  settings: DocumentSettings;
  objects: DocumentObject[];
  layers: DocumentLayer[];
}

export const PAPER_DIMENSIONS = {
  A4: { width: 210, height: 297 },
  A3: { width: 297, height: 420 },
} as const;
