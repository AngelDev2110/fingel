<script lang="ts">
  import { resolveContainerTone } from '../../shared/colors';
  import { resolveContainerIconKey } from '../../shared/icons';
  import { getDescendantIds } from '../../shared/tree';
  import type { Container, Item } from '../../shared/types';
  import { closeDialogAnimated, dialogEnhancements } from '../lib/ios';
  import { filterContainers } from '../lib/search';
  import { store } from '../lib/store.svelte';
  import Icon from './Icon.svelte';

  export type MoveTarget =
    { kind: 'item'; item: Item } | { kind: 'container'; container: Container };

  const MAX_VISIBLE_DESTS = 30;

  let {
    target = $bindable<MoveTarget | null>(null),
  }: {
    target: MoveTarget | null;
  } = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let filter = $state('');
  let moving = $state(false);

  const currentDestId = $derived<string | null>(
    target ? (target.kind === 'item' ? target.item.containerId : target.container.parentId) : null,
  );

  const blockedIds = $derived.by<Set<string>>(() => {
    if (!target || target.kind !== 'container') return new Set();
    const blocked = getDescendantIds(store.containers, target.container.id);
    blocked.add(target.container.id);
    return blocked;
  });

  const allowedAll = $derived(
    store.containerIndex.flat.filter((n) => !blockedIds.has(n.container.id)),
  );

  const recentDestinations = $derived.by(() => {
    if (filter.trim().length > 0) return [];
    return store.recentContainers.filter(
      (node) => !blockedIds.has(node.container.id) && node.container.id !== currentDestId,
    );
  });

  const candidates = $derived.by(() => {
    return filterContainers(allowedAll, filter, MAX_VISIBLE_DESTS);
  });

  const totalMatchingCount = $derived(
    filter.trim().length > 0
      ? filterContainers(allowedAll, filter, allowedAll.length).length
      : allowedAll.length,
  );

  $effect(() => {
    if (!dialogEl) return;
    if (target && !dialogEl.open) {
      filter = '';
      dialogEl.showModal();
    } else if (!target && dialogEl.open) {
      void closeDialogAnimated(dialogEl);
    }
  });

  async function chooseDestination(destId: string | null) {
    if (!target || moving || destId === currentDestId) return;
    moving = true;
    try {
      if (target.kind === 'item') {
        await store.moveItem(target.item.id, destId);
      } else {
        await store.moveContainer(target.container.id, destId);
      }
      if (dialogEl) {
        await closeDialogAnimated(dialogEl);
      }
      target = null;
    } finally {
      moving = false;
    }
  }
</script>

<dialog
  bind:this={dialogEl}
  class="fg-dialog"
  aria-labelledby="move-dialog-title"
  use:dialogEnhancements
  onclose={() => (target = null)}
  {...{ closedby: 'any' } as Record<string, string>}
>
  <div class="dialog-inner">
    <header class="dialog-header">
      <h2 id="move-dialog-title">
        {#if target?.kind === 'item'}
          Mover "{target.item.name}"
        {:else if target?.kind === 'container'}
          Mover "{target.container.name}"
        {:else}
          Mover
        {/if}
      </h2>
      <button
        type="button"
        class="btn btn-ghost btn-icon"
        aria-label="Cerrar"
        onclick={() => dialogEl && void closeDialogAnimated(dialogEl)}
      >
        <Icon name="x" size={18} />
      </button>
    </header>

    <div class="dialog-body">
      {#if target?.kind === 'container'}
        <p class="hint muted">
          Todas las subcajas y objetos dentro de <strong>{target.container.name}</strong> se moverán con
          ella.
        </p>
      {/if}

      <div class="field">
        <label for="move-filter-input">Buscar destino</label>
        <input
          id="move-filter-input"
          class="input"
          type="search"
          bind:value={filter}
          placeholder="Filtra por nombre o ruta..."
        />
      </div>

      {#if recentDestinations.length > 0}
        <div class="recent-block">
          <span class="block-label">Recientes</span>
          <div class="recent-row" role="group" aria-label="Destinos recientes">
            {#each recentDestinations as node (node.container.id)}
              {@const tone = resolveContainerTone(node.container, store.containerIndex)}
              <button
                type="button"
                class="recent-chip"
                data-tone={tone ?? undefined}
                title={node.breadcrumb}
                onclick={() => void chooseDestination(node.container.id)}
              >
                <span class="recent-icon">
                  <Icon name={resolveContainerIconKey(node.container.icon)} size={13} />
                </span>
                <span>{node.container.name}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}

      <div class="dest-list">
        <button
          type="button"
          class="dest-btn"
          class:is-current={currentDestId === null}
          disabled={currentDestId === null}
          onclick={() => void chooseDestination(null)}
        >
          <span class="dest-icon fg-tone-badge">
            <Icon name={target?.kind === 'container' ? 'home' : 'inbox'} size={14} />
          </span>
          <span class="dest-text">
            <strong>
              {target?.kind === 'container' ? 'Nivel principal (sin padre)' : 'Sin asignar'}
            </strong>
          </span>
          {#if currentDestId === null}
            <span class="current-pill">Actual</span>
          {/if}
        </button>

        {#each candidates as node (node.container.id)}
          {@const isCurrent = currentDestId === node.container.id}
          {@const tone = resolveContainerTone(node.container, store.containerIndex)}
          <button
            type="button"
            class="dest-btn"
            class:is-current={isCurrent}
            disabled={isCurrent}
            data-tone={tone ?? undefined}
            onclick={() => void chooseDestination(node.container.id)}
          >
            <span class="dest-icon fg-tone-badge" data-tone={tone ?? undefined}>
              <Icon name={resolveContainerIconKey(node.container.icon)} size={14} />
            </span>
            <span class="dest-text">
              <strong>{node.container.name}</strong>
              {#if node.depth > 0}
                <small>{node.breadcrumbParts.join(' / ')}</small>
              {/if}
            </span>
            {#if isCurrent}
              <span class="current-pill">Actual</span>
            {/if}
          </button>
        {/each}
      </div>

      {#if totalMatchingCount > candidates.length}
        <p class="muted overflow-hint">
          Mostrando {candidates.length} de {totalMatchingCount} ubicaciones. Escribe para filtrar.
        </p>
      {/if}
    </div>

    <footer class="dialog-footer">
      <button
        type="button"
        class="btn"
        onclick={() => dialogEl && void closeDialogAnimated(dialogEl)}
      >
        <Icon name="x" size={14} />
        <span>Cancelar</span>
      </button>
    </footer>
  </div>
</dialog>

<style>
  .hint {
    margin: 0;
    font-size: 0.86rem;
  }

  .recent-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .block-label {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--muted);
  }

  .recent-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .recent-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    padding: 4px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--tone-border, var(--border));
    background: var(--tone-soft, var(--surface));
    color: var(--tone-fg, var(--text));
    font-size: 0.83rem;
    font-weight: 540;
  }

  .recent-chip:hover {
    border-color: var(--tone-fg, var(--accent));
    color: var(--tone-fg, var(--accent));
  }

  .recent-icon {
    display: inline-flex;
    color: var(--tone-fg, var(--muted));
    flex-shrink: 0;
  }

  .dest-list {
    display: flex;
    flex-direction: column;
    max-height: 300px;
    overflow-y: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg);
  }

  .dest-btn {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 9px 11px;
    border: none;
    border-bottom: 1px solid var(--border);
    background: transparent;
    text-align: left;
  }

  .dest-btn:last-child {
    border-bottom: none;
  }

  .dest-btn:hover:not(:disabled) {
    background: var(--tone-soft, var(--accent-soft));
    color: var(--tone-fg, var(--accent));
  }

  .dest-btn.is-current {
    background: var(--surface-elev);
    cursor: default;
    opacity: 0.82;
  }

  .dest-icon {
    width: 26px;
    height: 26px;
    flex-shrink: 0;
  }

  .dest-text {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .dest-text strong {
    font-size: 0.9rem;
    font-weight: 550;
  }

  .dest-text small {
    color: var(--muted);
    font-size: 0.78rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .current-pill {
    padding: 2px 7px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--muted);
    font-size: 0.73rem;
    font-weight: 600;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .overflow-hint {
    margin: 0;
    font-size: 0.78rem;
    font-variant-numeric: tabular-nums;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .recent-chip {
      min-height: 44px;
      padding: 6px 12px;
      font-size: 0.85rem;
    }

    .dest-btn {
      min-height: 44px;
      padding: 10px 12px;
    }
  }
</style>
