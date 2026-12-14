const DEFAULT_MODEL = "gemini-4-hydrogen";
const FALLBACK_MODEL = "gemini-3.5-flash-lite";
const MAX_BASE64_LEN = 5_500_000;

const GALLERY_CATEGORIES = new Set([
  "op-art",
  "garis",
  "bidang",
  "titik",
  "warna",
  "simetri",
  "radial",
]);
const MAX_GALLERY_IMAGE_CHARS = 320_000;
const GALLERY_DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function validateGalleryPayload(body) {
  if (!body || typeof body !== "object") {
    return { ok: false, error: "Payload JSON tidak valid." };
  }
  const title = typeof body.title === "string" ? body.title.trim().replace(/\s+/g, " ") : "";
  const authorName = typeof body.authorName === "string" ? body.authorName.trim().replace(/\s+/g, " ") : "";
  const category = typeof body.category === "string" ? body.category.trim().toLowerCase() : "";
  const technique = typeof body.technique === "string" ? body.technique.trim().replace(/\s+/g, " ") : "";
  const imageData = typeof body.imageData === "string" ? body.imageData.trim() : "";

  if (title.length < 2 || title.length > 80) {
    return { ok: false, error: "Judul karya harus 2–80 karakter." };
  }
  if (authorName.length < 2 || authorName.length > 40) {
    return { ok: false, error: "Nama kreator harus 2–40 karakter." };
  }
  if (!GALLERY_CATEGORIES.has(category)) {
    return { ok: false, error: "Kategori karya tidak valid." };
  }
  if (technique.length > 160) {
    return { ok: false, error: "Catatan teknik maksimal 160 karakter." };
  }
  if (!imageData || imageData.length > MAX_GALLERY_IMAGE_CHARS) {
    return { ok: false, error: "Gambar kosong atau melebihi batas ukuran (maks ~240 KB)." };
  }
  if (!GALLERY_DATA_URL_RE.test(imageData)) {
    return { ok: false, error: "Format gambar harus JPG, PNG, atau WebP." };
  }

  return { ok: true, data: { title, authorName, category, technique, imageData } };
}

function verifyAdminAuth(request, env) {
  const expected = typeof env.GALLERY_ADMIN_KEY === "string" ? env.GALLERY_ADMIN_KEY.trim() : "";
  if (!expected) {
    return {
      ok: false,
      status: 503,
      error: "GALLERY_ADMIN_KEY belum dipasang di Cloudflare Worker Secrets.",
    };
  }
  const provided = (request.headers.get("x-admin-key") || "").trim();
  if (!timingSafeEqualStr(provided, expected)) {
    return {
      ok: false,
      status: 401,
      error: "Kunci kurator tidak valid.",
    };
  }
  return { ok: true };
}

function buildVisionPrompt(includeColors) {
  const colorInstruction = includeColors
    ? `For "modular_grid" with COLOR enabled, you may include a 6-digit hex color string (e.g. "#111111", "#ef4444") as the LAST element of cellRects ([u,v,uw,uh,"#hex"]) or cellPolygons ({"points":[[u,v],...],"fill":"#hex"}).`
    : `For "modular_grid" in OUTLINE-ONLY mode, do NOT include fill colors.`;

  return `You are a Smart Hybrid visual analysis engine for Nirmana Studio (an Indonesian visual art & Op-Art vector app).
Analyze the uploaded photo or screenshot and choose ONE of two modes ("kind"):

MODE A — "kind": "modular_grid"
Use ONLY when the artwork is a strict, repeating mathematical geometric grid or Op-Art pattern (such as a 4x6 3D bevel square relief, 2x2 Geometric Starburst string-art, checkerboard, concentric geometric tiles).
- Ignore phone status bars, TikTok/Instagram UI, spiral rings, frames, and text captions.
- Populate "gridModules" with exact "cols", "rows", "squareCells": true (for 1:1 cells), "quadrantMirror": true (if 4 quadrants mirror around the center), and ONE complete cell in local 0..1 coordinates ("cellLines", "cellRects", "cellPolygons", "cellCircles").
- ${colorInstruction}
- Also include "recommendedGrid": { "style": "square"|"diagonal"|"isometric"|"radial", "spacingMm": 5|10|15|20|25|30, "radialSpokes": 8..48 }.

MODE B — "kind": "artwork_trace"
Use for ALL paintings, illustrations, animals (e.g. whale, fish, bird), stained-glass art, characters, flowers, logos, or organic/non-grid artwork!
- DO NOT invent fake circles, lines, or polygons! Leave "gridModules", "lines", "circles", "rects", "polygons", and "arcs" EMPTY ([]).
- Instead, return an accurate "cropBox": [x, y, w, h] in 0..100 percentages tightly framing ONLY the core artwork (completely cropping out Pinterest/TikTok/Instagram UI bars, phone status bars, gray wall backgrounds around a framed canvas, hands, and text captions).
- Return "detailLevel": integer 1..5 (2-3 for clean single-subject silhouettes like an animal/logo; 3-4 for multi-color paintings/stained glass with many internal segments).

Return ONLY a valid JSON object matching this schema (no markdown, no explanation):
{
  "kind": "artwork_trace",
  "cropBox": [20, 18, 60, 68],
  "detailLevel": 3,
  "recommendedGrid": { "style": "square", "spacingMm": 10, "radialSpokes": 16 },
  "gridModules": [],
  "lines": [],
  "circles": [],
  "rects": [],
  "polygons": [],
  "arcs": []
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
  if (/^#[0-9a-fA-F]{6}$/.test(cleaned) || /^#[0-9a-fA-F]{3}$/.test(cleaned)) {
    return cleaned.toLowerCase();
  }
  return undefined;
}

function sanitizeCropBox(raw) {
  if (!Array.isArray(raw) || raw.length < 4) return [0, 0, 100, 100];
  const x = clampCoord(raw[0], 0, 60) ?? 0;
  const y = clampCoord(raw[1], 0, 60) ?? 0;
  const w = clampCoord(raw[2], 35, 100 - x) ?? 100 - x;
  const h = clampCoord(raw[3], 35, 100 - y) ?? 100 - y;
  if (w < 35 || h < 35 || w * h < 2000) return [0, 0, 100, 100];
  return [x, y, w, h];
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

async function handleGalleryRoutes(request, env, url) {
  const db = env.GALLERY_DB;

  if (url.pathname === "/api/gallery" && request.method === "GET") {
    if (!db) {
      return jsonResponse({ ok: true, configured: false, items: [] });
    }
    const category = (url.searchParams.get("category") || "all").trim().toLowerCase();
    const limitRaw = Number(url.searchParams.get("limit") || 40);
    const limit = Math.max(1, Math.min(60, Number.isFinite(limitRaw) ? Math.round(limitRaw) : 40));

    try {
      const stmt =
        category !== "all" && GALLERY_CATEGORIES.has(category)
          ? db
              .prepare(
                `SELECT id, title, author_name, category, technique, image_data, status, likes, curator_note, created_at, reviewed_at
                 FROM gallery_artworks
                 WHERE status = 'approved' AND category = ?
                 ORDER BY created_at DESC
                 LIMIT ?`,
              )
              .bind(category, limit)
          : db
              .prepare(
                `SELECT id, title, author_name, category, technique, image_data, status, likes, curator_note, created_at, reviewed_at
                 FROM gallery_artworks
                 WHERE status = 'approved'
                 ORDER BY created_at DESC
                 LIMIT ?`,
              )
              .bind(limit);
      const { results } = await stmt.all();
      return jsonResponse({ ok: true, configured: true, items: results || [] });
    } catch (err) {
      return jsonResponse(
        { ok: false, error: "Gagal membaca Galeri Komunitas.", detail: String(err).slice(0, 180) },
        500,
      );
    }
  }

  if (url.pathname === "/api/gallery/submit" && request.method === "POST") {
    if (!db) {
      return jsonResponse(
        { ok: false, error: "Database Galeri Komunitas (D1 GALLERY_DB) belum terpasang." },
        503,
      );
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: "Body JSON tidak valid." }, 400);
    }
    const check = validateGalleryPayload(body);
    if (!check.ok) {
      return jsonResponse({ ok: false, error: check.error }, 400);
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    try {
      await db
        .prepare(
          `INSERT INTO gallery_artworks
           (id, title, author_name, category, technique, image_data, status, likes, curator_note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, '', ?)`,
        )
        .bind(
          id,
          check.data.title,
          check.data.authorName,
          check.data.category,
          check.data.technique,
          check.data.imageData,
          now,
        )
        .run();
      return jsonResponse({ ok: true, id, status: "pending" }, 201);
    } catch (err) {
      return jsonResponse(
        { ok: false, error: "Gagal menyimpan kiriman karya.", detail: String(err).slice(0, 180) },
        500,
      );
    }
  }

  if (url.pathname === "/api/gallery/like" && request.method === "POST") {
    if (!db) {
      return jsonResponse({ ok: false, error: "Database Galeri belum terpasang." }, 503);
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: "Body JSON tidak valid." }, 400);
    }
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    if (!id || id.length > 64) {
      return jsonResponse({ ok: false, error: "ID karya tidak valid." }, 400);
    }
    try {
      await db
        .prepare("UPDATE gallery_artworks SET likes = likes + 1 WHERE id = ? AND status = 'approved'")
        .bind(id)
        .run();
      const row = await db
        .prepare("SELECT likes FROM gallery_artworks WHERE id = ?")
        .bind(id)
        .first();
      return jsonResponse({ ok: true, id, likes: Number(row?.likes ?? 0) });
    } catch (err) {
      return jsonResponse({ ok: false, error: "Gagal mencatat suka.", detail: String(err).slice(0, 180) }, 500);
    }
  }

  if (url.pathname === "/api/gallery/admin/list" && request.method === "GET") {
    const auth = verifyAdminAuth(request, env);
    if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status);
    if (!db) {
      return jsonResponse({ ok: false, error: "Database D1 GALLERY_DB belum terpasang." }, 503);
    }
    const statusParam = (url.searchParams.get("status") || "pending").trim().toLowerCase();
    const allowedStatuses = new Set(["pending", "approved", "rejected"]);
    try {
      const listStmt = allowedStatuses.has(statusParam)
        ? db
            .prepare(
              `SELECT id, title, author_name, category, technique, image_data, status, likes, curator_note, created_at, reviewed_at
               FROM gallery_artworks
               WHERE status = ?
               ORDER BY created_at DESC
               LIMIT 60`,
            )
            .bind(statusParam)
        : db.prepare(
            `SELECT id, title, author_name, category, technique, image_data, status, likes, curator_note, created_at, reviewed_at
             FROM gallery_artworks
             ORDER BY created_at DESC
             LIMIT 60`,
          );
      const { results } = await listStmt.all();
      const countsRes = await db
        .prepare("SELECT status, COUNT(*) as total FROM gallery_artworks GROUP BY status")
        .all();
      const counts = { pending: 0, approved: 0, rejected: 0 };
      for (const row of countsRes.results || []) {
        if (row.status in counts) counts[row.status] = Number(row.total) || 0;
      }
      return jsonResponse({ ok: true, items: results || [], counts });
    } catch (err) {
      return jsonResponse({ ok: false, error: "Gagal memuat antrean kurasi.", detail: String(err).slice(0, 180) }, 500);
    }
  }

  if (url.pathname === "/api/gallery/admin/review" && request.method === "POST") {
    const auth = verifyAdminAuth(request, env);
    if (!auth.ok) return jsonResponse({ ok: false, error: auth.error }, auth.status);
    if (!db) {
      return jsonResponse({ ok: false, error: "Database D1 GALLERY_DB belum terpasang." }, 503);
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: "Body JSON tidak valid." }, 400);
    }
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    const action = typeof body?.action === "string" ? body.action.trim().toLowerCase() : "";
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 160) : "";

    if (!id || id.length > 64) {
      return jsonResponse({ ok: false, error: "ID karya tidak valid." }, 400);
    }
    if (!["approve", "reject", "delete"].includes(action)) {
      return jsonResponse({ ok: false, error: "Aksi kurasi harus approve, reject, atau delete." }, 400);
    }

    try {
      if (action === "delete") {
        await db.prepare("DELETE FROM gallery_artworks WHERE id = ?").bind(id).run();
        return jsonResponse({ ok: true, id, action: "delete" });
      }
      const nextStatus = action === "approve" ? "approved" : "rejected";
      const now = new Date().toISOString();
      await db
        .prepare("UPDATE gallery_artworks SET status = ?, curator_note = ?, reviewed_at = ? WHERE id = ?")
        .bind(nextStatus, note, now, id)
        .run();
      return jsonResponse({ ok: true, id, status: nextStatus });
    } catch (err) {
      return jsonResponse({ ok: false, error: "Gagal memperbarui status kurasi.", detail: String(err).slice(0, 180) }, 500);
    }
  }

  return jsonResponse({ ok: false, error: "Method atau endpoint galeri tidak ditemukan." }, 404);
}

let visitorTablesEnsured = false;

async function ensureVisitorTables(db) {
  if (visitorTablesEnsured) return;
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS visitor_presence (
        session_id TEXT PRIMARY KEY,
        last_seen INTEGER,
        country TEXT,
        city TEXT,
        device TEXT,
        current_view TEXT,
        created_at INTEGER
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS visitor_country_stats (
        country TEXT PRIMARY KEY,
        visit_count INTEGER NOT NULL DEFAULT 0,
        last_visit_at INTEGER
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS visitor_totals (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        total_visits INTEGER NOT NULL DEFAULT 0,
        today_date TEXT,
        today_visits INTEGER NOT NULL DEFAULT 0
      )`,
    ),
  ]);
  visitorTablesEnsured = true;
}

function getWibDateString(nowMs = Date.now()) {
  return new Date(nowMs + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function extractGeoInfo(request) {
  const cf = request.cf && typeof request.cf === "object" ? request.cf : {};
  const rawCountry = typeof cf.country === "string" ? cf.country.trim().toUpperCase() : "";
  const country = /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : "UN";
  const rawCity = typeof cf.city === "string" ? cf.city.trim().replace(/\s+/g, " ") : "";
  const city = rawCity.slice(0, 60);
  return { country, city };
}

async function readPresenceSnapshot(db, nowMs = Date.now()) {
  const onlineSince = nowMs - 180_000;
  const todayWib = getWibDateString(nowMs);

  const [onlineRow, totalsRow, countriesRes, recentRes] = await Promise.all([
    db.prepare("SELECT COUNT(*) as total FROM visitor_presence WHERE last_seen >= ?").bind(onlineSince).first(),
    db.prepare("SELECT total_visits, today_date, today_visits FROM visitor_totals WHERE id = 1").first(),
    db
      .prepare(
        `SELECT country, visit_count as visitCount, last_visit_at as lastVisitAt
         FROM visitor_country_stats
         ORDER BY visit_count DESC, last_visit_at DESC
         LIMIT 12`,
      )
      .all(),
    db
      .prepare(
        `SELECT country, city, device, current_view as currentView, last_seen as lastSeen
         FROM visitor_presence
         ORDER BY last_seen DESC
         LIMIT 8`,
      )
      .all(),
  ]);

  const onlineCount = Number(onlineRow?.total) || 0;
  const totalVisits = Number(totalsRow?.total_visits) || 0;
  const todayVisits = totalsRow?.today_date === todayWib ? Number(totalsRow?.today_visits) || 0 : 0;

  return {
    ok: true,
    configured: true,
    onlineCount,
    totalVisits,
    todayVisits,
    countries: countriesRes.results || [],
    recentVisitors: recentRes.results || [],
  };
}

async function handlePresenceRoutes(request, env) {
  const db = env.GALLERY_DB;
  if (!db) {
    return jsonResponse({
      ok: true,
      configured: false,
      onlineCount: 0,
      totalVisits: 0,
      todayVisits: 0,
      countries: [],
      recentVisitors: [],
    });
  }

  try {
    await ensureVisitorTables(db);
  } catch (err) {
    visitorTablesEnsured = false;
    return jsonResponse(
      { ok: false, error: "Gagal menyiapkan tabel statistik pengunjung.", detail: String(err).slice(0, 180) },
      500,
    );
  }

  if (request.method === "GET") {
    try {
      const snapshot = await readPresenceSnapshot(db);
      return jsonResponse(snapshot);
    } catch (err) {
      return jsonResponse(
        { ok: false, error: "Gagal memuat statistik pengunjung.", detail: String(err).slice(0, 180) },
        500,
      );
    }
  }

  if (request.method === "POST") {
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: "Body JSON tidak valid." }, 400);
    }

    const sessionId = typeof body?.sessionId === "string" ? body.sessionId.trim().slice(0, 80) : "";
    if (!sessionId) {
      return jsonResponse({ ok: false, error: "sessionId wajib diisi." }, 400);
    }

    const userAgent = request.headers.get("User-Agent") || "";
    const isBot = /(bot|crawl|spider|slurp|headless|phantom|puppeteer|playwright|selenium|curl|wget|python|requests|httpx|aiohttp|axios|node-fetch|go-http-client|java\/|lighthouse|pagespeed|gtmetrix|pingdom|uptimerobot|bingpreview|facebookexternalhit|twitterbot|whatsapp|telegrambot|discordbot|linkedinbot|semrush|ahrefs|mj12bot|yandex|baidu|duckduckbot|googlebot|applebot)/i.test(
      userAgent,
    );
    const now = Date.now();

    if (isBot) {
      try {
        const snapshot = await readPresenceSnapshot(db, now);
        return jsonResponse(snapshot);
      } catch (err) {
        return jsonResponse(
          { ok: false, error: "Gagal membaca statistik pengunjung.", detail: String(err).slice(0, 180) },
          500,
        );
      }
    }

    const rawView = typeof body?.view === "string" ? body.view.trim().toLowerCase().slice(0, 40) : "home";
    const currentView = rawView || "home";
    const rawDevice = typeof body?.device === "string" ? body.device.trim() : "";
    const device = rawDevice === "Mobile" ? "Mobile" : "Desktop";
    const isNewVisit = body?.isNewVisit === true;
    const { country, city } = extractGeoInfo(request);
    const todayWib = getWibDateString(now);

    try {
      const stmts = [
        db
          .prepare(
            `INSERT INTO visitor_presence (session_id, last_seen, country, city, device, current_view, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(session_id) DO UPDATE SET
               last_seen = excluded.last_seen,
               country = excluded.country,
               city = excluded.city,
               device = excluded.device,
               current_view = excluded.current_view`,
          )
          .bind(sessionId, now, country, city, device, currentView, now),
      ];

      if (isNewVisit) {
        stmts.push(
          db
            .prepare(
              `INSERT INTO visitor_country_stats (country, visit_count, last_visit_at)
               VALUES (?, 1, ?)
               ON CONFLICT(country) DO UPDATE SET
                 visit_count = visitor_country_stats.visit_count + 1,
                 last_visit_at = excluded.last_visit_at`,
            )
            .bind(country, now),
          db
            .prepare(
              `INSERT INTO visitor_totals (id, total_visits, today_date, today_visits)
               VALUES (1, 1, ?, 1)
               ON CONFLICT(id) DO UPDATE SET
                 total_visits = visitor_totals.total_visits + 1,
                 today_visits = CASE
                   WHEN visitor_totals.today_date = excluded.today_date THEN visitor_totals.today_visits + 1
                   ELSE 1
                 END,
                 today_date = excluded.today_date`,
            )
            .bind(todayWib),
        );
      }

      await db.batch(stmts);
      const snapshot = await readPresenceSnapshot(db, now);
      return jsonResponse(snapshot);
    } catch (err) {
      return jsonResponse(
        { ok: false, error: "Gagal menyimpan kehadiran pengunjung.", detail: String(err).slice(0, 180) },
        500,
      );
    }
  }

  return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
}

function notFoundResponse(request) {
  return new Response(request.method === "HEAD" ? null : "404 Not Found", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function assetExists(env, origin, pathname) {
  const probeUrl = new URL(origin);
  probeUrl.pathname = pathname;
  const probeRes = await env.ASSETS.fetch(new Request(probeUrl, { method: "HEAD" }));
  return probeRes.ok;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (
      (request.method === "GET" || request.method === "HEAD") &&
      (url.hostname === "nirmana.aispora.my.id" || url.hostname === "www.nirmanastudy.my.id")
    ) {
      return Response.redirect(`https://nirmanastudy.my.id${url.pathname}${url.search}`, 301);
    }

    if (url.pathname === "/api/presence") {
      return handlePresenceRoutes(request, env);
    }

    if (url.pathname === "/api/gallery" || url.pathname.startsWith("/api/gallery/")) {
      return handleGalleryRoutes(request, env, url);
    }

    if (url.pathname === "/api/ai-generate") {
      if (request.method !== "POST") {
        return jsonResponse({ ok: false, error: "Method not allowed" }, 405);
      }
      const apiKey = env.GEMINI_API_KEY;
      if (!apiKey) {
        return jsonResponse({ ok: false, fallbackLocal: true, error: "GEMINI_API_KEY tidak tersedia." }, 503);
      }
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ ok: false, error: "Body JSON tidak valid." }, 400);
      }
      const userPrompt = typeof body?.prompt === "string" ? body.prompt.trim().slice(0, 300) : "";
      if (!userPrompt) {
        return jsonResponse({ ok: false, error: "Prompt tidak boleh kosong." }, 400);
      }
      const sysPrompt = `Translate the user's Nirmana / Op-Art artwork request into ONLY a JSON recipe object with keys:
- "style": one of "opart-relief" | "diamond-gradient" | "illusion-wave" | "concentric-tunnel" | "radial-prism" | "folded-paper"
- "baseColor": 6-digit hex string (e.g. "#ef4444", "#3b82f6", "#f59e0b", "#10b981", "#18181b")
- "monochrome": boolean
- "density": one of "low" | "medium" | "high"
- "withShadows": boolean
- "title": short 2-5 word artwork title
User request: ${userPrompt}`;

      const model = (env.GEMINI_MODEL || DEFAULT_MODEL).trim();
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: sysPrompt }] }],
            generationConfig: { responseMimeType: "application/json" },
          }),
        });
        if (!res.ok) {
          return jsonResponse({ ok: false, fallbackLocal: true, error: `Gemini HTTP ${res.status}` }, 502);
        }
        const data = await res.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim() || "";
        const cleaned = rawText.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
        const parsed = JSON.parse(cleaned);
        const allowedStyles = new Set(["opart-relief", "diamond-gradient", "illusion-wave", "concentric-tunnel", "radial-prism", "folded-paper"]);
        const allowedDensities = new Set(["low", "medium", "high"]);
        const recipe = {
          style: allowedStyles.has(parsed.style) ? parsed.style : "opart-relief",
          baseColor: typeof parsed.baseColor === "string" && /^#[0-9a-fA-F]{6}$/.test(parsed.baseColor) ? parsed.baseColor.toLowerCase() : "#3b82f6",
          monochrome: Boolean(parsed.monochrome),
          density: allowedDensities.has(parsed.density) ? parsed.density : "medium",
          withShadows: parsed.withShadows !== false,
          seed: Date.now(),
          title: typeof parsed.title === "string" ? parsed.title.slice(0, 60) : undefined,
        };
        return jsonResponse({ ok: true, recipe, source: "ai" });
      } catch {
        return jsonResponse({ ok: false, fallbackLocal: true, error: "AI fallback ke generator lokal." }, 502);
      }
    }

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
        return jsonResponse({ ok: false, error: "AI tidak mengembalikan analisis untuk gambar ini." }, 422);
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
        return jsonResponse({ ok: false, error: "Format respon AI tidak dapat dibaca." }, 422);
      }

      const kind = parsed?.kind === "modular_grid" ? "modular_grid" : "artwork_trace";
      const cropBox = sanitizeCropBox(parsed?.cropBox);
      const detailLevel = Math.max(1, Math.min(5, Math.round(Number(parsed?.detailLevel) || 3)));

      const primitives =
        kind === "modular_grid"
          ? sanitizePrimitives(parsed, includeColors)
          : { lines: [], circles: [], rects: [], polygons: [], arcs: [] };
      const total =
        primitives.lines.length +
        primitives.circles.length +
        primitives.rects.length +
        primitives.polygons.length +
        primitives.arcs.length;

      // Jika Gemini memilih modular_grid tetapi tidak menghasilkan primitif yang valid,
      // otomatis alihkan ke artwork_trace agar hasil tetap akurat 100%!
      const effectiveKind = kind === "modular_grid" && total > 0 ? "modular_grid" : "artwork_trace";

      const rawGrid = parsed?.recommendedGrid;
      const allowedStyles = ["square", "diagonal", "isometric", "radial"];
      const allowedSpacings = [5, 10, 15, 20, 25, 30];
      let recommendedGrid = undefined;
      if (effectiveKind === "modular_grid" && rawGrid && typeof rawGrid === "object") {
        const style = allowedStyles.includes(rawGrid.style) ? rawGrid.style : "square";
        const rawSp = Number(rawGrid.spacingMm) || 10;
        const spacingMm = allowedSpacings.reduce((best, cur) =>
          Math.abs(cur - rawSp) < Math.abs(best - rawSp) ? cur : best, 10
        );
        const radialSpokes = Math.max(8, Math.min(48, Math.round((Number(rawGrid.radialSpokes) || 16) / 4) * 4));
        recommendedGrid = { style, spacingMm, radialSpokes };
      }

      return jsonResponse({
        ok: true,
        kind: effectiveKind,
        cropBox,
        detailLevel,
        primitives,
        total,
        recommendedGrid,
      });
    }

    if (url.pathname.startsWith("/api/")) {
      return jsonResponse({ ok: false, error: "Endpoint API tidak ditemukan." }, 404);
    }

    if (request.method === "GET" || request.method === "HEAD") {
      if (url.pathname.includes("//")) {
        return notFoundResponse(request);
      }

      if (url.pathname === "/") {
        const indexUrl = new URL("/index.html", url.origin);
        return env.ASSETS.fetch(new Request(indexUrl, request));
      }

      if (url.pathname === "/index.html" || url.pathname === "/index" || url.pathname === "/index/") {
        return Response.redirect(`${url.origin}/${url.search}`, 301);
      }

      const trimmedPath = url.pathname.replace(/\/+$/, "");
      if (trimmedPath && trimmedPath !== url.pathname && trimmedPath.endsWith(".html")) {
        if (await assetExists(env, url.origin, trimmedPath)) {
          return Response.redirect(`${url.origin}${trimmedPath}${url.search}`, 301);
        }
      }

      if (trimmedPath && !/\.[^/]+$/.test(trimmedPath)) {
        const htmlPath = `${trimmedPath}.html`;
        if (await assetExists(env, url.origin, htmlPath)) {
          return Response.redirect(`${url.origin}${htmlPath}${url.search}`, 301);
        }
      }
    }

    const assetRes = await env.ASSETS.fetch(request);
    return assetRes.status === 404 ? notFoundResponse(request) : assetRes;
  },
};
