import { describe, expect, it } from 'vitest';
import { isLocalhostHostname, resolveSessionSecret, verifySecretConstantTime } from './auth';
import type { Bindings } from './env';

const emptyEnv = {} as Bindings;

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
});
