<script lang="ts">
  import { resolveContainerTone, type ColorToneKey } from '../../shared/colors';
  import { resolveContainerIconKey } from '../../shared/icons';
  import { tagCanonicalKey } from '../../shared/presets';
  import type { Item } from '../../shared/types';
  import { getMediaUrl } from '../lib/api';
  import { store } from '../lib/store.svelte';
  import AppSkeleton from './AppSkeleton.svelte';
  import Icon from './Icon.svelte';
  import ProgressiveImage from './ProgressiveImage.svelte';

  const PAGE_SIZE = 80;

  let {
    onViewItem,
    onMoveItem,
    onQuickCreate,
    onPreviewPhoto,
  }: {
    onViewItem: (item: Item) => void;
    onMoveItem: (item: Item) => void;
    onQuickCreate: (prefillName?: string) => void;
    onPreviewPhoto: (item: Item) => void;
  } = $props();

  let renderLimit = $state(PAGE_SIZE);
  let sentinelEl = $state<HTMLDivElement | null>(null);
  let listEl = $state<HTMLUListElement | null>(null);
  let confirmDeleteId = $state<string | null>(null);

  export function focusFirstResult(): void {
    const first = listEl?.querySelector<HTMLButtonElement>('button.item-name');
    first?.focus();
  }

  function handleListKeydown(event: KeyboardEvent) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const active = document.activeElement as HTMLElement | null;
    if (!active || !active.classList.contains('item-name') || !listEl) return;

    const buttons = [...listEl.querySelectorAll<HTMLButtonElement>('button.item-name')];
    const idx = buttons.indexOf(active as HTMLButtonElement);
    if (idx === -1) return;

    const nextIdx = event.key === 'ArrowDown' ? idx + 1 : idx - 1;
    const target = buttons[nextIdx];
    if (target) {
      event.preventDefault();
      target.focus();
    }
  }

  // Reset rendered window cleanly whenever the active filter or search changes
  $effect(() => {
    void store.query;
    void store.selectedContainerId;
    void store.selectedTag;
    void store.onlyOutOfStock;
    renderLimit = PAGE_SIZE;
    confirmDeleteId = null;
  });

  async function confirmRowDelete(itemId: string) {
    confirmDeleteId = null;
    await store.deleteItem(itemId);
  }

  const displayedItems = $derived(store.visibleItems.slice(0, renderLimit));
  const remainingCount = $derived(Math.max(0, store.visibleItems.length - displayedItems.length));

  function showMore() {
    renderLimit += PAGE_SIZE;
  }

  $effect(() => {
    const el = sentinelEl;
    if (!el || remainingCount === 0 || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          showMore();
        }
      },
      { rootMargin: '280px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  });

  function getLocationMeta(containerId: string | null): {
    ancestors: string[];
    leaf: string;
    unassigned: boolean;
    tone: ColorToneKey | null;
  } {
    if (!containerId) {
      return { ancestors: [], leaf: 'Sin asignar', unassigned: true, tone: null };
    }
    const node = store.containerIndex.byId.get(containerId);
    const parts = node?.breadcrumbParts;
    if (!node || !parts || parts.length === 0) {
      return { ancestors: [], leaf: 'Sin asignar', unassigned: true, tone: null };
    }
    return {
      ancestors: parts.slice(0, -1),
      leaf: parts[parts.length - 1] ?? 'Sin asignar',
      unassigned: false,
      tone: resolveContainerTone(node.container, store.containerIndex),
    };
  }

  function getContainerIcon(containerId: string | null) {
    if (!containerId) return 'inbox' as const;
    return resolveContainerIconKey(store.containerIndex.byId.get(containerId)?.container.icon);
  }
</script>

{#if store.initialSyncing && store.activeItems.length === 0}
  <AppSkeleton variant="list" delayMs={120} label="Descargando tu inventario..." rows={5} />
{:else if store.visibleItems.length === 0}
  <div class="empty-panel">
    {#if store.selectedTag || store.onlyOutOfStock}
      <p class="empty-title">Sin objetos con estos filtros</p>
      <p class="muted empty-sub">
        Prueba quitar el filtro activo para ver el resto de tu inventario.
      </p>
      <button
        type="button"
        class="btn btn-primary"
        onclick={() => {
          store.selectedTag = null;
          store.onlyOutOfStock = false;
        }}
      >
        <Icon name="x" size={14} />
        <span>Limpiar filtros</span>
      </button>
    {:else if store.query.trim().length > 0}
      {#if store.selectedContainerId !== 'ALL' && store.globalQueryMatchCount > 0}
        <p class="empty-title">
          Sin coincidencias para "{store.query.trim()}" en esta ubicación
        </p>
        <p class="muted empty-sub">
          {store.globalQueryMatchCount === 1
            ? 'Hay 1 coincidencia en otra ubicación de tu inventario.'
            : `Hay ${store.globalQueryMatchCount} coincidencias en el resto de tu inventario.`}
        </p>
        <div class="empty-actions">
          <button
            type="button"
            class="btn btn-primary"
            onclick={() => (store.selectedContainerId = 'ALL')}
          >
            <Icon name="search" size={15} />
            <span>Buscar en todo el inventario ({store.globalQueryMatchCount})</span>
          </button>
          <button type="button" class="btn" onclick={() => onQuickCreate(store.query.trim())}>
            <Icon name="plus" size={15} />
            <span>Guardar "{store.query.trim()}" aquí</span>
          </button>
        </div>
      {:else}
        <p class="empty-title">Sin coincidencias para "{store.query.trim()}"</p>
        <p class="muted empty-sub">Puedes guardarlo directamente con este nombre.</p>
        <button
          type="button"
          class="btn btn-primary"
          onclick={() => onQuickCreate(store.query.trim())}
        >
          <Icon name="plus" size={15} />
          <span>Guardar "{store.query.trim()}"</span>
        </button>
      {/if}
    {:else if store.activeItems.length === 0}
      <p class="empty-title">Sin objetos todavía</p>
      <p class="muted empty-sub">
        Registra tu primer cable, herramienta o caja para encontrarlo en segundos.
      </p>
      <button type="button" class="btn btn-primary" onclick={() => onQuickCreate()}>
        <Icon name="plus" size={15} />
        <span>Guardar primer objeto</span>
      </button>
    {:else}
      <p class="empty-title">Esta ubicación está vacía</p>
      <p class="muted empty-sub">Agrega un objeto aquí o mueve alguno existente.</p>
      <button type="button" class="btn btn-primary" onclick={() => onQuickCreate()}>
        <Icon name="plus" size={15} />
        <span>Guardar aquí</span>
      </button>
    {/if}
  </div>
{:else}
  <ul bind:this={listEl} class="item-surface" aria-label="Objetos en inventario">
    {#each displayedItems as item (item.id)}
      {@const loc = getLocationMeta(item.containerId)}
      {@const isOutOfStock = item.quantity === 0}
      <li
        class="item-row"
        class:out-of-stock={isOutOfStock}
        class:just-adjusted={store.lastAdjustedItemId === item.id}
      >
        <div class="item-lead">
          {#if item.imageKey}
            <button
              type="button"
              class="item-thumb"
              aria-label={`Ver foto de ${item.name}`}
              title="Ver foto ampliada"
              onclick={() => onPreviewPhoto(item)}
            >
              <ProgressiveImage
                src={getMediaUrl(item.imageKey, 'thumb')}
                width={56}
                height={56}
                loading="lazy"
                iconSize={18}
              />
            </button>
          {/if}

          <div class="item-main">
            <div class="item-title-line">
              <button
                type="button"
                class="item-name"
                onclick={() => onViewItem(item)}
                onkeydown={handleListKeydown}
              >
                {item.name}
              </button>
              {#if isOutOfStock}
                <span class="stock-flag">Sin stock</span>
              {/if}
              <span class="open-cue" aria-hidden="true">
                <Icon name="chevron-right" size={15} />
              </span>
            </div>

            <div class="item-location">
              <button
                type="button"
                class="loc-link"
                class:unassigned={loc.unassigned}
                data-tone={loc.tone ?? undefined}
                title={`Filtrar por ${loc.ancestors.length > 0 ? `${loc.ancestors.join(' / ')} / ` : ''}${loc.leaf}`}
                onclick={() => {
                  store.selectedContainerId = item.containerId ?? 'UNASSIGNED';
                  store.query = '';
                }}
              >
                <span class="loc-icon">
                  <Icon name={getContainerIcon(item.containerId)} size={13} />
                </span>
                <span class="loc-path">
                  {#if loc.ancestors.length > 0}
                    <span class="loc-ancestors">
                      {#each loc.ancestors as part}
                        <span>{part}</span><span class="loc-slash" aria-hidden="true">/</span>
                      {/each}
                    </span>
                  {/if}
                  <span class="loc-leaf">{loc.leaf}</span>
                </span>
              </button>
            </div>

            {#if item.description}
              <p class="item-desc">{item.description}</p>
            {/if}

            {#if item.tags.length > 0}
              <div class="item-tags">
                {#each item.tags as tag}
                  {@const isTagSelected =
                    store.selectedTag !== null &&
                    tagCanonicalKey(store.selectedTag) === tagCanonicalKey(tag)}
                  {@const tagTone = store.getTagTone(tag)}
                  <button
                    type="button"
                    class="tag-btn"
                    class:active={isTagSelected}
                    data-tone={tagTone ?? undefined}
                    aria-pressed={isTagSelected}
                    onclick={() => {
                      store.selectedTag = isTagSelected ? null : tag;
                    }}
                  >
                    <span class="tag-hash" aria-hidden="true">#</span>{tag}
                  </button>
                {/each}
              </div>
            {/if}
          </div>
        </div>

        <div class="item-controls">
          {#if confirmDeleteId === item.id}
            <div
              class="row-confirm-delete"
              role="group"
              aria-label={`Confirmar eliminar ${item.name}`}
            >
              <span class="confirm-delete-copy">¿Eliminar?</span>
              <button type="button" class="btn btn-sm" onclick={() => (confirmDeleteId = null)}>
                Cancelar
              </button>
              <button
                type="button"
                class="btn btn-danger-solid btn-sm"
                onclick={() => void confirmRowDelete(item.id)}
              >
                <Icon name="trash-2" size={14} />
                <span>Eliminar</span>
              </button>
            </div>
          {:else}
            <div class="qty-block">
              <div
                class="qty-stepper"
                class:zero={isOutOfStock}
                role="group"
                aria-label={`Cantidad de ${item.name}${item.unit ? ` (${item.unit})` : ''}`}
              >
                <button
                  type="button"
                  class="qty-btn"
                  aria-label={`Restar 1 a ${item.name}`}
                  disabled={item.quantity <= 0}
                  onclick={() => void store.adjustQuantity(item.id, -1, { source: 'list' })}
                >
                  <Icon name="minus" size={14} />
                </button>
                <span class="qty-val" class:zero={isOutOfStock}>{item.quantity}</span>
                <button
                  type="button"
                  class="qty-btn"
                  aria-label={`Sumar 1 a ${item.name}`}
                  onclick={() => void store.adjustQuantity(item.id, 1, { source: 'list' })}
                >
                  <Icon name="plus" size={14} />
                </button>
              </div>

              {#if item.unit}
                <span class="qty-unit">{item.unit}</span>
              {/if}
            </div>

            <div class="row-actions">
              <button
                type="button"
                class="btn btn-soft btn-sm move-btn"
                title="Mover a otra ubicación"
                onclick={() => onMoveItem(item)}
              >
                <Icon name="arrow-right-left" size={14} />
                <span class="move-label">Mover</span>
              </button>

              <button
                type="button"
                class="btn btn-ghost btn-sm delete-btn"
                title="Eliminar del inventario"
                aria-label={`Eliminar ${item.name} del inventario`}
                onclick={() => (confirmDeleteId = item.id)}
              >
                <Icon name="trash-2" size={14} />
              </button>
            </div>
          {/if}
        </div>
      </li>
    {/each}
  </ul>

  {#if remainingCount > 0}
    <div bind:this={sentinelEl} class="load-more-wrap">
      <button type="button" class="btn btn-sm" onclick={showMore}>
        <Icon name="chevron-down" size={14} />
        <span>Mostrar más ({remainingCount} restantes)</span>
      </button>
    </div>
  {/if}
{/if}

<style>
  .empty-panel {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 10px;
    padding: 44px 20px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
  }

  .empty-title {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
  }

  .empty-sub {
    margin: 0 0 4px;
    font-size: 0.88rem;
    max-width: 34ch;
  }

  .empty-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }

  .item-surface {
    list-style: none;
    margin: 0;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-surface);
    overflow: hidden;
    container-type: inline-size;
    container-name: item-list;
  }

  .item-row {
    position: relative;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding: 14px 16px;
    border-bottom: 1px solid var(--border);
    cursor: pointer;
    transition:
      background-color 220ms ease,
      box-shadow 220ms ease;
    content-visibility: auto;
    contain-intrinsic-size: auto 104px;
  }

  .item-row:last-child {
    border-bottom: none;
  }

  .item-row:hover {
    background: color-mix(in srgb, var(--surface-elev) 58%, transparent);
  }

  .item-row.just-adjusted {
    background: color-mix(in srgb, var(--accent-soft) 72%, var(--surface));
    box-shadow: inset 3px 0 0 var(--accent);
  }

  .item-row:active:not(:has(button:not(.item-name):active)) {
    background: color-mix(in srgb, var(--surface-elev) 85%, transparent);
  }

  .item-row:has(.item-name:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  .item-row:hover:not(
      :has(
        .item-thumb:hover,
        .loc-link:hover,
        .tag-btn:hover,
        .qty-stepper:hover,
        .move-btn:hover,
        .delete-btn:hover,
        .row-confirm-delete:hover
      )
    )
    .item-name {
    color: var(--accent);
  }

  /* Consultation side (left on wide, top on narrow) */
  .item-lead {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: flex-start;
    gap: 12px;
  }

  .item-thumb {
    position: relative;
    z-index: 2;
    width: 56px;
    height: 56px;
    margin-top: 2px;
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--surface-elev);
    overflow: hidden;
    flex-shrink: 0;
    display: block;
    transition:
      border-color 120ms ease,
      transform 120ms ease;
  }

  @media (hover: hover) and (prefers-reduced-motion: no-preference) {
    .item-thumb:hover {
      border-color: var(--accent);
      transform: scale(1.03);
    }
  }

  @media (hover: hover) and (prefers-reduced-motion: reduce) {
    .item-thumb:hover {
      border-color: var(--accent);
    }
  }

  .item-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  /* Tier 1: Item Title */
  .item-title-line {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
  }

  .item-name {
    border: none;
    background: transparent;
    padding: 0;
    text-align: left;
    font-size: 0.99rem;
    font-weight: 620;
    line-height: 1.3;
    letter-spacing: -0.01em;
    color: var(--text);
    overflow-wrap: anywhere;
    transition: color 100ms ease;
  }

  /* Stretched hit area: clicking anywhere on empty row space opens details while sibling controls stay at z-index 2 */
  .item-name::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 1;
  }

  .item-name:focus-visible {
    outline: none;
  }

  .item-name:hover {
    color: var(--accent);
  }

  .stock-flag {
    display: inline-flex;
    align-items: center;
    padding: 1px 7px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--danger-border);
    background: var(--danger-soft);
    color: var(--danger);
    font-size: 0.72rem;
    font-weight: 600;
    line-height: 1.35;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .open-cue {
    display: none;
    margin-left: auto;
    align-self: center;
    color: var(--muted);
    opacity: 0.55;
    flex-shrink: 0;
  }

  /* Tier 2: Location Path (100% readable, leaf container emphasized) */
  .item-location {
    display: flex;
    min-width: 0;
    margin-top: 1px;
  }

  .loc-link {
    position: relative;
    z-index: 2;
    display: inline-flex;
    align-items: flex-start;
    gap: 5px;
    max-width: 100%;
    border: none;
    background: transparent;
    padding: 1px 0;
    text-align: left;
    font-size: 0.83rem;
    line-height: 1.38;
  }

  .loc-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    border-radius: var(--radius-sm);
    background: var(--tone-soft, var(--surface-elev));
    color: var(--tone-fg, var(--muted));
    margin-top: 1px;
    flex-shrink: 0;
  }

  .loc-link.unassigned .loc-icon {
    background: var(--surface-elev);
    color: var(--muted);
  }

  .loc-path {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .loc-ancestors {
    color: var(--muted);
    font-weight: 450;
  }

  .loc-slash {
    color: var(--border-strong);
    margin-inline: 4px;
    font-weight: 400;
  }

  .loc-leaf {
    color: var(--tone-fg, var(--text));
    font-weight: 620;
  }

  .loc-link:not([data-tone]):not(.unassigned):hover .loc-leaf {
    color: var(--accent);
  }

  .loc-link.unassigned .loc-leaf {
    color: var(--muted);
    font-weight: 500;
  }

  .loc-link:hover .loc-leaf {
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  /* Tier 3: Description / Note */
  .item-desc {
    margin: 2px 0 0;
    color: color-mix(in srgb, var(--text) 76%, var(--bg));
    font-size: 0.82rem;
    line-height: 1.42;
    max-width: 62ch;
    overflow-wrap: anywhere;
  }

  /* Tier 4: Quiet Tags (visibly lighter than action buttons) */
  .item-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: 4px;
  }

  .tag-btn {
    position: relative;
    z-index: 2;
    border: 1px solid transparent;
    background: var(--surface-elev);
    color: var(--muted);
    padding: 2px 7px;
    border-radius: var(--radius-sm);
    font-size: 0.74rem;
    font-weight: 500;
    line-height: 1.35;
    transition:
      background-color 100ms ease,
      border-color 100ms ease,
      color 100ms ease;
  }

  .tag-hash {
    opacity: 0.6;
    margin-right: 1px;
  }

  .tag-btn:hover {
    color: var(--text);
    border-color: var(--border-strong);
  }

  .tag-btn[data-tone] {
    border-color: var(--tone-border);
    background: var(--tone-soft);
    color: var(--tone-fg);
  }

  .tag-btn[data-tone]:hover {
    border-color: var(--tone-fg);
    color: var(--tone-fg);
  }

  .tag-btn.active {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 600;
  }

  .tag-btn[data-tone].active {
    border-color: var(--tone-fg);
    background: var(--tone-soft);
    color: var(--tone-fg);
    box-shadow: inset 0 0 0 1px var(--tone-fg);
    font-weight: 600;
  }

  .tag-btn[data-tone] .tag-hash,
  .tag-btn.active .tag-hash {
    opacity: 0.82;
  }

  /* Action side: Quantity (+ Unit directly underneath) & Move */
  /* Intentionally NO z-index on .item-controls itself so empty whitespace between controls stays clickable to open the item */
  .item-controls {
    display: flex;
    align-items: flex-start;
    justify-content: flex-end;
    gap: 10px;
    flex-shrink: 0;
    padding-top: 1px;
  }

  .qty-block {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
  }

  .qty-stepper {
    position: relative;
    z-index: 2;
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--border-control);
    border-radius: var(--radius-sm);
    background: var(--bg);
    overflow: hidden;
  }

  .qty-stepper.zero {
    border-color: var(--danger-border);
    background: var(--danger-soft);
  }

  .qty-btn {
    width: 32px;
    height: 32px;
    padding: 0;
    flex-shrink: 0;
    border: none;
    background: transparent;
    color: var(--muted);
    display: grid;
    place-items: center;
    transition:
      background-color 100ms ease,
      color 100ms ease;
  }

  .qty-btn:first-child {
    border-right: 1px solid var(--border);
  }

  .qty-btn:last-child {
    border-left: 1px solid var(--border);
  }

  .qty-btn:hover:not(:disabled) {
    background: var(--surface-elev);
    color: var(--text);
  }

  .qty-btn:disabled {
    opacity: 0.32;
    cursor: not-allowed;
  }

  .qty-val {
    min-width: 30px;
    padding: 0 4px;
    text-align: center;
    font-size: 0.88rem;
    font-weight: 640;
    font-variant-numeric: tabular-nums;
    color: var(--text);
  }

  .qty-val.zero {
    color: var(--danger);
  }

  .qty-unit {
    font-size: 0.72rem;
    font-weight: 500;
    line-height: 1.2;
    color: var(--muted);
    text-align: center;
    max-width: 112px;
    overflow-wrap: anywhere;
  }

  .row-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .move-btn,
  .delete-btn {
    position: relative;
    z-index: 2;
    flex-shrink: 0;
  }

  .delete-btn {
    min-width: 34px;
    padding: 4px 8px;
    color: var(--muted);
  }

  .delete-btn:hover {
    color: var(--danger);
    background: var(--danger-soft);
    border-color: var(--danger-border);
  }

  .row-confirm-delete {
    position: relative;
    z-index: 2;
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 6px;
  }

  .confirm-delete-copy {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--danger);
    margin-right: 2px;
  }

  .btn-sm {
    min-height: 34px;
    padding: 4px 10px;
    font-size: 0.83rem;
  }

  .load-more-wrap {
    display: flex;
    justify-content: center;
    padding: 8px 0 4px;
  }

  /* Container-driven narrow layout (handles BOTH mobile 390px AND tablet 768-860px cleanly) */
  @container item-list (max-width: 540px) {
    .item-row {
      flex-direction: column;
      align-items: stretch;
      gap: 12px;
      padding: 14px;
      contain-intrinsic-size: auto 168px;
    }

    .item-title-line {
      flex-wrap: nowrap;
      align-items: flex-start;
    }

    .item-name {
      flex: 1;
      min-width: 0;
      font-size: 1rem;
    }

    .open-cue {
      display: inline-flex;
      margin-top: 2px;
    }

    .item-controls {
      width: 100%;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-start;
      gap: 8px;
      padding-top: 10px;
      border-top: 1px solid color-mix(in srgb, var(--border) 68%, transparent);
    }

    .qty-unit {
      font-size: 0.76rem;
      max-width: 140px;
    }
  }

  /* Touch & narrow-viewport target ergonomics (placed AFTER base styles so cascade always wins) */
  @media (pointer: coarse), (max-width: 560px) {
    .item-thumb {
      width: 60px;
      height: 60px;
    }

    .qty-btn {
      width: 44px;
      height: 44px;
    }

    .qty-val {
      min-width: 36px;
      font-size: 0.95rem;
    }

    .btn-sm {
      min-height: 46px;
      padding: 6px 14px;
      font-size: 0.88rem;
    }

    .delete-btn {
      min-width: 46px;
      padding: 6px 10px;
    }

    .loc-link {
      min-height: 36px;
      align-items: center;
      padding: 4px 0;
    }

    .item-tags {
      gap: 6px;
      margin-top: 4px;
    }

    .tag-btn {
      min-height: 36px;
      padding: 5px 10px;
      font-size: 0.8rem;
    }
  }
</style>
