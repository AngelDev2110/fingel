import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AuthStatus, PasskeySummary } from '../shared/types';
import type { Bindings } from './env';

const SESSION_COOKIE_HTTP = 'findgel_session';
const SESSION_COOKIE_HTTPS = '__Host-findgel_session';
const CHALLENGE_COOKIE_HTTP = 'findgel_challenge';
const CHALLENGE_COOKIE_HTTPS = '__Host-findgel_challenge';

const SESSION_TTL_SEC = 60 * 60 * 24 * 30; // 30 days revocable sliding session
const SESSION_TTL_MS = SESSION_TTL_SEC * 1000;
const SESSION_SLIDE_INTERVAL_MS = 1000 * 60 * 60 * 24; // Refresh cookie & expiry at most once per 24h
const REVOKED_SESSION_RETENTION_MS = 1000 * 60 * 60 * 24 * 7; // Prune revoked rows after 7 days
const CHALLENGE_TTL_MS = 1000 * 60 * 5; // 5 minutes

const UNLOCK_WINDOW_MS = 1000 * 60 * 15; // 15-minute sliding window
const UNLOCK_IP_MAX_ATTEMPTS = 5;
const UNLOCK_GLOBAL_MAX_ATTEMPTS = 20;
const UNLOCK_BASE_LOCK_MS = 1000 * 60 * 15; // 15 minutes
const UNLOCK_MAX_LOCK_MS = 1000 * 60 * 60; // 60 minutes cap
const RATE_LIMIT_RETENTION_MS = 1000 * 60 * 60 * 24; // 24 hours

const OWNER_USER_ID = 'findgel-owner';
const OWNER_USER_NAME = 'owner@findgel.local';

const LOCAL_DEV_ORIGINS = [
  'http://localhost:47173',
  'http://127.0.0.1:47173',
  'http://localhost:47878',
  'http://127.0.0.1:47878',
];

interface CredentialRow {
  id: string;
  passkey_user_id: string;
  credential_public_key: string;
  credential_type: string;
  credential_device_type: 'singleDevice' | 'multiDevice';
  credential_backed_up: number;
  aaguid: string;
  name: string;
  transports_json: string;
  counter: number;
  registered_at: number;
  last_used_at: number | null;
}

interface ChallengeRow {
  id: string;
  challenge: string;
  flow: string;
  expected_uv: 'preferred' | 'required' | 'discouraged';
  expires_at: number;
}

interface SessionRow {
  id: string;
  last_seen_at: number;
  expires_at: number;
  revoked_at: number | null;
}

interface RateLimitRow {
  key_hash: string;
  attempts: number;
  window_started_at: number;
  locked_until: number;
  updated_at: number;
}

export interface RateLimitStatus {
  allowed: boolean;
  retryAfterSec: number;
}

export function logSecurityEvent(
  event: string,
  details: Record<string, string | number | boolean | null | undefined> = {},
): void {
  const payload = {
    level: 'security',
    event,
    ts: Date.now(),
    ...details,
  };
  console.warn(JSON.stringify(payload));
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Uint8Array<ArrayBuffer> {
  const padded =
    input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function isLocalhostHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]'
  );
}

export function isLocalDevRequest(c: Context<{ Bindings: Bindings }>): boolean {
  return isLocalhostHostname(new URL(c.req.url).hostname);
}

export function isHttpsRequest(c: Context<{ Bindings: Bindings }>): boolean {
  return new URL(c.req.url).protocol === 'https:';
}

export function resolveSessionSecret(env: Bindings, allowLocalFallback: boolean): string | null {
  const configured = env.SESSION_SECRET?.trim() || env.OWNER_SECRET?.trim();
  if (configured) return configured;
  return allowLocalFallback ? 'findgel-local-dev-ephemeral-secret' : null;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

async function hmacKeyHash(secret: string, value: string): Promise<string> {
  const key = await importHmacKey(secret);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return toBase64Url(new Uint8Array(mac));
}

/**
 * Constant-time secret verification using native WebCrypto HMAC (<1 ms CPU).
 */
export async function verifySecretConstantTime(
  candidate: string,
  expected: string,
): Promise<boolean> {
  if (!expected || !candidate) return false;
  const nonce = new Uint8Array(16);
  crypto.getRandomValues(nonce);
  const key = await crypto.subtle.importKey(
    'raw',
    nonce,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
  const expectedMac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(expected));
  return crypto.subtle.verify('HMAC', key, expectedMac, new TextEncoder().encode(candidate));
}

/**
 * Resolves the strict server-side list of allowed origins for CSRF and WebAuthn verification.
 * Never echoes the untrusted `Origin` request header.
 */
export function resolveAllowedOrigins(c: Context<{ Bindings: Bindings }>): string[] {
  const url = new URL(c.req.url);
  const localDev = isLocalhostHostname(url.hostname);
  const configuredRaw = c.env.ALLOWED_ORIGINS?.trim();

  if (configuredRaw) {
    const allowed: string[] = [];
    for (const part of configuredRaw.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'https:' || (localDev && isLocalhostHostname(parsed.hostname))) {
          if (!allowed.includes(parsed.origin)) {
            allowed.push(parsed.origin);
          }
        }
      } catch {
        // Ignore malformed configured origin entries
      }
    }
    if (allowed.length > 0) {
      return localDev ? [...new Set([...allowed, url.origin, ...LOCAL_DEV_ORIGINS])] : allowed;
    }
  }

  if (localDev) {
    return [...new Set([url.origin, ...LOCAL_DEV_ORIGINS])];
  }

  // Outside localhost, strictly require HTTPS canonical origin of the Worker URL
  return [`https://${url.host}`];
}

/**
 * Validates that a state-changing request came from a trusted same-origin context.
 * Defends against cross-site and sibling-subdomain CSRF (e.g. `*.angeldlt.dev`).
 */
export function isTrustedSameOriginRequest(c: Context<{ Bindings: Bindings }>): boolean {
  const allowedOrigins = resolveAllowedOrigins(c);
  const secFetchSite = c.req.header('sec-fetch-site')?.trim().toLowerCase();

  // Reject cross-site and same-site (sibling subdomain) browser requests explicitly
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }

  const originHeader = c.req.header('origin')?.trim();
  if (originHeader) {
    return allowedOrigins.includes(originHeader);
  }

  const refererHeader = c.req.header('referer')?.trim();
  if (refererHeader) {
    try {
      const refOrigin = new URL(refererHeader).origin;
      return allowedOrigins.includes(refOrigin);
    } catch {
      return false;
    }
  }

  // Allow browsers that omit Origin/Referer only when Sec-Fetch-Site proves same-origin
  return secFetchSite === 'same-origin';
}

export function resolveRpId(c: Context<{ Bindings: Bindings }>): string {
  if (c.env.RP_ID?.trim()) return c.env.RP_ID.trim();
  const url = new URL(c.req.url);
  return url.hostname;
}

function getSessionCookieName(c: Context<{ Bindings: Bindings }>): string {
  return isHttpsRequest(c) ? SESSION_COOKIE_HTTPS : SESSION_COOKIE_HTTP;
}

function getChallengeCookieName(c: Context<{ Bindings: Bindings }>): string {
  return isHttpsRequest(c) ? CHALLENGE_COOKIE_HTTPS : CHALLENGE_COOKIE_HTTP;
}

function getSessionCookieValue(c: Context<{ Bindings: Bindings }>): string | undefined {
  return getCookie(c, getSessionCookieName(c));
}

function setSessionCookieValue(
  c: Context<{ Bindings: Bindings }>,
  token: string,
  maxAgeSec = SESSION_TTL_SEC,
): void {
  const https = isHttpsRequest(c);
  setCookie(c, getSessionCookieName(c), token, {
    httpOnly: true,
    secure: https,
    sameSite: 'Lax',
    path: '/',
    maxAge: maxAgeSec,
  });
}

async function signSessionToken(secret: string, jti: string, expSec: number): Promise<string> {
  const payload = toBase64Url(
    new TextEncoder().encode(JSON.stringify({ sub: OWNER_USER_ID, jti, exp: expSec })),
  );
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return `${payload}.${toBase64Url(new Uint8Array(sig))}`;
}

async function verifySignedSessionPayload(
  c: Context<{ Bindings: Bindings }>,
  token: string | undefined,
): Promise<{ jti: string; exp: number } | null> {
  if (!token) return null;
  const secret = resolveSessionSecret(c.env, isLocalDevRequest(c));
  if (!secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  try {
    const key = await importHmacKey(secret);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      fromBase64Url(sigB64),
      new TextEncoder().encode(payloadB64),
    );
    if (!valid) return null;

    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64))) as {
      sub?: string;
      jti?: string;
      exp?: number;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      decoded.sub !== OWNER_USER_ID ||
      typeof decoded.jti !== 'string' ||
      decoded.jti.length < 16 ||
      typeof decoded.exp !== 'number' ||
      decoded.exp <= nowSec
    ) {
      return null;
    }
    return { jti: decoded.jti, exp: decoded.exp };
  } catch {
    return null;
  }
}

async function verifyActiveSession(
  c: Context<{ Bindings: Bindings }>,
  token: string | undefined,
): Promise<{ valid: boolean; jti: string | null }> {
  const parsed = await verifySignedSessionPayload(c, token);
  if (!parsed) return { valid: false, jti: null };

  const nowMs = Date.now();
  const row = await c.env.DB.prepare(
    'SELECT id, last_seen_at, expires_at, revoked_at FROM auth_sessions WHERE id = ?1',
  )
    .bind(parsed.jti)
    .first<SessionRow>();

  if (!row || row.revoked_at !== null || row.expires_at <= nowMs) {
    return { valid: false, jti: null };
  }

  // Sliding refresh once per 24h so active devices stay signed in without constant D1 writes
  if (nowMs - row.last_seen_at >= SESSION_SLIDE_INTERVAL_MS) {
    const nextExpiresMs = nowMs + SESSION_TTL_MS;
    const nextExpSec = Math.floor(nextExpiresMs / 1000);
    const secret = resolveSessionSecret(c.env, isLocalDevRequest(c));
    if (secret) {
      await c.env.DB.prepare(
        'UPDATE auth_sessions SET last_seen_at = ?1, expires_at = ?2 WHERE id = ?3 AND revoked_at IS NULL',
      )
        .bind(nowMs, nextExpiresMs, row.id)
        .run();
      const refreshedToken = await signSessionToken(secret, row.id, nextExpSec);
      setSessionCookieValue(c, refreshedToken);
    }
  }

  return { valid: true, jti: row.id };
}

export async function issueSessionCookie(
  c: Context<{ Bindings: Bindings }>,
  label = '',
): Promise<string> {
  const secret = resolveSessionSecret(c.env, isLocalDevRequest(c));
  if (!secret) {
    throw new Error('SESSION_SECRET_NOT_CONFIGURED');
  }

  const nowMs = Date.now();
  const expiresMs = nowMs + SESSION_TTL_MS;
  const expSec = Math.floor(expiresMs / 1000);
  const jti = toBase64Url(crypto.getRandomValues(new Uint8Array(18)));
  const cleanLabel = label.trim().slice(0, 80);

  // Prune stale sessions opportunistically and record the new revocable session
  await c.env.DB.batch([
    c.env.DB.prepare(
      'DELETE FROM auth_sessions WHERE expires_at < ?1 OR (revoked_at IS NOT NULL AND revoked_at < ?2)',
    ).bind(nowMs, nowMs - REVOKED_SESSION_RETENTION_MS),
    c.env.DB.prepare(
      `INSERT INTO auth_sessions (id, created_at, last_seen_at, expires_at, revoked_at, label)
       VALUES (?1, ?2, ?2, ?3, NULL, ?4)`,
    ).bind(jti, nowMs, expiresMs, cleanLabel),
  ]);

  const token = await signSessionToken(secret, jti, expSec);
  setSessionCookieValue(c, token);
  return jti;
}

export function clearSessionCookie(c: Context<{ Bindings: Bindings }>): void {
  const https = isHttpsRequest(c);
  if (https) {
    deleteCookie(c, SESSION_COOKIE_HTTPS, { path: '/', secure: true });
  }
  deleteCookie(c, SESSION_COOKIE_HTTP, { path: '/' });
}

export async function revokeCurrentSession(c: Context<{ Bindings: Bindings }>): Promise<void> {
  const parsed = await verifySignedSessionPayload(c, getSessionCookieValue(c));
  if (parsed) {
    await c.env.DB.prepare(
      'UPDATE auth_sessions SET revoked_at = ?1 WHERE id = ?2 AND revoked_at IS NULL',
    )
      .bind(Date.now(), parsed.jti)
      .run();
  }
  clearSessionCookie(c);
}

export async function revokeAllSessions(c: Context<{ Bindings: Bindings }>): Promise<number> {
  const nowMs = Date.now();
  const res = await c.env.DB.prepare(
    'UPDATE auth_sessions SET revoked_at = ?1 WHERE revoked_at IS NULL AND expires_at > ?1',
  )
    .bind(nowMs)
    .run();
  clearSessionCookie(c);
  return Number(res.meta?.changes ?? 0);
}

export async function countActiveSessions(db: D1Database): Promise<number> {
  const row = await db
    .prepare(
      'SELECT COUNT(*) AS count FROM auth_sessions WHERE revoked_at IS NULL AND expires_at > ?1',
    )
    .bind(Date.now())
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

// ---- Unlock brute-force rate limiting (D1-backed, $0/month) ----

async function resolveUnlockRateLimitKeys(c: Context<{ Bindings: Bindings }>): Promise<{
  ipKeyHash: string;
  globalKeyHash: string;
}> {
  const secret = resolveSessionSecret(c.env, isLocalDevRequest(c)) ?? 'findgel-rate-limit';
  const ip =
    c.req.header('cf-connecting-ip')?.trim() || (isLocalDevRequest(c) ? 'localhost' : 'unknown');
  const [ipKeyHash, globalKeyHash] = await Promise.all([
    hmacKeyHash(secret, `unlock:ip:${ip}`),
    hmacKeyHash(secret, 'unlock:global'),
  ]);
  return { ipKeyHash, globalKeyHash };
}

export async function checkUnlockRateLimit(
  c: Context<{ Bindings: Bindings }>,
): Promise<RateLimitStatus> {
  const now = Date.now();
  const { ipKeyHash, globalKeyHash } = await resolveUnlockRateLimitKeys(c);

  const rows = await c.env.DB.prepare('SELECT * FROM auth_rate_limits WHERE key_hash IN (?1, ?2)')
    .bind(ipKeyHash, globalKeyHash)
    .all<RateLimitRow>();

  let maxLockedUntil = 0;
  for (const row of rows.results ?? []) {
    if (row.locked_until > now && row.locked_until > maxLockedUntil) {
      maxLockedUntil = row.locked_until;
    }
  }

  if (maxLockedUntil > now) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((maxLockedUntil - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

async function incrementRateLimitBucket(
  db: D1Database,
  keyHash: string,
  maxAttempts: number,
  now: number,
): Promise<number> {
  const existing = await db
    .prepare('SELECT * FROM auth_rate_limits WHERE key_hash = ?1')
    .bind(keyHash)
    .first<RateLimitRow>();

  let attempts = 1;
  let windowStartedAt = now;
  let lockedUntil = 0;

  if (existing) {
    const withinWindow = now - existing.window_started_at < UNLOCK_WINDOW_MS;
    attempts = withinWindow ? existing.attempts + 1 : 1;
    windowStartedAt = withinWindow ? existing.window_started_at : now;

    if (attempts >= maxAttempts) {
      const overflow = Math.max(0, attempts - maxAttempts);
      const lockMs = Math.min(UNLOCK_MAX_LOCK_MS, UNLOCK_BASE_LOCK_MS * Math.pow(2, overflow));
      lockedUntil = now + lockMs;
    }
  } else if (attempts >= maxAttempts) {
    lockedUntil = now + UNLOCK_BASE_LOCK_MS;
  }

  await db
    .prepare(
      `INSERT INTO auth_rate_limits (key_hash, attempts, window_started_at, locked_until, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT(key_hash) DO UPDATE SET
         attempts = excluded.attempts,
         window_started_at = excluded.window_started_at,
         locked_until = excluded.locked_until,
         updated_at = excluded.updated_at`,
    )
    .bind(keyHash, attempts, windowStartedAt, lockedUntil, now)
    .run();

  return lockedUntil;
}

export async function recordUnlockFailure(
  c: Context<{ Bindings: Bindings }>,
): Promise<RateLimitStatus> {
  const now = Date.now();
  const { ipKeyHash, globalKeyHash } = await resolveUnlockRateLimitKeys(c);

  await c.env.DB.prepare('DELETE FROM auth_rate_limits WHERE updated_at < ?1 AND locked_until < ?2')
    .bind(now - RATE_LIMIT_RETENTION_MS, now)
    .run();

  const [ipLockedUntil, globalLockedUntil] = await Promise.all([
    incrementRateLimitBucket(c.env.DB, ipKeyHash, UNLOCK_IP_MAX_ATTEMPTS, now),
    incrementRateLimitBucket(c.env.DB, globalKeyHash, UNLOCK_GLOBAL_MAX_ATTEMPTS, now),
  ]);

  const maxLockedUntil = Math.max(ipLockedUntil, globalLockedUntil);
  if (maxLockedUntil > now) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((maxLockedUntil - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export async function clearUnlockRateLimit(c: Context<{ Bindings: Bindings }>): Promise<void> {
  const { ipKeyHash } = await resolveUnlockRateLimitKeys(c);
  await c.env.DB.prepare('DELETE FROM auth_rate_limits WHERE key_hash = ?1').bind(ipKeyHash).run();
}

export async function countPasskeys(db: D1Database): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS count FROM auth_credentials')
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

export async function getAuthStatus(c: Context<{ Bindings: Bindings }>): Promise<AuthStatus> {
  const passkeyCount = await countPasskeys(c.env.DB);
  const ownerSecretConfigured = Boolean(c.env.OWNER_SECRET && c.env.OWNER_SECRET.trim().length > 0);
  const localDev = isLocalDevRequest(c);
  // Fail-closed outside localhost so production is never open before OWNER_SECRET is set.
  const authRequired = !localDev || ownerSecretConfigured || passkeyCount > 0;
  const session = authRequired
    ? await verifyActiveSession(c, getSessionCookieValue(c))
    : { valid: true, jti: null };
  const authenticated = !authRequired || session.valid;
  const activeSessions = authenticated ? await countActiveSessions(c.env.DB) : undefined;

  return {
    authenticated,
    authRequired,
    hasPasskeys: passkeyCount > 0,
    ownerSecretConfigured,
    rpId: resolveRpId(c),
    ...(activeSessions !== undefined ? { activeSessions } : {}),
  };
}

export async function isRequestAuthenticated(c: Context<{ Bindings: Bindings }>): Promise<boolean> {
  const passkeyCount = await countPasskeys(c.env.DB);
  const ownerSecretConfigured = Boolean(c.env.OWNER_SECRET && c.env.OWNER_SECRET.trim().length > 0);
  const localDev = isLocalDevRequest(c);
  const authRequired = !localDev || ownerSecretConfigured || passkeyCount > 0;
  if (!authRequired) return true;
  const session = await verifyActiveSession(c, getSessionCookieValue(c));
  return session.valid;
}

export async function listPasskeys(db: D1Database): Promise<PasskeySummary[]> {
  const rows = await db
    .prepare(
      `SELECT id, name, credential_device_type, credential_backed_up, registered_at, last_used_at
       FROM auth_credentials
       ORDER BY registered_at DESC`,
    )
    .all<CredentialRow>();

  return (rows.results ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    deviceType: r.credential_device_type,
    backedUp: Boolean(r.credential_backed_up),
    registeredAt: r.registered_at,
    lastUsedAt: r.last_used_at,
  }));
}

export async function deletePasskey(
  c: Context<{ Bindings: Bindings }>,
  id: string,
): Promise<{ ok: boolean; status: 200 | 404 | 409; error?: string }> {
  const ownerSecretConfigured = Boolean(c.env.OWNER_SECRET && c.env.OWNER_SECRET.trim().length > 0);
  const totalPasskeys = await countPasskeys(c.env.DB);
  if (!ownerSecretConfigured && totalPasskeys <= 1) {
    return { ok: false, status: 409, error: 'LAST_AUTH_METHOD' };
  }

  const res = await c.env.DB.prepare('DELETE FROM auth_credentials WHERE id = ?1').bind(id).run();
  const deleted = (res.meta?.changes ?? 0) > 0;
  if (!deleted) {
    return { ok: false, status: 404, error: 'PASSKEY_NOT_FOUND' };
  }
  logSecurityEvent('passkey_revoked', { remainingPasskeys: Math.max(0, totalPasskeys - 1) });
  return { ok: true, status: 200 };
}

async function storeChallenge(
  c: Context<{ Bindings: Bindings }>,
  challenge: string,
  flow: 'register' | 'login',
  expectedUv: 'preferred' | 'required' | 'discouraged',
): Promise<void> {
  const now = Date.now();
  const challengeId = toBase64Url(crypto.getRandomValues(new Uint8Array(18)));
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM auth_challenges WHERE expires_at < ?1').bind(now),
    c.env.DB.prepare(
      'INSERT INTO auth_challenges (id, challenge, flow, expected_uv, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)',
    ).bind(challengeId, challenge, flow, expectedUv, now + CHALLENGE_TTL_MS),
  ]);

  const https = isHttpsRequest(c);
  setCookie(c, getChallengeCookieName(c), challengeId, {
    httpOnly: true,
    secure: https,
    sameSite: 'Lax',
    path: https ? '/' : '/api/auth',
    maxAge: 300,
  });
}

async function consumeChallenge(
  c: Context<{ Bindings: Bindings }>,
  flow: 'register' | 'login',
): Promise<ChallengeRow | null> {
  const https = isHttpsRequest(c);
  const cookieName = getChallengeCookieName(c);
  const challengeId = getCookie(c, cookieName);
  if (!challengeId) return null;

  deleteCookie(c, cookieName, { path: https ? '/' : '/api/auth', secure: https });
  const row = await c.env.DB.prepare(
    'SELECT * FROM auth_challenges WHERE id = ?1 AND flow = ?2 AND expires_at > ?3',
  )
    .bind(challengeId, flow, Date.now())
    .first<ChallengeRow>();

  if (row) {
    await c.env.DB.prepare('DELETE FROM auth_challenges WHERE id = ?1').bind(challengeId).run();
  }
  return row ?? null;
}

export async function createPasskeyRegistrationOptions(
  c: Context<{ Bindings: Bindings }>,
  promotion: boolean,
) {
  const rpID = resolveRpId(c);
  const rpName = c.env.RP_NAME || 'Findgel Inventario';
  const existing = await c.env.DB.prepare('SELECT id, transports_json FROM auth_credentials').all<
    Pick<CredentialRow, 'id' | 'transports_json'>
  >();

  const excludeCredentials = (existing.results ?? []).map((row) => {
    let transports: AuthenticatorTransportFuture[] = [];
    try {
      const parsed = JSON.parse(row.transports_json);
      if (Array.isArray(parsed)) transports = parsed as AuthenticatorTransportFuture[];
    } catch {
      transports = [];
    }
    return { id: row.id, transports };
  });

  const expectedUv = 'required' as const;
  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userID: new TextEncoder().encode(OWNER_USER_ID),
    userName: OWNER_USER_NAME,
    userDisplayName: 'Dueño Findgel',
    attestationType: 'none',
    excludeCredentials,
    authenticatorSelection: {
      residentKey: 'required',
      requireResidentKey: true,
      userVerification: expectedUv,
      ...(promotion ? { authenticatorAttachment: 'platform' as const } : {}),
    },
  });

  await storeChallenge(c, options.challenge, 'register', expectedUv);
  return options;
}

export async function completePasskeyRegistration(
  c: Context<{ Bindings: Bindings }>,
  body: RegistrationResponseJSON,
  label?: string,
) {
  const challengeRow = await consumeChallenge(c, 'register');
  if (!challengeRow) {
    return { ok: false as const, status: 400 as const, error: 'CHALLENGE_EXPIRED' };
  }

  const rpID = resolveRpId(c);
  const expectedOrigin = resolveAllowedOrigins(c);

  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: body,
      expectedChallenge: challengeRow.challenge,
      expectedOrigin,
      expectedRPID: rpID,
      requireUserVerification: challengeRow.expected_uv === 'required',
    });
  } catch {
    logSecurityEvent('passkey_register_failed', { reason: 'VERIFICATION_THROW' });
    return { ok: false as const, status: 400 as const, error: 'REGISTRATION_FAILED' };
  }

  if (!verification.verified || !verification.registrationInfo) {
    logSecurityEvent('passkey_register_failed', { reason: 'NOT_VERIFIED' });
    return { ok: false as const, status: 400 as const, error: 'REGISTRATION_FAILED' };
  }

  const { credential, credentialDeviceType, credentialBackedUp, aaguid } =
    verification.registrationInfo;

  const existing = await c.env.DB.prepare('SELECT id FROM auth_credentials WHERE id = ?1')
    .bind(credential.id)
    .first<{ id: string }>();
  if (existing) {
    return { ok: false as const, status: 409 as const, error: 'CREDENTIAL_ALREADY_EXISTS' };
  }

  const transports = Array.isArray(body.response?.transports) ? body.response.transports : [];
  const passkeyName =
    label?.trim().slice(0, 80) ||
    (credentialBackedUp ? 'Passkey sincronizada' : 'Passkey de dispositivo');

  await c.env.DB.prepare(
    `INSERT INTO auth_credentials (
       id, passkey_user_id, credential_public_key, credential_type,
       credential_device_type, credential_backed_up, aaguid, name,
       transports_json, counter, registered_at, last_used_at
     ) VALUES (?1, ?2, ?3, 'public-key', ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL)`,
  )
    .bind(
      credential.id,
      OWNER_USER_ID,
      toBase64Url(credential.publicKey),
      credentialDeviceType,
      credentialBackedUp ? 1 : 0,
      aaguid ?? '',
      passkeyName,
      JSON.stringify(transports),
      credential.counter,
      Date.now(),
    )
    .run();

  logSecurityEvent('passkey_registered', { backedUp: credentialBackedUp });
  return { ok: true as const, credentialId: credential.id };
}

export async function createPasskeyLoginOptions(c: Context<{ Bindings: Bindings }>) {
  const rpID = resolveRpId(c);
  const expectedUv = 'required' as const;

  const options = await generateAuthenticationOptions({
    rpID,
    allowCredentials: [], // Discoverable credentials for zero-friction Face ID / Windows Hello
    userVerification: expectedUv,
  });

  await storeChallenge(c, options.challenge, 'login', expectedUv);
  return options;
}

export async function completePasskeyLogin(
  c: Context<{ Bindings: Bindings }>,
  body: AuthenticationResponseJSON,
) {
  const challengeRow = await consumeChallenge(c, 'login');
  if (!challengeRow) {
    return { ok: false as const, status: 400 as const, error: 'CHALLENGE_EXPIRED' };
  }

  if (!body || typeof body.id !== 'string' || !body.id.trim()) {
    return { ok: false as const, status: 400 as const, error: 'INVALID_CREDENTIAL_PAYLOAD' };
  }

  const credRow = await c.env.DB.prepare('SELECT * FROM auth_credentials WHERE id = ?1')
    .bind(body.id)
    .first<CredentialRow>();

  // Explicit HTTP 404 when credential is unknown so client can invoke WebAuthn Signal API
  if (!credRow) {
    return { ok: false as const, status: 404 as const, error: 'CREDENTIAL_NOT_FOUND' };
  }

  let transports: AuthenticatorTransportFuture[] = [];
  try {
    const parsed = JSON.parse(credRow.transports_json);
    if (Array.isArray(parsed)) transports = parsed as AuthenticatorTransportFuture[];
  } catch {
    transports = [];
  }

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: body,
      expectedChallenge: challengeRow.challenge,
      expectedOrigin: resolveAllowedOrigins(c),
      expectedRPID: resolveRpId(c),
      requireUserVerification: challengeRow.expected_uv === 'required',
      credential: {
        id: credRow.id,
        publicKey: fromBase64Url(credRow.credential_public_key),
        counter: credRow.counter,
        transports,
      },
    });
  } catch {
    logSecurityEvent('passkey_login_failed', { reason: 'VERIFICATION_THROW' });
    return { ok: false as const, status: 401 as const, error: 'AUTH_VERIFICATION_FAILED' };
  }

  if (!verification.verified) {
    logSecurityEvent('passkey_login_failed', { reason: 'NOT_VERIFIED' });
    return { ok: false as const, status: 401 as const, error: 'AUTH_VERIFICATION_FAILED' };
  }

  await c.env.DB.prepare(
    'UPDATE auth_credentials SET counter = ?1, last_used_at = ?2 WHERE id = ?3',
  )
    .bind(verification.authenticationInfo.newCounter, Date.now(), credRow.id)
    .run();

  await issueSessionCookie(c, credRow.name);
  logSecurityEvent('passkey_login_success', { deviceType: credRow.credential_device_type });
  return { ok: true as const };
}
