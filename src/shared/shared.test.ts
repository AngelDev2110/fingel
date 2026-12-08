import { describe, expect, it } from 'vitest';
import { normalizeSearch, slugify, stripDiacritics, uniqueSlug } from './normalize';
import {
  buildContainerIndex,
  getDescendantIds,
  resolveContainerPath,
  wouldCreateCycle,
} from './tree';
import type { Container, Item } from './types';

function makeContainer(overrides: Partial<Container> & Pick<Container, 'id' | 'name'>): Container {
  const now = 1_700_000_000_000;
  return {
    parentId: null,
    slug: slugify(overrides.name),
    description: '',
    icon: '',
    color: '',
    imageKey: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...overrides,
  };
}

function makeItem(overrides: Partial<Item> & Pick<Item, 'id' | 'name'>): Item {
  const now = 1_700_000_000_000;
  return {
    containerId: null,
    quantity: 1,
    unit: '',
    description: '',
    tags: [],
    imageKey: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ...overrides,
  };
}

describe('normalize', () => {
  it('strips Spanish diacritics and generates clean slugs', () => {
    expect(stripDiacritics('Cajón Eléctrico — Baterías')).toBe('Cajon Electrico — Baterias');
    expect(normalizeSearch('  Cámara   HDMI  ')).toBe('camara hdmi');
    expect(slugify('Organizador de Cables #1')).toBe('organizador-de-cables-1');
    expect(uniqueSlug('Caja Negra', new Set(['caja-negra', 'caja-negra-2']))).toBe('caja-negra-3');
  });
});

describe('tree engine', () => {
  const room = makeContainer({ id: 'c1', name: 'Cuarto' });
  const closet = makeContainer({ id: 'c2', name: 'Clóset', parentId: 'c1' });
  const box = makeContainer({ id: 'c3', name: 'Caja Negra', parentId: 'c2' });
  const org = makeContainer({ id: 'c4', name: 'Organizador de cables', parentId: 'c3' });
  const containers = [room, closet, box, org];

  it('builds breadcrumbs and recursive item counts accurately', () => {
    const items = [
      makeItem({ id: 'i1', name: 'Cable HDMI', containerId: 'c4' }),
      makeItem({ id: 'i2', name: 'Cable USB-C', containerId: 'c4' }),
      makeItem({ id: 'i3', name: 'Taladro', containerId: 'c2' }),
    ];

    const idx = buildContainerIndex(containers, items);
    expect(idx.byId.get('c4')?.breadcrumb).toBe(
      'Cuarto › Clóset › Caja Negra › Organizador de cables',
    );
    expect(idx.byId.get('c4')?.depth).toBe(3);
    expect(idx.byId.get('c4')?.totalItemCount).toBe(2);
    expect(idx.byId.get('c3')?.totalItemCount).toBe(2);
    expect(idx.byId.get('c2')?.totalItemCount).toBe(3);
    expect(idx.byId.get('c1')?.totalItemCount).toBe(3);
  });

  it('prevents circular moves when moving a container into itself or descendants', () => {
    expect(wouldCreateCycle(containers, 'c1', 'c1')).toBe(true);
    expect(wouldCreateCycle(containers, 'c1', 'c4')).toBe(true);
    expect(wouldCreateCycle(containers, 'c2', 'c3')).toBe(true);
    expect(wouldCreateCycle(containers, 'c4', 'c1')).toBe(false);
    expect(wouldCreateCycle(containers, 'c3', null)).toBe(false);
  });

  it('lists all descendants for recursive filtering', () => {
    expect([...getDescendantIds(containers, 'c1')].sort()).toEqual(['c2', 'c3', 'c4']);
    expect([...getDescendantIds(containers, 'c4')]).toEqual([]);
  });

  it('resolves existing nested paths and reports missing tail segments to auto-create', () => {
    const exact = resolveContainerPath(containers, ['cuarto', 'closet', 'caja negra']);
    expect(exact.matchedContainer?.id).toBe('c3');
    expect(exact.missingSegments).toEqual([]);

    const partial = resolveContainerPath(containers, ['cuarto', 'closet', 'caja nueva', 'bolsa']);
    expect(partial.matchedContainer?.id).toBe('c2');
    expect(partial.missingSegments).toEqual(['caja nueva', 'bolsa']);

    const single = resolveContainerPath(containers, ['organizador-de-cables']);
    expect(single.matchedContainer?.id).toBe('c4');
    expect(single.missingSegments).toEqual([]);
  });
});
