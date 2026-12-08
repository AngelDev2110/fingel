<script lang="ts">
  import { untrack } from 'svelte';
  import { resolveContainerIconKey, type ContainerIconKey } from '../../shared/icons';
  import type { Category } from '../../shared/types';
  import { closeDialogAnimated, dialogEnhancements } from '../lib/ios';
  import { store } from '../lib/store.svelte';
  import ContainerAutocomplete from './ContainerAutocomplete.svelte';
  import Icon from './Icon.svelte';
  import IconPicker from './IconPicker.svelte';
  import TagInput from './TagInput.svelte';

  export type CategoryDialogMode =
    { kind: 'new' } | { kind: 'edit'; category: Category; focusField?: 'name' | 'keywords' };

  let {
    mode = $bindable<CategoryDialogMode | null>(null),
  }: {
    mode: CategoryDialogMode | null;
  } = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let nameInputEl: HTMLInputElement | undefined = $state();
  let keywordsInputEl: HTMLInputElement | undefined = $state();
  let iconPicker: IconPicker | undefined = $state();
  let name = $state('');
  let icon = $state<ContainerIconKey>('box');
  let defaultContainerId = $state<string | null>(null);
  let defaultTags = $state<string[]>([]);
  let keywordsText = $state('');
  let confirmDelete = $state(false);
  let submitting = $state(false);
  let initializedMode: CategoryDialogMode | null = null;

  $effect(() => {
    const current = mode;
    if (!dialogEl) return;
    if (current) {
      if (current !== initializedMode) {
        initializedMode = current;
        untrack(() => {
          confirmDelete = false;
          submitting = false;
          iconPicker?.reset();
          if (current.kind === 'edit') {
            name = current.category.name;
            icon = resolveContainerIconKey(current.category.icon);
            defaultContainerId = current.category.defaultContainerId ?? null;
            defaultTags = [...current.category.defaultTags];
            keywordsText = current.category.keywords.join(', ');
          } else {
            name = '';
            icon = 'box';
            defaultContainerId = null;
            defaultTags = [];
            keywordsText = '';
          }
        });
      }
      if (!dialogEl.open) dialogEl.showModal();
      queueMicrotask(() => {
        if (current.kind === 'edit' && current.focusField === 'keywords') {
          keywordsInputEl?.focus();
          keywordsInputEl?.scrollIntoView({ block: 'nearest' });
        } else if (current.kind === 'new') {
          nameInputEl?.focus();
        }
      });
    } else {
      initializedMode = null;
      if (dialogEl.open) {
        void closeDialogAnimated(dialogEl);
      }
    }
  });

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (!mode || !name.trim() || submitting) return;

    submitting = true;
    try {
      const keywords = keywordsText
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);

      if (mode.kind === 'edit') {
        await store.updateCategory(mode.category.id, {
          name,
          icon,
          defaultContainerId: defaultContainerId || null,
          defaultTags,
          keywords,
        });
      } else {
        await store.createCategory({
          name,
          icon,
          defaultContainerId: defaultContainerId || null,
          defaultTags,
          keywords,
        });
      }

      if (dialogEl) {
        await closeDialogAnimated(dialogEl);
      }
      mode = null;
    } finally {
      submitting = false;
    }
  }

  async function handleDelete() {
    if (!mode || mode.kind !== 'edit') return;
    await store.deleteCategory(mode.category.id);
    if (dialogEl) {
      await closeDialogAnimated(dialogEl);
    }
    mode = null;
  }
</script>

<dialog
  bind:this={dialogEl}
  class="fg-dialog"
  aria-labelledby="cat-dialog-title"
  use:dialogEnhancements
  onclose={() => (mode = null)}
  {...{ closedby: 'any' } as Record<string, string>}
>
  <form class="dialog-inner" onsubmit={(e) => void handleSubmit(e)}>
    <header class="dialog-header">
      <h2 id="cat-dialog-title">
        {mode?.kind === 'edit' ? 'Editar categoría' : 'Nueva categoría'}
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
        <label for="cat-name">Nombre <span class="req" aria-hidden="true">*</span></label>
        <input
          id="cat-name"
          bind:this={nameInputEl}
          class="input"
          type="text"
          required
          bind:value={name}
          placeholder="Ej. Cables y cargadores"
        />
      </div>

      <ContainerAutocomplete
        id="cat-default-loc"
        label="Ubicación habitual"
        emptyLabel="Sin ubicación fija"
        emptyIcon="inbox"
        hint="Al elegir esta categoría al guardar, se preseleccionará esta ubicación automáticamente."
        bind:value={defaultContainerId}
      />

      <TagInput
        id="cat-default-tags"
        label="Etiquetas predefinidas"
        placeholder="Ej. cables, cargadores"
        bind:tags={defaultTags}
      />

      <div class="field">
        <label for="cat-keywords">Palabras clave para sugerencia automática</label>
        <input
          id="cat-keywords"
          bind:this={keywordsInputEl}
          class="input"
          type="text"
          bind:value={keywordsText}
          placeholder="cable, hdmi, usb, cargador"
        />
        <span class="field-hint muted">
          Separadas por coma. Si el nombre del objeto incluye alguna, Findgel sugerirá esta
          categoría.
        </span>
      </div>

      <IconPicker bind:this={iconPicker} bind:value={icon} name="cat-icon" />

      {#if mode?.kind === 'edit'}
        <div class="danger-zone">
          {#if !confirmDelete}
            <button type="button" class="btn btn-danger" onclick={() => (confirmDelete = true)}>
              <Icon name="trash-2" size={14} />
              <span>Eliminar categoría</span>
            </button>
          {:else}
            <div class="confirm-row">
              <span class="muted">¿Eliminar esta categoría? Tus objetos no se borran.</span>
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
      <button type="submit" class="btn btn-primary" disabled={!name.trim() || submitting}>
        <Icon name="check" size={15} />
        <span>Guardar</span>
      </button>
    </footer>
  </form>
</dialog>

<style>
  .field-hint {
    font-size: 0.78rem;
    line-height: 1.35;
  }

  .danger-zone {
    padding-top: 10px;
    border-top: 1px solid var(--border);
  }

  .confirm-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 0.84rem;
  }

  .confirm-btns {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
</style>
