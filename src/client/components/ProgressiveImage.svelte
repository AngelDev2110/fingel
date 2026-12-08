<script lang="ts">
  import Icon from './Icon.svelte';

  let {
    src,
    alt = '',
    width,
    height,
    loading = 'lazy',
    fit = 'cover',
    iconSize = 15,
    retryKey = 0,
  }: {
    src: string | null;
    alt?: string;
    width: number;
    height: number;
    loading?: 'lazy' | 'eager';
    fit?: 'cover' | 'contain';
    iconSize?: number;
    retryKey?: number;
  } = $props();

  let status = $state<'loading' | 'loaded' | 'error'>('loading');
  let imgEl = $state<HTMLImageElement | undefined>(undefined);
  let trackedKey = '';

  const resolvedSrc = $derived.by(() => {
    if (!src) return null;
    if (retryKey <= 0 || src.startsWith('blob:')) return src;
    const sep = src.includes('?') ? '&' : '?';
    return `${src}${sep}r=${retryKey}`;
  });

  $effect(() => {
    const nextKey = `${resolvedSrc ?? ''}::${retryKey}`;
    if (nextKey !== trackedKey) {
      trackedKey = nextKey;
      status = resolvedSrc ? 'loading' : 'error';
    }
    if (imgEl && resolvedSrc && imgEl.complete && imgEl.naturalWidth > 0) {
      status = 'loaded';
    }
  });
</script>

<span class="prog-img-wrap" data-status={status}>
  {#if status === 'loading'}
    <span class="fg-skeleton prog-img-ph" aria-hidden="true"></span>
  {/if}

  {#if status === 'error'}
    <span class="prog-img-err" aria-hidden="true">
      <Icon name="cloud-off" size={iconSize} />
    </span>
  {/if}

  {#if resolvedSrc}
    <img
      bind:this={imgEl}
      src={resolvedSrc}
      {alt}
      {width}
      {height}
      {loading}
      decoding="async"
      class="prog-img"
      class:ready={status === 'loaded'}
      class:contain={fit === 'contain'}
      onload={() => (status = 'loaded')}
      onerror={() => (status = 'error')}
    />
  {/if}
</span>

<style>
  .prog-img-wrap {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--surface-elev);
  }

  .prog-img-ph {
    position: absolute;
    inset: 0;
    border-radius: 0;
    animation-delay: 120ms;
  }

  .prog-img-err {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--muted);
  }

  .prog-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    opacity: 0;
    transition: opacity 150ms ease-out;
  }

  .prog-img.contain {
    object-fit: contain;
  }

  .prog-img.ready {
    opacity: 1;
  }

  @media (prefers-reduced-motion: reduce) {
    .prog-img {
      transition: none;
    }
  }
</style>
