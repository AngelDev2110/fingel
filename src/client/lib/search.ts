import MiniSearch from 'minisearch';
import { normalizeSearch, stripDiacritics } from '../../shared/normalize';
import { tagCanonicalKey } from '../../shared/presets';
import type { ContainerIndex, ContainerNode } from '../../shared/tree';
import type { Item } from '../../shared/types';

interface IndexedItemDoc {
  id: string;
  name: string;
  description: string;
  tagsText: string;
  breadcrumb: string;
  containerSlug: string;
}

export function parseSearchQuery(rawQuery: string): { tagFilters: string[]; textQuery: string } {
  const tokens = rawQuery.trim().split(/\s+/).filter(Boolean);
  const tagFilters: string[] = [];
  const textParts: string[] = [];

  for (const token of tokens) {
    if (token.startsWith('#')) {
      const canonical = tagCanonicalKey(token);
      if (canonical) {
        tagFilters.push(canonical);
      }
    } else {
      textParts.push(token);
    }
  }

  return {
    tagFilters,
    textQuery: normalizeSearch(textParts.join(' ')),
  };
}

export class InventorySearchEngine {
  private engine: MiniSearch<IndexedItemDoc>;
  private itemTagsById = new Map<string, string[]>();
  private orderedActiveIds: string[] = [];

  constructor() {
    this.engine = this.createEngine();
  }

  private createEngine(): MiniSearch<IndexedItemDoc> {
    return new MiniSearch<IndexedItemDoc>({
      fields: ['name', 'tagsText', 'breadcrumb', 'containerSlug', 'description'],
      storeFields: ['id'],
      processTerm: (term) => {
        const clean = stripDiacritics(term).toLowerCase().trim();
        return clean.length > 0 ? clean : null;
      },
      searchOptions: {
        prefix: true,
        fuzzy: 0.22,
        combineWith: 'AND',
        boost: {
          name: 4,
          tagsText: 3,
          breadcrumb: 2,
          containerSlug: 1.5,
          description: 1.2,
        },
      },
    });
  }

  rebuild(items: Item[], containerIndex: ContainerIndex): void {
    this.engine = this.createEngine();
    this.itemTagsById.clear();
    this.orderedActiveIds = [];
    const docs: IndexedItemDoc[] = [];

    for (const item of items) {
      if (item.deletedAt !== null) continue;
      this.orderedActiveIds.push(item.id);
      this.itemTagsById.set(item.id, item.tags.map(tagCanonicalKey).filter(Boolean));
      const node = item.containerId ? containerIndex.byId.get(item.containerId) : undefined;
      docs.push({
        id: item.id,
        name: item.name,
        description: item.description,
        tagsText: item.tags.join(' '),
        breadcrumb: node?.breadcrumb ?? 'Sin asignar',
        containerSlug: node?.container.slug ?? '',
      });
    }

    if (docs.length > 0) {
      this.engine.addAll(docs);
    }
  }

  private matchesTagFilters(id: string, tagFilters: string[]): boolean {
    if (tagFilters.length === 0) return true;
    const itemTags = this.itemTagsById.get(id);
    if (!itemTags || itemTags.length === 0) return false;
    return tagFilters.every((filter) => itemTags.some((tag) => tag.startsWith(filter)));
  }

  searchItemIds(query: string): string[] {
    const { tagFilters, textQuery } = parseSearchQuery(query);
    if (tagFilters.length === 0 && !textQuery) return [];

    if (!textQuery) {
      return this.orderedActiveIds.filter((id) => this.matchesTagFilters(id, tagFilters));
    }

    // Strict AND first for high precision; relax to OR if zero hits so partial typos still match
    let results = this.engine.search(textQuery, { combineWith: 'AND' });
    if (results.length === 0 && textQuery.includes(' ')) {
      results = this.engine.search(textQuery, { combineWith: 'OR' });
    }

    const ids = results.map((r) => String(r.id));
    return tagFilters.length > 0 ? ids.filter((id) => this.matchesTagFilters(id, tagFilters)) : ids;
  }
}

/**
 * Fast accent-insensitive ranking of containers for location picker and Move dialog.
 */
export function filterContainers(
  nodes: ContainerNode[],
  query: string,
  limit = 12,
): ContainerNode[] {
  const clean = normalizeSearch(query);
  if (!clean) {
    return nodes.slice(0, limit);
  }

  const scored: Array<{ node: ContainerNode; score: number }> = [];
  for (const node of nodes) {
    const nameNorm = normalizeSearch(node.container.name);
    const slugNorm = normalizeSearch(node.container.slug);
    const crumbNorm = normalizeSearch(node.breadcrumb);

    let score = 0;
    if (nameNorm === clean || slugNorm === clean) {
      score = 100;
    } else if (nameNorm.startsWith(clean) || slugNorm.startsWith(clean)) {
      score = 80;
    } else if (nameNorm.includes(clean) || slugNorm.includes(clean)) {
      score = 60;
    } else if (crumbNorm.includes(clean)) {
      score = 40;
    } else {
      const words = clean.split(' ');
      if (words.every((w) => crumbNorm.includes(w))) {
        score = 30;
      }
    }

    if (score > 0) {
      scored.push({ node, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.node.depth - b.node.depth);
  return scored.slice(0, limit).map((s) => s.node);
}
