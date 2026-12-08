<script lang="ts">
  import { resolveContainerIconKey } from '../../shared/icons';
  import { normalizeSearch } from '../../shared/normalize';
  import type { ContainerNode } from '../../shared/tree';
  import { filterContainers } from '../lib/search';
  import { store } from '../lib/store.svelte';
  import Icon, { type IconName } from './Icon.svelte';

  type FlatOption =
    | { kind: 'empty'; id: null }
    | { kind: 'node'; id: string; node: ContainerNode; group: 'recent' | 'all' | 'search' };

  const INITIAL_ALL_LIMIT = 24;
  const SEARCH_LIMIT = 30;

  let {
    value = $bindable<string | null>(null),
    id = 'fg-container-ac',
    label = 'Ubicación',
    emptyLabel = 'Sin asignar',
    emptyIcon = 'inbox',
    placeholder = 'Buscar ubicación o caja...',
    blockedIds = undefined,
    hint = '',
    showRecents = true,
    onChange,
  }: {
    value: string | null;
    id?: string;
    label?: string;
    emptyLabel?: string;
    emptyIcon?: IconName;
    placeholder?: string;
    blockedIds?: Set<string>;
    hint?: string;
    showRecents?: boolean;
    onChange?: (nextId: string | null) => void;
  } = $props();

  let open = $state(false);
  let query = $state('');
  let highlightedIndex = $state(0);

  let wrapEl = $state<HTMLDivElement | null>(null);
  let triggerEl = $state<HTMLButtonElement | null>(null);
  let inputEl = $state<HTMLInputElement | null>(null);
  let panelEl = $state<HTMLDivElement | null>(null);
  let listEl = $state<HTMLDivElement | null>(null);

  const availableNodes = $derived.by<ContainerNode[]>(() => {
    const flat = store.containerIndex.flat;
    if (!blockedIds || blockedIds.size === 0) return flat;
    return flat.filter((n) => !blockedIds.has(n.container.id));
  });

  const selectedNode = $derived<ContainerNode | null>(
    value ? (store.containerIndex.byId.get(value) ?? null) : null,
  );

  const trimmedQuery = $derived(query.trim());
  const normalizedQuery = $derived(normalizeSearch(trimmedQuery));

  const showEmptyOption = $derived.by(() => {
    if (!normalizedQuery) return true;
    return normalizeSearch(emptyLabel).includes(normalizedQuery);
  });

  const recentNodes = $derived.by<ContainerNode[]>(() => {
    if (normalizedQuery || !showRecents) return [];
    const out: ContainerNode[] = [];
    for (const node of store.recentContainers) {
      if (blockedIds?.has(node.container.id)) continue;
      out.push(node);
      if (out.length >= 4) break;
    }
    return out;
  });

  const recentIdSet = $derived(new Set(recentNodes.map((n) => n.container.id)));

  const matchedNodes = $derived.by<ContainerNode[]>(() => {
    if (normalizedQuery) {
      return filterContainers(availableNodes, trimmedQuery, SEARCH_LIMIT);
    }
    const rest = availableNodes.filter((n) => !recentIdSet.has(n.container.id));
    return rest.slice(0, INITIAL_ALL_LIMIT);
  });

  const hiddenCount = $derived.by(() => {
    if (normalizedQuery) return 0;
    const shown = recentNodes.length + matchedNodes.length;
    return Math.max(0, availableNodes.length - shown);
  });

  const options = $derived.by<FlatOption[]>(() => {
    const out: FlatOption[] = [];
    if (showEmptyOption) {
      out.push({ kind: 'empty', id: null });
    }
    if (normalizedQuery) {
      for (const node of matchedNodes) {
        out.push({ kind: 'node', id: node.container.id, node, group: 'search' });
      }
    } else {
      for (const node of recentNodes) {
        out.push({ kind: 'node', id: node.container.id, node, group: 'recent' });
      }
      for (const node of matchedNodes) {
        out.push({ kind: 'node', id: node.container.id, node, group: 'all' });
      }
    }
    return out;
  });

  const safeIndex = $derived(
    options.length > 0 ? Math.min(highlightedIndex, options.length - 1) : 0,
  );

  const activeOptionDomId = $derived.by(() => {
    const opt = options[safeIndex];
    if (!opt) return undefined;
    return opt.kind === 'empty' ? `${id}-opt-empty` : `${id}-opt-${opt.id}`;
  });

  // Close panel when clicking/tapping outside the combobox
  $effect(() => {
    if (!open || typeof document === 'undefined') return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (wrapEl && target && !wrapEl.contains(target)) {
        open = false;
        query = '';
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  });

  function prefersReducedMotion(): boolean {
    return (
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function openPicker() {
    open = true;
    query = '';
    highlightedIndex = 0;
    queueMicrotask(() => {
      inputEl?.focus();
      panelEl?.scrollIntoView({
        block: 'nearest',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    });
  }

  function closePicker(restoreFocus = false) {
    open = false;
    query = '';
    highlightedIndex = 0;
    if (restoreFocus) {
      queueMicrotask(() => triggerEl?.focus());
    }
  }

  function selectValue(nextId: string | null) {
    value = nextId;
    onChange?.(nextId);
    closePicker(true);
  }

  function clearValue(event: MouseEvent) {
    event.stopPropagation();
    value = null;
    onChange?.(null);
  }

  function scrollOptionIntoView(index: number) {
    queueMicrotask(() => {
      const el = listEl?.querySelector<HTMLElement>(`[data-opt-index="${index}"]`);
      el?.scrollIntoView({ block: 'nearest' });
    });
  }

  function onInputKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePicker(true);
      return;
    }

    if (options.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = (safeIndex + 1) % options.length;
      highlightedIndex = next;
      scrollOptionIntoView(next);
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      const next = (safeIndex - 1 + options.length) % options.length;
      highlightedIndex = next;
      scrollOptionIntoView(next);
      return;
    }

    if (event.key === 'Home') {
      event.preventDefault();
      highlightedIndex = 0;
      scrollOptionIntoView(0);
      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      const last = options.length - 1;
      highlightedIndex = last;
      scrollOptionIntoView(last);
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      const chosen = options[safeIndex];
      if (chosen) {
        selectValue(chosen.id);
      }
    }
  }
</script>

<div bind:this={wrapEl} class="field ac-field">
  <label for={open ? `${id}-search` : id}>{label}</label>

  {#if !open}
    <div class="ac-trigger-row">
      <button
        {id}
        bind:this={triggerEl}
        type="button"
        class="ac-trigger"
        aria-expanded="false"
        aria-controls={`${id}-listbox`}
        onclick={openPicker}
      >
        <span class="ac-lead-icon" class:muted={!selectedNode}>
          <Icon
            name={selectedNode ? resolveContainerIconKey(selectedNode.container.icon) : emptyIcon}
            size={15}
          />
        </span>
        <span class="ac-trigger-copy">
          {#if selectedNode}
            <strong class="ac-selected-name">{selectedNode.container.name}</strong>
            {#if selectedNode.depth > 0}
              <small class="ac-selected-trail">
                {selectedNode.breadcrumbParts.slice(0, -1).join(' / ')}
              </small>
            {/if}
          {:else}
            <span class="ac-empty-text">{emptyLabel}</span>
          {/if}
        </span>
        <span class="ac-chevron" aria-hidden="true">
          <Icon name="chevron-down" size={15} />
        </span>
      </button>

      {#if value !== null}
        <button
          type="button"
          class="ac-clear-btn"
          title={`Cambiar a ${emptyLabel}`}
          aria-label={`Limpiar y dejar en ${emptyLabel}`}
          onclick={clearValue}
        >
          <Icon name="x" size={14} />
        </button>
      {/if}
    </div>
  {:else}
    <div bind:this={panelEl} class="ac-panel">
      <div class="ac-search-bar">
        <span class="ac-search-icon" aria-hidden="true">
          <Icon name="search" size={15} />
        </span>
        <input
          id={`${id}-search`}
          bind:this={inputEl}
          bind:value={query}
          type="search"
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-listbox`}
          aria-activedescendant={activeOptionDomId}
          aria-autocomplete="list"
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
          {placeholder}
          oninput={() => {
            highlightedIndex = 0;
          }}
          onkeydown={onInputKeydown}
        />
        {#if query.length > 0}
          <button
            type="button"
            class="ac-inline-btn"
            aria-label="Limpiar búsqueda"
            onclick={() => {
              query = '';
              highlightedIndex = 0;
              inputEl?.focus();
            }}
          >
            <Icon name="x" size={14} />
          </button>
        {:else}
          <button
            type="button"
            class="ac-inline-btn"
            aria-label="Cerrar selector"
            onclick={() => closePicker(true)}
          >
            <Icon name="chevron-down" size={15} />
          </button>
        {/if}
      </div>

      <div
        id={`${id}-listbox`}
        bind:this={listEl}
        class="ac-list"
        role="listbox"
        aria-label={label}
      >
        {#if options.length === 0}
          <div class="ac-no-results">
            <span class="muted">Sin ubicaciones para "{trimmedQuery}"</span>
          </div>
        {:else}
          {#each options as opt, idx (opt.kind === 'empty' ? 'empty' : `${opt.group}:${opt.id}`)}
            {#if opt.kind === 'node' && opt.group === 'recent' && (idx === 0 || options[idx - 1]?.kind !== 'node' || (options[idx - 1]?.kind === 'node' && (options[idx - 1] as { group: string }).group !== 'recent'))}
              <div class="ac-group-head" role="presentation">Recientes</div>
            {:else if opt.kind === 'node' && opt.group === 'all' && recentNodes.length > 0 && (idx === 0 || options[idx - 1]?.kind !== 'node' || (options[idx - 1]?.kind === 'node' && (options[idx - 1] as { group: string }).group !== 'all'))}
              <div class="ac-group-head" role="presentation">Todas las ubicaciones</div>
            {/if}

            {#if opt.kind === 'empty'}
              <button
                id={`${id}-opt-empty`}
                data-opt-index={idx}
                type="button"
                role="option"
                aria-selected={value === null}
                class="ac-opt"
                class:selected={value === null}
                class:highlighted={safeIndex === idx}
                onmouseenter={() => (highlightedIndex = idx)}
                onclick={() => selectValue(null)}
              >
                <span class="ac-opt-icon">
                  <Icon name={emptyIcon} size={15} />
                </span>
                <span class="ac-opt-text">
                  <strong>{emptyLabel}</strong>
                </span>
                {#if value === null}
                  <span class="ac-opt-check" aria-hidden="true">
                    <Icon name="check" size={15} />
                  </span>
                {/if}
              </button>
            {:else}
              <button
                id={`${id}-opt-${opt.id}`}
                data-opt-index={idx}
                type="button"
                role="option"
                aria-selected={value === opt.id}
                class="ac-opt"
                class:selected={value === opt.id}
                class:highlighted={safeIndex === idx}
                onmouseenter={() => (highlightedIndex = idx)}
                onclick={() => selectValue(opt.id)}
              >
                <span class="ac-opt-icon">
                  <Icon name={resolveContainerIconKey(opt.node.container.icon)} size={15} />
                </span>
                <span class="ac-opt-text">
                  <strong>{opt.node.container.name}</strong>
                  {#if opt.node.depth > 0}
                    <small>{opt.node.breadcrumbParts.slice(0, -1).join(' / ')}</small>
                  {/if}
                </span>
                {#if value === opt.id}
                  <span class="ac-opt-check" aria-hidden="true">
                    <Icon name="check" size={15} />
                  </span>
                {/if}
              </button>
            {/if}
          {/each}

          {#if hiddenCount > 0}
            <div class="ac-more-hint muted">
              Mostrando {availableNodes.length - hiddenCount} de {availableNodes.length} ubicaciones.
              Escribe para filtrar todas.
            </div>
          {/if}
        {/if}
      </div>
    </div>
  {/if}

  {#if hint}
    <span class="ac-hint muted">{hint}</span>
  {/if}
</div>

<style>
  .ac-field {
    position: relative;
  }

  .ac-trigger-row {
    display: flex;
    align-items: stretch;
    gap: 6px;
  }

  .ac-trigger {
    flex: 1;
    min-width: 0;
    min-height: 40px;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 7px 11px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-control);
    background: var(--bg);
    color: var(--text);
    text-align: left;
    transition:
      border-color 110ms ease,
      background-color 110ms ease;
  }

  .ac-trigger:hover {
    border-color: var(--text);
  }

  .ac-lead-icon {
    display: inline-flex;
    color: var(--accent);
    flex-shrink: 0;
  }

  .ac-lead-icon.muted {
    color: var(--muted);
  }

  .ac-trigger-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .ac-selected-name {
    font-size: 0.91rem;
    font-weight: 580;
    line-height: 1.28;
    color: var(--text);
    overflow-wrap: anywhere;
  }

  .ac-selected-trail {
    font-size: 0.76rem;
    line-height: 1.3;
    color: var(--muted);
    overflow-wrap: anywhere;
  }

  .ac-empty-text {
    font-size: 0.91rem;
    color: var(--muted);
  }

  .ac-chevron {
    display: inline-flex;
    color: var(--muted);
    flex-shrink: 0;
  }

  .ac-clear-btn {
    width: 38px;
    min-height: 40px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--muted);
    display: grid;
    place-items: center;
    flex-shrink: 0;
    transition:
      background-color 100ms ease,
      color 100ms ease,
      border-color 100ms ease;
  }

  .ac-clear-btn:hover {
    background: var(--surface-elev);
    color: var(--text);
    border-color: var(--border-control);
  }

  /* Open inline autocomplete panel */
  .ac-panel {
    border: 1px solid var(--accent);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 16%, transparent);
    overflow: hidden;
  }

  .ac-search-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 8px 0 11px;
    min-height: 40px;
    border-bottom: 1px solid var(--border);
    background: var(--bg);
  }

  .ac-search-icon {
    display: inline-flex;
    color: var(--accent);
    flex-shrink: 0;
  }

  .ac-search-bar input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    padding: 8px 0;
    font-size: 0.92rem;
    outline: none;
  }

  .ac-search-bar input::-webkit-search-cancel-button {
    display: none;
  }

  .ac-inline-btn {
    width: 30px;
    height: 30px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .ac-inline-btn:hover {
    background: var(--surface-elev);
    color: var(--text);
  }

  .ac-list {
    max-height: 236px;
    overflow-y: auto;
    overscroll-behavior: contain;
    display: flex;
    flex-direction: column;
  }

  .ac-group-head {
    padding: 6px 11px 4px;
    font-size: 0.74rem;
    font-weight: 600;
    color: var(--muted);
    background: var(--bg);
    border-bottom: 1px solid var(--border);
  }

  .ac-opt {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    width: 100%;
    padding: 8px 11px;
    border: none;
    border-bottom: 1px solid var(--border);
    background: transparent;
    text-align: left;
    color: var(--text);
    transition: background-color 80ms ease;
  }

  .ac-opt:last-child {
    border-bottom: none;
  }

  .ac-opt.highlighted {
    background: var(--surface-elev);
  }

  .ac-opt.selected {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .ac-opt.selected.highlighted {
    background: color-mix(in srgb, var(--accent) 14%, var(--surface));
  }

  .ac-opt-icon {
    display: inline-flex;
    margin-top: 2px;
    color: var(--muted);
    flex-shrink: 0;
  }

  .ac-opt.selected .ac-opt-icon,
  .ac-opt.selected .ac-opt-check {
    color: var(--accent);
  }

  .ac-opt-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .ac-opt-text strong {
    font-size: 0.89rem;
    font-weight: 580;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .ac-opt-text small {
    font-size: 0.76rem;
    line-height: 1.32;
    color: var(--muted);
    overflow-wrap: anywhere;
  }

  .ac-opt-check {
    display: inline-flex;
    margin-top: 2px;
    flex-shrink: 0;
  }

  .ac-no-results {
    padding: 16px 12px;
    text-align: center;
    font-size: 0.85rem;
  }

  .ac-more-hint {
    padding: 8px 11px;
    font-size: 0.76rem;
    text-align: center;
    background: var(--bg);
    border-top: 1px solid var(--border);
    font-variant-numeric: tabular-nums;
  }

  .ac-hint {
    font-size: 0.78rem;
    line-height: 1.35;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .ac-trigger {
      min-height: 44px;
      align-items: flex-start;
      padding: 9px 11px;
    }

    .ac-lead-icon,
    .ac-chevron {
      margin-top: 2px;
    }

    .ac-clear-btn {
      width: 44px;
      min-height: 44px;
    }

    .ac-search-bar {
      min-height: 44px;
    }

    .ac-search-bar input {
      font-size: 16px;
    }

    .ac-inline-btn {
      width: 38px;
      height: 38px;
    }

    .ac-opt {
      min-height: 44px;
      padding: 10px 11px;
    }
  }
</style>
