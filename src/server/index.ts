import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { Hono } from 'hono';
import type { ExportBundle, MediaScope, MediaVariant, SyncOp } from '../shared/types';
import {
  clearSessionCookie,
  completePasskeyLogin,
  completePasskeyRegistration,
  countPasskeys,
  createPasskeyLoginOptions,
  createPasskeyRegistrationOptions,
  deletePasskey,
  getAuthStatus,
  isLocalDevRequest,
  isRequestAuthenticated,
  issueSessionCookie,
  listPasskeys,
  verifySecretConstantTime,
} from './auth';
import { applyOpsBatch, exportAll, getSyncDelta, importBundle, searchItemsFts } from './db';
import type { Bindings } from './env';
import { createMediaAdapter } from './media';

const app = new Hono<{ Bindings: Bindings }>();

// Baseline security headers for API responses
app.use('/api/*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  if (!c.res.headers.has('Referrer-Policy')) {
    c.header('Referrer-Policy', 'same-origin');
  }
  if (!c.res.headers.has('Cache-Control')) {
    c.header('Cache-Control', 'no-store');
  }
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
      await issueSessionCookie(c);
      return c.json({ ok: true });
    }
    if (passkeyCount > 0) {
      return c.json({ ok: false, error: 'SECRET_LOGIN_DISABLED' }, 403);
    }
    return c.json({ ok: false, error: 'OWNER_SECRET_NOT_CONFIGURED' }, 503);
  }
  const body = await c.req.json<{ secret?: string }>().catch(() => ({ secret: '' }));
  const valid = await verifySecretConstantTime(body.secret ?? '', expected);
  if (!valid) {
    return c.json({ ok: false, error: 'INVALID_SECRET' }, 401);
  }
  await issueSessionCookie(c);
  return c.json({ ok: true });
});

app.post('/api/auth/logout', (c) => {
  clearSessionCookie(c);
  return c.json({ ok: true });
});

app.post('/api/auth/passkey/login/options', async (c) => {
  const options = await createPasskeyLoginOptions(c);
  return c.json(options);
});

app.post('/api/auth/passkey/login/verify', async (c) => {
  const body = await c.req.json<AuthenticationResponseJSON>();
  const result = await completePasskeyLogin(c, body);
  if (!result.ok) {
    return c.json({ ok: false, error: result.error }, result.status);
  }
  return c.json({ ok: true });
});

// ---- Protected endpoints ----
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

app.post('/api/auth/passkey/register/options', async (c) => {
  const body = await c.req.json<{ promotion?: boolean }>().catch(() => ({ promotion: false }));
  const options = await createPasskeyRegistrationOptions(c, Boolean(body.promotion));
  return c.json(options);
});

app.post('/api/auth/passkey/register/verify', async (c) => {
  const body = await c.req.json<{ credential: RegistrationResponseJSON; name?: string }>();
  const result = await completePasskeyRegistration(c, body.credential, body.name);
  if (!result.ok) {
    return c.json({ ok: false, error: result.error }, result.status);
  }
  return c.json({ ok: true, credentialId: result.credentialId });
});

app.get('/api/auth/passkeys', async (c) => {
  return c.json({ passkeys: await listPasskeys(c.env.DB) });
});

app.delete('/api/auth/passkeys/:id', async (c) => {
  const deleted = await deletePasskey(c.env.DB, c.req.param('id'));
  return c.json({ ok: deleted }, deleted ? 200 : 404);
});

// ---- Core Inventory Delta-Sync & Ops ----
app.get('/api/sync', async (c) => {
  const sinceRaw = c.req.query('since');
  const since = sinceRaw ? Number.parseInt(sinceRaw, 10) : 0;
  const data = await getSyncDelta(c.env.DB, Number.isFinite(since) ? since : 0);
  return c.json(data);
});

app.post('/api/ops', async (c) => {
  const body = await c.req.json<{ ops?: SyncOp[] }>().catch(() => ({ ops: [] }));
  if (!Array.isArray(body.ops)) {
    return c.json({ error: 'INVALID_OPS_ARRAY' }, 400);
  }
  const result = await applyOpsBatch(c.env.DB, body.ops);
  return c.json(result);
});

app.get('/api/search', async (c) => {
  const q = c.req.query('q') ?? '';
  const items = await searchItemsFts(c.env.DB, q);
  return c.json({ items });
});

app.get('/api/export', async (c) => {
  const bundle = await exportAll(c.env.DB);
  return c.json(bundle);
});

app.post('/api/import', async (c) => {
  const body = await c.req.json<ExportBundle>().catch(() => null);
  if (
    !body ||
    body.version !== 1 ||
    !Array.isArray(body.containers) ||
    !Array.isArray(body.items)
  ) {
    return c.json({ error: 'INVALID_EXPORT_BUNDLE' }, 400);
  }
  const stats = await importBundle(c.env.DB, body);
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

  return new Response(photo.body, {
    status: 200,
    headers: {
      'Content-Type': photo.contentType,
      'Cache-Control': 'private, max-age=31536000, immutable',
      'Content-Disposition': 'inline',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});

app.post('/api/media/delete', async (c) => {
  const adapter = createMediaAdapter(c.env);
  if (!adapter.enabled) {
    return c.json({ ok: false, error: 'MEDIA_STORAGE_NOT_CONFIGURED' }, 501);
  }
  const body = await c.req.json<{ key?: string }>().catch(() => ({ key: '' }));
  const deleted = await adapter.deleteByKey(body.key ?? '');
  return c.json({ ok: deleted });
});

// Static assets fallback for single-Worker deployment
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('Not Found', 404);
});

export default app;
