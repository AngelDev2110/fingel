<script lang="ts">
  import { resolveContainerTone, resolveIconTone } from '../../shared/colors';
  import { resolveContainerIconKey } from '../../shared/icons';
  import { normalizeSearch } from '../../shared/normalize';
  import { findMissingPresetCategories } from '../../shared/presets';
  import type { Category } from '../../shared/types';
  import { store } from '../lib/store.svelte';
  import Icon from './Icon.svelte';

  let {
    onCreateCategory,
    onEditCategory,
    onSelectContainer,
  }: {
    onCreateCategory: () => void;
    onEditCategory: (category: Category) => void;
    onSelectContainer: (containerId: string) => void;
  } = $props();

  let filterQuery = $state('');
  let restoring = $state(false);

  const showFilter = $derived(store.activeCategories.length > 8);
  const missingPresets = $derived(findMissingPresetCategories(store.activeCategories));

  const filteredCategories = $derived.by(() => {
    const q = normalizeSearch(filterQuery);
    if (!q) return store.activeCategories;
    return store.activeCategories.filter((cat) => {
      if (normalizeSearch(cat.name).includes(q)) return true;
      if (cat.defaultTags.some((tag) => normalizeSearch(tag).includes(q))) return true;
      if (cat.keywords.some((kw) => normalizeSearch(kw).includes(q))) return true;
      const loc = cat.defaultContainerId
        ? (store.containerIndex.byId.get(cat.defaultContainerId)?.breadcrumb ?? '')
        : '';
      return normalizeSearch(loc).includes(q);
    });
  });

  async function handleRestorePresets() {
    if (restoring) return;
    restoring = true;
    try {
      await store.restoreMissingPresetCategories();
    } finally {
      restoring = false;
    }
  }
</script>

<section class="cat-tab" aria-label="Categorías rápidas">
  <div class="tab-toolbar">
    <div class="toolbar-meta">
      <h2 class="section-title">Categorías rápidas</h2>
      <span class="count-meta tabular">
        {store.activeCategories.length === 1
          ? '1 activa'
          : `${store.activeCategories.length} activas`}
      </span>
    </div>

    <div class="toolbar-actions">
      {#if missingPresets.length > 0}
        <button
          type="button"
          class="btn btn-sm"
          disabled={restoring}
          onclick={() => void handleRestorePresets()}
        >
          <Icon name="refresh-cw" size={14} />
          <span>Restaurar iniciales ({missingPresets.length})</span>
        </button>
      {/if}
      <button type="button" class="btn btn-soft btn-sm" onclick={onCreateCategory}>
        <Icon name="plus" size={14} />
        <span>Nueva categoría</span>
      </button>
    </div>
  </div>

  <p class="section-lead muted">
    Predefine etiquetas, ubicación habitual y palabras clave para registrar tus objetos en un toque.
  </p>

  {#if showFilter}
    <div class="filter-box">
      <Icon name="search" size={14} class="muted" />
      <input
        type="search"
        bind:value={filterQuery}
        placeholder="Filtrar categorías, etiquetas o ubicaciones..."
        aria-label="Filtrar categorías"
      />
      {#if filterQuery}
        <button
          type="button"
          class="filter-clear"
          aria-label="Limpiar filtro de categorías"
          onclick={() => (filterQuery = '')}
        >
          <Icon name="x" size={14} />
        </button>
      {/if}
    </div>
  {/if}

  {#if store.activeCategories.length === 0}
    <div class="empty-surface">
      <p class="empty-title">Sin categorías activas</p>
      <p class="muted empty-sub">
        Crea tu primera categoría o restaura las categorías iniciales del hogar para agilizar el
        guardado.
      </p>
      <div class="empty-actions">
        <button type="button" class="btn btn-primary" onclick={onCreateCategory}>
          <Icon name="plus" size={15} />
          <span>Nueva categoría</span>
        </button>
        <button
          type="button"
          class="btn"
          disabled={restoring}
          onclick={() => void handleRestorePresets()}
        >
          <Icon name="refresh-cw" size={14} />
          <span>Restaurar iniciales</span>
        </button>
      </div>
    </div>
  {:else if filteredCategories.length === 0}
    <div class="empty-surface">
      <p class="empty-title">Sin categorías para "{filterQuery.trim()}"</p>
      <p class="muted empty-sub">Prueba con otro término o limpia el filtro activo.</p>
      <button type="button" class="btn" onclick={() => (filterQuery = '')}>
        <Icon name="x" size={14} />
        <span>Limpiar filtro</span>
      </button>
    </div>
  {:else}
    <ul class="cat-surface" aria-label="Lista de categorías">
      {#each filteredCategories as cat (cat.id)}
        {@const locNode = cat.defaultContainerId
          ? (store.containerIndex.byId.get(cat.defaultContainerId) ?? null)
          : null}
        {@const catTone = resolveIconTone(cat.icon)}
        {@const locTone = locNode
          ? resolveContainerTone(locNode.container, store.containerIndex)
          : null}
        <li class="cat-row">
          <div class="cat-row-top">
            <div class="cat-title-lead">
              <span class="cat-icon fg-tone-badge" data-tone={catTone}>
                <Icon name={resolveContainerIconKey(cat.icon)} size={15} />
              </span>
              <div class="cat-title-line">
                <strong class="cat-name">{cat.name}</strong>
                <span class="cat-kw-count tabular">
                  {cat.keywords.length === 0
                    ? 'Sin palabras clave'
                    : cat.keywords.length === 1
                      ? '1 palabra clave'
                      : `${cat.keywords.length} palabras clave`}
                </span>
              </div>
            </div>

            <div class="cat-actions">
              <button type="button" class="btn btn-sm" onclick={() => onEditCategory(cat)}>
                <Icon name="pencil" size={13} />
                <span>Editar</span>
              </button>
            </div>
          </div>

          <div class="cat-details">
            <div class="cat-meta-row">
              {#if locNode}
                <button
                  type="button"
                  class="loc-jump"
                  data-tone={locTone ?? undefined}
                  title={`Ver ${locNode.breadcrumb} en Inventario`}
                  onclick={() => onSelectContainer(locNode.container.id)}
                >
                  <span class="loc-icon">
                    <Icon name={resolveContainerIconKey(locNode.container.icon)} size={13} />
                  </span>
                  <span class="loc-path">
                    {locNode.breadcrumb}
                    <span class="loc-jump-cue" aria-hidden="true">
                      <Icon name="arrow-up-right" size={12} />
                    </span>
                  </span>
                </button>
              {:else}
                <span class="loc-empty muted">
                  <Icon name="inbox" size={13} />
                  <span>Sin ubicación fija</span>
                </span>
              {/if}
            </div>

            {#if cat.defaultTags.length > 0}
              <div class="cat-tags" aria-label="Etiquetas predefinidas">
                {#each cat.defaultTags as tag (tag)}
                  <span class="tag-token" data-tone={catTone}>
                    <span class="tag-hash" aria-hidden="true">#</span>{tag}
                  </span>
                {/each}
              </div>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .cat-tab {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .tab-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
  }

  .toolbar-meta {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  .section-title {
    margin: 0;
    font-size: 0.98rem;
    font-weight: 620;
    color: var(--text);
  }

  .count-meta {
    font-size: 0.82rem;
    font-weight: 500;
    color: var(--muted);
  }

  .tabular {
    font-variant-numeric: tabular-nums;
  }

  .toolbar-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .section-lead {
    margin: -4px 0 0;
    font-size: 0.86rem;
    max-width: 68ch;
  }

  .btn-sm {
    min-height: 32px;
    padding: 4px 10px;
    font-size: 0.83rem;
  }

  .filter-box {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px;
    min-height: 38px;
    border: 1px solid var(--border-control);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }

  .filter-box:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 24%, transparent);
  }

  .filter-box input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    padding: 7px 0;
    font-size: 0.88rem;
    outline: none;
  }

  .filter-box input::-webkit-search-cancel-button {
    display: none;
  }

  .filter-clear {
    width: 26px;
    height: 26px;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--muted);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .filter-clear:hover {
    color: var(--text);
  }

  .cat-surface {
    list-style: none;
    margin: 0;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-surface);
    overflow: hidden;
  }

  .cat-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 12px 14px;
    border-bottom: 1px solid var(--border);
  }

  .cat-row:last-child {
    border-bottom: none;
  }

  .cat-row-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
  }

  .cat-title-lead {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    min-width: 0;
    flex: 1;
  }

  .cat-icon {
    width: 28px;
    height: 28px;
    flex-shrink: 0;
  }

  .cat-details {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-left: 38px;
    min-width: 0;
  }

  .cat-title-line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px 10px;
    min-width: 0;
  }

  .cat-name {
    font-size: 0.94rem;
    font-weight: 580;
    color: var(--text);
  }

  .cat-kw-count {
    font-size: 0.78rem;
    color: var(--muted);
  }

  .cat-meta-row {
    display: flex;
    align-items: flex-start;
    min-width: 0;
  }

  .loc-jump {
    display: inline-flex;
    align-items: flex-start;
    gap: 6px;
    max-width: 100%;
    padding: 2px 6px 2px 0;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    font-size: 0.82rem;
    font-weight: 500;
    line-height: 1.38;
    text-align: left;
    transition: color 100ms ease;
  }

  .loc-icon {
    display: inline-flex;
    color: var(--tone-fg, var(--muted));
    margin-top: 3px;
    flex-shrink: 0;
  }

  .loc-jump:hover {
    color: var(--tone-fg, var(--accent));
  }

  .loc-path {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .loc-jump-cue {
    display: inline-flex;
    vertical-align: -1px;
    margin-left: 3px;
    opacity: 0.7;
    flex-shrink: 0;
  }

  .loc-empty {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.81rem;
  }

  .cat-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding-top: 2px;
  }

  .tag-token {
    display: inline-flex;
    align-items: center;
    padding: 1px 7px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--muted);
    font-size: 0.77rem;
    font-weight: 500;
  }

  .tag-token[data-tone] {
    border-color: var(--tone-border);
    background: var(--tone-soft);
    color: var(--tone-fg);
  }

  .tag-hash {
    opacity: 0.7;
    margin-right: 1px;
  }

  .cat-actions {
    flex-shrink: 0;
  }

  .empty-surface {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 8px;
    padding: 32px 20px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
  }

  .empty-title {
    margin: 0;
    font-size: 0.96rem;
    font-weight: 600;
  }

  .empty-sub {
    margin: 0 0 6px;
    font-size: 0.86rem;
    max-width: 44ch;
  }

  .empty-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .btn-sm {
      min-height: 40px;
      padding: 6px 12px;
      font-size: 0.85rem;
    }

    .filter-box {
      min-height: 44px;
    }

    .filter-box input {
      font-size: 16px;
    }

    .cat-row {
      padding: 12px;
    }
  }
</style>
