<script lang="ts">
  import { tagCanonicalKey } from '../../shared/presets';
  import { rankTagSuggestions } from '../../shared/suggest';
  import { store } from '../lib/store.svelte';
  import Icon from './Icon.svelte';

  let {
    inputEl = $bindable<HTMLInputElement | null>(null),
    onFocusFirstResult,
  }: {
    inputEl?: HTMLInputElement | null;
    onFocusFirstResult?: () => void;
  } = $props();

  const isMac =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent);

  let focused = $state(false);
  let highlightedIndex = $state(0);

  // Detect active `#tag` token at the end of the search input for live tag search autocomplete
  const activeHashToken = $derived.by<string | null>(() => {
    const match = store.query.match(/(?:^|\s)(#[^\s]*)$/);
    return match ? (match[1] ?? null) : null;
  });

  const tagMatches = $derived.by(() => {
    if (activeHashToken === null) return [];
    const partial = activeHashToken.slice(1);
    const pool = store.usedTags.length > 0 ? store.usedTags : store.tagDictionary;
    return rankTagSuggestions(pool, partial, [], 6);
  });

  const showTagMenu = $derived(focused && activeHashToken !== null && tagMatches.length > 0);
  const safeIndex = $derived(
    tagMatches.length > 0 ? Math.min(highlightedIndex, tagMatches.length - 1) : 0,
  );

  function pickTagSuggestion(tag: string) {
    const clean = tagCanonicalKey(tag) ? tag : '';
    if (!clean) return;
    store.query = store.query.replace(/(^|\s)#[^\s]*$/, `$1#${clean} `);
    highlightedIndex = 0;
    inputEl?.focus();
  }

  function onKeydown(event: KeyboardEvent) {
    if (showTagMenu) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        highlightedIndex = (safeIndex + 1) % tagMatches.length;
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        highlightedIndex = (safeIndex - 1 + tagMatches.length) % tagMatches.length;
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        const chosen = tagMatches[safeIndex];
        if (chosen) {
          event.preventDefault();
          pickTagSuggestion(chosen.tag);
          return;
        }
      }
    }

    if (
      !showTagMenu &&
      (event.key === 'ArrowDown' || (event.key === 'Enter' && store.query.trim().length > 0))
    ) {
      if (store.visibleItems.length > 0 && onFocusFirstResult) {
        event.preventDefault();
        onFocusFirstResult();
        return;
      }
    }

    if (event.key === 'Escape' && store.query) {
      event.preventDefault();
      store.query = '';
    }
  }
</script>

<div class="search-wrap">
  <div class="search-bar" class:has-query={store.query.length > 0} role="search">
    <span class="search-icon" class:active={focused || store.query.length > 0}>
      <Icon name="search" size={16} />
    </span>
    <label for="findgel-search-input" class="sr-only">
      Buscar objetos, etiquetas o ubicaciones
    </label>
    <input
      id="findgel-search-input"
      bind:this={inputEl}
      bind:value={store.query}
      type="search"
      role="combobox"
      aria-expanded={showTagMenu}
      aria-controls="findgel-search-tags"
      aria-autocomplete="list"
      aria-activedescendant={showTagMenu && tagMatches[safeIndex]
        ? `findgel-search-tag-${safeIndex}`
        : undefined}
      autocomplete="off"
      autocorrect="off"
      spellcheck="false"
      enterkeyhint="search"
      placeholder="Buscar objetos, #etiquetas o ubicaciones..."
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
      onkeydown={onKeydown}
    />

    {#if store.query.length > 0}
      <button
        type="button"
        class="clear-btn"
        title="Limpiar búsqueda"
        aria-label="Limpiar búsqueda"
        onclick={() => {
          store.query = '';
          inputEl?.focus();
        }}
      >
        <Icon name="x" size={15} />
      </button>
    {:else}
      <kbd class="kbd-hint" aria-hidden="true">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
    {/if}
  </div>

  {#if showTagMenu}
    <div
      id="findgel-search-tags"
      class="search-tag-menu"
      role="listbox"
      aria-label="Buscar por etiqueta"
    >
      {#each tagMatches as match, idx (match.canonical)}
        <button
          id={`findgel-search-tag-${idx}`}
          type="button"
          role="option"
          aria-selected={safeIndex === idx}
          class="search-tag-opt"
          class:highlighted={safeIndex === idx}
          onmousedown={(e) => e.preventDefault()}
          onclick={() => pickTagSuggestion(match.tag)}
        >
          <span class="opt-lead">
            <Icon name="tag" size={13} />
            <span>#{match.tag}</span>
          </span>
          {#if match.count > 0}
            <span class="opt-count">{match.count}</span>
          {/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .search-wrap {
    position: relative;
  }

  .search-bar {
    display: flex;
    align-items: center;
    gap: 9px;
    min-height: 42px;
    padding: 0 10px 0 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-control);
    background: var(--surface);
    box-shadow: var(--shadow-surface);
    transition:
      border-color 120ms ease,
      box-shadow 120ms ease;
  }

  .search-bar:hover {
    border-color: var(--text);
  }

  .search-bar.has-query {
    border-color: color-mix(in srgb, var(--accent) 55%, var(--border-control));
  }

  .search-bar:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 22%, transparent);
  }

  .search-icon {
    display: inline-flex;
    color: var(--muted);
    flex-shrink: 0;
    transition: color 120ms ease;
  }

  .search-icon.active {
    color: var(--accent);
  }

  .search-bar input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    padding: 9px 0;
    font-size: 1rem;
    outline: none;
  }

  .search-bar input::-webkit-search-cancel-button {
    display: none;
  }

  .clear-btn {
    width: 34px;
    height: 34px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .search-tag-menu {
    position: absolute;
    left: 0;
    right: 0;
    top: calc(100% + 4px);
    z-index: 25;
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-modal);
    overflow: hidden;
  }

  .search-tag-opt {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    padding: 9px 12px;
    border: none;
    border-bottom: 1px solid var(--border);
    background: transparent;
    text-align: left;
    font-size: 0.88rem;
    color: var(--text);
  }

  .search-tag-opt:last-child {
    border-bottom: none;
  }

  .search-tag-opt:hover,
  .search-tag-opt.highlighted {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .opt-lead {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-weight: 550;
  }

  .opt-count {
    font-size: 0.78rem;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .search-bar {
      min-height: 46px;
    }

    .search-bar input {
      font-size: 16px;
    }

    .clear-btn {
      width: 44px;
      height: 44px;
    }

    .search-tag-opt {
      min-height: 44px;
    }
  }

  .clear-btn:hover {
    background: var(--surface-elev);
    color: var(--text);
  }

  .kbd-hint {
    display: none;
    padding: 2px 6px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 0.72rem;
    flex-shrink: 0;
  }

  @media (min-width: 768px) {
    .kbd-hint {
      display: inline-block;
    }
  }
</style>
