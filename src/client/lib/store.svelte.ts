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

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error';

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastMessage {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'error';
  action?: ToastAction;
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
  syncState = $state<SyncState>('idle');
  initialSyncing = $state<boolean>(false);
  showSyncIndicator = $state<boolean>(false);
  lastSyncError = $state<string>('');
  toast = $state<ToastMessage | null>(null);

  // Active navigation, pure search query & quick filters
  selectedContainerId = $state<string | 'ALL' | 'UNASSIGNED'>('ALL');
  selectedTag = $state<string | null>(null);
  onlyOutOfStock = $state<boolean>(false);
  query = $state<string>('');

  private searchEngine = new InventorySearchEngine();
  private searchVersion = $state<number>(0);
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private syncIndicatorTimer: ReturnType<typeof setTimeout> | null = null;
  private syncingInFlight = false;
  private presetsBootstrapped = false;

  containerIndex = $derived<ContainerIndex>(buildContainerIndex(this.containers, this.items));

  activeItems = $derived<Item[]>(
    this.items.filter((i) => i.deletedAt === null).sort((a, b) => b.updatedAt - a.updatedAt),
  );

  activeCategories = $derived<Category[]>(
    this.categories
      .filter((c) => c.deletedAt === null)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es')),
  );

  unassignedCount = $derived<number>(this.activeItems.filter((i) => i.containerId === null).length);

  outOfStockCount = $derived<number>(this.activeItems.filter((i) => i.quantity === 0).length);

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

  notify(text: string, kind: ToastMessage['kind'] = 'info', action?: ToastAction): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toast = { id: Date.now(), text, kind, action };
    this.toastTimer = setTimeout(
      () => {
        this.toast = null;
      },
      action ? 5000 : 3200,
    );
  }

  dismissToast(): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toast = null;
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
      this.booted = true;
      if (this.authStatus.authenticated) {
        if (this.containers.length === 0 && this.items.length === 0 && this.lastSyncAt === 0) {
          this.initialSyncing = true;
        }
        void this.syncNow();
        void this.refreshMediaStatus();
      }
    } catch {
      this.syncState = navigator.onLine ? 'error' : 'offline';
      this.authStatus = {
        authenticated: this.containers.length > 0 || this.items.length > 0,
        authRequired: false,
        hasPasskeys: false,
        ownerSecretConfigured: false,
        rpId: window.location.hostname,
      };
      this.booted = true;
    }
  }

  async onAuthenticated(): Promise<void> {
    if (this.containers.length === 0 && this.items.length === 0) {
      this.initialSyncing = true;
    }
    this.authStatus = await getAuthStatus();
    void this.syncNow(true);
    void this.refreshMediaStatus();
  }

  async logout(): Promise<void> {
    await logoutSession();
    await Promise.all([clearLocalCache(), clearPrivateMediaCache()]);
    this.containers = [];
    this.items = [];
    this.categories = [];
    this.pendingOps = [];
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
    this.rebuildSearch();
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
          this.notify('Algunos cambios fueron rechazados por conflicto.', 'error');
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
        this.authStatus = await getAuthStatus().catch(() => this.authStatus);
        this.syncState = 'idle';
      } else {
        const offline = typeof navigator !== 'undefined' && !navigator.onLine;
        this.syncState = offline ? 'offline' : 'error';
        this.lastSyncError = offline
          ? 'Sin conexión. Tus cambios siguen guardados en este dispositivo.'
          : 'No se pudo conectar con Cloudflare. Toca para reintentar.';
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

    const now = Date.now();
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
      const locName = item.containerId
        ? (this.containerIndex.byId.get(item.containerId)?.container.name ?? 'ubicación')
        : 'Sin asignar';
      this.notify(`Guardado "${item.name}" en ${locName}`, 'success', {
        label: 'Deshacer',
        run: () => {
          this.dismissToast();
          void this.deleteItem(item.id, { silentToast: true });
          this.notify(`Se deshizo "${item.name}"`, 'info');
        },
      });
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

    const now = Date.now();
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

    this.containers = [...this.containers, container];
    this.rememberContainer(container.id);
    await this.commitOptimistic(
      [{ opId: generateId(), type: 'container.upsert', payload: container }],
      [container],
      [],
    );
    if (!options.silentToast) {
      this.notify(`Ubicación creada: ${container.name}`, 'success');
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

    const now = Date.now();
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

    this.containers = this.containers.map((c) => (c.id === id ? updated : c));
    await this.commitOptimistic(
      [{ opId: generateId(), type: 'container.upsert', payload: updated }],
      [updated],
      [],
    );
    if (staleImageKey && this.mediaEnabled) {
      void deleteRemoteMedia(staleImageKey);
    }
    this.notify(`Actualizado: ${updated.name}`, 'success');
    return true;
  }

  async moveContainer(id: string, newParentId: string | null): Promise<boolean> {
    const current = this.containers.find((c) => c.id === id);
    if (!current) return false;
    if (current.parentId === newParentId) return true;

    if (wouldCreateCycle(this.containers, id, newParentId)) {
      this.notify('Movimiento inválido: crearía un ciclo en las ubicaciones.', 'error');
      return false;
    }

    const now = Date.now();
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
    const dest = newParentId
      ? (this.containerIndex.byId.get(newParentId)?.container.name ?? 'destino')
      : 'Nivel raíz';
    this.notify(`Movido "${updated.name}" y su contenido a ${dest}`, 'success');
    return true;
  }

  async deleteContainer(id: string, strategy: 'reparent' | 'cascade'): Promise<void> {
    const target = this.containers.find((c) => c.id === id);
    if (!target) return;

    const now = Date.now();
    const touchedContainers: Container[] = [];
    const touchedItems: Item[] = [];

    if (strategy === 'cascade') {
      const subtree = getDescendantIds(this.containers, id);
      subtree.add(id);

      this.containers = this.containers.map((c) => {
        if (subtree.has(c.id) && c.deletedAt === null) {
          const next = { ...c, deletedAt: now, updatedAt: now };
          touchedContainers.push(next);
          return next;
        }
        return c;
      });
      this.items = this.items.map((i) => {
        if (i.containerId && subtree.has(i.containerId) && i.deletedAt === null) {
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
          const next = { ...c, deletedAt: now, updatedAt: now };
          touchedContainers.push(next);
          return next;
        }
        if (c.parentId === id && c.deletedAt === null) {
          const next = { ...c, parentId: fallbackParent, updatedAt: now };
          touchedContainers.push(next);
          return next;
        }
        return c;
      });
      this.items = this.items.map((i) => {
        if (i.containerId === id && i.deletedAt === null) {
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
          const next = { ...cat, defaultContainerId: null, updatedAt: now };
          touchedCategories.push(next);
          return next;
        }
        return cat;
      });
    }

    if (this.selectedContainerId === id) this.selectedContainerId = 'ALL';

    await this.commitOptimistic(
      [{ opId: generateId(), type: 'container.delete', payload: { id, deletedAt: now, strategy } }],
      touchedContainers,
      touchedItems,
      touchedCategories,
    );
    if (this.mediaEnabled) {
      for (const c of touchedContainers) {
        if (c.deletedAt !== null && c.imageKey) void deleteRemoteMedia(c.imageKey);
      }
      for (const i of touchedItems) {
        if (i.deletedAt !== null && i.imageKey) void deleteRemoteMedia(i.imageKey);
      }
    }
    this.notify(`Ubicación eliminada: ${target.name}`, 'info');
  }

  async updateItem(
    id: string,
    patch: Partial<
      Pick<Item, 'name' | 'containerId' | 'quantity' | 'unit' | 'description' | 'tags' | 'imageKey'>
    >,
  ): Promise<void> {
    const current = this.items.find((i) => i.id === id);
    if (!current) return;

    const now = Date.now();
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

    this.items = this.items.map((i) => (i.id === id ? updated : i));
    if (patch.containerId !== undefined) {
      this.rememberContainer(patch.containerId);
    }
    await this.commitOptimistic(
      [{ opId: generateId(), type: 'item.upsert', payload: updated }],
      [],
      [updated],
    );
    if (staleImageKey && this.mediaEnabled) {
      void deleteRemoteMedia(staleImageKey);
    }
    this.notify(`Guardado: ${updated.name}`, 'success');
  }

  async adjustQuantity(id: string, delta: number): Promise<void> {
    const current = this.items.find((i) => i.id === id);
    if (!current) return;
    const nextQty = Math.max(0, current.quantity + delta);
    if (nextQty === current.quantity) return;

    const now = Date.now();
    const updated: Item = { ...current, quantity: nextQty, updatedAt: now };
    this.items = this.items.map((i) => (i.id === id ? updated : i));
    await this.commitOptimistic(
      [
        {
          opId: generateId(),
          type: 'item.quantity',
          payload: { id, quantity: nextQty, updatedAt: now },
        },
      ],
      [],
      [updated],
    );
  }

  async moveItem(id: string, containerId: string | null): Promise<void> {
    const current = this.items.find((i) => i.id === id);
    if (!current) return;

    const now = Date.now();
    const updated: Item = { ...current, containerId, updatedAt: now };
    this.items = this.items.map((i) => (i.id === id ? updated : i));
    this.rememberContainer(containerId);

    await this.commitOptimistic(
      [{ opId: generateId(), type: 'item.move', payload: { id, containerId, updatedAt: now } }],
      [],
      [updated],
    );
    const dest = containerId
      ? (this.containerIndex.byId.get(containerId)?.container.name ?? 'ubicación')
      : 'Sin asignar';
    this.notify(`Movido "${updated.name}" a ${dest}`, 'success');
  }

  async deleteItem(id: string, options: { silentToast?: boolean } = {}): Promise<void> {
    const current = this.items.find((i) => i.id === id);
    if (!current) return;

    const now = Date.now();
    const updated: Item = { ...current, deletedAt: now, updatedAt: now };
    this.items = this.items.map((i) => (i.id === id ? updated : i));
    await this.commitOptimistic(
      [{ opId: generateId(), type: 'item.delete', payload: { id, deletedAt: now } }],
      [],
      [updated],
    );
    if (current.imageKey && this.mediaEnabled) {
      void deleteRemoteMedia(current.imageKey);
    }
    if (!options.silentToast) {
      this.notify(`Eliminado: ${current.name}`, 'info');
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

    const now = Date.now();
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
    this.notify(`Categoría creada: ${category.name}`, 'success');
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

    const now = Date.now();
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
      this.notify(`Categoría actualizada: ${updated.name}`, 'success');
    }
    return true;
  }

  async deleteCategory(id: string): Promise<void> {
    const current = this.categories.find((c) => c.id === id);
    if (!current) return;

    const now = Date.now();
    const updated: Category = { ...current, deletedAt: now, updatedAt: now };
    this.categories = this.categories.map((c) => (c.id === id ? updated : c));
    await this.commitOptimistic(
      [{ opId: generateId(), type: 'category.delete', payload: { id, deletedAt: now } }],
      [],
      [],
      [updated],
    );
    this.notify(`Categoría eliminada: ${current.name}`, 'info');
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
    const now = Date.now();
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
    this.notify(
      toAdd.length === 1
        ? 'Se restauró 1 categoría inicial.'
        : `Se restauraron ${toAdd.length} categorías iniciales.`,
      'success',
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

    const now = Date.now();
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
      this.notify(parts.join(' · '), 'success');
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

  async importJsonFile(file: File): Promise<void> {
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
    try {
      const stats = await uploadImportBundle(parsed);
      await this.syncNow(true);
      this.notify(
        `Importados ${stats.containersImported} ubicaciones y ${stats.itemsImported} objetos.`,
        'success',
      );
    } catch {
      throw new Error('No se pudo importar el respaldo. Revisa tu conexión e intenta de nuevo.');
    }
  }
}

export const store = new InventoryStore();
