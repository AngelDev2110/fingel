<script lang="ts">
  import { tick } from 'svelte';
  import { announceStatus, hidePopoverAnimated, supportsPopover } from '../lib/ios';
  import { store, type ToastMessage } from '../lib/store.svelte';
  import Icon from './Icon.svelte';

  const hasPopover = supportsPopover();

  let popoverEl: HTMLDivElement | undefined = $state();
  let liveRegionEl: HTMLDivElement | undefined = $state();
  let alertRegionEl: HTMLDivElement | undefined = $state();
  let renderedToast = $state<ToastMessage | null>(null);
  let visible = $state(false);

  let closeSeq = 0;
  let lastAnnouncementSig = '';
  let priorFocusEl: HTMLElement | null = null;

  function buildAnnouncement(toast: ToastMessage): string {
    const parts = [toast.text];
    if (toast.detail) parts.push(toast.detail.replace('→', 'a'));
    if (toast.badge) parts.push(toast.badge.text);
    if (toast.action) parts.push('Acciones disponibles');
    return `${parts.join('. ')}.`;
  }

  function restoreFocusIfInsideToast(): void {
    if (typeof document === 'undefined' || !popoverEl) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && popoverEl.contains(active)) {
      if (priorFocusEl && priorFocusEl.isConnected && priorFocusEl !== active) {
        priorFocusEl.focus();
      } else {
        active.blur();
      }
    }
    priorFocusEl = null;
  }

  function handleManualClose(): void {
    restoreFocusIfInsideToast();
    store.dismissToast();
  }

  function handleActionClick(): void {
    const action = renderedToast?.action;
    if (!action) return;
    restoreFocusIfInsideToast();
    store.dismissToast();
    action.run();
  }

  $effect(() => {
    const current = store.toast;
    const modalOpen =
      typeof document !== 'undefined' && Boolean(document.querySelector('dialog[open]'));

    if (current && !modalOpen) {
      closeSeq += 1;
      renderedToast = current;
      visible = true;

      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        if (!popoverEl || !popoverEl.contains(document.activeElement)) {
          priorFocusEl = document.activeElement;
        }
      }

      const announcement = buildAnnouncement(current);
      const sig = `${current.id}:${announcement}`;
      if (sig !== lastAnnouncementSig) {
        lastAnnouncementSig = sig;
        const isError = current.kind === 'error';
        announceStatus(
          announcement,
          isError ? alertRegionEl : liveRegionEl,
          isError ? 'high' : 'normal',
        );
      }

      if (hasPopover) {
        void tick().then(() => {
          if (!popoverEl || store.toast !== current) return;
          popoverEl.removeAttribute('data-closing');
          if (!popoverEl.matches(':popover-open')) {
            try {
              popoverEl.showPopover();
            } catch {
              // Ignore if detached or unsupported mid-transition
            }
          }
        });
      }
      return;
    }

    const seq = ++closeSeq;
    visible = false;
    lastAnnouncementSig = '';

    if (hasPopover && popoverEl && popoverEl.matches(':popover-open')) {
      void hidePopoverAnimated(popoverEl).then(() => {
        if (seq !== closeSeq) return;
        renderedToast = null;
      });
    } else if (!current) {
      const clearDelay = hasPopover ? 0 : 180;
      if (clearDelay === 0) {
        renderedToast = null;
      } else {
        setTimeout(() => {
          if (seq === closeSeq && !store.toast) {
            renderedToast = null;
          }
        }, clearDelay);
      }
    }
  });
</script>

<div class="toast-region" role="region" aria-label="Notificaciones">
  <p class="sr-only">Avisos del inventario</p>
  <div bind:this={liveRegionEl} class="sr-only" aria-live="polite" aria-atomic="true"></div>
  <div bind:this={alertRegionEl} class="sr-only" aria-live="assertive" aria-atomic="true"></div>

  <div
    bind:this={popoverEl}
    class="toast-popover"
    class:compact={renderedToast?.variant === 'compact'}
    class:error={renderedToast?.kind === 'error'}
    class:success={renderedToast?.kind === 'success'}
    class:fallback-mode={!hasPopover}
    class:fallback-open={!hasPopover && visible}
    role="group"
    aria-label={renderedToast ? 'Aviso activo' : undefined}
    popover={hasPopover ? 'manual' : undefined}
    onpointerenter={() => store.pauseToast()}
    onpointerleave={() => store.resumeToast()}
    onfocusin={() => store.pauseToast()}
    onfocusout={() => store.resumeToast()}
  >
    {#if renderedToast}
      <div class="toast-main">
        {#if renderedToast.variant === 'compact'}
          {#if renderedToast.badge}
            <span
              class="qty-delta-pill"
              class:positive={renderedToast.badge.tone === 'positive'}
              class:danger={renderedToast.badge.tone === 'danger'}
            >
              {renderedToast.badge.text}
            </span>
          {/if}

          <div class="toast-copy compact-copy">
            <span class="compact-name">{renderedToast.text}</span>
            {#if renderedToast.detail}
              <span class="compact-detail tabular">{renderedToast.detail}</span>
            {/if}
          </div>
        {:else}
          {#if renderedToast.kind === 'success'}
            <span class="toast-icon ok" aria-hidden="true"><Icon name="check" size={14} /></span>
          {:else if renderedToast.kind === 'error'}
            <span class="toast-icon err" aria-hidden="true">
              <Icon name="circle-alert" size={14} />
            </span>
          {/if}
          <span class="toast-copy">{renderedToast.text}</span>
        {/if}
      </div>

      <div class="toast-controls">
        {#if renderedToast.action}
          <button type="button" class="toast-action" onclick={handleActionClick}>
            <Icon name={renderedToast.action.icon ?? 'undo-2'} size={13} />
            <span>{renderedToast.action.label}</span>
          </button>
        {/if}

        <button
          type="button"
          class="toast-close"
          aria-label="Cerrar aviso"
          onclick={handleManualClose}
        >
          <Icon name="x" size={13} />
        </button>
      </div>
    {/if}
  </div>
</div>

<style>
  .toast-region {
    display: contents;
  }

  .toast-popover {
    position: fixed;
    inset: auto 0 calc(74px + env(safe-area-inset-bottom)) 0;
    margin-inline: auto;
    margin-block: 0;
    width: fit-content;
    max-width: min(calc(100vw - 24px), 472px);
    z-index: 60;
    display: none;
    align-items: center;
    flex-wrap: nowrap;
    gap: 10px;
    padding: 9px 10px 9px 14px;
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--border-strong);
    box-shadow: var(--shadow-modal);
    font-size: 0.86rem;
    font-weight: 500;
    opacity: 0;
    transition-property: opacity, transform, display, overlay;
    transition-duration: 180ms;
    transition-timing-function: ease-out;
    transition-behavior: allow-discrete;
  }

  @media (prefers-reduced-motion: no-preference) {
    .toast-popover {
      transform: translateY(8px);
    }
  }

  .toast-popover:is(:popover-open, .fallback-open):where(:not([data-closing])) {
    display: inline-flex;
    opacity: 1;

    @starting-style {
      opacity: 0;
    }

    @media (prefers-reduced-motion: no-preference) {
      transform: translateY(0);

      @starting-style {
        transform: translateY(8px);
      }
    }
  }

  .toast-popover.compact {
    padding: 7px 10px 7px 12px;
    border-radius: var(--radius-md);
    gap: 10px;
  }

  .toast-main {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .toast-controls {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .toast-popover.error {
    border-color: color-mix(in srgb, var(--danger) 55%, var(--border));
    color: var(--danger);
  }

  .toast-icon {
    display: inline-flex;
    flex-shrink: 0;
  }

  .toast-icon.ok {
    color: var(--success);
  }

  .toast-icon.err {
    color: var(--danger);
  }

  .qty-delta-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid var(--border-strong);
    background: var(--surface-elev);
    color: var(--text);
    font-size: 0.76rem;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .qty-delta-pill.positive {
    border-color: var(--tone-emerald-border);
    background: var(--tone-emerald-soft);
    color: var(--tone-emerald);
  }

  .qty-delta-pill.danger {
    border-color: var(--danger-border);
    background: var(--danger-soft);
    color: var(--danger);
  }

  .toast-copy {
    flex: 1 1 auto;
    min-width: 0;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  .compact-copy {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 1px 7px;
  }

  .compact-name {
    font-weight: 600;
    color: var(--text);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .compact-detail {
    font-size: 0.82rem;
    font-weight: 550;
    color: var(--muted);
    white-space: nowrap;
  }

  .tabular {
    font-variant-numeric: tabular-nums;
  }

  .toast-action {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    border: 1px solid color-mix(in srgb, var(--accent) 32%, transparent);
    background: var(--accent-soft);
    border-radius: 999px;
    padding: 4px 10px;
    min-height: 30px;
    color: var(--accent);
    font-weight: 600;
    font-size: 0.82rem;
    flex-shrink: 0;
    transition:
      background-color 110ms ease,
      border-color 110ms ease;
  }

  .toast-action:hover {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 16%, var(--surface));
  }

  .toast-close {
    width: 28px;
    height: 28px;
    padding: 0;
    border: none;
    border-radius: 999px;
    background: transparent;
    color: var(--muted);
    display: inline-grid;
    place-items: center;
    flex-shrink: 0;
  }

  .toast-close:hover {
    background: var(--surface-elev);
    color: var(--text);
  }

  @media (min-width: 768px) {
    .toast-popover {
      bottom: 22px;
    }
  }

  @media (pointer: coarse), (max-width: 767px) {
    .toast-action {
      min-height: 44px;
      padding: 6px 13px;
      font-size: 0.85rem;
    }

    .toast-close {
      width: 44px;
      height: 44px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .toast-popover {
      transition-duration: 80ms;
    }
  }
</style>
