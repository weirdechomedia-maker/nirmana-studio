/**
 * Konfigurasi tautan dukungan pengembangan (Donate for Dev) & Google OAuth.
 * Catatan: Google OAuth Web Client ID bersifat publik (bukan API secret).
 * Anda bisa mengisinya lewat environment variable VITE_GOOGLE_CLIENT_ID
 * di Cloudflare Pages / .env.local, atau langsung di field default di bawah.
 */
export const SUPPORT_CONFIG = {
  donateUrl: "https://ko-fi.com/nirmanastudio",
  donatePlatformLabel: "Ko-fi",
  paypalUrl: "https://paypal.me/bimsaljianshah",
  ecosystemName: "Nirmana Studio",
  ecosystemUrl: "https://nirmanastudy.my.id",
  appDomain: "nirmanastudy.my.id",
  qrisImageUrl: "/qris-aispora-nirmana.png",
  qrisDisplayName: "NIRMANA STUDIO",
  qrisRegisteredName: "M.NURDIN",
  qrisNmid: "ID1026646108211",
  googleClientId: (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? "1042387947818-nm2msolnuqa1h7qv4gla939j9j9l4va7.apps.googleusercontent.com",
} as const;
