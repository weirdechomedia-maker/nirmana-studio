import type { DocumentObject, PolygonPoint } from "../types/document";

export type MirrorMode = "off" | "horizontal" | "vertical" | "quad" | "diag-main" | "diag-anti" | "diag-x" | "radial8" | "repeat-h" | "repeat-v" | "repeat-quad" | "rot-2" | "rot-4";
export type RepeatPatternMode = "radial" | "linear" | "spin";

type PointTransform = (p: PolygonPoint) => PolygonPoint;

function mirrorH(cx: number): PointTransform {
  return (p) => ({ x: Number((2 * cx - p.x).toFixed(3)), y: p.y });
}

function mirrorV(cy: number): PointTransform {
  return (p) => ({ x: p.x, y: Number((2 * cy - p.y).toFixed(3)) });
}

function mirrorHV(cx: number, cy: number): PointTransform {
  return (p) => ({
    x: Number((2 * cx - p.x).toFixed(3)),
    y: Number((2 * cy - p.y).toFixed(3)),
  });
}

function mirrorDiagMain(width: number, height: number): PointTransform {
  const safeW = width > 0 ? width : 1;
  const safeH = height > 0 ? height : 1;
  return (p) => ({
    x: Number(((p.y / safeH) * safeW).toFixed(3)),
    y: Number(((p.x / safeW) * safeH).toFixed(3)),
  });
}

function mirrorDiagAnti(width: number, height: number): PointTransform {
  const safeW = width > 0 ? width : 1;
  const safeH = height > 0 ? height : 1;
  return (p) => ({
    x: Number(((1 - p.y / safeH) * safeW).toFixed(3)),
    y: Number(((1 - p.x / safeW) * safeH).toFixed(3)),
  });
}

function shiftHalfX(cx: number): PointTransform {
  return (p) => ({
    x: Number((p.x < cx ? p.x + cx : p.x - cx).toFixed(3)),
    y: p.y,
  });
}

function shiftHalfY(cy: number): PointTransform {
  return (p) => ({
    x: p.x,
    y: Number((p.y < cy ? p.y + cy : p.y - cy).toFixed(3)),
  });
}

function shiftHalfXY(cx: number, cy: number): PointTransform {
  return (p) => ({
    x: Number((p.x < cx ? p.x + cx : p.x - cx).toFixed(3)),
    y: Number((p.y < cy ? p.y + cy : p.y - cy).toFixed(3)),
  });
}

function rotateAround(cx: number, cy: number, deg: number): PointTransform {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return (p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    return {
      x: Number((cx + dx * cos - dy * sin).toFixed(3)),
      y: Number((cy + dx * sin + dy * cos).toFixed(3)),
    };
  };
}

function compose(a: PointTransform, b: PointTransform): PointTransform {
  return (p) => a(b(p));
}

function getMirrorTransforms(
  mode: MirrorMode,
  width: number,
  height: number,
): { fn: PointTransform; rotDelta: number; isReflection: boolean }[] {
  const cx = width / 2;
  const cy = height / 2;

  if (mode === "horizontal") {
    return [{ fn: mirrorH(cx), rotDelta: 0, isReflection: true }];
  }
  if (mode === "vertical") {
    return [{ fn: mirrorV(cy), rotDelta: 0, isReflection: true }];
  }
  if (mode === "quad") {
    return [
      { fn: mirrorH(cx), rotDelta: 0, isReflection: true },
      { fn: mirrorV(cy), rotDelta: 0, isReflection: true },
      { fn: mirrorHV(cx, cy), rotDelta: 180, isReflection: false },
    ];
  }
  if (mode === "diag-main") {
    return [{ fn: mirrorDiagMain(width, height), rotDelta: 90, isReflection: true }];
  }
  if (mode === "diag-anti") {
    return [{ fn: mirrorDiagAnti(width, height), rotDelta: 270, isReflection: true }];
  }
  if (mode === "diag-x") {
    return [
      { fn: mirrorDiagMain(width, height), rotDelta: 90, isReflection: true },
      { fn: mirrorDiagAnti(width, height), rotDelta: 270, isReflection: true },
      { fn: mirrorHV(cx, cy), rotDelta: 180, isReflection: false },
    ];
  }
  if (mode === "radial8") {
    const mh = mirrorH(cx);
    return [
      { fn: mh, rotDelta: 0, isReflection: true },
      { fn: rotateAround(cx, cy, 90), rotDelta: 90, isReflection: false },
      { fn: compose(rotateAround(cx, cy, 90), mh), rotDelta: 90, isReflection: true },
      { fn: rotateAround(cx, cy, 180), rotDelta: 180, isReflection: false },
      { fn: compose(rotateAround(cx, cy, 180), mh), rotDelta: 180, isReflection: true },
      { fn: rotateAround(cx, cy, 270), rotDelta: 270, isReflection: false },
      { fn: compose(rotateAround(cx, cy, 270), mh), rotDelta: 270, isReflection: true },
    ];
  }
  if (mode === "repeat-h") {
    return [{ fn: shiftHalfX(cx), rotDelta: 0, isReflection: false }];
  }
  if (mode === "repeat-v") {
    return [{ fn: shiftHalfY(cy), rotDelta: 0, isReflection: false }];
  }
  if (mode === "repeat-quad") {
    return [
      { fn: shiftHalfX(cx), rotDelta: 0, isReflection: false },
      { fn: shiftHalfY(cy), rotDelta: 0, isReflection: false },
      { fn: shiftHalfXY(cx, cy), rotDelta: 0, isReflection: false },
    ];
  }
  if (mode === "rot-2") {
    return [{ fn: rotateAround(cx, cy, 180), rotDelta: 180, isReflection: false }];
  }
  if (mode === "rot-4") {
    return [
      { fn: rotateAround(cx, cy, 90), rotDelta: 90, isReflection: false },
      { fn: rotateAround(cx, cy, 180), rotDelta: 180, isReflection: false },
      { fn: rotateAround(cx, cy, 270), rotDelta: 270, isReflection: false },
    ];
  }
  return [];
}

function transformObject(
  obj: DocumentObject,
  fn: PointTransform,
  rotDelta: number,
  isReflection: boolean,
  newId: string,
): DocumentObject {
  const baseRot =
    typeof obj.rotation === "number" && Number.isFinite(obj.rotation)
      ? obj.rotation
      : 0;
  const nextRot = isReflection ? -baseRot + rotDelta : baseRot + rotDelta;
  const hasPivot =
    typeof obj.pivotX === "number" &&
    typeof obj.pivotY === "number" &&
    Number.isFinite(obj.pivotX) &&
    Number.isFinite(obj.pivotY);
  const nextPivot = hasPivot
    ? fn({ x: obj.pivotX as number, y: obj.pivotY as number })
    : undefined;

  const rotPatch = {
    ...(baseRot !== 0 ? { rotation: ((nextRot % 360) + 360) % 360 } : {}),
    ...(nextPivot ? { pivotX: nextPivot.x, pivotY: nextPivot.y } : {}),
  };

  switch (obj.type) {
    case "point": {
      const pt = fn({ x: obj.x, y: obj.y });
      return { ...obj, ...rotPatch, id: newId, x: pt.x, y: pt.y };
    }
    case "line": {
      const p1 = fn({ x: obj.x1, y: obj.y1 });
      const p2 = fn({ x: obj.x2, y: obj.y2 });
      return {
        ...obj,
        ...rotPatch,
        id: newId,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
      };
    }
    case "rectangle": {
      const corners = [
        fn({ x: obj.x, y: obj.y }),
        fn({ x: obj.x + obj.width, y: obj.y }),
        fn({ x: obj.x + obj.width, y: obj.y + obj.height }),
        fn({ x: obj.x, y: obj.y + obj.height }),
      ];
      const minX = Math.min(...corners.map((c) => c.x));
      const maxX = Math.max(...corners.map((c) => c.x));
      const minY = Math.min(...corners.map((c) => c.y));
      const maxY = Math.max(...corners.map((c) => c.y));
      return {
        ...obj,
        ...rotPatch,
        id: newId,
        x: Number(minX.toFixed(3)),
        y: Number(minY.toFixed(3)),
        width: Number((maxX - minX).toFixed(3)),
        height: Number((maxY - minY).toFixed(3)),
      };
    }
    case "circle": {
      const center = fn({ x: obj.cx, y: obj.cy });
      return { ...obj, ...rotPatch, id: newId, cx: center.x, cy: center.y };
    }
    case "arc": {
      const p1 = fn({ x: obj.x1, y: obj.y1 });
      const pm = fn({ x: obj.xm, y: obj.ym });
      const p2 = fn({ x: obj.x2, y: obj.y2 });
      return {
        ...obj,
        ...rotPatch,
        id: newId,
        x1: p1.x,
        y1: p1.y,
        xm: pm.x,
        ym: pm.y,
        x2: p2.x,
        y2: p2.y,
      };
    }
    case "polygon":
      return {
        ...obj,
        ...rotPatch,
        id: newId,
        points: obj.points.map(fn),
      };
    case "brush":
      return {
        ...obj,
        ...rotPatch,
        id: newId,
        points: obj.points.map(fn),
      };
    case "text": {
      const tp = fn({ x: obj.x, y: obj.y });
      return { ...obj, ...rotPatch, id: newId, x: tp.x, y: tp.y };
    }
  }
}

function scaleObjectAroundCenter(
  obj: DocumentObject,
  factor: number,
  newId: string,
): DocumentObject {
  switch (obj.type) {
    case "rectangle": {
      const cx = obj.x + obj.width / 2;
      const cy = obj.y + obj.height / 2;
      const w = Math.max(1, Number((obj.width * factor).toFixed(3)));
      const h = Math.max(1, Number((obj.height * factor).toFixed(3)));
      return {
        ...obj,
        id: newId,
        x: Number((cx - w / 2).toFixed(3)),
        y: Number((cy - h / 2).toFixed(3)),
        width: w,
        height: h,
      };
    }
    case "circle":
      return {
        ...obj,
        id: newId,
        radius: Math.max(0.8, Number((obj.radius * factor).toFixed(3))),
      };
    case "point":
      return {
        ...obj,
        id: newId,
        size: Math.max(0.6, Number(((obj.size ?? 1.5) * factor).toFixed(3))),
      };
    default:
      return { ...obj, id: newId };
  }
}

function shiftObject(obj: DocumentObject, dx: number, dy: number): DocumentObject {
  const pShift =
    typeof obj.pivotX === "number" && typeof obj.pivotY === "number"
      ? {
          pivotX: Number((obj.pivotX + dx).toFixed(3)),
          pivotY: Number((obj.pivotY + dy).toFixed(3)),
        }
      : {};

  switch (obj.type) {
    case "point":
      return { ...obj, ...pShift, x: obj.x + dx, y: obj.y + dy };
    case "line":
      return {
        ...obj,
        ...pShift,
        x1: obj.x1 + dx,
        y1: obj.y1 + dy,
        x2: obj.x2 + dx,
        y2: obj.y2 + dy,
      };
    case "rectangle":
      return { ...obj, ...pShift, x: obj.x + dx, y: obj.y + dy };
    case "circle":
      return { ...obj, ...pShift, cx: obj.cx + dx, cy: obj.cy + dy };
    case "arc":
      return {
        ...obj,
        ...pShift,
        x1: obj.x1 + dx,
        y1: obj.y1 + dy,
        xm: obj.xm + dx,
        ym: obj.ym + dy,
        x2: obj.x2 + dx,
        y2: obj.y2 + dy,
      };
    case "polygon":
      return {
        ...obj,
        ...pShift,
        points: obj.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      };
    case "brush":
      return {
        ...obj,
        ...pShift,
        points: obj.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      };
    case "text":
      return { ...obj, ...pShift, x: obj.x + dx, y: obj.y + dy };
  }
}

/**
 * Menggandakan objek yang baru dibuat sesuai mode Live Mirror aktif.
 */
export function expandObjectWithMirror(
  obj: DocumentObject,
  mode: MirrorMode,
  width: number,
  height: number,
  createId: () => string,
): DocumentObject[] {
  if (mode === "off") return [obj];
  const transforms = getMirrorTransforms(mode, width, height);
  const copies = transforms.map(({ fn, rotDelta, isReflection }) =>
    transformObject(obj, fn, rotDelta, isReflection, createId()),
  );
  return [obj, ...copies];
}

/**
 * Mengembalikan titik asli + seluruh titik cerminannya (untuk Fill & Auto Grid).
 */
export function getMirrorPoints(
  point: PolygonPoint,
  mode: MirrorMode,
  width: number,
  height: number,
): PolygonPoint[] {
  if (mode === "off") return [point];
  const transforms = getMirrorTransforms(mode, width, height);
  return [point, ...transforms.map(({ fn }) => fn(point))];
}

/**
 * Menghasilkan salinan berpola (Radial, Deret Gradasi, atau Putar Bertahap)
 * dari satu objek terpilih untuk komposisi Nirmana Irama & Repetisi.
 */
export function generatePatternRepeat(
  obj: DocumentObject,
  mode: RepeatPatternMode,
  count: number,
  width: number,
  height: number,
  createId: () => string,
): DocumentObject[] {
  const n = Math.max(2, Math.min(24, Math.round(count)));
  const copies: DocumentObject[] = [];
  const cx = width / 2;
  const cy = height / 2;

  if (mode === "radial") {
    const stepDeg = 360 / n;
    for (let i = 1; i < n; i++) {
      const deg = stepDeg * i;
      copies.push(transformObject(obj, rotateAround(cx, cy, deg), deg, false, createId()));
    }
    return copies;
  }

  if (mode === "spin") {
    const stepDeg = 180 / n;
    const baseRot =
      typeof obj.rotation === "number" && Number.isFinite(obj.rotation)
        ? obj.rotation
        : 0;
    for (let i = 1; i < n; i++) {
      const nextRot = ((baseRot + stepDeg * i) % 360 + 360) % 360;
      copies.push({
        ...obj,
        id: createId(),
        rotation: Number(nextRot.toFixed(2)),
      });
    }
    return copies;
  }

  const stepX = 12;
  const stepY = 8;
  for (let i = 1; i < n; i++) {
    const factor = Math.max(0.25, 1 - i * (0.65 / n));
    const scaled = scaleObjectAroundCenter(obj, factor, createId());
    copies.push(shiftObject(scaled, stepX * i, stepY * i));
  }
  return copies;
}
