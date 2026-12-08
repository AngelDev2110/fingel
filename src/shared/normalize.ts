/**
 * Removes Spanish accents and diacritics for instant accent-insensitive matching.
 */
export function stripDiacritics(input: string): string {
  return input.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeSearch(input: string): string {
  return stripDiacritics(input).toLowerCase().replace(/\s+/g, ' ').trim();
}

export function slugify(input: string): string {
  const base = stripDiacritics(input)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'sin-nombre';
}

export function uniqueSlug(name: string, existingSlugs: Set<string>): string {
  const base = slugify(name);
  if (!existingSlugs.has(base)) return base;
  let suffix = 2;
  while (existingSlugs.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

/**
 * Generates a compact, lexicographically sortable ID using timestamp + CSPRNG bytes.
 * Works identically in browser and Cloudflare Workers without dependencies.
 */
export function generateId(): string {
  const ts = Date.now().toString(36).padStart(9, '0');
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let rand = '';
  for (const b of bytes) {
    rand += b.toString(16).padStart(2, '0');
  }
  return `${ts}-${rand}`;
}
