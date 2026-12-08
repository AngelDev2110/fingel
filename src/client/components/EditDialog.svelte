<script lang="ts">
  import { untrack } from 'svelte';
  import {
    COLOR_TONE_OPTIONS,
    normalizeColorTone,
    resolveInheritedParentTone,
    type ColorToneKey,
  } from '../../shared/colors';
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
  let color = $state<ColorToneKey | ''>('');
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

  const containerDeleteImpact = $derived.by(() => {
    if (!mode || mode.kind !== 'container-edit') {
      return { subcontainers: 0, items: 0 };
    }
    const subcontainers = getDescendantIds(store.containers, mode.container.id).size;
    const items = store.containerIndex.byId.get(mode.container.id)?.totalItemCount ?? 0;
    return { subcontainers, items };
  });

  const inheritedTone = $derived<ColorToneKey | null>(
    resolveInheritedParentTone(
      parentId,
      store.containerIndex,
      mode?.kind === 'container-edit' ? mode.container.id : undefined,
    ),
  );
  const activeColorLabel = $derived.by(() => {
    if (color) {
      return COLOR_TONE_OPTIONS.find((o) => o.key === color)?.label ?? color;
    }
    if (inheritedTone) {
      const inheritedName =
        COLOR_TONE_OPTIONS.find((o) => o.key === inheritedTone)?.label ?? inheritedTone;
      return `Heredado · ${inheritedName}`;
    }
    return 'Neutro (sin color)';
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
          color = normalizeColorTone(currentMode.container.color) ?? '';
          imageKey = currentMode.container.imageKey ?? null;
        } else {
          name = '';
          description = '';
          parentId = currentMode.parentId ?? null;
          icon = 'box';
          color = '';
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
          color,
          imageKey,
        });
      } else {
        await store.createContainer({
          name,
          description,
          parentId: parentId || null,
          icon,
          color,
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

        <div class="field color-field" role="group" aria-labelledby="edit-color-label">
          <div class="color-head">
            <span id="edit-color-label" class="color-label">Color de zona</span>
            <span class="color-current" data-tone={color || inheritedTone || undefined}>
              <span class="color-current-dot" aria-hidden="true"></span>
              <span>{activeColorLabel}</span>
            </span>
          </div>
          <div class="color-row" role="radiogroup" aria-labelledby="edit-color-label">
            <label
              class="color-opt auto-opt"
              class:selected={color === ''}
              data-tone={inheritedTone ?? undefined}
              title={inheritedTone
                ? 'Heredar color de la zona padre'
                : 'Mantener neutro sin color asignado'}
            >
              <input
                type="radio"
                class="sr-only"
                name="edit-container-color"
                value=""
                checked={color === ''}
                onchange={() => (color = '')}
              />
              <span class="auto-label">{inheritedTone ? 'Heredar' : 'Neutro'}</span>
            </label>
            {#each COLOR_TONE_OPTIONS as opt (opt.key)}
              <label
                class="color-opt"
                class:selected={color === opt.key}
                data-tone={opt.key}
                title={opt.label}
              >
                <input
                  type="radio"
                  class="sr-only"
                  name="edit-container-color"
                  value={opt.key}
                  checked={color === opt.key}
                  onchange={() => (color = opt.key)}
                />
                <span class="swatch-dot" aria-hidden="true">
                  {#if color === opt.key}
                    <Icon name="check" size={12} strokeWidth={2.5} />
                  {/if}
                </span>
                <span class="sr-only">{opt.label}</span>
              </label>
            {/each}
          </div>
        </div>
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
              <span class="muted">¿Eliminar este objeto? Podrás deshacerlo al instante.</span>
              <div class="confirm-btns">
                <button type="button" class="btn" onclick={() => (confirmDelete = false)}>
                  Cancelar
                </button>
                <button
                  type="button"
                  class="btn btn-danger-solid"
                  onclick={() => void handleDelete()}
                >
                  <Icon name="trash-2" size={14} />
                  <span>Sí, eliminar</span>
                </button>
              </div>
            </div>
          {:else if containerDeleteImpact.subcontainers === 0 && containerDeleteImpact.items === 0}
            <div class="confirm-row">
              <span class="muted">Esta ubicación está vacía. ¿Eliminarla?</span>
              <div class="confirm-btns">
                <button type="button" class="btn" onclick={() => (confirmDelete = false)}>
                  Cancelar
                </button>
                <button
                  type="button"
                  class="btn btn-danger-solid"
                  onclick={() => void handleDelete('reparent')}
                >
                  <Icon name="trash-2" size={14} />
                  <span>Sí, eliminar</span>
                </button>
              </div>
            </div>
          {:else}
            <div class="confirm-stack">
              <p class="confirm-prompt">
                Contiene
                {#if containerDeleteImpact.subcontainers > 0}
                  <strong>
                    {containerDeleteImpact.subcontainers === 1
                      ? '1 subcaja'
                      : `${containerDeleteImpact.subcontainers} subcajas`}
                  </strong>{#if containerDeleteImpact.items > 0}{' y '}{/if}
                {/if}
                {#if containerDeleteImpact.items > 0}
                  <strong>
                    {containerDeleteImpact.items === 1
                      ? '1 objeto'
                      : `${containerDeleteImpact.items} objetos`}
                  </strong>
                {/if}. ¿Qué quieres hacer con su contenido?
              </p>
              <div class="confirm-row">
                <button type="button" class="btn" onclick={() => (confirmDelete = false)}>
                  Cancelar
                </button>
                <button type="button" class="btn" onclick={() => void handleDelete('reparent')}>
                  <Icon name="arrow-right-left" size={14} />
                  <span>Subir al padre</span>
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

  .confirm-btns {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .color-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .color-label {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--muted);
  }

  .color-current {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.79rem;
    font-weight: 560;
    color: var(--tone-fg);
  }

  .color-current-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--tone-fg);
  }

  .color-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .color-opt {
    display: inline-grid;
    place-items: center;
    min-width: 34px;
    height: 34px;
    padding: 0 6px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
    cursor: pointer;
    transition:
      border-color 110ms ease,
      background-color 110ms ease;
  }

  .color-opt:has(:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .color-opt:hover {
    border-color: var(--border-strong);
  }

  .color-opt.selected {
    border-color: var(--tone-fg);
    background: var(--tone-soft);
  }

  .auto-opt {
    padding: 0 10px;
  }

  .auto-label {
    font-size: 0.78rem;
    font-weight: 580;
    color: var(--muted);
  }

  .auto-opt.selected .auto-label {
    color: var(--tone-fg);
  }

  .swatch-dot {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--tone-fg);
    color: var(--surface);
    display: grid;
    place-items: center;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .color-opt {
      min-width: 44px;
      height: 44px;
    }

    .swatch-dot {
      width: 20px;
      height: 20px;
    }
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
