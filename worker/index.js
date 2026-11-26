const DEFAULT_MODEL = "gemini-4-hydrogen";
const FALLBACK_MODEL = "gemini-3.5-flash-lite";
const MAX_BASE64_LEN = 5_500_000; // ~4 MB image payload cap

const VISION_SYSTEM_PROMPT = `You are a geometric vector reconstruction engine for Nirmana Studio (an Indonesian visual art & Op-Art vector app).
Analyze the uploaded photo or phone screenshot and extract ONLY the main geometric / Nirmana / Op-Art drawing.
CRITICAL RULES:
1. COMPLETELY IGNORE all non-artwork clutter: phone status bars, TikTok/Instagram/YouTube icons, like/comment/share counters, text captions, comment boxes, spiral notebook rings, fingers, desk backgrounds, paper shadows, and faint graph-paper background grids.
2. Reconstruct the core geometric pattern cleanly and mathematically in a normalized square coordinate space from 0 to 100 (place the artwork cleanly centered inside x: 10..90, y: 10..90).
3. For string-art, starburst, radial fan, or perspective line patterns (e.g. lines connecting points along edges/diagonals), output clean, exact straight line segments in "lines" with symmetrical spacing.
4. Keep total primitives concise and clean (typically 20 to 240 primitives).
5. Return ONLY a valid JSON object matching this exact schema (no markdown, no explanation):
{
  "lines": [[x1, y1, x2, y2]],
  "circles": [[cx, cy, r]],
  "rects": [[x, y, w, h]],
  "polygons": [[[x1, y1], [x2, y2], [x3, y3]]],
  "arcs": [[x1, y1, xm, ym, x2, y2]]
}`;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function clampCoord(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, Number(n.toFixed(2))));
}

function sanitizePrimitives(raw) {
  const out = { lines: [], circles: [], rects: [], polygons: [], arcs: [] };
  if (!raw || typeof raw !== "object") return out;

  if (Array.isArray(raw.lines)) {
    for (const item of raw.lines.slice(0, 300)) {
      if (!Array.isArray(item) || item.length < 4) continue;
      const [x1, y1, x2, y2] = item.map(clampCoord);
      if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
      if (Math.hypot(x2 - x1, y2 - y1) < 0.5) continue;
      out.lines.push([x1, y1, x2, y2]);
    }
  }

  if (Array.isArray(raw.circles)) {
    for (const item of raw.circles.slice(0, 80)) {
      if (!Array.isArray(item) || item.length < 3) continue;
      const [cx, cy, r] = item.map(clampCoord);
      if (cx === null || cy === null || r === null || r < 0.5) continue;
      out.circles.push([cx, cy, Math.min(50, r)]);
    }
  }

  if (Array.isArray(raw.rects)) {
    for (const item of raw.rects.slice(0, 120)) {
      if (!Array.isArray(item) || item.length < 4) continue;
      const [x, y, w, h] = item.map(clampCoord);
      if (x === null || y === null || w === null || h === null) continue;
      if (w < 0.5 || h < 0.5) continue;
      out.rects.push([x, y, w, h]);
    }
  }

  if (Array.isArray(raw.polygons)) {
    for (const poly of raw.polygons.slice(0, 80)) {
      if (!Array.isArray(poly) || poly.length < 3) continue;
      const pts = [];
      for (const pt of poly.slice(0, 40)) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        const x = clampCoord(pt[0]);
        const y = clampCoord(pt[1]);
        if (x !== null && y !== null) pts.push([x, y]);
      }
      if (pts.length >= 3) out.polygons.push(pts);
    }
  }

  if (Array.isArray(raw.arcs)) {
    for (const item of raw.arcs.slice(0, 80)) {
      if (!Array.isArray(item) || item.length < 6) continue;
      const [x1, y1, xm, ym, x2, y2] = item.map(clampCoord);
      if (
        x1 === null ||
        y1 === null ||
        xm === null ||
        ym === null ||
        x2 === null ||
        y2 === null
      ) {
        continue;
      }
      out.arcs.push([x1, y1, xm, ym, x2, y2]);
    }
  }

  return out;
}

async function callGeminiVision(apiKey, model, mimeType, imageBase64) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetch(endpoint, {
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
            { text: VISION_SYSTEM_PROMPT },
            {
              inline_data: {
                mime_type: mimeType,
                data: imageBase64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
      },
    }),
  });
  return res;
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
            error:
              "GEMINI_API_KEY belum dipasang di Cloudflare Worker Secrets. Tambahkan dulu di Cloudflare Dashboard → nirmana-studio → Settings → Variables and Secrets.",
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
      const allowedMimes = ["image/jpeg", "image/png", "image/webp"];

      if (!imageBase64 || imageBase64.length > MAX_BASE64_LEN) {
        return jsonResponse(
          { ok: false, error: "Ukuran gambar kosong atau terlalu besar (maks 4 MB)." },
          400,
        );
      }
      if (!allowedMimes.includes(mimeType)) {
        return jsonResponse(
          { ok: false, error: "Format gambar harus JPG, PNG, atau WebP." },
          400,
        );
      }

      const primaryModel = (env.GEMINI_MODEL || DEFAULT_MODEL).trim();
      let geminiRes = await callGeminiVision(apiKey, primaryModel, mimeType, imageBase64);

      if (!geminiRes.ok && [404, 429, 500, 502, 503, 504].includes(geminiRes.status) && primaryModel !== FALLBACK_MODEL) {
        geminiRes = await callGeminiVision(apiKey, FALLBACK_MODEL, mimeType, imageBase64);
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
        return jsonResponse(
          { ok: false, error: "AI tidak mengembalikan pola vektor untuk gambar ini." },
          422,
        );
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
        return jsonResponse(
          { ok: false, error: "Format respon AI tidak dapat dibaca sebagai vektor." },
          422,
        );
      }

      const primitives = sanitizePrimitives(parsed);
      const total =
        primitives.lines.length +
        primitives.circles.length +
        primitives.rects.length +
        primitives.polygons.length +
        primitives.arcs.length;

      if (total === 0) {
        return jsonResponse(
          {
            ok: false,
            error: "Tidak ada pola geometris yang terdeteksi. Coba foto/screenshot yang lebih jelas.",
          },
          422,
        );
      }

      return jsonResponse({ ok: true, primitives, total });
    }

    return env.ASSETS.fetch(request);
  },
};
