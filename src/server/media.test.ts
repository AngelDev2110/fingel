import { describe, expect, it } from 'vitest';
import type { Bindings } from './env';
import {
  createMediaAdapter,
  detectImageMagic,
  MAX_FULL_PHOTO_BYTES,
  normalizeMediaKey,
  resolveAllowedImageMime,
} from './media';

// Minimal valid magic-byte headers for WebP, JPEG, and PNG
const VALID_WEBP = new Uint8Array([
  0x52,
  0x49,
  0x46,
  0x46, // RIFF
  0x10,
  0x00,
  0x00,
  0x00, // chunk size
  0x57,
  0x45,
  0x42,
  0x50, // WEBP
  0x56,
  0x50,
  0x38,
  0x20,
]);

const VALID_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

const VALID_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);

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

  it('strictly validates media keys, MIME types, and binary magic bytes', () => {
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

    expect(detectImageMagic(VALID_WEBP.buffer)).toEqual({ mime: 'image/webp', ext: 'webp' });
    expect(detectImageMagic(VALID_JPEG.buffer)).toEqual({ mime: 'image/jpeg', ext: 'jpg' });
    expect(detectImageMagic(VALID_PNG.buffer)).toEqual({ mime: 'image/png', ext: 'png' });
    expect(detectImageMagic(new TextEncoder().encode('<svg onload=alert(1)>').buffer)).toBeNull();
    expect(detectImageMagic(new TextEncoder().encode('<html>hello</html>').buffer)).toBeNull();
  });

  it('stores full and thumb variants, serves both with fallback, and deletes cleanly', async () => {
    const adapter = createMediaAdapter({ MEDIA_KV: createMockKv() } as Bindings);
    const fullBytes = VALID_WEBP.slice().buffer;
    const thumbBytes = VALID_PNG.slice().buffer;

    const key = await adapter.savePhoto({
      scope: 'items',
      full: { bytes: fullBytes, contentType: 'image/webp' },
      thumb: { bytes: thumbBytes, contentType: 'image/png' },
    });
    expect(key).toMatch(/^\/findgel\/items\/[0-9a-f-]+\.webp$/);

    const gotThumb = await adapter.getPhoto(key, 'thumb');
    expect(gotThumb?.contentType).toBe('image/png');
    expect(new Uint8Array(gotThumb!.body)).toEqual(VALID_PNG);

    const gotFull = await adapter.getPhoto(key, 'full');
    expect(gotFull?.contentType).toBe('image/webp');
    expect(new Uint8Array(gotFull!.body)).toEqual(VALID_WEBP);

    expect(await adapter.deleteByKey(key)).toBe(true);
    expect(await adapter.getPhoto(key, 'full')).toBeNull();
    expect(await adapter.getPhoto(key, 'thumb')).toBeNull();
  });

  it('falls back to full image when thumb was not uploaded and rejects oversized, invalid, or spoofed files', async () => {
    const adapter = createMediaAdapter({ MEDIA_KV: createMockKv() } as Bindings);
    const fullBytes = VALID_JPEG.slice().buffer;
    const key = await adapter.savePhoto({
      scope: 'containers',
      full: { bytes: fullBytes, contentType: 'image/jpeg' },
    });
    expect(key).toMatch(/^\/findgel\/containers\/[0-9a-f-]+\.jpg$/);

    const gotThumb = await adapter.getPhoto(key, 'thumb');
    expect(gotThumb?.contentType).toBe('image/jpeg');
    expect(new Uint8Array(gotThumb!.body)).toEqual(VALID_JPEG);

    // Oversized image
    const oversized = new Uint8Array(MAX_FULL_PHOTO_BYTES + 1);
    oversized.set(VALID_WEBP);
    await expect(
      adapter.savePhoto({
        scope: 'items',
        full: { bytes: oversized.buffer, contentType: 'image/webp' },
      }),
    ).rejects.toThrow('IMAGE_TOO_LARGE');

    // Disallowed declared MIME
    await expect(
      adapter.savePhoto({
        scope: 'items',
        full: { bytes: fullBytes, contentType: 'image/svg+xml' },
      }),
    ).rejects.toThrow('UNSUPPORTED_IMAGE_TYPE');

    // Spoofed HTML bytes disguised with image/webp Content-Type
    const spoofedHtml = new TextEncoder().encode('<!doctype html><script>alert(1)</script>').buffer;
    await expect(
      adapter.savePhoto({
        scope: 'items',
        full: { bytes: spoofedHtml, contentType: 'image/webp' },
      }),
    ).rejects.toThrow('UNSUPPORTED_IMAGE_TYPE');
  });
});
