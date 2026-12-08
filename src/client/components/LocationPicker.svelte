<script lang="ts">
  import { resolveContainerTone } from '../../shared/colors';
  import {
    CONTAINER_ICON_OPTIONS,
    resolveContainerIconKey,
    type ContainerIconKey,
  } from '../../shared/icons';
  import type { ContainerNode } from '../../shared/tree';
  import { filterContainers } from '../lib/search';
  import { store } from '../lib/store.svelte';
  import ContainerAutocomplete from './ContainerAutocomplete.svelte';
  import Icon from './Icon.svelte';

  let {
    selectedId = $bindable<string | null>(null),
    contextContainerId = null,
    onUserPick,
  }: {
    selectedId: string | null;
    contextContainerId?: string | null;
    onUserPick?: () => void;
  } = $props();

  let expanded = $state(false);
  let search = $state('');
  let highlightedIndex = $state(0);
  let creating = $state(false);
  let newName = $state('');
  let newParentId = $state<string | null>(null);
  let newIcon = $state<ContainerIconKey>('box');

  const selectedNode = $derived(
    selectedId ? (store.containerIndex.byId.get(selectedId) ?? null) : null,
  );
  const selectedTone = $derived(
    selectedNode ? resolveContainerTone(selectedNode.container, store.containerIndex) : null,
  );

  // Build 1-tap quick choices: active context container + up to 3 recents (deduplicated)
  const quickChoices = $derived.by<ContainerNode[]>(() => {
    const out: ContainerNode[] = [];
    const seen = new Set<string>();

    const pushIfValid = (id: string | null | undefined) => {
      if (!id || seen.has(id)) return;
      const node = store.containerIndex.byId.get(id);
      if (node) {
        seen.add(id);
        out.push(node);
      }
    };

    pushIfValid(contextContainerId);
    for (const node of store.recentContainers) {
      pushIfValid(node.container.id);
      if (out.length >= 4) break;
    }
    if (out.length < 4) {
      for (const node of store.containerIndex.roots) {
        pushIfValid(node.container.id);
        if (out.length >= 4) break;
      }
    }
    return out;
  });

  const filteredNodes = $derived(filterContainers(store.containerIndex.flat, search, 40));

  // Total listbox options: index 0 is "Sin asignar", indices 1..N are filteredNodes
  const totalOptions = $derived(1 + filteredNodes.length);
  const activeOptionId = $derived(
    highlightedIndex === 0
      ? 'loc-opt-unassigned'
      : filteredNodes[highlightedIndex - 1]
        ? `loc-opt-${filteredNodes[highlightedIndex - 1]!.container.id}`
        : undefined,
  );

  $effect(() => {
    if (highlightedIndex >= totalOptions) {
      highlightedIndex = 0;
    }
  });

  function onFilterKeydown(event: KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      highlightedIndex = (highlightedIndex + 1) % totalOptions;
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      highlightedIndex = (highlightedIndex - 1 + totalOptions) % totalOptions;
    } else if (event.key === 'Home') {
      event.preventDefault();
      highlightedIndex = 0;
    } else if (event.key === 'End') {
      event.preventDefault();
      highlightedIndex = Math.max(0, totalOptions - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (highlightedIndex === 0) {
        selectedId = null;
        expanded = false;
      } else {
        const chosen = filteredNodes[highlightedIndex - 1];
        if (chosen) {
          selectedId = chosen.container.id;
          expanded = false;
        } else if (search.trim()) {
          openInlineCreate();
        }
      }
    }
  }

  function openInlineCreate() {
    creating = true;
    expanded = true;
    newName = search.trim();
    newParentId = selectedId ?? null;
    newIcon = 'box';
  }

  async function submitInlineCreate() {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const created = await store.createContainer(
      {
        name: trimmed,
        parentId: newParentId || null,
        icon: newIcon,
      },
      { silentToast: true },
    );
    if (created) {
      selectedId = created.id;
      onUserPick?.();
      creating = false;
      expanded = false;
      search = '';
      newName = '';
    }
  }
</script>

<div class="loc-picker">
  <div class="loc-header">
    <span class="field-label">Ubicación</span>
    <div class="loc-header-actions">
      <button
        type="button"
        class="link-btn"
        onclick={() => {
          if (creating) {
            creating = false;
          } else {
            openInlineCreate();
          }
        }}
      >
        <Icon name="folder-plus" size={14} />
        <span>{creating ? 'Cancelar nueva' : 'Nueva caja'}</span>
      </button>
      <button
        type="button"
        class="link-btn"
        onclick={() => {
          expanded = !expanded;
          if (!expanded) creating = false;
        }}
      >
        <Icon name={expanded ? 'chevron-down' : 'layers'} size={14} />
        <span>{expanded ? 'Ocultar lista' : 'Explorar todas'}</span>
      </button>
    </div>
  </div>

  <!-- Selected summary row -->
  <button
    type="button"
    class="selected-box"
    data-tone={selectedTone ?? undefined}
    aria-expanded={expanded}
    onclick={() => (expanded = !expanded)}
  >
    <span class="selected-lead">
      <span class="selected-icon">
        <Icon
          name={selectedNode ? resolveContainerIconKey(selectedNode.container.icon) : 'inbox'}
          size={15}
        />
      </span>
      <span class="selected-path">
        {selectedNode ? selectedNode.breadcrumb : 'Sin asignar'}
      </span>
    </span>
    <Icon name={expanded ? 'chevron-down' : 'chevron-right'} size={15} class="muted" />
  </button>

  <!-- 1-tap quick choices -->
  {#if quickChoices.length > 0 && !expanded}
    <div class="quick-row" role="group" aria-label="Ubicaciones rápidas">
      {#each quickChoices as node (node.container.id)}
        {@const tone = resolveContainerTone(node.container, store.containerIndex)}
        <button
          type="button"
          class="quick-opt"
          class:active={selectedId === node.container.id}
          aria-pressed={selectedId === node.container.id}
          data-tone={tone ?? undefined}
          title={node.breadcrumb}
          onclick={() => {
            selectedId = node.container.id;
            onUserPick?.();
          }}
        >
          <span class="quick-opt-icon">
            <Icon name={resolveContainerIconKey(node.container.icon)} size={14} />
          </span>
          <span>{node.container.name}</span>
        </button>
      {/each}
      <button
        type="button"
        class="quick-opt"
        class:active={selectedId === null}
        aria-pressed={selectedId === null}
        onclick={() => {
          selectedId = null;
          onUserPick?.();
        }}
      >
        <Icon name="inbox" size={14} />
        <span>Sin asignar</span>
      </button>
    </div>
  {/if}

  {#if expanded}
    <div class="picker-panel">
      {#if creating}
        <div class="inline-create">
          <div class="field">
            <label for="inline-box-name">
              Nombre de la caja o sitio <span class="req" aria-hidden="true">*</span>
            </label>
            <input
              id="inline-box-name"
              class="input"
              type="text"
              bind:value={newName}
              placeholder="Ej. Organizador de cables"
              onkeydown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void submitInlineCreate();
                }
              }}
            />
          </div>

          <ContainerAutocomplete
            id="inline-box-parent"
            label="Dentro de"
            emptyLabel="Nivel raíz (cuarto o zona principal)"
            emptyIcon="home"
            bind:value={newParentId}
          />

          <fieldset class="inline-icon-fieldset">
            <legend class="sr-only">Ícono de la ubicación</legend>
            <div class="inline-icon-row">
              {#each CONTAINER_ICON_OPTIONS.slice(0, 8) as opt (opt.key)}
                <label class="mini-icon-btn" class:selected={newIcon === opt.key} title={opt.label}>
                  <input
                    type="radio"
                    class="sr-only"
                    name="inline-container-icon"
                    value={opt.key}
                    checked={newIcon === opt.key}
                    onchange={() => (newIcon = opt.key)}
                  />
                  <Icon name={opt.key} size={15} />
                  <span class="sr-only">{opt.label}</span>
                </label>
              {/each}
            </div>
          </fieldset>

          <div class="inline-create-actions">
            <button type="button" class="btn btn-sm" onclick={() => (creating = false)}>
              <Icon name="x" size={14} />
              <span>Cancelar</span>
            </button>
            <button
              type="button"
              class="btn btn-soft btn-sm"
              disabled={!newName.trim()}
              onclick={() => void submitInlineCreate()}
            >
              <Icon name="check" size={14} />
              <span>Crear y seleccionar</span>
            </button>
          </div>
        </div>
      {:else}
        <div class="picker-search">
          <Icon name="search" size={14} class="muted" />
          <input
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls="loc-picker-listbox"
            aria-activedescendant={activeOptionId}
            bind:value={search}
            placeholder="Filtrar ubicaciones..."
            aria-label="Filtrar ubicaciones"
            onkeydown={onFilterKeydown}
          />
        </div>

        <div
          id="loc-picker-listbox"
          class="picker-list"
          role="listbox"
          aria-label="Lista de ubicaciones"
        >
          <button
            id="loc-opt-unassigned"
            type="button"
            role="option"
            aria-selected={selectedId === null}
            class="picker-row"
            class:selected={selectedId === null}
            class:highlighted={highlightedIndex === 0}
            onclick={() => {
              selectedId = null;
              onUserPick?.();
              expanded = false;
            }}
          >
            <Icon name="inbox" size={15} />
            <span class="picker-row-text">
              <strong>Sin asignar</strong>
            </span>
            {#if selectedId === null}
              <Icon name="check" size={15} />
            {/if}
          </button>

          {#each filteredNodes as node, idx (node.container.id)}
            <button
              id={`loc-opt-${node.container.id}`}
              type="button"
              role="option"
              aria-selected={selectedId === node.container.id}
              class="picker-row"
              class:selected={selectedId === node.container.id}
              class:highlighted={highlightedIndex === idx + 1}
              onclick={() => {
                selectedId = node.container.id;
                onUserPick?.();
                expanded = false;
              }}
            >
              <Icon name={resolveContainerIconKey(node.container.icon)} size={15} />
              <span class="picker-row-text">
                <strong>{node.container.name}</strong>
                {#if node.depth > 0}
                  <small>{node.breadcrumb}</small>
                {/if}
              </span>
              {#if selectedId === node.container.id}
                <Icon name="check" size={15} />
              {/if}
            </button>
          {/each}

          {#if filteredNodes.length === 0 && search.trim()}
            <button type="button" class="picker-row create-hint" onclick={openInlineCreate}>
              <Icon name="folder-plus" size={15} />
              <span>Crear "{search.trim()}"</span>
            </button>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .loc-picker {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .loc-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .field-label {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--muted);
  }

  .loc-header-actions {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .link-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    border: none;
    background: transparent;
    padding: 2px 0;
    font-size: 0.82rem;
    font-weight: 500;
    color: var(--accent);
  }

  .link-btn:hover {
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .selected-box {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    min-height: 40px;
    padding: 8px 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-control);
    background: var(--bg);
    text-align: left;
  }

  .selected-box:hover {
    border-color: var(--text);
  }

  .selected-lead {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    color: var(--text);
  }

  .selected-icon {
    width: 24px;
    height: 24px;
    border-radius: var(--radius-sm);
    background: var(--tone-soft, var(--surface-elev));
    color: var(--tone-fg, var(--muted));
    display: inline-grid;
    place-items: center;
    flex-shrink: 0;
  }

  .selected-path {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.92rem;
    font-weight: 500;
  }

  .quick-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .quick-opt {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 100%;
    padding: 5px 9px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    font-size: 0.82rem;
    font-weight: 500;
    transition:
      border-color 100ms ease,
      background-color 100ms ease,
      color 100ms ease;
  }

  .quick-opt-icon {
    display: inline-flex;
    color: var(--tone-fg, var(--muted));
    flex-shrink: 0;
  }

  .quick-opt > span:not(.quick-opt-icon) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 150px;
  }

  .quick-opt:hover {
    border-color: var(--tone-border, var(--border-strong));
    background: var(--tone-soft, var(--surface-elev));
  }

  .quick-opt.active {
    background: var(--tone-soft, var(--accent-soft));
    border-color: var(--tone-fg, var(--accent));
    color: var(--tone-fg, var(--accent));
    font-weight: 580;
  }

  .picker-panel {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg);
    overflow: hidden;
  }

  .picker-search {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
    transition:
      border-color 120ms ease,
      box-shadow 120ms ease;
  }

  .picker-search:focus-within {
    border-bottom-color: var(--accent);
    box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--accent) 32%, transparent);
  }

  .picker-search input {
    flex: 1;
    border: none;
    background: transparent;
    outline: none;
    font-size: 0.9rem;
  }

  .picker-list {
    max-height: 200px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
  }

  .picker-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 8px 10px;
    border: none;
    border-bottom: 1px solid var(--border);
    background: transparent;
    text-align: left;
    color: var(--text);
  }

  .picker-row:last-child {
    border-bottom: none;
  }

  .picker-row:hover,
  .picker-row.highlighted {
    background: var(--surface-elev);
  }

  .picker-row.selected {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .picker-row-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .picker-row-text strong {
    font-size: 0.88rem;
    font-weight: 550;
  }

  .picker-row-text small {
    font-size: 0.76rem;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .create-hint {
    color: var(--accent);
    font-weight: 550;
  }

  .inline-create {
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .inline-icon-fieldset {
    border: none;
    margin: 0;
    padding: 0;
  }

  .inline-icon-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .mini-icon-btn {
    width: 34px;
    height: 34px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-control);
    background: var(--surface);
    color: var(--muted);
    display: grid;
    place-items: center;
    cursor: pointer;
  }

  .mini-icon-btn:has(:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .mini-icon-btn:hover {
    color: var(--text);
  }

  .mini-icon-btn.selected {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .inline-create-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .btn-sm {
    min-height: 32px;
    padding: 4px 10px;
    font-size: 0.84rem;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .selected-box {
      min-height: 44px;
      align-items: flex-start;
    }

    .selected-lead {
      align-items: flex-start;
    }

    .selected-path {
      white-space: normal;
      overflow: visible;
      text-overflow: clip;
      overflow-wrap: anywhere;
      line-height: 1.35;
    }

    .quick-opt {
      min-height: 44px;
      padding: 6px 12px;
      font-size: 0.85rem;
    }

    .btn-sm {
      min-height: 44px;
      padding: 6px 12px;
    }

    .link-btn {
      min-height: 36px;
      padding: 4px 2px;
    }

    .picker-row {
      min-height: 44px;
      padding: 10px 12px;
      align-items: flex-start;
    }

    .picker-row-text small {
      white-space: normal;
      overflow: visible;
      text-overflow: clip;
      overflow-wrap: anywhere;
      line-height: 1.32;
    }

    .picker-search input {
      min-height: 34px;
      font-size: 16px;
    }

    .mini-icon-btn {
      width: 42px;
      height: 42px;
    }
  }
</style>
