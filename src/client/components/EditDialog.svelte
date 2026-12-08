<script lang="ts">
  import { untrack } from 'svelte';
  import { resolveContainerIconKey, type ContainerIconKey } from '../../shared/icons';
  import { getDescendantIds } from '../../shared/tree';
  import type { Container, Item } from '../../shared/types';
  import { closeDialogAnimated, dialogEnhancements } from '../lib/ios';
  import { store } from '../lib/store.svelte';
  import ContainerAutocomplete from './ContainerAutocomplete.svelte';
  import Icon from './Icon.svelte';
  import IconPicker from './IconPicker.svelte';
  import LoadingSpinner from './LoadingSpinner.svelte';
  import PhotoPicker from './PhotoPicker.svelte';
  import TagInput from './TagInput.svelte';

  export type EditMode =
    | { kind: 'item'; item: Item }
    | { kind: 'container-edit'; container: Container }
    | { kind: 'container-new'; parentId: string | null };

  let {
    mode = $bindable<EditMode | null>(null),
    onPreviewPhoto,
  }: {
    mode: EditMode | null;
    onPreviewPhoto?: (preview: { imageKey: string; title: string; localUrl?: string }) => void;
  } = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let photoPicker: PhotoPicker | undefined = $state();
  let iconPicker: IconPicker | undefined = $state();

  let name = $state('');
  let description = $state('');
  let quantity = $state(1);
  let unit = $state('');
  let selectedTags = $state<string[]>([]);
  let containerId = $state<string | null>(null);
  let parentId = $state<string | null>(null);
  let icon = $state<ContainerIconKey>('box');
  let imageKey = $state<string | null>(null);
  let photoUploading = $state(false);
  let photoStatusText = $state('');
  let submitting = $state(false);
  let confirmDelete = $state(false);
  let initializedMode: EditMode | null = null;

  const blockedContainerIds = $derived.by<Set<string>>(() => {
    if (!mode || mode.kind !== 'container-edit') return new Set();
    const blocked = getDescendantIds(store.containers, mode.container.id);
    blocked.add(mode.container.id);
    return blocked;
  });

  $effect(() => {
    const currentMode = mode;
    if (!dialogEl) return;
    if (currentMode) {
      if (currentMode !== initializedMode) {
        initializedMode = currentMode;
        confirmDelete = false;
        if (currentMode.kind === 'item') {
          name = currentMode.item.name;
          description = currentMode.item.description;
          quantity = currentMode.item.quantity;
          unit = currentMode.item.unit;
          selectedTags = [...currentMode.item.tags];
          containerId = currentMode.item.containerId ?? null;
          imageKey = currentMode.item.imageKey ?? null;
        } else if (currentMode.kind === 'container-edit') {
          name = currentMode.container.name;
          description = currentMode.container.description;
          parentId = currentMode.container.parentId ?? null;
          icon = resolveContainerIconKey(currentMode.container.icon);
          imageKey = currentMode.container.imageKey ?? null;
        } else {
          name = '';
          description = '';
          parentId = currentMode.parentId ?? null;
          icon = 'box';
          imageKey = null;
        }
        photoUploading = false;
        photoStatusText = '';
        submitting = false;
        untrack(() => {
          photoPicker?.reset();
          iconPicker?.reset();
        });
      }
      if (!dialogEl.open) dialogEl.showModal();
    } else {
      initializedMode = null;
      if (dialogEl.open) {
        void closeDialogAnimated(dialogEl);
      }
    }
  });

  async function onSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (!mode || !name.trim() || photoUploading || submitting) return;

    submitting = true;
    try {
      if (mode.kind === 'item') {
        await store.updateItem(mode.item.id, {
          name,
          description,
          quantity,
          unit: unit.trim(),
          tags: selectedTags,
          containerId: containerId || null,
          imageKey,
        });
      } else if (mode.kind === 'container-edit') {
        await store.updateContainer(mode.container.id, {
          name,
          description,
          parentId: parentId || null,
          icon,
          imageKey,
        });
      } else {
        await store.createContainer({
          name,
          description,
          parentId: parentId || null,
          icon,
          imageKey,
        });
      }

      photoPicker?.markCommitted();

      if (dialogEl) {
        await closeDialogAnimated(dialogEl);
      }
      mode = null;
    } finally {
      submitting = false;
    }
  }

  async function handleDelete(strategy: 'reparent' | 'cascade' = 'reparent') {
    if (!mode) return;
    if (mode.kind === 'item') {
      await store.deleteItem(mode.item.id);
    } else if (mode.kind === 'container-edit') {
      await store.deleteContainer(mode.container.id, strategy);
    }
    if (dialogEl) {
      await closeDialogAnimated(dialogEl);
    }
    mode = null;
  }
</script>

<dialog
  bind:this={dialogEl}
  class="fg-dialog"
  aria-labelledby="edit-dialog-title"
  use:dialogEnhancements
  onclose={() => {
    photoPicker?.discardUnsaved();
    mode = null;
  }}
  {...{ closedby: 'any' } as Record<string, string>}
>
  <form class="dialog-inner" onsubmit={(e) => void onSubmit(e)}>
    <header class="dialog-header">
      <h2 id="edit-dialog-title">
        {#if mode?.kind === 'item'}
          Editar objeto
        {:else if mode?.kind === 'container-edit'}
          Editar ubicación
        {:else}
          Nueva ubicación o caja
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
      <div class="field">
        <label for="edit-name">Nombre <span class="req" aria-hidden="true">*</span></label>
        <input
          id="edit-name"
          class="input"
          type="text"
          required
          bind:value={name}
          placeholder={mode?.kind === 'item' ? 'Ej. Cable HDMI 2m' : 'Ej. Organizador de cables'}
        />
      </div>

      {#if mode?.kind === 'item'}
        <div class="row-2">
          <div class="field">
            <label for="edit-qty">Cantidad</label>
            <input id="edit-qty" class="input" type="number" min="0" bind:value={quantity} />
          </div>
          <div class="field">
            <label for="edit-unit">Unidad</label>
            <input
              id="edit-unit"
              class="input"
              type="text"
              bind:value={unit}
              placeholder="pzas, m, cajas"
            />
          </div>
        </div>

        <ContainerAutocomplete
          id="edit-container"
          label="Ubicación"
          emptyLabel="Sin asignar"
          emptyIcon="inbox"
          bind:value={containerId}
        />

        <TagInput id="edit-tags" bind:tags={selectedTags} />
      {:else}
        <ContainerAutocomplete
          id="edit-parent"
          label="Dentro de"
          emptyLabel="Nivel raíz (cuarto o zona principal)"
          emptyIcon="home"
          blockedIds={blockedContainerIds}
          bind:value={parentId}
        />

        <IconPicker bind:this={iconPicker} bind:value={icon} name="edit-container-icon" />
      {/if}

      <PhotoPicker
        bind:this={photoPicker}
        bind:imageKey
        bind:uploading={photoUploading}
        bind:uploadStatusText={photoStatusText}
        scope={mode?.kind === 'item' ? 'items' : 'containers'}
        label={mode?.kind === 'item' ? 'Foto del objeto' : 'Foto de la ubicación'}
        onPreview={(src, key) =>
          onPreviewPhoto?.({
            imageKey: key,
            title: name.trim() || 'Foto',
            localUrl: src.startsWith('blob:') ? src : undefined,
          })}
      />

      <div class="field">
        <label for="edit-desc">Nota</label>
        <textarea
          id="edit-desc"
          class="textarea"
          bind:value={description}
          placeholder="Color, medida o referencia"></textarea>
      </div>

      {#if mode && mode.kind !== 'container-new'}
        <div class="danger-zone">
          {#if !confirmDelete}
            <button type="button" class="btn btn-danger" onclick={() => (confirmDelete = true)}>
              <Icon name="trash-2" size={14} />
              <span>Eliminar {mode.kind === 'item' ? 'objeto' : 'ubicación'}</span>
            </button>
          {:else if mode.kind === 'item'}
            <div class="confirm-row">
              <span class="muted">¿Eliminar definitivamente?</span>
              <button
                type="button"
                class="btn btn-danger-solid"
                onclick={() => void handleDelete()}
              >
                <Icon name="trash-2" size={14} />
                <span>Sí, eliminar</span>
              </button>
            </div>
          {:else}
            <div class="confirm-stack">
              <p class="muted confirm-prompt">¿Qué hacer con lo que está guardado dentro?</p>
              <div class="confirm-row">
                <button type="button" class="btn" onclick={() => void handleDelete('reparent')}>
                  <Icon name="arrow-right-left" size={14} />
                  <span>Subir contenido al padre</span>
                </button>
                <button
                  type="button"
                  class="btn btn-danger-solid"
                  onclick={() => void handleDelete('cascade')}
                >
                  <Icon name="trash-2" size={14} />
                  <span>Eliminar todo adentro</span>
                </button>
              </div>
            </div>
          {/if}
        </div>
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
      <button
        type="submit"
        class="btn btn-primary"
        disabled={!name.trim() || photoUploading || submitting}
      >
        {#if photoUploading}
          <LoadingSpinner size={14} label={photoStatusText || 'Subiendo foto'} />
          <span>{photoStatusText || 'Subiendo foto...'}</span>
        {:else}
          <Icon name="check" size={15} />
          <span>Guardar</span>
        {/if}
      </button>
    </footer>
  </form>
</dialog>

<style>
  .row-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }

  @media (max-width: 400px) {
    .row-2 {
      grid-template-columns: 1fr;
    }
  }

  .danger-zone {
    padding-top: 10px;
    border-top: 1px solid var(--border);
  }

  .confirm-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .confirm-stack {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .confirm-prompt {
    margin: 0;
    font-size: 0.84rem;
  }
</style>
