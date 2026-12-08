import { normalizeColorTone } from '../shared/colors';
import { slugify } from '../shared/normalize';
import { normalizeKeywordList, normalizeTag } from '../shared/presets';
import type {
  Category,
  Container,
  ExportBundle,
  Item,
  OpsBatchResponse,
  SyncOp,
  SyncResponse,
} from '../shared/types';
import { logSecurityEvent } from './auth';
import { normalizeMediaKey } from './media';

export const MAX_OPS_BATCH = 250;
export const MAX_IMPORT_RECORDS = 10_000;

const D1_BATCH_CHUNK_SIZE = 80;
const PROCESSED_OPS_RETENTION_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

const MAX_ID_LEN = 128;
const MAX_NAME_LEN = 160;
const MAX_DESC_LEN = 2000;
const MAX_UNIT_LEN = 40;
const MAX_ICON_LEN = 48;
const MAX_TAGS = 25;
const MAX_TAG_LEN = 40;
const MAX_KEYWORDS = 40;
const MAX_KEYWORD_LEN = 40;

const FTS_RESERVED_OPERATORS = new Set(['AND', 'OR', 'NOT', 'NEAR']);

interface ContainerRow {
  id: string;
  parent_id: string | null;
  name: string;
  slug: string;
  description: string;
  icon: string;
  color: string;
  image_key: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

interface ItemRow {
  id: string;
  container_id: string | null;
  name: string;
  quantity: number;
  unit: string;
  description: string;
  tags_json: string;
  tags_text: string;
  image_key: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

interface CategoryRow {
  id: string;
  name: string;
  icon: string;
  default_container_id: string | null;
  default_tags_json: string;
  keywords_json: string;
  sort_order: number;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

function sanitizeId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_ID_LEN) return null;
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return null;
  return trimmed;
}

function sanitizeOptionalId(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  return sanitizeId(raw);
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\0/g, '').trim().slice(0, maxLen);
}

function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const cleaned = normalizeTag(entry).slice(0, MAX_TAG_LEN);
    if (cleaned) {
      unique.add(cleaned);
      if (unique.size >= MAX_TAGS) break;
    }
  }
  return [...unique];
}

function sanitizeKeywords(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return normalizeKeywordList(
    raw
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => entry.slice(0, MAX_KEYWORD_LEN)),
  ).slice(0, MAX_KEYWORDS);
}

function sanitizeTimestamp(raw: unknown, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.floor(num);
}

async function runBatchChunks(db: D1Database, statements: D1PreparedStatement[]): Promise<void> {
  for (let i = 0; i < statements.length; i += D1_BATCH_CHUNK_SIZE) {
    const chunk = statements.slice(i, i + D1_BATCH_CHUNK_SIZE);
    if (chunk.length > 0) {
      await db.batch(chunk);
    }
  }
}

function mapContainer(row: ContainerRow): Container {
  return {
    id: row.id,
    parentId: row.parent_id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    icon: row.icon,
    color: row.color,
    imageKey: row.image_key,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function mapItem(row: ItemRow): Item {
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(row.tags_json);
    if (Array.isArray(parsed)) {
      tags = parsed.filter((t): t is string => typeof t === 'string');
    }
  } catch {
    tags = [];
  }

  return {
    id: row.id,
    containerId: row.container_id,
    name: row.name,
    quantity: row.quantity,
    unit: row.unit,
    description: row.description,
    tags,
    imageKey: row.image_key,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function parseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((t): t is string => typeof t === 'string');
    }
  } catch {
    // ignore invalid json
  }
  return [];
}

function mapCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    defaultContainerId: row.default_container_id,
    defaultTags: parseStringArray(row.default_tags_json),
    keywords: parseStringArray(row.keywords_json),
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

/**
 * Checks via SQLite Recursive CTE whether setting `parentId` on `containerId`
 * would introduce a cycle in the container tree.
 */
export async function wouldCreateCycleSql(
  db: D1Database,
  containerId: string,
  newParentId: string | null,
): Promise<boolean> {
  if (!newParentId) return false;
  if (containerId === newParentId) return true;

  const result = await db
    .prepare(
      `WITH RECURSIVE ancestors(id, depth) AS (
         SELECT parent_id, 1 FROM containers WHERE id = ?1 AND deleted_at IS NULL
         UNION ALL
         SELECT c.parent_id, a.depth + 1
         FROM containers c
         INNER JOIN ancestors a ON c.id = a.id
         WHERE c.parent_id IS NOT NULL AND c.deleted_at IS NULL AND a.depth < 64
       )
       SELECT 1 AS hit FROM ancestors WHERE id = ?2 LIMIT 1`,
    )
    .bind(newParentId, containerId)
    .first<{ hit: number }>();

  return Boolean(result?.hit);
}

export async function getSyncDelta(db: D1Database, since: number): Promise<SyncResponse> {
  const serverTime = Date.now();
  const fullSync = !Number.isFinite(since) || since <= 0;

  const [containersResult, itemsResult, categoriesResult] = await Promise.all([
    fullSync
      ? db
          .prepare('SELECT * FROM containers WHERE deleted_at IS NULL ORDER BY updated_at ASC')
          .all<ContainerRow>()
      : db
          .prepare('SELECT * FROM containers WHERE updated_at > ?1 ORDER BY updated_at ASC')
          .bind(since)
          .all<ContainerRow>(),
    fullSync
      ? db
          .prepare('SELECT * FROM items WHERE deleted_at IS NULL ORDER BY updated_at ASC')
          .all<ItemRow>()
      : db
          .prepare('SELECT * FROM items WHERE updated_at > ?1 ORDER BY updated_at ASC')
          .bind(since)
          .all<ItemRow>(),
    fullSync
      ? db
          .prepare(
            'SELECT * FROM categories WHERE deleted_at IS NULL ORDER BY sort_order ASC, name ASC',
          )
          .all<CategoryRow>()
      : db
          .prepare('SELECT * FROM categories WHERE updated_at > ?1 ORDER BY updated_at ASC')
          .bind(since)
          .all<CategoryRow>(),
  ]);

  return {
    serverTime,
    fullSync,
    containers: (containersResult.results ?? []).map(mapContainer),
    items: (itemsResult.results ?? []).map(mapItem),
    categories: (categoriesResult.results ?? []).map(mapCategory),
  };
}

export async function applyOpsBatch(db: D1Database, ops: SyncOp[]): Promise<OpsBatchResponse> {
  const applied: string[] = [];
  const skipped: string[] = [];
  const rejected: Array<{ opId: string; reason: string }> = [];

  const boundedOps = ops.slice(0, MAX_OPS_BATCH);
  if (boundedOps.length > 0) {
    // Prune processed_ops older than 30 days opportunistically
    await db
      .prepare('DELETE FROM processed_ops WHERE applied_at < ?1')
      .bind(Date.now() - PROCESSED_OPS_RETENTION_MS)
      .run();
  }

  for (const op of boundedOps) {
    const opId = sanitizeId(op?.opId);
    if (!op || !opId) {
      continue;
    }

    const existing = await db
      .prepare('SELECT op_id FROM processed_ops WHERE op_id = ?1')
      .bind(opId)
      .first<{ op_id: string }>();

    if (existing) {
      skipped.push(opId);
      continue;
    }

    const now = Date.now();

    try {
      switch (op.type) {
        case 'container.upsert': {
          const c = op.payload;
          const id = sanitizeId(c?.id);
          const name = sanitizeText(c?.name, MAX_NAME_LEN);
          const parentId = sanitizeOptionalId(c?.parentId);
          if (!id || !name) {
            rejected.push({ opId, reason: 'INVALID_CONTAINER' });
            continue;
          }
          if (await wouldCreateCycleSql(db, id, parentId)) {
            rejected.push({ opId, reason: 'CYCLE_DETECTED' });
            continue;
          }
          const ts = Math.max(sanitizeTimestamp(c.updatedAt, now), now);
          const slugSource = sanitizeText(c.slug, MAX_NAME_LEN);
          const slug = slugSource ? slugify(slugSource) : slugify(name);
          const color = normalizeColorTone(c.color) ?? '';
          const imageKey = normalizeMediaKey(c.imageKey);
          await db
            .prepare(
              `INSERT INTO containers (id, parent_id, name, slug, description, icon, color, image_key, created_at, updated_at, deleted_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
               ON CONFLICT(id) DO UPDATE SET
                 parent_id = excluded.parent_id,
                 name = excluded.name,
                 slug = excluded.slug,
                 description = excluded.description,
                 icon = excluded.icon,
                 color = excluded.color,
                 image_key = excluded.image_key,
                 updated_at = excluded.updated_at,
                 deleted_at = excluded.deleted_at
               WHERE excluded.updated_at >= containers.updated_at`,
            )
            .bind(
              id,
              parentId,
              name,
              slug,
              sanitizeText(c.description, MAX_DESC_LEN),
              sanitizeText(c.icon, MAX_ICON_LEN),
              color,
              imageKey,
              sanitizeTimestamp(c.createdAt, ts),
              ts,
              c.deletedAt ? sanitizeTimestamp(c.deletedAt, ts) : null,
            )
            .run();
          break;
        }

        case 'container.move': {
          const id = sanitizeId(op.payload?.id);
          const parentId = sanitizeOptionalId(op.payload?.parentId);
          if (!id) {
            rejected.push({ opId, reason: 'INVALID_CONTAINER' });
            continue;
          }
          if (await wouldCreateCycleSql(db, id, parentId)) {
            rejected.push({ opId, reason: 'CYCLE_DETECTED' });
            continue;
          }
          const ts = Math.max(sanitizeTimestamp(op.payload?.updatedAt, now), now);
          await db
            .prepare(
              `UPDATE containers
               SET parent_id = ?1, updated_at = ?2
               WHERE id = ?3 AND updated_at <= ?2`,
            )
            .bind(parentId, ts, id)
            .run();
          break;
        }

        case 'container.delete': {
          const id = sanitizeId(op.payload?.id);
          if (!id) {
            rejected.push({ opId, reason: 'INVALID_CONTAINER' });
            continue;
          }
          const strategy = op.payload?.strategy === 'cascade' ? 'cascade' : 'reparent';
          const ts = Math.max(sanitizeTimestamp(op.payload?.deletedAt, now), now);
          const target = await db
            .prepare('SELECT parent_id FROM containers WHERE id = ?1')
            .bind(id)
            .first<{ parent_id: string | null }>();

          if (strategy === 'cascade') {
            await db.batch([
              db
                .prepare(
                  `WITH RECURSIVE subtree(id, depth) AS (
                     SELECT id, 0 FROM containers WHERE id = ?1
                     UNION ALL
                     SELECT c.id, s.depth + 1
                     FROM containers c
                     INNER JOIN subtree s ON c.parent_id = s.id
                     WHERE s.depth < 64
                   )
                   UPDATE items
                   SET deleted_at = ?2, updated_at = ?2
                   WHERE container_id IN (SELECT id FROM subtree) AND deleted_at IS NULL`,
                )
                .bind(id, ts),
              db
                .prepare(
                  `WITH RECURSIVE subtree(id, depth) AS (
                     SELECT id, 0 FROM containers WHERE id = ?1
                     UNION ALL
                     SELECT c.id, s.depth + 1
                     FROM containers c
                     INNER JOIN subtree s ON c.parent_id = s.id
                     WHERE s.depth < 64
                   )
                   UPDATE categories
                   SET default_container_id = NULL, updated_at = ?2
                   WHERE default_container_id IN (SELECT id FROM subtree) AND deleted_at IS NULL`,
                )
                .bind(id, ts),
              db
                .prepare(
                  `WITH RECURSIVE subtree(id, depth) AS (
                     SELECT id, 0 FROM containers WHERE id = ?1
                     UNION ALL
                     SELECT c.id, s.depth + 1
                     FROM containers c
                     INNER JOIN subtree s ON c.parent_id = s.id
                     WHERE s.depth < 64
                   )
                   UPDATE containers
                   SET deleted_at = ?2, updated_at = ?2
                   WHERE id IN (SELECT id FROM subtree) AND deleted_at IS NULL`,
                )
                .bind(id, ts),
            ]);
          } else {
            const fallbackParent = target?.parent_id ?? null;
            await db.batch([
              db
                .prepare(
                  'UPDATE containers SET parent_id = ?1, updated_at = ?2 WHERE parent_id = ?3 AND deleted_at IS NULL',
                )
                .bind(fallbackParent, ts, id),
              db
                .prepare(
                  'UPDATE items SET container_id = ?1, updated_at = ?2 WHERE container_id = ?3 AND deleted_at IS NULL',
                )
                .bind(fallbackParent, ts, id),
              db
                .prepare(
                  'UPDATE categories SET default_container_id = NULL, updated_at = ?1 WHERE default_container_id = ?2 AND deleted_at IS NULL',
                )
                .bind(ts, id),
              db
                .prepare('UPDATE containers SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2')
                .bind(ts, id),
            ]);
          }
          break;
        }

        case 'item.upsert': {
          const item = op.payload;
          const id = sanitizeId(item?.id);
          const name = sanitizeText(item?.name, MAX_NAME_LEN);
          const containerId = sanitizeOptionalId(item?.containerId);
          if (!id || !name) {
            rejected.push({ opId, reason: 'INVALID_ITEM' });
            continue;
          }
          const ts = Math.max(sanitizeTimestamp(item.updatedAt, now), now);
          const cleanTags = sanitizeTags(item.tags);
          const qty = Math.min(1_000_000, Math.max(0, Math.floor(Number(item.quantity) || 0)));
          const imageKey = normalizeMediaKey(item.imageKey);
          await db
            .prepare(
              `INSERT INTO items (id, container_id, name, quantity, unit, description, tags_json, tags_text, image_key, created_at, updated_at, deleted_at)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
               ON CONFLICT(id) DO UPDATE SET
                 container_id = excluded.container_id,
                 name = excluded.name,
                 quantity = excluded.quantity,
                 unit = excluded.unit,
                 description = excluded.description,
                 tags_json = excluded.tags_json,
                 tags_text = excluded.tags_text,
                 image_key = excluded.image_key,
                 updated_at = excluded.updated_at,
                 deleted_at = excluded.deleted_at
               WHERE excluded.updated_at >= items.updated_at`,
            )
            .bind(
              id,
              containerId,
              name,
              qty,
              sanitizeText(item.unit, MAX_UNIT_LEN),
              sanitizeText(item.description, MAX_DESC_LEN),
              JSON.stringify(cleanTags),
              cleanTags.join(' '),
              imageKey,
              sanitizeTimestamp(item.createdAt, ts),
              ts,
              item.deletedAt ? sanitizeTimestamp(item.deletedAt, ts) : null,
            )
            .run();
          break;
        }

        case 'item.move': {
          const id = sanitizeId(op.payload?.id);
          const containerId = sanitizeOptionalId(op.payload?.containerId);
          if (!id) {
            rejected.push({ opId, reason: 'INVALID_ITEM' });
            continue;
          }
          const ts = Math.max(sanitizeTimestamp(op.payload?.updatedAt, now), now);
          await db
            .prepare(
              'UPDATE items SET container_id = ?1, updated_at = ?2 WHERE id = ?3 AND updated_at <= ?2',
            )
            .bind(containerId, ts, id)
            .run();
          break;
        }

        case 'item.quantity': {
          const id = sanitizeId(op.payload?.id);
          if (!id) {
            rejected.push({ opId, reason: 'INVALID_ITEM' });
            continue;
          }
          const ts = Math.max(sanitizeTimestamp(op.payload?.updatedAt, now), now);
          const qty = Math.min(
            1_000_000,
            Math.max(0, Math.floor(Number(op.payload?.quantity) || 0)),
          );
          await db
            .prepare(
              'UPDATE items SET quantity = ?1, updated_at = ?2 WHERE id = ?3 AND updated_at <= ?2',
            )
            .bind(qty, ts, id)
            .run();
          break;
        }

        case 'item.delete': {
          const id = sanitizeId(op.payload?.id);
          if (!id) {
            rejected.push({ opId, reason: 'INVALID_ITEM' });
            continue;
          }
          const ts = Math.max(sanitizeTimestamp(op.payload?.deletedAt, now), now);
          await db
            .prepare('UPDATE items SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2')
            .bind(ts, id)
            .run();
          break;
        }

        case 'category.upsert': {
          const cat = op.payload;
          const id = sanitizeId(cat?.id);
          const name = sanitizeText(cat?.name, MAX_NAME_LEN);
          const defaultContainerId = sanitizeOptionalId(cat?.defaultContainerId);
          if (!id || !name) {
            rejected.push({ opId, reason: 'INVALID_CATEGORY' });
            continue;
          }
          const ts = Math.max(sanitizeTimestamp(cat.updatedAt, now), now);
          const cleanTags = sanitizeTags(cat.defaultTags);
          const cleanKeywords = sanitizeKeywords(cat.keywords);
          const sortOrder = Math.min(
            100_000,
            Math.max(-100_000, Math.floor(Number(cat.sortOrder) || 0)),
          );
          await db
            .prepare(
              `INSERT INTO categories (
                 id, name, icon, default_container_id, default_tags_json, keywords_json,
                 sort_order, created_at, updated_at, deleted_at
               )
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
               ON CONFLICT(id) DO UPDATE SET
                 name = excluded.name,
                 icon = excluded.icon,
                 default_container_id = excluded.default_container_id,
                 default_tags_json = excluded.default_tags_json,
                 keywords_json = excluded.keywords_json,
                 sort_order = excluded.sort_order,
                 updated_at = excluded.updated_at,
                 deleted_at = excluded.deleted_at
               WHERE excluded.updated_at >= categories.updated_at`,
            )
            .bind(
              id,
              name,
              sanitizeText(cat.icon, MAX_ICON_LEN) || 'tag',
              defaultContainerId,
              JSON.stringify(cleanTags),
              JSON.stringify(cleanKeywords),
              sortOrder,
              sanitizeTimestamp(cat.createdAt, ts),
              ts,
              cat.deletedAt ? sanitizeTimestamp(cat.deletedAt, ts) : null,
            )
            .run();
          break;
        }

        case 'category.delete': {
          const id = sanitizeId(op.payload?.id);
          if (!id) {
            rejected.push({ opId, reason: 'INVALID_CATEGORY' });
            continue;
          }
          const ts = Math.max(sanitizeTimestamp(op.payload?.deletedAt, now), now);
          await db
            .prepare('UPDATE categories SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2')
            .bind(ts, id)
            .run();
          break;
        }

        default: {
          rejected.push({ opId, reason: 'UNKNOWN_OP_TYPE' });
          continue;
        }
      }

      await db
        .prepare('INSERT OR IGNORE INTO processed_ops (op_id, applied_at) VALUES (?1, ?2)')
        .bind(opId, now)
        .run();
      applied.push(opId);
    } catch {
      logSecurityEvent('ops_apply_failed', { opType: String(op.type) });
      rejected.push({
        opId,
        reason: 'APPLY_FAILED',
      });
    }
  }

  return {
    serverTime: Date.now(),
    applied,
    skipped,
    rejected,
  };
}

/**
 * Server-side FTS5 accent-insensitive search for external/API/large-dataset queries.
 * Strips FTS5 syntax characters and handles syntax edge cases gracefully.
 */
export async function searchItemsFts(
  db: D1Database,
  rawQuery: string,
  limit = 50,
): Promise<Item[]> {
  const tokens = rawQuery
    .slice(0, 200)
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/["'*:^(){}\[\]\\+-]/g, '').trim())
    .filter((t) => t.length > 0 && !FTS_RESERVED_OPERATORS.has(t.toUpperCase()))
    .slice(0, 8);

  if (tokens.length === 0) return [];

  const matchExpr = tokens.map((t) => `"${t}"*`).join(' AND ');
  try {
    const rows = await db
      .prepare(
        `SELECT i.*
         FROM items i
         INNER JOIN items_fts f ON f.rowid = i.rowid
         WHERE items_fts MATCH ?1 AND i.deleted_at IS NULL
         ORDER BY rank
         LIMIT ?2`,
      )
      .bind(matchExpr, Math.min(Math.max(limit, 1), 200))
      .all<ItemRow>();

    return (rows.results ?? []).map(mapItem);
  } catch {
    return [];
  }
}

export async function exportAll(db: D1Database): Promise<ExportBundle> {
  const [containersRes, itemsRes, categoriesRes] = await Promise.all([
    db
      .prepare('SELECT * FROM containers WHERE deleted_at IS NULL ORDER BY created_at ASC')
      .all<ContainerRow>(),
    db
      .prepare('SELECT * FROM items WHERE deleted_at IS NULL ORDER BY created_at ASC')
      .all<ItemRow>(),
    db
      .prepare(
        'SELECT * FROM categories WHERE deleted_at IS NULL ORDER BY sort_order ASC, name ASC',
      )
      .all<CategoryRow>(),
  ]);

  return {
    version: 1,
    exportedAt: Date.now(),
    containers: (containersRes.results ?? []).map(mapContainer),
    items: (itemsRes.results ?? []).map(mapItem),
    categories: (categoriesRes.results ?? []).map(mapCategory),
  };
}

export async function importBundle(
  db: D1Database,
  bundle: ExportBundle,
): Promise<{ containersImported: number; itemsImported: number }> {
  const now = Date.now();
  let containersImported = 0;
  let itemsImported = 0;

  // Collect existing container IDs so FK references never fail mid-import
  const existingContainersRes = await db.prepare('SELECT id FROM containers').all<{ id: string }>();
  const validContainerIds = new Set<string>(
    (existingContainersRes.results ?? []).map((row) => row.id),
  );

  // Pass 1: upsert containers without parent_id in D1 batches
  const containerInsertStmts: D1PreparedStatement[] = [];
  const pendingParents: Array<{ id: string; parentId: string }> = [];

  for (const c of bundle.containers ?? []) {
    const id = sanitizeId(c?.id);
    const name = sanitizeText(c?.name, MAX_NAME_LEN);
    if (!id || !name) continue;
    const slugSource = sanitizeText(c.slug, MAX_NAME_LEN);
    const slug = slugSource ? slugify(slugSource) : slugify(name);

    validContainerIds.add(id);
    containerInsertStmts.push(
      db
        .prepare(
          `INSERT INTO containers (id, parent_id, name, slug, description, icon, color, image_key, created_at, updated_at, deleted_at)
           VALUES (?1, NULL, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULL)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             slug = excluded.slug,
             description = excluded.description,
             icon = excluded.icon,
             color = excluded.color,
             image_key = excluded.image_key,
             updated_at = excluded.updated_at,
             deleted_at = NULL`,
        )
        .bind(
          id,
          name,
          slug,
          sanitizeText(c.description, MAX_DESC_LEN),
          sanitizeText(c.icon, MAX_ICON_LEN),
          normalizeColorTone(c.color) ?? '',
          normalizeMediaKey(c.imageKey),
          sanitizeTimestamp(c.createdAt, now),
          now,
        ),
    );
    const parentId = sanitizeOptionalId(c.parentId);
    if (parentId) {
      pendingParents.push({ id, parentId });
    }
    containersImported += 1;
  }

  await runBatchChunks(db, containerInsertStmts);

  // Pass 2: link parent_id after cycle verification
  for (const link of pendingParents) {
    if (!validContainerIds.has(link.parentId)) continue;
    if (await wouldCreateCycleSql(db, link.id, link.parentId)) continue;
    await db
      .prepare('UPDATE containers SET parent_id = ?1, updated_at = ?2 WHERE id = ?3')
      .bind(link.parentId, now, link.id)
      .run();
  }

  // Pass 3: upsert items in D1 batches with validated FK references
  const itemStmts: D1PreparedStatement[] = [];
  for (const item of bundle.items ?? []) {
    const id = sanitizeId(item?.id);
    const name = sanitizeText(item?.name, MAX_NAME_LEN);
    if (!id || !name) continue;
    const rawContainerId = sanitizeOptionalId(item.containerId);
    const safeContainerId =
      rawContainerId && validContainerIds.has(rawContainerId) ? rawContainerId : null;
    const cleanTags = sanitizeTags(item.tags);
    const qty = Math.min(1_000_000, Math.max(0, Math.floor(Number(item.quantity) || 0)));

    itemStmts.push(
      db
        .prepare(
          `INSERT INTO items (id, container_id, name, quantity, unit, description, tags_json, tags_text, image_key, created_at, updated_at, deleted_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, NULL)
           ON CONFLICT(id) DO UPDATE SET
             container_id = excluded.container_id,
             name = excluded.name,
             quantity = excluded.quantity,
             unit = excluded.unit,
             description = excluded.description,
             tags_json = excluded.tags_json,
             tags_text = excluded.tags_text,
             image_key = excluded.image_key,
             updated_at = excluded.updated_at,
             deleted_at = NULL`,
        )
        .bind(
          id,
          safeContainerId,
          name,
          qty,
          sanitizeText(item.unit, MAX_UNIT_LEN),
          sanitizeText(item.description, MAX_DESC_LEN),
          JSON.stringify(cleanTags),
          cleanTags.join(' '),
          normalizeMediaKey(item.imageKey),
          sanitizeTimestamp(item.createdAt, now),
          now,
        ),
    );
    itemsImported += 1;
  }
  await runBatchChunks(db, itemStmts);

  // Pass 4: upsert categories in D1 batches with validated default_container_id
  const categoryStmts: D1PreparedStatement[] = [];
  for (const cat of bundle.categories ?? []) {
    const id = sanitizeId(cat?.id);
    const name = sanitizeText(cat?.name, MAX_NAME_LEN);
    if (!id || !name) continue;
    const rawDefaultId = sanitizeOptionalId(cat.defaultContainerId);
    const safeDefaultId = rawDefaultId && validContainerIds.has(rawDefaultId) ? rawDefaultId : null;
    const cleanTags = sanitizeTags(cat.defaultTags);
    const cleanKeywords = sanitizeKeywords(cat.keywords);
    const sortOrder = Math.min(100_000, Math.max(-100_000, Math.floor(Number(cat.sortOrder) || 0)));

    categoryStmts.push(
      db
        .prepare(
          `INSERT INTO categories (
             id, name, icon, default_container_id, default_tags_json, keywords_json,
             sort_order, created_at, updated_at, deleted_at
           )
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULL)
           ON CONFLICT(id) DO UPDATE SET
             name = excluded.name,
             icon = excluded.icon,
             default_container_id = excluded.default_container_id,
             default_tags_json = excluded.default_tags_json,
             keywords_json = excluded.keywords_json,
             sort_order = excluded.sort_order,
             updated_at = excluded.updated_at,
             deleted_at = NULL`,
        )
        .bind(
          id,
          name,
          sanitizeText(cat.icon, MAX_ICON_LEN) || 'tag',
          safeDefaultId,
          JSON.stringify(cleanTags),
          JSON.stringify(cleanKeywords),
          sortOrder,
          sanitizeTimestamp(cat.createdAt, now),
          now,
        ),
    );
  }
  await runBatchChunks(db, categoryStmts);

  return { containersImported, itemsImported };
}
