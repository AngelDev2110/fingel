<script lang="ts">
  import type { ExportBundle, PasskeySummary } from '../../shared/types';
  import {
    fetchPasskeys,
    getAuthStatus,
    getPasskeySupport,
    registerPasskeyNative,
    removePasskey,
  } from '../lib/api';
  import { closeDialogAnimated, dialogEnhancements, isIosNonStandalone } from '../lib/ios';
  import { store } from '../lib/store.svelte';
  import Icon from './Icon.svelte';
  import LoadingSpinner from './LoadingSpinner.svelte';
  import ProgressBar from './ProgressBar.svelte';

  let {
    open = $bindable(false),
  }: {
    open: boolean;
  } = $props();

  let dialogEl: HTMLDialogElement | undefined = $state();
  let passkeys = $state<PasskeySummary[]>([]);
  let passkeyLabel = $state('');
  let passkeySupported = $state(false);
  let passkeysLoading = $state(false);
  let showPasskeySkeleton = $state(false);
  let registeringPasskey = $state(false);
  let revokingId = $state<string | null>(null);
  let confirmRevokeId = $state<string | null>(null);
  let exporting = $state(false);
  let importing = $state(false);
  let pendingImport = $state<{
    fileName: string;
    bundle: ExportBundle;
    containers: number;
    items: number;
    categories: number;
  } | null>(null);
  let manualSyncing = $state(false);
  let loggingOut = $state(false);
  let loggingOutAll = $state(false);
  let confirmLogoutMode = $state<'single' | 'all' | null>(null);
  let statusMsg = $state('');
  let statusIsError = $state(false);
  let backupStatusMsg = $state('');
  let backupStatusIsError = $state(false);

  let passkeySkTimer: ReturnType<typeof setTimeout> | null = null;
  const showIosTip = isIosNonStandalone();

  function formatLastSync(timestamp: number): string {
    if (!timestamp) return 'Sin sincronizar todavía';
    const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (diffSec < 45) return 'hace un momento';
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `hace ${mins} min`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `hace ${hours} h`;
    return new Date(timestamp).toLocaleDateString('es', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  async function refreshSecurity() {
    passkeysLoading = true;
    showPasskeySkeleton = false;
    if (passkeySkTimer) clearTimeout(passkeySkTimer);
    passkeySkTimer = setTimeout(() => {
      if (passkeysLoading && passkeys.length === 0) {
        showPasskeySkeleton = true;
      }
    }, 150);

    try {
      const support = await getPasskeySupport();
      passkeySupported =
        support.supported && (support.platformAuthenticator || support.conditionalGet);
      if (store.authStatus?.authenticated) {
        const [list, nextAuth] = await Promise.all([
          fetchPasskeys(),
          getAuthStatus().catch(() => store.authStatus),
          store.refreshMediaStatus(),
        ]);
        passkeys = list;
        if (nextAuth) {
          store.authStatus = nextAuth;
        }
      }
    } finally {
      if (passkeySkTimer) {
        clearTimeout(passkeySkTimer);
        passkeySkTimer = null;
      }
      passkeysLoading = false;
      showPasskeySkeleton = false;
    }
  }

  $effect(() => {
    if (!dialogEl) return;
    if (open && !dialogEl.open) {
      statusMsg = '';
      statusIsError = false;
      backupStatusMsg = '';
      backupStatusIsError = false;
      pendingImport = null;
      confirmRevokeId = null;
      confirmLogoutMode = null;
      dialogEl.showModal();
      void refreshSecurity();
    } else if (!open && dialogEl.open) {
      void closeDialogAnimated(dialogEl);
    }
  });

  async function handleRegisterPasskey() {
    if (registeringPasskey) return;
    registeringPasskey = true;
    statusMsg = '';
    statusIsError = false;
    const label =
      passkeyLabel.trim() || (navigator.userAgent.includes('iPhone') ? 'Mi iPhone' : 'Mi PC');
    const res = await registerPasskeyNative(label, false);
    registeringPasskey = false;
    if (res.ok) {
      passkeyLabel = '';
      statusMsg = 'Passkey registrada. Ya puedes entrar con Face ID o Windows Hello.';
      statusIsError = false;
      passkeys = await fetchPasskeys();
    } else {
      statusMsg = res.error ?? 'No se pudo registrar la Passkey.';
      statusIsError = true;
    }
  }

  async function handleDeletePasskey(id: string) {
    if (revokingId) return;
    revokingId = id;
    confirmRevokeId = null;
    statusMsg = '';
    statusIsError = false;
    try {
      const res = await removePasskey(id);
      if (!res.ok) {
        statusIsError = true;
        statusMsg =
          res.error === 'LAST_AUTH_METHOD'
            ? 'No puedes revocar tu única Passkey mientras la clave maestra esté desactivada.'
            : 'No se pudo revocar la Passkey.';
      }
      passkeys = await fetchPasskeys();
    } finally {
      revokingId = null;
    }
  }

  async function handleExport() {
    if (exporting) return;
    exporting = true;
    backupStatusMsg = '';
    backupStatusIsError = false;
    try {
      await store.downloadExportJson();
    } finally {
      exporting = false;
    }
  }

  async function handleImportFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || importing) return;
    backupStatusMsg = '';
    backupStatusIsError = false;
    pendingImport = null;
    try {
      const bundle = await store.parseBackupJsonFile(file);
      pendingImport = {
        fileName: file.name,
        bundle,
        containers: bundle.containers.length,
        items: bundle.items.length,
        categories: Array.isArray(bundle.categories) ? bundle.categories.length : 0,
      };
    } catch (err) {
      backupStatusMsg =
        err instanceof Error ? err.message : 'No se pudo leer el archivo de respaldo JSON.';
      backupStatusIsError = true;
    } finally {
      input.value = '';
    }
  }

  async function confirmImportBackup() {
    if (!pendingImport || importing) return;
    importing = true;
    backupStatusMsg = '';
    backupStatusIsError = false;
    try {
      await store.importParsedBundle(pendingImport.bundle);
      pendingImport = null;
      open = false;
    } catch (err) {
      backupStatusMsg =
        err instanceof Error ? err.message : 'No se pudo importar el respaldo JSON.';
      backupStatusIsError = true;
    } finally {
      importing = false;
    }
  }

  async function handleManualSync() {
    if (manualSyncing) return;
    manualSyncing = true;
    backupStatusMsg = '';
    backupStatusIsError = false;
    try {
      await store.syncNow(true);
      if (store.syncState === 'idle') {
        store.notify('Inventario sincronizado.', 'success');
      } else {
        backupStatusMsg = store.lastSyncError || 'No se pudo sincronizar en este momento.';
        backupStatusIsError = true;
      }
    } finally {
      manualSyncing = false;
    }
  }

  function requestLogout(mode: 'single' | 'all') {
    if (loggingOut || loggingOutAll) return;
    if (mode === 'all' || store.pendingOps.length > 0) {
      confirmLogoutMode = mode;
      return;
    }
    void executeLogout('single');
  }

  async function executeLogout(mode: 'single' | 'all') {
    if (loggingOut || loggingOutAll) return;
    confirmLogoutMode = null;
    if (mode === 'all') {
      loggingOutAll = true;
      try {
        await store.logoutAll();
        open = false;
      } finally {
        loggingOutAll = false;
      }
    } else {
      loggingOut = true;
      try {
        await store.logout();
        open = false;
      } finally {
        loggingOut = false;
      }
    }
  }
</script>

<dialog
  bind:this={dialogEl}
  class="fg-dialog"
  aria-labelledby="settings-title"
  use:dialogEnhancements
  onclose={() => (open = false)}
  {...{ closedby: 'any' } as Record<string, string>}
>
  <div class="dialog-inner">
    <header class="dialog-header">
      <h2 id="settings-title">Ajustes y respaldo</h2>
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
      {#if showIosTip}
        <div class="ios-tip">
          En Safari de iPhone, abre <strong>Compartir</strong> y elige
          <strong>Agregar a inicio</strong> para usar Findgel a pantalla completa y evitar que Safari
          limpie la caché tras 7 días sin uso.
        </div>
      {/if}

      <section class="card-section">
        <h3>Atajos de teclado</h3>
        <ul class="shortcut-list">
          <li><span>Enfocar buscador</span><kbd>Ctrl K</kbd></li>
          <li><span>Guardar nuevo objeto</span><kbd>N</kbd></li>
          <li><span>Limpiar búsqueda o cerrar ventana</span><kbd>Esc</kbd></li>
        </ul>
      </section>

      <section class="card-section">
        <h3>Passkeys (Face ID / Windows Hello)</h3>
        <div class="row-inline">
          <label for="passkey-device-name" class="sr-only">Nombre del dispositivo</label>
          <input
            id="passkey-device-name"
            class="input"
            type="text"
            bind:value={passkeyLabel}
            placeholder="Nombre del dispositivo"
            disabled={registeringPasskey}
          />
          <button
            type="button"
            class="btn btn-soft"
            disabled={registeringPasskey || !passkeySupported}
            onclick={() => void handleRegisterPasskey()}
          >
            {#if registeringPasskey}
              <LoadingSpinner size={14} label="Registrando Passkey" />
              <span>Registrando...</span>
            {:else}
              <Icon name="key-round" size={14} />
              <span>Agregar</span>
            {/if}
          </button>
        </div>

        {#if !passkeySupported && !passkeysLoading}
          <p class="muted small-note">
            Las Passkeys requieren HTTPS o localhost en un navegador compatible.
          </p>
        {/if}

        {#if statusMsg}
          <p
            class="status-msg"
            class:error={statusIsError}
            role={statusIsError ? 'alert' : 'status'}
          >
            {#if statusIsError}
              <Icon name="circle-alert" size={14} />
            {:else}
              <Icon name="check" size={14} />
            {/if}
            <span>{statusMsg}</span>
          </p>
        {/if}

        {#if showPasskeySkeleton}
          <div class="pk-skeleton" aria-hidden="true">
            <span class="fg-skeleton pk-sk-line"></span>
          </div>
        {:else if passkeys.length > 0}
          <ul class="passkey-list">
            {#each passkeys as pk (pk.id)}
              <li>
                <div>
                  <strong>{pk.name}</strong>
                  <small class="muted">
                    {pk.backedUp ? 'Sincronizada' : 'Este dispositivo'}
                  </small>
                </div>
                {#if confirmRevokeId === pk.id}
                  <div class="pk-confirm">
                    <button
                      type="button"
                      class="btn btn-xs"
                      onclick={() => (confirmRevokeId = null)}
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      class="btn btn-danger-solid btn-xs"
                      disabled={revokingId !== null}
                      onclick={() => void handleDeletePasskey(pk.id)}
                    >
                      Confirmar
                    </button>
                  </div>
                {:else}
                  <button
                    type="button"
                    class="btn btn-danger btn-xs"
                    disabled={revokingId !== null}
                    onclick={() => (confirmRevokeId = pk.id)}
                  >
                    {#if revokingId === pk.id}
                      <LoadingSpinner size={12} label="Revocando Passkey" />
                      <span>Revocando...</span>
                    {:else}
                      <Icon name="trash-2" size={13} />
                      <span>Revocar</span>
                    {/if}
                  </button>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </section>

      <section class="card-section">
        <h3>Fotos privadas (Cloudflare KV)</h3>
        {#if store.mediaEnabled}
          <p class="media-status ok">
            <Icon name="check" size={14} />
            <span>
              Activo en tu cuenta de Cloudflare con compresión, carga diferida y caché offline.
            </span>
          </p>
        {:else}
          <p class="muted small-note">
            Inactivo. Vincula <code>MEDIA_KV</code> en <code>wrangler.jsonc</code> para guardar fotos
            privadas a $0.
          </p>
        {/if}
      </section>

      <section class="card-section">
        <div class="section-head">
          <h3>Respaldo y sincronización</h3>
          <span class="muted small-note tabular">
            Última sync: {formatLastSync(store.lastSyncAt)}
          </span>
        </div>
        <div class="row-inline">
          <button
            type="button"
            class="btn"
            disabled={exporting || importing}
            onclick={() => void handleExport()}
          >
            {#if exporting}
              <LoadingSpinner size={14} tone="muted" label="Exportando respaldo" />
              <span>Exportando...</span>
            {:else}
              <Icon name="download" size={14} />
              <span>Exportar JSON</span>
            {/if}
          </button>

          <label class="btn" class:disabled-label={importing || exporting}>
            {#if pendingImport}
              <div class="inline-confirm" role="region" aria-label="Confirmar importación">
                <p class="confirm-text">
                  <strong>{pendingImport.fileName}</strong> contiene
                  <strong>{pendingImport.containers}</strong> ubicaciones,
                  <strong>{pendingImport.items}</strong> objetos{#if pendingImport.categories > 0}
                    {' '}y <strong>{pendingImport.categories}</strong> categorías{/if}. Se
                  fusionarán con tu inventario actual.
                </p>
                <div class="row-inline">
                  <button
                    type="button"
                    class="btn"
                    disabled={importing}
                    onclick={() => (pendingImport = null)}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    class="btn btn-primary"
                    disabled={importing}
                    onclick={() => void confirmImportBackup()}
                  >
                    <Icon name="upload" size={14} />
                    <span>Confirmar importación</span>
                  </button>
                </div>
              </div>
            {/if}

            {#if backupStatusMsg}
              <p
                class="status-msg"
                class:error={backupStatusIsError}
                role={backupStatusIsError ? 'alert' : 'status'}
              >
                {#if backupStatusIsError}
                  <Icon name="circle-alert" size={14} />
                {:else}
                  <Icon name="check" size={14} />
                {/if}
                <span>{backupStatusMsg}</span>
              </p>
            {/if}

            {#if importing}
              <LoadingSpinner size={14} tone="muted" label="Importando respaldo" />
              <span>Importando...</span>
            {:else}
              <Icon name="upload" size={14} />
              <span>Importar JSON</span>
            {/if}
            <input
              type="file"
              accept="application/json"
              class="sr-only"
              disabled={importing || exporting}
              onchange={(e) => void handleImportFile(e)}
            />
          </label>

          <button
            type="button"
            class="btn btn-soft"
            disabled={manualSyncing || importing}
            onclick={() => void handleManualSync()}
          >
            {#if manualSyncing}
              <LoadingSpinner size={14} tone="muted" label="Sincronizando inventario" />
              <span>Sincronizando...</span>
            {:else}
              <Icon name="refresh-cw" size={14} />
              <span>Sincronizar</span>
            {/if}
          </button>
        </div>

        {#if pendingImport}
          <div class="inline-confirm" role="region" aria-label="Confirmar importación">
            <p class="confirm-text">
              <strong>{pendingImport.fileName}</strong> contiene
              <strong>{pendingImport.containers}</strong> ubicaciones,
              <strong>{pendingImport.items}</strong> objetos{#if pendingImport.categories > 0}
                {' '}y <strong>{pendingImport.categories}</strong> categorías{/if}. Se fusionarán
              con tu inventario actual.
            </p>
            <div class="row-inline">
              <button
                type="button"
                class="btn"
                disabled={importing}
                onclick={() => (pendingImport = null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                class="btn btn-primary"
                disabled={importing}
                onclick={() => void confirmImportBackup()}
              >
                <Icon name="upload" size={14} />
                <span>Confirmar importación</span>
              </button>
            </div>
          </div>
        {/if}

        {#if backupStatusMsg}
          <p
            class="status-msg"
            class:error={backupStatusIsError}
            role={backupStatusIsError ? 'alert' : 'status'}
          >
            {#if backupStatusIsError}
              <Icon name="circle-alert" size={14} />
            {:else}
              <Icon name="check" size={14} />
            {/if}
            <span>{backupStatusMsg}</span>
          </p>
        {/if}

        {#if importing}
          <div class="import-progress" role="status" aria-live="polite">
            <span class="muted small-note">
              Importando respaldo y actualizando tu inventario...
            </span>
            <ProgressBar label="Importando respaldo JSON" />
          </div>
        {/if}
      </section>

      {#if store.authStatus?.authRequired}
        <section class="card-section logout-section">
          <div class="section-head">
            <h3>Sesiones</h3>
            {#if typeof store.authStatus.activeSessions === 'number'}
              <span class="muted small-note tabular">
                {store.authStatus.activeSessions === 1
                  ? '1 sesión activa'
                  : `${store.authStatus.activeSessions} sesiones activas`}
              </span>
            {/if}
          </div>
          {#if confirmLogoutMode}
            <div class="inline-confirm danger-confirm" role="alert">
              <p class="confirm-text">
                {#if store.pendingOps.length > 0}
                  Tienes <strong>{store.pendingOps.length}</strong>
                  {store.pendingOps.length === 1 ? 'cambio pendiente' : 'cambios pendientes'} sin sincronizar.
                  Si sales ahora se perderán en este dispositivo.
                {:else}
                  Se cerrará la sesión en todos tus dispositivos conectados y deberás volver a
                  entrar.
                {/if}
              </p>
              <div class="row-inline">
                <button type="button" class="btn" onclick={() => (confirmLogoutMode = null)}>
                  Cancelar
                </button>
                {#if store.pendingOps.length > 0}
                  <button
                    type="button"
                    class="btn btn-soft"
                    disabled={manualSyncing}
                    onclick={() => void handleManualSync()}
                  >
                    <Icon name="refresh-cw" size={14} />
                    <span>Sincronizar primero</span>
                  </button>
                {/if}
                <button
                  type="button"
                  class="btn btn-danger-solid"
                  disabled={loggingOut || loggingOutAll}
                  onclick={() => confirmLogoutMode && void executeLogout(confirmLogoutMode)}
                >
                  <Icon name="log-out" size={14} />
                  <span>
                    {confirmLogoutMode === 'all' ? 'Sí, cerrar en todos' : 'Salir y descartar'}
                  </span>
                </button>
              </div>
            </div>
          {:else}
            <div class="row-inline">
              <button
                type="button"
                class="btn logout-btn"
                disabled={loggingOut || loggingOutAll}
                onclick={() => requestLogout('single')}
              >
                {#if loggingOut}
                  <LoadingSpinner size={14} tone="muted" label="Cerrando sesión" />
                  <span>Cerrando sesión...</span>
                {:else}
                  <Icon name="log-out" size={14} />
                  <span>Cerrar sesión</span>
                {/if}
              </button>

              <button
                type="button"
                class="btn btn-danger logout-btn"
                disabled={loggingOut || loggingOutAll}
                onclick={() => requestLogout('all')}
              >
                {#if loggingOutAll}
                  <LoadingSpinner size={14} label="Revocando sesiones" />
                  <span>Revocando...</span>
                {:else}
                  <Icon name="shield-off" size={14} />
                  <span>Cerrar en todos</span>
                {/if}
              </button>
            </div>
          {/if}
        </section>
      {/if}
    </div>

    <footer class="dialog-footer">
      <button
        type="button"
        class="btn btn-primary"
        onclick={() => dialogEl && void closeDialogAnimated(dialogEl)}
      >
        <Icon name="check" size={15} />
        <span>Listo</span>
      </button>
    </footer>
  </div>
</dialog>

<style>
  .ios-tip {
    padding: 10px 12px;
    border-radius: var(--radius-sm);
    background: var(--accent-soft);
    border: 1px solid color-mix(in srgb, var(--accent) 32%, transparent);
    font-size: 0.85rem;
  }

  .card-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--border);
  }

  .card-section:last-child {
    border-bottom: none;
    padding-bottom: 0;
  }

  .card-section h3 {
    margin: 0;
    font-size: 0.9rem;
    font-weight: 600;
  }

  .section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
  }

  .tabular {
    font-variant-numeric: tabular-nums;
  }

  .shortcut-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 0.86rem;
  }

  .shortcut-list li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: var(--muted);
  }

  .shortcut-list kbd {
    padding: 2px 6px;
    border-radius: 5px;
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-mono);
    font-size: 0.76rem;
  }

  .row-inline {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }

  .row-inline .input {
    flex: 1;
    min-width: 160px;
  }

  .disabled-label {
    opacity: 0.52;
    pointer-events: none;
  }

  .small-note {
    margin: 0;
    font-size: 0.8rem;
  }

  .small-note code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }

  .media-status {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    margin: 0;
    font-size: 0.84rem;
    font-weight: 500;
    line-height: 1.4;
  }

  .media-status :global(svg) {
    margin-top: 3px;
  }

  .media-status.ok {
    color: var(--success);
  }

  .status-msg {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: 0.84rem;
    color: var(--accent);
  }

  .status-msg.error {
    color: var(--danger);
  }

  .pk-skeleton {
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
  }

  .pk-sk-line {
    width: 62%;
    height: 18px;
  }

  .passkey-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .passkey-list li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    background: var(--bg);
    border: 1px solid var(--border);
  }

  .passkey-list li div {
    display: flex;
    flex-direction: column;
  }

  .pk-confirm {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .inline-confirm {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--bg);
  }

  .inline-confirm.danger-confirm {
    border-color: color-mix(in srgb, var(--danger) 40%, var(--border));
    background: color-mix(in srgb, var(--danger) 6%, var(--bg));
  }

  .confirm-text {
    margin: 0;
    font-size: 0.84rem;
    line-height: 1.4;
    color: var(--text);
  }

  .btn-xs {
    min-height: 28px;
    padding: 2px 8px;
    font-size: 0.8rem;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .btn-xs {
      min-height: 44px;
      padding: 6px 12px;
      font-size: 0.84rem;
    }
  }

  .import-progress {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 2px;
  }

  @media (min-width: 520px) {
    .logout-btn {
      align-self: flex-start;
    }
  }
</style>
