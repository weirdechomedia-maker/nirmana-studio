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

const GIS_SCRIPT_URL = "https://accounts.google.com/gsi/client";
const OAUTH_SCOPES =
  "openid email profile https://www.googleapis.com/auth/drive.file";
const CLOUD_FOLDER_NAME = "Nirmana Studio Cloud";
const CLOUD_BACKUP_FILE = "nirmana-studio-backup.json";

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

  const tokenResp = await new Promise<TokenResponse>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: trimmedId,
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
    client.requestAccessToken({ prompt: "consent" });
  });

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

export function signOutGoogle(accessToken?: string): void {
  if (accessToken && window.google?.accounts?.oauth2) {
    try {
      window.google.accounts.oauth2.revoke(accessToken);
    } catch {
      // ignore revoke errors
    }
  }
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
    throw new Error("Gagal mengakses Google Drive. Coba login ulang.");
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
    throw new Error("Gagal membuat folder Nirmana Studio Cloud di Google Drive.");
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

export async function backupProjectsToDrive(
  accessToken: string,
  documents: NirmanaDocument[],
): Promise<{ count: number; updatedAt: string }> {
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
      throw new Error("Gagal memperbarui backup di Google Drive.");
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
      throw new Error("Gagal mengunggah backup baru ke Google Drive.");
    }
  }

  return { count: documents.length, updatedAt: now };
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
    throw new Error("Gagal mengunduh backup dari Google Drive.");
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
