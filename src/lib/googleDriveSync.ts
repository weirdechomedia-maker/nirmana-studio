import type { NirmanaDocument } from "../types/document";

export interface GoogleUserProfile {
  name: string;
  email: string;
  picture?: string;
}

export interface GoogleAuthSession {
  accessToken: string;
  expiresAt: number;
  user: GoogleUserProfile;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: TokenResponse) => void;
            error_callback?: (err: { type?: string }) => void;
          }) => TokenClient;
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

type GoogleOauth2 = NonNullable<
  NonNullable<NonNullable<Window["google"]>["accounts"]>["oauth2"]
>;

const GIS_SCRIPT_URL = "https://accounts.google.com/gsi/client";
const OAUTH_SCOPES =
  "openid email profile https://www.googleapis.com/auth/drive.file";
const CLOUD_FOLDER_NAME = "Nirmana Studio Cloud";
const CLOUD_BACKUP_FILE = "nirmana-studio-backup.json";
export const GOOGLE_SESSION_STORAGE_KEY = "nirmana_google_session_v1";
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // hapus sesi yang kedaluwarsa lebih dari 7 hari

let gisLoadPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error("Gagal memuat Google Sign-In. Periksa koneksi internet Anda."));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export function saveGoogleSession(session: GoogleAuthSession): void {
  try {
    window.localStorage.setItem(
      GOOGLE_SESSION_STORAGE_KEY,
      JSON.stringify(session),
    );
  } catch {
    // ignore storage errors
  }
}

export function loadStoredGoogleSession(): GoogleAuthSession | null {
  try {
    const raw = window.localStorage.getItem(GOOGLE_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GoogleAuthSession> | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.accessToken !== "string" || !parsed.accessToken) {
      return null;
    }
    if (
      typeof parsed.expiresAt !== "number" ||
      !Number.isFinite(parsed.expiresAt)
    ) {
      return null;
    }
    // Bersihkan sesi lama agar localStorage tidak menumpuk token mati.
    if (parsed.expiresAt < Date.now() - SESSION_MAX_AGE_MS) {
      clearStoredGoogleSession();
      return null;
    }
    const user = parsed.user as Partial<GoogleUserProfile> | undefined;
    if (!user || typeof user.email !== "string") return null;
    return {
      accessToken: parsed.accessToken,
      expiresAt: parsed.expiresAt,
      user: {
        name:
          typeof user.name === "string" && user.name
            ? user.name
            : "Pengguna Google",
        email: user.email,
        picture:
          typeof user.picture === "string" ? user.picture : undefined,
      },
    };
  } catch {
    return null;
  }
}

export function clearStoredGoogleSession(): void {
  try {
    window.localStorage.removeItem(GOOGLE_SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function requestGoogleAccessToken(
  oauth2: GoogleOauth2,
  clientId: string,
  prompt: string,
): Promise<TokenResponse> {
  return new Promise<TokenResponse>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: OAUTH_SCOPES,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(
            new Error(
              resp.error_description || resp.error || "Login Google dibatalkan.",
            ),
          );
          return;
        }
        resolve(resp);
      },
      error_callback: () => {
        reject(new Error("Popup Login Google ditutup atau diblokir browser."));
      },
    });
    client.requestAccessToken({ prompt });
  });
}

async function buildGoogleSessionFromToken(
  tokenResp: TokenResponse,
): Promise<GoogleAuthSession> {
  const accessToken = tokenResp.access_token as string;
  const expiresIn = tokenResp.expires_in ?? 3500;

  const profileRes = await fetch(
    "https://www.googleapis.com/oauth2/v3/userinfo",
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!profileRes.ok) {
    throw new Error("Gagal mengambil profil akun Google.");
  }

  const profileJson = (await profileRes.json()) as {
    name?: string;
    email?: string;
    picture?: string;
  };

  return {
    accessToken,
    expiresAt: Date.now() + expiresIn * 1000,
    user: {
      name: profileJson.name || "Pengguna Google",
      email: profileJson.email || "",
      picture: profileJson.picture,
    },
  };
}

export async function signInWithGoogle(
  clientId: string,
): Promise<GoogleAuthSession> {
  const trimmedId = clientId.trim();
  if (!trimmedId) {
    throw new Error("Google OAuth Client ID belum dikonfigurasi.");
  }

  await loadGoogleIdentityScript();

  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error("Google Identity Services tidak tersedia di browser ini.");
  }

  const tokenResp = await requestGoogleAccessToken(oauth2, trimmedId, "consent");
  const session = await buildGoogleSessionFromToken(tokenResp);
  saveGoogleSession(session);
  return session;
}

export async function refreshGoogleAccessToken(
  clientId: string,
): Promise<{ accessToken: string; expiresAt: number }> {
  const trimmedId = clientId.trim();
  if (!trimmedId) {
    throw new Error("Google OAuth Client ID belum dikonfigurasi.");
  }

  await loadGoogleIdentityScript();

  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error("Google Identity Services tidak tersedia di browser ini.");
  }

  let tokenResp: TokenResponse;
  try {
    // Coba perpanjang token tanpa popup bila grant masih aktif.
    tokenResp = await requestGoogleAccessToken(oauth2, trimmedId, "");
  } catch {
    // Fallback: munculkan pemilihan akun bila sesi Google perlu dipilih ulang.
    tokenResp = await requestGoogleAccessToken(
      oauth2,
      trimmedId,
      "select_account",
    );
  }

  return {
    accessToken: tokenResp.access_token as string,
    expiresAt: Date.now() + (tokenResp.expires_in ?? 3500) * 1000,
  };
}

export function signOutGoogle(accessToken?: string): void {
  if (accessToken && window.google?.accounts?.oauth2) {
    try {
      window.google.accounts.oauth2.revoke(accessToken);
    } catch {
      // ignore revoke errors
    }
  }
}

function driveApiError(detail: string, status: number): Error {
  // Pesan ke UI dibuat ramah; detail teknis hanya untuk konsol pengembang.
  console.warn(`[googleDriveSync] Drive API HTTP ${status}: ${detail}`);
  const error = new Error(
    "Gagal terhubung ke Google Drive. Silakan coba lagi atau masuk ulang.",
  ) as Error & { status?: number; detail?: string };
  error.status = status;
  error.detail = detail;
  return error;
}

async function findOrCreateCloudFolder(accessToken: string): Promise<string> {
  const q = encodeURIComponent(
    `name='${CLOUD_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=1`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!searchRes.ok) {
    throw driveApiError(
      "Gagal mengakses Google Drive. Coba login ulang.",
      searchRes.status,
    );
  }
  const searchData = (await searchRes.json()) as {
    files?: { id: string; name: string }[];
  };
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0].id;
  }

  const createRes = await fetch("https://www.googleapis.com/drive/v3/files", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: CLOUD_FOLDER_NAME,
      mimeType: "application/vnd.google-apps.folder",
    }),
  });
  if (!createRes.ok) {
    throw driveApiError(
      "Gagal membuat folder Nirmana Studio Cloud di Google Drive.",
      createRes.status,
    );
  }
  const folder = (await createRes.json()) as { id: string };
  return folder.id;
}

async function findBackupFileId(
  accessToken: string,
  folderId: string,
): Promise<string | null> {
  const q = encodeURIComponent(
    `name='${CLOUD_BACKUP_FILE}' and '${folderId}' in parents and trashed=false`,
  );
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,modifiedTime)&pageSize=1`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { files?: { id: string }[] };
  return data.files?.[0]?.id ?? null;
}

async function findProjectPngFileId(
  accessToken: string,
  folderId: string,
  projectId: string,
  filename: string,
): Promise<string | null> {
  const safeId = projectId.replace(/'/g, "");
  const qByProp = encodeURIComponent(
    `'${folderId}' in parents and mimeType='image/png' and appProperties has { key='nirmanaProjectId' and value='${safeId}' } and trashed=false`,
  );
  const resProp = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${qByProp}&fields=files(id)&pageSize=1`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (resProp.ok) {
    const data = (await resProp.json()) as { files?: { id: string }[] };
    if (data.files && data.files.length > 0) return data.files[0].id;
  }

  const safeName = filename.replace(/'/g, "");
  const qByName = encodeURIComponent(
    `name='${safeName}' and '${folderId}' in parents and mimeType='image/png' and trashed=false`,
  );
  const resName = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${qByName}&fields=files(id)&pageSize=1`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!resName.ok) return null;
  const nameData = (await resName.json()) as { files?: { id: string }[] };
  return nameData.files?.[0]?.id ?? null;
}

async function uploadProjectPngToDrive(
  accessToken: string,
  folderId: string,
  doc: NirmanaDocument,
): Promise<boolean> {
  const { getSafeFilename, renderDocumentToPngBlob } = await import("./exportArtwork");
  const pngBlob = await renderDocumentToPngBlob(doc, 140, 1400);
  const filename = `${getSafeFilename(doc.settings.name || "untitled-nirmana")}.png`;
  const existingId = await findProjectPngFileId(
    accessToken,
    folderId,
    doc.id,
    filename,
  );

  if (existingId) {
    const patchRes = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=media`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "image/png",
        },
        body: pngBlob,
      },
    );
    return patchRes.ok;
  }

  const boundary = "nirmana_png_boundary_2026";
  const metadata = JSON.stringify({
    name: filename,
    parents: [folderId],
    mimeType: "image/png",
    appProperties: {
      nirmanaProjectId: doc.id,
    },
  });
  const multipartBlob = new Blob([
    `--${boundary}
Content-Type: application/json; charset=UTF-8

${metadata}
--${boundary}
Content-Type: image/png

`,
    pngBlob,
    `
--${boundary}--`,
  ]);

  const createRes = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: multipartBlob,
    },
  );
  return createRes.ok;
}

export async function backupProjectsToDrive(
  accessToken: string,
  documents: NirmanaDocument[],
): Promise<{ count: number; pngCount: number; updatedAt: string }> {
  const folderId = await findOrCreateCloudFolder(accessToken);
  const existingFileId = await findBackupFileId(accessToken, folderId);

  const now = new Date().toISOString();
  const payload = JSON.stringify({
    format: "nirmana-studio-cloud",
    version: 1,
    updatedAt: now,
    documents,
  });

  if (existingFileId) {
    const patchRes = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=media`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: payload,
      },
    );
    if (!patchRes.ok) {
      throw driveApiError(
        "Gagal memperbarui backup di Google Drive.",
        patchRes.status,
      );
    }
  } else {
    const boundary = "nirmana_cloud_boundary_2026";
    const metadata = JSON.stringify({
      name: CLOUD_BACKUP_FILE,
      parents: [folderId],
      mimeType: "application/json",
    });
    const multipartBody =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadata}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/json\r\n\r\n` +
      `${payload}\r\n` +
      `--${boundary}--`;

    const createRes = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      },
    );
    if (!createRes.ok) {
      throw driveApiError(
        "Gagal mengunggah backup baru ke Google Drive.",
        createRes.status,
      );
    }
  }

  let pngCount = 0;
  for (const doc of documents) {
    try {
      const ok = await uploadProjectPngToDrive(accessToken, folderId, doc);
      if (ok) pngCount++;
    } catch (err) {
      console.warn("[googleDriveSync] Gagal mengunggah PNG proyek:", doc.id, err);
    }
  }

  return { count: documents.length, pngCount, updatedAt: now };
}

export async function restoreProjectsFromDrive(
  accessToken: string,
): Promise<NirmanaDocument[]> {
  const folderId = await findOrCreateCloudFolder(accessToken);
  const fileId = await findBackupFileId(accessToken, folderId);
  if (!fileId) {
    throw new Error("Belum ada file backup di folder Nirmana Studio Cloud.");
  }

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!res.ok) {
    throw driveApiError(
      "Gagal mengunduh backup dari Google Drive.",
      res.status,
    );
  }

  const parsed = (await res.json()) as {
    format?: string;
    documents?: unknown;
  };
  if (
    parsed.format !== "nirmana-studio-cloud" ||
    !Array.isArray(parsed.documents)
  ) {
    throw new Error("Format file backup Google Drive tidak valid.");
  }

  return parsed.documents.filter(
    (item): item is NirmanaDocument =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as NirmanaDocument).id === "string" &&
      typeof (item as NirmanaDocument).settings?.name === "string" &&
      Array.isArray((item as NirmanaDocument).objects),
  );
}
