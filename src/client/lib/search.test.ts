import { describe, expect, it } from 'vitest';
import { slugify } from '../../shared/normalize';
import { buildContainerIndex } from '../../shared/tree';
import type { Container, Item } from '../../shared/types';
import { filterContainers, InventorySearchEngine } from './search';

function container(id: string, name: string, parentId: string | null = null): Container {
  const now = 1_700_000_000_000;
  return {
    id,
    parentId,
    name,
    slug: slugify(name),
    description: '',
    icon: 'box',
    color: '',
    imageKey: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

function item(
  id: string,
  name: string,
  containerId: string | null,
  tags: string[] = [],
  description = '',
): Item {
  const now = 1_700_000_000_000;
  return {
    id,
    containerId,
    name,
    quantity: 1,
    unit: '',
    description,
    tags,
    imageKey: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}

describe('InventorySearchEngine', () => {
  const c1 = container('c1', 'Cuarto');
  const c2 = container('c2', 'Clóset', 'c1');
  const c3 = container('c3', 'Organizador de cables', 'c2');
  const containers = [c1, c2, c3];
  const items = [
    item('i1', 'Cable HDMI trenzado', 'c3', ['video', 'tv'], '2 metros negro'),
    item('i2', 'Batería cámara Sony', 'c2', ['fotografía'], 'NP-FW50'),
    item('i3', 'Cargador rápido USB-C', 'c3', ['apple'], '67W blanco'),
  ];
  const index = buildContainerIndex(containers, items);
  const engine = new InventorySearchEngine();
  engine.rebuild(items, index);

  it('finds items with Spanish accent insensitivity', () => {
    expect(engine.searchItemIds('bateria camara')).toEqual(['i2']);
    expect(engine.searchItemIds('fotografia')).toEqual(['i2']);
    expect(engine.searchItemIds('cargador rapido')).toEqual(['i3']);
  });

  it('finds items with typos (fuzzy search)', () => {
    expect(engine.searchItemIds('cabel hdmy')).toContain('i1');
  });

  it('finds items by parent container breadcrumb', () => {
    expect(engine.searchItemIds('organizador cables')).toContain('i1');
    expect(engine.searchItemIds('organizador cables')).toContain('i3');
  });

  it('ranks containers cleanly for autocomplete with accents and multi-word breadcrumb queries', () => {
    const matches = filterContainers(index.flat, 'closet');
    expect(matches[0]?.container.id).toBe('c2');

    const deepMatch = filterContainers(index.flat, 'cuarto cables');
    expect(deepMatch[0]?.container.id).toBe('c3');

    const exactName = filterContainers(index.flat, 'organizador de cables');
    expect(exactName[0]?.container.id).toBe('c3');
  });

  it('filters strictly by #tag prefix and combined #tag + text queries', () => {
    expect(engine.searchItemIds('#fotografia')).toEqual(['i2']);
    expect(engine.searchItemIds('#vid')).toEqual(['i1']);
    expect(engine.searchItemIds('#video hdmi')).toEqual(['i1']);
    expect(engine.searchItemIds('#apple hdmi')).toEqual([]);
  });
});
