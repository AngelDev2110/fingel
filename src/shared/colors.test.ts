import { describe, expect, it } from 'vitest';
import {
  buildCategoryTagToneMap,
  COLOR_TONE_OPTIONS,
  normalizeColorTone,
  resolveContainerTone,
  resolveIconTone,
  resolveInheritedParentTone,
  resolveTagTone,
} from './colors';
import { CONTAINER_ICON_OPTIONS } from './icons';
import { buildContainerIndex } from './tree';
import type { Container } from './types';

function makeContainer(overrides: Partial<Container> & { id: string; name: string }): Container {
  return {
    parentId: null,
    slug: overrides.id,
    description: '',
    icon: 'box',
    color: '',
    imageKey: null,
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
    ...overrides,
  };
}

describe('Semantic color system (zone-only, non-alarm)', () => {
  it('validates allowed non-alarm tones and rejects alarm red or invalid strings', () => {
    for (const option of COLOR_TONE_OPTIONS) {
      expect(normalizeColorTone(option.key)).toBe(option.key);
      expect(normalizeColorTone(`  ${option.key.toUpperCase()}  `)).toBe(option.key);
    }
    expect(normalizeColorTone('rose')).toBeNull();
    expect(normalizeColorTone('')).toBeNull();
    expect(normalizeColorTone('neon-pink')).toBeNull();
    expect(normalizeColorTone(null)).toBeNull();
  });

  it('maps every registered container icon to a valid non-alarm tone', () => {
    const validKeys = new Set<string>(COLOR_TONE_OPTIONS.map((o) => o.key));
    for (const icon of CONTAINER_ICON_OPTIONS) {
      expect(validKeys.has(resolveIconTone(icon.key))).toBe(true);
    }
    expect(resolveIconTone('cable')).toBe('teal');
    expect(resolveIconTone('pill')).toBe('teal');
    expect(resolveIconTone('wrench')).toBe('amber');
  });

  it('keeps unassigned containers neutral and inherits explicit zone color from ancestors', () => {
    const rootNeutral = makeContainer({ id: 'neutral-room', name: 'Sala', icon: 'sofa' });
    const rootColored = makeContainer({
      id: 'room',
      name: 'Estudio',
      icon: 'home',
      color: 'terracotta',
    });
    const shelf = makeContainer({ id: 'shelf', parentId: 'room', name: 'Estante', icon: 'box' });
    const pouch = makeContainer({
      id: 'pouch',
      parentId: 'shelf',
      name: 'Bolsa cables',
      icon: 'cable',
      color: 'cobalt',
    });
    const index = buildContainerIndex([rootNeutral, rootColored, shelf, pouch], []);

    expect(resolveContainerTone(rootNeutral, index)).toBeNull();
    expect(resolveContainerTone(rootColored, index)).toBe('terracotta');
    expect(resolveContainerTone(shelf, index)).toBe('terracotta');
    expect(resolveContainerTone(pouch, index)).toBe('cobalt');
    expect(resolveInheritedParentTone('shelf', index)).toBe('terracotta');
    expect(resolveInheritedParentTone('neutral-room', index)).toBeNull();
  });

  it('maps active category default tags to their category tone and ignores deleted categories', () => {
    const tagTones = buildCategoryTagToneMap([
      { icon: 'cable', defaultTags: ['Cables', 'Energía'], deletedAt: null },
      { icon: 'wrench', defaultTags: ['Herramientas', 'energia'], deletedAt: null },
      { icon: 'pill', defaultTags: ['botiquin'], deletedAt: 12345 },
    ]);

    expect(resolveTagTone('cables', tagTones)).toBe('teal');
    expect(resolveTagTone('energia', tagTones)).toBe('teal');
    expect(resolveTagTone('HERRAMIENTAS', tagTones)).toBe('amber');
    expect(resolveTagTone('botiquin', tagTones)).toBeNull();
    expect(resolveTagTone('sin-categoria', tagTones)).toBeNull();
  });
});
