import type { MediaVariant } from '../../shared/types';

export const PRIVATE_MEDIA_CACHE_NAME = 'findgel-private-media-v1';

export function buildMediaViewPath(imageKey: string, variant: MediaVariant): string {
  return `/api/media/view?key=${encodeURIComponent(imageKey)}&variant=${variant}`;
}

function getCacheStorage(): CacheStorage | null {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  return window.caches;
}

/**
 * Pre-populates the private Workbox media cache directly from client-compressed blobs
 * so newly uploaded photos paint instantaneously offline and never trigger a redundant KV read.
 */
export async function cacheUploadedMediaVariants(
  imageKey: string,
  variants: { full: Blob; thumb: Blob },
): Promise<void> {
  const storage = getCacheStorage();
  if (!storage || !imageKey.trim()) return;

  try {
    const cache = await storage.open(PRIVATE_MEDIA_CACHE_NAME);
    const makeResponse = (blob: Blob) =>
      new Response(blob, {
        status: 200,
        headers: {
          'Content-Type': blob.type || 'image/webp',
          'Cache-Control': 'private, max-age=31536000, immutable',
        },
      });

    await Promise.all([
      cache.put(buildMediaViewPath(imageKey, 'thumb'), makeResponse(variants.thumb)),
      cache.put(buildMediaViewPath(imageKey, 'full'), makeResponse(variants.full)),
    ]);
  } catch {
    // Ignore storage quota errors cleanly; network KV read remains fallback
  }
}

export async function evictCachedMediaKey(imageKey: string): Promise<void> {
  const storage = getCacheStorage();
  if (!storage || !imageKey.trim()) return;

  try {
    const cache = await storage.open(PRIVATE_MEDIA_CACHE_NAME);
    await Promise.all([
      cache.delete(buildMediaViewPath(imageKey, 'thumb')),
      cache.delete(buildMediaViewPath(imageKey, 'full')),
    ]);
  } catch {
    // Ignore cache eviction errors
  }
}

export async function clearPrivateMediaCache(): Promise<void> {
  const storage = getCacheStorage();
  if (!storage) return;

  try {
    await storage.delete(PRIVATE_MEDIA_CACHE_NAME);
  } catch {
    // Ignore cache clear errors
  }
}
