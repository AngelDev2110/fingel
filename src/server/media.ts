import type { MediaScope, MediaVariant } from '../shared/types';
import type { Bindings } from './env';

const ALLOWED_KEY_PREFIX = '/findgel/';
const SAFE_KEY_PATTERN = /^\/findgel\/(items|containers)\/[a-zA-Z0-9_\-.]+$/;

export const MAX_FULL_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_THUMB_PHOTO_BYTES = 256 * 1024; // 256 KB

const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

export interface MediaKvMetadata {
  contentType: string;
  size: number;
  createdAt: number;
}

export interface StoredPhotoPart {
  bytes: ArrayBuffer;
  contentType: string;
}

export interface MediaStorageAdapter {
  readonly enabled: boolean;
  readonly provider: 'cloudflare-kv' | null;
  savePhoto(input: {
    scope: MediaScope;
    full: StoredPhotoPart;
    thumb?: StoredPhotoPart | null;
  }): Promise<string>;
  getPhoto(
    key: string,
    variant: MediaVariant,
  ): Promise<{ body: ArrayBuffer; contentType: string } | null>;
  deleteByKey(key: string): Promise<boolean>;
}

/**
 * Validates and normalizes a media key strictly under `/findgel/items/` or `/findgel/containers/`.
 * Rejects traversal, URLs, query strings, and unexpected characters.
 */
export function normalizeMediaKey(rawKey: string | null | undefined): string | null {
  if (!rawKey) return null;
  const trimmed = rawKey.trim();
  if (!trimmed) return null;
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (!withSlash.startsWith(ALLOWED_KEY_PREFIX)) return null;
  if (withSlash.includes('..') || withSlash.includes('//')) return null;
  if (!SAFE_KEY_PATTERN.test(withSlash)) return null;
  return withSlash;
}

export function resolveAllowedImageMime(
  contentType: string | undefined,
): { mime: string; ext: string } | null {
  const clean = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const ext = ALLOWED_MIME_TO_EXT[clean];
  if (!ext) return null;
  return { mime: clean, ext };
}

/**
 * Inspects actual binary magic bytes so spoofed Content-Type headers (e.g. HTML/SVG labelled
 * as image/webp) are rejected server-side before storing in KV.
 */
export function detectImageMagic(bytes: ArrayBuffer): { mime: string; ext: string } | null {
  const view = new Uint8Array(bytes);

  // WebP: "RIFF" + 4-byte size + "WEBP"
  if (
    view.byteLength >= 12 &&
    view[0] === 0x52 &&
    view[1] === 0x49 &&
    view[2] === 0x46 &&
    view[3] === 0x46 &&
    view[8] === 0x57 &&
    view[9] === 0x45 &&
    view[10] === 0x42 &&
    view[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }

  // JPEG: FF D8 FF
  if (view.byteLength >= 3 && view[0] === 0xff && view[1] === 0xd8 && view[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    view.byteLength >= 8 &&
    view[0] === 0x89 &&
    view[1] === 0x50 &&
    view[2] === 0x4e &&
    view[3] === 0x47 &&
    view[4] === 0x0d &&
    view[5] === 0x0a &&
    view[6] === 0x1a &&
    view[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }

  return null;
}

function kvStorageKey(variant: MediaVariant, normalizedKey: string): string {
  return `${variant}:${normalizedKey}`;
}

/**
 * 100% Cloudflare zero-credit-card private photo storage backed by Cloudflare Workers KV.
 * Photos never leave your Cloudflare account and are served strictly behind authenticated sessions.
 */
export function createMediaAdapter(env: Bindings): MediaStorageAdapter {
  const kv = env.MEDIA_KV;
  const enabled = Boolean(kv);

  return {
    enabled,
    provider: enabled ? 'cloudflare-kv' : null,

    async savePhoto({ scope, full, thumb }): Promise<string> {
      if (!kv) {
        throw new Error('MEDIA_STORAGE_NOT_CONFIGURED');
      }

      if (full.contentType?.trim() && !resolveAllowedImageMime(full.contentType)) {
        throw new Error('UNSUPPORTED_IMAGE_TYPE');
      }
      if (full.bytes.byteLength === 0 || full.bytes.byteLength > MAX_FULL_PHOTO_BYTES) {
        throw new Error('IMAGE_TOO_LARGE');
      }

      const detectedFull = detectImageMagic(full.bytes);
      if (!detectedFull) {
        throw new Error('UNSUPPORTED_IMAGE_TYPE');
      }

      let validThumb: { bytes: ArrayBuffer; mime: string } | null = null;
      if (thumb && thumb.bytes.byteLength > 0 && thumb.bytes.byteLength <= MAX_THUMB_PHOTO_BYTES) {
        const declaredOk =
          !thumb.contentType?.trim() || Boolean(resolveAllowedImageMime(thumb.contentType));
        const detectedThumb = declaredOk ? detectImageMagic(thumb.bytes) : null;
        if (detectedThumb) {
          validThumb = { bytes: thumb.bytes, mime: detectedThumb.mime };
        }
      }

      const folder: MediaScope = scope === 'containers' ? 'containers' : 'items';
      const imageKey = `/findgel/${folder}/${crypto.randomUUID()}.${detectedFull.ext}`;
      const now = Date.now();

      const writes: Promise<void>[] = [
        kv.put(kvStorageKey('full', imageKey), full.bytes, {
          metadata: {
            contentType: detectedFull.mime,
            size: full.bytes.byteLength,
            createdAt: now,
          } satisfies MediaKvMetadata,
        }),
      ];

      if (validThumb) {
        writes.push(
          kv.put(kvStorageKey('thumb', imageKey), validThumb.bytes, {
            metadata: {
              contentType: validThumb.mime,
              size: validThumb.bytes.byteLength,
              createdAt: now,
            } satisfies MediaKvMetadata,
          }),
        );
      }

      await Promise.all(writes);
      return imageKey;
    },

    async getPhoto(
      key: string,
      variant: MediaVariant,
    ): Promise<{ body: ArrayBuffer; contentType: string } | null> {
      if (!kv) {
        throw new Error('MEDIA_STORAGE_NOT_CONFIGURED');
      }
      const normalized = normalizeMediaKey(key);
      if (!normalized) return null;

      const primary = await kv.getWithMetadata<MediaKvMetadata>(kvStorageKey(variant, normalized), {
        type: 'arrayBuffer',
      });
      if (primary.value) {
        const safeMime =
          resolveAllowedImageMime(primary.metadata?.contentType)?.mime ??
          detectImageMagic(primary.value)?.mime ??
          'application/octet-stream';
        return {
          body: primary.value,
          contentType: safeMime,
        };
      }

      // Fallback from missing thumb to full image gracefully
      if (variant === 'thumb') {
        const fallback = await kv.getWithMetadata<MediaKvMetadata>(
          kvStorageKey('full', normalized),
          { type: 'arrayBuffer' },
        );
        if (fallback.value) {
          const safeMime =
            resolveAllowedImageMime(fallback.metadata?.contentType)?.mime ??
            detectImageMagic(fallback.value)?.mime ??
            'application/octet-stream';
          return {
            body: fallback.value,
            contentType: safeMime,
          };
        }
      }

      return null;
    },

    async deleteByKey(key: string): Promise<boolean> {
      if (!kv) return false;
      const normalized = normalizeMediaKey(key);
      if (!normalized) return false;

      await Promise.all([
        kv.delete(kvStorageKey('full', normalized)),
        kv.delete(kvStorageKey('thumb', normalized)),
      ]);
      return true;
    },
  };
}
