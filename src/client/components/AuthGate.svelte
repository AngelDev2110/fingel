<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { getPasskeySupport, loginWithPasskeyNative, unlockWithSecret } from '../lib/api';
  import { store } from '../lib/store.svelte';
  import Icon from './Icon.svelte';
  import LoadingSpinner from './LoadingSpinner.svelte';

  let secret = $state('');
  let showSecret = $state(false);
  let error = $state('');
  let lockoutRemainingSec = $state(0);
  let loadingMode = $state<'passkey' | 'secret' | null>(null);
  let passkeyAvailable = $state(false);
  let secretInputEl = $state<HTMLInputElement | null>(null);
  let autofillController = new AbortController();
  let lockoutTimer: ReturnType<typeof setInterval> | null = null;

  async function armConditionalAutofill() {
    if (!store.authStatus?.hasPasskeys) return;
    const support = await getPasskeySupport();
    passkeyAvailable = support.supported;
    if (!support.conditionalGet) return;

    autofillController = new AbortController();
    const res = await loginWithPasskeyNative({
      conditional: true,
      signal: autofillController.signal,
    });
    if (res.ok) {
      await store.onAuthenticated();
    } else if (res.error && !res.cancelled) {
      error = res.error;
    }
  }

  onMount(() => {
    void getPasskeySupport().then((s) => {
      passkeyAvailable = s.supported;
      if (!(store.authStatus?.hasPasskeys && s.supported)) {
        secretInputEl?.focus();
      }
    });
    void armConditionalAutofill();
  });

  onDestroy(() => {
    autofillController.abort();
    if (lockoutTimer) {
      clearInterval(lockoutTimer);
      lockoutTimer = null;
    }
  });

  async function handlePasskeyButton() {
    error = '';
    loadingMode = 'passkey';
    autofillController.abort();
    autofillController = new AbortController();

    const res = await loginWithPasskeyNative({ signal: autofillController.signal });
    loadingMode = null;
    if (res.ok) {
      await store.onAuthenticated();
      return;
    }
    if (res.error) error = res.error;
    void armConditionalAutofill();
  }

  function startLockoutCountdown(seconds: number | undefined) {
    if (lockoutTimer) {
      clearInterval(lockoutTimer);
      lockoutTimer = null;
    }
    const initial = seconds && seconds > 0 ? Math.ceil(seconds) : 60;
    lockoutRemainingSec = initial;
    lockoutTimer = setInterval(() => {
      if (lockoutRemainingSec <= 1) {
        lockoutRemainingSec = 0;
        error = '';
        if (lockoutTimer) {
          clearInterval(lockoutTimer);
          lockoutTimer = null;
        }
      } else {
        lockoutRemainingSec -= 1;
      }
    }, 1000);
  }

  function formatRetryWait(seconds: number | undefined): string {
    if (!seconds || seconds <= 0) return 'unos minutos';
    if (seconds < 60) return `${seconds} s`;
    const mins = Math.floor(seconds / 60);
    const remSec = seconds % 60;
    if (remSec === 0) return mins === 1 ? '1 minuto' : `${mins} minutos`;
    return `${mins} min ${remSec} s`;
  }

  async function handleSecretSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (!secret.trim() || loadingMode !== null || lockoutRemainingSec > 0) return;
    error = '';
    loadingMode = 'secret';
    const res = await unlockWithSecret(secret.trim());
    loadingMode = null;
    if (res.ok) {
      secret = '';
      lockoutRemainingSec = 0;
      await store.onAuthenticated();
    } else if (res.error === 'TOO_MANY_ATTEMPTS') {
      startLockoutCountdown(res.retryAfterSec);
      error = 'Demasiados intentos fallidos.';
    } else if (res.error === 'SECRET_LOGIN_DISABLED') {
      error = 'El acceso con clave maestra está desactivado. Usa tu Passkey.';
    } else {
      error = 'Clave incorrecta. Intenta de nuevo.';
    }
  }
</script>

<main class="auth-shell">
  <div class="auth-card">
    <div class="brand-row">
      <span class="brand-icon">
        <Icon name="box" size={20} />
      </span>
      <h1 id="auth-heading">Findgel</h1>
    </div>
    <p class="muted auth-sub">Desbloquea tu inventario personal.</p>

    {#if store.authStatus?.hasPasskeys && passkeyAvailable}
      <button
        type="button"
        class="btn btn-primary full-btn"
        disabled={loadingMode !== null}
        onclick={() => void handlePasskeyButton()}
      >
        {#if loadingMode === 'passkey'}
          <LoadingSpinner size={15} label="Esperando Passkey" />
          <span>Esperando Passkey...</span>
        {:else}
          <Icon name="key-round" size={16} />
          <span>Entrar con Passkey</span>
        {/if}
      </button>
      {#if store.authStatus?.ownerSecretConfigured}
        <div class="divider"><span>o con clave maestra</span></div>
      {/if}
    {/if}

    {#if !store.authStatus?.hasPasskeys && store.authStatus && !store.authStatus.ownerSecretConfigured}
      <div class="setup-notice" role="status">
        <p class="setup-title">Acceso bloqueado hasta configurar secretos</p>
        <p class="muted setup-desc">
          Define <code>SESSION_SECRET</code> y <code>OWNER_SECRET</code> en Cloudflare Workers con
          <code>wrangler secret put</code> y recarga esta página.
        </p>
      </div>
    {:else if store.authStatus?.ownerSecretConfigured ?? true}
      <form class="auth-form" onsubmit={(e) => void handleSecretSubmit(e)}>
        <input
          id="owner-username"
          class="sr-only"
          type="text"
          value="owner@findgel.local"
          autocomplete="username webauthn"
          tabindex="-1"
          aria-hidden="true"
          readonly
        />

        <div class="field">
          <label for="owner-secret">
            Clave maestra <span class="req" aria-hidden="true">*</span>
          </label>
          <div class="secret-input-wrap">
            <input
              id="owner-secret"
              bind:this={secretInputEl}
              class="input secret-input"
              type={showSecret ? 'text' : 'password'}
              bind:value={secret}
              autocomplete="current-password"
              placeholder="Escribe tu clave"
              disabled={lockoutRemainingSec > 0}
              required
            />
            <button
              type="button"
              class="secret-toggle"
              aria-label={showSecret ? 'Ocultar clave' : 'Mostrar clave'}
              aria-pressed={showSecret}
              onclick={() => (showSecret = !showSecret)}
            >
              <Icon name="eye" size={16} />
            </button>
          </div>
        </div>

        {#if lockoutRemainingSec > 0}
          <p class="auth-error tabular" role="alert">
            <Icon name="circle-alert" size={14} />
            <span>
              Demasiados intentos fallidos. Espera {formatRetryWait(lockoutRemainingSec)} para volver
              a intentar.
            </span>
          </p>
        {:else if error}
          <p class="auth-error" role="alert">
            <Icon name="circle-alert" size={14} />
            <span>{error}</span>
          </p>
        {/if}

        <button
          type="submit"
          class="btn full-btn"
          class:btn-primary={!(store.authStatus?.hasPasskeys && passkeyAvailable)}
          class:btn-soft={Boolean(store.authStatus?.hasPasskeys && passkeyAvailable)}
          disabled={loadingMode !== null || lockoutRemainingSec > 0}
        >
          {#if loadingMode === 'secret'}
            <LoadingSpinner size={15} label="Verificando clave" />
            <span>Verificando clave...</span>
          {:else}
            <Icon name="lock" size={15} />
            <span>Entrar</span>
          {/if}
        </button>
      </form>
    {:else if error}
      <p class="auth-error" role="alert">
        <Icon name="circle-alert" size={14} />
        <span>{error}</span>
      </p>
    {/if}
  </div>
</main>

<style>
  .auth-shell {
    min-height: 100dvh;
    display: grid;
    place-items: center;
    padding: 20px;
  }

  .auth-card {
    width: min(370px, 100%);
    padding: 26px 24px;
    border-radius: var(--radius-lg);
    border: 1px solid var(--border);
    background: var(--surface);
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .brand-row {
    display: flex;
    align-items: center;
    gap: 9px;
  }

  .brand-icon {
    width: 34px;
    height: 34px;
    border-radius: var(--radius-sm);
    background: var(--accent);
    color: var(--accent-text);
    display: grid;
    place-items: center;
  }

  .secret-input-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }

  .secret-input {
    padding-right: 44px;
  }

  .secret-toggle {
    position: absolute;
    right: 2px;
    width: 38px;
    height: 38px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    display: grid;
    place-items: center;
  }

  .secret-toggle:hover,
  .secret-toggle[aria-pressed='true'] {
    color: var(--accent);
    background: var(--accent-soft);
  }

  .tabular {
    font-variant-numeric: tabular-nums;
  }

  .auth-card h1 {
    margin: 0;
    font-size: 1.2rem;
    font-weight: 650;
  }

  .auth-sub {
    margin: -6px 0 2px;
    font-size: 0.88rem;
  }

  .auth-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .full-btn {
    width: 100%;
    min-height: 44px;
  }

  .divider {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--muted);
    font-size: 0.8rem;
  }

  .divider::before,
  .divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--border);
  }

  .auth-error {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    color: var(--danger);
    font-size: 0.86rem;
    font-weight: 500;
  }

  .setup-notice {
    padding: 12px 14px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    background: var(--surface-elev);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .setup-title {
    margin: 0;
    font-size: 0.88rem;
    font-weight: 600;
  }

  .setup-desc {
    margin: 0;
    font-size: 0.82rem;
    line-height: 1.45;
  }

  .setup-desc code {
    font-family: var(--font-mono);
    font-size: 0.78rem;
  }
</style>
