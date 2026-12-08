<script lang="ts">
  import { normalizeTag, tagCanonicalKey } from '../../shared/presets';
  import { rankTagSuggestions, type TagSuggestion } from '../../shared/suggest';
  import { store } from '../lib/store.svelte';
  import Icon from './Icon.svelte';

  let {
    tags = $bindable<string[]>([]),
    id = 'fg-tag-input',
    label = 'Etiquetas',
    placeholder = 'Ej. cables, repuesto...',
    extraSuggestions = [],
    showQuickPool = true,
  }: {
    tags: string[];
    id?: string;
    label?: string;
    placeholder?: string;
    extraSuggestions?: string[];
    showQuickPool?: boolean;
  } = $props();

  let draft = $state('');
  let focused = $state(false);
  let highlightedIndex = $state(0);

  const selectedCanonicals = $derived(new Set(tags.map(tagCanonicalKey).filter(Boolean)));
  const cleanDraft = $derived(normalizeTag(draft));
  const draftCanonical = $derived(tagCanonicalKey(draft));

  const dropdownMatches = $derived<TagSuggestion[]>(
    draftCanonical ? rankTagSuggestions(store.tagDictionary, draft, tags, 6) : [],
  );

  const canCreateNew = $derived(
    Boolean(
      cleanDraft &&
      !selectedCanonicals.has(draftCanonical) &&
      !dropdownMatches.some((m) => m.canonical === draftCanonical),
    ),
  );

  const dropdownCount = $derived(dropdownMatches.length + (canCreateNew ? 1 : 0));
  const showDropdown = $derived(focused && cleanDraft.length > 0 && dropdownCount > 0);
  const safeHighlight = $derived(
    dropdownCount > 0 ? Math.min(highlightedIndex, dropdownCount - 1) : 0,
  );

  const quickSuggestions = $derived.by<string[]>(() => {
    if (!showQuickPool) return [];
    const seen = new Set(selectedCanonicals);
    const out: string[] = [];

    for (const raw of extraSuggestions) {
      const clean = normalizeTag(raw);
      const canonical = tagCanonicalKey(clean);
      if (canonical && !seen.has(canonical)) {
        seen.add(canonical);
        out.push(clean);
      }
      if (out.length >= 8) return out;
    }

    for (const entry of store.tagDictionary) {
      if (!seen.has(entry.canonical)) {
        seen.add(entry.canonical);
        out.push(entry.tag);
      }
      if (out.length >= 8) break;
    }
    return out;
  });

  function addTag(raw: string) {
    const clean = normalizeTag(raw);
    const canonical = tagCanonicalKey(clean);
    if (!canonical) {
      draft = '';
      return;
    }
    if (!selectedCanonicals.has(canonical)) {
      // Reuse existing canonical spelling from dictionary when available to prevent duplicates
      const existing = store.tagDictionary.find((e) => e.canonical === canonical);
      tags = [...tags, existing ? existing.tag : clean];
    }
    draft = '';
    highlightedIndex = 0;
  }

  function removeTag(tagToRemove: string) {
    const canonical = tagCanonicalKey(tagToRemove);
    tags = tags.filter((t) => tagCanonicalKey(t) !== canonical);
  }

  function commitCurrent() {
    if (showDropdown && safeHighlight < dropdownMatches.length) {
      addTag(dropdownMatches[safeHighlight]!.tag);
      return;
    }
    if (cleanDraft) {
      addTag(cleanDraft);
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === 'ArrowDown' && showDropdown) {
      event.preventDefault();
      highlightedIndex = (safeHighlight + 1) % dropdownCount;
      return;
    }
    if (event.key === 'ArrowUp' && showDropdown) {
      event.preventDefault();
      highlightedIndex = (safeHighlight - 1 + dropdownCount) % dropdownCount;
      return;
    }
    if (event.key === 'Escape' && showDropdown) {
      event.preventDefault();
      event.stopPropagation();
      draft = '';
      return;
    }
    if (event.key === 'Enter' || event.key === ',') {
      if (cleanDraft) {
        event.preventDefault();
        commitCurrent();
      }
      return;
    }
    if (event.key === 'Backspace' && draft.length === 0 && tags.length > 0) {
      tags = tags.slice(0, -1);
    }
  }
</script>

<div class="field tag-field">
  <label for={id}>{label}</label>

  {#if tags.length > 0}
    <div class="selected-tags" role="group" aria-label="Etiquetas seleccionadas">
      {#each tags as tag (tag)}
        <button
          type="button"
          class="tag-chip active"
          data-tone={store.getTagTone(tag) ?? undefined}
          aria-label={`Quitar etiqueta ${tag}`}
          onclick={() => removeTag(tag)}
        >
          <span>#{tag}</span>
          <Icon name="x" size={12} />
        </button>
      {/each}
    </div>
  {/if}

  <div class="tag-input-wrap">
    <div class="tag-input-row">
      <input
        {id}
        class="input"
        type="text"
        role="combobox"
        aria-expanded={showDropdown}
        aria-controls={`${id}-suggestions`}
        aria-autocomplete="list"
        aria-activedescendant={showDropdown ? `${id}-opt-${safeHighlight}` : undefined}
        autocomplete="off"
        bind:value={draft}
        {placeholder}
        onfocus={() => {
          focused = true;
          highlightedIndex = 0;
        }}
        onblur={() => {
          setTimeout(() => {
            focused = false;
          }, 140);
        }}
        oninput={() => {
          highlightedIndex = 0;
        }}
        onkeydown={handleKeydown}
      />
      <button
        type="button"
        class="btn"
        class:btn-soft={Boolean(cleanDraft)}
        disabled={!cleanDraft}
        onclick={commitCurrent}
      >
        <Icon name="plus" size={14} />
        <span>Agregar</span>
      </button>
    </div>

    {#if showDropdown}
      <div
        id={`${id}-suggestions`}
        class="tag-dropdown"
        role="listbox"
        aria-label="Sugerencias de etiquetas"
      >
        {#each dropdownMatches as match, idx (match.canonical)}
          <button
            id={`${id}-opt-${idx}`}
            type="button"
            role="option"
            aria-selected={safeHighlight === idx}
            class="tag-opt"
            class:highlighted={safeHighlight === idx}
            onmousedown={(e) => e.preventDefault()}
            onclick={() => addTag(match.tag)}
          >
            <span class="tag-opt-name">
              <Icon name="tag" size={13} />
              <span>#{match.tag}</span>
            </span>
            {#if match.count > 0}
              <span class="tag-opt-meta">{match.count}</span>
            {:else if match.fromCategory}
              <span class="tag-opt-meta">Categoría</span>
            {/if}
          </button>
        {/each}

        {#if canCreateNew}
          <button
            id={`${id}-opt-${dropdownMatches.length}`}
            type="button"
            role="option"
            aria-selected={safeHighlight === dropdownMatches.length}
            class="tag-opt create-opt"
            class:highlighted={safeHighlight === dropdownMatches.length}
            onmousedown={(e) => e.preventDefault()}
            onclick={() => addTag(cleanDraft)}
          >
            <span class="tag-opt-name">
              <Icon name="plus" size={13} />
              <span>Crear "#{cleanDraft}"</span>
            </span>
          </button>
        {/if}
      </div>
    {/if}
  </div>

  {#if quickSuggestions.length > 0 && !showDropdown}
    <div class="quick-pool" role="group" aria-label="Etiquetas sugeridas">
      {#each quickSuggestions as tag (tag)}
        <button
          type="button"
          class="tag-chip"
          data-tone={store.getTagTone(tag) ?? undefined}
          onclick={() => addTag(tag)}
        >
          <span>#{tag}</span>
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .selected-tags,
  .quick-pool {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .tag-input-wrap {
    position: relative;
  }

  .tag-input-row {
    display: flex;
    gap: 8px;
  }

  .tag-dropdown {
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    max-height: 210px;
    overflow-y: auto;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    box-shadow: var(--shadow-surface);
  }

  .tag-opt {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    padding: 8px 10px;
    border: none;
    border-bottom: 1px solid var(--border);
    background: transparent;
    text-align: left;
    font-size: 0.86rem;
    color: var(--text);
  }

  .tag-opt:last-child {
    border-bottom: none;
  }

  .tag-opt:hover,
  .tag-opt.highlighted {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .tag-opt-name {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-weight: 550;
  }

  .tag-opt-meta {
    font-size: 0.76rem;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }

  .create-opt {
    color: var(--accent);
  }

  .tag-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 9px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--muted);
    font-size: 0.8rem;
    font-weight: 500;
  }

  .tag-chip:hover {
    color: var(--text);
    border-color: var(--border-strong);
  }

  .tag-chip[data-tone] {
    border-color: var(--tone-border);
    background: var(--tone-soft);
    color: var(--tone-fg);
  }

  .tag-chip[data-tone]:hover {
    border-color: var(--tone-fg);
    color: var(--tone-fg);
  }

  .tag-chip.active {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .tag-chip[data-tone].active {
    border-color: var(--tone-fg);
    background: var(--tone-soft);
    color: var(--tone-fg);
    box-shadow: inset 0 0 0 1px var(--tone-fg);
    font-weight: 560;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .tag-chip {
      min-height: 44px;
      padding: 6px 12px;
      font-size: 0.85rem;
    }

    .tag-opt {
      min-height: 44px;
      padding: 10px 12px;
    }
  }
</style>
