<script lang="ts">
  import { resolveContainerIconKey } from '../../shared/icons';
  import { getDescendantIds } from '../../shared/tree';
  import type { Container, Item } from '../../shared/types';
  import { closeDialogAnimated, dialogEnhancements } from '../lib/ios';
  import { filterContainers } from '../lib/search';
  import { store } from '../lib/store.svelte';
  import Icon from './Icon.svelte';

  export type MoveTarget =
    { kind: 'item'; item: Item } | { kind: 'container'; container: Container };

  let {
    target = $bindable<MoveTarget | null>(null),
  }: {
    target: MoveTarget | null;
  } = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let filter = $state('');
  let moving = $state(false);

  const blockedIds = $derived.by<Set<string>>(() => {
    if (!target || target.kind !== 'container') return new Set();
    const blocked = getDescendantIds(store.containers, target.container.id);
    blocked.add(target.container.id);
    return blocked;
  });

  const candidates = $derived.by(() => {
    const allowed = store.containerIndex.flat.filter((n) => !blockedIds.has(n.container.id));
    return filterContainers(allowed, filter, 30);
  });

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
    if (!target || moving) return;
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

      <div class="dest-list">
        <button type="button" class="dest-btn" onclick={() => void chooseDestination(null)}>
          <span class="dest-icon">
            <Icon name={target?.kind === 'container' ? 'home' : 'inbox'} size={15} />
          </span>
          <span>
            {target?.kind === 'container' ? 'Nivel raíz (sin contenedor padre)' : 'Sin asignar'}
          </span>
        </button>

        {#each candidates as node (node.container.id)}
          <button
            type="button"
            class="dest-btn"
            onclick={() => void chooseDestination(node.container.id)}
          >
            <span class="dest-icon">
              <Icon name={resolveContainerIconKey(node.container.icon)} size={15} />
            </span>
            <span class="dest-text">
              <strong>{node.container.name}</strong>
              {#if node.depth > 0}
                <small>{node.breadcrumbParts.join(' / ')}</small>
              {/if}
            </span>
          </button>
        {/each}
      </div>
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

  .dest-list {
    display: flex;
    flex-direction: column;
    max-height: 320px;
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

  .dest-btn:hover {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .dest-icon {
    display: inline-flex;
    color: var(--muted);
    flex-shrink: 0;
  }

  .dest-btn:hover .dest-icon {
    color: var(--accent);
  }

  .dest-text {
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

  @media (pointer: coarse), (max-width: 767px) {
    .dest-btn {
      min-height: 44px;
      padding: 10px 12px;
    }
  }
</style>
