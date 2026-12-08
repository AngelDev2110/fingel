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

  const containersResult = fullSync
    ? await db
        .prepare('SELECT * FROM containers WHERE deleted_at IS NULL ORDER BY updated_at ASC')
        .all<ContainerRow>()
    : await db
        .prepare('SELECT * FROM containers WHERE updated_at > ?1 ORDER BY updated_at ASC')
        .bind(since)
        .all<ContainerRow>();

  const itemsResult = fullSync
    ? await db
        .prepare('SELECT * FROM items WHERE deleted_at IS NULL ORDER BY updated_at ASC')
        .all<ItemRow>()
    : await db
        .prepare('SELECT * FROM items WHERE updated_at > ?1 ORDER BY updated_at ASC')
        .bind(since)
        .all<ItemRow>();

  const categoriesResult = fullSync
    ? await db
        .prepare(
          'SELECT * FROM categories WHERE deleted_at IS NULL ORDER BY sort_order ASC, name ASC',
        )
        .all<CategoryRow>()
    : await db
        .prepare('SELECT * FROM categories WHERE updated_at > ?1 ORDER BY updated_at ASC')
        .bind(since)
        .all<CategoryRow>();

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

  for (const op of ops) {
    if (!op || typeof op.opId !== 'string' || !op.opId) {
      continue;
    }

    const existing = await db
      .prepare('SELECT op_id FROM processed_ops WHERE op_id = ?1')
      .bind(op.opId)
      .first<{ op_id: string }>();

    if (existing) {
      skipped.push(op.opId);
      continue;
    }

    const now = Date.now();

    try {
      switch (op.type) {
        case 'container.upsert': {
          const c = op.payload;
          if (!c.id || !c.name.trim()) {
            rejected.push({ opId: op.opId, reason: 'INVALID_CONTAINER' });
            continue;
          }
          if (await wouldCreateCycleSql(db, c.id, c.parentId)) {
            rejected.push({ opId: op.opId, reason: 'CYCLE_DETECTED' });
            continue;
          }
          const ts = Math.max(c.updatedAt || now, now);
          const slug = c.slug?.trim() ? slugify(c.slug) : slugify(c.name);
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
              c.id,
              c.parentId,
              c.name.trim(),
              slug,
              c.description ?? '',
              c.icon ?? '',
              c.color ?? '',
              c.imageKey ?? null,
              c.createdAt || ts,
              ts,
              c.deletedAt ?? null,
            )
            .run();
          break;
        }

        case 'container.move': {
          const { id, parentId, updatedAt } = op.payload;
          if (await wouldCreateCycleSql(db, id, parentId)) {
            rejected.push({ opId: op.opId, reason: 'CYCLE_DETECTED' });
            continue;
          }
          const ts = Math.max(updatedAt || now, now);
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
          const { id, deletedAt, strategy } = op.payload;
          const ts = Math.max(deletedAt || now, now);
          const target = await db
            .prepare('SELECT parent_id FROM containers WHERE id = ?1')
            .bind(id)
            .first<{ parent_id: string | null }>();

          if (strategy === 'cascade') {
            await db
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
              .bind(id, ts)
              .run();

            await db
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
              .bind(id, ts)
              .run();

            await db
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
              .bind(id, ts)
              .run();
          } else {
            const fallbackParent = target?.parent_id ?? null;
            await db
              .prepare(
                'UPDATE containers SET parent_id = ?1, updated_at = ?2 WHERE parent_id = ?3 AND deleted_at IS NULL',
              )
              .bind(fallbackParent, ts, id)
              .run();
            await db
              .prepare(
                'UPDATE items SET container_id = ?1, updated_at = ?2 WHERE container_id = ?3 AND deleted_at IS NULL',
              )
              .bind(fallbackParent, ts, id)
              .run();
            await db
              .prepare(
                'UPDATE categories SET default_container_id = NULL, updated_at = ?1 WHERE default_container_id = ?2 AND deleted_at IS NULL',
              )
              .bind(ts, id)
              .run();
            await db
              .prepare('UPDATE containers SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2')
              .bind(ts, id)
              .run();
          }
          break;
        }

        case 'item.upsert': {
          const item = op.payload;
          if (!item.id || !item.name.trim()) {
            rejected.push({ opId: op.opId, reason: 'INVALID_ITEM' });
            continue;
          }
          const ts = Math.max(item.updatedAt || now, now);
          const cleanTags = Array.isArray(item.tags)
            ? item.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
            : [];
          const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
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
              item.id,
              item.containerId,
              item.name.trim(),
              qty,
              item.unit ?? '',
              item.description ?? '',
              JSON.stringify(cleanTags),
              cleanTags.join(' '),
              item.imageKey ?? null,
              item.createdAt || ts,
              ts,
              item.deletedAt ?? null,
            )
            .run();
          break;
        }

        case 'item.move': {
          const { id, containerId, updatedAt } = op.payload;
          const ts = Math.max(updatedAt || now, now);
          await db
            .prepare(
              'UPDATE items SET container_id = ?1, updated_at = ?2 WHERE id = ?3 AND updated_at <= ?2',
            )
            .bind(containerId, ts, id)
            .run();
          break;
        }

        case 'item.quantity': {
          const { id, quantity, updatedAt } = op.payload;
          const ts = Math.max(updatedAt || now, now);
          const qty = Math.max(0, Math.floor(Number(quantity) || 0));
          await db
            .prepare(
              'UPDATE items SET quantity = ?1, updated_at = ?2 WHERE id = ?3 AND updated_at <= ?2',
            )
            .bind(qty, ts, id)
            .run();
          break;
        }

        case 'item.delete': {
          const { id, deletedAt } = op.payload;
          const ts = Math.max(deletedAt || now, now);
          await db
            .prepare('UPDATE items SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2')
            .bind(ts, id)
            .run();
          break;
        }

        case 'category.upsert': {
          const cat = op.payload;
          if (!cat.id || !cat.name.trim()) {
            rejected.push({ opId: op.opId, reason: 'INVALID_CATEGORY' });
            continue;
          }
          const ts = Math.max(cat.updatedAt || now, now);
          const cleanTags = [...new Set((cat.defaultTags ?? []).map(normalizeTag).filter(Boolean))];
          const cleanKeywords = normalizeKeywordList(cat.keywords ?? []);
          const sortOrder = Math.floor(Number(cat.sortOrder) || 0);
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
              cat.id,
              cat.name.trim(),
              cat.icon?.trim() || 'tag',
              cat.defaultContainerId ?? null,
              JSON.stringify(cleanTags),
              JSON.stringify(cleanKeywords),
              sortOrder,
              cat.createdAt || ts,
              ts,
              cat.deletedAt ?? null,
            )
            .run();
          break;
        }

        case 'category.delete': {
          const { id, deletedAt } = op.payload;
          const ts = Math.max(deletedAt || now, now);
          await db
            .prepare('UPDATE categories SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2')
            .bind(ts, id)
            .run();
          break;
        }
      }

      await db
        .prepare('INSERT OR IGNORE INTO processed_ops (op_id, applied_at) VALUES (?1, ?2)')
        .bind(op.opId, now)
        .run();
      applied.push(op.opId);
    } catch (err) {
      rejected.push({
        opId: op.opId,
        reason: err instanceof Error ? err.message : 'APPLY_FAILED',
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
 */
export async function searchItemsFts(
  db: D1Database,
  rawQuery: string,
  limit = 50,
): Promise<Item[]> {
  const tokens = rawQuery
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/["'*:^()]/g, '').trim())
    .filter(Boolean);

  if (tokens.length === 0) return [];

  const matchExpr = tokens.map((t) => `"${t}"*`).join(' AND ');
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

  // Insert containers first without parent_id to satisfy FK constraints regardless of array order,
  // then link parent_id in a second pass after verifying no cycles.
  for (const c of bundle.containers ?? []) {
    if (!c?.id || !c?.name?.trim()) continue;
    await db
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
        c.id,
        c.name.trim(),
        c.slug?.trim() ? slugify(c.slug) : slugify(c.name),
        c.description ?? '',
        c.icon ?? '',
        c.color ?? '',
        c.imageKey ?? null,
        c.createdAt || now,
        now,
      )
      .run();
    containersImported += 1;
  }

  for (const c of bundle.containers ?? []) {
    if (!c?.id || !c.parentId) continue;
    if (await wouldCreateCycleSql(db, c.id, c.parentId)) continue;
    await db
      .prepare('UPDATE containers SET parent_id = ?1, updated_at = ?2 WHERE id = ?3')
      .bind(c.parentId, now, c.id)
      .run();
  }

  for (const item of bundle.items ?? []) {
    if (!item?.id || !item?.name?.trim()) continue;
    const cleanTags = Array.isArray(item.tags)
      ? item.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
      : [];
    const qty = Math.max(0, Math.floor(Number(item.quantity) || 0));
    await db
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
        item.id,
        item.containerId ?? null,
        item.name.trim(),
        qty,
        item.unit ?? '',
        item.description ?? '',
        JSON.stringify(cleanTags),
        cleanTags.join(' '),
        item.imageKey ?? null,
        item.createdAt || now,
        now,
      )
      .run();
    itemsImported += 1;
  }

  for (const cat of bundle.categories ?? []) {
    if (!cat?.id || !cat?.name?.trim()) continue;
    const cleanTags = [...new Set((cat.defaultTags ?? []).map(normalizeTag).filter(Boolean))];
    const cleanKeywords = normalizeKeywordList(cat.keywords ?? []);
    const sortOrder = Math.floor(Number(cat.sortOrder) || 0);
    await db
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
        cat.id,
        cat.name.trim(),
        cat.icon?.trim() || 'tag',
        cat.defaultContainerId ?? null,
        JSON.stringify(cleanTags),
        JSON.stringify(cleanKeywords),
        sortOrder,
        cat.createdAt || now,
        now,
      )
      .run();
  }

  return { containersImported, itemsImported };
}
