import type { NirmanaDocument } from "../types/document";
import { buildCleanSvgString, getSafeFilename } from "./exportArtwork";

function renderSvgToImage(svgString: string): Promise<HTMLImageElement> {
  const blob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Gagal merender frame timelapse."));
    };
    img.src = url;
  });
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function pickSupportedMimeType(): { mimeType: string; ext: string } {
  const candidates = [
    { mimeType: "video/mp4;codecs=avc1", ext: "mp4" },
    { mimeType: "video/mp4", ext: "mp4" },
    { mimeType: "video/webm;codecs=vp9", ext: "webm" },
    { mimeType: "video/webm;codecs=vp8", ext: "webm" },
    { mimeType: "video/webm", ext: "webm" },
  ];
  if (typeof MediaRecorder === "undefined") {
    return { mimeType: "", ext: "webm" };
  }
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
  }
  return { mimeType: "", ext: "webm" };
}

/**
 * Merekam proses pembuatan karya Nirmana dari objek pertama hingga selesai
 * menjadi video timelapse (MP4/WebM) siap unggah ke TikTok, Reels, atau Shorts.
 */
export async function exportDocumentAsTimelapse(
  doc: NirmanaDocument,
  onProgress?: (percent: number) => void,
): Promise<void> {
  if (typeof MediaRecorder === "undefined") {
    throw new Error("Browser ini belum mendukung perekaman video (MediaRecorder).");
  }

  const visibleLayerIds = new Set(
    doc.layers.filter((l) => l.visible).map((l) => l.id),
  );
  const visibleObjects = doc.objects.filter(
    (o) => !o.layerId || visibleLayerIds.has(o.layerId),
  );
  if (visibleObjects.length === 0) {
    throw new Error("Kanvas masih kosong — buat beberapa objek dulu untuk merekam timelapse.");
  }

  const { width, height, background } = doc.settings;
  const maxArtSide = 760;
  const scale = maxArtSide / Math.max(width, height);
  const artW = Math.max(120, Math.round(width * scale));
  const artH = Math.max(120, Math.round(height * scale));

  const padSide = 44;
  const padTop = 44;
  const padBottom = 76;
  // Dimensi genap agar encoder video MP4/WebM stabil di semua HP.
  const totalW = Math.ceil((artW + padSide * 2) / 2) * 2;
  const totalH = Math.ceil((artH + padTop + padBottom) / 2) * 2;

  const canvas = document.createElement("canvas");
  canvas.width = totalW;
  canvas.height = totalH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D tidak tersedia.");

  const { mimeType, ext } = pickSupportedMimeType();
  const stream = canvas.captureStream(30);
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_800_000 })
    : new MediaRecorder(stream, { videoBitsPerSecond: 2_800_000 });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stoppedPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType || "video/webm" }));
    };
    recorder.onerror = () => reject(new Error("Gagal merekam video timelapse."));
  });

  const drawFrame = (artImg: HTMLImageElement | null, progressRatio: number) => {
    // Latar gelap studio elegan
    ctx.fillStyle = "#121417";
    ctx.fillRect(0, 0, totalW, totalH);

    // Kertas karya
    ctx.fillStyle = background || "#ffffff";
    ctx.fillRect(padSide, padTop, artW, artH);
    if (artImg) {
      ctx.drawImage(artImg, padSide, padTop, artW, artH);
    }

    // Progress bar tipis di bawah karya
    const barY = padTop + artH + 14;
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(padSide, barY, artW, 3);
    ctx.fillStyle = "#d8f36a";
    ctx.fillRect(padSide, barY, Math.round(artW * progressRatio), 3);

    // Label judul & watermark halus
    const textY = padTop + artH + 46;
    ctx.fillStyle = "#f3f4f6";
    ctx.font = "600 15px 'DM Sans', system-ui, sans-serif";
    ctx.textAlign = "left";
    const title = (doc.settings.name || "Untitled Nirmana").slice(0, 28);
    ctx.fillText(title, padSide, textY);

    ctx.fillStyle = "#a3e635";
    ctx.font = "600 12px ui-monospace, Menlo, monospace";
    ctx.textAlign = "right";
    ctx.fillText("nirmana.aispora.my.id", totalW - padSide, textY);
  };

  // Tentukan jumlah frame agar durasi video ~5-8 detik (sangat pas untuk TikTok/Reels).
  const totalObj = visibleObjects.length;
  const maxSteps = 56;
  const stepSize = Math.max(1, Math.ceil(totalObj / maxSteps));
  const counts: number[] = [0];
  for (let c = stepSize; c < totalObj; c += stepSize) {
    counts.push(c);
  }
  if (counts[counts.length - 1] !== totalObj) {
    counts.push(totalObj);
  }

  const frameDelayMs = Math.max(70, Math.min(180, Math.round(5200 / counts.length)));

  recorder.start(250);
  try {
    for (let i = 0; i < counts.length; i++) {
      const count = counts[i];
      const partialDoc: NirmanaDocument = {
        ...doc,
        objects: visibleObjects.slice(0, count),
      };
      const svg = buildCleanSvgString(partialDoc);
      const img = await renderSvgToImage(svg);
      drawFrame(img, count / totalObj);
      onProgress?.(Math.round(((i + 1) / counts.length) * 92));
      await waitMs(frameDelayMs);
    }

    // Tahan hasil akhir selama 1.6 detik supaya penonton bisa menikmati karya jadinya.
    onProgress?.(98);
    await waitMs(1600);
  } finally {
    recorder.stop();
  }

  const videoBlob = await stoppedPromise;
  onProgress?.(100);

  const url = URL.createObjectURL(videoBlob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${getSafeFilename(doc.settings.name)}-timelapse.${ext}`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 2500);
}
