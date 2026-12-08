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

      const fullMime = resolveAllowedImageMime(full.contentType);
      if (!fullMime) {
        throw new Error('UNSUPPORTED_IMAGE_TYPE');
      }
      if (full.bytes.byteLength === 0 || full.bytes.byteLength > MAX_FULL_PHOTO_BYTES) {
        throw new Error('IMAGE_TOO_LARGE');
      }

      let validThumb: { bytes: ArrayBuffer; mime: string } | null = null;
      if (thumb && thumb.bytes.byteLength > 0) {
        const thumbMime = resolveAllowedImageMime(thumb.contentType);
        if (thumbMime && thumb.bytes.byteLength <= MAX_THUMB_PHOTO_BYTES) {
          validThumb = { bytes: thumb.bytes, mime: thumbMime.mime };
        }
      }

      const folder: MediaScope = scope === 'containers' ? 'containers' : 'items';
      const imageKey = `/findgel/${folder}/${crypto.randomUUID()}.${fullMime.ext}`;
      const now = Date.now();

      const writes: Promise<void>[] = [
        kv.put(kvStorageKey('full', imageKey), full.bytes, {
          metadata: {
            contentType: fullMime.mime,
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
        return {
          body: primary.value,
          contentType: primary.metadata?.contentType || 'image/webp',
        };
      }

      // Fallback from missing thumb to full image gracefully
      if (variant === 'thumb') {
        const fallback = await kv.getWithMetadata<MediaKvMetadata>(
          kvStorageKey('full', normalized),
          { type: 'arrayBuffer' },
        );
        if (fallback.value) {
          return {
            body: fallback.value,
            contentType: fallback.metadata?.contentType || 'image/webp',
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
