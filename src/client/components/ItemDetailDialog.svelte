<script lang="ts">
  import { resolveContainerTone } from '../../shared/colors';
  import { resolveContainerIconKey } from '../../shared/icons';
  import type { Container, Item } from '../../shared/types';
  import { getMediaUrl } from '../lib/api';
  import { closeDialogAnimated, dialogEnhancements } from '../lib/ios';
  import { store } from '../lib/store.svelte';
  import { formatQuantityBadge, formatQuantityDetail } from '../lib/undo';
  import Icon from './Icon.svelte';
  import ProgressiveImage from './ProgressiveImage.svelte';

  let {
    item = $bindable<Item | null>(null),
    onEdit,
    onMove,
    onPreviewPhoto,
    onPreviewContainerPhoto,
    onSelectContainer,
    onSelectTag,
  }: {
    item: Item | null;
    onEdit?: (item: Item) => void;
    onMove?: (item: Item) => void;
    onPreviewPhoto?: (item: Item) => void;
    onPreviewContainerPhoto?: (container: Container) => void;
    onSelectContainer?: (containerId: string | null) => void;
    onSelectTag?: (tag: string) => void;
  } = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let confirmDelete = $state(false);

  // Always read the latest reactive item from the store so open consultations never go stale
  const liveItem = $derived.by<Item | null>(() => {
    if (!item) return null;
    return store.items.find((entry) => entry.id === item?.id && entry.deletedAt === null) ?? item;
  });

  const containerNode = $derived.by(() => {
    if (!liveItem?.containerId) return null;
    return store.containerIndex.byId.get(liveItem.containerId) ?? null;
  });

  const containerTone = $derived(
    containerNode ? resolveContainerTone(containerNode.container, store.containerIndex) : null,
  );

  const locationAncestors = $derived(
    containerNode ? containerNode.breadcrumbParts.slice(0, -1) : [],
  );

  const isOutOfStock = $derived(liveItem ? liveItem.quantity === 0 : false);

  const detailSession = $derived(
    liveItem && store.detailQuantitySession?.itemId === liveItem.id
      ? store.detailQuantitySession
      : null,
  );

  const detailBadge = $derived(
    detailSession
      ? formatQuantityBadge(detailSession.toQty, detailSession.toQty - detailSession.fromQty)
      : undefined,
  );

  const dateFormatter = new Intl.DateTimeFormat('es', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  function formatDate(timestamp: number): string {
    if (!timestamp) return '';
    try {
      return dateFormatter.format(new Date(timestamp));
    } catch {
      return '';
    }
  }

  const showCreatedDate = $derived.by(() => {
    if (!liveItem) return false;
    return Math.abs(liveItem.updatedAt - liveItem.createdAt) >= 60_000;
  });

  $effect(() => {
    const current = item;
    if (!dialogEl) return;
    if (current) {
      confirmDelete = false;
      if (store.detailQuantitySession && store.detailQuantitySession.itemId !== current.id) {
        store.clearDetailQuantitySession();
      }
      if (!dialogEl.open) dialogEl.showModal();
    } else {
      confirmDelete = false;
      store.clearDetailQuantitySession();
      if (dialogEl.open) {
        void closeDialogAnimated(dialogEl);
      }
    }
  });

  function requestClose() {
    confirmDelete = false;
    store.clearDetailQuantitySession();
    if (dialogEl) {
      void closeDialogAnimated(dialogEl);
    } else {
      item = null;
    }
  }

  async function handleDeleteItem() {
    if (!liveItem) return;
    const targetId = liveItem.id;
    confirmDelete = false;
    store.clearDetailQuantitySession();
    if (dialogEl) {
      await closeDialogAnimated(dialogEl);
    }
    item = null;
    await store.deleteItem(targetId);
  }

  async function switchToEdit() {
    if (!liveItem) return;
    const targetItem = liveItem;
    if (dialogEl) {
      await closeDialogAnimated(dialogEl);
    }
    item = null;
    onEdit?.(targetItem);
  }

  async function switchToMove() {
    if (!liveItem) return;
    const targetItem = liveItem;
    if (dialogEl) {
      await closeDialogAnimated(dialogEl);
    }
    item = null;
    onMove?.(targetItem);
  }

  async function jumpToLocation() {
    if (!liveItem) return;
    const targetId = liveItem.containerId;
    if (dialogEl) {
      await closeDialogAnimated(dialogEl);
    }
    item = null;
    onSelectContainer?.(targetId);
  }

  async function jumpToTag(tag: string) {
    if (dialogEl) {
      await closeDialogAnimated(dialogEl);
    }
    item = null;
    onSelectTag?.(tag);
  }
</script>

<dialog
  bind:this={dialogEl}
  class="fg-dialog detail-dialog"
  aria-labelledby="item-detail-title"
  use:dialogEnhancements
  onclose={() => {
    store.clearDetailQuantitySession();
    item = null;
  }}
  {...{ closedby: 'any' } as Record<string, string>}
>
  {#if liveItem}
    <div class="dialog-inner">
      <header class="dialog-header detail-header">
        <h2 id="item-detail-title">{liveItem.name}</h2>
        <button
          type="button"
          class="btn btn-ghost btn-icon"
          aria-label="Cerrar detalle"
          onclick={requestClose}
        >
          <Icon name="x" size={18} />
        </button>
      </header>

      <div class="dialog-body detail-body">
        {#if liveItem.imageKey}
          <button
            type="button"
            class="detail-photo-frame"
            aria-label={`Ampliar foto de ${liveItem.name}`}
            onclick={() => onPreviewPhoto?.(liveItem)}
          >
            <div class="detail-photo-stage">
              <ProgressiveImage
                src={getMediaUrl(liveItem.imageKey, 'full')}
                alt={liveItem.name}
                width={500}
                height={230}
                fit="contain"
                loading="eager"
                iconSize={26}
              />
            </div>
            <span class="photo-zoom-hint">
              <Icon name="maximize-2" size={13} />
              <span>Ampliar foto</span>
            </span>
          </button>
        {/if}

        <div class="detail-stock-card" class:zero={isOutOfStock}>
          <div class="detail-stock-top">
            <div class="stock-readout">
              <span class="detail-label">Cantidad</span>
              <div class="stock-figure">
                <strong class="stock-num" class:zero={isOutOfStock}>{liveItem.quantity}</strong>
                {#if liveItem.unit}
                  <span class="stock-unit">{liveItem.unit}</span>
                {/if}
                <span class="stock-pill" class:zero={isOutOfStock}>
                  {#if isOutOfStock}
                    <Icon name="circle-alert" size={12} />
                    <span>Sin stock</span>
                  {:else}
                    <Icon name="check" size={12} />
                    <span>Disponible</span>
                  {/if}
                </span>
              </div>
            </div>

            <div
              class="detail-qty-stepper"
              role="group"
              aria-label={`Ajustar cantidad de ${liveItem.name}`}
            >
              <button
                type="button"
                class="detail-qty-btn"
                aria-label={`Restar 1 a ${liveItem.name}`}
                disabled={liveItem.quantity <= 0}
                onclick={() => void store.adjustQuantity(liveItem.id, -1, { source: 'detail' })}
              >
                <Icon name="minus" size={15} />
              </button>
              <button
                type="button"
                class="detail-qty-btn"
                aria-label={`Sumar 1 a ${liveItem.name}`}
                onclick={() => void store.adjustQuantity(liveItem.id, 1, { source: 'detail' })}
              >
                <Icon name="plus" size={15} />
              </button>
            </div>
          </div>

          {#if detailSession}
            <div class="detail-qty-undo" role="status" aria-live="polite">
              <div class="detail-qty-undo-info">
                {#if detailBadge}
                  <span
                    class="detail-delta-pill"
                    class:positive={detailBadge.tone === 'positive'}
                    class:danger={detailBadge.tone === 'danger'}
                  >
                    {detailBadge.text}
                  </span>
                {/if}
                <span class="detail-qty-undo-text tabular">
                  Ajustado: {formatQuantityDetail(detailSession)}
                </span>
              </div>
              <button type="button" class="detail-undo-btn" onclick={() => void store.undoLast()}>
                <Icon name="undo-2" size={13} />
                <span>Deshacer</span>
              </button>
            </div>
          {/if}
        </div>

        <section class="detail-section" aria-label="Ubicación">
          <div class="detail-section-head">
            <span class="detail-label">Ubicación</span>
            {#if containerNode}
              <button type="button" class="inline-nav-btn" onclick={() => void jumpToLocation()}>
                <Icon name="map-pin" size={13} />
                <span>Ver ubicación</span>
              </button>
            {/if}
          </div>

          <div class="location-card" data-tone={containerTone ?? undefined}>
            {#if containerNode}
              {#if locationAncestors.length > 0}
                <ol class="loc-trail" aria-label="Ruta padre">
                  {#each locationAncestors as part, idx}
                    <li>
                      {#if idx > 0}
                        <span class="trail-sep" aria-hidden="true">
                          <Icon name="chevron-right" size={12} />
                        </span>
                      {/if}
                      <span>{part}</span>
                    </li>
                  {/each}
                </ol>
              {/if}

              <div class="loc-leaf-row">
                <span class="loc-leaf-icon fg-tone-badge" data-tone={containerTone ?? undefined}>
                  <Icon name={resolveContainerIconKey(containerNode.container.icon)} size={16} />
                </span>
                <strong class="loc-leaf-name">{containerNode.container.name}</strong>
              </div>

              {#if containerNode.container.description.trim()}
                <p class="loc-container-note">{containerNode.container.description.trim()}</p>
              {/if}

              {#if containerNode.container.imageKey}
                <button
                  type="button"
                  class="btn btn-sm loc-photo-btn"
                  onclick={() => onPreviewContainerPhoto?.(containerNode.container)}
                >
                  <span class="loc-photo-thumb">
                    <ProgressiveImage
                      src={getMediaUrl(containerNode.container.imageKey, 'thumb')}
                      width={24}
                      height={24}
                      loading="eager"
                      iconSize={12}
                    />
                  </span>
                  <span>Ver foto de esta ubicación</span>
                </button>
              {/if}
            {:else}
              <div class="loc-leaf-row unassigned">
                <span class="loc-leaf-icon unassigned">
                  <Icon name="inbox" size={17} />
                </span>
                <div class="unassigned-copy">
                  <strong class="loc-leaf-name unassigned">Sin asignar</strong>
                  <p class="loc-container-note">
                    Aún no está guardado dentro de una ubicación o caja específica.
                  </p>
                </div>
              </div>
            {/if}
          </div>
        </section>

        {#if liveItem.description.trim()}
          <section class="detail-section" aria-label="Nota">
            <span class="detail-label">Nota</span>
            <p class="detail-note">{liveItem.description.trim()}</p>
          </section>
        {/if}

        {#if liveItem.tags.length > 0}
          <section class="detail-section" aria-label="Etiquetas">
            <span class="detail-label">Etiquetas</span>
            <div class="detail-tags">
              {#each liveItem.tags as tag}
                {@const tagTone = store.getTagTone(tag)}
                <button
                  type="button"
                  class="detail-tag-btn"
                  data-tone={tagTone ?? undefined}
                  title={`Filtrar por #${tag}`}
                  onclick={() => void jumpToTag(tag)}
                >
                  <span class="tag-hash" aria-hidden="true">#</span>{tag}
                </button>
              {/each}
            </div>
          </section>
        {/if}

        <dl class="detail-dates">
          <div class="date-entry">
            <dt>
              <Icon name="clock" size={12} />
              <span>Actualizado</span>
            </dt>
            <dd>{formatDate(liveItem.updatedAt)}</dd>
          </div>
          {#if showCreatedDate}
            <div class="date-entry">
              <dt>
                <span>Registrado</span>
              </dt>
              <dd>{formatDate(liveItem.createdAt)}</dd>
            </div>
          {/if}
        </dl>
      </div>

      <footer class="dialog-footer detail-footer">
        {#if confirmDelete}
          <div class="detail-delete-confirm" role="group" aria-label="Confirmar eliminación">
            <span class="detail-delete-copy">¿Eliminar del inventario? Podrás deshacerlo.</span>
            <div class="detail-delete-actions">
              <button type="button" class="btn" onclick={() => (confirmDelete = false)}>
                Cancelar
              </button>
              <button
                type="button"
                class="btn btn-danger-solid"
                onclick={() => void handleDeleteItem()}
              >
                <Icon name="trash-2" size={14} />
                <span>Sí, eliminar</span>
              </button>
            </div>
          </div>
        {:else}
          <button
            type="button"
            class="btn btn-danger detail-delete-btn"
            onclick={() => (confirmDelete = true)}
          >
            <Icon name="trash-2" size={14} />
            <span>Eliminar</span>
          </button>

          <div class="detail-footer-main">
            <button type="button" class="btn" onclick={requestClose}>
              <Icon name="x" size={14} />
              <span>Cerrar</span>
            </button>
            {#if onMove}
              <button type="button" class="btn btn-soft" onclick={() => void switchToMove()}>
                <Icon name="arrow-right-left" size={14} />
                <span>Mover</span>
              </button>
            {/if}
            {#if onEdit}
              <button type="button" class="btn btn-primary" onclick={() => void switchToEdit()}>
                <Icon name="pencil" size={14} />
                <span>Editar</span>
              </button>
            {/if}
          </div>
        {/if}
      </footer>
    </div>
  {/if}
</dialog>

<style>
  dialog.detail-dialog {
    width: min(540px, calc(100vw - 24px));
  }

  .detail-header {
    align-items: flex-start;
  }

  .detail-header h2 {
    font-size: 1.08rem;
    font-weight: 650;
    line-height: 1.3;
    letter-spacing: -0.01em;
    overflow-wrap: anywhere;
    padding-top: 3px;
  }

  .detail-body {
    gap: 16px;
  }

  .detail-footer {
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }

  .detail-footer-main {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin-left: auto;
  }

  .detail-delete-confirm {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
  }

  .detail-delete-copy {
    font-size: 0.85rem;
    font-weight: 560;
    color: var(--danger);
  }

  .detail-delete-actions {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }

  .detail-body > * {
    flex-shrink: 0;
  }

  /* Hero photo consultation frame */
  .detail-photo-frame {
    position: relative;
    display: block;
    width: 100%;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg);
    overflow: hidden;
    text-align: left;
    transition: border-color 120ms ease;
  }

  .detail-photo-frame:hover {
    border-color: var(--accent);
  }

  .detail-photo-stage {
    width: 100%;
    height: 230px;
    background: var(--bg);
  }

  .photo-zoom-hint {
    position: absolute;
    right: 10px;
    bottom: 10px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 9px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: color-mix(in srgb, var(--surface) 92%, transparent);
    color: var(--text);
    font-size: 0.76rem;
    font-weight: 550;
  }

  @media (max-width: 520px) {
    .detail-photo-stage {
      height: 196px;
    }
  }

  /* Quantity + stock strip (neutral when healthy, crimson only when out of stock) */
  .detail-stock-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg);
  }

  .detail-stock-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .detail-qty-undo {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 9px;
    border-top: 1px solid var(--border);
  }

  .detail-qty-undo-info {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .detail-delta-pill {
    display: inline-flex;
    align-items: center;
    padding: 1px 7px;
    border-radius: 999px;
    border: 1px solid var(--border-strong);
    background: var(--surface-elev);
    color: var(--text);
    font-size: 0.74rem;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
  }

  .detail-delta-pill.positive {
    border-color: var(--tone-emerald-border);
    background: var(--tone-emerald-soft);
    color: var(--tone-emerald);
  }

  .detail-delta-pill.danger {
    border-color: var(--danger-border);
    background: var(--danger-soft);
    color: var(--danger);
  }

  .detail-qty-undo-text {
    font-size: 0.8rem;
    font-weight: 540;
    color: var(--muted);
  }

  .detail-undo-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 30px;
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--accent) 32%, transparent);
    background: var(--accent-soft);
    color: var(--accent);
    font-size: 0.8rem;
    font-weight: 600;
  }

  .detail-undo-btn:hover {
    border-color: var(--accent);
  }

  .tabular {
    font-variant-numeric: tabular-nums;
  }

  .detail-stock-card.zero {
    border-color: var(--danger-border);
    background: var(--danger-soft);
  }

  .stock-readout {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .stock-figure {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .detail-qty-stepper {
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--border-control);
    border-radius: var(--radius-sm);
    background: var(--surface);
    overflow: hidden;
    flex-shrink: 0;
  }

  .detail-qty-btn {
    width: 38px;
    height: 38px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--text);
    display: grid;
    place-items: center;
  }

  .detail-qty-btn:first-child {
    border-right: 1px solid var(--border);
  }

  .detail-qty-btn:hover:not(:disabled) {
    background: var(--surface-elev);
  }

  .detail-qty-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .stock-num {
    font-size: 1.42rem;
    font-weight: 700;
    line-height: 1.15;
    font-variant-numeric: tabular-nums;
    color: var(--text);
  }

  .stock-num.zero {
    color: var(--danger);
  }

  .stock-unit {
    font-size: 0.9rem;
    font-weight: 500;
    color: var(--muted);
  }

  .stock-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--tone-emerald-border);
    background: var(--tone-emerald-soft);
    color: var(--success);
    font-size: 0.78rem;
    font-weight: 600;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .stock-pill.zero {
    border-color: var(--danger);
    background: var(--danger);
    color: var(--danger-text);
  }

  /* Sections */
  .detail-section {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .detail-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .detail-label {
    font-size: 0.79rem;
    font-weight: 600;
    color: var(--muted);
  }

  .inline-nav-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 6px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--accent);
    font-size: 0.8rem;
    font-weight: 550;
  }

  .inline-nav-btn:hover {
    background: var(--accent-soft);
  }

  /* Location hierarchy box */
  .location-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 14px;
    border: 1px solid var(--tone-border, var(--border));
    border-radius: var(--radius-md);
    background: var(--tone-soft, var(--bg));
  }

  .loc-trail {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 3px 4px;
    font-size: 0.8rem;
    color: var(--muted);
    line-height: 1.4;
  }

  .loc-trail li {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    overflow-wrap: anywhere;
  }

  .trail-sep {
    display: inline-flex;
    color: var(--border-strong);
    flex-shrink: 0;
  }

  .loc-leaf-row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }

  .loc-leaf-icon {
    width: 28px;
    height: 28px;
    flex-shrink: 0;
  }

  .loc-leaf-icon.unassigned {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    background: var(--surface-elev);
    color: var(--muted);
    display: inline-grid;
    place-items: center;
  }

  .loc-leaf-name {
    font-size: 0.98rem;
    font-weight: 640;
    line-height: 1.32;
    padding-top: 3px;
    color: var(--tone-fg, var(--text));
    overflow-wrap: anywhere;
  }

  .loc-leaf-name.unassigned {
    color: var(--text);
    font-weight: 600;
  }

  .unassigned-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .loc-container-note {
    margin: 0;
    font-size: 0.82rem;
    color: var(--muted);
    line-height: 1.42;
  }

  .loc-photo-btn {
    align-self: flex-start;
    padding-left: 5px;
    min-height: 34px;
    font-size: 0.82rem;
  }

  .loc-photo-thumb {
    width: 24px;
    height: 24px;
    border-radius: 5px;
    overflow: hidden;
    flex-shrink: 0;
  }

  /* Note block */
  .detail-note {
    margin: 0;
    padding: 12px 14px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg);
    color: var(--text);
    font-size: 0.9rem;
    line-height: 1.52;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  /* Tags */
  .detail-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .detail-tag-btn {
    border: 1px solid var(--border);
    background: var(--surface-elev);
    color: var(--text);
    padding: 4px 10px;
    border-radius: var(--radius-sm);
    font-size: 0.82rem;
    font-weight: 500;
    transition:
      border-color 100ms ease,
      background-color 100ms ease,
      color 100ms ease;
  }

  .tag-hash {
    color: var(--muted);
    margin-right: 1px;
  }

  .detail-tag-btn[data-tone] {
    border-color: var(--tone-border);
    background: var(--tone-soft);
    color: var(--tone-fg);
  }

  .detail-tag-btn[data-tone] .tag-hash {
    color: var(--tone-fg);
    opacity: 0.78;
  }

  .detail-tag-btn:hover {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .detail-tag-btn:hover .tag-hash {
    color: var(--accent);
  }

  .detail-tag-btn[data-tone]:hover {
    border-color: var(--tone-fg);
    background: var(--tone-soft);
    color: var(--tone-fg);
    box-shadow: inset 0 0 0 1px var(--tone-fg);
  }

  .detail-tag-btn[data-tone]:hover .tag-hash {
    color: var(--tone-fg);
    opacity: 0.9;
  }

  /* Metadata footer inside body */
  .detail-dates {
    margin: 2px 0 0;
    padding-top: 12px;
    border-top: 1px solid var(--border);
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
  }

  .date-entry {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.77rem;
    color: var(--muted);
  }

  .date-entry dt {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-weight: 550;
  }

  .date-entry dd {
    margin: 0;
    font-variant-numeric: tabular-nums;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .detail-qty-btn {
      width: 44px;
      height: 44px;
    }

    .inline-nav-btn {
      min-height: 44px;
      padding: 6px 10px;
    }

    .detail-tag-btn {
      min-height: 44px;
      padding: 6px 12px;
    }

    .loc-photo-btn {
      min-height: 44px;
    }

    .detail-undo-btn {
      min-height: 44px;
      padding: 6px 13px;
      font-size: 0.85rem;
    }
  }
</style>
