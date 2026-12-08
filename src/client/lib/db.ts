import type { Category, Container, Item, SyncOp } from '../../shared/types';

const DB_NAME = 'findgel-local-v1';
const DB_VERSION = 2;

export interface LocalSnapshot {
  containers: Container[];
  items: Item[];
  categories: Category[];
  pendingOps: SyncOp[];
  lastSyncAt: number;
  lastContainerId: string | null;
  recentContainerIds: string[];
  presetsBootstrapped: boolean;
}

interface PendingOpRecord {
  opId: string;
  queuedAt: number;
  op: SyncOp;
}

interface MetaRecord {
  key: string;
  value: unknown;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openLocalDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('containers')) {
          db.createObjectStore('containers', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('items')) {
          db.createObjectStore('items', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('categories')) {
          db.createObjectStore('categories', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('pending_ops')) {
          const opsStore = db.createObjectStore('pending_ops', { keyPath: 'opId' });
          opsStore.createIndex('queuedAt', 'queuedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const EMPTY_SNAPSHOT: LocalSnapshot = {
  containers: [],
  items: [],
  categories: [],
  pendingOps: [],
  lastSyncAt: 0,
  lastContainerId: null,
  recentContainerIds: [],
  presetsBootstrapped: false,
};

export async function loadLocalSnapshot(): Promise<LocalSnapshot> {
  const db = await openLocalDb();
  if (!db) return { ...EMPTY_SNAPSHOT };

  try {
    const tx = db.transaction(
      ['containers', 'items', 'categories', 'pending_ops', 'meta'],
      'readonly',
    );
    const [containers, items, categories, pendingRecords, metaRecords] = await Promise.all([
      reqToPromise(tx.objectStore('containers').getAll() as IDBRequest<Container[]>),
      reqToPromise(tx.objectStore('items').getAll() as IDBRequest<Item[]>),
      reqToPromise(tx.objectStore('categories').getAll() as IDBRequest<Category[]>),
      reqToPromise(tx.objectStore('pending_ops').getAll() as IDBRequest<PendingOpRecord[]>),
      reqToPromise(tx.objectStore('meta').getAll() as IDBRequest<MetaRecord[]>),
    ]);

    pendingRecords.sort((a, b) => a.queuedAt - b.queuedAt);
    const metaMap = new Map(metaRecords.map((m) => [m.key, m.value]));
    const rawRecent = metaMap.get('recentContainerIds');
    const recentContainerIds = Array.isArray(rawRecent)
      ? rawRecent.filter((id): id is string => typeof id === 'string')
      : [];

    return {
      containers: containers ?? [],
      items: items ?? [],
      categories: categories ?? [],
      pendingOps: pendingRecords.map((r) => r.op),
      lastSyncAt:
        typeof metaMap.get('lastSyncAt') === 'number' ? (metaMap.get('lastSyncAt') as number) : 0,
      lastContainerId:
        typeof metaMap.get('lastContainerId') === 'string'
          ? (metaMap.get('lastContainerId') as string)
          : null,
      recentContainerIds,
      presetsBootstrapped: metaMap.get('presetsBootstrapped') === true,
    };
  } catch {
    return { ...EMPTY_SNAPSHOT };
  }
}

export async function persistRecords(
  containers: Container[],
  items: Item[],
  replaceAll = false,
  categories: Category[] = [],
): Promise<void> {
  const db = await openLocalDb();
  if (!db) return;

  try {
    const tx = db.transaction(['containers', 'items', 'categories'], 'readwrite');
    const cStore = tx.objectStore('containers');
    const iStore = tx.objectStore('items');
    const catStore = tx.objectStore('categories');

    if (replaceAll) {
      cStore.clear();
      iStore.clear();
      catStore.clear();
    }

    for (const c of containers) {
      cStore.put(c);
    }
    for (const i of items) {
      iStore.put(i);
    }
    for (const cat of categories) {
      catStore.put(cat);
    }
    await txDone(tx);
  } catch {
    // Best-effort local persistence; D1 remains durable source of truth.
  }
}

export async function enqueuePendingOps(ops: SyncOp[]): Promise<void> {
  const db = await openLocalDb();
  if (!db || ops.length === 0) return;

  try {
    const tx = db.transaction('pending_ops', 'readwrite');
    const store = tx.objectStore('pending_ops');
    let seq = Date.now() * 1000;
    for (const op of ops) {
      store.put({ opId: op.opId, queuedAt: seq++, op } satisfies PendingOpRecord);
    }
    await txDone(tx);
  } catch {
    // Ignore IDB quota errors cleanly
  }
}

export async function removePendingOps(opIds: string[]): Promise<void> {
  const db = await openLocalDb();
  if (!db || opIds.length === 0) return;

  try {
    const tx = db.transaction('pending_ops', 'readwrite');
    const store = tx.objectStore('pending_ops');
    for (const id of opIds) {
      store.delete(id);
    }
    await txDone(tx);
  } catch {
    // Ignore
  }
}

export async function saveMeta(key: string, value: unknown): Promise<void> {
  const db = await openLocalDb();
  if (!db) return;

  try {
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ key, value } satisfies MetaRecord);
    await txDone(tx);
  } catch {
    // Ignore
  }
}

export async function clearLocalCache(): Promise<void> {
  const db = await openLocalDb();
  if (!db) return;

  try {
    const tx = db.transaction(
      ['containers', 'items', 'categories', 'pending_ops', 'meta'],
      'readwrite',
    );
    tx.objectStore('containers').clear();
    tx.objectStore('items').clear();
    tx.objectStore('categories').clear();
    tx.objectStore('pending_ops').clear();
    tx.objectStore('meta').clear();
    await txDone(tx);
  } catch {
    // Ignore
  }
}
