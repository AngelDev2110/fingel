import { normalizeSearch } from './normalize';
import { normalizeTag, tagCanonicalKey } from './presets';
import type { Category, Item } from './types';

export interface TagSuggestion {
  tag: string;
  canonical: string;
  count: number;
  fromCategory: boolean;
}

export interface ItemSuggestion {
  category: Category | null;
  tags: string[];
  containerId: string | null;
  source: 'category' | 'history';
}

const SPANISH_STOPWORDS = new Set([
  'de',
  'del',
  'la',
  'el',
  'los',
  'las',
  'para',
  'con',
  'sin',
  'por',
  'una',
  'uno',
  'unos',
  'unas',
  'negro',
  'negra',
  'blanco',
  'blanca',
  'azul',
  'rojo',
  'roja',
  'verde',
  'gris',
  'grande',
  'chico',
  'chica',
  'nuevo',
  'nueva',
  'extra',
  'repuesto',
]);

function tokenizeMeaningful(text: string): string[] {
  return normalizeSearch(text)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2 && !SPANISH_STOPWORDS.has(token));
}

/**
 * Builds a deduplicated, accent-insensitive tag dictionary combining active item tags
 * (ranked by frequency) and configured category default tags.
 */
export function collectTagDictionary(items: Item[], categories: Category[]): TagSuggestion[] {
  const byCanonical = new Map<
    string,
    {
      variants: Map<string, number>;
      count: number;
      fromCategory: boolean;
      categoryPreferred: string;
    }
  >();

  for (const item of items) {
    if (item.deletedAt !== null) continue;
    for (const raw of item.tags) {
      const clean = normalizeTag(raw);
      const canonical = tagCanonicalKey(clean);
      if (!canonical) continue;
      let entry = byCanonical.get(canonical);
      if (!entry) {
        entry = { variants: new Map(), count: 0, fromCategory: false, categoryPreferred: clean };
        byCanonical.set(canonical, entry);
      }
      entry.count += 1;
      entry.variants.set(clean, (entry.variants.get(clean) ?? 0) + 1);
    }
  }

  for (const cat of categories) {
    if (cat.deletedAt !== null) continue;
    for (const raw of cat.defaultTags) {
      const clean = normalizeTag(raw);
      const canonical = tagCanonicalKey(clean);
      if (!canonical) continue;
      let entry = byCanonical.get(canonical);
      if (!entry) {
        entry = { variants: new Map(), count: 0, fromCategory: true, categoryPreferred: clean };
        byCanonical.set(canonical, entry);
      } else {
        entry.fromCategory = true;
      }
    }
  }

  const out: TagSuggestion[] = [];
  for (const [canonical, entry] of byCanonical.entries()) {
    let bestVariant = entry.categoryPreferred;
    let bestCount = -1;
    for (const [variant, vCount] of entry.variants.entries()) {
      if (vCount > bestCount) {
        bestCount = vCount;
        bestVariant = variant;
      }
    }
    out.push({
      tag: bestVariant,
      canonical,
      count: entry.count,
      fromCategory: entry.fromCategory,
    });
  }

  out.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (a.fromCategory !== b.fromCategory) return a.fromCategory ? -1 : 1;
    return a.tag.localeCompare(b.tag, 'es');
  });
  return out;
}

/**
 * Ranks autocomplete tag suggestions against the user's partial input while preventing
 * accent-variant duplicates of already-selected tags.
 */
export function rankTagSuggestions(
  dictionary: TagSuggestion[],
  rawQuery: string,
  selectedTags: string[],
  limit = 8,
): TagSuggestion[] {
  const excluded = new Set(selectedTags.map(tagCanonicalKey).filter(Boolean));
  const cleanQuery = tagCanonicalKey(rawQuery);

  if (!cleanQuery) {
    return dictionary.filter((entry) => !excluded.has(entry.canonical)).slice(0, limit);
  }

  const scored: Array<{ entry: TagSuggestion; score: number }> = [];
  for (const entry of dictionary) {
    if (excluded.has(entry.canonical)) continue;
    let score = 0;
    if (entry.canonical === cleanQuery) {
      score = 1000;
    } else if (entry.canonical.startsWith(cleanQuery)) {
      score = 600;
    } else if (entry.canonical.includes(cleanQuery)) {
      score = 300;
    } else {
      continue;
    }
    score += Math.min(entry.count * 10, 150) + (entry.fromCategory ? 20 : 0);
    scored.push({ entry, score });
  }

  scored.sort((a, b) => b.score - a.score || a.entry.tag.localeCompare(b.entry.tag, 'es'));
  return scored.slice(0, limit).map((s) => s.entry);
}

/**
 * Local <1ms suggestion engine: matches an item name against user categories (keywords)
 * and existing inventory history to suggest tags + habitual location.
 */
export function suggestForItemName(
  rawName: string,
  categories: Category[],
  items: Item[],
  validContainerIds?: Set<string>,
): ItemSuggestion | null {
  const normName = normalizeSearch(rawName);
  if (normName.length < 3) return null;

  const tokens = tokenizeMeaningful(normName);
  if (tokens.length === 0) return null;

  let bestCategory: Category | null = null;
  let bestCatScore = 0;

  for (const cat of categories) {
    if (cat.deletedAt !== null) continue;
    let score = 0;

    for (const rawKw of cat.keywords) {
      const kw = normalizeSearch(rawKw);
      if (!kw) continue;
      if (kw.includes(' ')) {
        if (normName.includes(kw)) score += 16;
      } else {
        for (const token of tokens) {
          if (token === kw) {
            score += 12;
          } else if (
            token.length >= 4 &&
            kw.length >= 4 &&
            (token.startsWith(kw) || kw.startsWith(token))
          ) {
            score += 6;
          }
        }
      }
    }

    const catNameTokens = tokenizeMeaningful(cat.name);
    for (const cToken of catNameTokens) {
      if (cToken.length < 4) continue;
      if (tokens.includes(cToken)) score += 8;
    }

    if (score > bestCatScore) {
      bestCatScore = score;
      bestCategory = cat;
    }
  }

  // Also mine user history for similar items (useful for personalized tags & recurring locations)
  const historyTagCounts = new Map<string, { label: string; count: number }>();
  const historyContainerCounts = new Map<string, number>();
  let historyMatches = 0;

  for (const item of items) {
    if (item.deletedAt !== null) continue;
    const itemTokens = tokenizeMeaningful(item.name);
    if (itemTokens.length === 0) continue;

    let overlap = 0;
    for (const t of tokens) {
      if (t.length < 3) continue;
      if (itemTokens.includes(t)) overlap += 1;
    }
    if (overlap === 0) continue;

    historyMatches += 1;
    for (const tag of item.tags) {
      const clean = normalizeTag(tag);
      const canonical = tagCanonicalKey(clean);
      if (!canonical) continue;
      const prev = historyTagCounts.get(canonical);
      if (prev) {
        prev.count += overlap;
      } else {
        historyTagCounts.set(canonical, { label: clean, count: overlap });
      }
    }

    if (item.containerId && (!validContainerIds || validContainerIds.has(item.containerId))) {
      historyContainerCounts.set(
        item.containerId,
        (historyContainerCounts.get(item.containerId) ?? 0) + overlap,
      );
    }
  }

  const pickBestHistoryContainer = (): string | null => {
    let topId: string | null = null;
    let topScore = 0;
    for (const [cid, count] of historyContainerCounts.entries()) {
      if (count > topScore) {
        topScore = count;
        topId = cid;
      }
    }
    return topScore >= 1 ? topId : null;
  };

  if (bestCategory && bestCatScore >= 6) {
    const mergedTags: string[] = [];
    const seen = new Set<string>();
    for (const t of bestCategory.defaultTags) {
      const clean = normalizeTag(t);
      const canonical = tagCanonicalKey(clean);
      if (canonical && !seen.has(canonical)) {
        seen.add(canonical);
        mergedTags.push(clean);
      }
    }

    // Add up to 1 high-confidence learned tag from history if relevant
    const topHistoryTags = [...historyTagCounts.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 2);
    for (const [canonical, info] of topHistoryTags) {
      if (info.count >= 2 && !seen.has(canonical) && mergedTags.length < 3) {
        seen.add(canonical);
        mergedTags.push(info.label);
      }
    }

    const validDefaultContainer =
      bestCategory.defaultContainerId &&
      (!validContainerIds || validContainerIds.has(bestCategory.defaultContainerId))
        ? bestCategory.defaultContainerId
        : null;

    return {
      category: bestCategory,
      tags: mergedTags,
      containerId: validDefaultContainer ?? pickBestHistoryContainer(),
      source: 'category',
    };
  }

  if (historyMatches > 0) {
    const learnedTags = [...historyTagCounts.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 3)
      .map((t) => t.label);
    const learnedContainer = pickBestHistoryContainer();
    if (learnedTags.length > 0 || learnedContainer) {
      return {
        category: null,
        tags: learnedTags,
        containerId: learnedContainer,
        source: 'history',
      };
    }
  }

  return null;
}
