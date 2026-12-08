import type { Context } from 'hono';
import { describe, expect, it } from 'vitest';
import {
  isLocalhostHostname,
  isTrustedSameOriginRequest,
  resolveAllowedOrigins,
  resolveSessionSecret,
  verifySecretConstantTime,
} from './auth';
import type { Bindings } from './env';

const emptyEnv = {} as Bindings;

function mockContext(
  url: string,
  headers: Record<string, string> = {},
  env: Partial<Bindings> = {},
): Context<{ Bindings: Bindings }> {
  const normalized = new Headers(headers);
  return {
    env: { ...emptyEnv, ...env },
    req: {
      url,
      header: (name?: string) => (name ? (normalized.get(name) ?? undefined) : undefined),
    },
  } as unknown as Context<{ Bindings: Bindings }>;
}

describe('WebCrypto constant-time auth helper', () => {
  it('accepts exact matching secret and rejects mismatches or empty values', async () => {
    expect(await verifySecretConstantTime('findgel-secret-123', 'findgel-secret-123')).toBe(true);
    expect(await verifySecretConstantTime('findgel-secret-124', 'findgel-secret-123')).toBe(false);
    expect(await verifySecretConstantTime('', 'findgel-secret-123')).toBe(false);
    expect(await verifySecretConstantTime('anything', '')).toBe(false);
  });

  it('detects localhost hostnames strictly', () => {
    expect(isLocalhostHostname('localhost')).toBe(true);
    expect(isLocalhostHostname('127.0.0.1')).toBe(true);
    expect(isLocalhostHostname('::1')).toBe(true);
    expect(isLocalhostHostname('[::1]')).toBe(true);
    expect(isLocalhostHostname('findgel.example.workers.dev')).toBe(false);
    expect(isLocalhostHostname('localhost.evil.com')).toBe(false);
  });

  it('fails closed in production when neither SESSION_SECRET nor OWNER_SECRET is set', () => {
    expect(resolveSessionSecret(emptyEnv, false)).toBeNull();
    expect(resolveSessionSecret(emptyEnv, true)).toBe('findgel-local-dev-ephemeral-secret');
    expect(resolveSessionSecret({ ...emptyEnv, OWNER_SECRET: 'owner-key' }, false)).toBe(
      'owner-key',
    );
    expect(
      resolveSessionSecret(
        { ...emptyEnv, OWNER_SECRET: 'owner-key', SESSION_SECRET: 'sess-key' },
        false,
      ),
    ).toBe('sess-key');
  });

  it('never trusts caller Origin header when resolving WebAuthn/CSRF allowed origins', () => {
    const prodCtx = mockContext('https://findgel.angeldlt.dev/api/auth/passkey/login/verify', {
      Origin: 'https://attacker.example',
    });
    expect(resolveAllowedOrigins(prodCtx)).toEqual(['https://findgel.angeldlt.dev']);

    const configuredCtx = mockContext(
      'https://findgel.angeldlt.dev/api/auth/passkey/login/verify',
      { Origin: 'https://attacker.example' },
      {
        ALLOWED_ORIGINS:
          'https://findgel.angeldlt.dev, http://insecure.angeldlt.dev, https://findgel.findgel.workers.dev',
      },
    );
    expect(resolveAllowedOrigins(configuredCtx)).toEqual([
      'https://findgel.angeldlt.dev',
      'https://findgel.findgel.workers.dev',
    ]);
  });

  it('validates same-origin requests and blocks sibling subdomains and cross-site origins', () => {
    expect(
      isTrustedSameOriginRequest(
        mockContext('https://findgel.angeldlt.dev/api/ops', {
          Origin: 'https://findgel.angeldlt.dev',
          'Sec-Fetch-Site': 'same-origin',
        }),
      ),
    ).toBe(true);

    // Sibling subdomain (same-site, different origin) must be rejected
    expect(
      isTrustedSameOriginRequest(
        mockContext('https://findgel.angeldlt.dev/api/ops', {
          Origin: 'https://portfolio.angeldlt.dev',
          'Sec-Fetch-Site': 'same-site',
        }),
      ),
    ).toBe(false);

    // Cross-site request must be rejected
    expect(
      isTrustedSameOriginRequest(
        mockContext('https://findgel.angeldlt.dev/api/ops', {
          Origin: 'https://evil.example',
          'Sec-Fetch-Site': 'cross-site',
        }),
      ),
    ).toBe(false);

    // Missing Origin and Referer without Sec-Fetch-Site: same-origin must be rejected
    expect(isTrustedSameOriginRequest(mockContext('https://findgel.angeldlt.dev/api/ops'))).toBe(
      false,
    );

    // Localhost Vite proxy origin is accepted in dev
    expect(
      isTrustedSameOriginRequest(
        mockContext('http://127.0.0.1:47878/api/ops', {
          Origin: 'http://localhost:47173',
          'Sec-Fetch-Site': 'same-origin',
        }),
      ),
    ).toBe(true);
  });
});
