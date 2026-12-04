import type {
  CircleObject,
  DocumentLayer,
  DocumentObject,
  LineObject,
  NirmanaDocument,
  PolygonObject,
  PolygonPoint,
  RectangleObject,
  TextObject,
} from "../types/document";
import { generateUuid } from "../lib/uuid";

function numAttr(el: Element, name: string, fallback = 0): number {
  const raw = el.getAttribute(name);
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getStyleMap(el: Element): Record<string, string> {
  const styleAttr = el.getAttribute("style") ?? "";
  const map: Record<string, string> = {};
  for (const part of styleAttr.split(";")) {
    const idx = part.indexOf(":");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (key) map[key] = val;
  }
  return map;
}

function readStyleOrAttr(
  el: Element,
  name: string,
  inherited: Record<string, string>,
): string | undefined {
  const styleMap = getStyleMap(el);
  if (styleMap[name] !== undefined) return styleMap[name];
  const attr = el.getAttribute(name);
  if (attr !== null) return attr;
  return inherited[name];
}

function parsePointsList(raw: string): PolygonPoint[] {
  const nums = (raw.match(/-?\d*\.?\d+(?:e[+-]?\d+)?/gi) ?? [])
    .map(Number)
    .filter((n) => Number.isFinite(n));
  const pts: PolygonPoint[] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    pts.push({ x: nums[i], y: nums[i + 1] });
  }
  return pts;
}

function parseTransformAttr(raw: string | null): {
  tx: number;
  ty: number;
  rotation?: number;
  pivotX?: number;
  pivotY?: number;
} {
  if (!raw) return { tx: 0, ty: 0 };
  let tx = 0;
  let ty = 0;
  let rotation: number | undefined;
  let pivotX: number | undefined;
  let pivotY: number | undefined;

  const transMatch = raw.match(/translate\(\s*([^,\s)]+)(?:[\s,]+([^)]+))?\s*\)/i);
  if (transMatch) {
    tx += Number.parseFloat(transMatch[1]) || 0;
    ty += transMatch[2] ? Number.parseFloat(transMatch[2]) || 0 : 0;
  }

  const rotMatch = raw.match(
    /rotate\(\s*([^,\s)]+)(?:[\s,]+([^,\s)]+)[\s,]+([^)]+))?\s*\)/i,
  );
  if (rotMatch) {
    const deg = Number.parseFloat(rotMatch[1]);
    if (Number.isFinite(deg)) {
      rotation = deg;
      if (rotMatch[2] && rotMatch[3]) {
        const px = Number.parseFloat(rotMatch[2]);
        const py = Number.parseFloat(rotMatch[3]);
        if (Number.isFinite(px) && Number.isFinite(py)) {
          pivotX = px;
          pivotY = py;
        }
      }
    }
  }

  return { tx, ty, rotation, pivotX, pivotY };
}

function parsePathSubpaths(d: string): { points: PolygonPoint[]; closed: boolean }[] {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[+-]?\d+)?/g);
  if (!tokens || tokens.length === 0) return [];

  const subpaths: { points: PolygonPoint[]; closed: boolean }[] = [];
  let current: PolygonPoint[] = [];
  let closed = false;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let cmd = "";
  let i = 0;

  const nextNum = (): number => {
    const val = Number.parseFloat(tokens[i++] ?? "0");
    return Number.isFinite(val) ? val : 0;
  };
  const hasMoreNums = () =>
    i < tokens.length && !/^[a-zA-Z]$/.test(tokens[i]);

  const flush = () => {
    if (current.length >= 2) {
      subpaths.push({ points: current, closed });
    }
    current = [];
    closed = false;
  };

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
    }

    if (cmd === "M" || cmd === "m") {
      flush();
      const x = nextNum();
      const y = nextNum();
      cx = cmd === "m" ? cx + x : x;
      cy = cmd === "m" ? cy + y : y;
      sx = cx;
      sy = cy;
      current.push({ x: cx, y: cy });
      cmd = cmd === "m" ? "l" : "L";
      while (hasMoreNums()) {
        const nx = nextNum();
        const ny = nextNum();
        cx = cmd === "l" ? cx + nx : nx;
        cy = cmd === "l" ? cy + ny : ny;
        current.push({ x: cx, y: cy });
      }
    } else if (cmd === "L" || cmd === "l") {
      while (hasMoreNums()) {
        const x = nextNum();
        const y = nextNum();
        cx = cmd === "l" ? cx + x : x;
        cy = cmd === "l" ? cy + y : y;
        current.push({ x: cx, y: cy });
      }
    } else if (cmd === "H" || cmd === "h") {
      while (hasMoreNums()) {
        const x = nextNum();
        cx = cmd === "h" ? cx + x : x;
        current.push({ x: cx, y: cy });
      }
    } else if (cmd === "V" || cmd === "v") {
      while (hasMoreNums()) {
        const y = nextNum();
        cy = cmd === "v" ? cy + y : y;
        current.push({ x: cx, y: cy });
      }
    } else if (cmd === "C" || cmd === "c") {
      while (hasMoreNums()) {
        nextNum();
        nextNum();
        nextNum();
        nextNum();
        const x = nextNum();
        const y = nextNum();
        cx = cmd === "c" ? cx + x : x;
        cy = cmd === "c" ? cy + y : y;
        current.push({ x: cx, y: cy });
      }
    } else if (cmd === "Q" || cmd === "q" || cmd === "S" || cmd === "s") {
      while (hasMoreNums()) {
        nextNum();
        nextNum();
        const x = nextNum();
        const y = nextNum();
        cx = cmd === cmd.toLowerCase() ? cx + x : x;
        cy = cmd === cmd.toLowerCase() ? cy + y : y;
        current.push({ x: cx, y: cy });
      }
    } else if (cmd === "T" || cmd === "t") {
      while (hasMoreNums()) {
        const x = nextNum();
        const y = nextNum();
        cx = cmd === "t" ? cx + x : x;
        cy = cmd === "t" ? cy + y : y;
        current.push({ x: cx, y: cy });
      }
    } else if (cmd === "A" || cmd === "a") {
      while (hasMoreNums()) {
        nextNum();
        nextNum();
        nextNum();
        nextNum();
        nextNum();
        const x = nextNum();
        const y = nextNum();
        cx = cmd === "a" ? cx + x : x;
        cy = cmd === "a" ? cy + y : y;
        current.push({ x: cx, y: cy });
      }
    } else if (cmd === "Z" || cmd === "z") {
      closed = true;
      cx = sx;
      cy = sy;
      flush();
    } else {
      i++;
    }
  }
  flush();
  return subpaths;
}

export function readSvgAsNirmanaDocument(
  svgText: string,
  filename: string,
): NirmanaDocument {
  const parser = new DOMParser();
  const xml = parser.parseFromString(svgText, "image/svg+xml");
  const parserError = xml.querySelector("parsererror");
  const svgEl = xml.documentElement;
  if (parserError || !svgEl || svgEl.tagName.toLowerCase() !== "svg") {
    throw new Error("File SVG tidak valid atau rusak.");
  }

  // Tentukan dimensi kanvas dalam mm (kompatibel 1:1 dengan ekspor Nirmana Studio)
  const vbRaw = svgEl.getAttribute("viewBox");
  let vbX = 0;
  let vbY = 0;
  let vbW = 210;
  let vbH = 297;
  if (vbRaw) {
    const parts = (vbRaw.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      [vbX, vbY, vbW, vbH] = parts;
    }
  } else {
    const wRaw = Number.parseFloat(svgEl.getAttribute("width") ?? "210");
    const hRaw = Number.parseFloat(svgEl.getAttribute("height") ?? "297");
    if (Number.isFinite(wRaw) && wRaw > 0) vbW = wRaw;
    if (Number.isFinite(hRaw) && hRaw > 0) vbH = hRaw;
  }

  const widthAttr = svgEl.getAttribute("width") ?? "";
  const isAlreadyMm = widthAttr.trim().toLowerCase().endsWith("mm");
  let scale = 1;
  let canvasW = vbW;
  let canvasH = vbH;
  if (!isAlreadyMm && (vbW > 450 || vbH > 450 || vbW < 40)) {
    const maxTarget = 240;
    scale = maxTarget / Math.max(vbW, vbH);
    canvasW = Math.round(vbW * scale);
    canvasH = Math.round(vbH * scale);
  } else {
    canvasW = Math.round(vbW * 100) / 100;
    canvasH = Math.round(vbH * 100) / 100;
  }

  const mapPt = (x: number, y: number, tx = 0, ty = 0) => ({
    x: Math.round((x + tx - vbX) * scale * 1000) / 1000,
    y: Math.round((y + ty - vbY) * scale * 1000) / 1000,
  });

  const defaultLayerId = generateUuid();
  const layers: DocumentLayer[] = [
    {
      id: defaultLayerId,
      name: "Layer 1",
      visible: true,
      locked: false,
      order: 0,
    },
  ];
  const layerIdMap = new Map<string, string>();
  const objects: DocumentObject[] = [];
  let background = "#ffffff";
  let backgroundCaptured = false;

  function ensureLayer(rawId: string | null): string {
    if (!rawId) return defaultLayerId;
    const existing = layerIdMap.get(rawId);
    if (existing) return existing;
    const createdId = generateUuid();
    layerIdMap.set(rawId, createdId);
    layers.push({
      id: createdId,
      name: `Layer ${layers.length}`,
      visible: true,
      locked: false,
      order: layers.length - 1,
    });
    return createdId;
  }

  function walk(
    node: Element,
    layerId: string,
    tx: number,
    ty: number,
    inherited: Record<string, string>,
  ) {
    const tag = node.tagName.toLowerCase();
    if (tag === "defs" || tag === "style" || tag === "metadata" || tag === "title") {
      return;
    }

    const styleMap = getStyleMap(node);
    const nextInherited = { ...inherited };
    for (const k of ["stroke", "fill", "stroke-width", "opacity", "font-size"]) {
      const val = styleMap[k] ?? node.getAttribute(k);
      if (val !== null && val !== undefined) nextInherited[k] = val;
    }

    const tr = parseTransformAttr(node.getAttribute("transform"));
    const curTx = tx + tr.tx;
    const curTy = ty + tr.ty;

    if (tag === "g" || tag === "svg") {
      const dataLayer = node.getAttribute("data-layer-id");
      const nextLayerId = dataLayer ? ensureLayer(dataLayer) : layerId;
      for (const child of Array.from(node.children)) {
        walk(child, nextLayerId, curTx, curTy, nextInherited);
      }
      return;
    }

    const rawFill = readStyleOrAttr(node, "fill", nextInherited);
    const rawStroke = readStyleOrAttr(node, "stroke", nextInherited);
    const rawStrokeW = readStyleOrAttr(node, "stroke-width", nextInherited);
    const rawOpacity = readStyleOrAttr(node, "opacity", nextInherited);

    const fill =
      rawFill && !rawFill.startsWith("url(") ? rawFill : undefined;
    const stroke =
      rawStroke && !rawStroke.startsWith("url(") ? rawStroke : undefined;
    const strokeWidth = rawStrokeW
      ? Math.max(0, (Number.parseFloat(rawStrokeW) || 0.7) * scale)
      : stroke && stroke !== "none"
        ? 0.7 * scale
        : 0;
    const opacity = rawOpacity ? Number.parseFloat(rawOpacity) : undefined;
    const filterAttr = node.getAttribute("filter") ?? "";

    // Lewati overlay tekstur kertas dari ekspor Nirmana
    if (
      filterAttr.includes("nirmana-tex-") ||
      (rawFill && rawFill.includes("nirmana-tex-"))
    ) {
      return;
    }

    if (tag === "rect") {
      const x = numAttr(node, "x", 0);
      const y = numAttr(node, "y", 0);
      const w = numAttr(node, "width", 0);
      const h = numAttr(node, "height", 0);
      if (w <= 0 || h <= 0) return;

      // Deteksi background rect kanvas agar tidak menjadi kotak besar penutup Fill
      if (
        !backgroundCaptured &&
        Math.abs(x + curTx - vbX) < 1 &&
        Math.abs(y + curTy - vbY) < 1 &&
        Math.abs(w - vbW) < 2 &&
        Math.abs(h - vbH) < 2 &&
        (!stroke || stroke === "none") &&
        fill &&
        fill !== "none"
      ) {
        background = fill;
        backgroundCaptured = true;
        return;
      }

      const p = mapPt(x, y, curTx, curTy);
      const rectObj: RectangleObject = {
        id: generateUuid(),
        type: "rectangle",
        layerId,
        x: p.x,
        y: p.y,
        width: w * scale,
        height: h * scale,
        fill: fill ?? "none",
        stroke: stroke ?? (fill && fill !== "none" ? "none" : "#202820"),
        strokeWidth,
        opacity,
        rotation: tr.rotation,
        pivotX: tr.pivotX !== undefined ? (tr.pivotX - vbX) * scale : undefined,
        pivotY: tr.pivotY !== undefined ? (tr.pivotY - vbY) * scale : undefined,
      };
      objects.push(rectObj);
      return;
    }

    if (tag === "line") {
      const p1 = mapPt(numAttr(node, "x1", 0), numAttr(node, "y1", 0), curTx, curTy);
      const p2 = mapPt(numAttr(node, "x2", 0), numAttr(node, "y2", 0), curTx, curTy);
      if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 0.05) return;
      const lineObj: LineObject = {
        id: generateUuid(),
        type: "line",
        layerId,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        stroke: stroke && stroke !== "none" ? stroke : "#202820",
        strokeWidth: strokeWidth || 0.7,
        opacity,
        rotation: tr.rotation,
        pivotX: tr.pivotX !== undefined ? (tr.pivotX - vbX) * scale : undefined,
        pivotY: tr.pivotY !== undefined ? (tr.pivotY - vbY) * scale : undefined,
      };
      objects.push(lineObj);
      return;
    }

    if (tag === "circle") {
      const c = mapPt(numAttr(node, "cx", 0), numAttr(node, "cy", 0), curTx, curTy);
      const r = numAttr(node, "r", 0) * scale;
      if (r <= 0.05) return;
      const circleObj: CircleObject = {
        id: generateUuid(),
        type: "circle",
        layerId,
        cx: c.x,
        cy: c.y,
        radius: r,
        fill: fill ?? "none",
        stroke: stroke ?? (fill && fill !== "none" ? "none" : "#202820"),
        strokeWidth,
        opacity,
        rotation: tr.rotation,
        pivotX: tr.pivotX !== undefined ? (tr.pivotX - vbX) * scale : undefined,
        pivotY: tr.pivotY !== undefined ? (tr.pivotY - vbY) * scale : undefined,
      };
      objects.push(circleObj);
      return;
    }

    if (tag === "polygon" || tag === "polyline") {
      const rawPts = parsePointsList(node.getAttribute("points") ?? "").map((pt) =>
        mapPt(pt.x, pt.y, curTx, curTy),
      );
      if (rawPts.length < 2) return;
      if (tag === "polygon" && rawPts.length >= 3) {
        const polyObj: PolygonObject = {
          id: generateUuid(),
          type: "polygon",
          layerId,
          points: rawPts,
          fill: fill ?? "none",
          stroke: stroke ?? (fill && fill !== "none" ? "none" : "#202820"),
          strokeWidth,
          opacity,
          rotation: tr.rotation,
          pivotX: tr.pivotX !== undefined ? (tr.pivotX - vbX) * scale : undefined,
          pivotY: tr.pivotY !== undefined ? (tr.pivotY - vbY) * scale : undefined,
        };
        objects.push(polyObj);
      } else {
        for (let k = 0; k + 1 < rawPts.length; k++) {
          const lineObj: LineObject = {
            id: generateUuid(),
            type: "line",
            layerId,
            x1: rawPts[k].x,
            y1: rawPts[k].y,
            x2: rawPts[k + 1].x,
            y2: rawPts[k + 1].y,
            stroke: stroke && stroke !== "none" ? stroke : "#202820",
            strokeWidth: strokeWidth || 0.7,
            opacity,
          };
          objects.push(lineObj);
        }
      }
      return;
    }

    if (tag === "path") {
      const d = node.getAttribute("d") ?? "";
      const subpaths = parsePathSubpaths(d);
      for (const sub of subpaths) {
        const pts = sub.points.map((pt) => mapPt(pt.x, pt.y, curTx, curTy));
        if (pts.length < 2) continue;
        if (sub.closed && pts.length >= 3) {
          const polyObj: PolygonObject = {
            id: generateUuid(),
            type: "polygon",
            layerId,
            points: pts,
            fill: fill ?? "none",
            stroke: stroke ?? (fill && fill !== "none" ? "none" : "#202820"),
            strokeWidth,
            opacity,
            rotation: tr.rotation,
            pivotX: tr.pivotX !== undefined ? (tr.pivotX - vbX) * scale : undefined,
            pivotY: tr.pivotY !== undefined ? (tr.pivotY - vbY) * scale : undefined,
          };
          objects.push(polyObj);
        } else if (pts.length === 2) {
          const lineObj: LineObject = {
            id: generateUuid(),
            type: "line",
            layerId,
            x1: pts[0].x,
            y1: pts[0].y,
            x2: pts[1].x,
            y2: pts[1].y,
            stroke: stroke && stroke !== "none" ? stroke : "#202820",
            strokeWidth: strokeWidth || 0.7,
            opacity,
          };
          objects.push(lineObj);
        } else {
          objects.push({
            id: generateUuid(),
            type: "brush",
            layerId,
            points: pts,
            stroke: stroke && stroke !== "none" ? stroke : "#202820",
            strokeWidth: strokeWidth || 1,
            lineCap: "round",
            texture: "smooth",
            lightingPreset: "none",
            opacity,
          });
        }
      }
      return;
    }

    if (tag === "text") {
      const content = (node.textContent ?? "").trim();
      if (!content) return;
      const p = mapPt(numAttr(node, "x", 0), numAttr(node, "y", 0), curTx, curTy);
      const fontSize = Math.max(
        3,
        (Number.parseFloat(readStyleOrAttr(node, "font-size", nextInherited) ?? "12") || 12) * scale,
      );
      const textObj: TextObject = {
        id: generateUuid(),
        type: "text",
        layerId,
        x: p.x,
        y: p.y,
        content,
        fontSize,
        color: fill && fill !== "none" ? fill : "#202820",
        opacity,
      };
      objects.push(textObj);
    }
  }

  walk(svgEl, defaultLayerId, 0, 0, {});

  if (objects.length === 0) {
    throw new Error(
      "Tidak ada garis atau bentuk vektor yang dapat diimpor dari SVG ini.",
    );
  }

  const cleanName =
    filename.replace(/\.svg$/i, "").trim() || "Nirmana Import SVG";
  const now = new Date().toISOString();

  return {
    id: generateUuid(),
    version: 1,
    settings: {
      name: cleanName,
      paperSize: "CUSTOM",
      orientation: canvasW > canvasH ? "landscape" : "portrait",
      width: canvasW,
      height: canvasH,
      unit: "mm",
      gridSpacing: 5,
      gridUnit: "mm",
      snapEnabled: true,
      background,
      createdAt: now,
      updatedAt: now,
    },
    layers,
    objects,
  };
}
