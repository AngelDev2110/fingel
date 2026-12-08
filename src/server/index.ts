import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { Hono } from 'hono';
import type { ExportBundle, MediaScope, MediaVariant, SyncOp } from '../shared/types';
import {
  checkUnlockRateLimit,
  clearUnlockRateLimit,
  completePasskeyLogin,
  completePasskeyRegistration,
  countPasskeys,
  createPasskeyLoginOptions,
  createPasskeyRegistrationOptions,
  deletePasskey,
  getAuthStatus,
  isHttpsRequest,
  isLocalDevRequest,
  isRequestAuthenticated,
  isTrustedSameOriginRequest,
  issueSessionCookie,
  listPasskeys,
  logSecurityEvent,
  recordUnlockFailure,
  revokeAllSessions,
  revokeCurrentSession,
  verifySecretConstantTime,
} from './auth';
import {
  applyOpsBatch,
  exportAll,
  getSyncDelta,
  importBundle,
  MAX_IMPORT_RECORDS,
  MAX_OPS_BATCH,
  searchItemsFts,
} from './db';
import type { Bindings } from './env';
import { createMediaAdapter } from './media';

const MAX_AUTH_BODY_BYTES = 64 * 1024; // 64 KB
const MAX_OPS_BODY_BYTES = 1024 * 1024; // 1 MB
const MAX_IMPORT_BODY_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_MEDIA_UPLOAD_BODY_BYTES = 3 * 1024 * 1024; // 3 MB

const SPA_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

const app = new Hono<{ Bindings: Bindings }>();

function exceedsContentLength(contentLengthHeader: string | undefined, maxBytes: number): boolean {
  if (!contentLengthHeader) return false;
  const parsed = Number.parseInt(contentLengthHeader, 10);
  return Number.isFinite(parsed) && parsed > maxBytes;
}

async function readBoundedJson<T>(
  req: Request,
  maxBytes: number,
): Promise<{ ok: true; data: T } | { ok: false; status: 400 | 413; error: string }> {
  if (exceedsContentLength(req.headers.get('content-length') ?? undefined, maxBytes)) {
    return { ok: false, status: 413, error: 'PAYLOAD_TOO_LARGE' };
  }

  let text: string;
  try {
    text = await req.text();
  } catch {
    return { ok: false, status: 400, error: 'INVALID_JSON' };
  }

  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    return { ok: false, status: 413, error: 'PAYLOAD_TOO_LARGE' };
  }

  if (!text.trim()) {
    return { ok: true, data: {} as T };
  }

  try {
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return { ok: false, status: 400, error: 'INVALID_JSON' };
  }
}

// Global error boundary: never leak stack traces or internal SQLite details
app.onError((err, c) => {
  logSecurityEvent('unhandled_worker_error', {
    path: new URL(c.req.url).pathname,
    method: c.req.method,
    errorName: err instanceof Error ? err.name : 'Error',
  });
  return c.json({ error: 'INTERNAL_ERROR' }, 500);
});

// Baseline security headers for all API responses
app.use('/api/*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Cross-Origin-Resource-Policy', 'same-origin');
  if (!c.res.headers.has('Referrer-Policy')) {
    c.header('Referrer-Policy', 'same-origin');
  }
  if (!c.res.headers.has('Content-Security-Policy')) {
    c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  }
  if (!c.res.headers.has('Cache-Control')) {
    c.header('Cache-Control', 'no-store');
  }
  if (isHttpsRequest(c)) {
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
});

// Strict same-origin CSRF & Content-Type protection on all state-changing API routes
app.use('/api/*', async (c, next) => {
  const method = c.req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    await next();
    return;
  }

  if (!isTrustedSameOriginRequest(c)) {
    logSecurityEvent('csrf_origin_rejected', {
      path: new URL(c.req.url).pathname,
      method,
    });
    return c.json({ error: 'FORBIDDEN_ORIGIN' }, 403);
  }

  const pathname = new URL(c.req.url).pathname;
  const contentType = (c.req.header('content-type') ?? '').toLowerCase();
  if (pathname === '/api/media/upload') {
    if (!contentType.startsWith('multipart/form-data')) {
      return c.json({ error: 'UNSUPPORTED_MEDIA_TYPE' }, 415);
    }
  } else if (method !== 'DELETE') {
    if (!contentType.startsWith('application/json')) {
      return c.json({ error: 'UNSUPPORTED_MEDIA_TYPE' }, 415);
    }
  }

  await next();
});

app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    app: c.env.APP_NAME || 'Findgel',
    time: Date.now(),
  });
});

// ---- Auth endpoints ----
app.get('/api/auth/status', async (c) => {
  return c.json(await getAuthStatus(c));
});

app.post('/api/auth/unlock', async (c) => {
  const expected = c.env.OWNER_SECRET?.trim() ?? '';
  if (!expected) {
    const passkeyCount = await countPasskeys(c.env.DB);
    if (isLocalDevRequest(c) && passkeyCount === 0) {
      await issueSessionCookie(c, 'Desarrollo local');
      return c.json({ ok: true });
    }
    if (passkeyCount > 0) {
      return c.json({ ok: false, error: 'SECRET_LOGIN_DISABLED' }, 403);
    }
    return c.json({ ok: false, error: 'OWNER_SECRET_NOT_CONFIGURED' }, 503);
  }

  const rateLimit = await checkUnlockRateLimit(c);
  if (!rateLimit.allowed) {
    logSecurityEvent('unlock_rate_limited', { retryAfterSec: rateLimit.retryAfterSec });
    c.header('Retry-After', String(rateLimit.retryAfterSec));
    return c.json(
      { ok: false, error: 'TOO_MANY_ATTEMPTS', retryAfterSec: rateLimit.retryAfterSec },
      429,
    );
  }

  const parsed = await readBoundedJson<{ secret?: unknown }>(c.req.raw, MAX_AUTH_BODY_BYTES);
  if (!parsed.ok) {
    return c.json({ ok: false, error: parsed.error }, parsed.status);
  }

  const candidate = typeof parsed.data?.secret === 'string' ? parsed.data.secret : '';
  if (!candidate || candidate.length > 512) {
    const afterFailure = await recordUnlockFailure(c);
    logSecurityEvent('unlock_failed', { reason: 'INVALID_SECRET_FORMAT' });
    if (!afterFailure.allowed) {
      c.header('Retry-After', String(afterFailure.retryAfterSec));
      return c.json(
        { ok: false, error: 'TOO_MANY_ATTEMPTS', retryAfterSec: afterFailure.retryAfterSec },
        429,
      );
    }
    return c.json({ ok: false, error: 'INVALID_SECRET' }, 401);
  }

  const valid = await verifySecretConstantTime(candidate, expected);
  if (!valid) {
    const afterFailure = await recordUnlockFailure(c);
    logSecurityEvent('unlock_failed', { locked: !afterFailure.allowed });
    if (!afterFailure.allowed) {
      c.header('Retry-After', String(afterFailure.retryAfterSec));
      return c.json(
        { ok: false, error: 'TOO_MANY_ATTEMPTS', retryAfterSec: afterFailure.retryAfterSec },
        429,
      );
    }
    return c.json({ ok: false, error: 'INVALID_SECRET' }, 401);
  }

  await clearUnlockRateLimit(c);
  await issueSessionCookie(c, 'Clave maestra');
  logSecurityEvent('unlock_success');
  return c.json({ ok: true });
});

app.post('/api/auth/logout', async (c) => {
  await revokeCurrentSession(c);
  return c.json({ ok: true });
});

app.post('/api/auth/passkey/login/options', async (c) => {
  const options = await createPasskeyLoginOptions(c);
  return c.json(options);
});

app.post('/api/auth/passkey/login/verify', async (c) => {
  const parsed = await readBoundedJson<AuthenticationResponseJSON>(c.req.raw, MAX_AUTH_BODY_BYTES);
  if (!parsed.ok) {
    return c.json({ ok: false, error: parsed.error }, parsed.status);
  }
  const result = await completePasskeyLogin(c, parsed.data);
  if (!result.ok) {
    return c.json({ ok: false, error: result.error }, result.status);
  }
  return c.json({ ok: true });
});

// ---- Protected endpoints ----
app.use('/api/auth/logout-all', async (c, next) => {
  if (!(await isRequestAuthenticated(c))) return c.json({ error: 'UNAUTHORIZED' }, 401);
  await next();
});
app.use('/api/sync', async (c, next) => {
  if (!(await isRequestAuthenticated(c))) return c.json({ error: 'UNAUTHORIZED' }, 401);
  await next();
});
app.use('/api/ops', async (c, next) => {
  if (!(await isRequestAuthenticated(c))) return c.json({ error: 'UNAUTHORIZED' }, 401);
  await next();
});
app.use('/api/search', async (c, next) => {
  if (!(await isRequestAuthenticated(c))) return c.json({ error: 'UNAUTHORIZED' }, 401);
  await next();
});
app.use('/api/export', async (c, next) => {
  if (!(await isRequestAuthenticated(c))) return c.json({ error: 'UNAUTHORIZED' }, 401);
  await next();
});
app.use('/api/import', async (c, next) => {
  if (!(await isRequestAuthenticated(c))) return c.json({ error: 'UNAUTHORIZED' }, 401);
  await next();
});
app.use('/api/media/*', async (c, next) => {
  if (!(await isRequestAuthenticated(c))) return c.json({ error: 'UNAUTHORIZED' }, 401);
  await next();
});
app.use('/api/auth/passkey/register/*', async (c, next) => {
  if (!(await isRequestAuthenticated(c))) return c.json({ error: 'UNAUTHORIZED' }, 401);
  await next();
});
app.use('/api/auth/passkeys*', async (c, next) => {
  if (!(await isRequestAuthenticated(c))) return c.json({ error: 'UNAUTHORIZED' }, 401);
  await next();
});

app.post('/api/auth/logout-all', async (c) => {
  const revoked = await revokeAllSessions(c);
  logSecurityEvent('sessions_revoked_all', { revoked });
  return c.json({ ok: true, revoked });
});

app.post('/api/auth/passkey/register/options', async (c) => {
  const parsed = await readBoundedJson<{ promotion?: boolean }>(c.req.raw, MAX_AUTH_BODY_BYTES);
  const promotion = parsed.ok ? Boolean(parsed.data?.promotion) : false;
  const options = await createPasskeyRegistrationOptions(c, promotion);
  return c.json(options);
});

app.post('/api/auth/passkey/register/verify', async (c) => {
  const parsed = await readBoundedJson<{ credential?: RegistrationResponseJSON; name?: string }>(
    c.req.raw,
    MAX_AUTH_BODY_BYTES,
  );
  if (!parsed.ok || !parsed.data?.credential) {
    return c.json(
      { ok: false, error: parsed.ok ? 'INVALID_CREDENTIAL_PAYLOAD' : parsed.error },
      400,
    );
  }
  const result = await completePasskeyRegistration(c, parsed.data.credential, parsed.data.name);
  if (!result.ok) {
    return c.json({ ok: false, error: result.error }, result.status);
  }
  return c.json({ ok: true, credentialId: result.credentialId });
});

app.get('/api/auth/passkeys', async (c) => {
  return c.json({ passkeys: await listPasskeys(c.env.DB) });
});

app.delete('/api/auth/passkeys/:id', async (c) => {
  const result = await deletePasskey(c, c.req.param('id'));
  return c.json(result.ok ? { ok: true } : { ok: false, error: result.error }, result.status);
});

// ---- Core Inventory Delta-Sync & Ops ----
app.get('/api/sync', async (c) => {
  const sinceRaw = c.req.query('since');
  const since = sinceRaw ? Number.parseInt(sinceRaw, 10) : 0;
  const data = await getSyncDelta(c.env.DB, Number.isFinite(since) ? since : 0);
  return c.json(data);
});

app.post('/api/ops', async (c) => {
  const parsed = await readBoundedJson<{ ops?: SyncOp[] }>(c.req.raw, MAX_OPS_BODY_BYTES);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, parsed.status);
  }
  if (!Array.isArray(parsed.data?.ops)) {
    return c.json({ error: 'INVALID_OPS_ARRAY' }, 400);
  }
  if (parsed.data.ops.length > MAX_OPS_BATCH) {
    return c.json({ error: 'OPS_BATCH_TOO_LARGE' }, 400);
  }
  const result = await applyOpsBatch(c.env.DB, parsed.data.ops);
  return c.json(result);
});

app.get('/api/search', async (c) => {
  const q = (c.req.query('q') ?? '').slice(0, 200);
  const items = await searchItemsFts(c.env.DB, q);
  return c.json({ items });
});

app.get('/api/export', async (c) => {
  const bundle = await exportAll(c.env.DB);
  return c.json(bundle);
});

app.post('/api/import', async (c) => {
  const parsed = await readBoundedJson<ExportBundle>(c.req.raw, MAX_IMPORT_BODY_BYTES);
  if (!parsed.ok) {
    return c.json({ error: parsed.error }, parsed.status);
  }
  const body = parsed.data;
  if (
    !body ||
    body.version !== 1 ||
    !Array.isArray(body.containers) ||
    !Array.isArray(body.items)
  ) {
    return c.json({ error: 'INVALID_EXPORT_BUNDLE' }, 400);
  }
  const totalRecords =
    body.containers.length +
    body.items.length +
    (Array.isArray(body.categories) ? body.categories.length : 0);
  if (totalRecords > MAX_IMPORT_RECORDS) {
    return c.json({ error: 'IMPORT_TOO_LARGE' }, 413);
  }
  const stats = await importBundle(c.env.DB, body);
  logSecurityEvent('inventory_imported', {
    containersImported: stats.containersImported,
    itemsImported: stats.itemsImported,
  });
  return c.json({ ok: true, ...stats });
});

// ---- Private Media (Cloudflare Workers KV, authenticated only) ----
app.get('/api/media/status', (c) => {
  const adapter = createMediaAdapter(c.env);
  return c.json({ enabled: adapter.enabled, provider: adapter.provider });
});

app.post('/api/media/upload', async (c) => {
  const adapter = createMediaAdapter(c.env);
  if (!adapter.enabled) {
    return c.json({ error: 'MEDIA_STORAGE_NOT_CONFIGURED' }, 501);
  }

  if (exceedsContentLength(c.req.header('content-length'), MAX_MEDIA_UPLOAD_BODY_BYTES)) {
    return c.json({ error: 'IMAGE_TOO_LARGE' }, 413);
  }

  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    return c.json({ error: 'INVALID_MULTIPART_BODY' }, 400);
  }

  const fullEntry = form.get('full');
  if (!fullEntry || typeof fullEntry === 'string') {
    return c.json({ error: 'MISSING_IMAGE_FILE' }, 400);
  }

  if (fullEntry.size > MAX_MEDIA_UPLOAD_BODY_BYTES) {
    return c.json({ error: 'IMAGE_TOO_LARGE' }, 413);
  }

  const thumbEntry = form.get('thumb');
  const scopeRaw = form.get('scope');
  const scope: MediaScope = scopeRaw === 'containers' ? 'containers' : 'items';

  try {
    const [fullBytes, thumbBytes] = await Promise.all([
      fullEntry.arrayBuffer(),
      thumbEntry && typeof thumbEntry !== 'string'
        ? thumbEntry.arrayBuffer()
        : Promise.resolve(null),
    ]);

    const imageKey = await adapter.savePhoto({
      scope,
      full: { bytes: fullBytes, contentType: fullEntry.type },
      thumb:
        thumbBytes && thumbEntry && typeof thumbEntry !== 'string'
          ? { bytes: thumbBytes, contentType: thumbEntry.type }
          : null,
    });

    return c.json({ ok: true as const, imageKey }, 201);
  } catch (err) {
    const code = err instanceof Error ? err.message : 'UPLOAD_FAILED';
    if (code === 'UNSUPPORTED_IMAGE_TYPE' || code === 'IMAGE_TOO_LARGE') {
      return c.json({ error: code }, 400);
    }
    return c.json({ error: 'UPLOAD_FAILED' }, 500);
  }
});

app.get('/api/media/view', async (c) => {
  const adapter = createMediaAdapter(c.env);
  if (!adapter.enabled) {
    return c.json({ error: 'MEDIA_STORAGE_NOT_CONFIGURED' }, 501);
  }
  const key = c.req.query('key') ?? '';
  const variantRaw = c.req.query('variant');
  const variant: MediaVariant = variantRaw === 'full' ? 'full' : 'thumb';
  const photo = await adapter.getPhoto(key, variant);
  if (!photo) {
    return c.json({ error: 'MEDIA_NOT_FOUND' }, 404);
  }

  const headers: Record<string, string> = {
    'Content-Type': photo.contentType,
    'Cache-Control': 'private, max-age=31536000, immutable',
    'Content-Disposition': 'inline',
    'Content-Security-Policy': "default-src 'none'; sandbox; frame-ancestors 'none'",
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  };
  if (isHttpsRequest(c)) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }

  return new Response(photo.body, {
    status: 200,
    headers,
  });
});

app.post('/api/media/delete', async (c) => {
  const adapter = createMediaAdapter(c.env);
  if (!adapter.enabled) {
    return c.json({ ok: false, error: 'MEDIA_STORAGE_NOT_CONFIGURED' }, 501);
  }
  const parsed = await readBoundedJson<{ key?: string }>(c.req.raw, MAX_AUTH_BODY_BYTES);
  if (!parsed.ok) {
    return c.json({ ok: false, error: parsed.error }, parsed.status);
  }
  const deleted = await adapter.deleteByKey(parsed.data?.key ?? '');
  return c.json({ ok: deleted });
});

// Static assets fallback for single-Worker deployment (also attaches security headers in local dev)
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    const assetRes = await c.env.ASSETS.fetch(c.req.raw);
    const headers = new Headers(assetRes.headers);
    headers.set('X-Frame-Options', 'DENY');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'same-origin');
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set(
      'Permissions-Policy',
      'camera=(self), microphone=(), geolocation=(), payment=(), usb=()',
    );
    if (!headers.has('Content-Security-Policy')) {
      headers.set('Content-Security-Policy', SPA_CSP);
    }
    if (isHttpsRequest(c)) {
      headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    return new Response(assetRes.body, {
      status: assetRes.status,
      statusText: assetRes.statusText,
      headers,
    });
  }
  return c.text('Not Found', 404);
});

export default app;
