<script lang="ts">
  import { resolveIconTone } from '../../shared/colors';
  import {
    CONTAINER_ICON_GROUPS,
    CONTAINER_ICON_OPTIONS,
    type ContainerIconGroup,
    type ContainerIconKey,
  } from '../../shared/icons';
  import { normalizeSearch } from '../../shared/normalize';
  import Icon from './Icon.svelte';

  let {
    value = $bindable<ContainerIconKey>('box'),
    name = 'fg-icon',
    label = 'Ícono',
  }: {
    value: ContainerIconKey;
    name?: string;
    label?: string;
  } = $props();

  let query = $state('');
  let activeGroup = $state<ContainerIconGroup | 'all'>('all');

  const labelId = $derived(`${name}-label`);

  const selectedOption = $derived(
    CONTAINER_ICON_OPTIONS.find((opt) => opt.key === value) ?? CONTAINER_ICON_OPTIONS[0],
  );
  const selectedTone = $derived(resolveIconTone(selectedOption.key));

  const filteredOptions = $derived.by(() => {
    const q = normalizeSearch(query);
    if (q) {
      return CONTAINER_ICON_OPTIONS.filter((opt) => {
        if (normalizeSearch(opt.label).includes(q)) return true;
        if (opt.key.includes(q)) return true;
        return opt.keywords.some((kw) => normalizeSearch(kw).includes(q));
      });
    }
    if (activeGroup === 'all') return CONTAINER_ICON_OPTIONS;
    return CONTAINER_ICON_OPTIONS.filter((opt) => opt.group === activeGroup);
  });

  export function reset() {
    query = '';
    activeGroup = 'all';
  }
</script>

<div class="field icon-picker" role="group" aria-labelledby={labelId}>
  <div class="picker-head">
    <span id={labelId} class="field-label">{label}</span>
    <span class="selected-preview" data-tone={selectedTone} title={selectedOption.label}>
      <Icon name={selectedOption.key} size={14} />
      <span>{selectedOption.label}</span>
    </span>
  </div>

  <div class="picker-panel">
    <div class="picker-search">
      <Icon name="search" size={14} class="muted" />
      <input
        type="search"
        bind:value={query}
        placeholder="Buscar ícono (cocina, cable...)"
        aria-label="Buscar ícono"
        onkeydown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
          }
        }}
      />
      {#if query}
        <button
          type="button"
          class="picker-clear"
          aria-label="Limpiar búsqueda de íconos"
          onclick={() => (query = '')}
        >
          <Icon name="x" size={13} />
        </button>
      {/if}
    </div>

    {#if !query.trim()}
      <div class="picker-groups" role="group" aria-label="Grupos de íconos">
        <button
          type="button"
          class="group-btn"
          class:active={activeGroup === 'all'}
          aria-pressed={activeGroup === 'all'}
          onclick={() => (activeGroup = 'all')}
        >
          Todos
        </button>
        {#each CONTAINER_ICON_GROUPS as group (group.id)}
          <button
            type="button"
            class="group-btn"
            class:active={activeGroup === group.id}
            aria-pressed={activeGroup === group.id}
            onclick={() => (activeGroup = group.id)}
          >
            {group.label}
          </button>
        {/each}
      </div>
    {/if}

    <div class="picker-scroll">
      {#if filteredOptions.length === 0}
        <div class="picker-empty">
          <span class="muted">Sin íconos para "{query.trim()}"</span>
          <button
            type="button"
            class="reset-link"
            onclick={() => {
              query = '';
              activeGroup = 'all';
            }}
          >
            Ver todos
          </button>
        </div>
      {:else}
        <div class="icon-grid" role="radiogroup" aria-labelledby={labelId}>
          {#each filteredOptions as opt (opt.key)}
            {@const optTone = resolveIconTone(opt.key)}
            <label
              title={opt.label}
              class="icon-opt"
              class:selected={value === opt.key}
              data-tone={optTone}
            >
              <input
                type="radio"
                class="sr-only"
                {name}
                value={opt.key}
                checked={value === opt.key}
                onchange={() => (value = opt.key)}
              />
              <Icon name={opt.key} size={17} />
              <span class="sr-only">{opt.label}</span>
            </label>
          {/each}
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  .icon-picker {
    width: 100%;
    min-width: 0;
    max-width: 100%;
  }

  .picker-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }

  .field-label {
    font-size: 0.82rem;
    font-weight: 600;
    color: var(--muted);
    flex-shrink: 0;
  }

  .selected-preview {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    font-size: 0.79rem;
    font-weight: 560;
    color: var(--tone-fg, var(--accent));
  }

  .selected-preview span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .picker-panel {
    display: flex;
    flex-direction: column;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--bg);
    overflow: hidden;
  }

  .picker-search {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    padding: 0 9px;
    min-height: 36px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
    transition:
      border-color 120ms ease,
      box-shadow 120ms ease;
  }

  .picker-search:focus-within {
    border-bottom-color: var(--accent);
    box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--accent) 32%, transparent);
  }

  .picker-search input {
    flex: 1;
    min-width: 0;
    width: 100%;
    border: none;
    background: transparent;
    padding: 6px 0;
    font-size: 0.84rem;
    outline: none;
  }

  .picker-search input::-webkit-search-cancel-button {
    display: none;
  }

  .picker-clear {
    width: 24px;
    height: 24px;
    padding: 0;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--muted);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .picker-clear:hover {
    color: var(--text);
  }

  .picker-groups {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    min-width: 0;
    max-width: 100%;
    padding: 6px 8px;
    border-bottom: 1px solid var(--border);
  }

  .group-btn {
    padding: 3px 8px;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--muted);
    font-size: 0.77rem;
    font-weight: 540;
    white-space: nowrap;
    transition:
      background-color 100ms ease,
      color 100ms ease,
      border-color 100ms ease;
  }

  .group-btn:hover {
    color: var(--text);
    background: var(--surface);
  }

  .group-btn.active {
    border-color: color-mix(in srgb, var(--accent) 32%, var(--border));
    background: var(--accent-soft);
    color: var(--accent);
    font-weight: 600;
  }

  .picker-scroll {
    width: 100%;
    min-width: 0;
    max-height: 176px;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 8px;
  }

  .icon-grid {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 6px;
    width: 100%;
    min-width: 0;
  }

  @media (max-width: 520px) {
    .icon-grid {
      grid-template-columns: repeat(6, minmax(0, 1fr));
    }
  }

  @media (max-width: 400px) {
    .icon-grid {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
  }

  .icon-opt {
    min-width: 0;
    height: 38px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--muted);
    display: grid;
    place-items: center;
    cursor: pointer;
    transition:
      border-color 100ms ease,
      background-color 100ms ease,
      color 100ms ease;
  }

  .icon-opt:has(:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .icon-opt:hover {
    color: var(--tone-fg, var(--text));
    border-color: var(--tone-border, var(--border-strong));
    background: var(--tone-soft, var(--surface));
  }

  .icon-opt.selected {
    border-color: var(--tone-fg, var(--accent));
    background: var(--tone-soft, var(--accent-soft));
    color: var(--tone-fg, var(--accent));
  }

  .picker-empty {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 4px;
    font-size: 0.82rem;
  }

  .reset-link {
    border: none;
    background: transparent;
    padding: 2px 4px;
    color: var(--accent);
    font-size: 0.82rem;
    font-weight: 560;
    flex-shrink: 0;
  }

  .reset-link:hover {
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .picker-search {
      min-height: 44px;
    }

    .picker-search input {
      font-size: 16px;
    }

    .group-btn {
      min-height: 32px;
      padding: 4px 9px;
      font-size: 0.79rem;
    }

    .picker-scroll {
      max-height: 196px;
    }

    .icon-opt {
      height: 44px;
    }
  }
</style>
