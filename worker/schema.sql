-- Cloudflare D1 Schema untuk Galeri Komunitas Terkurasi — Nirmana Studio (v38.0)
-- Jalankan sekali di PRoot:
--   npx wrangler d1 execute nirmana-gallery --remote --file=worker/schema.sql

CREATE TABLE IF NOT EXISTS gallery_artworks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  author_name TEXT NOT NULL,
  category TEXT NOT NULL,
  technique TEXT NOT NULL DEFAULT '',
  image_data TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  likes INTEGER NOT NULL DEFAULT 0,
  curator_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_gallery_status_created
  ON gallery_artworks (status, created_at DESC);
