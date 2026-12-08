/**
 * iOS Safari PWA & native <dialog> helpers:
 * 1. Detect regular Safari vs installed Home Screen standalone PWA (7-day ITP eviction warning).
 * 2. Track visualViewport height so bottom sheets/bars stay cleanly above the iOS keyboard.
 * 3. Provide light-dismiss fallback for `<dialog closedby="any">` on Safari and animated exit
 *    fallback for browsers without `overlay` / discrete `display` transitions.
 */

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
}

export function isIosNonStandalone(): boolean {
  return isIosDevice() && !isStandalonePwa();
}

export function bindVisualViewportKeyboardOffset(): () => void {
  if (typeof window === 'undefined' || !window.visualViewport) return () => {};
  const vv = window.visualViewport;

  const update = () => {
    const keyboardHeight = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty(
      '--keyboard-offset',
      `${Math.round(keyboardHeight)}px`,
    );
  };

  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  update();

  return () => {
    vv.removeEventListener('resize', update);
    vv.removeEventListener('scroll', update);
    document.documentElement.style.setProperty('--keyboard-offset', '0px');
  };
}

let cachedDisplayTransition: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedDisplayTransition !== undefined) return cachedDisplayTransition;
  if (
    typeof window === 'undefined' ||
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedDisplayTransition;
}

function supportsTopLayerExit(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.CSS?.supports?.('overlay', 'auto')) &&
    canTransitionDisplay()
  );
}

export async function closeDialogAnimated(dialog: HTMLDialogElement): Promise<void> {
  if (!dialog.open) return;
  if (!supportsTopLayerExit()) {
    dialog.setAttribute('data-closing', '');
    const animations = dialog.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 300)),
      ]);
    }
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }
  if (dialog.open) {
    dialog.close();
  }
}

/**
 * Svelte action attaching:
 * - Safari light-dismiss fallback when `closedby="any"` is unsupported.
 * - Top-layer exit animation fallback on `cancel` (Esc / dismiss).
 */
export function dialogEnhancements(dialog: HTMLDialogElement) {
  const onCancel = (event: Event) => {
    if (!supportsTopLayerExit()) {
      event.preventDefault();
      void closeDialogAnimated(dialog);
    }
  };

  const hasClosedBy =
    typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;
  const onClick = (event: MouseEvent) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width;
    if (!inside) {
      void closeDialogAnimated(dialog);
    }
  };

  dialog.addEventListener('cancel', onCancel);
  if (!hasClosedBy) {
    dialog.addEventListener('click', onClick);
  }

  return {
    destroy() {
      dialog.removeEventListener('cancel', onCancel);
      if (!hasClosedBy) {
        dialog.removeEventListener('click', onClick);
      }
    },
  };
}
