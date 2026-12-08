<script lang="ts">
  import { onDestroy } from 'svelte';
  import { getMediaUrl } from '../lib/api';
  import { closeDialogAnimated, dialogEnhancements } from '../lib/ios';
  import Icon from './Icon.svelte';
  import LoadingSpinner from './LoadingSpinner.svelte';
  import ProgressBar from './ProgressBar.svelte';

  export interface LightboxPhoto {
    imageKey: string;
    title: string;
    subtitle?: string;
    localUrl?: string;
  }

  let {
    photo = $bindable<LightboxPhoto | null>(null),
  }: {
    photo: LightboxPhoto | null;
  } = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let fullImgEl: HTMLImageElement | undefined = $state();
  let fullLoaded = $state(false);
  let fullFailed = $state(false);
  let thumbLoaded = $state(false);
  let showSlowHint = $state(false);
  let retryCount = $state(0);

  // Plain non-reactive trackers to avoid $effect loops
  let activeKey = '';
  let hintTimer: ReturnType<typeof setTimeout> | null = null;

  const thumbSrc = $derived.by<string | null>(() => {
    if (!photo || photo.localUrl) return null;
    return getMediaUrl(photo.imageKey, 'thumb');
  });

  const fullSrc = $derived.by<string | null>(() => {
    if (!photo) return null;
    if (photo.localUrl) return photo.localUrl;
    const base = getMediaUrl(photo.imageKey, 'full');
    if (!base) return null;
    return retryCount > 0 ? `${base}&r=${retryCount}` : base;
  });

  function clearHintTimer() {
    if (hintTimer) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
  }

  function armSlowHint() {
    clearHintTimer();
    showSlowHint = false;
    hintTimer = setTimeout(() => {
      if (!fullLoaded && !fullFailed) {
        showSlowHint = true;
      }
    }, 180);
  }

  onDestroy(() => {
    clearHintTimer();
  });

  $effect(() => {
    const current = photo;
    if (!dialogEl) return;
    if (current) {
      const nextKey = `${current.localUrl ?? current.imageKey}::${current.title}`;
      if (nextKey !== activeKey) {
        activeKey = nextKey;
        fullLoaded = false;
        fullFailed = false;
        thumbLoaded = false;
        retryCount = 0;
        armSlowHint();
      }
      if (!dialogEl.open) dialogEl.showModal();
      if (fullImgEl && fullImgEl.complete && fullImgEl.naturalWidth > 0) {
        fullLoaded = true;
        clearHintTimer();
      }
    } else {
      activeKey = '';
      clearHintTimer();
      if (dialogEl.open) {
        void closeDialogAnimated(dialogEl);
      }
    }
  });

  function handleRetry() {
    fullFailed = false;
    fullLoaded = false;
    retryCount += 1;
    armSlowHint();
  }

  function requestClose() {
    if (dialogEl) {
      void closeDialogAnimated(dialogEl);
    } else {
      photo = null;
    }
  }
</script>

<dialog
  bind:this={dialogEl}
  class="fg-dialog fg-lightbox"
  aria-labelledby="lightbox-title"
  use:dialogEnhancements
  onclose={() => (photo = null)}
  {...{ closedby: 'any' } as Record<string, string>}
>
  <div class="lightbox-inner">
    <header class="lightbox-header">
      <div class="lightbox-meta">
        <h2 id="lightbox-title">{photo?.title ?? 'Foto'}</h2>
        {#if photo?.subtitle}
          <p class="muted lightbox-sub">{photo.subtitle}</p>
        {/if}
      </div>
      <button
        type="button"
        class="btn btn-ghost btn-icon"
        aria-label="Cerrar foto"
        onclick={requestClose}
      >
        <Icon name="x" size={18} />
      </button>
    </header>

    <div class="lightbox-stage">
      {#if !fullLoaded && !fullFailed}
        <div class="lightbox-top-bar">
          <ProgressBar slim label="Cargando foto en alta resolución" />
        </div>
      {/if}

      {#if fullFailed && !thumbLoaded}
        <div class="lightbox-fallback" role="alert">
          <Icon name="cloud-off" size={24} />
          <p>No se pudo cargar la foto. Revisa tu conexión.</p>
          <button type="button" class="btn btn-primary" onclick={handleRetry}>
            <Icon name="refresh-cw" size={14} />
            <span>Reintentar</span>
          </button>
        </div>
      {:else}
        <div class="lightbox-canvas">
          {#if thumbSrc && !fullLoaded}
            <img
              src={thumbSrc}
              alt=""
              aria-hidden="true"
              class="lightbox-thumb"
              class:loaded={thumbLoaded}
              decoding="async"
              onload={() => (thumbLoaded = true)}
            />
          {/if}

          {#if fullSrc && !fullFailed}
            <img
              bind:this={fullImgEl}
              src={fullSrc}
              alt={photo?.title ?? 'Foto del inventario'}
              class="lightbox-img"
              class:ready={fullLoaded}
              decoding="async"
              onload={() => {
                fullLoaded = true;
                clearHintTimer();
              }}
              onerror={() => {
                fullLoaded = false;
                fullFailed = true;
                clearHintTimer();
              }}
            />
          {/if}
        </div>

        {#if !fullLoaded && !fullFailed && showSlowHint}
          <div class="lightbox-status" role="status" aria-live="polite">
            <LoadingSpinner size={13} tone="muted" label="Cargando alta resolución" />
            <span>{thumbLoaded ? 'Cargando alta resolución...' : 'Cargando foto...'}</span>
          </div>
        {:else if fullFailed && thumbLoaded}
          <div class="lightbox-status error" role="alert">
            <span>Sin conexión para alta resolución · mostrando vista previa</span>
            <button type="button" class="retry-inline" onclick={handleRetry}>Reintentar</button>
          </div>
        {/if}
      {/if}
    </div>
  </div>
</dialog>

<style>
  dialog.fg-lightbox {
    width: min(860px, calc(100vw - 24px));
    max-height: 92dvh;
  }

  .lightbox-inner {
    display: flex;
    flex-direction: column;
    max-height: 92dvh;
  }

  .lightbox-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border-bottom: 1px solid var(--border);
  }

  .lightbox-meta {
    min-width: 0;
  }

  .lightbox-meta h2 {
    margin: 0;
    font-size: 0.96rem;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lightbox-sub {
    margin: 1px 0 0;
    font-size: 0.8rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lightbox-stage {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 260px;
    padding: 14px;
    background: var(--bg);
    overflow: auto;
    gap: 10px;
  }

  .lightbox-top-bar {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    z-index: 2;
  }

  .lightbox-canvas {
    position: relative;
    display: grid;
    place-items: center;
    max-width: 100%;
    min-height: 180px;
  }

  .lightbox-thumb {
    grid-area: 1 / 1;
    max-width: 100%;
    max-height: 72dvh;
    width: auto;
    height: auto;
    min-width: 180px;
    object-fit: contain;
    border-radius: var(--radius-sm);
    filter: blur(5px);
    opacity: 0;
    transition: opacity 120ms ease;
  }

  .lightbox-thumb.loaded {
    opacity: 0.9;
  }

  .lightbox-img {
    grid-area: 1 / 1;
    max-width: 100%;
    max-height: 74dvh;
    width: auto;
    height: auto;
    object-fit: contain;
    border-radius: var(--radius-sm);
    opacity: 0;
    transition: opacity 160ms ease-out;
  }

  .lightbox-img.ready {
    opacity: 1;
  }

  @media (prefers-reduced-motion: reduce) {
    .lightbox-thumb,
    .lightbox-img {
      transition: none;
    }
  }

  .lightbox-status {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--muted);
    font-size: 0.8rem;
  }

  .lightbox-status.error {
    color: var(--danger);
    border-color: color-mix(in srgb, var(--danger) 35%, var(--border));
  }

  .retry-inline {
    border: none;
    background: transparent;
    padding: 0 2px;
    color: var(--accent);
    font-weight: 600;
    font-size: 0.8rem;
  }

  .retry-inline:hover {
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .lightbox-fallback {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 10px;
    padding: 24px 16px;
    color: var(--muted);
  }

  .lightbox-fallback p {
    margin: 0;
    font-size: 0.88rem;
  }
</style>
