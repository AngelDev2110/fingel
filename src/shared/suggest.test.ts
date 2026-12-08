import { describe, expect, it } from 'vitest';
import {
  createInitialCategories,
  DEFAULT_CATEGORY_PRESETS,
  findMissingPresetCategories,
  groupStarterHomeLocations,
  normalizeTag,
  STARTER_HOME_LOCATIONS,
} from './presets';
import { collectTagDictionary, rankTagSuggestions, suggestForItemName } from './suggest';
import type { Item } from './types';

function makeItem(overrides: Partial<Item>): Item {
  return {
    id: overrides.id ?? 'item-1',
    containerId: overrides.containerId ?? null,
    name: overrides.name ?? 'Objeto',
    quantity: 1,
    unit: '',
    description: '',
    tags: overrides.tags ?? [],
    imageKey: null,
    createdAt: 1,
    updatedAt: 1,
    deletedAt: null,
  };
}

describe('tag normalization, dictionary, and smart suggestions', () => {
  it('normalizes tags cleanly and prevents accent duplicates in autocomplete', () => {
    expect(normalizeTag('#Electrónica ')).toBe('electrónica');
    expect(normalizeTag('  cables   hdmi ')).toBe('cables-hdmi');

    const categories = createInitialCategories(100);
    const items = [
      makeItem({ id: '1', name: 'Cable HDMI', tags: ['cables', 'video'] }),
      makeItem({ id: '2', name: 'Cable USB-C', tags: ['cables'] }),
      makeItem({ id: '3', name: 'Adaptador', tags: ['electrónica'] }),
    ];

    const dict = collectTagDictionary(items, categories);
    expect(dict[0]?.tag).toBe('cables');
    expect(dict[0]?.count).toBe(2);

    // Selecting 'electronica' (without accent) excludes 'electrónica' (with accent)
    const ranked = rankTagSuggestions(dict, 'elec', ['electronica']);
    expect(ranked).toHaveLength(0);

    const cableRanked = rankTagSuggestions(dict, 'cab', []);
    expect(cableRanked[0]?.tag).toBe('cables');
  });

  it('suggests matching category, default tags, and habitual location from item name', () => {
    const categories = createInitialCategories(100);
    const cablesCat = categories.find((c) => c.id === 'preset-cables')!;
    cablesCat.defaultContainerId = 'box-cables';

    const suggestion = suggestForItemName(
      'Cable HDMI 2m trenzado',
      categories,
      [],
      new Set(['box-cables']),
    );
    expect(suggestion).not.toBeNull();
    expect(suggestion?.category?.id).toBe('preset-cables');
    expect(suggestion?.tags).toEqual(['cables', 'cargadores']);
    expect(suggestion?.containerId).toBe('box-cables');
  });

  it('learns tags and location from similar historical items even without category match', () => {
    const items = [
      makeItem({
        id: '1',
        name: 'Cartucho Zelda Switch',
        containerId: 'box-games',
        tags: ['nintendo', 'juegos'],
      }),
      makeItem({
        id: '2',
        name: 'Control Pro Switch',
        containerId: 'box-games',
        tags: ['nintendo'],
      }),
    ];

    const suggestion = suggestForItemName('Funda Switch OLED', [], items, new Set(['box-games']));
    expect(suggestion).not.toBeNull();
    expect(suggestion?.source).toBe('history');
    expect(suggestion?.tags).toContain('nintendo');
    expect(suggestion?.containerId).toBe('box-games');
  });

  it('groups starter home locations into root and nested child containers', () => {
    const groups = groupStarterHomeLocations();
    const totalCount = groups.reduce((sum, g) => sum + 1 + g.children.length, 0);
    expect(totalCount).toBe(STARTER_HOME_LOCATIONS.length);

    const escritorio = groups.find((g) => g.root.key === 'escritorio');
    expect(escritorio?.children.map((c) => c.key)).toEqual(['cajon-cables']);

    const recamara = groups.find((g) => g.root.key === 'recamara');
    expect(recamara?.children.map((c) => c.key)).toEqual(['closet', 'cajon-documentos']);
  });

  it('detects missing preset categories by id or accent-insensitive name', () => {
    const all = createInitialCategories(100);
    expect(findMissingPresetCategories(all)).toHaveLength(0);

    const withoutTools = all.filter((c) => c.id !== 'preset-herramientas');
    expect(findMissingPresetCategories(withoutTools).map((p) => p.id)).toEqual([
      'preset-herramientas',
    ]);

    const renamedMatch = [
      ...withoutTools,
      {
        ...all[0]!,
        id: 'custom-tools-id',
        name: 'herramientas',
      },
    ];
    expect(findMissingPresetCategories(renamedMatch)).toHaveLength(0);
    expect(findMissingPresetCategories([])).toHaveLength(DEFAULT_CATEGORY_PRESETS.length);
  });
});
