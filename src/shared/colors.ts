import { CONTAINER_ICON_OPTIONS, resolveContainerIconKey, type ContainerIconKey } from './icons';
import { tagCanonicalKey } from './presets';
import type { ContainerIndex } from './tree';
import type { Category, Container } from './types';

// 7 non-alarm editorial pigments; crimson red is reserved exclusively for --danger / Sin stock
export const COLOR_TONE_OPTIONS = [
  { key: 'cobalt', label: 'Cobalto' },
  { key: 'teal', label: 'Turquesa' },
  { key: 'emerald', label: 'Esmeralda' },
  { key: 'amber', label: 'Ámbar' },
  { key: 'terracotta', label: 'Terracota' },
  { key: 'plum', label: 'Ciruela' },
  { key: 'slate', label: 'Pizarra' },
] as const;

export type ColorToneKey = (typeof COLOR_TONE_OPTIONS)[number]['key'];

const VALID_TONES = new Set<string>(COLOR_TONE_OPTIONS.map((o) => o.key));

const ICON_TO_TONE_OVERRIDES: Partial<Record<ContainerIconKey, ColorToneKey>> = {
  // Tech & audio
  cable: 'teal',
  plug: 'teal',
  usb: 'teal',
  router: 'teal',
  'battery-charging': 'amber',
  cpu: 'cobalt',
  laptop: 'cobalt',
  monitor: 'cobalt',
  smartphone: 'cobalt',
  tv: 'cobalt',
  headphones: 'plum',
  speaker: 'plum',
  camera: 'terracotta',
  'gamepad-2': 'plum',
  'hard-drive': 'slate',
  printer: 'slate',

  // Tools
  wrench: 'amber',
  toolbox: 'amber',
  hammer: 'amber',
  drill: 'amber',
  screwdriver: 'amber',
  'paint-roller': 'terracotta',
  flashlight: 'amber',
  scissors: 'slate',

  // Rooms & storage
  home: 'emerald',
  bed: 'plum',
  sofa: 'terracotta',
  armchair: 'terracotta',
  lamp: 'amber',
  bath: 'teal',
  'door-open': 'slate',
  'washing-machine': 'teal',
  car: 'terracotta',
  sprout: 'emerald',
  tent: 'emerald',
  umbrella: 'cobalt',
  box: 'amber',
  package: 'amber',
  archive: 'slate',
  folder: 'cobalt',
  warehouse: 'slate',
  briefcase: 'slate',
  backpack: 'emerald',
  luggage: 'terracotta',
  'shopping-bag': 'plum',
  'shopping-basket': 'amber',

  // Kitchen & health
  utensils: 'emerald',
  'cooking-pot': 'terracotta',
  coffee: 'amber',
  refrigerator: 'teal',
  wine: 'plum',
  broom: 'teal',
  pill: 'teal',
  'heart-pulse': 'teal',
  fan: 'cobalt',
  snowflake: 'cobalt',

  // Personal, documents & leisure
  shirt: 'plum',
  footprints: 'terracotta',
  glasses: 'slate',
  watch: 'slate',
  wallet: 'emerald',
  'key-round': 'amber',
  'book-open': 'cobalt',
  notebook: 'amber',
  palette: 'plum',
  guitar: 'terracotta',
  dumbbell: 'slate',
  gift: 'plum',
  'toy-brick': 'amber',
  baby: 'amber',
  'paw-print': 'amber',
};

const GROUP_FALLBACK_TONE: Record<(typeof CONTAINER_ICON_OPTIONS)[number]['group'], ColorToneKey> =
  {
    storage: 'amber',
    rooms: 'emerald',
    tech: 'cobalt',
    tools: 'amber',
    kitchen: 'emerald',
    personal: 'plum',
  };

const ICON_GROUP_MAP = new Map<string, (typeof CONTAINER_ICON_OPTIONS)[number]['group']>(
  CONTAINER_ICON_OPTIONS.map((o) => [o.key, o.group]),
);

export function normalizeColorTone(raw: string | null | undefined): ColorToneKey | null {
  const clean = raw?.trim().toLowerCase() ?? '';
  if (!clean) return null;
  return VALID_TONES.has(clean) ? (clean as ColorToneKey) : null;
}

/**
 * Resolves a non-alarm semantic tone for category/icon pickers.
 */
export function resolveIconTone(iconRaw: string | null | undefined): ColorToneKey {
  const key = resolveContainerIconKey(iconRaw);
  const direct = ICON_TO_TONE_OVERRIDES[key];
  if (direct) return direct;
  const group = ICON_GROUP_MAP.get(key);
  return group ? GROUP_FALLBACK_TONE[group] : 'cobalt';
}

/**
 * Resolves the explicit tone inherited from a parent/ancestor container, or `null` when neutral.
 */
export function resolveInheritedParentTone(
  parentId: string | null | undefined,
  index?: ContainerIndex,
  excludeId?: string,
): ColorToneKey | null {
  if (!parentId || !index) return null;
  let cursorId: string | null = parentId;
  const seen = new Set<string>(excludeId ? [excludeId] : []);
  while (cursorId && !seen.has(cursorId)) {
    seen.add(cursorId);
    const ancestor: Container | undefined = index.byId.get(cursorId)?.container;
    if (!ancestor) break;
    const ancestorColor = normalizeColorTone(ancestor.color);
    if (ancestorColor) return ancestorColor;
    cursorId = ancestor.parentId;
  }
  return null;
}

/**
 * Resolves a container's tone strictly by user intent:
 * 1. Explicit `container.color` (persisted in D1)
 * 2. Nearest ancestor's explicit `color` (zone color inheritance)
 * 3. `null` (quiet neutral by default — no automatic rainbow)
 */
export function resolveContainerTone(
  container: Pick<Container, 'id' | 'parentId' | 'color' | 'icon'>,
  index?: ContainerIndex,
): ColorToneKey | null {
  const own = normalizeColorTone(container.color);
  if (own) return own;
  return resolveInheritedParentTone(container.parentId, index, container.id);
}

/**
 * Maps canonical tag keys from active categories to their category tone so
 * category tags carry consistent visual meaning across the item list, filters, and detail view.
 */
export function buildCategoryTagToneMap(
  categories: ReadonlyArray<Pick<Category, 'icon' | 'defaultTags' | 'deletedAt'>>,
): Map<string, ColorToneKey> {
  const map = new Map<string, ColorToneKey>();
  for (const cat of categories) {
    if (cat.deletedAt !== null) continue;
    const tone = resolveIconTone(cat.icon);
    for (const tag of cat.defaultTags) {
      const key = tagCanonicalKey(tag);
      if (key && !map.has(key)) {
        map.set(key, tone);
      }
    }
  }
  return map;
}

export function resolveTagTone(
  tag: string,
  tagTones: ReadonlyMap<string, ColorToneKey>,
): ColorToneKey | null {
  const key = tagCanonicalKey(tag);
  if (!key) return null;
  return tagTones.get(key) ?? null;
}
