<script lang="ts" module>
  export type CatalogTab = 'categories' | 'suggestions' | 'templates';
</script>

<script lang="ts">
  import type { Category } from '../../shared/types';
  import { store } from '../lib/store.svelte';
  import CatalogCategoriesTab from './CatalogCategoriesTab.svelte';
  import CatalogSuggestionsTab from './CatalogSuggestionsTab.svelte';
  import CatalogTemplatesTab from './CatalogTemplatesTab.svelte';
  import Icon, { type IconName } from './Icon.svelte';

  let {
    activeTab = $bindable<CatalogTab>('categories'),
    onCreateCategory,
    onEditCategory,
    onSelectContainer,
    onSelectTag,
  }: {
    activeTab: CatalogTab;
    onCreateCategory: () => void;
    onEditCategory: (category: Category, focusField?: 'name' | 'keywords') => void;
    onSelectContainer: (containerId: string) => void;
    onSelectTag: (tag: string) => void;
  } = $props();

  const TABS: ReadonlyArray<{ id: CatalogTab; label: string; icon: IconName }> = [
    { id: 'categories', label: 'Categorías', icon: 'tag' },
    { id: 'suggestions', label: 'Sugerencias', icon: 'sliders-horizontal' },
    { id: 'templates', label: 'Plantillas', icon: 'layout-template' },
  ];

  let tabButtons: Array<HTMLButtonElement | null> = [];

  function selectTab(next: CatalogTab, focusButton = false) {
    activeTab = next;
    if (focusButton) {
      const idx = TABS.findIndex((t) => t.id === next);
      if (idx >= 0) {
        tabButtons[idx]?.focus();
      }
    }
  }

  function onTabKeydown(event: KeyboardEvent, index: number) {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      const next = TABS[(index + 1) % TABS.length]!;
      selectTab(next.id, true);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const prev = TABS[(index - 1 + TABS.length) % TABS.length]!;
      selectTab(prev.id, true);
    } else if (event.key === 'Home') {
      event.preventDefault();
      selectTab(TABS[0]!.id, true);
    } else if (event.key === 'End') {
      event.preventDefault();
      selectTab(TABS[TABS.length - 1]!.id, true);
    }
  }
</script>

<main class="catalogs-page">
  <header class="catalogs-head">
    <h1>Catálogos</h1>
    <p class="muted catalogs-sub">
      Organiza tus categorías rápidas, reglas de sugerencia automática y plantillas del hogar.
    </p>
  </header>

  <div class="subtab-bar" role="tablist" aria-label="Secciones de catálogos">
    {#each TABS as tab, idx (tab.id)}
      {@const isSelected = activeTab === tab.id}
      <button
        bind:this={tabButtons[idx]}
        type="button"
        role="tab"
        id={`catalog-tab-${tab.id}`}
        aria-selected={isSelected}
        aria-controls={`catalog-panel-${tab.id}`}
        tabindex={isSelected ? 0 : -1}
        class="subtab-btn"
        class:active={isSelected}
        onclick={() => selectTab(tab.id)}
        onkeydown={(e) => onTabKeydown(e, idx)}
      >
        <Icon name={tab.icon} size={15} />
        <span>{tab.label}</span>
        {#if tab.id === 'categories'}
          <span class="tab-count tabular">{store.activeCategories.length}</span>
        {/if}
      </button>
    {/each}
  </div>

  <div
    class="subtab-panel"
    role="tabpanel"
    id={`catalog-panel-${activeTab}`}
    aria-labelledby={`catalog-tab-${activeTab}`}
  >
    {#if activeTab === 'categories'}
      <CatalogCategoriesTab
        {onCreateCategory}
        onEditCategory={(cat) => onEditCategory(cat, 'name')}
        {onSelectContainer}
      />
    {:else if activeTab === 'suggestions'}
      <CatalogSuggestionsTab
        {onCreateCategory}
        onEditCategoryKeywords={(cat) => onEditCategory(cat, 'keywords')}
        {onSelectContainer}
        {onSelectTag}
      />
    {:else}
      <CatalogTemplatesTab {onSelectContainer} />
    {/if}
  </div>
</main>

<style>
  .catalogs-page {
    width: 100%;
    max-width: 880px;
    margin: 0 auto;
    padding-top: 14px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  @media (min-width: 768px) {
    .catalogs-page {
      padding-top: 20px;
      gap: 18px;
    }
  }

  .catalogs-head {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .catalogs-head h1 {
    margin: 0;
    font-size: 1.24rem;
    font-weight: 650;
    letter-spacing: -0.015em;
  }

  .catalogs-sub {
    margin: 0;
    font-size: 0.88rem;
    max-width: 66ch;
  }

  .subtab-bar {
    display: flex;
    align-items: center;
    gap: 4px;
    border-bottom: 1px solid var(--border);
    overflow-x: auto;
    scrollbar-width: none;
    -ms-overflow-style: none;
  }

  .subtab-bar::-webkit-scrollbar {
    display: none;
  }

  .subtab-btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    min-height: 40px;
    padding: 8px 12px;
    border: none;
    border-radius: var(--radius-sm) var(--radius-sm) 0 0;
    background: transparent;
    color: var(--muted);
    font-size: 0.89rem;
    font-weight: 540;
    white-space: nowrap;
    transition:
      color 120ms ease,
      background-color 120ms ease;
  }

  .subtab-btn:hover {
    color: var(--text);
    background: var(--surface-elev);
  }

  .subtab-btn.active {
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 600;
  }

  .subtab-btn.active::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: var(--accent);
  }

  .tab-count {
    font-size: 0.78rem;
    color: var(--muted);
    font-weight: 500;
  }

  .subtab-btn.active .tab-count {
    color: var(--accent);
  }

  .tabular {
    font-variant-numeric: tabular-nums;
  }

  .subtab-panel {
    padding-top: 2px;
  }

  @media (max-width: 767px) {
    .subtab-bar {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 2px;
      overflow-x: visible;
    }

    .subtab-btn {
      justify-content: center;
      min-width: 0;
      min-height: 44px;
      padding: 10px 4px;
      gap: 5px;
      font-size: 0.83rem;
    }
  }

  @media (pointer: coarse) and (min-width: 768px) {
    .subtab-btn {
      min-height: 44px;
      padding: 10px 12px;
    }
  }
</style>
