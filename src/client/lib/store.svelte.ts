import { buildCategoryTagToneMap, resolveTagTone, type ColorToneKey } from '../../shared/colors';
import { resolveContainerIconKey, type ContainerIconKey } from '../../shared/icons';
import { generateId, normalizeSearch, uniqueSlug } from '../../shared/normalize';
import {
  createInitialCategories,
  findMissingPresetCategories,
  normalizeKeywordList,
  normalizeTag,
  STARTER_HOME_LOCATIONS,
  tagCanonicalKey,
} from '../../shared/presets';
import { collectTagDictionary, type TagSuggestion } from '../../shared/suggest';
import {
  buildContainerIndex,
  getDescendantIds,
  wouldCreateCycle,
  type ContainerIndex,
  type ContainerNode,
} from '../../shared/tree';
import type {
  AuthStatus,
  Category,
  Container,
  ExportBundle,
  Item,
  SyncOp,
} from '../../shared/types';
import {
  deleteRemoteMedia,
  fetchExportBundle,
  fetchSyncDelta,
  getAuthStatus,
  getMediaStatus,
  logoutAllSessions,
  logoutSession,
  pushOpsBatch,
  uploadImportBundle,
} from './api';
import {
  clearLocalCache,
  enqueuePendingOps,
  loadLocalSnapshot,
  persistRecords,
  removePendingOps,
  saveMeta,
} from './db';
import { clearPrivateMediaCache } from './media-cache';
import { InventorySearchEngine } from './search';
import {
  formatQuantityBadge,
  formatQuantityDetail,
  UndoHistory,
  type QuantityBadgeSpec,
  type QuantitySession,
  type UndoEntry,
} from './undo';

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error';

export interface ToastAction {
  label: string;
  icon?: 'undo-2' | 'redo-2';
  run: () => void;
}

export interface ToastMessage {
  id: number;
  text: string;
  detail?: string;
  badge?: QuantityBadgeSpec;
  kind: 'info' | 'success' | 'error';
  variant?: 'default' | 'compact';
  action?: ToastAction;
  durationMs: number;
}

export interface CreateItemInput {
  name: string;
  containerId: string | null;
  quantity?: number;
  unit?: string;
  tags?: string[];
  description?: string;
  imageKey?: string | null;
}

class InventoryStore {
  containers = $state<Container[]>([]);
  items = $state<Item[]>([]);
  categories = $state<Category[]>([]);
  pendingOps = $state<SyncOp[]>([]);
  lastSyncAt = $state<number>(0);
  lastContainerId = $state<string | null>(null);
  recentContainerIds = $state<string[]>([]);

  authStatus = $state<AuthStatus | null>(null);
  mediaEnabled = $state<boolean>(false);
  mediaProvider = $state<'cloudflare-kv' | null>(null);
  booted = $state<boolean>(false);
  offlineWithoutCache = $state<boolean>(false);
  syncState = $state<SyncState>('idle');
  initialSyncing = $state<boolean>(false);
  showSyncIndicator = $state<boolean>(false);
  lastSyncError = $state<string>('');
  toast = $state<ToastMessage | null>(null);
  lastAdjustedItemId = $state<string | null>(null);
  detailQuantitySession = $state<QuantitySession | null>(null);

  // Active navigation, pure search query & quick filters
  selectedContainerId = $state<string | 'ALL' | 'UNASSIGNED'>('ALL');
  selectedTag = $state<string | null>(null);
  onlyOutOfStock = $state<boolean>(false);
  query = $state<string>('');

  private searchEngine = new InventorySearchEngine();
  private searchVersion = $state<number>(0);
  private undoHistory = new UndoHistory(20);
  private undoVersion = $state<number>(0);
  private undoInFlight = false;
  private lastLocalTimestamp = 0;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private toastDurationMs = 3500;
  private adjustedHighlightTimer: ReturnType<typeof setTimeout> | null = null;
  private syncIndicatorTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingMediaDeletes = new Map<string, ReturnType<typeof setTimeout>>();
  private syncingInFlight = false;
  private presetsBootstrapped = false;

  canUndo = $derived.by<boolean>(() => {
    void this.undoVersion;
    return this.undoHistory.canUndo;
  });

  canRedo = $derived.by<boolean>(() => {
    void this.undoVersion;
    return this.undoHistory.canRedo;
  });

  lastUndoLabel = $derived.by<string>(() => {
    void this.undoVersion;
    return this.undoHistory.lastUndo?.label ?? '';
  });

  lastRedoLabel = $derived.by<string>(() => {
    void this.undoVersion;
    return this.undoHistory.lastRedo?.label ?? '';
  });

  containerIndex = $derived<ContainerIndex>(buildContainerIndex(this.containers, this.items));

  activeItems = $derived<Item[]>(
    this.items.filter((i) => i.deletedAt === null).sort((a, b) => b.updatedAt - a.updatedAt),
  );

  activeCategories = $derived<Category[]>(
    this.categories
      .filter((c) => c.deletedAt === null)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es')),
  );

  categoryTagTones = $derived<Map<string, ColorToneKey>>(
    buildCategoryTagToneMap(this.activeCategories),
  );

  getTagTone(tag: string): ColorToneKey | null {
    return resolveTagTone(tag, this.categoryTagTones);
  }

  unassignedCount = $derived<number>(this.activeItems.filter((i) => i.containerId === null).length);

  outOfStockCount = $derived<number>(this.activeItems.filter((i) => i.quantity === 0).length);

  scopedItems = $derived.by<Item[]>(() => {
    if (this.selectedContainerId === 'ALL') return this.activeItems;
    if (this.selectedContainerId === 'UNASSIGNED') {
      return this.activeItems.filter((i) => i.containerId === null);
    }
    const allowed = getDescendantIds(this.containers, this.selectedContainerId);
    allowed.add(this.selectedContainerId);
    return this.activeItems.filter((i) => i.containerId !== null && allowed.has(i.containerId));
  });

  scopedOutOfStockCount = $derived<number>(this.scopedItems.filter((i) => i.quantity === 0).length);

  scopedUsedTags = $derived<TagSuggestion[]>(
    collectTagDictionary(this.scopedItems, []).filter((entry) => entry.count > 0),
  );

  recentContainers = $derived.by<ContainerNode[]>(() => {
    const nodes: ContainerNode[] = [];
    const seen = new Set<string>();
    for (const id of this.recentContainerIds) {
      const node = this.containerIndex.byId.get(id);
      if (node && !seen.has(id)) {
        seen.add(id);
        nodes.push(node);
      }
      if (nodes.length >= 4) break;
    }
    return nodes;
  });

  tagDictionary = $derived<TagSuggestion[]>(
    collectTagDictionary(this.activeItems, this.activeCategories),
  );

  usedTags = $derived<TagSuggestion[]>(this.tagDictionary.filter((entry) => entry.count > 0));

  popularTags = $derived<string[]>(this.tagDictionary.slice(0, 12).map((entry) => entry.tag));

  globalQueryMatchCount = $derived.by<number>(() => {
    void this.searchVersion;
    const trimmed = this.query.trim();
    if (trimmed.length === 0 || this.selectedContainerId === 'ALL') return 0;

    const ids = this.searchEngine.searchItemIds(trimmed);
    const itemMap = new Map(this.activeItems.map((i) => [i.id, i]));
    let pool = ids.map((id) => itemMap.get(id)).filter((i): i is Item => Boolean(i));

    if (this.selectedTag) {
      const targetCanonical = tagCanonicalKey(this.selectedTag);
      if (targetCanonical) {
        pool = pool.filter((item) => item.tags.some((t) => tagCanonicalKey(t) === targetCanonical));
      }
    }
    if (this.onlyOutOfStock) {
      pool = pool.filter((item) => item.quantity === 0);
    }
    return pool.length;
  });

  visibleItems = $derived.by<Item[]>(() => {
    void this.searchVersion;

    const trimmed = this.query.trim();
    let pool: Item[];

    if (trimmed.length > 0) {
      const ids = this.searchEngine.searchItemIds(trimmed);
      const itemMap = new Map(this.activeItems.map((i) => [i.id, i]));
      pool = ids.map((id) => itemMap.get(id)).filter((i): i is Item => Boolean(i));
    } else {
      pool = this.activeItems;
    }

    if (this.selectedTag) {
      const targetCanonical = tagCanonicalKey(this.selectedTag);
      if (targetCanonical) {
        pool = pool.filter((item) => item.tags.some((t) => tagCanonicalKey(t) === targetCanonical));
      }
    }

    if (this.onlyOutOfStock) {
      pool = pool.filter((item) => item.quantity === 0);
    }

    if (this.selectedContainerId === 'ALL') {
      return pool;
    }
    if (this.selectedContainerId === 'UNASSIGNED') {
      return pool.filter((i) => i.containerId === null);
    }

    const allowed = getDescendantIds(this.containers, this.selectedContainerId);
    allowed.add(this.selectedContainerId);
    return pool.filter((i) => i.containerId !== null && allowed.has(i.containerId));
  });

  private rebuildSearch(): void {
    this.searchEngine.rebuild(this.items, this.containerIndex);
    this.searchVersion += 1;
  }

  private rememberContainer(containerId: string | null): void {
    if (!containerId) return;
    this.lastContainerId = containerId;
    const next = [containerId, ...this.recentContainerIds.filter((id) => id !== containerId)].slice(
      0,
      6,
    );
    this.recentContainerIds = next;
    void saveMeta('lastContainerId', containerId);
    void saveMeta('recentContainerIds', next);
  }

  private nextTimestamp(minExclusive = 0): number {
    const next = Math.max(Date.now(), this.lastLocalTimestamp + 1, minExclusive + 1);
    this.lastLocalTimestamp = next;
    return next;
  }

  private markItemAdjusted(itemId: string): void {
    if (this.adjustedHighlightTimer) clearTimeout(this.adjustedHighlightTimer);
    this.lastAdjustedItemId = itemId;
    this.adjustedHighlightTimer = setTimeout(() => {
      this.lastAdjustedItemId = null;
      this.adjustedHighlightTimer = null;
    }, 1800);
  }

  clearDetailQuantitySession(): void {
    this.detailQuantitySession = null;
    this.undoHistory.sealQuantitySession();
  }

  private scheduleMediaDelete(key: string | null | undefined): void {
    if (!key || !this.mediaEnabled) return;
    const existing = this.pendingMediaDeletes.get(key);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.pendingMediaDeletes.delete(key);
      void deleteRemoteMedia(key);
    }, 15000);
    this.pendingMediaDeletes.set(key, timer);
  }

  private cancelMediaDelete(key: string | null | undefined): void {
    if (!key) return;
    const existing = this.pendingMediaDeletes.get(key);
    if (existing) {
      clearTimeout(existing);
      this.pendingMediaDeletes.delete(key);
    }
  }

  notify(
    text: string,
    kind: ToastMessage['kind'] = 'info',
    action?: ToastAction,
    options: {
      detail?: string;
      badge?: QuantityBadgeSpec;
      variant?: 'default' | 'compact';
      preserveId?: boolean;
      durationMs?: number;
    } = {},
  ): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    const variant = options.variant ?? 'default';
    const durationMs =
      options.durationMs ??
      (action ? (variant === 'compact' ? 6000 : 7000) : kind === 'error' ? 6000 : 3500);
    const id = options.preserveId && this.toast ? this.toast.id : this.nextTimestamp();
    this.toast = {
      id,
      text,
      detail: options.detail,
      badge: options.badge,
      kind,
      variant,
      action,
      durationMs,
    };
    this.toastDurationMs = durationMs;
    this.toastTimer = setTimeout(() => {
      this.toast = null;
      this.toastTimer = null;
      this.undoHistory.sealQuantitySession();
    }, this.toastDurationMs);
  }

  pauseToast(): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
  }

  resumeToast(): void {
    if (!this.toast || this.toastTimer) return;
    this.toastTimer = setTimeout(() => {
      this.toast = null;
      this.toastTimer = null;
      this.undoHistory.sealQuantitySession();
    }, 2800);
  }

  dismissToast(): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = null;
    this.toast = null;
    this.undoHistory.sealQuantitySession();
  }

  private pushUndoable(entry: UndoEntry): void {
    this.undoHistory.push(entry);
    this.undoVersion += 1;
  }

  private makeUndoAction(entryId: string): ToastAction {
    return {
      label: 'Deshacer',
      icon: 'undo-2',
      run: () => void this.undoEntryById(entryId),
    };
  }

  private makeRedoAction(entryId: string): ToastAction {
    return {
      label: 'Rehacer',
      icon: 'redo-2',
      run: () => void this.redoEntryById(entryId),
    };
  }

  async undoLast(): Promise<boolean> {
    return this.undoEntryById();
  }

  async undoEntryById(entryId?: string): Promise<boolean> {
    if (this.undoInFlight) return false;
    const entry = entryId ? this.undoHistory.popUndoById(entryId) : this.undoHistory.popUndo();
    if (!entry) return false;

    this.undoInFlight = true;
    this.undoVersion += 1;
    this.detailQuantitySession = null;
    try {
      await entry.undo();
      this.notify(entry.undoToastText, 'info', this.makeRedoAction(entry.id));
      return true;
    } finally {
      this.undoInFlight = false;
    }
  }

  async redoLast(): Promise<boolean> {
    return this.redoEntryById();
  }

  async redoEntryById(entryId?: string): Promise<boolean> {
    if (this.undoInFlight) return false;
    const entry = entryId ? this.undoHistory.popRedoById(entryId) : this.undoHistory.popRedo();
    if (!entry) return false;

    this.undoInFlight = true;
    this.undoVersion += 1;
    this.detailQuantitySession = null;
    try {
      await entry.redo();
      this.notify(entry.redoToastText, 'success', this.makeUndoAction(entry.id));
      return true;
    } finally {
      this.undoInFlight = false;
    }
  }

  async refreshMediaStatus(): Promise<void> {
    if (this.authStatus && !this.authStatus.authenticated) return;
    const status = await getMediaStatus().catch(() => ({ enabled: false, provider: null as null }));
    this.mediaEnabled = status.enabled;
    this.mediaProvider = status.provider;
  }

  async init(): Promise<void> {
    const snap = await loadLocalSnapshot();
    this.containers = snap.containers;
    this.items = snap.items;
    this.categories = snap.categories;
    this.pendingOps = snap.pendingOps;
    this.lastSyncAt = snap.lastSyncAt;
    this.lastContainerId = snap.lastContainerId;
    this.recentContainerIds = snap.recentContainerIds;
    this.presetsBootstrapped = snap.presetsBootstrapped;
    this.rebuildSearch();

    try {
      this.authStatus = await getAuthStatus();
      this.offlineWithoutCache = false;
      this.booted = true;
      if (this.authStatus.authenticated) {
        if (this.containers.length === 0 && this.items.length === 0 && this.lastSyncAt === 0) {
          this.initialSyncing = true;
        }
        void this.syncNow();
        void this.refreshMediaStatus();
      }
    } catch {
      const hasCachedData =
        this.containers.length > 0 || this.items.length > 0 || this.lastSyncAt > 0;
      this.syncState = navigator.onLine ? 'error' : 'offline';
      this.offlineWithoutCache = !hasCachedData;
      this.authStatus = {
        authenticated: hasCachedData,
        authRequired: !hasCachedData,
        hasPasskeys: false,
        ownerSecretConfigured: false,
        rpId: window.location.hostname,
      };
      this.booted = true;
    }
  }

  async retryInit(): Promise<void> {
    this.offlineWithoutCache = false;
    this.booted = false;
    await this.init();
  }

  async onAuthenticated(): Promise<void> {
    if (this.containers.length === 0 && this.items.length === 0) {
      this.initialSyncing = true;
    }
    this.authStatus = await getAuthStatus();
    void this.syncNow(true);
    void this.refreshMediaStatus();
  }

  private resetInMemoryState(clearPending = true): void {
    this.containers = [];
    this.items = [];
    this.categories = [];
    if (clearPending) {
      this.pendingOps = [];
    }
    this.recentContainerIds = [];
    this.lastContainerId = null;
    this.selectedTag = null;
    this.onlyOutOfStock = false;
    this.lastSyncAt = 0;
    this.presetsBootstrapped = false;
    this.initialSyncing = false;
    this.showSyncIndicator = false;
    this.lastSyncError = '';
    this.mediaEnabled = false;
    this.mediaProvider = null;
    this.lastAdjustedItemId = null;
    this.detailQuantitySession = null;
    if (this.adjustedHighlightTimer) {
      clearTimeout(this.adjustedHighlightTimer);
      this.adjustedHighlightTimer = null;
    }
    this.undoHistory.clear();
    this.undoVersion += 1;
    this.rebuildSearch();
  }

  async logout(): Promise<void> {
    await logoutSession();
    await Promise.all([clearLocalCache(), clearPrivateMediaCache()]);
    this.resetInMemoryState(true);
    this.authStatus = await getAuthStatus();
  }

  async logoutAll(): Promise<void> {
    await logoutAllSessions();
    await Promise.all([clearLocalCache(), clearPrivateMediaCache()]);
    this.resetInMemoryState(true);
    this.authStatus = await getAuthStatus();
  }

  private clearSyncIndicatorTimer(): void {
    if (this.syncIndicatorTimer) {
      clearTimeout(this.syncIndicatorTimer);
      this.syncIndicatorTimer = null;
    }
  }

  async syncNow(forceFull = false): Promise<void> {
    if (this.syncingInFlight) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.syncState = 'offline';
      this.initialSyncing = false;
      this.showSyncIndicator = false;
      return;
    }
    if (this.authStatus && !this.authStatus.authenticated) return;

    this.syncingInFlight = true;
    this.syncState = 'syncing';
    this.lastSyncError = '';
    if (forceFull && this.containers.length === 0 && this.items.length === 0) {
      this.initialSyncing = true;
    }

    // Anti-flicker 250ms threshold so fast delta syncs stay completely silent
    this.clearSyncIndicatorTimer();
    this.syncIndicatorTimer = setTimeout(() => {
      if (this.syncState === 'syncing') {
        this.showSyncIndicator = true;
      }
    }, 250);

    try {
      if (this.pendingOps.length > 0) {
        const batch = [...this.pendingOps];
        const res = await pushOpsBatch(batch);
        const doneIds = [...res.applied, ...res.skipped];
        if (doneIds.length > 0) {
          const doneSet = new Set(doneIds);
          this.pendingOps = this.pendingOps.filter((o) => !doneSet.has(o.opId));
          await removePendingOps(doneIds);
        }
        if (res.rejected.length > 0) {
          const rejectedSet = new Set(res.rejected.map((r) => r.opId));
          this.pendingOps = this.pendingOps.filter((o) => !rejectedSet.has(o.opId));
          await removePendingOps([...rejectedSet]);
          const count = res.rejected.length;
          this.notify(
            count === 1
              ? '1 cambio fue rechazado por conflicto con el servidor.'
              : `${count} cambios fueron rechazados por conflicto con el servidor.`,
            'error',
          );
        }
      }

      const since =
        forceFull ||
        (this.containers.length === 0 && this.items.length === 0 && this.categories.length === 0)
          ? 0
          : this.lastSyncAt;
      const delta = await fetchSyncDelta(since);
      const incomingCategories = Array.isArray(delta.categories) ? delta.categories : [];

      if (delta.fullSync) {
        this.containers = delta.containers;
        this.items = delta.items;
        this.categories = incomingCategories;
        await persistRecords(this.containers, this.items, true, this.categories);
      } else if (
        delta.containers.length > 0 ||
        delta.items.length > 0 ||
        incomingCategories.length > 0
      ) {
        this.mergeRecords(delta.containers, delta.items, incomingCategories);
        await persistRecords(delta.containers, delta.items, false, incomingCategories);
      }

      this.lastSyncAt = delta.serverTime;
      await saveMeta('lastSyncAt', this.lastSyncAt);
      this.rebuildSearch();
      this.syncState = 'idle';
      if (!this.mediaEnabled) {
        void this.refreshMediaStatus();
      }

      // Seed default editable home categories once on instances with no categories yet
      if (this.categories.length === 0 && !this.presetsBootstrapped) {
        void this.ensureInitialCategoriesSeeded();
      } else if (this.categories.length > 0 && !this.presetsBootstrapped) {
        this.presetsBootstrapped = true;
        void saveMeta('presetsBootstrapped', true);
      }
    } catch (err) {
      if (err instanceof Error && err.message === 'UNAUTHORIZED') {
        const nextStatus = await getAuthStatus().catch(() => this.authStatus);
        this.authStatus = nextStatus;
        if (nextStatus && !nextStatus.authenticated) {
          if (this.pendingOps.length === 0) {
            await Promise.all([clearLocalCache(), clearPrivateMediaCache()]);
            this.resetInMemoryState(true);
          } else {
            await clearPrivateMediaCache();
            this.resetInMemoryState(false);
          }
        }
        this.syncState = 'idle';
      } else {
        const offline = typeof navigator !== 'undefined' && !navigator.onLine;
        this.syncState = offline ? 'offline' : 'error';
        this.lastSyncError = offline
          ? 'Sin conexión. Tus cambios siguen guardados en este dispositivo.'
          : 'No se pudo conectar con el servidor. Toca para reintentar.';
      }
    } finally {
      this.clearSyncIndicatorTimer();
      this.showSyncIndicator = false;
      this.initialSyncing = false;
      this.syncingInFlight = false;
    }
  }

  private mergeRecords(
    incomingContainers: Container[],
    incomingItems: Item[],
    incomingCategories: Category[] = [],
  ): void {
    const cMap = new Map(this.containers.map((c) => [c.id, c]));
    for (const c of incomingContainers) {
      const prev = cMap.get(c.id);
      if (!prev || c.updatedAt >= prev.updatedAt) {
        cMap.set(c.id, c);
      }
    }
    this.containers = [...cMap.values()];

    const iMap = new Map(this.items.map((i) => [i.id, i]));
    for (const item of incomingItems) {
      const prev = iMap.get(item.id);
      if (!prev || item.updatedAt >= prev.updatedAt) {
        iMap.set(item.id, item);
      }
    }
    this.items = [...iMap.values()];

    if (incomingCategories.length > 0) {
      const catMap = new Map(this.categories.map((cat) => [cat.id, cat]));
      for (const cat of incomingCategories) {
        const prev = catMap.get(cat.id);
        if (!prev || cat.updatedAt >= prev.updatedAt) {
          catMap.set(cat.id, cat);
        }
      }
      this.categories = [...catMap.values()];
    }
  }

  private async commitOptimistic(
    ops: SyncOp[],
    touchedContainers: Container[],
    touchedItems: Item[],
    touchedCategories: Category[] = [],
  ): Promise<void> {
    this.pendingOps = [...this.pendingOps, ...ops];
    this.rebuildSearch();
    await Promise.all([
      persistRecords(touchedContainers, touchedItems, false, touchedCategories),
      enqueuePendingOps(ops),
    ]);
    void this.syncNow();
  }

  private async ensureInitialCategoriesSeeded(): Promise<void> {
    if (this.presetsBootstrapped || this.categories.length > 0) return;
    this.presetsBootstrapped = true;
    void saveMeta('presetsBootstrapped', true);

    const initial = createInitialCategories(Date.now());
    this.categories = initial;
    const ops: SyncOp[] = initial.map((cat) => ({
      opId: `seed-cat-${cat.id}`,
      type: 'category.upsert',
      payload: cat,
    }));
    await this.commitOptimistic(ops, [], [], initial);
  }

  private dedupeTags(tags: string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of tags) {
      const clean = normalizeTag(raw);
      const canonical = tagCanonicalKey(clean);
      if (!canonical || seen.has(canonical)) continue;
      seen.add(canonical);
      out.push(clean);
    }
    return out;
  }

  /**
   * Structured direct item creation from the visual AddItemSheet (0ms optimistic).
   */
  async createItemDirect(
    input: CreateItemInput,
    options: { silentToast?: boolean } = {},
  ): Promise<Item | null> {
    const cleanName = input.name.trim();
    if (!cleanName) return null;

    const now = this.nextTimestamp();
    const cleanTags = this.dedupeTags(input.tags ?? []);
    const qty = Math.max(0, Math.floor(Number(input.quantity ?? 1) || 0));

    const item: Item = {
      id: generateId(),
      containerId: input.containerId ?? null,
      name: cleanName,
      quantity: qty,
      unit: input.unit?.trim() ?? '',
      description: input.description?.trim() ?? '',
      tags: cleanTags,
      imageKey: input.imageKey ?? null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    this.items = [item, ...this.items];
    this.rememberContainer(item.containerId);

    await this.commitOptimistic(
      [{ opId: generateId(), type: 'item.upsert', payload: item }],
      [],
      [item],
    );

    if (!options.silentToast) {
      const entryId = generateId();
      const locName = item.containerId
        ? (this.containerIndex.byId.get(item.containerId)?.container.name ?? 'ubicación')
        : 'Sin asignar';
      this.pushUndoable({
        id: entryId,
        kind: 'item.create',
        label: `Crear "${item.name}"`,
        undoToastText: `Se deshizo la creación de "${item.name}"`,
        redoToastText: `Restaurado "${item.name}"`,
        undo: async () => {
          await this.applyItemDeleteSilent(item.id, true);
        },
        redo: async () => {
          this.cancelMediaDelete(item.imageKey);
          await this.applyRecordsSnapshotSilent({ items: [item] });
        },
      });
      this.notify(`Guardado "${item.name}" en ${locName}`, 'success', this.makeUndoAction(entryId));
    }

    return item;
  }

  async createContainer(
    input: {
      name: string;
      parentId: string | null;
      icon?: ContainerIconKey | string;
      color?: string;
      description?: string;
      imageKey?: string | null;
    },
    options: { silentToast?: boolean } = {},
  ): Promise<Container | null> {
    const cleanName = input.name.trim();
    if (!cleanName) return null;

    const now = this.nextTimestamp();
    const existingSlugs = new Set(
      this.containers.filter((c) => c.deletedAt === null).map((c) => c.slug),
    );

    const container: Container = {
      id: generateId(),
      parentId: input.parentId,
      name: cleanName,
      slug: uniqueSlug(cleanName, existingSlugs),
      description: input.description?.trim() ?? '',
      icon: resolveContainerIconKey(input.icon),
      color: input.color?.trim() ?? '',
      imageKey: input.imageKey ?? null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    const prevSelection = this.selectedContainerId;
    this.containers = [...this.containers, container];
    this.rememberContainer(container.id);
    await this.commitOptimistic(
      [{ opId: generateId(), type: 'container.upsert', payload: container }],
      [container],
      [],
    );
    if (!options.silentToast) {
      const entryId = generateId();
      this.pushUndoable({
        id: entryId,
        kind: 'container.create',
        label: `Crear ubicación "${container.name}"`,
        undoToastText: `Se deshizo la creación de "${container.name}"`,
        redoToastText: `Ubicación restaurada: "${container.name}"`,
        undo: async () => {
          await this.applyContainerDeleteSilent(container.id, 'reparent', prevSelection);
        },
        redo: async () => {
          this.cancelMediaDelete(container.imageKey);
          await this.applyRecordsSnapshotSilent({ containers: [container] });
        },
      });
      this.notify(`Ubicación creada: ${container.name}`, 'success', this.makeUndoAction(entryId));
    }
    return container;
  }

  async updateContainer(
    id: string,
    patch: Partial<
      Pick<Container, 'name' | 'parentId' | 'icon' | 'color' | 'description' | 'imageKey'>
    >,
  ): Promise<boolean> {
    const current = this.containers.find((c) => c.id === id);
    if (!current) return false;

    const nextParentId = patch.parentId !== undefined ? patch.parentId : current.parentId;
    if (wouldCreateCycle(this.containers, id, nextParentId)) {
      this.notify('No puedes mover una ubicación dentro de sí misma.', 'error');
      return false;
    }

    const now = this.nextTimestamp(current.updatedAt);
    const existingSlugs = new Set(
      this.containers.filter((c) => c.deletedAt === null && c.id !== id).map((c) => c.slug),
    );
    const nextName = patch.name !== undefined ? patch.name.trim() || current.name : current.name;
    const updated: Container = {
      ...current,
      ...patch,
      name: nextName,
      icon:
        patch.icon !== undefined
          ? resolveContainerIconKey(patch.icon)
          : resolveContainerIconKey(current.icon),
      slug: nextName !== current.name ? uniqueSlug(nextName, existingSlugs) : current.slug,
      parentId: nextParentId,
      updatedAt: now,
    };

    const staleImageKey =
      patch.imageKey !== undefined && current.imageKey && current.imageKey !== patch.imageKey
        ? current.imageKey
        : null;
    const addedImageKey =
      patch.imageKey !== undefined && updated.imageKey && updated.imageKey !== current.imageKey
        ? updated.imageKey
        : null;

    this.containers = this.containers.map((c) => (c.id === id ? updated : c));
    await this.commitOptimistic(
      [{ opId: generateId(), type: 'container.upsert', payload: updated }],
      [updated],
      [],
    );
    if (staleImageKey) {
      this.scheduleMediaDelete(staleImageKey);
    }

    const entryId = generateId();
    const prevSnapshot: Container = { ...current };
    const nextSnapshot: Container = { ...updated };
    this.pushUndoable({
      id: entryId,
      kind: 'container.update',
      label: `Editar ubicación "${updated.name}"`,
      undoToastText: `Se restauró la ubicación "${prevSnapshot.name}"`,
      redoToastText: `Se reaplicaron cambios en "${nextSnapshot.name}"`,
      undo: async () => {
        this.cancelMediaDelete(staleImageKey);
        if (addedImageKey) this.scheduleMediaDelete(addedImageKey);
        await this.applyRecordsSnapshotSilent({ containers: [prevSnapshot] });
      },
      redo: async () => {
        this.cancelMediaDelete(addedImageKey);
        if (staleImageKey) this.scheduleMediaDelete(staleImageKey);
        await this.applyRecordsSnapshotSilent({ containers: [nextSnapshot] });
      },
    });
    this.notify(`Actualizado: ${updated.name}`, 'success', this.makeUndoAction(entryId));
    return true;
  }

  async moveContainer(
    id: string,
    newParentId: string | null,
    options: { silentUndo?: boolean } = {},
  ): Promise<boolean> {
    const current = this.containers.find((c) => c.id === id);
    if (!current) return false;
    if (current.parentId === newParentId) return true;

    if (wouldCreateCycle(this.containers, id, newParentId)) {
      this.notify('Movimiento inválido: crearía un ciclo en las ubicaciones.', 'error');
      return false;
    }

    const prevParentId = current.parentId;
    await this.applyMoveContainerSilent(id, newParentId);

    const dest = newParentId
      ? (this.containerIndex.byId.get(newParentId)?.container.name ?? 'destino')
      : 'Nivel principal';
    const prevDest = prevParentId
      ? (this.containerIndex.byId.get(prevParentId)?.container.name ?? 'su ubicación anterior')
      : 'Nivel principal';

    if (options.silentUndo) {
      this.notify(`Movido "${current.name}" y su contenido a ${dest}`, 'success');
      return true;
    }

    const entryId = generateId();
    this.pushUndoable({
      id: entryId,
      kind: 'container.move',
      label: `Mover "${current.name}"`,
      undoToastText: `Devuelto "${current.name}" a ${prevDest}`,
      redoToastText: `Movido "${current.name}" a ${dest}`,
      undo: async () => {
        await this.applyMoveContainerSilent(id, prevParentId);
      },
      redo: async () => {
        await this.applyMoveContainerSilent(id, newParentId);
      },
    });
    this.notify(
      `Movido "${current.name}" y su contenido a ${dest}`,
      'success',
      this.makeUndoAction(entryId),
    );
    return true;
  }

  private async applyMoveContainerSilent(id: string, newParentId: string | null): Promise<void> {
    const current = this.containers.find((c) => c.id === id);
    if (!current || current.parentId === newParentId) return;
    if (wouldCreateCycle(this.containers, id, newParentId)) return;

    const now = this.nextTimestamp(current.updatedAt);
    const updated: Container = { ...current, parentId: newParentId, updatedAt: now };
    this.containers = this.containers.map((c) => (c.id === id ? updated : c));
    await this.commitOptimistic(
      [
        {
          opId: generateId(),
          type: 'container.move',
          payload: { id, parentId: newParentId, updatedAt: now },
        },
      ],
      [updated],
      [],
    );
  }

  async deleteContainer(id: string, strategy: 'reparent' | 'cascade'): Promise<void> {
    const target = this.containers.find((c) => c.id === id);
    if (!target) return;

    const prevSelectedContainer = this.selectedContainerId;
    const snapshot = await this.applyContainerDeleteSilent(id, strategy);
    if (!snapshot) return;

    const entryId = generateId();
    this.pushUndoable({
      id: entryId,
      kind: 'container.delete',
      label: `Eliminar "${target.name}"`,
      undoToastText: `Ubicación restaurada: "${target.name}"`,
      redoToastText: `Ubicación eliminada: "${target.name}"`,
      undo: async () => {
        for (const key of snapshot.mediaKeys) {
          this.cancelMediaDelete(key);
        }
        await this.applyRecordsSnapshotSilent({
          containers: snapshot.prevContainers,
          items: snapshot.prevItems,
          categories: snapshot.prevCategories,
          selection: prevSelectedContainer,
        });
      },
      redo: async () => {
        await this.applyContainerDeleteSilent(id, strategy);
      },
    });

    this.notify(`Ubicación eliminada: ${target.name}`, 'info', this.makeUndoAction(entryId));
  }

  private async applyContainerDeleteSilent(
    id: string,
    strategy: 'reparent' | 'cascade',
    fallbackSelection?: string | 'ALL' | 'UNASSIGNED',
  ): Promise<{
    prevContainers: Container[];
    prevItems: Item[];
    prevCategories: Category[];
    mediaKeys: string[];
  } | null> {
    const target = this.containers.find((c) => c.id === id && c.deletedAt === null);
    if (!target) return null;

    const prevContainers = new Map<string, Container>();
    const prevItems = new Map<string, Item>();
    const prevCategories = new Map<string, Category>();
    const now = this.nextTimestamp(target.updatedAt);
    const touchedContainers: Container[] = [];
    const touchedItems: Item[] = [];

    if (strategy === 'cascade') {
      const subtree = getDescendantIds(this.containers, id);
      subtree.add(id);

      this.containers = this.containers.map((c) => {
        if (subtree.has(c.id) && c.deletedAt === null) {
          prevContainers.set(c.id, { ...c });
          const next = { ...c, deletedAt: now, updatedAt: now };
          touchedContainers.push(next);
          return next;
        }
        return c;
      });
      this.items = this.items.map((i) => {
        if (i.containerId && subtree.has(i.containerId) && i.deletedAt === null) {
          prevItems.set(i.id, { ...i });
          const next = { ...i, deletedAt: now, updatedAt: now };
          touchedItems.push(next);
          return next;
        }
        return i;
      });
    } else {
      const fallbackParent = target.parentId;
      this.containers = this.containers.map((c) => {
        if (c.id === id) {
          prevContainers.set(c.id, { ...c });
          const next = { ...c, deletedAt: now, updatedAt: now };
          touchedContainers.push(next);
          return next;
        }
        if (c.parentId === id && c.deletedAt === null) {
          prevContainers.set(c.id, { ...c });
          const next = { ...c, parentId: fallbackParent, updatedAt: now };
          touchedContainers.push(next);
          return next;
        }
        return c;
      });
      this.items = this.items.map((i) => {
        if (i.containerId === id && i.deletedAt === null) {
          prevItems.set(i.id, { ...i });
          const next = { ...i, containerId: fallbackParent, updatedAt: now };
          touchedItems.push(next);
          return next;
        }
        return i;
      });
    }

    const deletedContainerIds = new Set(
      touchedContainers.filter((c) => c.deletedAt !== null).map((c) => c.id),
    );
    const touchedCategories: Category[] = [];
    if (deletedContainerIds.size > 0) {
      this.categories = this.categories.map((cat) => {
        if (
          cat.defaultContainerId &&
          deletedContainerIds.has(cat.defaultContainerId) &&
          cat.deletedAt === null
        ) {
          prevCategories.set(cat.id, { ...cat });
          const next = { ...cat, defaultContainerId: null, updatedAt: now };
          touchedCategories.push(next);
          return next;
        }
        return cat;
      });
    }

    if (this.selectedContainerId === id || deletedContainerIds.has(this.selectedContainerId)) {
      this.selectedContainerId = fallbackSelection ?? 'ALL';
    }

    await this.commitOptimistic(
      [{ opId: generateId(), type: 'container.delete', payload: { id, deletedAt: now, strategy } }],
      touchedContainers,
      touchedItems,
      touchedCategories,
    );

    const mediaKeys: string[] = [];
    for (const c of touchedContainers) {
      if (c.deletedAt !== null && c.imageKey) mediaKeys.push(c.imageKey);
    }
    for (const i of touchedItems) {
      if (i.deletedAt !== null && i.imageKey) mediaKeys.push(i.imageKey);
    }
    for (const key of mediaKeys) {
      this.scheduleMediaDelete(key);
    }

    return {
      prevContainers: [...prevContainers.values()],
      prevItems: [...prevItems.values()],
      prevCategories: [...prevCategories.values()],
      mediaKeys,
    };
  }

  private async applyRecordsSnapshotSilent(params: {
    containers?: Container[];
    items?: Item[];
    categories?: Category[];
    selection?: string | 'ALL' | 'UNASSIGNED';
  }): Promise<void> {
    const containersIn = params.containers ?? [];
    const itemsIn = params.items ?? [];
    const categoriesIn = params.categories ?? [];
    const maxPrevTs = Math.max(
      0,
      ...containersIn.map(
        (c) => this.containers.find((x) => x.id === c.id)?.updatedAt ?? c.updatedAt,
      ),
      ...itemsIn.map((i) => this.items.find((x) => x.id === i.id)?.updatedAt ?? i.updatedAt),
      ...categoriesIn.map(
        (c) => this.categories.find((x) => x.id === c.id)?.updatedAt ?? c.updatedAt,
      ),
    );
    const now = this.nextTimestamp(maxPrevTs);
    const ops: SyncOp[] = [];

    const nextContainers = containersIn.map((c) => ({
      ...c,
      deletedAt: c.deletedAt ?? null,
      updatedAt: now,
    }));
    const nextItems = itemsIn.map((i) => ({
      ...i,
      tags: [...i.tags],
      deletedAt: i.deletedAt ?? null,
      updatedAt: now,
    }));
    const nextCategories = categoriesIn.map((cat) => ({
      ...cat,
      defaultTags: [...cat.defaultTags],
      keywords: [...cat.keywords],
      deletedAt: cat.deletedAt ?? null,
      updatedAt: now,
    }));

    // Upsert parents before children (arbitrary nesting depth) so FK checks pass on D1
    const cMap = new Map(nextContainers.map((c) => [c.id, c]));
    const depthOf = (container: Container): number => {
      let depth = 0;
      let cursor = container.parentId;
      const seen = new Set<string>([container.id]);
      while (cursor && cMap.has(cursor) && !seen.has(cursor)) {
        seen.add(cursor);
        depth += 1;
        cursor = cMap.get(cursor)?.parentId ?? null;
      }
      return depth;
    };
    const orderedContainers = [...nextContainers].sort((a, b) => depthOf(a) - depthOf(b));

    for (const c of orderedContainers) {
      ops.push({ opId: generateId(), type: 'container.upsert', payload: c });
    }
    for (const i of nextItems) {
      ops.push({ opId: generateId(), type: 'item.upsert', payload: i });
    }
    for (const cat of nextCategories) {
      ops.push({ opId: generateId(), type: 'category.upsert', payload: cat });
    }

    if (nextContainers.length > 0) {
      const existingIds = new Set(this.containers.map((c) => c.id));
      const updatedList = this.containers.map((c) => cMap.get(c.id) ?? c);
      for (const c of orderedContainers) {
        if (!existingIds.has(c.id)) updatedList.push(c);
      }
      this.containers = updatedList;
    }
    if (nextItems.length > 0) {
      const iMap = new Map(nextItems.map((i) => [i.id, i]));
      const existingIds = new Set(this.items.map((i) => i.id));
      const updatedList = this.items.map((i) => iMap.get(i.id) ?? i);
      for (const i of nextItems) {
        if (!existingIds.has(i.id)) updatedList.unshift(i);
      }
      this.items = updatedList;
    }
    if (nextCategories.length > 0) {
      const catMap = new Map(nextCategories.map((c) => [c.id, c]));
      const existingIds = new Set(this.categories.map((c) => c.id));
      const updatedList = this.categories.map((c) => catMap.get(c.id) ?? c);
      for (const c of nextCategories) {
        if (!existingIds.has(c.id)) updatedList.push(c);
      }
      this.categories = updatedList;
    }
    if (params.selection) {
      this.selectedContainerId = params.selection;
    }

    await this.commitOptimistic(ops, orderedContainers, nextItems, nextCategories);
  }

  async updateItem(
    id: string,
    patch: Partial<
      Pick<Item, 'name' | 'containerId' | 'quantity' | 'unit' | 'description' | 'tags' | 'imageKey'>
    >,
  ): Promise<void> {
    const current = this.items.find((i) => i.id === id);
    if (!current) return;

    const now = this.nextTimestamp(current.updatedAt);
    const updated: Item = {
      ...current,
      ...patch,
      name: patch.name !== undefined ? patch.name.trim() || current.name : current.name,
      tags: patch.tags !== undefined ? this.dedupeTags(patch.tags) : current.tags,
      quantity:
        patch.quantity !== undefined ? Math.max(0, Math.floor(patch.quantity)) : current.quantity,
      updatedAt: now,
    };

    const staleImageKey =
      patch.imageKey !== undefined && current.imageKey && current.imageKey !== patch.imageKey
        ? current.imageKey
        : null;
    const addedImageKey =
      patch.imageKey !== undefined && updated.imageKey && updated.imageKey !== current.imageKey
        ? updated.imageKey
        : null;

    this.items = this.items.map((i) => (i.id === id ? updated : i));
    if (patch.containerId !== undefined) {
      this.rememberContainer(patch.containerId);
    }
    await this.commitOptimistic(
      [{ opId: generateId(), type: 'item.upsert', payload: updated }],
      [],
      [updated],
    );
    if (staleImageKey) {
      this.scheduleMediaDelete(staleImageKey);
    }

    const entryId = generateId();
    const prevSnapshot: Item = { ...current, tags: [...current.tags] };
    const nextSnapshot: Item = { ...updated, tags: [...updated.tags] };
    this.pushUndoable({
      id: entryId,
      kind: 'item.update',
      label: `Editar "${updated.name}"`,
      undoToastText: `Se restauró "${prevSnapshot.name}"`,
      redoToastText: `Se reaplicaron cambios en "${nextSnapshot.name}"`,
      undo: async () => {
        this.cancelMediaDelete(staleImageKey);
        if (addedImageKey) this.scheduleMediaDelete(addedImageKey);
        await this.applyRecordsSnapshotSilent({ items: [prevSnapshot] });
      },
      redo: async () => {
        this.cancelMediaDelete(addedImageKey);
        if (staleImageKey) this.scheduleMediaDelete(staleImageKey);
        await this.applyRecordsSnapshotSilent({ items: [nextSnapshot] });
      },
    });
    this.notify(`Guardado: ${updated.name}`, 'success', this.makeUndoAction(entryId));
  }

  private async applyItemQuantitySilent(id: string, targetQty: number): Promise<void> {
    const current = this.items.find((i) => i.id === id);
    if (!current || current.quantity === targetQty) return;

    const now = this.nextTimestamp(current.updatedAt);
    const updated: Item = { ...current, quantity: targetQty, updatedAt: now };
    this.items = this.items.map((i) => (i.id === id ? updated : i));
    await this.commitOptimistic(
      [
        {
          opId: generateId(),
          type: 'item.quantity',
          payload: { id, quantity: targetQty, updatedAt: now },
        },
      ],
      [],
      [updated],
    );
    this.markItemAdjusted(id);
  }

  async adjustQuantity(
    id: string,
    delta: number,
    options: { source?: 'list' | 'detail' } = {},
  ): Promise<void> {
    const current = this.items.find((i) => i.id === id);
    if (!current) return;
    const prevQty = current.quantity;
    const nextQty = Math.max(0, prevQty + delta);
    if (nextQty === prevQty) return;

    await this.applyItemQuantitySilent(id, nextQty);

    const step = this.undoHistory.recordQuantityStep({
      id: generateId(),
      itemId: id,
      itemName: current.name,
      unit: current.unit,
      prevQty,
      nextQty,
      makeHandlers: (fromQty, toQty) => ({
        undo: async () => {
          await this.applyItemQuantitySilent(id, fromQty);
        },
        redo: async () => {
          await this.applyItemQuantitySilent(id, toQty);
        },
      }),
    });
    this.undoVersion += 1;

    if (options.source === 'detail') {
      this.detailQuantitySession = step.status === 'net-zero' ? null : step.session;
      return;
    }

    this.detailQuantitySession = null;
    const detail = formatQuantityDetail(step.session);
    const badge = formatQuantityBadge(step.session.toQty, step.delta);
    const preserveId = step.status === 'coalesced' || step.status === 'net-zero';

    if (step.status === 'net-zero' || !step.entry) {
      this.notify(step.session.itemName, 'info', undefined, {
        detail,
        variant: 'compact',
        preserveId,
        durationMs: 2400,
      });
      return;
    }

    this.notify(step.session.itemName, 'info', this.makeUndoAction(step.entry.id), {
      detail,
      badge,
      variant: 'compact',
      preserveId,
      durationMs: 6000,
    });
  }

  async moveItem(
    id: string,
    containerId: string | null,
    options: { silentUndo?: boolean } = {},
  ): Promise<void> {
    const current = this.items.find((i) => i.id === id);
    if (!current) return;
    if (current.containerId === containerId) return;

    const prevContainerId = current.containerId;
    await this.applyMoveItemSilent(id, containerId);

    const dest = containerId
      ? (this.containerIndex.byId.get(containerId)?.container.name ?? 'ubicación')
      : 'Sin asignar';
    const prevDest = prevContainerId
      ? (this.containerIndex.byId.get(prevContainerId)?.container.name ?? 'su ubicación anterior')
      : 'Sin asignar';

    if (options.silentUndo) {
      this.notify(`Movido "${current.name}" a ${dest}`, 'success');
      return;
    }

    const entryId = generateId();
    this.pushUndoable({
      id: entryId,
      kind: 'item.move',
      label: `Mover "${current.name}"`,
      undoToastText: `Devuelto "${current.name}" a ${prevDest}`,
      redoToastText: `Movido "${current.name}" a ${dest}`,
      undo: async () => {
        await this.applyMoveItemSilent(id, prevContainerId);
      },
      redo: async () => {
        await this.applyMoveItemSilent(id, containerId);
      },
    });
    this.notify(`Movido "${current.name}" a ${dest}`, 'success', this.makeUndoAction(entryId));
  }

  private async applyMoveItemSilent(id: string, containerId: string | null): Promise<void> {
    const current = this.items.find((i) => i.id === id);
    if (!current || current.containerId === containerId) return;

    const now = this.nextTimestamp(current.updatedAt);
    const updated: Item = { ...current, containerId, updatedAt: now };
    this.items = this.items.map((i) => (i.id === id ? updated : i));
    this.rememberContainer(containerId);

    await this.commitOptimistic(
      [{ opId: generateId(), type: 'item.move', payload: { id, containerId, updatedAt: now } }],
      [],
      [updated],
    );
  }

  private async applyItemDeleteSilent(id: string, deferMedia: boolean): Promise<Item | null> {
    const current = this.items.find((i) => i.id === id && i.deletedAt === null);
    if (!current) return null;

    const now = this.nextTimestamp(current.updatedAt);
    const updated: Item = { ...current, deletedAt: now, updatedAt: now };
    this.items = this.items.map((i) => (i.id === id ? updated : i));
    await this.commitOptimistic(
      [{ opId: generateId(), type: 'item.delete', payload: { id, deletedAt: now } }],
      [],
      [updated],
    );
    if (current.imageKey && this.mediaEnabled) {
      if (deferMedia) {
        this.scheduleMediaDelete(current.imageKey);
      } else {
        void deleteRemoteMedia(current.imageKey);
      }
    }
    return { ...current, tags: [...current.tags] };
  }

  async deleteItem(id: string, options: { silentToast?: boolean } = {}): Promise<void> {
    const prevSnapshot = await this.applyItemDeleteSilent(id, !options.silentToast);
    if (!prevSnapshot) return;

    if (!options.silentToast) {
      const entryId = generateId();
      this.pushUndoable({
        id: entryId,
        kind: 'item.delete',
        label: `Eliminar "${prevSnapshot.name}"`,
        undoToastText: `Objeto restaurado: "${prevSnapshot.name}"`,
        redoToastText: `Objeto eliminado: "${prevSnapshot.name}"`,
        undo: async () => {
          this.cancelMediaDelete(prevSnapshot.imageKey);
          await this.applyRecordsSnapshotSilent({ items: [prevSnapshot] });
        },
        redo: async () => {
          await this.applyItemDeleteSilent(prevSnapshot.id, true);
        },
      });
      this.notify(`Eliminado: ${prevSnapshot.name}`, 'info', this.makeUndoAction(entryId));
    }
  }

  // ---- Smart Categories & Optional Home Starter Pack ----

  async createCategory(input: {
    name: string;
    icon?: ContainerIconKey | string;
    defaultContainerId?: string | null;
    defaultTags?: string[];
    keywords?: string[];
  }): Promise<Category | null> {
    const cleanName = input.name.trim();
    if (!cleanName) return null;

    const now = this.nextTimestamp();
    const maxSort = this.activeCategories.reduce((m, c) => Math.max(m, c.sortOrder), 0);
    const category: Category = {
      id: generateId(),
      name: cleanName,
      icon: resolveContainerIconKey(input.icon),
      defaultContainerId: input.defaultContainerId ?? null,
      defaultTags: this.dedupeTags(input.defaultTags ?? []),
      keywords: normalizeKeywordList(input.keywords ?? []),
      sortOrder: maxSort + 1,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };

    this.categories = [...this.categories, category];
    await this.commitOptimistic(
      [{ opId: generateId(), type: 'category.upsert', payload: category }],
      [],
      [],
      [category],
    );
    const entryId = generateId();
    this.pushUndoable({
      id: entryId,
      kind: 'category.create',
      label: `Crear categoría "${category.name}"`,
      undoToastText: `Se deshizo la categoría "${category.name}"`,
      redoToastText: `Categoría restaurada: "${category.name}"`,
      undo: async () => {
        await this.applyCategoriesDeleteSilent([category.id]);
      },
      redo: async () => {
        await this.applyRecordsSnapshotSilent({ categories: [category] });
      },
    });
    this.notify(`Categoría creada: ${category.name}`, 'success', this.makeUndoAction(entryId));
    return category;
  }

  async updateCategory(
    id: string,
    patch: Partial<
      Pick<
        Category,
        'name' | 'icon' | 'defaultContainerId' | 'defaultTags' | 'keywords' | 'sortOrder'
      >
    >,
    options: { silentToast?: boolean } = {},
  ): Promise<boolean> {
    const current = this.categories.find((c) => c.id === id);
    if (!current) return false;

    const now = this.nextTimestamp(current.updatedAt);
    const updated: Category = {
      ...current,
      ...patch,
      name: patch.name !== undefined ? patch.name.trim() || current.name : current.name,
      icon:
        patch.icon !== undefined
          ? resolveContainerIconKey(patch.icon)
          : resolveContainerIconKey(current.icon),
      defaultTags:
        patch.defaultTags !== undefined ? this.dedupeTags(patch.defaultTags) : current.defaultTags,
      keywords:
        patch.keywords !== undefined ? normalizeKeywordList(patch.keywords) : current.keywords,
      updatedAt: now,
    };

    this.categories = this.categories.map((c) => (c.id === id ? updated : c));
    await this.commitOptimistic(
      [{ opId: generateId(), type: 'category.upsert', payload: updated }],
      [],
      [],
      [updated],
    );
    if (!options.silentToast) {
      const entryId = generateId();
      const prevSnapshot: Category = {
        ...current,
        defaultTags: [...current.defaultTags],
        keywords: [...current.keywords],
      };
      const nextSnapshot: Category = {
        ...updated,
        defaultTags: [...updated.defaultTags],
        keywords: [...updated.keywords],
      };
      this.pushUndoable({
        id: entryId,
        kind: 'category.update',
        label: `Editar categoría "${updated.name}"`,
        undoToastText: `Se restauró la categoría "${prevSnapshot.name}"`,
        redoToastText: `Categoría actualizada: "${nextSnapshot.name}"`,
        undo: async () => {
          await this.applyRecordsSnapshotSilent({ categories: [prevSnapshot] });
        },
        redo: async () => {
          await this.applyRecordsSnapshotSilent({ categories: [nextSnapshot] });
        },
      });
      this.notify(
        `Categoría actualizada: ${updated.name}`,
        'success',
        this.makeUndoAction(entryId),
      );
    }
    return true;
  }

  private async applyCategoriesDeleteSilent(ids: string[]): Promise<Category[]> {
    const idSet = new Set(ids);
    const targets = this.categories.filter((c) => idSet.has(c.id) && c.deletedAt === null);
    if (targets.length === 0) return [];

    const maxTs = Math.max(0, ...targets.map((c) => c.updatedAt));
    const now = this.nextTimestamp(maxTs);
    const prevSnapshots = targets.map((c) => ({
      ...c,
      defaultTags: [...c.defaultTags],
      keywords: [...c.keywords],
    }));
    const touched: Category[] = [];
    const ops: SyncOp[] = [];

    this.categories = this.categories.map((c) => {
      if (idSet.has(c.id) && c.deletedAt === null) {
        const next = { ...c, deletedAt: now, updatedAt: now };
        touched.push(next);
        ops.push({
          opId: generateId(),
          type: 'category.delete',
          payload: { id: c.id, deletedAt: now },
        });
        return next;
      }
      return c;
    });

    await this.commitOptimistic(ops, [], [], touched);
    return prevSnapshots;
  }

  async deleteCategory(id: string): Promise<void> {
    const prevSnapshots = await this.applyCategoriesDeleteSilent([id]);
    const prev = prevSnapshots[0];
    if (!prev) return;

    const entryId = generateId();
    this.pushUndoable({
      id: entryId,
      kind: 'category.delete',
      label: `Eliminar categoría "${prev.name}"`,
      undoToastText: `Categoría restaurada: "${prev.name}"`,
      redoToastText: `Categoría eliminada: "${prev.name}"`,
      undo: async () => {
        await this.applyRecordsSnapshotSilent({ categories: [prev] });
      },
      redo: async () => {
        await this.applyCategoriesDeleteSilent([prev.id]);
      },
    });
    this.notify(`Categoría eliminada: ${prev.name}`, 'info', this.makeUndoAction(entryId));
  }

  async setCategoryDefaultContainer(categoryId: string, containerId: string | null): Promise<void> {
    await this.updateCategory(
      categoryId,
      { defaultContainerId: containerId },
      { silentToast: true },
    );
  }

  async restoreMissingPresetCategories(): Promise<number> {
    const missing = findMissingPresetCategories(this.activeCategories);
    const now = this.nextTimestamp();
    const toAdd: Category[] = [];
    const ops: SyncOp[] = [];

    for (const preset of missing) {
      const cat: Category = {
        id: preset.id,
        name: preset.name,
        icon: preset.icon,
        defaultContainerId: null,
        defaultTags: [...preset.defaultTags],
        keywords: [...preset.keywords],
        sortOrder: preset.sortOrder,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      toAdd.push(cat);
      ops.push({ opId: generateId(), type: 'category.upsert', payload: cat });
    }

    if (toAdd.length === 0) {
      this.notify('Ya tienes todas las categorías iniciales activas.', 'info');
      return 0;
    }

    const addMap = new Map(toAdd.map((c) => [c.id, c]));
    this.categories = [...this.categories.filter((c) => !addMap.has(c.id)), ...toAdd];
    await this.commitOptimistic(ops, [], [], toAdd);

    const addedSnapshots = toAdd.map((c) => ({
      ...c,
      defaultTags: [...c.defaultTags],
      keywords: [...c.keywords],
    }));
    const addedIds = addedSnapshots.map((c) => c.id);
    const countLabel =
      toAdd.length === 1 ? '1 categoría inicial' : `${toAdd.length} categorías iniciales`;
    const entryId = generateId();
    this.pushUndoable({
      id: entryId,
      kind: 'category.restore-presets',
      label: `Restaurar ${countLabel}`,
      undoToastText: `Se ocultaron ${countLabel}`,
      redoToastText: `Se restauraron ${countLabel}`,
      undo: async () => {
        await this.applyCategoriesDeleteSilent(addedIds);
      },
      redo: async () => {
        await this.applyRecordsSnapshotSilent({ categories: addedSnapshots });
      },
    });
    this.notify(
      toAdd.length === 1
        ? 'Se restauró 1 categoría inicial.'
        : `Se restauraron ${toAdd.length} categorías iniciales.`,
      'success',
      this.makeUndoAction(entryId),
    );
    return toAdd.length;
  }

  /**
   * Optional 1-click starter home locations: creates selected rooms/boxes (skipping duplicates)
   * and links matching categories that don't have a default location yet.
   */
  async applyStarterHomeLocations(
    selectedKeys: string[],
  ): Promise<{ createdCount: number; linkedCount: number }> {
    const wanted = new Set(selectedKeys);
    if (wanted.size === 0) return { createdCount: 0, linkedCount: 0 };

    const now = this.nextTimestamp();
    const existingSlugs = new Set(
      this.containers.filter((c) => c.deletedAt === null).map((c) => c.slug),
    );
    const byNormName = new Map<string, Container>();
    for (const c of this.containers) {
      if (c.deletedAt === null) {
        byNormName.set(normalizeSearch(c.name), c);
      }
    }

    const resolvedKeyToId = new Map<string, string>();
    const newContainers: Container[] = [];
    const prevCategories: Category[] = [];
    const touchedCategories: Category[] = [];
    const ops: SyncOp[] = [];

    // Process roots first, then children, so parentId resolves cleanly
    const ordered = [
      ...STARTER_HOME_LOCATIONS.filter((t) => t.parentKey === null),
      ...STARTER_HOME_LOCATIONS.filter((t) => t.parentKey !== null),
    ];

    for (const tpl of ordered) {
      if (!wanted.has(tpl.key)) continue;

      const existing = byNormName.get(normalizeSearch(tpl.name));
      if (existing) {
        resolvedKeyToId.set(tpl.key, existing.id);
        continue;
      }

      const parentId = tpl.parentKey ? (resolvedKeyToId.get(tpl.parentKey) ?? null) : null;
      const created: Container = {
        id: generateId(),
        parentId,
        name: tpl.name,
        slug: uniqueSlug(tpl.name, existingSlugs),
        description: '',
        icon: tpl.icon,
        color: '',
        imageKey: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      existingSlugs.add(created.slug);
      byNormName.set(normalizeSearch(created.name), created);
      resolvedKeyToId.set(tpl.key, created.id);
      newContainers.push(created);
      ops.push({ opId: generateId(), type: 'container.upsert', payload: created });
    }

    // Link categories that match selected starter locations and don't have a habitual location yet
    const updatedCategoryIds = new Set<string>();
    for (const tpl of ordered) {
      if (!wanted.has(tpl.key) || !tpl.linkedCategoryId) continue;
      const containerId = resolvedKeyToId.get(tpl.key);
      if (!containerId) continue;
      const cat = this.categories.find(
        (c) => c.id === tpl.linkedCategoryId && c.deletedAt === null && !c.defaultContainerId,
      );
      if (!cat || updatedCategoryIds.has(cat.id)) continue;
      prevCategories.push({
        ...cat,
        defaultTags: [...cat.defaultTags],
        keywords: [...cat.keywords],
      });
      const updatedCat: Category = { ...cat, defaultContainerId: containerId, updatedAt: now };
      updatedCategoryIds.add(cat.id);
      touchedCategories.push(updatedCat);
      ops.push({ opId: generateId(), type: 'category.upsert', payload: updatedCat });
    }

    if (newContainers.length > 0) {
      this.containers = [...this.containers, ...newContainers];
    }
    if (touchedCategories.length > 0) {
      const catMap = new Map(touchedCategories.map((c) => [c.id, c]));
      this.categories = this.categories.map((c) => catMap.get(c.id) ?? c);
    }

    if (ops.length > 0) {
      await this.commitOptimistic(ops, newContainers, [], touchedCategories);
      const parts: string[] = [];
      if (newContainers.length > 0) {
        parts.push(`${newContainers.length} ubicaciones creadas`);
      }
      if (touchedCategories.length > 0) {
        parts.push(`${touchedCategories.length} categorías vinculadas`);
      }
      const summary = parts.join(' · ');
      const createdSnapshots = newContainers.map((c) => ({ ...c }));
      const nextCatSnapshots = touchedCategories.map((c) => ({
        ...c,
        defaultTags: [...c.defaultTags],
        keywords: [...c.keywords],
      }));
      const prevSelection = this.selectedContainerId;
      const entryId = generateId();
      this.pushUndoable({
        id: entryId,
        kind: 'container.starter-pack',
        label: summary,
        undoToastText: 'Se deshicieron las ubicaciones iniciales creadas',
        redoToastText: summary,
        undo: async () => {
          const deleteIds = new Set(createdSnapshots.map((c) => c.id));
          const deleteTs = this.nextTimestamp();
          const undoOps: SyncOp[] = [];
          const deletedContainers: Container[] = [];
          this.containers = this.containers.map((c) => {
            if (deleteIds.has(c.id) && c.deletedAt === null) {
              const next = { ...c, deletedAt: deleteTs, updatedAt: deleteTs };
              deletedContainers.push(next);
              return next;
            }
            return c;
          });
          // Delete children before parents to keep reparenting clean
          const reverseOrdered = [...deletedContainers].reverse();
          for (const c of reverseOrdered) {
            undoOps.push({
              opId: generateId(),
              type: 'container.delete',
              payload: { id: c.id, deletedAt: deleteTs, strategy: 'reparent' },
            });
          }
          const restoredCats = prevCategories.map((c) => ({ ...c, updatedAt: deleteTs }));
          if (restoredCats.length > 0) {
            const catMap = new Map(restoredCats.map((c) => [c.id, c]));
            this.categories = this.categories.map((c) => catMap.get(c.id) ?? c);
            for (const c of restoredCats) {
              undoOps.push({ opId: generateId(), type: 'category.upsert', payload: c });
            }
          }
          if (deleteIds.has(this.selectedContainerId)) {
            this.selectedContainerId = prevSelection;
          }
          await this.commitOptimistic(undoOps, deletedContainers, [], restoredCats);
        },
        redo: async () => {
          await this.applyRecordsSnapshotSilent({
            containers: createdSnapshots,
            categories: nextCatSnapshots,
          });
        },
      });
      this.notify(summary, 'success', this.makeUndoAction(entryId));
    } else {
      this.notify('Esas ubicaciones ya existen en tu inventario.', 'info');
    }

    return { createdCount: newContainers.length, linkedCount: touchedCategories.length };
  }

  async downloadExportJson(): Promise<void> {
    let bundle: ExportBundle;
    try {
      bundle = await fetchExportBundle();
    } catch {
      bundle = {
        version: 1,
        exportedAt: Date.now(),
        containers: this.containers.filter((c) => c.deletedAt === null),
        items: this.items.filter((i) => i.deletedAt === null),
        categories: this.categories.filter((c) => c.deletedAt === null),
      };
    }

    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `findgel-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.notify('Respaldo JSON descargado.', 'success');
  }

  async parseBackupJsonFile(file: File): Promise<ExportBundle> {
    let parsed: ExportBundle;
    try {
      const text = await file.text();
      parsed = JSON.parse(text) as ExportBundle;
    } catch {
      throw new Error('El archivo no contiene un JSON válido.');
    }
    if (
      !parsed ||
      parsed.version !== 1 ||
      !Array.isArray(parsed.containers) ||
      !Array.isArray(parsed.items)
    ) {
      throw new Error('Formato de respaldo incompatible. Usa un JSON exportado desde Findgel.');
    }
    return parsed;
  }

  async importParsedBundle(parsed: ExportBundle): Promise<void> {
    try {
      const stats = await uploadImportBundle(parsed);
      this.undoHistory.clear();
      this.undoVersion += 1;
      this.detailQuantitySession = null;
      await this.syncNow(true);
      this.notify(
        `Importados ${stats.containersImported} ubicaciones y ${stats.itemsImported} objetos.`,
        'success',
      );
    } catch {
      throw new Error('No se pudo importar el respaldo. Revisa tu conexión e intenta de nuevo.');
    }
  }

  async importJsonFile(file: File): Promise<void> {
    const parsed = await this.parseBackupJsonFile(file);
    await this.importParsedBundle(parsed);
  }
}

export const store = new InventoryStore();
