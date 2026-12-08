<script lang="ts">
  import { resolveContainerTone } from '../../shared/colors';
  import { resolveContainerIconKey } from '../../shared/icons';
  import { getDescendantIds, type ContainerNode } from '../../shared/tree';
  import type { Container } from '../../shared/types';
  import { store } from '../lib/store.svelte';
  import Self from './ContainerTreeNode.svelte';
  import Icon from './Icon.svelte';

  let {
    node,
    onCreateChild,
    onMoveContainer,
    onEditContainer,
    onSelectDone,
  }: {
    node: ContainerNode;
    onCreateChild: (parentId: string) => void;
    onMoveContainer: (container: Container) => void;
    onEditContainer: (container: Container) => void;
    onSelectDone?: () => void;
  } = $props();

  // Start with top-level rooms expanded and deeper sub-boxes collapsed for scannability
  let expanded = $state(false);
  let userToggled = false;

  const isSelected = $derived(store.selectedContainerId === node.container.id);
  const iconName = $derived(resolveContainerIconKey(node.container.icon));
  const tone = $derived(resolveContainerTone(node.container, store.containerIndex));
  const fullPathLabel = $derived(node.breadcrumbParts.join(' / '));
  const parentName = $derived(
    node.depth >= 5 ? (node.breadcrumbParts[node.breadcrumbParts.length - 2] ?? '') : '',
  );
  const capChildIndent = $derived(node.depth >= 4);

  // Auto-expand root level initially, and auto-expand ancestors whenever a descendant is selected
  $effect(() => {
    if (!userToggled && node.depth === 0) {
      expanded = true;
    }
    const sel = store.selectedContainerId;
    if (sel !== 'ALL' && sel !== 'UNASSIGNED' && sel !== node.container.id) {
      const descendants = getDescendantIds(store.containers, node.container.id);
      if (descendants.has(sel)) {
        expanded = true;
      }
    }
  });
</script>

<li class="tree-item">
  <div class="tree-row" class:selected={isSelected} data-tone={tone ?? undefined}>
    {#if node.children.length > 0}
      <button
        type="button"
        class="chevron-btn"
        aria-label={expanded
          ? `Contraer ${node.container.name}`
          : `Expandir ${node.container.name}`}
        aria-expanded={expanded}
        onclick={() => {
          userToggled = true;
          expanded = !expanded;
        }}
      >
        <Icon name={expanded ? 'chevron-down' : 'chevron-right'} size={13} />
      </button>
    {:else}
      <span class="chevron-spacer" aria-hidden="true"></span>
    {/if}

    <button
      type="button"
      class="node-select"
      title={fullPathLabel}
      aria-current={isSelected ? 'page' : undefined}
      onclick={() => {
        store.selectedContainerId = node.container.id;
        onSelectDone?.();
      }}
    >
      <span class="node-icon" class:root-badge={node.depth === 0} data-tone={tone}>
        <Icon name={iconName} size={node.depth === 0 ? 14 : 13} />
      </span>
      <span class="node-label">
        <span class="node-name">{node.container.name}</span>
        {#if parentName}
          <small class="node-parent">en {parentName}</small>
        {/if}
      </span>
      <span class="node-count">{node.totalItemCount}</span>
    </button>

    <div class="node-actions">
      <button
        type="button"
        class="mini-action desktop-only"
        title="Crear subcaja adentro"
        aria-label={`Crear subcaja en ${node.container.name}`}
        onclick={() => onCreateChild(node.container.id)}
      >
        <Icon name="plus" size={14} />
      </button>
      <button
        type="button"
        class="mini-action"
        title="Editar ubicación"
        aria-label={`Editar ${node.container.name}`}
        onclick={() => onEditContainer(node.container)}
      >
        <Icon name="pencil" size={13} />
      </button>
    </div>
  </div>

  {#if expanded && node.children.length > 0}
    <ul class="tree-children" class:capped={capChildIndent}>
      {#each node.children as child (child.container.id)}
        <Self node={child} {onCreateChild} {onMoveContainer} {onEditContainer} {onSelectDone} />
      {/each}
    </ul>
  {/if}
</li>

<style>
  .tree-item {
    list-style: none;
    min-width: 0;
    max-width: 100%;
  }

  /* Subtle Finder/Linear tree guide line keeps deep nesting compact and readable */
  .tree-children {
    margin: 1px 0 2px 11px;
    padding: 0 0 0 8px;
    border-left: 1px solid var(--border);
    min-width: 0;
    max-width: 100%;
  }

  /* Stop accumulating horizontal indent after 4 levels so deep sub-locations never overflow */
  .tree-children.capped {
    margin-left: 0;
    padding-left: 0;
    border-left: none;
  }

  .tree-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
    max-width: 100%;
    overflow-x: clip;
    padding: 1px 4px 1px 2px;
    border-radius: var(--radius-sm);
    transition: background-color 100ms ease;
  }

  .tree-row:hover {
    background: var(--surface-elev);
  }

  .tree-row.selected {
    background: var(--tone-soft, var(--accent-soft));
  }

  .chevron-btn,
  .chevron-spacer {
    width: 24px;
    height: 28px;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
  }

  .chevron-btn:hover {
    color: var(--text);
  }

  .node-select {
    flex: 1;
    min-width: 0;
    min-height: 30px;
    display: flex;
    align-items: center;
    gap: 7px;
    border: none;
    background: transparent;
    padding: 4px 4px 4px 2px;
    text-align: left;
  }

  .node-icon {
    width: 22px;
    height: 22px;
    border-radius: var(--radius-sm);
    background: var(--tone-soft, transparent);
    color: var(--tone-fg, var(--muted));
    display: inline-grid;
    place-items: center;
    flex-shrink: 0;
  }

  .node-icon.root-badge {
    border: 1px solid var(--tone-border, transparent);
  }

  .tree-row.selected .node-icon,
  .tree-row.selected .node-name,
  .tree-row.selected .node-count {
    color: var(--tone-fg, var(--accent));
  }

  .tree-row.selected .node-name {
    font-weight: 600;
  }

  .node-label {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .node-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.88rem;
    font-weight: 500;
  }

  .node-parent {
    font-size: 0.72rem;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .node-count {
    font-size: 0.76rem;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
    padding-left: 4px;
    transition: opacity 90ms ease;
  }

  /* On desktop: actions float cleanly over the right edge only on hover/focus so 0px is stolen from names at rest */
  .node-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .mini-action {
    width: 26px;
    height: 26px;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    display: grid;
    place-items: center;
  }

  .mini-action.desktop-only {
    display: none;
  }

  .mini-action:hover {
    background: var(--bg);
    color: var(--text);
  }

  @media (min-width: 768px) and (hover: hover) {
    .mini-action.desktop-only {
      display: grid;
    }

    .node-actions {
      position: absolute;
      right: 3px;
      top: 50%;
      transform: translateY(-50%);
      padding-left: 6px;
      border-radius: var(--radius-sm);
      background: var(--surface-elev);
      opacity: 0;
      pointer-events: none;
      transition: opacity 90ms ease;
    }

    .tree-row.selected .node-actions {
      background: var(--tone-soft, var(--accent-soft));
    }

    .tree-row:hover .node-actions,
    .tree-row:focus-within .node-actions {
      opacity: 1;
      pointer-events: auto;
    }

    .tree-row:hover .node-count,
    .tree-row:focus-within .node-count {
      opacity: 0;
    }
  }

  @media (pointer: coarse), (max-width: 767px) {
    .tree-children {
      margin-left: 8px;
      padding-left: 7px;
    }

    .tree-children.capped {
      margin-left: 0;
      padding-left: 0;
    }

    .chevron-btn {
      width: 32px;
      height: 44px;
    }

    .chevron-spacer {
      width: 14px;
      height: 44px;
    }

    .node-select {
      min-height: 44px;
      padding: 8px 4px;
    }

    .node-icon {
      width: 26px;
      height: 26px;
    }

    .node-name {
      font-size: 0.92rem;
      line-height: 1.25;
      white-space: normal;
      display: -webkit-box;
      line-clamp: 2;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow-wrap: anywhere;
    }

    .mini-action {
      width: 40px;
      height: 44px;
    }
  }
</style>
