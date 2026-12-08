import { normalizeSearch, slugify } from './normalize';
import type { Container, Item } from './types';

export interface ContainerNode {
  container: Container;
  breadcrumb: string;
  breadcrumbParts: string[];
  depth: number;
  directItemCount: number;
  totalItemCount: number;
  children: ContainerNode[];
}

export interface ContainerIndex {
  byId: Map<string, ContainerNode>;
  roots: ContainerNode[];
  flat: ContainerNode[];
}

export function buildContainerIndex(containers: Container[], items: Item[]): ContainerIndex {
  const activeContainers = containers.filter((c) => c.deletedAt === null);
  const activeItems = items.filter((i) => i.deletedAt === null);

  const directCounts = new Map<string, number>();
  for (const item of activeItems) {
    if (item.containerId) {
      directCounts.set(item.containerId, (directCounts.get(item.containerId) ?? 0) + 1);
    }
  }

  const byId = new Map<string, ContainerNode>();
  for (const container of activeContainers) {
    byId.set(container.id, {
      container,
      breadcrumb: container.name,
      breadcrumbParts: [container.name],
      depth: 0,
      directItemCount: directCounts.get(container.id) ?? 0,
      totalItemCount: directCounts.get(container.id) ?? 0,
      children: [],
    });
  }

  const roots: ContainerNode[] = [];
  for (const node of byId.values()) {
    const parentId = node.container.parentId;
    if (parentId && parentId !== node.container.id && byId.has(parentId)) {
      byId.get(parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const sortNodes = (nodes: ContainerNode[]) => {
    nodes.sort((a, b) => a.container.name.localeCompare(b.container.name, 'es'));
    for (const child of nodes) {
      sortNodes(child.children);
    }
  };
  sortNodes(roots);

  const visited = new Set<string>();
  const flat: ContainerNode[] = [];

  const hydrate = (node: ContainerNode, ancestors: string[], depth: number): number => {
    if (visited.has(node.container.id)) return 0;
    visited.add(node.container.id);

    const parts = [...ancestors, node.container.name];
    node.breadcrumbParts = parts;
    node.breadcrumb = parts.join(' › ');
    node.depth = depth;
    flat.push(node);

    let total = node.directItemCount;
    for (const child of node.children) {
      total += hydrate(child, parts, depth + 1);
    }
    node.totalItemCount = total;
    return total;
  };

  for (const root of roots) {
    hydrate(root, [], 0);
  }

  // Defensive fallback if any cyclic disconnected component existed
  for (const node of byId.values()) {
    if (!visited.has(node.container.id)) {
      hydrate(node, [], 0);
      roots.push(node);
    }
  }

  return { byId, roots, flat };
}

/**
 * Checks whether assigning `newParentId` to `containerId` would create a cycle.
 */
export function wouldCreateCycle(
  containers: Container[],
  containerId: string,
  newParentId: string | null,
): boolean {
  if (!newParentId) return false;
  if (containerId === newParentId) return true;

  const parentMap = new Map<string, string | null>();
  for (const c of containers) {
    if (c.deletedAt === null) {
      parentMap.set(c.id, c.parentId);
    }
  }

  const seen = new Set<string>([containerId]);
  let cursor: string | null = newParentId;
  while (cursor) {
    if (seen.has(cursor)) return true;
    seen.add(cursor);
    cursor = parentMap.get(cursor) ?? null;
  }
  return false;
}

export function getDescendantIds(containers: Container[], rootId: string): Set<string> {
  const childrenByParent = new Map<string, string[]>();
  for (const c of containers) {
    if (c.deletedAt !== null) continue;
    if (c.parentId) {
      const list = childrenByParent.get(c.parentId) ?? [];
      list.push(c.id);
      childrenByParent.set(c.parentId, list);
    }
  }

  const result = new Set<string>();
  const stack = [...(childrenByParent.get(rootId) ?? [])];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (result.has(current)) continue;
    result.add(current);
    const next = childrenByParent.get(current);
    if (next) stack.push(...next);
  }
  return result;
}

export interface PathResolution {
  matchedContainer: Container | null;
  missingSegments: string[];
}

/**
 * Resolves a command-bar container path (e.g. ["cuarto", "caja negra"] or ["caja-roja"])
 * against existing active containers, returning the deepest matched container and any
 * remaining segments to create on the fly.
 */
export function resolveContainerPath(
  containers: Container[],
  pathSegments: string[],
): PathResolution {
  const active = containers.filter((c) => c.deletedAt === null);
  if (pathSegments.length === 0) {
    return { matchedContainer: null, missingSegments: [] };
  }

  const matchesSegment = (container: Container, segment: string): boolean => {
    const segNorm = normalizeSearch(segment);
    const segSlug = slugify(segment);
    return (
      container.slug === segSlug ||
      normalizeSearch(container.name) === segNorm ||
      normalizeSearch(container.slug) === segNorm
    );
  };

  // Single-segment fast lookup: can match anywhere in the tree (prefers exact slug, then root, then any)
  if (pathSegments.length === 1) {
    const seg = pathSegments[0]!;
    const segSlug = slugify(seg);
    const exactSlug = active.find((c) => c.slug === segSlug);
    if (exactSlug) return { matchedContainer: exactSlug, missingSegments: [] };

    const exactName = active.find((c) => matchesSegment(c, seg));
    if (exactName) return { matchedContainer: exactName, missingSegments: [] };

    // Prefix fallback when unique
    const segNorm = normalizeSearch(seg);
    const prefixMatches = active.filter(
      (c) => normalizeSearch(c.name).startsWith(segNorm) || c.slug.startsWith(segSlug),
    );
    if (prefixMatches.length === 1) {
      return { matchedContainer: prefixMatches[0]!, missingSegments: [] };
    }

    return { matchedContainer: null, missingSegments: [seg] };
  }

  // Multi-segment lookup: find best starting anchor for first segment (root preferred, else anywhere)
  const firstSeg = pathSegments[0]!;
  let current =
    active.find((c) => c.parentId === null && matchesSegment(c, firstSeg)) ??
    active.find((c) => matchesSegment(c, firstSeg)) ??
    null;

  if (!current) {
    return { matchedContainer: null, missingSegments: [...pathSegments] };
  }

  for (let i = 1; i < pathSegments.length; i += 1) {
    const seg = pathSegments[i]!;
    const child = active.find((c) => c.parentId === current!.id && matchesSegment(c, seg));
    if (!child) {
      return {
        matchedContainer: current,
        missingSegments: pathSegments.slice(i),
      };
    }
    current = child;
  }

  return { matchedContainer: current, missingSegments: [] };
}
