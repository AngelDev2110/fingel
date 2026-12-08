<script lang="ts">
  import { resolveContainerTone } from '../../shared/colors';
  import { resolveContainerIconKey } from '../../shared/icons';
  import type { Container } from '../../shared/types';
  import { filterContainers } from '../lib/search';
  import { store } from '../lib/store.svelte';
  import ContainerTreeNode from './ContainerTreeNode.svelte';
  import Icon from './Icon.svelte';

  let {
    onCreateContainer,
    onMoveContainer,
    onEditContainer,
    onSelectDone,
    onOpenTemplates,
  }: {
    onCreateContainer: (parentId: string | null) => void;
    onMoveContainer: (container: Container) => void;
    onEditContainer: (container: Container) => void;
    onSelectDone?: () => void;
    onOpenTemplates?: () => void;
  } = $props();

  let treeQuery = $state('');
  let treeScrollEl = $state<HTMLDivElement | null>(null);
  let showTreeTop = $state(false);

  const showFilter = $derived(store.containerIndex.flat.length > 8);
  const filteredNodes = $derived(
    treeQuery.trim().length > 0 ? filterContainers(store.containerIndex.flat, treeQuery, 40) : [],
  );

  function onTreeScroll() {
    showTreeTop = (treeScrollEl?.scrollTop ?? 0) > 120;
  }

  function scrollTreeToTop() {
    if (!treeScrollEl) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    treeScrollEl.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  }
</script>

<nav class="tree-panel" aria-label="Ubicaciones y contenedores">
  <div class="tree-head">
    <h2>Ubicaciones</h2>
    <button type="button" class="btn btn-soft btn-sm" onclick={() => onCreateContainer(null)}>
      <Icon name="folder-plus" size={14} />
      <span>Nueva</span>
    </button>
  </div>

  <div class="quick-filters">
    <button
      type="button"
      class="filter-row"
      class:selected={store.selectedContainerId === 'ALL'}
      aria-current={store.selectedContainerId === 'ALL' ? 'page' : undefined}
      onclick={() => {
        store.selectedContainerId = 'ALL';
        onSelectDone?.();
      }}
    >
      <span class="filter-lead">
        <Icon name="layers" size={15} />
        <span>Todo el inventario</span>
      </span>
      <span class="count-num">{store.activeItems.length}</span>
    </button>

    <button
      type="button"
      class="filter-row"
      class:selected={store.selectedContainerId === 'UNASSIGNED'}
      aria-current={store.selectedContainerId === 'UNASSIGNED' ? 'page' : undefined}
      onclick={() => {
        store.selectedContainerId = 'UNASSIGNED';
        onSelectDone?.();
      }}
    >
      <span class="filter-lead">
        <Icon name="inbox" size={15} />
        <span>Sin asignar</span>
      </span>
      <span class="count-num">{store.unassignedCount}</span>
    </button>
  </div>

  {#if showFilter}
    <div class="tree-search">
      <Icon name="search" size={13} class="muted" />
      <input
        type="search"
        bind:value={treeQuery}
        placeholder="Filtrar ubicaciones..."
        aria-label="Filtrar ubicaciones"
      />
      {#if treeQuery}
        <button
          type="button"
          class="tree-clear"
          aria-label="Limpiar filtro de ubicaciones"
          onclick={() => (treeQuery = '')}
        >
          <Icon name="x" size={13} />
        </button>
      {/if}
    </div>
  {:else}
    <div class="tree-divider"></div>
  {/if}

  <div bind:this={treeScrollEl} class="tree-scroll" onscroll={onTreeScroll}>
    {#if store.containerIndex.roots.length === 0}
      <div class="tree-empty-box">
        <p class="tree-empty muted">
          Crea cuartos, muebles o cajas para organizar tus objetos por niveles.
        </p>
        {#if onOpenTemplates}
          <button type="button" class="btn btn-soft btn-sm tree-tpl-btn" onclick={onOpenTemplates}>
            <Icon name="layout-template" size={14} />
            <span>Usar plantilla del hogar</span>
          </button>
        {/if}
      </div>
    {:else if treeQuery.trim().length > 0}
      {#if filteredNodes.length === 0}
        <p class="tree-empty muted">Sin ubicaciones coincidentes.</p>
      {:else}
        <ul class="flat-results">
          {#each filteredNodes as node (node.container.id)}
            {@const nodeTone = resolveContainerTone(node.container, store.containerIndex)}
            <li>
              <button
                type="button"
                class="flat-row"
                class:selected={store.selectedContainerId === node.container.id}
                data-tone={nodeTone ?? undefined}
                aria-current={store.selectedContainerId === node.container.id ? 'page' : undefined}
                onclick={() => {
                  store.selectedContainerId = node.container.id;
                  onSelectDone?.();
                }}
              >
                <span class="flat-icon" data-tone={nodeTone ?? undefined}>
                  <Icon name={resolveContainerIconKey(node.container.icon)} size={14} />
                </span>
                <span class="flat-text">
                  <strong>{node.container.name}</strong>
                  {#if node.depth > 0}
                    <small>{node.breadcrumbParts.slice(0, -1).join(' / ')}</small>
                  {/if}
                </span>
                <span class="count-num">{node.totalItemCount}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    {:else}
      <ul class="tree-root">
        {#each store.containerIndex.roots as root (root.container.id)}
          <ContainerTreeNode
            node={root}
            onCreateChild={(parentId) => onCreateContainer(parentId)}
            {onMoveContainer}
            {onEditContainer}
            {onSelectDone}
          />
        {/each}
      </ul>
    {/if}
  </div>

  {#if showTreeTop}
    <div class="tree-top-bar">
      <button
        type="button"
        class="btn btn-sm tree-top-btn"
        aria-label="Volver arriba en ubicaciones"
        onclick={scrollTreeToTop}
      >
        <Icon name="arrow-up" size={13} />
        <span>Volver arriba</span>
      </button>
    </div>
  {/if}
</nav>

<style>
  .tree-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: 1;
    width: 100%;
    min-width: 0;
    min-height: 0;
    overflow-x: clip;
  }

  .tree-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
  }

  .tree-head h2 {
    margin: 0;
    font-size: 0.92rem;
    font-weight: 600;
    color: var(--text);
  }

  .btn-sm {
    min-height: 30px;
    padding: 3px 9px;
    font-size: 0.82rem;
  }

  .quick-filters {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex-shrink: 0;
  }

  .filter-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 7px 8px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    font-weight: 500;
    font-size: 0.89rem;
    text-align: left;
  }

  .filter-lead {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    color: inherit;
  }

  .filter-row:hover {
    background: var(--surface-elev);
  }

  .filter-row.selected {
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 600;
  }

  .count-num {
    font-size: 0.78rem;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
  }

  .filter-row.selected .count-num,
  .flat-row.selected .count-num {
    color: var(--accent);
  }

  .tree-search {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 0 8px;
    min-height: 34px;
    border: 1px solid var(--border-control);
    border-radius: var(--radius-sm);
    background: var(--bg);
    flex-shrink: 0;
  }

  .tree-search:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 24%, transparent);
  }

  .tree-search input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    padding: 6px 0;
    font-size: 0.85rem;
    outline: none;
  }

  .tree-search input::-webkit-search-cancel-button {
    display: none;
  }

  .tree-clear {
    width: 24px;
    height: 24px;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--muted);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .tree-clear:hover {
    color: var(--text);
  }

  .tree-divider {
    height: 1px;
    background: var(--border);
    margin: 2px 0;
    flex-shrink: 0;
  }

  .tree-scroll {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-x: clip;
    padding-right: 2px;
  }

  @media (min-width: 768px) {
    .tree-panel {
      overflow: hidden;
    }

    .tree-scroll {
      overflow-x: hidden;
      overflow-y: auto;
      overscroll-behavior: contain;
    }
  }

  .tree-root,
  .flat-results {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
    max-width: 100%;
  }

  .flat-results li {
    min-width: 0;
    max-width: 100%;
  }

  .flat-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 7px 8px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    text-align: left;
  }

  .flat-row:hover {
    background: var(--surface-elev);
  }

  .flat-row.selected {
    background: var(--tone-soft, var(--accent-soft));
    color: var(--tone-fg, var(--accent));
  }

  .flat-icon {
    width: 24px;
    height: 24px;
    border-radius: var(--radius-sm);
    background: var(--tone-soft, transparent);
    border: 1px solid var(--tone-border, transparent);
    display: inline-grid;
    place-items: center;
    color: var(--tone-fg, var(--muted));
    flex-shrink: 0;
  }

  .flat-row.selected .flat-icon,
  .flat-row.selected .count-num {
    color: var(--tone-fg, var(--accent));
  }

  .flat-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .flat-text strong {
    font-size: 0.88rem;
    font-weight: 550;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .flat-text small {
    font-size: 0.74rem;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tree-empty-box {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    padding: 6px 4px;
  }

  .tree-empty {
    font-size: 0.85rem;
    padding: 6px 4px;
    margin: 0;
  }

  .tree-empty-box .tree-empty {
    padding: 0;
  }

  .tree-tpl-btn {
    width: 100%;
    justify-content: center;
  }

  .tree-top-bar {
    flex-shrink: 0;
    padding-top: 8px;
    border-top: 1px solid var(--border);
  }

  .tree-top-btn {
    width: 100%;
    justify-content: center;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .filter-row,
    .flat-row {
      min-height: 44px;
      padding: 9px 10px;
    }

    .tree-search {
      min-height: 44px;
    }

    .tree-search input {
      font-size: 16px;
    }

    .tree-clear {
      width: 44px;
      height: 44px;
    }

    .btn-sm {
      min-height: 44px;
      padding: 6px 12px;
    }
  }
</style>
