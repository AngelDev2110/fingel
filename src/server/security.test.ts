import { describe, expect, it } from 'vitest';
import type { Bindings } from './env';
import app from './index';

const ORIGIN = 'https://findgel.angeldlt.dev';
const VALID_WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

interface SessionRec {
  id: string;
  created_at: number;
  last_seen_at: number;
  expires_at: number;
  revoked_at: number | null;
  label: string;
}

interface RateLimitRec {
  key_hash: string;
  attempts: number;
  window_started_at: number;
  locked_until: number;
  updated_at: number;
}

function createMockDb(initialPasskeys = 0): D1Database {
  const sessions = new Map<string, SessionRec>();
  const rateLimits = new Map<string, RateLimitRec>();
  const passkeys = new Map<string, { id: string }>();
  for (let i = 0; i < initialPasskeys; i += 1) {
    passkeys.set(`pk-${i + 1}`, { id: `pk-${i + 1}` });
  }

  function execSql(sql: string, params: unknown[]) {
    const q = sql.replace(/\s+/g, ' ').trim();

    if (q.startsWith('SELECT COUNT(*) AS count FROM auth_credentials')) {
      return { first: { count: passkeys.size }, results: [{ count: passkeys.size }], changes: 0 };
    }
    if (q.startsWith('DELETE FROM auth_credentials WHERE id = ?1')) {
      const existed = passkeys.delete(String(params[0]));
      return { first: null, results: [], changes: existed ? 1 : 0 };
    }
    if (q.startsWith('DELETE FROM auth_sessions WHERE expires_at < ?1')) {
      const now = Number(params[0]);
      const cutoff = Number(params[1]);
      for (const [id, row] of sessions) {
        if (row.expires_at < now || (row.revoked_at !== null && row.revoked_at < cutoff)) {
          sessions.delete(id);
        }
      }
      return { first: null, results: [], changes: 0 };
    }
    if (q.startsWith('INSERT INTO auth_sessions')) {
      const row: SessionRec = {
        id: String(params[0]),
        created_at: Number(params[1]),
        last_seen_at: Number(params[1]),
        expires_at: Number(params[2]),
        revoked_at: null,
        label: String(params[3] ?? ''),
      };
      sessions.set(row.id, row);
      return { first: null, results: [], changes: 1 };
    }
    if (q.startsWith('SELECT id, last_seen_at, expires_at, revoked_at FROM auth_sessions')) {
      const hit = sessions.get(String(params[0])) ?? null;
      return { first: hit, results: hit ? [hit] : [], changes: 0 };
    }
    if (q.startsWith('UPDATE auth_sessions SET revoked_at = ?1 WHERE id = ?2')) {
      const hit = sessions.get(String(params[1]));
      if (hit && hit.revoked_at === null) {
        hit.revoked_at = Number(params[0]);
        return { first: null, results: [], changes: 1 };
      }
      return { first: null, results: [], changes: 0 };
    }
    if (q.startsWith('UPDATE auth_sessions SET revoked_at = ?1 WHERE revoked_at IS NULL')) {
      const now = Number(params[0]);
      let count = 0;
      for (const row of sessions.values()) {
        if (row.revoked_at === null && row.expires_at > now) {
          row.revoked_at = now;
          count += 1;
        }
      }
      return { first: null, results: [], changes: count };
    }
    if (q.startsWith('SELECT COUNT(*) AS count FROM auth_sessions')) {
      const now = Number(params[0]);
      let count = 0;
      for (const row of sessions.values()) {
        if (row.revoked_at === null && row.expires_at > now) count += 1;
      }
      return { first: { count }, results: [{ count }], changes: 0 };
    }
    if (q.startsWith('SELECT * FROM auth_rate_limits WHERE key_hash IN')) {
      const hits = [params[0], params[1]]
        .map((k) => rateLimits.get(String(k)))
        .filter((v): v is RateLimitRec => Boolean(v));
      return { first: hits[0] ?? null, results: hits, changes: 0 };
    }
    if (q.startsWith('SELECT * FROM auth_rate_limits WHERE key_hash = ?1')) {
      const hit = rateLimits.get(String(params[0])) ?? null;
      return { first: hit, results: hit ? [hit] : [], changes: 0 };
    }
    if (q.startsWith('INSERT INTO auth_rate_limits')) {
      const rec: RateLimitRec = {
        key_hash: String(params[0]),
        attempts: Number(params[1]),
        window_started_at: Number(params[2]),
        locked_until: Number(params[3]),
        updated_at: Number(params[4]),
      };
      rateLimits.set(rec.key_hash, rec);
      return { first: null, results: [], changes: 1 };
    }
    if (q.startsWith('DELETE FROM auth_rate_limits WHERE key_hash = ?1')) {
      const existed = rateLimits.delete(String(params[0]));
      return { first: null, results: [], changes: existed ? 1 : 0 };
    }
    if (q.startsWith('DELETE FROM auth_rate_limits WHERE updated_at < ?1')) {
      return { first: null, results: [], changes: 0 };
    }
    if (q.startsWith('SELECT * FROM auth_challenges')) {
      return { first: null, results: [], changes: 0 };
    }
    if (
      q.startsWith('SELECT * FROM containers') ||
      q.startsWith('SELECT * FROM items') ||
      q.startsWith('SELECT * FROM categories')
    ) {
      return { first: null, results: [], changes: 0 };
    }
    return { first: null, results: [], changes: 0 };
  }

  function makeStmt(sql: string, params: unknown[] = []) {
    const stmt = {
      bind(...args: unknown[]) {
        return makeStmt(sql, args);
      },
      async first<T>() {
        return execSql(sql, params).first as T | null;
      },
      async all<T>() {
        return { results: execSql(sql, params).results as T[], success: true, meta: {} };
      },
      async run() {
        const res = execSql(sql, params);
        return { success: true, meta: { changes: res.changes } };
      },
    };
    return stmt;
  }

  return {
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch(stmts: Array<{ run: () => Promise<unknown> }>) {
      const out = [];
      for (const s of stmts) {
        out.push(await s.run());
      }
      return out;
    },
  } as unknown as D1Database;
}

function createMockKv(): KVNamespace {
  const map = new Map<string, { value: ArrayBuffer; metadata?: unknown }>();
  return {
    async put(key: string, value: ArrayBuffer, opts?: { metadata?: unknown }) {
      map.set(key, { value: value.slice(0), metadata: opts?.metadata });
    },
    async getWithMetadata(key: string) {
      const hit = map.get(key);
      return hit
        ? { value: hit.value, metadata: hit.metadata ?? null, cacheStatus: null }
        : { value: null, metadata: null, cacheStatus: null };
    },
    async delete(key: string) {
      map.delete(key);
    },
  } as unknown as KVNamespace;
}

function makeEnv(overrides: Partial<Bindings> = {}, initialPasskeys = 0): Bindings {
  return {
    DB: createMockDb(initialPasskeys),
    MEDIA_KV: createMockKv(),
    ASSETS: { fetch: async () => new Response('ok') } as unknown as Fetcher,
    SESSION_SECRET: 'super-secret-hmac-signing-key-32-chars-minimum',
    OWNER_SECRET: 'my-owner-secret',
    ALLOWED_ORIGINS: ORIGIN,
    ...overrides,
  };
}

function extractCookieHeader(res: Response): string {
  const raw = res.headers.get('set-cookie') ?? '';
  return raw.split(';')[0] ?? '';
}

describe('Security HTTP controls (auth, CSRF, sessions, rate limiting, headers, media)', () => {
  it('enforces 401 on protected routes when unauthenticated', async () => {
    const env = makeEnv();
    const getRoutes = ['/api/sync', '/api/export', '/api/search?q=cable', '/api/auth/passkeys'];
    for (const path of getRoutes) {
      const res = await app.request(`${ORIGIN}${path}`, { method: 'GET' }, env);
      expect(res.status, path).toBe(401);
    }

    const postRes = await app.request(
      `${ORIGIN}/api/ops`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ops: [] }),
      },
      env,
    );
    expect(postRes.status).toBe(401);
  });

  it('blocks CSRF from external origins, sibling subdomains, missing origin, and non-JSON content types', async () => {
    const env = makeEnv();

    // Sibling subdomain attack (same-site, different origin)
    const siblingRes = await app.request(
      `${ORIGIN}/api/auth/unlock`,
      {
        method: 'POST',
        headers: {
          Origin: 'https://portfolio.angeldlt.dev',
          'Sec-Fetch-Site': 'same-site',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ secret: 'my-owner-secret' }),
      },
      env,
    );
    expect(siblingRes.status).toBe(403);

    // Missing Origin / Referer
    const noOriginRes = await app.request(
      `${ORIGIN}/api/auth/logout`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      },
      env,
    );
    expect(noOriginRes.status).toBe(403);

    // text/plain simple POST trying to reach JSON endpoint
    const textPlainRes = await app.request(
      `${ORIGIN}/api/auth/unlock`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'text/plain',
        },
        body: JSON.stringify({ secret: 'my-owner-secret' }),
      },
      env,
    );
    expect(textPlainRes.status).toBe(415);
  });

  it('issues __Host- cookie on HTTPS and revokes sessions immediately on logout and logout-all', async () => {
    const env = makeEnv();

    const loginRes = await app.request(
      `${ORIGIN}/api/auth/unlock`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ secret: 'my-owner-secret' }),
      },
      env,
    );
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('__Host-findgel_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Lax');

    const cookie1 = extractCookieHeader(loginRes);

    // Second device login
    const loginRes2 = await app.request(
      `${ORIGIN}/api/auth/unlock`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ secret: 'my-owner-secret' }),
      },
      env,
    );
    const cookie2 = extractCookieHeader(loginRes2);

    // Authenticated sync succeeds
    const syncOk = await app.request(`${ORIGIN}/api/sync`, { headers: { Cookie: cookie1 } }, env);
    expect(syncOk.status).toBe(200);

    // Single logout revokes cookie1 immediately while cookie2 still works
    const logout1 = await app.request(
      `${ORIGIN}/api/auth/logout`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
          Cookie: cookie1,
        },
      },
      env,
    );
    expect(logout1.status).toBe(200);

    const syncAfterLogout1 = await app.request(
      `${ORIGIN}/api/sync`,
      { headers: { Cookie: cookie1 } },
      env,
    );
    expect(syncAfterLogout1.status).toBe(401);

    const syncStillOk2 = await app.request(
      `${ORIGIN}/api/sync`,
      { headers: { Cookie: cookie2 } },
      env,
    );
    expect(syncStillOk2.status).toBe(200);

    // Logout-all revokes remaining sessions immediately
    const logoutAllRes = await app.request(
      `${ORIGIN}/api/auth/logout-all`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
          Cookie: cookie2,
        },
      },
      env,
    );
    expect(logoutAllRes.status).toBe(200);

    const syncAfterLogoutAll = await app.request(
      `${ORIGIN}/api/sync`,
      { headers: { Cookie: cookie2 } },
      env,
    );
    expect(syncAfterLogoutAll.status).toBe(401);
  });

  it('rate limits brute-force unlock attempts with 429 and Retry-After', async () => {
    const env = makeEnv();

    for (let i = 0; i < 4; i += 1) {
      const res = await app.request(
        `${ORIGIN}/api/auth/unlock`,
        {
          method: 'POST',
          headers: {
            Origin: ORIGIN,
            'Sec-Fetch-Site': 'same-origin',
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '203.0.113.10',
          },
          body: JSON.stringify({ secret: 'wrong-secret' }),
        },
        env,
      );
      expect(res.status).toBe(401);
    }

    // 5th failed attempt triggers lockout
    const lockedRes = await app.request(
      `${ORIGIN}/api/auth/unlock`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.10',
        },
        body: JSON.stringify({ secret: 'wrong-secret' }),
      },
      env,
    );
    expect(lockedRes.status).toBe(429);
    expect(Number(lockedRes.headers.get('retry-after'))).toBeGreaterThan(0);

    // Even the correct secret is rejected while locked out
    const blockedValidRes = await app.request(
      `${ORIGIN}/api/auth/unlock`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.10',
        },
        body: JSON.stringify({ secret: 'my-owner-secret' }),
      },
      env,
    );
    expect(blockedValidRes.status).toBe(429);
  });

  it('prevents deleting the last passkey when OWNER_SECRET is disabled', async () => {
    const env = makeEnv({ OWNER_SECRET: '' }, 1);
    // Use localhost dev without secret to simulate authenticated session when testing delete guard
    const res = await app.request(
      'http://localhost:47878/api/auth/passkeys/pk-1',
      {
        method: 'DELETE',
        headers: {
          Origin: 'http://localhost:47878',
          'Sec-Fetch-Site': 'same-origin',
        },
      },
      makeEnv({ OWNER_SECRET: '', ALLOWED_ORIGINS: undefined }, 1),
    );
    // Unauthenticated because passkeys exist -> 401
    expect(res.status).toBe(401);

    // With OWNER_SECRET empty, verify count guard directly using authenticated session via unlock before disabling secret
    const authEnv = makeEnv({ OWNER_SECRET: 'temp-secret' }, 1);
    const login = await app.request(
      `${ORIGIN}/api/auth/unlock`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ secret: 'temp-secret' }),
      },
      authEnv,
    );
    const cookie = extractCookieHeader(login);
    authEnv.OWNER_SECRET = '';

    const delLast = await app.request(
      `${ORIGIN}/api/auth/passkeys/pk-1`,
      {
        method: 'DELETE',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          Cookie: cookie,
        },
      },
      authEnv,
    );
    expect(delLast.status).toBe(409);
    const body = (await delLast.json()) as { error?: string };
    expect(body.error).toBe('LAST_AUTH_METHOD');
    void env;
  });

  it('sets security headers, validates payload bounds, and enforces magic bytes on media uploads', async () => {
    const env = makeEnv();

    const health = await app.request(`${ORIGIN}/api/health`, { method: 'GET' }, env);
    expect(health.status).toBe(200);
    expect(health.headers.get('x-frame-options')).toBe('DENY');
    expect(health.headers.get('x-content-type-options')).toBe('nosniff');
    expect(health.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(health.headers.get('strict-transport-security')).toContain('max-age=');
    expect(health.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");

    // Malformed JSON on passkey login verify returns 400 cleanly (never 500)
    const badJson = await app.request(
      `${ORIGIN}/api/auth/passkey/login/verify`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        body: '{invalid-json',
      },
      env,
    );
    expect(badJson.status).toBe(400);

    // Authenticate for protected ops/media checks
    const login = await app.request(
      `${ORIGIN}/api/auth/unlock`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ secret: 'my-owner-secret' }),
      },
      env,
    );
    const cookie = extractCookieHeader(login);

    // Oversized ops batch rejected
    const tooManyOps = Array.from({ length: 251 }, (_, i) => ({
      opId: `op-${i}`,
      type: 'item.delete',
      payload: { id: `i-${i}`, deletedAt: Date.now() },
    }));
    const opsRes = await app.request(
      `${ORIGIN}/api/ops`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
          Cookie: cookie,
        },
        body: JSON.stringify({ ops: tooManyOps }),
      },
      env,
    );
    expect(opsRes.status).toBe(400);

    // Spoofed HTML upload disguised as image/webp is rejected with 400
    const badForm = new FormData();
    badForm.append('scope', 'items');
    badForm.append(
      'full',
      new Blob(['<html>not-an-image</html>'], { type: 'image/webp' }),
      'a.webp',
    );
    const badUpload = await app.request(
      `${ORIGIN}/api/media/upload`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          Cookie: cookie,
        },
        body: badForm,
      },
      env,
    );
    expect(badUpload.status).toBe(400);

    // Valid WebP upload succeeds and serves with sandbox CSP
    const goodForm = new FormData();
    goodForm.append('scope', 'items');
    goodForm.append('full', new Blob([VALID_WEBP], { type: 'image/webp' }), 'ok.webp');
    const goodUpload = await app.request(
      `${ORIGIN}/api/media/upload`,
      {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          Cookie: cookie,
        },
        body: goodForm,
      },
      env,
    );
    expect(goodUpload.status).toBe(201);
    const uploaded = (await goodUpload.json()) as { imageKey: string };

    const viewRes = await app.request(
      `${ORIGIN}/api/media/view?key=${encodeURIComponent(uploaded.imageKey)}&variant=full`,
      { headers: { Cookie: cookie } },
      env,
    );
    expect(viewRes.status).toBe(200);
    expect(viewRes.headers.get('content-security-policy')).toContain('sandbox');
    expect(viewRes.headers.get('content-type')).toBe('image/webp');
  });
});
