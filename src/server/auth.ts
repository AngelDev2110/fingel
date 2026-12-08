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

const SESSION_COOKIE = 'findgel_session';
const CHALLENGE_COOKIE = 'findgel_challenge';
const SESSION_TTL_SEC = 60 * 60 * 24 * 90; // 90 days sliding session
const CHALLENGE_TTL_MS = 1000 * 60 * 5; // 5 minutes
const OWNER_USER_ID = 'findgel-owner';
const OWNER_USER_NAME = 'owner@findgel.local';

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

async function signSessionToken(secret: string, expSec: number): Promise<string> {
  const payload = toBase64Url(
    new TextEncoder().encode(JSON.stringify({ sub: OWNER_USER_ID, exp: expSec })),
  );
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return `${payload}.${toBase64Url(new Uint8Array(sig))}`;
}

async function verifySessionToken(
  c: Context<{ Bindings: Bindings }>,
  token: string | undefined,
): Promise<boolean> {
  if (!token) return false;
  const secret = resolveSessionSecret(c.env, isLocalDevRequest(c));
  if (!secret) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return false;

  try {
    const key = await importHmacKey(secret);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      fromBase64Url(sigB64),
      new TextEncoder().encode(payloadB64),
    );
    if (!valid) return false;

    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64))) as {
      sub?: string;
      exp?: number;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    return decoded.sub === OWNER_USER_ID && typeof decoded.exp === 'number' && decoded.exp > nowSec;
  } catch {
    return false;
  }
}

export function resolveRpId(c: Context<{ Bindings: Bindings }>): string {
  if (c.env.RP_ID?.trim()) return c.env.RP_ID.trim();
  const url = new URL(c.req.url);
  return url.hostname;
}

export function resolveOrigin(c: Context<{ Bindings: Bindings }>): string {
  const originHeader = c.req.header('origin');
  if (originHeader) return originHeader;
  const url = new URL(c.req.url);
  return url.origin;
}

function isHttpsRequest(c: Context<{ Bindings: Bindings }>): boolean {
  const url = new URL(c.req.url);
  return url.protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https';
}

export async function issueSessionCookie(c: Context<{ Bindings: Bindings }>): Promise<void> {
  const secret = resolveSessionSecret(c.env, isLocalDevRequest(c));
  if (!secret) {
    throw new Error('SESSION_SECRET_NOT_CONFIGURED');
  }
  const expSec = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  const token = await signSessionToken(secret, expSec);
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isHttpsRequest(c),
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SEC,
  });
}

export function clearSessionCookie(c: Context<{ Bindings: Bindings }>): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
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
  const authenticated =
    !authRequired || (await verifySessionToken(c, getCookie(c, SESSION_COOKIE)));

  return {
    authenticated,
    authRequired,
    hasPasskeys: passkeyCount > 0,
    ownerSecretConfigured,
    rpId: resolveRpId(c),
  };
}

export async function isRequestAuthenticated(c: Context<{ Bindings: Bindings }>): Promise<boolean> {
  const status = await getAuthStatus(c);
  return status.authenticated;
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

export async function deletePasskey(db: D1Database, id: string): Promise<boolean> {
  const res = await db.prepare('DELETE FROM auth_credentials WHERE id = ?1').bind(id).run();
  return (res.meta?.changes ?? 0) > 0;
}

async function storeChallenge(
  c: Context<{ Bindings: Bindings }>,
  challenge: string,
  flow: 'register' | 'login',
  expectedUv: 'preferred' | 'required' | 'discouraged',
): Promise<void> {
  const now = Date.now();
  // Prune expired challenges opportunistically
  await c.env.DB.prepare('DELETE FROM auth_challenges WHERE expires_at < ?1').bind(now).run();

  const challengeId = toBase64Url(crypto.getRandomValues(new Uint8Array(18)));
  await c.env.DB.prepare(
    'INSERT INTO auth_challenges (id, challenge, flow, expected_uv, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)',
  )
    .bind(challengeId, challenge, flow, expectedUv, now + CHALLENGE_TTL_MS)
    .run();

  setCookie(c, CHALLENGE_COOKIE, challengeId, {
    httpOnly: true,
    secure: isHttpsRequest(c),
    sameSite: 'Lax',
    path: '/api/auth',
    maxAge: 300,
  });
}

async function consumeChallenge(
  c: Context<{ Bindings: Bindings }>,
  flow: 'register' | 'login',
): Promise<ChallengeRow | null> {
  const challengeId = getCookie(c, CHALLENGE_COOKIE);
  if (!challengeId) return null;

  deleteCookie(c, CHALLENGE_COOKIE, { path: '/api/auth' });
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

  const expectedUv = 'preferred' as const;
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
  const origin = resolveOrigin(c);

  const verification = await verifyRegistrationResponse({
    response: body,
    expectedChallenge: challengeRow.challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: challengeRow.expected_uv === 'required',
  });

  if (!verification.verified || !verification.registrationInfo) {
    return { ok: false as const, status: 400 as const, error: 'REGISTRATION_FAILED' };
  }

  const { credential, credentialDeviceType, credentialBackedUp, aaguid } =
    verification.registrationInfo;

  const transports = body.response.transports ?? [];
  const passkeyName =
    label?.trim() || (credentialBackedUp ? 'Passkey sincronizada' : 'Passkey de dispositivo');

  await c.env.DB.prepare(
    `INSERT OR REPLACE INTO auth_credentials (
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

  return { ok: true as const, credentialId: credential.id };
}

export async function createPasskeyLoginOptions(c: Context<{ Bindings: Bindings }>) {
  const rpID = resolveRpId(c);
  const expectedUv = 'preferred' as const;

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

  const verification = await verifyAuthenticationResponse({
    response: body,
    expectedChallenge: challengeRow.challenge,
    expectedOrigin: resolveOrigin(c),
    expectedRPID: resolveRpId(c),
    requireUserVerification: challengeRow.expected_uv === 'required',
    credential: {
      id: credRow.id,
      publicKey: fromBase64Url(credRow.credential_public_key),
      counter: credRow.counter,
      transports,
    },
  });

  if (!verification.verified) {
    return { ok: false as const, status: 401 as const, error: 'AUTH_VERIFICATION_FAILED' };
  }

  await c.env.DB.prepare(
    'UPDATE auth_credentials SET counter = ?1, last_used_at = ?2 WHERE id = ?3',
  )
    .bind(verification.authenticationInfo.newCounter, Date.now(), credRow.id)
    .run();

  await issueSessionCookie(c);
  return { ok: true as const };
}
