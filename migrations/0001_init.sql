-- Findgel D1 (SQLite) initial schema
-- Supports unlimited nested containers, full-text Spanish search (FTS5),
-- delta synchronization with tombstones, idempotent mutation replay, and WebAuthn Passkeys.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS containers (
  id TEXT PRIMARY KEY NOT NULL,
  parent_id TEXT REFERENCES containers(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '',
  image_key TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_containers_parent ON containers(parent_id);
CREATE INDEX IF NOT EXISTS idx_containers_updated ON containers(updated_at);
CREATE INDEX IF NOT EXISTS idx_containers_slug ON containers(slug);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY NOT NULL,
  container_id TEXT REFERENCES containers(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  unit TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  tags_text TEXT NOT NULL DEFAULT '',
  image_key TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_items_container ON items(container_id);
CREATE INDEX IF NOT EXISTS idx_items_updated ON items(updated_at);

-- Server-side accent-insensitive Spanish FTS5 index
CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(
  name,
  description,
  tags_text,
  content='items',
  content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 1'
);

CREATE TRIGGER IF NOT EXISTS items_ai AFTER INSERT ON items BEGIN
  INSERT INTO items_fts(rowid, name, description, tags_text)
  VALUES (new.rowid, new.name, new.description, new.tags_text);
END;

CREATE TRIGGER IF NOT EXISTS items_ad AFTER DELETE ON items BEGIN
  INSERT INTO items_fts(items_fts, rowid, name, description, tags_text)
  VALUES ('delete', old.rowid, old.name, old.description, old.tags_text);
END;

CREATE TRIGGER IF NOT EXISTS items_au AFTER UPDATE ON items BEGIN
  INSERT INTO items_fts(items_fts, rowid, name, description, tags_text)
  VALUES ('delete', old.rowid, old.name, old.description, old.tags_text);
  INSERT INTO items_fts(rowid, name, description, tags_text)
  VALUES (new.rowid, new.name, new.description, new.tags_text);
END;

-- Idempotency table for offline-first optimistic mutation replay
CREATE TABLE IF NOT EXISTS processed_ops (
  op_id TEXT PRIMARY KEY NOT NULL,
  applied_at INTEGER NOT NULL
);

-- Single-owner WebAuthn Passkeys (per Modern Web Guidance Passkey Registration schema)
CREATE TABLE IF NOT EXISTS auth_credentials (
  id TEXT PRIMARY KEY NOT NULL,
  passkey_user_id TEXT NOT NULL,
  credential_public_key TEXT NOT NULL,
  credential_type TEXT NOT NULL DEFAULT 'public-key',
  credential_device_type TEXT NOT NULL DEFAULT 'singleDevice',
  credential_backed_up INTEGER NOT NULL DEFAULT 0,
  aaguid TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT 'Passkey',
  transports_json TEXT NOT NULL DEFAULT '[]',
  counter INTEGER NOT NULL DEFAULT 0,
  registered_at INTEGER NOT NULL,
  last_used_at INTEGER
);

CREATE TABLE IF NOT EXISTS auth_challenges (
  id TEXT PRIMARY KEY NOT NULL,
  challenge TEXT NOT NULL,
  flow TEXT NOT NULL,
  expected_uv TEXT NOT NULL DEFAULT 'preferred',
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_challenges_expires ON auth_challenges(expires_at);
