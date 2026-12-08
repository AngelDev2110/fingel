<script lang="ts">
  import { untrack } from 'svelte';
  import { resolveIconTone } from '../../shared/colors';
  import { resolveContainerIconKey } from '../../shared/icons';
  import { tagCanonicalKey } from '../../shared/presets';
  import { suggestForItemName } from '../../shared/suggest';
  import type { Category } from '../../shared/types';
  import { closeDialogAnimated, dialogEnhancements } from '../lib/ios';
  import { store } from '../lib/store.svelte';
  import Icon from './Icon.svelte';
  import LoadingSpinner from './LoadingSpinner.svelte';
  import LocationPicker from './LocationPicker.svelte';
  import PhotoPicker from './PhotoPicker.svelte';
  import TagInput from './TagInput.svelte';

  let {
    open = $bindable(false),
    initialName = '',
    initialContainerId = null,
    onPreviewPhoto,
  }: {
    open: boolean;
    initialName?: string;
    initialContainerId?: string | null;
    onPreviewPhoto?: (preview: { imageKey: string; title: string; localUrl?: string }) => void;
  } = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let nameInputEl: HTMLInputElement | undefined = $state();
  let photoPicker: PhotoPicker | undefined = $state();

  let name = $state('');
  let containerId = $state<string | null>(null);
  let userPickedLocation = $state(false);
  let selectedCategoryId = $state<string | null>(null);
  let rememberCategoryLocation = $state(false);
  let quantity = $state(1);
  let unit = $state('');
  let selectedTags = $state<string[]>([]);
  let description = $state('');
  let imageKey = $state<string | null>(null);
  let photoUploading = $state(false);
  let photoStatusText = $state('');
  let submitting = $state(false);
  let keepAdding = $state(false);
  let categoryOpen = $state(false);
  let qtyOpen = $state(false);
  let tagsOpen = $state(false);
  let photoOpen = $state(false);
  let noteOpen = $state(false);
  let inlineFeedback = $state('');

  const validContainerIds = $derived(new Set(store.containerIndex.byId.keys()));

  const selectedCategory = $derived<Category | null>(
    selectedCategoryId
      ? (store.activeCategories.find((c) => c.id === selectedCategoryId) ?? null)
      : null,
  );

  const selectedContainerNode = $derived(
    containerId ? (store.containerIndex.byId.get(containerId) ?? null) : null,
  );

  const autoSuggestion = $derived.by(() => {
    const res = suggestForItemName(
      name,
      store.activeCategories,
      store.activeItems,
      validContainerIds,
    );
    if (!res) return null;

    const currentCanonicals = new Set(selectedTags.map(tagCanonicalKey));
    const missingTags = res.tags.filter((t) => !currentCanonicals.has(tagCanonicalKey(t)));
    const offersNewContainer = Boolean(
      res.containerId && res.containerId !== containerId && !userPickedLocation,
    );
    const offersNewCategory = Boolean(res.category && res.category.id !== selectedCategoryId);

    if (missingTags.length === 0 && !offersNewContainer && !offersNewCategory) {
      return null;
    }

    return {
      ...res,
      missingTags,
      suggestedContainerName: res.containerId
        ? (store.containerIndex.byId.get(res.containerId)?.breadcrumb ?? null)
        : null,
    };
  });

  const canRememberHabitualLocation = $derived(
    Boolean(selectedCategory && containerId && selectedCategory.defaultContainerId !== containerId),
  );

  $effect(() => {
    const isOpen = open;
    if (!dialogEl) return;
    if (isOpen && !dialogEl.open) {
      untrack(() => {
        name = initialName;
        const explicitCtx =
          initialContainerId ??
          (store.selectedContainerId !== 'ALL' && store.selectedContainerId !== 'UNASSIGNED'
            ? store.selectedContainerId
            : null);
        containerId = explicitCtx ?? store.lastContainerId;
        userPickedLocation = Boolean(explicitCtx);
        selectedCategoryId = null;
        rememberCategoryLocation = false;
        quantity = 1;
        unit = '';
        selectedTags = [];
        description = '';
        imageKey = null;
        photoUploading = false;
        photoStatusText = '';
        submitting = false;
        photoPicker?.reset();
        categoryOpen = false;
        qtyOpen = false;
        tagsOpen = false;
        photoOpen = false;
        noteOpen = false;
        inlineFeedback = '';
      });
      dialogEl.showModal();
      queueMicrotask(() => {
        nameInputEl?.focus();
        if (name) nameInputEl?.select();
      });
    } else if (!isOpen && dialogEl.open) {
      void closeDialogAnimated(dialogEl);
    }
  });

  function mergeTags(nextTags: string[]) {
    const seen = new Set(selectedTags.map(tagCanonicalKey));
    const merged = [...selectedTags];
    for (const t of nextTags) {
      const canonical = tagCanonicalKey(t);
      if (canonical && !seen.has(canonical)) {
        seen.add(canonical);
        merged.push(t);
      }
    }
    selectedTags = merged;
  }

  function applyCategory(cat: Category) {
    if (selectedCategoryId === cat.id) {
      selectedCategoryId = null;
      rememberCategoryLocation = false;
      return;
    }
    selectedCategoryId = cat.id;
    rememberCategoryLocation = false;
    mergeTags(cat.defaultTags);
    if (
      !userPickedLocation &&
      cat.defaultContainerId &&
      validContainerIds.has(cat.defaultContainerId)
    ) {
      containerId = cat.defaultContainerId;
    }
  }

  function applyAutoSuggestion() {
    if (!autoSuggestion) return;
    if (autoSuggestion.category) {
      selectedCategoryId = autoSuggestion.category.id;
    }
    mergeTags(autoSuggestion.tags);
    if (
      autoSuggestion.containerId &&
      validContainerIds.has(autoSuggestion.containerId) &&
      !userPickedLocation
    ) {
      containerId = autoSuggestion.containerId;
    }
  }

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (photoUploading || submitting) return;
    if (!name.trim()) {
      nameInputEl?.focus();
      return;
    }

    submitting = true;
    try {
      const created = await store.createItemDirect(
        {
          name,
          containerId,
          quantity,
          unit,
          tags: selectedTags,
          description,
          imageKey,
        },
        { silentToast: keepAdding },
      );

      if (!created) return;

      if (rememberCategoryLocation && selectedCategory && containerId) {
        void store.setCategoryDefaultContainer(selectedCategory.id, containerId);
      }

      photoPicker?.markCommitted();

      if (keepAdding) {
        inlineFeedback = `Guardado: ${created.name}`;
        name = '';
        quantity = 1;
        description = '';
        imageKey = null;
        selectedCategoryId = null;
        selectedTags = [];
        rememberCategoryLocation = false;
        photoPicker?.reset();
        queueMicrotask(() => nameInputEl?.focus());
      } else {
        if (dialogEl) {
          await closeDialogAnimated(dialogEl);
        }
        open = false;
      }
    } finally {
      submitting = false;
    }
  }

  function requestClose() {
    if (dialogEl) {
      void closeDialogAnimated(dialogEl);
    } else {
      open = false;
    }
  }
</script>

<dialog
  bind:this={dialogEl}
  class="fg-dialog fg-sheet"
  aria-labelledby="add-item-title"
  use:dialogEnhancements
  onclose={() => {
    photoPicker?.discardUnsaved();
    open = false;
  }}
  {...{ closedby: 'any' } as Record<string, string>}
>
  <form class="dialog-inner" onsubmit={(e) => void handleSubmit(e)}>
    <div class="sheet-handle" aria-hidden="true"></div>

    <header class="dialog-header">
      <h2 id="add-item-title">Guardar objeto</h2>
      <button
        type="button"
        class="btn btn-ghost btn-icon"
        aria-label="Cerrar"
        onclick={requestClose}
      >
        <Icon name="x" size={18} />
      </button>
    </header>

    <div class="dialog-body">
      <div class="field">
        <label for="add-item-name">
          ¿Qué guardaste? <span class="req" aria-hidden="true">*</span>
        </label>
        <input
          id="add-item-name"
          bind:this={nameInputEl}
          class="input input-lg"
          type="text"
          required
          autocomplete="off"
          enterkeyhint="done"
          bind:value={name}
          placeholder="Ej. Cable HDMI 2m"
        />
      </div>

      {#if autoSuggestion}
        {@const sugTone = autoSuggestion.category
          ? resolveIconTone(autoSuggestion.category.icon)
          : 'cobalt'}
        <div class="smart-banner" data-tone={sugTone} role="status" aria-live="polite">
          <div class="smart-copy">
            <span class="smart-icon">
              <Icon
                name={autoSuggestion.category
                  ? resolveContainerIconKey(autoSuggestion.category.icon)
                  : 'tag'}
                size={14}
              />
            </span>
            <div class="smart-text">
              <strong>
                {autoSuggestion.category
                  ? autoSuggestion.category.name
                  : 'Sugerencia por historial'}
              </strong>
              <span class="muted smart-detail">
                {#if autoSuggestion.tags.length > 0}
                  {autoSuggestion.tags.map((t) => `#${t}`).join(' ')}
                {/if}
                {#if autoSuggestion.suggestedContainerName && !userPickedLocation}
                  {autoSuggestion.tags.length > 0
                    ? ' · '
                    : ''}{autoSuggestion.suggestedContainerName}
                {/if}
              </span>
            </div>
          </div>
          <button
            type="button"
            class="btn btn-sm btn-soft smart-apply"
            onclick={applyAutoSuggestion}
          >
            <Icon name="check" size={13} />
            <span>Aplicar</span>
          </button>
        </div>
      {/if}

      <LocationPicker
        bind:selectedId={containerId}
        contextContainerId={store.selectedContainerId !== 'ALL' &&
        store.selectedContainerId !== 'UNASSIGNED'
          ? store.selectedContainerId
          : null}
        onUserPick={() => (userPickedLocation = true)}
      />

      {#if canRememberHabitualLocation && selectedCategory && selectedContainerNode}
        <label class="remember-loc-check">
          <input type="checkbox" bind:checked={rememberCategoryLocation} />
          <span>
            Usar <strong>{selectedContainerNode.container.name}</strong> siempre para
            <strong>{selectedCategory.name}</strong>
          </span>
        </label>
      {/if}

      <div class="optional-toggles" role="group" aria-label="Campos opcionales">
        {#if store.activeCategories.length > 0}
          <button
            type="button"
            class="opt-toggle"
            class:active={categoryOpen || selectedCategory !== null}
            aria-expanded={categoryOpen}
            onclick={() => (categoryOpen = !categoryOpen)}
          >
            <Icon name="layers" size={13} />
            <span>{selectedCategory ? selectedCategory.name : 'Categoría'}</span>
          </button>
        {/if}

        <button
          type="button"
          class="opt-toggle"
          class:active={qtyOpen || quantity !== 1 || Boolean(unit.trim())}
          aria-expanded={qtyOpen}
          onclick={() => (qtyOpen = !qtyOpen)}
        >
          <Icon name="plus" size={13} />
          <span>
            Cantidad{#if quantity !== 1 || unit.trim()}
              {' '}· {quantity}{unit.trim() ? ` ${unit.trim()}` : ''}{/if}
          </span>
        </button>

        <button
          type="button"
          class="opt-toggle"
          class:active={tagsOpen || selectedTags.length > 0}
          aria-expanded={tagsOpen}
          onclick={() => (tagsOpen = !tagsOpen)}
        >
          <Icon name="tag" size={13} />
          <span>
            Etiquetas{#if selectedTags.length > 0}{' '}· {selectedTags.length}{/if}
          </span>
        </button>

        {#if store.mediaEnabled || imageKey}
          <button
            type="button"
            class="opt-toggle"
            class:active={photoOpen || Boolean(imageKey) || photoUploading}
            aria-expanded={photoOpen || Boolean(imageKey) || photoUploading}
            onclick={() => (photoOpen = !photoOpen)}
          >
            <Icon name="camera" size={13} />
            <span>{imageKey ? 'Foto lista' : photoUploading ? 'Subiendo...' : 'Foto'}</span>
          </button>
        {/if}

        <button
          type="button"
          class="opt-toggle"
          class:active={noteOpen || Boolean(description.trim())}
          aria-expanded={noteOpen}
          onclick={() => (noteOpen = !noteOpen)}
        >
          <Icon name="file-text" size={13} />
          <span>
            Nota{#if description.trim()}{' '}· 1{/if}
          </span>
        </button>
      </div>

      {#if categoryOpen && store.activeCategories.length > 0}
        <div class="field">
          <span class="field-label">Categoría rápida</span>
          <div class="cat-strip" role="group" aria-label="Categorías rápidas">
            {#each store.activeCategories as cat (cat.id)}
              {@const catTone = resolveIconTone(cat.icon)}
              <button
                type="button"
                class="cat-chip"
                class:active={selectedCategoryId === cat.id}
                aria-pressed={selectedCategoryId === cat.id}
                data-tone={catTone}
                onclick={() => applyCategory(cat)}
              >
                <span class="cat-chip-icon">
                  <Icon name={resolveContainerIconKey(cat.icon)} size={14} />
                </span>
                <span>{cat.name}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}

      {#if tagsOpen}
        <TagInput
          id="add-item-tag"
          bind:tags={selectedTags}
          extraSuggestions={selectedCategory?.defaultTags ?? []}
        />
      {/if}

      {#if qtyOpen}
        <div class="qty-unit-row">
          <div class="field">
            <label for="add-item-qty">Cantidad</label>
            <div class="stepper-lg">
              <button
                type="button"
                class="step-btn"
                aria-label="Restar 1"
                disabled={quantity <= 0}
                onclick={() => (quantity = Math.max(0, quantity - 1))}
              >
                <Icon name="minus" size={16} />
              </button>
              <input
                id="add-item-qty"
                class="step-input"
                type="number"
                min="0"
                inputmode="numeric"
                bind:value={quantity}
              />
              <button
                type="button"
                class="step-btn"
                aria-label="Sumar 1"
                onclick={() => (quantity = quantity + 1)}
              >
                <Icon name="plus" size={16} />
              </button>
            </div>
          </div>

          <div class="field">
            <label for="add-item-unit">Unidad</label>
            <input
              id="add-item-unit"
              class="input"
              type="text"
              bind:value={unit}
              placeholder="pzas, m, cajas"
            />
          </div>
        </div>
      {/if}

      {#if photoOpen || Boolean(imageKey) || photoUploading}
        <PhotoPicker
          bind:this={photoPicker}
          bind:imageKey
          bind:uploading={photoUploading}
          bind:uploadStatusText={photoStatusText}
          scope="items"
          onPreview={(src, key) =>
            onPreviewPhoto?.({
              imageKey: key,
              title: name.trim() || 'Vista previa',
              localUrl: src.startsWith('blob:') ? src : undefined,
            })}
        />
      {/if}

      {#if noteOpen}
        <div class="field">
          <label for="add-item-desc">Nota o referencia</label>
          <textarea
            id="add-item-desc"
            class="textarea"
            bind:value={description}
            placeholder="Color, medida o detalle para ubicarlo rápido"></textarea>
        </div>
      {/if}

      {#if inlineFeedback}
        <p class="inline-saved" role="status" aria-live="polite">
          <Icon name="check" size={14} />
          <span>{inlineFeedback}</span>
        </p>
      {/if}
    </div>

    <footer class="dialog-footer sheet-footer">
      <label class="keep-check">
        <input type="checkbox" bind:checked={keepAdding} />
        <span>Seguir agregando</span>
      </label>

      <div class="footer-btns">
        <button type="button" class="btn" onclick={requestClose}>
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
      </div>
    </footer>
  </form>
</dialog>

<style>
  .sheet-handle {
    display: none;
  }

  @media (max-width: 767px) {
    dialog.fg-sheet {
      width: 100%;
      max-width: 100%;
      margin: auto 0 0 0;
      border-radius: var(--radius-lg) var(--radius-lg) 0 0;
      border-bottom: none;
      max-height: calc(92dvh - var(--keyboard-offset, 0px));
    }

    dialog.fg-sheet .dialog-inner {
      max-height: calc(92dvh - var(--keyboard-offset, 0px));
      padding-bottom: env(safe-area-inset-bottom);
      padding-left: env(safe-area-inset-left);
      padding-right: env(safe-area-inset-right);
    }

    .sheet-handle {
      display: block;
      width: 36px;
      height: 4px;
      border-radius: 2px;
      background: var(--border-strong);
      margin: 8px auto 0;
    }
  }

  @media (max-height: 500px) and (max-width: 900px) {
    dialog.fg-sheet {
      max-height: calc(96dvh - var(--keyboard-offset, 0px));
    }

    dialog.fg-sheet .dialog-inner {
      max-height: calc(96dvh - var(--keyboard-offset, 0px));
    }
  }

  .input-lg {
    min-height: 44px;
    font-size: 16px;
  }

  .smart-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 10px;
    border: 1px solid var(--tone-border, var(--border));
    border-radius: var(--radius-sm);
    background: var(--tone-soft, var(--accent-soft));
  }

  .smart-copy {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    min-width: 0;
  }

  .smart-icon {
    display: inline-flex;
    color: var(--tone-fg, var(--accent));
    margin-top: 2px;
    flex-shrink: 0;
  }

  .smart-text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .smart-text strong {
    font-size: 0.84rem;
    font-weight: 600;
    color: var(--text);
  }

  .smart-detail {
    font-size: 0.78rem;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }

  .smart-apply {
    flex-shrink: 0;
    min-height: 32px;
    padding: 4px 10px;
    font-size: 0.82rem;
  }

  .optional-toggles {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .opt-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 34px;
    padding: 4px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--muted);
    font-size: 0.81rem;
    font-weight: 530;
    transition:
      border-color 110ms ease,
      background-color 110ms ease,
      color 110ms ease;
  }

  .opt-toggle:hover {
    border-color: var(--border-control);
    color: var(--text);
  }

  .opt-toggle.active {
    border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 600;
  }

  .field-label {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--muted);
  }

  .cat-strip {
    display: flex;
    gap: 6px;
    overflow-x: auto;
    padding-bottom: 2px;
    scrollbar-width: thin;
    scrollbar-color: transparent transparent;
  }

  .cat-strip:hover {
    scrollbar-color: var(--scroll-thumb) transparent;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .cat-strip {
      scrollbar-width: none;
      -ms-overflow-style: none;
    }

    .cat-strip::-webkit-scrollbar {
      display: none;
    }
  }

  .cat-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    padding: 5px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    font-size: 0.82rem;
    font-weight: 520;
    white-space: nowrap;
    transition:
      border-color 110ms ease,
      background-color 110ms ease,
      color 110ms ease;
  }

  .cat-chip-icon {
    display: inline-flex;
    color: var(--tone-fg, var(--muted));
    flex-shrink: 0;
  }

  .cat-chip:hover {
    border-color: var(--tone-border, var(--border-strong));
    background: var(--tone-soft, var(--surface-elev));
  }

  .cat-chip.active {
    border-color: var(--tone-fg, var(--accent));
    background: var(--tone-soft, var(--accent-soft));
    color: var(--tone-fg, var(--accent));
    font-weight: 600;
  }

  .remember-loc-check {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    margin-top: -6px;
    padding: 7px 10px;
    border-radius: var(--radius-sm);
    background: var(--bg);
    border: 1px solid var(--border);
    font-size: 0.82rem;
    color: var(--muted);
    cursor: pointer;
  }

  .remember-loc-check input {
    margin-top: 2px;
  }

  .remember-loc-check strong {
    color: var(--text);
  }

  .qty-unit-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 10px 12px;
    align-items: end;
  }

  @media (max-width: 339px) {
    .qty-unit-row {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .stepper-lg {
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    width: fit-content;
    max-width: 100%;
    border: 1px solid var(--border-control);
    border-radius: var(--radius-sm);
    background: var(--bg);
    overflow: hidden;
  }

  .step-btn {
    width: 44px;
    height: 44px;
    padding: 0;
    flex-shrink: 0;
    border: none;
    background: transparent;
    color: var(--text);
    display: grid;
    place-items: center;
  }

  .step-btn:hover:not(:disabled) {
    background: var(--surface-elev);
  }

  .step-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .step-input {
    width: 56px;
    height: 44px;
    border: none;
    border-left: 1px solid var(--border);
    border-right: 1px solid var(--border);
    background: transparent;
    text-align: center;
    font-size: 16px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    -moz-appearance: textfield;
    appearance: textfield;
  }

  .step-input::-webkit-inner-spin-button,
  .step-input::-webkit-outer-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }

  .inline-saved {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: 0.85rem;
    font-weight: 500;
    color: var(--success);
  }

  .sheet-footer {
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
  }

  .keep-check {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 0.86rem;
    color: var(--muted);
    cursor: pointer;
    user-select: none;
  }

  .footer-btns {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .opt-toggle,
    .cat-chip,
    .smart-apply {
      min-height: 44px;
      padding: 6px 12px;
      font-size: 0.85rem;
    }
  }
</style>
