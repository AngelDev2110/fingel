<script lang="ts">
  import { resolveIconTone } from '../../shared/colors';
  import { normalizeSearch } from '../../shared/normalize';
  import {
    DEFAULT_CATEGORY_PRESETS,
    findMissingPresetCategories,
    groupStarterHomeLocations,
    STARTER_HOME_LOCATIONS,
    type StarterLocationTemplate,
  } from '../../shared/presets';
  import { store } from '../lib/store.svelte';
  import Icon from './Icon.svelte';
  import LoadingSpinner from './LoadingSpinner.svelte';

  let {
    onSelectContainer,
  }: {
    onSelectContainer: (containerId: string) => void;
  } = $props();

  const starterGroups = groupStarterHomeLocations();

  const existingContainersByNormName = $derived.by(() => {
    const map = new Map<string, string>();
    for (const c of store.containers) {
      if (c.deletedAt === null) {
        map.set(normalizeSearch(c.name), c.id);
      }
    }
    return map;
  });

  const activeCategoryById = $derived(new Map(store.activeCategories.map((c) => [c.id, c])));

  const availableKeys = $derived(
    STARTER_HOME_LOCATIONS.filter(
      (tpl) => !existingContainersByNormName.has(normalizeSearch(tpl.name)),
    ).map((tpl) => tpl.key),
  );

  let selectedKeys = $state<string[]>(STARTER_HOME_LOCATIONS.map((l) => l.key));
  let applyingStarter = $state(false);
  let restoringPresets = $state(false);

  const selectedPendingKeys = $derived(selectedKeys.filter((k) => availableKeys.includes(k)));

  const createdCount = $derived(STARTER_HOME_LOCATIONS.length - availableKeys.length);

  const missingPresets = $derived(findMissingPresetCategories(store.activeCategories));
  const missingPresetIds = $derived(new Set(missingPresets.map((p) => p.id)));
  const activePresetCount = $derived(DEFAULT_CATEGORY_PRESETS.length - missingPresets.length);

  function toggleTemplate(tpl: StarterLocationTemplate) {
    if (selectedKeys.includes(tpl.key)) {
      selectedKeys = selectedKeys.filter((k) => k !== tpl.key);
      return;
    }

    const next = new Set(selectedKeys);
    next.add(tpl.key);
    // If selecting a nested child whose parent does not exist yet, auto-include the parent so nesting is preserved
    if (tpl.parentKey && availableKeys.includes(tpl.parentKey)) {
      next.add(tpl.parentKey);
    }
    selectedKeys = [...next];
  }

  function selectAllPending() {
    selectedKeys = [...availableKeys];
  }

  function clearSelection() {
    selectedKeys = [];
  }

  async function handleApplyStarter() {
    if (applyingStarter || selectedPendingKeys.length === 0) return;
    applyingStarter = true;
    try {
      await store.applyStarterHomeLocations(selectedPendingKeys);
    } finally {
      applyingStarter = false;
    }
  }

  async function handleRestorePresets() {
    if (restoringPresets || missingPresets.length === 0) return;
    restoringPresets = true;
    try {
      await store.restoreMissingPresetCategories();
    } finally {
      restoringPresets = false;
    }
  }

  function linkedCategoryHint(tpl: StarterLocationTemplate): string | null {
    if (!tpl.linkedCategoryId) return null;
    const cat = activeCategoryById.get(tpl.linkedCategoryId);
    if (!cat) return null;
    if (cat.defaultContainerId) {
      return `${cat.name} · ya vinculada`;
    }
    return `Vincula con ${cat.name}`;
  }
</script>

<div class="tpl-tab">
  <section class="tpl-block" aria-labelledby="tpl-home-heading">
    <div class="block-head">
      <div class="head-title-group">
        <h2 id="tpl-home-heading" class="section-title">Ubicaciones iniciales del hogar</h2>
        <span class="count-meta tabular" class:done={availableKeys.length === 0}>
          {availableKeys.length === 0
            ? 'Todas creadas'
            : `${createdCount} de ${STARTER_HOME_LOCATIONS.length} creadas`}
        </span>
      </div>
    </div>

    <p class="section-lead muted">
      Crea zonas y subcajas base en un paso. Si una categoría todavía no tiene ubicación fija,
      quedará vinculada automáticamente.
    </p>

    {#if availableKeys.length > 0}
      <div class="selection-bar">
        <div class="selection-links">
          <button
            type="button"
            class="text-btn"
            disabled={selectedPendingKeys.length === availableKeys.length}
            onclick={selectAllPending}
          >
            Seleccionar pendientes ({availableKeys.length})
          </button>
          <span class="sep muted" aria-hidden="true">·</span>
          <button
            type="button"
            class="text-btn"
            disabled={selectedPendingKeys.length === 0}
            onclick={clearSelection}
          >
            Ninguna
          </button>
        </div>

        <button
          type="button"
          class="btn btn-soft btn-sm"
          disabled={applyingStarter || selectedPendingKeys.length === 0}
          onclick={() => void handleApplyStarter()}
        >
          {#if applyingStarter}
            <LoadingSpinner size={14} label="Creando ubicaciones" />
            <span>Creando...</span>
          {:else}
            <Icon name="folder-plus" size={14} />
            <span class="tabular">
              {selectedPendingKeys.length === 1
                ? 'Crear 1 ubicación'
                : `Crear ${selectedPendingKeys.length} ubicaciones`}
            </span>
          {/if}
        </button>
      </div>
    {/if}

    <ul class="list-surface" aria-label="Plantilla de ubicaciones del hogar">
      {#each starterGroups as group (group.root.key)}
        {@const rootExistingId = existingContainersByNormName.get(normalizeSearch(group.root.name))}
        {@const rootHint = linkedCategoryHint(group.root)}
        {@const rootTone = resolveIconTone(group.root.icon)}
        <li class="tpl-row" class:exists={Boolean(rootExistingId)}>
          {#if rootExistingId}
            <div class="tpl-row-main">
              <span class="state-icon ok" aria-hidden="true">
                <Icon name="check" size={14} />
              </span>
              <span class="tpl-icon fg-tone-badge" data-tone={rootTone}>
                <Icon name={group.root.icon} size={14} />
              </span>
              <div class="tpl-copy">
                <strong>{group.root.name}</strong>
                {#if rootHint}
                  <small class="muted">{rootHint}</small>
                {/if}
              </div>
            </div>
            <button
              type="button"
              class="jump-btn"
              onclick={() => onSelectContainer(rootExistingId)}
            >
              <span>Ya existe</span>
              <Icon name="arrow-up-right" size={13} />
            </button>
          {:else}
            <label class="tpl-check-label">
              <input
                type="checkbox"
                checked={selectedKeys.includes(group.root.key)}
                onchange={() => toggleTemplate(group.root)}
              />
              <span class="tpl-icon fg-tone-badge" data-tone={rootTone}>
                <Icon name={group.root.icon} size={14} />
              </span>
              <span class="tpl-copy">
                <strong>{group.root.name}</strong>
                {#if rootHint}
                  <small class="muted">{rootHint}</small>
                {/if}
              </span>
            </label>
          {/if}
        </li>

        {#each group.children as child (child.key)}
          {@const childExistingId = existingContainersByNormName.get(normalizeSearch(child.name))}
          {@const childHint = linkedCategoryHint(child)}
          {@const childTone = resolveIconTone(child.icon)}
          <li class="tpl-row child-row" class:exists={Boolean(childExistingId)}>
            {#if childExistingId}
              <div class="tpl-row-main">
                <span class="child-branch" aria-hidden="true">
                  <Icon name="chevron-right" size={13} />
                </span>
                <span class="state-icon ok" aria-hidden="true">
                  <Icon name="check" size={14} />
                </span>
                <span class="tpl-icon fg-tone-badge" data-tone={childTone}>
                  <Icon name={child.icon} size={14} />
                </span>
                <div class="tpl-copy">
                  <strong>{child.name}</strong>
                  <small class="muted">
                    Dentro de {group.root.name}{childHint ? ` · ${childHint}` : ''}
                  </small>
                </div>
              </div>
              <button
                type="button"
                class="jump-btn"
                onclick={() => onSelectContainer(childExistingId)}
              >
                <span>Ya existe</span>
                <Icon name="arrow-up-right" size={13} />
              </button>
            {:else}
              <label class="tpl-check-label">
                <span class="child-branch" aria-hidden="true">
                  <Icon name="chevron-right" size={13} />
                </span>
                <input
                  type="checkbox"
                  checked={selectedKeys.includes(child.key)}
                  onchange={() => toggleTemplate(child)}
                />
                <span class="tpl-icon fg-tone-badge" data-tone={childTone}>
                  <Icon name={child.icon} size={14} />
                </span>
                <span class="tpl-copy">
                  <strong>{child.name}</strong>
                  <small class="muted">
                    Dentro de {group.root.name}{childHint ? ` · ${childHint}` : ''}
                  </small>
                </span>
              </label>
            {/if}
          </li>
        {/each}
      {/each}
    </ul>
  </section>

  <section class="tpl-block" aria-labelledby="tpl-cats-heading">
    <div class="block-head">
      <div class="head-title-group">
        <h2 id="tpl-cats-heading" class="section-title">Categorías iniciales</h2>
        <span class="count-meta tabular" class:done={missingPresets.length === 0}>
          {activePresetCount} de {DEFAULT_CATEGORY_PRESETS.length} activas
        </span>
      </div>

      {#if missingPresets.length > 0}
        <button
          type="button"
          class="btn btn-soft btn-sm"
          disabled={restoringPresets}
          onclick={() => void handleRestorePresets()}
        >
          {#if restoringPresets}
            <LoadingSpinner size={14} label="Restaurando categorías" />
            <span>Restaurando...</span>
          {:else}
            <Icon name="refresh-cw" size={14} />
            <span class="tabular">
              {missingPresets.length === 1
                ? 'Restaurar 1 faltante'
                : `Restaurar ${missingPresets.length} faltantes`}
            </span>
          {/if}
        </button>
      {/if}
    </div>

    <p class="section-lead muted">
      Paquete base con etiquetas y palabras clave en español. Si eliminaste alguna categoría
      inicial, puedes recuperarla sin afectar tus objetos.
    </p>

    <ul class="list-surface" aria-label="Categorías predefinidas">
      {#each DEFAULT_CATEGORY_PRESETS as preset (preset.id)}
        {@const isMissing = missingPresetIds.has(preset.id)}
        {@const presetTone = resolveIconTone(preset.icon)}
        <li class="preset-row" class:missing={isMissing}>
          <div class="preset-lead">
            <span class="tpl-icon fg-tone-badge" data-tone={presetTone}>
              <Icon name={preset.icon} size={14} />
            </span>
            <div class="tpl-copy">
              <strong>{preset.name}</strong>
              <small class="muted">
                {preset.defaultTags.map((t) => `#${t}`).join(' ')} · {preset.keywords.length} palabras
                clave
              </small>
            </div>
          </div>

          <span class="preset-state" class:active={!isMissing}>
            {#if !isMissing}
              <Icon name="check" size={13} />
              <span>Activa</span>
            {:else}
              <span>Faltante</span>
            {/if}
          </span>
        </li>
      {/each}
    </ul>
  </section>
</div>

<style>
  .tpl-tab {
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .tpl-block {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .block-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
  }

  .head-title-group {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 10px;
  }

  .section-title {
    margin: 0;
    font-size: 0.98rem;
    font-weight: 620;
    color: var(--text);
  }

  .section-lead {
    margin: -4px 0 0;
    font-size: 0.86rem;
    max-width: 68ch;
  }

  .count-meta {
    font-size: 0.81rem;
    font-weight: 500;
    color: var(--muted);
  }

  .count-meta.done {
    color: var(--success);
  }

  .tabular {
    font-variant-numeric: tabular-nums;
  }

  .btn-sm {
    min-height: 32px;
    padding: 4px 10px;
    font-size: 0.83rem;
  }

  .selection-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
  }

  .selection-links {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.82rem;
  }

  .text-btn {
    border: none;
    background: transparent;
    padding: 2px 0;
    color: var(--accent);
    font-weight: 550;
    font-size: 0.82rem;
  }

  .text-btn:hover:not(:disabled) {
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .text-btn:disabled {
    color: var(--muted);
    opacity: 0.55;
    cursor: default;
  }

  .list-surface {
    list-style: none;
    margin: 0;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-surface);
    overflow: hidden;
  }

  .tpl-row,
  .preset-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--border);
  }

  .tpl-row:last-child,
  .preset-row:last-child {
    border-bottom: none;
  }

  .tpl-row.child-row {
    padding-left: 28px;
    background: color-mix(in srgb, var(--bg) 48%, var(--surface));
  }

  .tpl-row.exists {
    background: color-mix(in srgb, var(--bg) 60%, var(--surface));
  }

  .tpl-check-label {
    display: flex;
    align-items: center;
    gap: 9px;
    flex: 1;
    min-width: 0;
    cursor: pointer;
  }

  .tpl-check-label input {
    width: 16px;
    height: 16px;
    margin: 0;
    flex-shrink: 0;
  }

  .tpl-row-main,
  .preset-lead {
    display: flex;
    align-items: center;
    gap: 9px;
    flex: 1;
    min-width: 0;
  }

  .child-branch {
    display: inline-flex;
    color: var(--muted);
    opacity: 0.65;
    flex-shrink: 0;
  }

  .state-icon.ok {
    display: inline-flex;
    color: var(--success);
    flex-shrink: 0;
  }

  .tpl-icon {
    width: 26px;
    height: 26px;
    flex-shrink: 0;
  }

  .tpl-copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .tpl-copy strong {
    font-size: 0.9rem;
    font-weight: 560;
    color: var(--text);
  }

  .tpl-copy small {
    font-size: 0.78rem;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .jump-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 8px;
    border: 1px solid var(--tone-emerald-border);
    border-radius: var(--radius-sm);
    background: var(--tone-emerald-soft);
    color: var(--tone-emerald);
    font-size: 0.77rem;
    font-weight: 560;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .jump-btn:hover {
    border-color: var(--tone-emerald);
  }

  .preset-state {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--tone-amber-border);
    background: var(--tone-amber-soft);
    font-size: 0.76rem;
    font-weight: 580;
    color: var(--tone-amber);
    flex-shrink: 0;
  }

  .preset-state.active {
    border-color: var(--tone-emerald-border);
    background: var(--tone-emerald-soft);
    color: var(--tone-emerald);
  }

  @media (pointer: coarse), (max-width: 767px) {
    .btn-sm {
      min-height: 40px;
      padding: 6px 12px;
      font-size: 0.85rem;
    }

    .tpl-row,
    .preset-row {
      min-height: 48px;
      padding: 10px 12px;
    }

    .tpl-row.child-row {
      padding-left: 22px;
    }

    .tpl-check-label input {
      width: 18px;
      height: 18px;
    }

    .jump-btn {
      min-height: 36px;
      padding: 4px 9px;
    }
  }
</style>
