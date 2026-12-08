<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import LoadingSpinner from './LoadingSpinner.svelte';

  let {
    variant = 'full',
    delayMs = 150,
    label = 'Cargando tu inventario...',
    rows = 5,
  }: {
    variant?: 'full' | 'list';
    delayMs?: number;
    label?: string;
    rows?: number;
  } = $props();

  let visible = $state(false);
  let timer: ReturnType<typeof setTimeout> | null = null;

  onMount(() => {
    if (delayMs <= 0) {
      visible = true;
      return;
    }
    timer = setTimeout(() => {
      visible = true;
    }, delayMs);
  });

  onDestroy(() => {
    if (timer) clearTimeout(timer);
  });

  const rowIndexes = $derived(Array.from({ length: rows }, (_, i) => i));
</script>

{#if visible}
  {#if variant === 'full'}
    <div class="sk-shell" role="status" aria-live="polite">
      <span class="sr-only">{label}</span>

      <header class="sk-topbar-surface" aria-hidden="true">
        <div class="sk-topbar">
          <div class="sk-brand">
            <span class="fg-skeleton sk-mark"></span>
            <span class="fg-skeleton sk-brand-name"></span>
          </div>
          <div class="sk-top-right">
            <span class="fg-skeleton sk-btn desktop-only"></span>
            <span class="fg-skeleton sk-icon-btn"></span>
          </div>
        </div>
      </header>

      <div class="sk-body">
        <div class="sk-workspace" aria-hidden="true">
          <aside class="sk-sidebar">
            <span class="fg-skeleton sk-side-head"></span>
            <span class="fg-skeleton sk-side-row"></span>
            <span class="fg-skeleton sk-side-row short"></span>
            <div class="sk-side-div"></div>
            <span class="fg-skeleton sk-side-row"></span>
            <span class="fg-skeleton sk-side-row mid"></span>
            <span class="fg-skeleton sk-side-row short"></span>
          </aside>

          <main class="sk-main">
            <span class="fg-skeleton sk-search"></span>
            <div class="sk-status-line">
              <LoadingSpinner size={14} tone="muted" {label} />
              <span class="muted">{label}</span>
            </div>
            <div class="sk-list">
              {#each rowIndexes as idx (idx)}
                <div class="sk-item-row">
                  <div class="sk-item-copy">
                    <span
                      class="fg-skeleton sk-line-title"
                      style={`width:${54 + ((idx * 13) % 28)}%`}
                    ></span>
                    <span class="fg-skeleton sk-line-sub" style={`width:${36 + ((idx * 17) % 24)}%`}
                    ></span>
                  </div>
                  <span class="fg-skeleton sk-item-ctrl"></span>
                </div>
              {/each}
            </div>
          </main>
        </div>
      </div>
    </div>
  {:else}
    <div class="sk-list-only" role="status" aria-live="polite">
      <div class="sk-status-line">
        <LoadingSpinner size={14} tone="muted" {label} />
        <span class="muted">{label}</span>
      </div>
      <div class="sk-list" aria-hidden="true">
        {#each rowIndexes as idx (idx)}
          <div class="sk-item-row">
            <div class="sk-item-copy">
              <span class="fg-skeleton sk-line-title" style={`width:${52 + ((idx * 15) % 30)}%`}
              ></span>
              <span class="fg-skeleton sk-line-sub" style={`width:${34 + ((idx * 19) % 26)}%`}
              ></span>
            </div>
            <span class="fg-skeleton sk-item-ctrl"></span>
          </div>
        {/each}
      </div>
    </div>
  {/if}
{/if}

<style>
  .sk-shell {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
  }

  .sk-topbar-surface {
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    padding-top: env(safe-area-inset-top);
  }

  .sk-topbar {
    max-width: 1180px;
    margin: 0 auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px max(14px, env(safe-area-inset-right)) 8px max(14px, env(safe-area-inset-left));
  }

  .sk-body {
    width: 100%;
    max-width: 1180px;
    margin: 0 auto;
    padding: 0 max(14px, env(safe-area-inset-right)) 28px max(14px, env(safe-area-inset-left));
  }

  @media (min-width: 768px) {
    .sk-topbar {
      padding: 10px max(20px, env(safe-area-inset-right)) 10px max(20px, env(safe-area-inset-left));
    }

    .sk-body {
      padding: 0 max(20px, env(safe-area-inset-right)) 28px max(20px, env(safe-area-inset-left));
    }
  }

  .sk-brand {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .sk-mark {
    width: 28px;
    height: 28px;
  }

  .sk-brand-name {
    width: 72px;
    height: 18px;
  }

  .sk-top-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .sk-btn {
    width: 132px;
    height: 36px;
  }

  .sk-icon-btn {
    width: 36px;
    height: 36px;
  }

  .desktop-only {
    display: none;
  }

  .sk-workspace {
    display: grid;
    grid-template-columns: 1fr;
    gap: 18px;
    padding-top: 12px;
  }

  .sk-sidebar {
    display: none;
  }

  .sk-main {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  @media (min-width: 768px) {
    .desktop-only {
      display: block;
    }

    .sk-workspace {
      grid-template-columns: 260px 1fr;
      align-items: start;
      padding-top: 16px;
    }

    .sk-sidebar {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 12px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border);
      background: var(--surface);
    }
  }

  @media (min-width: 1024px) {
    .sk-workspace {
      grid-template-columns: 300px 1fr;
    }
  }

  .sk-side-head {
    width: 48%;
    height: 18px;
    margin-bottom: 4px;
  }

  .sk-side-row {
    width: 88%;
    height: 28px;
  }

  .sk-side-row.mid {
    width: 72%;
  }

  .sk-side-row.short {
    width: 60%;
  }

  .sk-side-div {
    height: 1px;
    background: var(--border);
    margin: 2px 0;
  }

  .sk-search {
    width: 100%;
    height: 44px;
    border-radius: var(--radius-md);
  }

  .sk-list-only {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .sk-status-line {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 0.84rem;
  }

  .sk-list {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    overflow: hidden;
  }

  .sk-item-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 13px 14px;
    border-bottom: 1px solid var(--border);
  }

  .sk-item-row:last-child {
    border-bottom: none;
  }

  .sk-item-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .sk-line-title {
    height: 15px;
  }

  .sk-line-sub {
    height: 12px;
  }

  .sk-item-ctrl {
    width: 96px;
    height: 32px;
    flex-shrink: 0;
  }
</style>
