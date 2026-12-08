<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import { resolveContainerTone } from '../shared/colors';
  import { resolveContainerIconKey } from '../shared/icons';
  import { tagCanonicalKey } from '../shared/presets';
  import type { Category, Container, Item } from '../shared/types';
  import AddItemSheet from './components/AddItemSheet.svelte';
  import AppSkeleton from './components/AppSkeleton.svelte';
  import AuthGate from './components/AuthGate.svelte';
  import CatalogsView, { type CatalogTab } from './components/CatalogsView.svelte';
  import CategoryDialog, { type CategoryDialogMode } from './components/CategoryDialog.svelte';
  import ContainerTree from './components/ContainerTree.svelte';
  import EditDialog, { type EditMode } from './components/EditDialog.svelte';
  import Icon from './components/Icon.svelte';
  import ItemDetailDialog from './components/ItemDetailDialog.svelte';
  import LoadingSpinner from './components/LoadingSpinner.svelte';
  import MoveDialog, { type MoveTarget } from './components/MoveDialog.svelte';
  import PhotoLightbox, { type LightboxPhoto } from './components/PhotoLightbox.svelte';
  import ProgressBar from './components/ProgressBar.svelte';
  import ProgressiveImage from './components/ProgressiveImage.svelte';
  import ResultList from './components/ResultList.svelte';
  import SearchBar from './components/SearchBar.svelte';
  import SettingsDialog from './components/SettingsDialog.svelte';
  import ToastHost from './components/ToastHost.svelte';
  import { getMediaUrl } from './lib/api';
  import { bindVisualViewportKeyboardOffset } from './lib/ios';
  import { store } from './lib/store.svelte';

  let searchInputEl = $state<HTMLInputElement | null>(null);
  let resultListRef = $state<ResultList | null>(null);
  let topSentinelEl = $state<HTMLDivElement | null>(null);
  let headerStuck = $state(false);
  let showBackToTop = $state(false);

  let viewItem = $state<Item | null>(null);
  let moveTarget = $state<MoveTarget | null>(null);
  let editMode = $state<EditMode | null>(null);
  let categoryMode = $state<CategoryDialogMode | null>(null);
  let lightboxPhoto = $state<LightboxPhoto | null>(null);
  let settingsOpen = $state(false);
  let addSheetOpen = $state(false);
  let addPrefillName = $state('');
  let addPrefillContainerId = $state<string | null>(null);
  let activeView = $state<'inventory' | 'catalogs'>('inventory');
  let catalogTab = $state<CatalogTab>('categories');
  let mobileTab = $state<'items' | 'containers'>('items');

  const isMac =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
  let showAllFilterTags = $state(false);

  let cleanupViewport: (() => void) | null = null;

  const selectedNode = $derived(
    store.selectedContainerId !== 'ALL' && store.selectedContainerId !== 'UNASSIGNED'
      ? (store.containerIndex.byId.get(store.selectedContainerId) ?? null)
      : null,
  );

  const selectedNodeTone = $derived(
    selectedNode ? resolveContainerTone(selectedNode.container, store.containerIndex) : null,
  );

  const visibleFilterTags = $derived.by(() => {
    const all = store.scopedUsedTags;
    if (showAllFilterTags || all.length <= 4) return all.slice(0, 14);
    const top = all.slice(0, 4);
    if (store.selectedTag) {
      const activeKey = tagCanonicalKey(store.selectedTag);
      if (!top.some((e) => e.canonical === activeKey)) {
        const activeEntry = all.find((e) => e.canonical === activeKey);
        if (activeEntry) return [...top.slice(0, 3), activeEntry];
      }
    }
    return top;
  });

  const hiddenFilterTagCount = $derived(
    Math.max(0, Math.min(store.scopedUsedTags.length, 14) - visibleFilterTags.length),
  );

  const hasActiveFilter = $derived(
    store.query.trim().length > 0 || store.selectedTag !== null || store.onlyOutOfStock,
  );

  const scopeTotalCount = $derived.by(() => {
    if (selectedNode) return selectedNode.totalItemCount;
    if (store.selectedContainerId === 'UNASSIGNED') return store.unassignedCount;
    return store.activeItems.length;
  });

  const countLabel = $derived.by(() => {
    const visible = store.visibleItems.length;
    if (hasActiveFilter) {
      return `${visible} de ${scopeTotalCount}`;
    }
    return visible === 1 ? '1 objeto' : `${visible} objetos`;
  });

  // Quiet sync indicator: silent on fast (<250ms) delta syncs; clear and reassuring when slow, offline, or failing
  const syncNotice = $derived.by<{
    label: string;
    kind: 'syncing' | 'warn' | 'error' | 'offline';
    title?: string;
  } | null>(() => {
    if (store.syncState === 'syncing' && store.showSyncIndicator) {
      return { label: 'Sincronizando...', kind: 'syncing', title: 'Sincronizando cambios...' };
    }
    if (store.syncState === 'error') {
      const n = store.pendingOps.length;
      return {
        label:
          n > 0
            ? `Error al sincronizar · ${n} pendiente${n === 1 ? '' : 's'} · Reintentar`
            : 'Error al sincronizar · Reintentar',
        kind: 'error',
        title: store.lastSyncError || 'Toca para reintentar la sincronización.',
      };
    }
    if (store.syncState === 'offline') {
      const n = store.pendingOps.length;
      return {
        label:
          n > 0
            ? `Sin conexión · ${n} guardado${n === 1 ? '' : 's'} aquí`
            : 'Sin conexión · guardado aquí',
        kind: 'offline',
        title: 'Tus cambios se guardan en este dispositivo y se subirán al volver la red.',
      };
    }
    if (store.pendingOps.length > 0) {
      const n = store.pendingOps.length;
      return {
        label: n === 1 ? '1 cambio pendiente' : `${n} cambios pendientes`,
        kind: 'warn',
        title: 'Toca para sincronizar los cambios pendientes ahora.',
      };
    }
    return null;
  });

  function handleSyncNoticeClick() {
    if (store.syncState === 'offline') {
      store.notify(
        'Sin conexión. Tus cambios siguen seguros en este dispositivo y se subirán al volver la red.',
        'info',
      );
      return;
    }
    void store.syncNow();
  }

  function prefersReducedMotion(): boolean {
    return (
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function scrollToTop() {
    if (typeof window === 'undefined') return;
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }

  function updateBackToTop() {
    if (typeof window === 'undefined') return;
    showBackToTop = window.scrollY > 140;
  }

  async function jumpToSearch() {
    activeView = 'inventory';
    mobileTab = 'items';
    await tick();
    scrollToTop();
    // Focus after scroll initiates so mobile keyboards open smoothly over the search input
    setTimeout(() => {
      searchInputEl?.focus();
    }, 60);
  }

  function openInventory(nextMobileTab: 'items' | 'containers' = 'items') {
    activeView = 'inventory';
    mobileTab = nextMobileTab;
    scrollToTop();
  }

  function openCatalogs(subTab?: CatalogTab) {
    if (subTab) {
      catalogTab = subTab;
    }
    activeView = 'catalogs';
    scrollToTop();
  }

  // Fallback for browsers without CSS scroll-state queries (Safari / Firefox)
  $effect(() => {
    const sentinel = topSentinelEl;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          headerStuck = !entry.isIntersecting;
        }
      },
      { threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  });

  $effect(() => {
    void activeView;
    void mobileTab;
    void catalogTab;
    void tick().then(updateBackToTop);
  });

  function openAddItem(prefillName = '', explicitContainerId?: string | null) {
    addPrefillName = prefillName;
    addPrefillContainerId =
      explicitContainerId !== undefined
        ? explicitContainerId
        : (selectedNode?.container.id ?? null);
    addSheetOpen = true;
  }

  function onGlobalKeydown(event: KeyboardEvent) {
    const tag = (event.target as HTMLElement | null)?.tagName;
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    const hasOpenDialog = Boolean(document.querySelector('dialog[open]'));

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (!hasOpenDialog) {
        activeView = 'inventory';
        mobileTab = 'items';
        void tick().then(() => {
          searchInputEl?.focus();
          searchInputEl?.select();
        });
      }
      return;
    }

    if (!isTyping && !hasOpenDialog && (event.metaKey || event.ctrlKey) && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        if (store.canUndo) {
          event.preventDefault();
          void store.undoLast();
        }
        return;
      }
      if ((key === 'z' && event.shiftKey) || (key === 'y' && !event.metaKey)) {
        if (store.canRedo) {
          event.preventDefault();
          void store.redoLast();
        }
        return;
      }
    }

    if (isTyping || hasOpenDialog || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }

    if (event.key === '/') {
      event.preventDefault();
      activeView = 'inventory';
      mobileTab = 'items';
      void tick().then(() => {
        searchInputEl?.focus();
      });
    } else if (event.key.toLowerCase() === 'n' || event.key.toLowerCase() === 'c') {
      event.preventDefault();
      openAddItem();
    }
  }

  function onVisibilityOrOnline() {
    if (document.visibilityState === 'visible') {
      void store.syncNow();
    }
  }

  onMount(() => {
    void store.init();
    cleanupViewport = bindVisualViewportKeyboardOffset();
    updateBackToTop();
    window.addEventListener('scroll', updateBackToTop, { passive: true });
    window.addEventListener('keydown', onGlobalKeydown);
    window.addEventListener('online', onVisibilityOrOnline);
    document.addEventListener('visibilitychange', onVisibilityOrOnline);
  });

  onDestroy(() => {
    cleanupViewport?.();
    window.removeEventListener('scroll', updateBackToTop);
    window.removeEventListener('keydown', onGlobalKeydown);
    window.removeEventListener('online', onVisibilityOrOnline);
    document.removeEventListener('visibilitychange', onVisibilityOrOnline);
  });

  function openViewItem(item: Item) {
    viewItem = item;
  }

  function openMoveItem(item: Item) {
    moveTarget = { kind: 'item', item };
  }

  function openMoveContainer(container: Container) {
    moveTarget = { kind: 'container', container };
  }

  function openEditItem(item: Item) {
    editMode = { kind: 'item', item };
  }

  function openEditContainer(container: Container) {
    editMode = { kind: 'container-edit', container };
  }

  function openCreateContainer(parentId: string | null) {
    editMode = { kind: 'container-new', parentId };
  }

  function openItemPhoto(item: Item) {
    if (!item.imageKey) return;
    const locParts = item.containerId
      ? store.containerIndex.byId.get(item.containerId)?.breadcrumbParts
      : ['Sin asignar'];
    lightboxPhoto = {
      imageKey: item.imageKey,
      title: item.name,
      subtitle: locParts?.join(' / '),
    };
  }

  function openContainerPhoto(container: Container) {
    if (!container.imageKey) return;
    const node = store.containerIndex.byId.get(container.id);
    lightboxPhoto = {
      imageKey: container.imageKey,
      title: container.name,
      subtitle: node?.breadcrumbParts.join(' / '),
    };
  }
</script>

{#if !store.booted}
  <AppSkeleton variant="full" delayMs={150} label="Cargando tu inventario..." />
{:else if store.offlineWithoutCache}
  <main class="offline-recovery-shell">
    <div class="offline-recovery-card" role="alert">
      <span class="offline-recovery-icon">
        <Icon name="cloud-off" size={22} />
      </span>
      <h1>Sin conexión y sin copia local</h1>
      <p class="muted">
        Este dispositivo aún no tiene una copia descargada de tu inventario (o el navegador limpió
        la caché). Conéctate a internet para cargar tus objetos.
      </p>
      <button type="button" class="btn btn-primary" onclick={() => void store.retryInit()}>
        <Icon name="refresh-cw" size={15} />
        <span>Reintentar conexión</span>
      </button>
    </div>
  </main>
{:else if store.authStatus && store.authStatus.authRequired && !store.authStatus.authenticated}
  <AuthGate />
{:else}
  <div class="app-frame">
    <div bind:this={topSentinelEl} class="top-sentinel" aria-hidden="true"></div>

    <div class="top-bar-wrap fg-top-bar-wrap" class:is-stuck={headerStuck}>
      <div class="top-bar-surface fg-top-bar-surface">
        <header class="top-bar">
          <div class="top-start">
            <div class="brand">
              <button
                type="button"
                class="brand-btn"
                aria-label={activeView === 'catalogs'
                  ? 'Findgel, volver al inventario'
                  : 'Findgel, volver arriba'}
                onclick={() => openInventory('items')}
              >
                <span class="brand-mark">
                  <Icon name="box" size={18} />
                </span>
                <strong>Findgel</strong>
              </button>

              {#if syncNotice}
                <button
                  type="button"
                  class="sync-status desktop-sync-pill"
                  class:warn={syncNotice.kind === 'warn' || syncNotice.kind === 'offline'}
                  class:err={syncNotice.kind === 'error'}
                  title={syncNotice.title}
                  onclick={handleSyncNoticeClick}
                >
                  {#if syncNotice.kind === 'syncing'}
                    <LoadingSpinner size={12} tone="muted" label="Sincronizando cambios" />
                  {:else if syncNotice.kind === 'error'}
                    <Icon name="circle-alert" size={13} />
                  {:else}
                    <Icon name="cloud-off" size={13} />
                  {/if}
                  <span>{syncNotice.label}</span>
                </button>
              {/if}
            </div>

            <nav class="desktop-nav" aria-label="Navegación principal">
              <button
                type="button"
                class="desktop-nav-btn"
                class:active={activeView === 'inventory'}
                aria-current={activeView === 'inventory' ? 'page' : undefined}
                onclick={() => openInventory('items')}
              >
                <Icon name="layers" size={15} />
                <span>Inventario</span>
              </button>
              <button
                type="button"
                class="desktop-nav-btn"
                class:active={activeView === 'catalogs'}
                aria-current={activeView === 'catalogs' ? 'page' : undefined}
                onclick={() => openCatalogs()}
              >
                <Icon name="book-open" size={15} />
                <span>Catálogos</span>
              </button>
            </nav>
          </div>

          <div class="top-actions">
            {#if store.canUndo}
              <button
                type="button"
                class="btn btn-ghost top-undo-btn"
                title={`Deshacer: ${store.lastUndoLabel} (${isMac ? '⌘Z' : 'Ctrl+Z'})`}
                aria-label={`Deshacer: ${store.lastUndoLabel}`}
                onclick={() => void store.undoLast()}
              >
                <Icon name="undo-2" size={15} />
                <span class="top-undo-label">Deshacer</span>
              </button>
            {/if}

            <button
              type="button"
              class="btn top-btn mobile-catalogs-btn"
              class:active={activeView === 'catalogs'}
              aria-current={activeView === 'catalogs' ? 'page' : undefined}
              title="Catálogos y plantillas"
              onclick={() => openCatalogs()}
            >
              <Icon name="book-open" size={15} />
              <span>Catálogos</span>
            </button>

            <button
              type="button"
              class="btn btn-primary desktop-add"
              title="Agregar objeto (N)"
              onclick={() => openAddItem()}
            >
              <Icon name="plus" size={15} />
              <span>Agregar objeto</span>
            </button>
            <button
              type="button"
              class="btn top-btn"
              title="Ajustes y respaldo"
              onclick={() => (settingsOpen = true)}
            >
              <Icon name="settings" size={15} />
              <span>Ajustes</span>
            </button>
          </div>
        </header>

        {#if syncNotice}
          <button
            type="button"
            class="mobile-sync-banner"
            class:warn={syncNotice.kind === 'warn' || syncNotice.kind === 'offline'}
            class:err={syncNotice.kind === 'error'}
            onclick={handleSyncNoticeClick}
          >
            {#if syncNotice.kind === 'syncing'}
              <LoadingSpinner size={12} tone="muted" label="Sincronizando cambios" />
            {:else if syncNotice.kind === 'error'}
              <Icon name="circle-alert" size={13} />
            {:else}
              <Icon name="cloud-off" size={13} />
            {/if}
            <span>{syncNotice.label}</span>
          </button>
        {/if}

        {#if store.initialSyncing}
          <div class="topbar-progress">
            <ProgressBar slim label="Descargando tu inventario" />
          </div>
        {/if}
      </div>
    </div>

    <div class="app-shell">
      {#if activeView === 'catalogs'}
        <CatalogsView
          bind:activeTab={catalogTab}
          onCreateCategory={() => (categoryMode = { kind: 'new' })}
          onEditCategory={(cat: Category, focusField?: 'name' | 'keywords') =>
            (categoryMode = { kind: 'edit', category: cat, focusField })}
          onSelectContainer={(containerId: string) => {
            store.selectedContainerId = containerId;
            store.query = '';
            openInventory('items');
          }}
          onSelectTag={(tag: string) => {
            store.selectedTag = tag;
            openInventory('items');
          }}
        />
      {:else}
        <div class="workspace">
          <aside class="sidebar" class:mobile-visible={mobileTab === 'containers'}>
            <ContainerTree
              onCreateContainer={openCreateContainer}
              onMoveContainer={openMoveContainer}
              onEditContainer={openEditContainer}
              onOpenTemplates={() => openCatalogs('templates')}
              onSelectDone={() => {
                openInventory('items');
              }}
            />
          </aside>

          <main class="main-col" class:mobile-hidden={mobileTab === 'containers'}>
            <div class="search-anchor">
              <SearchBar
                bind:inputEl={searchInputEl}
                onFocusFirstResult={() => resultListRef?.focusFirstResult()}
              />
            </div>

            {#if store.scopedUsedTags.length > 0 || store.scopedOutOfStockCount > 0 || store.selectedTag || store.onlyOutOfStock}
              <div class="quick-filter-bar" role="region" aria-label="Filtros rápidos">
                {#if store.scopedOutOfStockCount > 0 || store.onlyOutOfStock}
                  <button
                    type="button"
                    class="filter-chip stock-chip"
                    class:active={store.onlyOutOfStock}
                    aria-pressed={store.onlyOutOfStock}
                    onclick={() => (store.onlyOutOfStock = !store.onlyOutOfStock)}
                  >
                    <span class="stock-chip-icon">
                      <Icon name="circle-alert" size={13} />
                    </span>
                    <span>Sin stock</span>
                    <span class="chip-count">{store.scopedOutOfStockCount}</span>
                  </button>
                {/if}

                {#each visibleFilterTags as entry (entry.canonical)}
                  {@const isTagActive =
                    store.selectedTag !== null &&
                    tagCanonicalKey(store.selectedTag) === entry.canonical}
                  {@const tagTone = store.getTagTone(entry.tag)}
                  <button
                    type="button"
                    class="filter-chip"
                    class:active={isTagActive}
                    data-tone={tagTone ?? undefined}
                    aria-pressed={isTagActive}
                    onclick={() => (store.selectedTag = isTagActive ? null : entry.tag)}
                  >
                    <Icon name="tag" size={12} />
                    <span>#{entry.tag}</span>
                    <span class="chip-count">{entry.count}</span>
                  </button>
                {/each}

                {#if hiddenFilterTagCount > 0 || (showAllFilterTags && store.scopedUsedTags.length > 4)}
                  <button
                    type="button"
                    class="filter-chip more-chip"
                    aria-expanded={showAllFilterTags}
                    onclick={() => (showAllFilterTags = !showAllFilterTags)}
                  >
                    <span>
                      {showAllFilterTags ? 'Menos' : `Etiquetas (+${hiddenFilterTagCount})`}
                    </span>
                  </button>
                {/if}

                {#if store.selectedTag || store.onlyOutOfStock}
                  <button
                    type="button"
                    class="filter-chip clear-chip"
                    onclick={() => {
                      store.selectedTag = null;
                      store.onlyOutOfStock = false;
                    }}
                  >
                    <Icon name="x" size={13} />
                    <span>Limpiar</span>
                  </button>
                {/if}
              </div>
            {/if}

            <div class="context-bar">
              <div class="context-title">
                {#if selectedNode}
                  <span
                    class="context-icon fg-tone-badge"
                    data-tone={selectedNodeTone ?? undefined}
                  >
                    <Icon name={resolveContainerIconKey(selectedNode.container.icon)} size={16} />
                  </span>
                  <div class="context-copy">
                    {#if selectedNode.breadcrumbParts.length > 1}
                      <div class="context-trail">
                        {selectedNode.breadcrumbParts.slice(0, -1).join(' / ')}
                      </div>
                    {/if}
                    <div class="context-heading-row">
                      <h1>{selectedNode.container.name}</h1>
                      <span class="count-meta">{countLabel}</span>
                      <button
                        type="button"
                        class="scope-reset-btn"
                        title="Volver a todo el inventario"
                        onclick={() => (store.selectedContainerId = 'ALL')}
                      >
                        <Icon name="x" size={12} />
                        <span>Ver todo</span>
                      </button>
                    </div>
                  </div>
                {:else if store.selectedContainerId === 'UNASSIGNED'}
                  <span class="context-icon fg-tone-badge" data-tone="slate">
                    <Icon name="inbox" size={16} />
                  </span>
                  <div class="context-copy">
                    <div class="context-heading-row">
                      <h1>Sin asignar</h1>
                      <span class="count-meta">{countLabel}</span>
                      <button
                        type="button"
                        class="scope-reset-btn"
                        title="Volver a todo el inventario"
                        onclick={() => (store.selectedContainerId = 'ALL')}
                      >
                        <Icon name="x" size={12} />
                        <span>Ver todo</span>
                      </button>
                    </div>
                  </div>
                {:else}
                  <span class="context-icon fg-tone-badge" data-tone="cobalt">
                    <Icon name="layers" size={16} />
                  </span>
                  <div class="context-copy">
                    <div class="context-heading-row">
                      <h1>Todo el inventario</h1>
                      <span class="count-meta">{countLabel}</span>
                    </div>
                  </div>
                {/if}
              </div>

              {#if selectedNode}
                <div class="context-actions">
                  {#if selectedNode.container.imageKey}
                    <button
                      type="button"
                      class="btn btn-sm ctx-photo-btn"
                      title="Ver foto de esta ubicación"
                      onclick={() => openContainerPhoto(selectedNode.container)}
                    >
                      <span class="ctx-thumb">
                        <ProgressiveImage
                          src={getMediaUrl(selectedNode.container.imageKey, 'thumb')}
                          width={24}
                          height={24}
                          loading="eager"
                          iconSize={13}
                        />
                      </span>
                      <span>Foto</span>
                    </button>
                  {/if}
                  <button
                    type="button"
                    class="btn btn-soft btn-sm"
                    onclick={() => openAddItem('', selectedNode.container.id)}
                  >
                    <Icon name="plus" size={14} />
                    <span>Guardar aquí</span>
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    onclick={() => openCreateContainer(selectedNode.container.id)}
                  >
                    <Icon name="folder-plus" size={14} />
                    <span>Subcaja</span>
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    onclick={() => openMoveContainer(selectedNode.container)}
                  >
                    <Icon name="arrow-right-left" size={14} />
                    <span>Mover</span>
                  </button>
                </div>
              {/if}
            </div>

            <ResultList
              bind:this={resultListRef}
              onViewItem={openViewItem}
              onMoveItem={openMoveItem}
              onQuickCreate={(prefill) => openAddItem(prefill ?? '')}
              onPreviewPhoto={openItemPhoto}
            />
          </main>
        </div>
      {/if}
    </div>

    <!-- Thumb-zone mobile bottom bar -->
    <nav class="mobile-nav" aria-label="Navegación principal">
      <button
        type="button"
        class="mobile-tab-btn"
        class:active={activeView === 'inventory' && mobileTab === 'items'}
        aria-current={activeView === 'inventory' && mobileTab === 'items' ? 'page' : undefined}
        onclick={() => openInventory('items')}
      >
        <Icon name="layers" size={18} />
        <span>Objetos</span>
      </button>

      <button
        type="button"
        class="mobile-tab-btn"
        class:active={activeView === 'inventory' &&
          mobileTab === 'items' &&
          store.query.trim().length > 0}
        onclick={() => void jumpToSearch()}
      >
        <Icon name="search" size={18} />
        <span>Buscar</span>
      </button>

      <button
        type="button"
        class="mobile-tab-btn"
        class:active={activeView === 'inventory' && mobileTab === 'containers'}
        aria-current={activeView === 'inventory' && mobileTab === 'containers' ? 'page' : undefined}
        onclick={() => openInventory('containers')}
      >
        <Icon name="folder" size={18} />
        <span>Ubicaciones</span>
      </button>

      <button type="button" class="btn btn-primary mobile-save-btn" onclick={() => openAddItem()}>
        <Icon name="plus" size={16} />
        <span>Agregar</span>
      </button>
    </nav>

    {#if showBackToTop}
      <button
        type="button"
        class="btn back-to-top"
        class:with-toast={Boolean(store.toast)}
        aria-label="Volver arriba"
        title="Volver arriba"
        onclick={scrollToTop}
      >
        <Icon name="arrow-up" size={15} />
        <span>Volver arriba</span>
      </button>
    {/if}

    <ToastHost />
  </div>

  <AddItemSheet
    bind:open={addSheetOpen}
    initialName={addPrefillName}
    initialContainerId={addPrefillContainerId}
    onPreviewPhoto={(preview) => (lightboxPhoto = preview)}
  />
  <ItemDetailDialog
    bind:item={viewItem}
    onEdit={openEditItem}
    onMove={(item) => (moveTarget = { kind: 'item', item })}
    onPreviewPhoto={openItemPhoto}
    onPreviewContainerPhoto={openContainerPhoto}
    onSelectContainer={(containerId) => {
      store.selectedContainerId = containerId ?? 'UNASSIGNED';
      store.query = '';
      openInventory('items');
    }}
    onSelectTag={(tag) => {
      store.selectedTag = tag;
      openInventory('items');
    }}
  />
  <MoveDialog bind:target={moveTarget} />
  <EditDialog bind:mode={editMode} onPreviewPhoto={(preview) => (lightboxPhoto = preview)} />
  <CategoryDialog bind:mode={categoryMode} />
  <PhotoLightbox bind:photo={lightboxPhoto} />
  <SettingsDialog bind:open={settingsOpen} />
{/if}

<style>
  .app-frame {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    overflow-x: clip;
  }

  .offline-recovery-shell {
    min-height: 100dvh;
    display: grid;
    place-items: center;
    padding: 20px;
  }

  .offline-recovery-card {
    width: min(390px, 100%);
    padding: 24px;
    border-radius: var(--radius-lg);
    border: 1px solid var(--border);
    background: var(--surface);
    box-shadow: var(--shadow-surface);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }

  .offline-recovery-icon {
    width: 40px;
    height: 40px;
    border-radius: var(--radius-sm);
    background: var(--tone-amber-soft);
    color: var(--warn);
    display: grid;
    place-items: center;
  }

  .offline-recovery-card h1 {
    margin: 0;
    font-size: 1.12rem;
    font-weight: 650;
  }

  .offline-recovery-card p {
    margin: 0 0 4px;
    font-size: 0.88rem;
    line-height: 1.48;
  }

  .top-sentinel {
    height: 1px;
    margin-bottom: -1px;
    pointer-events: none;
  }

  /* Full-bleed sticky top header with state-aware elevation (scroll-state + IO fallback) */
  .top-bar-wrap {
    position: sticky;
    top: 0;
    z-index: 25;
    container-type: scroll-state;
    container-name: top-header;
  }

  .top-bar-surface {
    position: relative;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    padding-top: env(safe-area-inset-top);
    transition:
      border-color 140ms ease,
      box-shadow 140ms ease;
  }

  .top-bar-wrap.is-stuck .top-bar-surface {
    border-bottom-color: var(--border-strong);
    box-shadow: var(--shadow-sticky);
  }

  .top-bar {
    max-width: 1180px;
    margin: 0 auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px max(14px, env(safe-area-inset-right)) 8px max(14px, env(safe-area-inset-left));
  }

  @media (min-width: 768px) {
    .top-bar {
      padding: 10px max(20px, env(safe-area-inset-right)) 10px max(20px, env(safe-area-inset-left));
    }
  }

  .topbar-progress {
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px;
  }

  .top-start {
    display: flex;
    align-items: center;
    gap: 14px;
    min-width: 0;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .desktop-nav {
    display: none;
  }

  .brand-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 3px 4px 3px 0;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    flex-shrink: 0;
  }

  .brand-mark {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--accent-text);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .brand-btn strong {
    font-size: 1.04rem;
    font-weight: 650;
    letter-spacing: -0.015em;
  }

  .desktop-sync-pill {
    display: none;
  }

  @media (min-width: 768px) {
    .desktop-sync-pill {
      display: inline-flex;
    }
  }

  .mobile-sync-banner {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 6px max(14px, env(safe-area-inset-right)) 6px max(14px, env(safe-area-inset-left));
    border: none;
    border-top: 1px solid var(--border);
    background: var(--bg);
    color: var(--muted);
    font-size: 0.78rem;
    font-weight: 550;
    line-height: 1.3;
    text-align: center;
  }

  .mobile-sync-banner.warn {
    color: var(--warn);
    background: var(--tone-amber-soft);
    border-top-color: var(--tone-amber-border);
  }

  .mobile-sync-banner.err {
    color: var(--danger);
    background: var(--danger-soft);
    border-top-color: var(--danger-border);
  }

  @media (min-width: 768px) {
    .mobile-sync-banner {
      display: none;
    }
  }

  .sync-status {
    align-items: center;
    gap: 5px;
    min-width: 0;
    padding: 3px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--muted);
    font-size: 0.76rem;
    font-weight: 500;
  }

  .sync-status span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sync-status.warn {
    color: var(--warn);
    border-color: var(--tone-amber-border);
    background: var(--tone-amber-soft);
  }

  .sync-status.err {
    color: var(--danger);
    border-color: var(--danger-border);
    background: var(--danger-soft);
  }

  .top-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .top-btn {
    min-height: 36px;
    padding: 6px 10px;
    font-size: 0.86rem;
  }

  .mobile-catalogs-btn.active {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .desktop-add {
    display: none;
  }

  @media (min-width: 768px) {
    .mobile-catalogs-btn {
      display: none;
    }
    .desktop-nav {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
      background: var(--bg);
      flex-shrink: 0;
    }

    .desktop-nav-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 30px;
      padding: 4px 10px;
      border: none;
      border-radius: 4px;
      background: transparent;
      color: var(--muted);
      font-size: 0.85rem;
      font-weight: 540;
      white-space: nowrap;
      transition:
        background-color 110ms ease,
        color 110ms ease;
    }

    .desktop-nav-btn:hover {
      color: var(--text);
    }

    .desktop-nav-btn.active {
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 600;
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 28%, transparent);
    }

    .top-actions {
      gap: 8px;
    }

    .desktop-add {
      display: inline-flex;
    }
  }

  .app-shell {
    flex: 1;
    width: 100%;
    max-width: 1180px;
    margin: 0 auto;
    padding: 0 max(14px, env(safe-area-inset-right)) calc(132px + env(safe-area-inset-bottom))
      max(14px, env(safe-area-inset-left));
  }

  @media (min-width: 768px) {
    .app-shell {
      padding: 0 max(20px, env(safe-area-inset-right)) 72px max(20px, env(safe-area-inset-left));
    }
  }

  .workspace {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 18px;
    padding-top: 12px;
  }

  .sidebar {
    display: none;
    min-width: 0;
    max-width: 100%;
  }

  .sidebar.mobile-visible {
    display: block;
  }

  .main-col {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }

  .main-col.mobile-hidden {
    display: none;
  }

  .search-anchor {
    min-width: 0;
  }

  @media (min-width: 768px) {
    .workspace {
      grid-template-columns: minmax(0, 260px) minmax(0, 1fr);
      align-items: start;
      padding-top: 16px;
    }

    .sidebar {
      display: flex;
      flex-direction: column;
      position: sticky;
      top: 74px;
      height: calc(100dvh - 94px);
      max-height: calc(100dvh - 94px);
      overflow: hidden;
      padding: 12px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border);
      background: var(--surface);
      box-shadow: var(--shadow-surface);
    }

    .main-col,
    .main-col.mobile-hidden {
      display: flex;
    }
  }

  @media (min-width: 1024px) {
    .workspace {
      grid-template-columns: minmax(0, 300px) minmax(0, 1fr);
    }
  }

  .quick-filter-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    overflow-x: auto;
    scroll-padding-inline: 12px;
    padding: 2px 0;
    scrollbar-width: thin;
    scrollbar-color: transparent transparent;
  }

  .quick-filter-bar:hover {
    scrollbar-color: var(--scroll-thumb) transparent;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .quick-filter-bar {
      scrollbar-width: none;
      -ms-overflow-style: none;
    }

    .quick-filter-bar::-webkit-scrollbar {
      display: none;
    }
  }

  .filter-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
    min-height: 32px;
    padding: 4px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--muted);
    font-size: 0.8rem;
    font-weight: 500;
    white-space: nowrap;
    transition:
      background-color 100ms ease,
      border-color 100ms ease,
      color 100ms ease;
  }

  .filter-chip:hover {
    color: var(--text);
    border-color: var(--border-strong);
  }

  .filter-chip[data-tone] {
    border-color: var(--tone-border);
    background: var(--tone-soft);
    color: var(--tone-fg);
  }

  .filter-chip[data-tone]:hover {
    border-color: var(--tone-fg);
    color: var(--tone-fg);
  }

  .filter-chip.active {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 600;
  }

  .filter-chip[data-tone].active {
    border-color: var(--tone-fg);
    background: var(--tone-soft);
    color: var(--tone-fg);
    box-shadow: inset 0 0 0 1px var(--tone-fg);
    font-weight: 600;
  }

  .stock-chip {
    border-color: var(--danger-border);
    background: var(--danger-soft);
    color: var(--danger);
  }

  .stock-chip:hover {
    border-color: var(--danger);
    color: var(--danger);
  }

  .stock-chip-icon {
    display: inline-flex;
    color: var(--danger);
  }

  .stock-chip.active {
    border-color: var(--danger);
    background: var(--danger);
    color: var(--danger-text);
  }

  .stock-chip.active .stock-chip-icon {
    color: var(--danger-text);
  }

  .filter-chip.clear-chip {
    color: var(--danger);
    border-color: color-mix(in srgb, var(--danger) 32%, var(--border));
  }

  .chip-count {
    font-size: 0.74rem;
    font-weight: 560;
    font-variant-numeric: tabular-nums;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .filter-chip {
      min-height: 44px;
      padding: 6px 12px;
      font-size: 0.84rem;
    }

    .scope-reset-btn {
      min-height: 44px;
      padding: 6px 11px;
      font-size: 0.82rem;
    }
  }

  .context-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding-top: 2px;
  }

  .context-title {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    min-width: 0;
    flex: 1 1 220px;
  }

  .context-icon {
    width: 30px;
    height: 30px;
    flex-shrink: 0;
  }

  .context-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .context-trail {
    font-size: 0.78rem;
    font-weight: 500;
    color: var(--muted);
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .context-heading-row {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 4px 8px;
    min-width: 0;
  }

  .context-title h1 {
    margin: 0;
    font-size: 1.12rem;
    font-weight: 650;
    line-height: 1.28;
    overflow-wrap: anywhere;
  }

  .count-meta {
    font-size: 0.82rem;
    font-weight: 500;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .scope-reset-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px 7px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--muted);
    font-size: 0.76rem;
    font-weight: 550;
    line-height: 1.35;
    white-space: nowrap;
    transition:
      background-color 100ms ease,
      border-color 100ms ease,
      color 100ms ease;
  }

  .scope-reset-btn:hover {
    color: var(--text);
    border-color: var(--border-strong);
    background: var(--surface-elev);
  }

  .context-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .btn-sm {
    min-height: 32px;
    padding: 4px 10px;
    font-size: 0.83rem;
  }

  .ctx-photo-btn {
    padding-left: 5px;
  }

  .ctx-thumb {
    width: 24px;
    height: 24px;
    border-radius: 5px;
    overflow: hidden;
    flex-shrink: 0;
  }

  @media (max-width: 767px) {
    .context-actions {
      width: 100%;
    }
  }

  @media (pointer: coarse), (max-width: 767px) {
    .top-btn {
      min-height: 44px;
      padding: 6px 12px;
    }

    .btn-sm {
      min-height: 44px;
      padding: 6px 12px;
      font-size: 0.85rem;
    }
  }

  .mobile-nav {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 30;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr)) auto;
    align-items: center;
    gap: 4px;
    padding: 8px max(10px, env(safe-area-inset-right)) calc(8px + env(safe-area-inset-bottom))
      max(10px, env(safe-area-inset-left));
    background: var(--surface);
    border-top: 1px solid var(--border);
  }

  @media (min-width: 768px) {
    .mobile-nav {
      display: none;
    }
  }

  .mobile-tab-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-width: 0;
    min-height: 44px;
    padding: 4px 2px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    font-size: 0.72rem;
    font-weight: 550;
  }

  .mobile-tab-btn span {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mobile-tab-btn.active {
    color: var(--accent);
    background: var(--accent-soft);
  }

  .mobile-save-btn {
    min-height: 44px;
    padding: 0 13px;
  }

  .back-to-top {
    position: fixed;
    right: max(14px, env(safe-area-inset-right));
    bottom: calc(74px + env(safe-area-inset-bottom));
    z-index: 28;
    min-height: 40px;
    padding: 6px 12px;
    border-color: var(--border-strong);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-sticky);
    font-size: 0.84rem;
    font-weight: 560;
    transition:
      bottom 140ms ease-out,
      opacity 140ms ease-out,
      transform 140ms ease-out,
      background-color 110ms ease,
      border-color 110ms ease,
      color 110ms ease;

    @starting-style {
      opacity: 0;
      transform: translateY(6px);
    }
  }

  .back-to-top.with-toast {
    bottom: calc(128px + env(safe-area-inset-bottom));
  }

  .back-to-top:hover {
    border-color: var(--accent);
    color: var(--accent);
    background: var(--surface);
  }

  @media (min-width: 768px) {
    .back-to-top {
      right: max(22px, env(safe-area-inset-right));
      bottom: 22px;
      min-height: 36px;
      padding: 6px 12px;
    }

    .back-to-top.with-toast {
      right: max(22px, env(safe-area-inset-right));
      bottom: 74px;
    }
  }

  @media (min-width: 1024px) {
    .back-to-top.with-toast {
      bottom: 22px;
    }
  }

  @media (pointer: coarse), (max-width: 767px) {
    .back-to-top {
      min-height: 44px;
      padding: 8px 13px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .back-to-top {
      transition: opacity 70ms ease;

      @starting-style {
        opacity: 0;
        transform: none;
      }
    }
  }

  .top-undo-btn {
    min-height: 36px;
    padding: 5px 10px;
    font-size: 0.84rem;
    color: var(--accent);
    border-color: color-mix(in srgb, var(--accent) 26%, transparent);
    background: var(--accent-soft);
  }

  .top-undo-btn:hover {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 16%, var(--surface));
  }

  .top-undo-label {
    display: none;
  }

  @media (min-width: 768px) {
    .top-undo-label {
      display: inline;
    }
  }

  @media (pointer: coarse), (max-width: 767px) {
    .top-undo-btn {
      min-width: 44px;
      min-height: 44px;
      padding: 6px;
    }
  }
</style>
