import { describe, expect, it } from 'vitest';
import type { Bindings } from './env';
import {
  createMediaAdapter,
  MAX_FULL_PHOTO_BYTES,
  normalizeMediaKey,
  resolveAllowedImageMime,
} from './media';

function createMockKv(): KVNamespace {
  const map = new Map<string, { value: ArrayBuffer; metadata?: unknown }>();
  return {
    async put(
      key: string,
      value: ArrayBuffer | ArrayBufferView | string,
      opts?: { metadata?: unknown },
    ) {
      let buf: ArrayBuffer;
      if (typeof value === 'string') {
        buf = new TextEncoder().encode(value).buffer as ArrayBuffer;
      } else if (value instanceof ArrayBuffer) {
        buf = value.slice(0);
      } else {
        const copy = new Uint8Array(value.byteLength);
        copy.set(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
        buf = copy.buffer;
      }
      map.set(key, { value: buf, metadata: opts?.metadata });
    },
    async getWithMetadata(key: string) {
      const hit = map.get(key);
      if (!hit) return { value: null, metadata: null, cacheStatus: null };
      return { value: hit.value, metadata: hit.metadata ?? null, cacheStatus: null };
    },
    async delete(key: string) {
      map.delete(key);
    },
  } as unknown as KVNamespace;
}

describe('Cloudflare Workers KV private media adapter', () => {
  it('reports disabled when MEDIA_KV is unbound and enabled when bound', () => {
    expect(createMediaAdapter({} as Bindings).enabled).toBe(false);
    const adapter = createMediaAdapter({ MEDIA_KV: createMockKv() } as Bindings);
    expect(adapter.enabled).toBe(true);
    expect(adapter.provider).toBe('cloudflare-kv');
  });

  it('strictly validates media keys and allowed image MIME types', () => {
    expect(normalizeMediaKey('/findgel/items/abc-123.webp')).toBe('/findgel/items/abc-123.webp');
    expect(normalizeMediaKey('findgel/containers/box_1.jpg')).toBe('/findgel/containers/box_1.jpg');
    expect(normalizeMediaKey('/findgel/other/file.webp')).toBeNull();
    expect(normalizeMediaKey('/findgel/items/../secret.webp')).toBeNull();
    expect(normalizeMediaKey('https://evil.example/a.webp')).toBeNull();
    expect(normalizeMediaKey('/findgel/items/a.webp?x=1')).toBeNull();

    expect(resolveAllowedImageMime('image/webp')).toEqual({ mime: 'image/webp', ext: 'webp' });
    expect(resolveAllowedImageMime('IMAGE/JPEG; charset=binary')).toEqual({
      mime: 'image/jpeg',
      ext: 'jpg',
    });
    expect(resolveAllowedImageMime('image/svg+xml')).toBeNull();
    expect(resolveAllowedImageMime('text/html')).toBeNull();
  });

  it('stores full and thumb variants, serves both with fallback, and deletes cleanly', async () => {
    const adapter = createMediaAdapter({ MEDIA_KV: createMockKv() } as Bindings);
    const fullBytes = new Uint8Array([1, 2, 3, 4]).buffer;
    const thumbBytes = new Uint8Array([9, 8]).buffer;

    const key = await adapter.savePhoto({
      scope: 'items',
      full: { bytes: fullBytes, contentType: 'image/webp' },
      thumb: { bytes: thumbBytes, contentType: 'image/webp' },
    });
    expect(key).toMatch(/^\/findgel\/items\/[0-9a-f-]+\.webp$/);

    const gotThumb = await adapter.getPhoto(key, 'thumb');
    expect(gotThumb?.contentType).toBe('image/webp');
    expect(new Uint8Array(gotThumb!.body)).toEqual(new Uint8Array([9, 8]));

    const gotFull = await adapter.getPhoto(key, 'full');
    expect(new Uint8Array(gotFull!.body)).toEqual(new Uint8Array([1, 2, 3, 4]));

    expect(await adapter.deleteByKey(key)).toBe(true);
    expect(await adapter.getPhoto(key, 'full')).toBeNull();
    expect(await adapter.getPhoto(key, 'thumb')).toBeNull();
  });

  it('falls back to full image when thumb was not uploaded and rejects oversized or invalid files', async () => {
    const adapter = createMediaAdapter({ MEDIA_KV: createMockKv() } as Bindings);
    const fullBytes = new Uint8Array([7, 7, 7]).buffer;
    const key = await adapter.savePhoto({
      scope: 'containers',
      full: { bytes: fullBytes, contentType: 'image/jpeg' },
    });
    expect(key).toMatch(/^\/findgel\/containers\/[0-9a-f-]+\.jpg$/);

    const gotThumb = await adapter.getPhoto(key, 'thumb');
    expect(gotThumb?.contentType).toBe('image/jpeg');
    expect(new Uint8Array(gotThumb!.body)).toEqual(new Uint8Array([7, 7, 7]));

    await expect(
      adapter.savePhoto({
        scope: 'items',
        full: { bytes: new ArrayBuffer(MAX_FULL_PHOTO_BYTES + 1), contentType: 'image/webp' },
      }),
    ).rejects.toThrow('IMAGE_TOO_LARGE');

    await expect(
      adapter.savePhoto({
        scope: 'items',
        full: { bytes: fullBytes, contentType: 'image/svg+xml' },
      }),
    ).rejects.toThrow('UNSUPPORTED_IMAGE_TYPE');
  });
});
