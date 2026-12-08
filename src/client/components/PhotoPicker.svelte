<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { MediaScope } from '../../shared/types';
  import {
    deleteRemoteMedia,
    getMediaUrl,
    isAbortError,
    uploadPrivatePhoto,
    type PhotoUploadPhase,
  } from '../lib/api';
  import { formatByteSize } from '../lib/image-compress';
  import { store } from '../lib/store.svelte';
  import Icon from './Icon.svelte';
  import ProgressBar from './ProgressBar.svelte';
  import ProgressiveImage from './ProgressiveImage.svelte';

  let {
    imageKey = $bindable<string | null>(null),
    uploading = $bindable<boolean>(false),
    uploadStatusText = $bindable<string>(''),
    scope,
    label = 'Foto',
    onPreview,
  }: {
    imageKey: string | null;
    uploading?: boolean;
    uploadStatusText?: string;
    scope: MediaScope;
    label?: string;
    onPreview?: (src: string, key: string) => void;
  } = $props();

  let localPreviewUrl = $state<string | null>(null);
  let sizeInfo = $state<string>('');
  let errorMsg = $state<string>('');
  let uploadPhase = $state<PhotoUploadPhase | null>(null);
  let uploadPercent = $state<number | undefined>(undefined);

  // Plain non-reactive trackers so lifecycle cleanup never triggers reactive loops
  let activeObjectUrl: string | null = null;
  let unsavedUploadedKey: string | null = null;
  let activeAbort: AbortController | null = null;
  let previousPreviewUrl: string | null = null;
  let uploadSeq = 0;

  function scheduleRevoke(url: string | null) {
    if (!url) return;
    setTimeout(() => URL.revokeObjectURL(url), 500);
  }

  function setLocalPreview(blob: Blob | null) {
    const prev = activeObjectUrl;
    if (blob) {
      activeObjectUrl = URL.createObjectURL(blob);
      localPreviewUrl = activeObjectUrl;
    } else {
      activeObjectUrl = null;
      localPreviewUrl = null;
    }
    scheduleRevoke(prev);
  }

  function clearProgressState() {
    uploading = false;
    uploadPhase = null;
    uploadPercent = undefined;
    uploadStatusText = '';
    activeAbort = null;
  }

  onDestroy(() => {
    activeAbort?.abort();
    activeAbort = null;
    if (activeObjectUrl) {
      URL.revokeObjectURL(activeObjectUrl);
      activeObjectUrl = null;
    }
  });

  export function reset(): void {
    uploadSeq += 1;
    activeAbort?.abort();
    clearProgressState();
    setLocalPreview(null);
    previousPreviewUrl = null;
    sizeInfo = '';
    errorMsg = '';
    unsavedUploadedKey = null;
  }

  export function markCommitted(): void {
    unsavedUploadedKey = null;
  }

  export function discardUnsaved(): void {
    uploadSeq += 1;
    activeAbort?.abort();
    clearProgressState();
    if (unsavedUploadedKey) {
      const orphan = unsavedUploadedKey;
      unsavedUploadedKey = null;
      void deleteRemoteMedia(orphan);
    }
    setLocalPreview(null);
  }

  const displayThumbUrl = $derived(localPreviewUrl ?? getMediaUrl(imageKey, 'thumb'));
  const displayFullUrl = $derived(localPreviewUrl ?? getMediaUrl(imageKey, 'full'));

  const phaseLabel = $derived.by(() => {
    if (!uploading) return '';
    if (uploadPhase === 'compressing') return 'Preparando foto...';
    if (uploadPhase === 'saving') return 'Guardando foto...';
    if (uploadPercent !== undefined && uploadPercent > 0) {
      return `Subiendo foto... ${uploadPercent}%`;
    }
    return 'Subiendo foto...';
  });

  async function handleFileChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    activeAbort?.abort();
    const controller = new AbortController();
    activeAbort = controller;

    const seq = ++uploadSeq;
    previousPreviewUrl = activeObjectUrl;
    errorMsg = '';
    sizeInfo = '';
    uploading = true;
    uploadPhase = 'compressing';
    uploadPercent = undefined;
    uploadStatusText = 'Preparando foto...';

    // Show immediate local preview without destroying previous saved imageKey in case user cancels
    const nextLocal = URL.createObjectURL(file);
    activeObjectUrl = nextLocal;
    localPreviewUrl = nextLocal;

    try {
      const res = await uploadPrivatePhoto(file, scope, {
        signal: controller.signal,
        onProgress: (p) => {
          if (seq !== uploadSeq) return;
          uploadPhase = p.phase;
          uploadPercent = p.phase === 'uploading' ? p.percent : undefined;
          if (p.phase === 'compressing') {
            uploadStatusText = 'Preparando foto...';
          } else if (p.phase === 'saving') {
            uploadStatusText = 'Guardando foto...';
          } else if (p.percent !== undefined && p.percent > 0) {
            uploadStatusText = `Subiendo foto (${p.percent}%)`;
          } else {
            uploadStatusText = 'Subiendo foto...';
          }
        },
      });

      if (seq !== uploadSeq) {
        void deleteRemoteMedia(res.imageKey);
        return;
      }

      if (unsavedUploadedKey && unsavedUploadedKey !== res.imageKey) {
        void deleteRemoteMedia(unsavedUploadedKey);
      }

      scheduleRevoke(previousPreviewUrl);
      previousPreviewUrl = null;
      setLocalPreview(res.previewBlob);
      unsavedUploadedKey = res.imageKey;
      imageKey = res.imageKey;

      const compressedLabel = formatByteSize(res.compressedBytes);
      sizeInfo =
        res.originalBytes > res.compressedBytes * 1.15
          ? `${compressedLabel} · antes ${formatByteSize(res.originalBytes)}`
          : compressedLabel;
    } catch (err) {
      if (seq !== uploadSeq) return;
      const failedTemp = activeObjectUrl;
      activeObjectUrl = previousPreviewUrl;
      localPreviewUrl = previousPreviewUrl;
      previousPreviewUrl = null;
      scheduleRevoke(failedTemp);

      if (!isAbortError(err)) {
        errorMsg =
          err instanceof Error ? err.message : 'No se pudo subir la foto. Intenta de nuevo.';
      }
    } finally {
      if (seq === uploadSeq) {
        clearProgressState();
      }
    }
  }

  function handleCancelUpload() {
    activeAbort?.abort();
  }

  function handleRemove() {
    uploadSeq += 1;
    activeAbort?.abort();
    clearProgressState();
    errorMsg = '';
    sizeInfo = '';
    if (unsavedUploadedKey) {
      const orphan = unsavedUploadedKey;
      unsavedUploadedKey = null;
      void deleteRemoteMedia(orphan);
    }
    previousPreviewUrl = null;
    setLocalPreview(null);
    imageKey = null;
  }
</script>

<div class="field photo-field">
  <span class="photo-label">{label}</span>

  {#if uploading || imageKey}
    <div class="photo-card">
      <div class="photo-preview-row">
        <button
          type="button"
          class="thumb-btn"
          class:dimmed={uploading}
          aria-label="Ampliar foto"
          title="Ver foto ampliada"
          disabled={!displayFullUrl || uploading}
          onclick={() => {
            if (displayFullUrl && imageKey) {
              onPreview?.(displayFullUrl, imageKey);
            } else if (localPreviewUrl) {
              onPreview?.(localPreviewUrl, imageKey ?? '');
            }
          }}
        >
          {#if displayThumbUrl}
            <ProgressiveImage
              src={displayThumbUrl}
              width={64}
              height={64}
              loading="eager"
              iconSize={18}
            />
          {:else}
            <Icon name="image" size={20} />
          {/if}
        </button>

        <div class="photo-meta" role="status" aria-live="polite">
          {#if uploading}
            <span class="photo-state tabular">{phaseLabel}</span>
            <span class="muted photo-sub">
              {uploadPhase === 'compressing'
                ? 'Ajustando resolución en tu dispositivo'
                : 'Se guarda privada en tu cuenta de Cloudflare'}
            </span>
          {:else if sizeInfo}
            <span class="photo-state">Foto lista</span>
            <span class="muted photo-sub tabular">{sizeInfo}</span>
          {:else}
            <span class="photo-state">Foto privada guardada</span>
            <span class="muted photo-sub">Toca la miniatura para ampliarla</span>
          {/if}
        </div>
      </div>

      {#if uploading}
        <div class="photo-progress-wrap">
          <ProgressBar
            value={uploadPhase === 'uploading' ? uploadPercent : undefined}
            label={phaseLabel || 'Subiendo foto'}
          />
        </div>
      {/if}

      <div class="photo-actions-bar">
        {#if uploading}
          <button type="button" class="btn btn-sm photo-action-btn" onclick={handleCancelUpload}>
            <Icon name="x" size={14} />
            <span>Cancelar subida</span>
          </button>
        {:else}
          {#if store.mediaEnabled}
            <label class="btn btn-sm photo-action-btn">
              <Icon name="image" size={14} />
              <span>Cambiar foto</span>
              <input
                type="file"
                accept="image/*"
                class="sr-only"
                onchange={(e) => void handleFileChange(e)}
              />
            </label>
          {/if}
          <button
            type="button"
            class="btn btn-sm btn-danger photo-action-btn"
            onclick={handleRemove}
          >
            <Icon name="trash-2" size={14} />
            <span>Quitar</span>
          </button>
        {/if}
      </div>
    </div>
  {:else if store.mediaEnabled}
    <div class="photo-empty-btns">
      <label class="btn btn-soft btn-sm photo-pick-btn camera-btn">
        <Icon name="camera" size={15} />
        <span>Tomar foto</span>
        <input
          type="file"
          accept="image/*"
          capture="environment"
          class="sr-only"
          onchange={(e) => void handleFileChange(e)}
        />
      </label>

      <label class="btn btn-sm photo-pick-btn gallery-btn">
        <Icon name="image" size={15} />
        <span class="mobile-label">Galería</span>
        <span class="desktop-label">Agregar foto</span>
        <input
          type="file"
          accept="image/*"
          class="sr-only"
          onchange={(e) => void handleFileChange(e)}
        />
      </label>
    </div>
  {:else}
    <p class="photo-disabled muted">
      <Icon name="camera" size={14} />
      <span>Almacenamiento de fotos no disponible en este entorno.</span>
    </p>
  {/if}

  {#if errorMsg}
    <p class="photo-error" role="alert">
      <Icon name="circle-alert" size={14} />
      <span>{errorMsg}</span>
    </p>
  {/if}
</div>

<style>
  .photo-label {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--muted);
  }

  .photo-empty-btns {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .photo-pick-btn {
    width: 100%;
  }

  .btn-sm {
    min-height: 36px;
    padding: 6px 12px;
    font-size: 0.85rem;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .btn-sm {
      min-height: 44px;
      padding: 8px 14px;
    }
  }

  .desktop-label {
    display: none;
  }

  @media (pointer: fine) and (min-width: 768px) {
    .photo-empty-btns {
      display: flex;
      flex-wrap: wrap;
    }

    .photo-pick-btn {
      width: auto;
    }

    .camera-btn,
    .mobile-label {
      display: none;
    }

    .desktop-label {
      display: inline;
    }

    .gallery-btn {
      background: var(--accent-soft);
      border-color: color-mix(in srgb, var(--accent) 32%, var(--border));
      color: var(--accent);
      font-weight: 580;
      box-shadow: none;
    }

    .gallery-btn:hover {
      background: color-mix(in srgb, var(--accent) 16%, var(--surface));
      border-color: color-mix(in srgb, var(--accent) 55%, var(--border));
    }
  }

  .photo-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg);
  }

  .photo-preview-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .photo-progress-wrap {
    padding: 0 1px;
  }

  .thumb-btn {
    width: 64px;
    height: 64px;
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface-elev);
    color: var(--muted);
    overflow: hidden;
    display: grid;
    place-items: center;
    flex-shrink: 0;
    transition:
      opacity 140ms ease,
      border-color 110ms ease;
  }

  .thumb-btn:hover:not(:disabled) {
    border-color: var(--accent);
  }

  .thumb-btn.dimmed {
    opacity: 0.68;
    cursor: default;
  }

  .photo-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .photo-state {
    font-size: 0.9rem;
    font-weight: 600;
    line-height: 1.25;
  }

  .photo-sub {
    font-size: 0.8rem;
    line-height: 1.35;
  }

  .tabular {
    font-variant-numeric: tabular-nums;
  }

  .photo-actions-bar {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
    gap: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--border);
  }

  .photo-action-btn {
    width: 100%;
  }

  .photo-disabled {
    display: flex;
    align-items: center;
    gap: 7px;
    margin: 0;
    padding: 8px 10px;
    border: 1px dashed var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.82rem;
    line-height: 1.35;
  }

  .photo-error {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    color: var(--danger);
    font-size: 0.82rem;
    font-weight: 500;
  }
</style>
