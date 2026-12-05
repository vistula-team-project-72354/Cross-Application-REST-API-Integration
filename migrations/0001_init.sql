-- Migration number: 0001 	 2026-12-05T00:00:00.000Z
-- Own product catalogue + cached snapshot of the partner's catalogue.

CREATE TABLE IF NOT EXISTS products (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  category    TEXT,
  price       REAL    NOT NULL,
  currency    TEXT    NOT NULL DEFAULT 'EUR',
  stock       INTEGER NOT NULL DEFAULT 0,
  description TEXT,
  created_at  TEXT    NOT NULL,
  updated_at  TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_products_name     ON products(name);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);

-- Last successful response from the partner API, used as the fallback when the
-- partner is unreachable. The Cache API is a no-op on *.workers.dev, so the
-- snapshot lives in the database instead.
CREATE TABLE IF NOT EXISTS external_snapshot (
  source       TEXT PRIMARY KEY,
  payload      TEXT NOT NULL,
  partner_info TEXT,
  fetched_at   TEXT NOT NULL
);
