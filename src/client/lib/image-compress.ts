export const MAX_IMAGE_INPUT_BYTES = 25 * 1024 * 1024; // 25 MB raw guard
export const DEFAULT_MAX_DIMENSION = 1280;
export const THUMB_MAX_DIMENSION = 240;

export interface CompressedVariant {
  blob: Blob;
  contentType: 'image/webp' | 'image/jpeg';
  ext: 'webp' | 'jpg';
  width: number;
  height: number;
  compressedBytes: number;
}

export interface CompressedPhotoPair {
  full: CompressedVariant;
  thumb: CompressedVariant;
  originalBytes: number;
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension = DEFAULT_MAX_DIMENSION,
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const longest = Math.max(safeW, safeH);
  if (longest <= maxDimension) {
    return { width: safeW, height: safeH };
  }
  const ratio = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(safeW * ratio)),
    height: Math.max(1, Math.round(safeH * ratio)),
  };
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

async function decodeImageSource(file: File): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fall through to HTMLImageElement fallback (e.g., certain mobile formats)
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

async function encodeVariant(
  decoded: Awaited<ReturnType<typeof decodeImageSource>>,
  maxDimension: number,
  webpQuality: number,
  jpegQuality: number,
): Promise<CompressedVariant> {
  const canvas = document.createElement('canvas');
  try {
    const { width, height } = computeScaledDimensions(decoded.width, decoded.height, maxDimension);
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Tu navegador no pudo preparar la compresión de imagen.');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    decoded.draw(ctx, width, height);

    let blob = await canvasToBlob(canvas, 'image/webp', webpQuality);
    let contentType: 'image/webp' | 'image/jpeg' = 'image/webp';

    // Guard against browsers (notably older Safari) that silently return PNG for WebP
    if (!blob || blob.type !== 'image/webp') {
      blob = await canvasToBlob(canvas, 'image/jpeg', jpegQuality);
      contentType = 'image/jpeg';
    }

    if (!blob) {
      throw new Error('No se pudo comprimir la foto.');
    }

    return {
      blob,
      contentType,
      ext: contentType === 'image/webp' ? 'webp' : 'jpg',
      width,
      height,
      compressedBytes: blob.size,
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Decodes the image once and emits both a full-resolution (<=1280px) photo and a
 * tiny (<=160px) thumbnail for instant list rendering from Cloudflare Workers KV.
 */
export async function compressImageVariants(file: File): Promise<CompressedPhotoPair> {
  if (file.size > MAX_IMAGE_INPUT_BYTES) {
    throw new Error('La imagen supera el límite de 25 MB.');
  }
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Selecciona un archivo de imagen válido.');
  }

  let decoded: Awaited<ReturnType<typeof decodeImageSource>>;
  try {
    decoded = await decodeImageSource(file);
  } catch {
    throw new Error('No se pudo leer la imagen seleccionada.');
  }

  try {
    const full = await encodeVariant(decoded, DEFAULT_MAX_DIMENSION, 0.8, 0.82);
    const thumb = await encodeVariant(decoded, THUMB_MAX_DIMENSION, 0.78, 0.8);
    return {
      full,
      thumb,
      originalBytes: file.size,
    };
  } finally {
    decoded.cleanup();
  }
}
