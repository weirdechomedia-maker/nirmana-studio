const DEFAULT_MODEL = "gemini-4-hydrogen";
const FALLBACK_MODEL = "gemini-3.5-flash-lite";
const MAX_BASE64_LEN = 5_500_000;

function buildVisionPrompt(includeColors) {
  const colorInstruction = includeColors
    ? `4. COLOR / SHADING FILL (ENABLED): For filled shapes or shaded regions (like black/gray/colored bevels, checkerboards, or Hot & Cold sections), include an optional 6-digit hex color string (e.g. "#111111", "#666666", "#ef4444") as the LAST element of cellRects ([u,v,uw,uh,"#hex"]), cellPolygons ({"points":[[u,v],...],"fill":"#hex"}), rects ([x,y,w,h,"#hex"]), circles ([cx,cy,r,"#hex"]), or polygons ({"points":[[x,y],...],"fill":"#hex"}).`
    : `4. OUTLINE-ONLY MODE: Output clean hollow geometric outlines only (do NOT include fill colors).`;

  return `You are a precision geometric vector reconstruction engine for Nirmana Studio (an Indonesian visual art & Op-Art vector app).
Analyze the uploaded photo or screenshot and extract ONLY the core geometric / Nirmana / Op-Art pattern.
CRITICAL RULES:
1. COMPLETELY IGNORE all non-artwork clutter: phone status bars, social-media icons/counters/captions, spiral notebook rings, frames, credit text, hands, desk backgrounds, and faint graph-paper lines.
2. Reconstruct the ENTIRE artwork completely in normalized coordinates 0..100. NEVER stop after the first row or leave repeated cells empty.
3. REPEATING MODULAR PATTERNS (VERY IMPORTANT): If the artwork is a repeating grid of cells (e.g., 4x6 3D bevel squares, 2x2 Geometric Starburst, checkerboard, tiled Op-Art), ALWAYS use "gridModules" so every single cell is stamped with 100% precision!
   In "gridModules":
   - Set "cols" and "rows" accurately (e.g. cols: 4, rows: 6).
   - Set "squareCells": true when each cell should be a 1:1 square (the server will automatically preserve the exact cols:rows aspect ratio so cells are NEVER squashed!).
   - Set "quadrantMirror": true if the pattern is symmetrically mirrored across the center into 4 quadrants (top-left, top-right, bottom-left, bottom-right — such as 4-quadrant 3D Op-Art reliefs or 2x2 Geometric Starbursts!).
   - Or use "mirrorX": true / "mirrorY": true for alternating column/row mirroring.
   - Define ONE complete cell in local 0..1 coordinates using:
     * "cellLines": [[u1, v1, u2, v2], ...]
     * "cellRects": [[u, v, uw, uh], ...] (or [u, v, uw, uh, "#hex"] if color enabled)
     * "cellPolygons": [{"points": [[u1, v1], [u2, v2], ...], "fill": "#hex"}, ...] (great for 3D bevel trapezoids & triangles!)
     * "cellCircles": [[ucx, ucy, ur], ...]
${colorInstruction}
5. For non-repeating or freeform geometric elements, use "lines", "circles", "rects", "polygons", and "arcs" in 0..100 coordinates.
6. Also include "recommendedGrid" specifying the best matching canvas grid ("style": "square"|"diagonal"|"isometric"|"radial", "spacingMm": 5|10|15|20|25|30, "radialSpokes": 8..48).
7. Return ONLY a valid JSON object matching this exact schema (no markdown, no explanation):
{
  "recommendedGrid": { "style": "square", "spacingMm": 10, "radialSpokes": 16 },
  "gridModules": [
    {
      "x": 10, "y": 10, "w": 80, "h": 80,
      "cols": 4, "rows": 6,
      "squareCells": true,
      "quadrantMirror": false,
      "mirrorX": false, "mirrorY": false,
      "cellLines": [[0,0,1,0],[1,0,1,1],[1,1,0,1],[0,1,0,0]],
      "cellRects": [[0.2,0.2,0.6,0.6]],
      "cellPolygons": [],
      "cellCircles": []
    }
  ],
  "lines": [[x1, y1, x2, y2]],
  "circles": [[cx, cy, r]],
  "rects": [[x, y, w, h]],
  "polygons": [[[x1, y1], [x2, y2], [x3, y3]]],
  "arcs": [[x1, y1, xm, ym, x2, y2]]
}`;
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function clampCoord(v, min = 0, max = 100) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, Number(n.toFixed(3))));
}

function sanitizeHexColor(val, includeColors) {
  if (!includeColors || typeof val !== "string") return undefined;
  const cleaned = val.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) return cleaned.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(cleaned)) return cleaned.toLowerCase();
  return undefined;
}

function expandGridModules(modules, out, includeColors) {
  if (!Array.isArray(modules)) return;
  const maxLines = 480;
  const maxRects = 280;
  const maxPolys = 260;
  const maxCircles = 160;

  for (const mod of modules.slice(0, 6)) {
    if (!mod || typeof mod !== "object") continue;
    let x0 = clampCoord(mod.x ?? 10) ?? 10;
    let y0 = clampCoord(mod.y ?? 10) ?? 10;
    let w = clampCoord(mod.w ?? 80, 5, 100) ?? 80;
    let h = clampCoord(mod.h ?? 80, 5, 100) ?? 80;
    const cols = Math.max(1, Math.min(16, Math.round(Number(mod.cols) || 1)));
    const rows = Math.max(1, Math.min(16, Math.round(Number(mod.rows) || 1)));
    const squareCells = mod.squareCells !== false;
    const quadrantMirror = Boolean(mod.quadrantMirror);
    const mirrorX = Boolean(mod.mirrorX);
    const mirrorY = Boolean(mod.mirrorY);

    // Pastikan rasio sel 1:1 persegi sempurna jika squareCells aktif (tidak gepeng saat cols != rows)
    if (squareCells && cols !== rows) {
      const cellSide = Math.min(84 / cols, 84 / rows);
      w = Number((cellSide * cols).toFixed(2));
      h = Number((cellSide * rows).toFixed(2));
      x0 = Number(((100 - w) / 2).toFixed(2));
      y0 = Number(((100 - h) / 2).toFixed(2));
    }

    const cellW = w / cols;
    const cellH = h / rows;

    const cLines = Array.isArray(mod.cellLines) ? mod.cellLines.slice(0, 40) : [];
    const cRects = Array.isArray(mod.cellRects) ? mod.cellRects.slice(0, 12) : [];
    const cPolys = Array.isArray(mod.cellPolygons) ? mod.cellPolygons.slice(0, 12) : [];
    const cCircles = Array.isArray(mod.cellCircles) ? mod.cellCircles.slice(0, 12) : [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx0 = x0 + c * cellW;
        const cy0 = y0 + r * cellH;
        const flipX = quadrantMirror ? c >= cols / 2 : mirrorX && c % 2 === 1;
        const flipY = quadrantMirror ? r >= rows / 2 : mirrorY && r % 2 === 1;
        const fx = (u) => cx0 + (flipX ? 1 - u : u) * cellW;
        const fy = (v) => cy0 + (flipY ? 1 - v : v) * cellH;

        for (const item of cLines) {
          if (out.lines.length >= maxLines) break;
          if (!Array.isArray(item) || item.length < 4) continue;
          const [u1, v1, u2, v2] = item.slice(0, 4).map((val) => clampCoord(val, 0, 1));
          if (u1 === null || v1 === null || u2 === null || v2 === null) continue;
          const x1 = Number(fx(u1).toFixed(2));
          const y1 = Number(fy(v1).toFixed(2));
          const x2 = Number(fx(u2).toFixed(2));
          const y2 = Number(fy(v2).toFixed(2));
          if (Math.hypot(x2 - x1, y2 - y1) >= 0.35) out.lines.push([x1, y1, x2, y2]);
        }

        for (const item of cRects) {
          if (out.rects.length >= maxRects) break;
          if (!Array.isArray(item) || item.length < 4) continue;
          const [u, v, uw, uh] = item.slice(0, 4).map((val) => clampCoord(val, 0, 1));
          if (u === null || v === null || uw === null || uh === null) continue;
          const px1 = fx(u);
          const px2 = fx(u + uw);
          const py1 = fy(v);
          const py2 = fy(v + uh);
          const rx = Number(Math.min(px1, px2).toFixed(2));
          const ry = Number(Math.min(py1, py2).toFixed(2));
          const rw = Number(Math.abs(px2 - px1).toFixed(2));
          const rh = Number(Math.abs(py2 - py1).toFixed(2));
          const fill = sanitizeHexColor(item[4], includeColors);
          if (rw >= 0.35 && rh >= 0.35) {
            out.rects.push(fill ? [rx, ry, rw, rh, fill] : [rx, ry, rw, rh]);
          }
        }

        for (const item of cPolys) {
          if (out.polygons.length >= maxPolys) break;
          const rawPts = Array.isArray(item) ? item : item?.points;
          if (!Array.isArray(rawPts) || rawPts.length < 3) continue;
          const pts = [];
          for (const pt of rawPts.slice(0, 20)) {
            if (!Array.isArray(pt) || pt.length < 2) continue;
            const u = clampCoord(pt[0], 0, 1);
            const v = clampCoord(pt[1], 0, 1);
            if (u !== null && v !== null) {
              pts.push([Number(fx(u).toFixed(2)), Number(fy(v).toFixed(2))]);
            }
          }
          if (pts.length >= 3) {
            const fill = sanitizeHexColor(!Array.isArray(item) ? item?.fill : undefined, includeColors);
            out.polygons.push(fill ? { points: pts, fill } : pts);
          }
        }

        for (const item of cCircles) {
          if (out.circles.length >= maxCircles) break;
          if (!Array.isArray(item) || item.length < 3) continue;
          const [ucx, ucy, ur] = item.slice(0, 3).map((val) => clampCoord(val, 0, 1));
          if (ucx === null || ucy === null || ur === null) continue;
          const rad = Number((ur * Math.min(cellW, cellH)).toFixed(2));
          const fill = sanitizeHexColor(item[3], includeColors);
          if (rad >= 0.35) {
            out.circles.push(
              fill
                ? [Number(fx(ucx).toFixed(2)), Number(fy(ucy).toFixed(2)), rad, fill]
                : [Number(fx(ucx).toFixed(2)), Number(fy(ucy).toFixed(2)), rad],
            );
          }
        }
      }
    }
  }
}

function sanitizePrimitives(raw, includeColors) {
  const out = { lines: [], circles: [], rects: [], polygons: [], arcs: [] };
  if (!raw || typeof raw !== "object") return out;

  expandGridModules(raw.gridModules, out, includeColors);

  if (Array.isArray(raw.lines)) {
    for (const item of raw.lines.slice(0, 350)) {
      if (out.lines.length >= 520) break;
      if (!Array.isArray(item) || item.length < 4) continue;
      const [x1, y1, x2, y2] = item.slice(0, 4).map((v) => clampCoord(v));
      if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
      if (Math.hypot(x2 - x1, y2 - y1) < 0.5) continue;
      out.lines.push([x1, y1, x2, y2]);
    }
  }

  if (Array.isArray(raw.circles)) {
    for (const item of raw.circles.slice(0, 100)) {
      if (!Array.isArray(item) || item.length < 3) continue;
      const [cx, cy, r] = item.slice(0, 3).map((v) => clampCoord(v));
      if (cx === null || cy === null || r === null || r < 0.5) continue;
      const fill = sanitizeHexColor(item[3], includeColors);
      out.circles.push(fill ? [cx, cy, Math.min(50, r), fill] : [cx, cy, Math.min(50, r)]);
    }
  }

  if (Array.isArray(raw.rects)) {
    for (const item of raw.rects.slice(0, 160)) {
      if (!Array.isArray(item) || item.length < 4) continue;
      const [x, y, w, h] = item.slice(0, 4).map((v) => clampCoord(v));
      if (x === null || y === null || w === null || h === null) continue;
      if (w < 0.5 || h < 0.5) continue;
      const fill = sanitizeHexColor(item[4], includeColors);
      out.rects.push(fill ? [x, y, w, h, fill] : [x, y, w, h]);
    }
  }

  if (Array.isArray(raw.polygons)) {
    for (const poly of raw.polygons.slice(0, 140)) {
      const rawPts = Array.isArray(poly) ? poly : poly?.points;
      if (!Array.isArray(rawPts) || rawPts.length < 3) continue;
      const pts = [];
      for (const pt of rawPts.slice(0, 40)) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        const x = clampCoord(pt[0]);
        const y = clampCoord(pt[1]);
        if (x !== null && y !== null) pts.push([x, y]);
      }
      if (pts.length >= 3) {
        const fill = sanitizeHexColor(!Array.isArray(poly) ? poly?.fill : undefined, includeColors);
        out.polygons.push(fill ? { points: pts, fill } : pts);
      }
    }
  }

  if (Array.isArray(raw.arcs)) {
    for (const item of raw.arcs.slice(0, 100)) {
      if (!Array.isArray(item) || item.length < 6) continue;
      const [x1, y1, xm, ym, x2, y2] = item.slice(0, 6).map((v) => clampCoord(v));
      if (x1 === null || y1 === null || xm === null || ym === null || x2 === null || y2 === null) continue;
      out.arcs.push([x1, y1, xm, ym, x2, y2]);
    }
  }

  return out;
}

async function callGeminiVision(apiKey, model, mimeType, imageBase64, includeColors) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  return fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { text: buildVisionPrompt(includeColors) },
            { inline_data: { mime_type: mimeType, data: imageBase64 } },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
      },
    }),
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/ai-trace") {
      if (request.method !== "POST") {
        return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
      }

      const apiKey = env.GEMINI_API_KEY;
      if (!apiKey) {
        return jsonResponse(
          {
            ok: false,
            error: "GEMINI_API_KEY belum dipasang di Cloudflare Worker Runtime Secrets.",
          },
          503,
        );
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: "Body JSON tidak valid." }, 400);
      }

      const imageBase64 = typeof body?.imageBase64 === "string" ? body.imageBase64.trim() : "";
      const mimeType = typeof body?.mimeType === "string" ? body.mimeType.trim() : "image/jpeg";
      const includeColors = Boolean(body?.includeColors);
      const allowedMimes = ["image/jpeg", "image/png", "image/webp"];

      if (!imageBase64 || imageBase64.length > MAX_BASE64_LEN) {
        return jsonResponse({ ok: false, error: "Ukuran gambar kosong atau terlalu besar (maks 4 MB)." }, 400);
      }
      if (!allowedMimes.includes(mimeType)) {
        return jsonResponse({ ok: false, error: "Format gambar harus JPG, PNG, atau WebP." }, 400);
      }

      const primaryModel = (env.GEMINI_MODEL || DEFAULT_MODEL).trim();
      let geminiRes = await callGeminiVision(apiKey, primaryModel, mimeType, imageBase64, includeColors);

      if (!geminiRes.ok && [404, 429, 500, 502, 503, 504].includes(geminiRes.status) && primaryModel !== FALLBACK_MODEL) {
        geminiRes = await callGeminiVision(apiKey, FALLBACK_MODEL, mimeType, imageBase64, includeColors);
      }

      if (!geminiRes.ok) {
        const errText = await geminiRes.text().catch(() => "");
        return jsonResponse(
          {
            ok: false,
            error:
              geminiRes.status === 429
                ? "Kuota sementara Gemini API sedang penuh. Coba lagi 1 menit."
                : `Gagal memanggil Gemini Vision (HTTP ${geminiRes.status}).`,
            detail: errText.slice(0, 240),
          },
          502,
        );
      }

      const data = await geminiRes.json();
      const rawText =
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => (typeof p.text === "string" ? p.text : ""))
          .join("")
          .trim() || "";

      if (!rawText) {
        return jsonResponse({ ok: false, error: "AI tidak mengembalikan pola vektor untuk gambar ini." }, 422);
      }

      let parsed;
      try {
        const cleaned = rawText
          .replace(/^```json\s*/i, "")
          .replace(/^```\s*/i, "")
          .replace(/```$/i, "")
          .trim();
        parsed = JSON.parse(cleaned);
      } catch {
        return jsonResponse({ ok: false, error: "Format respon AI tidak dapat dibaca sebagai vektor." }, 422);
      }

      const primitives = sanitizePrimitives(parsed, includeColors);
      const total =
        primitives.lines.length +
        primitives.circles.length +
        primitives.rects.length +
        primitives.polygons.length +
        primitives.arcs.length;

      if (total === 0) {
        return jsonResponse(
          { ok: false, error: "Tidak ada pola geometris yang terdeteksi. Coba gambar yang lebih jelas." },
          422,
        );
      }

      const rawGrid = parsed?.recommendedGrid;
      const allowedStyles = ["square", "diagonal", "isometric", "radial"];
      const allowedSpacings = [5, 10, 15, 20, 25, 30];
      let recommendedGrid = undefined;
      if (rawGrid && typeof rawGrid === "object") {
        const style = allowedStyles.includes(rawGrid.style) ? rawGrid.style : "square";
        const rawSp = Number(rawGrid.spacingMm) || 10;
        const spacingMm = allowedSpacings.reduce((best, cur) =>
          Math.abs(cur - rawSp) < Math.abs(best - rawSp) ? cur : best, 10
        );
        const radialSpokes = Math.max(8, Math.min(48, Math.round((Number(rawGrid.radialSpokes) || 16) / 4) * 4));
        recommendedGrid = { style, spacingMm, radialSpokes };
      }

      return jsonResponse({ ok: true, primitives, total, recommendedGrid });
    }

    return env.ASSETS.fetch(request);
  },
};
