import type {
  AuthStatus,
  ExportBundle,
  MediaScope,
  MediaStatus,
  MediaUploadResponse,
  MediaVariant,
  OpsBatchResponse,
  PasskeySummary,
  SyncOp,
  SyncResponse,
} from '../../shared/types';
import { compressImageVariants } from './image-compress';
import { buildMediaViewPath, cacheUploadedMediaVariants, evictCachedMediaKey } from './media-cache';

async function fetchJson<T>(
  url: string,
  init?: RequestInit,
): Promise<{ status: number; ok: boolean; data: T }> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, ok: res.ok, data };
}

export async function getAuthStatus(): Promise<AuthStatus> {
  const { data, ok } = await fetchJson<AuthStatus>('/api/auth/status');
  if (!ok) {
    throw new Error('AUTH_STATUS_FAILED');
  }
  return data;
}

export interface UnlockResult {
  ok: boolean;
  error?: string;
  retryAfterSec?: number;
}

export async function unlockWithSecret(secret: string): Promise<UnlockResult> {
  const { ok, data } = await fetchJson<{ ok?: boolean; error?: string; retryAfterSec?: number }>(
    '/api/auth/unlock',
    {
      method: 'POST',
      body: JSON.stringify({ secret }),
    },
  );
  return {
    ok,
    error: data?.error,
    retryAfterSec: typeof data?.retryAfterSec === 'number' ? data.retryAfterSec : undefined,
  };
}

export async function logoutSession(): Promise<void> {
  await fetchJson('/api/auth/logout', { method: 'POST' });
}

export async function logoutAllSessions(): Promise<{ ok: boolean; revoked: number }> {
  const { ok, data } = await fetchJson<{ ok?: boolean; revoked?: number }>('/api/auth/logout-all', {
    method: 'POST',
  });
  return { ok, revoked: Number(data?.revoked ?? 0) };
}

export async function fetchSyncDelta(since: number): Promise<SyncResponse> {
  const { ok, status, data } = await fetchJson<SyncResponse>(
    `/api/sync?since=${encodeURIComponent(String(since))}`,
  );
  if (status === 401) throw new Error('UNAUTHORIZED');
  if (!ok) throw new Error('SYNC_FAILED');
  return data;
}

export async function pushOpsBatch(ops: SyncOp[]): Promise<OpsBatchResponse> {
  const { ok, status, data } = await fetchJson<OpsBatchResponse>('/api/ops', {
    method: 'POST',
    body: JSON.stringify({ ops }),
  });
  if (status === 401) throw new Error('UNAUTHORIZED');
  if (!ok) throw new Error('OPS_PUSH_FAILED');
  return data;
}

export async function fetchExportBundle(): Promise<ExportBundle> {
  const { ok, data } = await fetchJson<ExportBundle>('/api/export');
  if (!ok) throw new Error('EXPORT_FAILED');
  return data;
}

export async function uploadImportBundle(
  bundle: ExportBundle,
): Promise<{ containersImported: number; itemsImported: number }> {
  const { ok, data } = await fetchJson<{
    ok: boolean;
    containersImported: number;
    itemsImported: number;
  }>('/api/import', {
    method: 'POST',
    body: JSON.stringify(bundle),
  });
  if (!ok) throw new Error('IMPORT_FAILED');
  return data;
}

export async function fetchPasskeys(): Promise<PasskeySummary[]> {
  const { ok, data } = await fetchJson<{ passkeys: PasskeySummary[] }>('/api/auth/passkeys');
  if (!ok) return [];
  return data.passkeys ?? [];
}

export async function removePasskey(id: string): Promise<{ ok: boolean; error?: string }> {
  const { ok, data } = await fetchJson<{ ok?: boolean; error?: string }>(
    `/api/auth/passkeys/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
  );
  return { ok, error: data?.error };
}

// ---- Private Media (Cloudflare Workers KV same-origin authenticated upload & view) ----

export async function getMediaStatus(): Promise<MediaStatus> {
  const { ok, data } = await fetchJson<MediaStatus>('/api/media/status');
  if (!ok) {
    return { enabled: false, provider: null };
  }
  return {
    enabled: Boolean(data.enabled),
    provider: data.provider ?? null,
  };
}

export function getMediaUrl(
  imageKey: string | null | undefined,
  variant: MediaVariant = 'thumb',
): string | null {
  if (!imageKey || !imageKey.trim()) return null;
  return buildMediaViewPath(imageKey, variant);
}

export type PhotoUploadPhase = 'compressing' | 'uploading' | 'saving';

export interface PhotoUploadProgress {
  phase: PhotoUploadPhase;
  percent?: number;
  loaded?: number;
  total?: number;
}

export interface UploadedPhotoResult {
  imageKey: string;
  compressedBytes: number;
  originalBytes: number;
  previewBlob: Blob;
}

function createAbortError(): Error {
  try {
    return new DOMException('Subida cancelada', 'AbortError');
  } catch {
    const err = new Error('Subida cancelada');
    err.name = 'AbortError';
    return err;
  }
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

function postFormWithProgress(
  url: string,
  form: FormData,
  options: {
    onProgress?: (progress: PhotoUploadProgress) => void;
    signal?: AbortSignal;
  } = {},
): Promise<{ status: number; bodyText: string }> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(createAbortError());
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.withCredentials = true;

    const cleanup = () => {
      options.signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      xhr.abort();
      cleanup();
      reject(createAbortError());
    };

    options.signal?.addEventListener('abort', onAbort, { once: true });

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const percent = Math.min(99, Math.max(1, Math.round((event.loaded / event.total) * 100)));
        options.onProgress?.({
          phase: 'uploading',
          percent,
          loaded: event.loaded,
          total: event.total,
        });
      } else {
        options.onProgress?.({ phase: 'uploading' });
      }
    };

    xhr.upload.onload = () => {
      options.onProgress?.({ phase: 'saving', percent: 100 });
    };

    xhr.onload = () => {
      cleanup();
      resolve({ status: xhr.status, bodyText: xhr.responseText ?? '' });
    };

    xhr.onerror = () => {
      cleanup();
      reject(new Error('No se pudo conectar para subir la foto. Revisa tu conexión.'));
    };

    xhr.onabort = () => {
      cleanup();
      reject(createAbortError());
    };

    xhr.send(form);
  });
}

export async function uploadPrivatePhoto(
  file: File,
  scope: MediaScope,
  options: {
    onProgress?: (progress: PhotoUploadProgress) => void;
    signal?: AbortSignal;
  } = {},
): Promise<UploadedPhotoResult> {
  if (options.signal?.aborted) {
    throw createAbortError();
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Sin conexión: guarda el objeto ahora y agrega la foto cuando vuelva la red.');
  }

  options.onProgress?.({ phase: 'compressing' });
  const { full, thumb, originalBytes } = await compressImageVariants(file);
  if (options.signal?.aborted) {
    throw createAbortError();
  }

  const form = new FormData();
  form.append('scope', scope);
  form.append('full', full.blob, `full.${full.ext}`);
  form.append('thumb', thumb.blob, `thumb.${thumb.ext}`);

  options.onProgress?.({ phase: 'uploading', percent: 0 });
  const { status, bodyText } = await postFormWithProgress('/api/media/upload', form, options);

  if (status === 401) {
    throw new Error('Tu sesión expiró. Vuelve a iniciar sesión.');
  }
  if (status === 501) {
    throw new Error('El almacenamiento de fotos en Cloudflare KV no está activo.');
  }

  let payload: Partial<MediaUploadResponse> & { error?: string } = {};
  try {
    payload = JSON.parse(bodyText) as Partial<MediaUploadResponse> & { error?: string };
  } catch {
    payload = {};
  }

  if (
    status < 200 ||
    status >= 300 ||
    typeof payload.imageKey !== 'string' ||
    !payload.imageKey.trim()
  ) {
    if (payload.error === 'IMAGE_TOO_LARGE') {
      throw new Error('La foto comprimida supera el límite permitido (2 MB).');
    }
    throw new Error('No se pudo guardar la foto en Cloudflare. Intenta de nuevo.');
  }

  void cacheUploadedMediaVariants(payload.imageKey, {
    full: full.blob,
    thumb: thumb.blob,
  });

  return {
    imageKey: payload.imageKey,
    compressedBytes: full.compressedBytes + thumb.compressedBytes,
    originalBytes,
    previewBlob: full.blob,
  };
}

export async function deleteRemoteMedia(key: string): Promise<void> {
  if (!key || !key.trim()) return;
  void evictCachedMediaKey(key);
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  try {
    await fetchJson('/api/media/delete', {
      method: 'POST',
      body: JSON.stringify({ key }),
    });
  } catch {
    // Best-effort cleanup; never block inventory actions
  }
}

// ---- Native WebAuthn API (per Modern Web Guidance: no third-party client wrapper) ----

interface ClientCapabilities {
  conditionalGet?: boolean;
  passkeyPlatformAuthenticator?: boolean;
}

type PublicKeyCredentialStatic = typeof PublicKeyCredential & {
  getClientCapabilities?: () => Promise<ClientCapabilities>;
  parseCreationOptionsFromJSON?: (json: unknown) => PublicKeyCredentialCreationOptions;
  parseRequestOptionsFromJSON?: (json: unknown) => PublicKeyCredentialRequestOptions;
  signalUnknownCredential?: (opts: { rpId: string; credentialId: string }) => Promise<void>;
};

function getPkStatic(): PublicKeyCredentialStatic | null {
  if (typeof window === 'undefined' || typeof PublicKeyCredential === 'undefined') return null;
  return PublicKeyCredential as PublicKeyCredentialStatic;
}

let polyfillPromise: Promise<void> | null = null;

async function ensureWebAuthnPolyfills(): Promise<PublicKeyCredentialStatic | null> {
  const pk = getPkStatic();
  if (!pk) return null;
  if (
    typeof pk.getClientCapabilities === 'function' &&
    typeof pk.parseCreationOptionsFromJSON === 'function' &&
    typeof pk.parseRequestOptionsFromJSON === 'function'
  ) {
    return pk;
  }
  if (!polyfillPromise) {
    polyfillPromise = import('webauthn-polyfills').then(() => {}).catch(() => {});
  }
  await polyfillPromise;
  return getPkStatic();
}

export async function getPasskeySupport(): Promise<{
  supported: boolean;
  conditionalGet: boolean;
  platformAuthenticator: boolean;
}> {
  const pk = await ensureWebAuthnPolyfills();
  if (!pk || !navigator.credentials) {
    return { supported: false, conditionalGet: false, platformAuthenticator: false };
  }
  try {
    if (pk.getClientCapabilities) {
      const caps = await pk.getClientCapabilities();
      return {
        supported: true,
        conditionalGet: caps.conditionalGet === true,
        platformAuthenticator: caps.passkeyPlatformAuthenticator === true,
      };
    }
    const platform = await pk.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);
    return { supported: true, conditionalGet: false, platformAuthenticator: platform };
  } catch {
    return { supported: false, conditionalGet: false, platformAuthenticator: false };
  }
}

export async function registerPasskeyNative(
  name: string,
  promotion = false,
): Promise<{ ok: boolean; error?: string }> {
  const pk = await ensureWebAuthnPolyfills();
  if (!pk || !pk.parseCreationOptionsFromJSON) {
    return { ok: false, error: 'Tu navegador no soporta Passkeys.' };
  }

  const optRes = await fetchJson<Record<string, unknown>>('/api/auth/passkey/register/options', {
    method: 'POST',
    body: JSON.stringify({ promotion }),
  });
  if (!optRes.ok) {
    return { ok: false, error: 'No se pudieron obtener opciones de registro.' };
  }

  const publicKey = pk.parseCreationOptionsFromJSON(optRes.data);
  let credential: PublicKeyCredential | null = null;

  try {
    credential = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
  } catch (err) {
    const errName = err instanceof Error ? err.name : '';
    if (errName === 'InvalidStateError') {
      return { ok: false, error: 'Ya existe una Passkey registrada en este dispositivo.' };
    }
    if (errName === 'NotAllowedError' || errName === 'AbortError') {
      return { ok: false, error: 'Registro cancelado.' };
    }
    if (errName === 'SecurityError') {
      return { ok: false, error: 'Passkeys requieren HTTPS o localhost con RP ID válido.' };
    }
    return { ok: false, error: 'Error al crear la Passkey.' };
  }

  if (!credential) {
    return { ok: false, error: 'No se recibió credencial del autenticador.' };
  }

  const encoded = (credential as PublicKeyCredential & { toJSON: () => { id: string } }).toJSON();
  try {
    const verifyRes = await fetchJson<{ ok: boolean; error?: string }>(
      '/api/auth/passkey/register/verify',
      {
        method: 'POST',
        body: JSON.stringify({ credential: encoded, name }),
      },
    );
    if (!verifyRes.ok) {
      if (pk.signalUnknownCredential && publicKey.rp.id) {
        await pk
          .signalUnknownCredential({ rpId: publicKey.rp.id, credentialId: encoded.id })
          .catch(() => {});
      }
      return { ok: false, error: verifyRes.data.error || 'Error al verificar la Passkey.' };
    }
    return { ok: true };
  } catch {
    if (pk.signalUnknownCredential && publicKey.rp.id) {
      await pk
        .signalUnknownCredential({ rpId: publicKey.rp.id, credentialId: encoded.id })
        .catch(() => {});
    }
    return { ok: false, error: 'Error de red al verificar la Passkey.' };
  }
}

export async function loginWithPasskeyNative(
  options: {
    conditional?: boolean;
    signal?: AbortSignal;
  } = {},
): Promise<{ ok: boolean; cancelled?: boolean; error?: string }> {
  const pk = await ensureWebAuthnPolyfills();
  if (!pk || !pk.parseRequestOptionsFromJSON) {
    return { ok: false, error: 'Passkeys no soportadas en este navegador.' };
  }

  const optRes = await fetchJson<Record<string, unknown>>('/api/auth/passkey/login/options', {
    method: 'POST',
  });
  if (!optRes.ok) {
    return { ok: false, error: 'No se pudo iniciar la autenticación con Passkey.' };
  }

  const publicKey = pk.parseRequestOptionsFromJSON(optRes.data);
  let credential: PublicKeyCredential | null = null;

  try {
    credential = (await navigator.credentials.get({
      publicKey,
      signal: options.signal,
      ...(options.conditional
        ? { mediation: 'conditional' as CredentialMediationRequirement }
        : {}),
    })) as PublicKeyCredential | null;
  } catch (err) {
    const errName = err instanceof Error ? err.name : '';
    if (errName === 'NotAllowedError' || errName === 'AbortError') {
      return { ok: false, cancelled: true };
    }
    return { ok: false, error: 'No se pudo completar el acceso con Passkey.' };
  }

  if (!credential) {
    return { ok: false, cancelled: true };
  }

  const encoded = (credential as PublicKeyCredential & { toJSON: () => { id: string } }).toJSON();
  try {
    const verifyRes = await fetchJson<{ ok: boolean; error?: string }>(
      '/api/auth/passkey/login/verify',
      {
        method: 'POST',
        body: JSON.stringify(encoded),
      },
    );
    if (!verifyRes.ok) {
      // Trigger Signal API strictly on HTTP 404 (credential not found on server)
      if (verifyRes.status === 404 && pk.signalUnknownCredential && publicKey.rpId) {
        await pk
          .signalUnknownCredential({ rpId: publicKey.rpId, credentialId: encoded.id })
          .catch(() => {});
      }
      return {
        ok: false,
        error:
          verifyRes.status === 404
            ? 'Esta Passkey ya no existe en el servidor.'
            : 'Verificación de Passkey rechazada.',
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Error de conexión al verificar Passkey.' };
  }
}
