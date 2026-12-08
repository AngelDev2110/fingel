<script lang="ts">
  import { resolveContainerTone, resolveIconTone } from '../../shared/colors';
  import { resolveContainerIconKey } from '../../shared/icons';
  import { normalizeSearch } from '../../shared/normalize';
  import { suggestForItemName } from '../../shared/suggest';
  import type { Category } from '../../shared/types';
  import { store } from '../lib/store.svelte';
  import Icon from './Icon.svelte';

  let {
    onCreateCategory,
    onEditCategoryKeywords,
    onSelectContainer,
    onSelectTag,
  }: {
    onCreateCategory: () => void;
    onEditCategoryKeywords: (category: Category) => void;
    onSelectContainer: (containerId: string) => void;
    onSelectTag: (tag: string) => void;
  } = $props();

  let probeName = $state('');
  let tagFilter = $state('');

  const validContainerIds = $derived(new Set(store.containerIndex.byId.keys()));

  const totalKeywordCount = $derived(
    store.activeCategories.reduce((sum, c) => sum + c.keywords.length, 0),
  );

  const categoriesWithRulesCount = $derived(
    store.activeCategories.filter((c) => c.keywords.length > 0).length,
  );

  const probeTrimmed = $derived(probeName.trim());
  const probeTooShort = $derived(
    probeTrimmed.length > 0 && normalizeSearch(probeTrimmed).length < 3,
  );

  const probeResult = $derived.by(() => {
    if (normalizeSearch(probeTrimmed).length < 3) return null;
    const res = suggestForItemName(
      probeTrimmed,
      store.activeCategories,
      store.activeItems,
      validContainerIds,
    );
    if (!res) return null;
    return {
      ...res,
      containerNode: res.containerId
        ? (store.containerIndex.byId.get(res.containerId) ?? null)
        : null,
    };
  });

  const showTagFilter = $derived(store.tagDictionary.length > 16);

  const filteredTags = $derived.by(() => {
    const q = normalizeSearch(tagFilter);
    if (!q) return store.tagDictionary;
    return store.tagDictionary.filter(
      (entry) => entry.canonical.includes(q) || normalizeSearch(entry.tag).includes(q),
    );
  });
</script>

<div class="sug-tab">
  <section class="sug-block" aria-labelledby="sug-probe-heading">
    <div class="block-head">
      <h2 id="sug-probe-heading" class="section-title">Probar sugerencia automática</h2>
    </div>
    <p class="section-lead muted">
      Escribe el nombre de un objeto para ver qué categoría, etiquetas y ubicación propondrá Findgel
      al guardarlo.
    </p>

    <div class="probe-surface">
      <div class="probe-input-row">
        <Icon name="search" size={15} class="muted" />
        <input
          type="search"
          bind:value={probeName}
          placeholder="Ej. Cable HDMI 2m, taladro..."
          aria-label="Nombre de objeto para probar sugerencia"
        />
        {#if probeName}
          <button
            type="button"
            class="probe-clear"
            aria-label="Limpiar prueba"
            onclick={() => (probeName = '')}
          >
            <Icon name="x" size={14} />
          </button>
        {/if}
      </div>

      {#if probeTooShort}
        <p class="probe-note muted" role="status" aria-live="polite">
          Escribe al menos 3 letras para evaluar las reglas y el historial.
        </p>
      {:else if probeResult}
        {@const probeTone = probeResult.category
          ? resolveIconTone(probeResult.category.icon)
          : 'cobalt'}
        {@const probeLocTone = probeResult.containerNode
          ? resolveContainerTone(probeResult.containerNode.container, store.containerIndex)
          : null}
        <div class="probe-result" data-tone={probeTone} role="status" aria-live="polite">
          <div class="probe-result-head">
            <div class="probe-match-lead">
              <span class="probe-match-icon fg-tone-badge" data-tone={probeTone}>
                <Icon
                  name={probeResult.category
                    ? resolveContainerIconKey(probeResult.category.icon)
                    : 'tag'}
                  size={15}
                />
              </span>
              <div class="probe-match-copy">
                <strong>
                  {probeResult.category ? probeResult.category.name : 'Sugerencia por historial'}
                </strong>
                <span class="muted probe-source">
                  {probeResult.source === 'category'
                    ? 'Coincidencia por regla de categoría'
                    : 'Aprendido de objetos similares en tu inventario'}
                </span>
              </div>
            </div>

            {#if probeResult.category}
              <button
                type="button"
                class="btn btn-sm"
                onclick={() => probeResult.category && onEditCategoryKeywords(probeResult.category)}
              >
                <Icon name="pencil" size={13} />
                <span>Editar reglas</span>
              </button>
            {/if}
          </div>

          <div class="probe-details">
            <div class="probe-detail-row">
              <span class="detail-label muted">Ubicación</span>
              {#if probeResult.containerNode}
                <button
                  type="button"
                  class="detail-link"
                  data-tone={probeLocTone ?? undefined}
                  onclick={() =>
                    probeResult.containerNode &&
                    onSelectContainer(probeResult.containerNode.container.id)}
                >
                  <Icon
                    name={resolveContainerIconKey(probeResult.containerNode.container.icon)}
                    size={13}
                  />
                  <span>{probeResult.containerNode.breadcrumb}</span>
                  <Icon name="arrow-up-right" size={12} />
                </button>
              {:else}
                <span class="muted">Sin ubicación sugerida todavía</span>
              {/if}
            </div>

            <div class="probe-detail-row">
              <span class="detail-label muted">Etiquetas</span>
              {#if probeResult.tags.length > 0}
                <div class="inline-tags">
                  {#each probeResult.tags as tag (tag)}
                    <button
                      type="button"
                      class="tag-chip-btn"
                      title={`Filtrar inventario por #${tag}`}
                      onclick={() => onSelectTag(tag)}
                    >
                      <span>#{tag}</span>
                    </button>
                  {/each}
                </div>
              {:else}
                <span class="muted">Sin etiquetas sugeridas</span>
              {/if}
            </div>
          </div>
        </div>
      {:else if probeTrimmed.length > 0}
        <p class="probe-note muted" role="status" aria-live="polite">
          Sin sugerencia automática para "{probeTrimmed}". Agrega palabras clave en una categoría
          abajo o guarda objetos parecidos para que Findgel aprenda.
        </p>
      {/if}
    </div>
  </section>

  <section class="sug-block" aria-labelledby="sug-rules-heading">
    <div class="block-head">
      <div class="head-title-group">
        <h2 id="sug-rules-heading" class="section-title">Reglas por palabra clave</h2>
        <span class="count-meta tabular">
          {categoriesWithRulesCount} de {store.activeCategories.length} con reglas · {totalKeywordCount}
          palabras
        </span>
      </div>
    </div>
    <p class="section-lead muted">
      Si el nombre del objeto incluye alguna de estas palabras clave, Findgel sugerirá esa categoría
      al instante.
    </p>

    {#if store.activeCategories.length === 0}
      <div class="empty-surface">
        <p class="empty-title">Sin reglas de categoría</p>
        <p class="muted empty-sub">
          Crea una categoría y define sus palabras clave para activar sugerencias automáticas.
        </p>
        <button type="button" class="btn btn-soft" onclick={onCreateCategory}>
          <Icon name="plus" size={14} />
          <span>Nueva categoría</span>
        </button>
      </div>
    {:else}
      <ul class="list-surface" aria-label="Palabras clave por categoría">
        {#each store.activeCategories as cat (cat.id)}
          {@const catTone = resolveIconTone(cat.icon)}
          <li class="rule-row">
            <div class="rule-row-top">
              <div class="rule-lead">
                <span class="row-icon fg-tone-badge" data-tone={catTone}>
                  <Icon name={resolveContainerIconKey(cat.icon)} size={14} />
                </span>
                <div class="rule-title-line">
                  <strong>{cat.name}</strong>
                  <span class="count-meta tabular">
                    {cat.keywords.length === 1 ? '1 palabra' : `${cat.keywords.length} palabras`}
                  </span>
                </div>
              </div>

              <button type="button" class="btn btn-sm" onclick={() => onEditCategoryKeywords(cat)}>
                <Icon name="pencil" size={13} />
                <span>Editar</span>
              </button>
            </div>

            <div class="rule-body">
              {#if cat.keywords.length > 0}
                <p class="kw-text">{cat.keywords.join(', ')}</p>
              {:else}
                <p class="kw-empty muted">Sin palabras clave configuradas</p>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="sug-block" aria-labelledby="sug-tags-heading">
    <div class="block-head">
      <div class="head-title-group">
        <h2 id="sug-tags-heading" class="section-title">Diccionario de etiquetas</h2>
        <span class="count-meta tabular">
          {store.tagDictionary.length === 1
            ? '1 etiqueta'
            : `${store.tagDictionary.length} etiquetas`}
        </span>
      </div>
    </div>
    <p class="section-lead muted">
      Alimenta el autocompletado al guardar objetos. Toca una etiqueta para ver esos objetos en el
      inventario.
    </p>

    {#if showTagFilter}
      <div class="filter-box">
        <Icon name="search" size={14} class="muted" />
        <input
          type="search"
          bind:value={tagFilter}
          placeholder="Filtrar etiquetas..."
          aria-label="Filtrar diccionario de etiquetas"
        />
        {#if tagFilter}
          <button
            type="button"
            class="probe-clear"
            aria-label="Limpiar filtro de etiquetas"
            onclick={() => (tagFilter = '')}
          >
            <Icon name="x" size={14} />
          </button>
        {/if}
      </div>
    {/if}

    {#if store.tagDictionary.length === 0}
      <div class="empty-surface">
        <p class="empty-title">Sin etiquetas registradas</p>
        <p class="muted empty-sub">
          Las etiquetas que uses en tus objetos o categorías aparecerán aquí automáticamente.
        </p>
      </div>
    {:else if filteredTags.length === 0}
      <div class="empty-surface">
        <p class="empty-title">Sin etiquetas para "{tagFilter.trim()}"</p>
        <button type="button" class="btn btn-sm" onclick={() => (tagFilter = '')}>
          <Icon name="x" size={13} />
          <span>Limpiar filtro</span>
        </button>
      </div>
    {:else}
      <ul class="list-surface tag-dict-list" aria-label="Etiquetas conocidas">
        {#each filteredTags as entry (entry.canonical)}
          <li class="tag-dict-row">
            <button
              type="button"
              class="tag-dict-btn"
              title={`Filtrar inventario por #${entry.tag}`}
              onclick={() => onSelectTag(entry.tag)}
            >
              <span class="tag-dict-lead">
                <Icon name="tag" size={13} class="muted" />
                <strong>#{entry.tag}</strong>
              </span>
              <span class="tag-dict-meta tabular">
                {#if entry.count > 0 && entry.fromCategory}
                  {entry.count === 1 ? '1 objeto' : `${entry.count} objetos`} · categoría
                {:else if entry.count > 0}
                  {entry.count === 1 ? '1 objeto' : `${entry.count} objetos`}
                {:else}
                  Predefinida en categoría
                {/if}
                <Icon name="arrow-up-right" size={13} />
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
</div>

<style>
  .sug-tab {
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .sug-block {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .block-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px 12px;
  }

  .head-title-group {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 10px;
  }

  .section-title {
    margin: 0;
    font-size: 0.98rem;
    font-weight: 620;
    color: var(--text);
  }

  .section-lead {
    margin: -4px 0 0;
    font-size: 0.86rem;
    max-width: 68ch;
  }

  .count-meta {
    font-size: 0.81rem;
    font-weight: 500;
    color: var(--muted);
  }

  .tabular {
    font-variant-numeric: tabular-nums;
  }

  .btn-sm {
    min-height: 32px;
    padding: 4px 10px;
    font-size: 0.83rem;
  }

  .probe-surface {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border-control);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-surface);
    overflow: hidden;
    transition:
      border-color 120ms ease,
      box-shadow 120ms ease;
  }

  .probe-surface:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 24%, transparent);
  }

  .probe-input-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 12px;
    min-height: 44px;
  }

  .probe-input-row input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    padding: 9px 0;
    font-size: 0.92rem;
    outline: none;
  }

  .probe-input-row input::-webkit-search-cancel-button {
    display: none;
  }

  .probe-clear {
    width: 28px;
    height: 28px;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--muted);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .probe-clear:hover {
    color: var(--text);
  }

  .probe-note {
    margin: 0;
    padding: 10px 14px;
    border-top: 1px solid var(--border);
    background: var(--bg);
    font-size: 0.84rem;
  }

  .probe-result {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px;
    border-top: 1px solid var(--tone-border, var(--border));
    background: var(--tone-soft, var(--bg));
  }

  .probe-result-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
  }

  .probe-match-lead {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    min-width: 0;
  }

  .probe-match-icon {
    width: 28px;
    height: 28px;
    flex-shrink: 0;
  }

  .probe-match-copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .probe-match-copy strong {
    font-size: 0.9rem;
    font-weight: 600;
  }

  .probe-source {
    font-size: 0.78rem;
  }

  .probe-details {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 2px;
    font-size: 0.84rem;
  }

  .probe-detail-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
  }

  .detail-label {
    min-width: 72px;
    font-size: 0.79rem;
    font-weight: 550;
  }

  .detail-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 7px;
    border: 1px solid var(--tone-border, var(--border));
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--tone-fg, var(--text));
    font-size: 0.82rem;
    font-weight: 540;
  }

  .detail-link:hover {
    border-color: var(--tone-fg, var(--accent));
    background: var(--tone-soft, var(--accent-soft));
  }

  .inline-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .tag-chip-btn {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    font-size: 0.79rem;
    font-weight: 500;
  }

  .tag-chip-btn:hover {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .list-surface {
    list-style: none;
    margin: 0;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-surface);
    overflow: hidden;
  }

  .rule-row {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 11px 14px;
    border-bottom: 1px solid var(--border);
  }

  .rule-row:last-child {
    border-bottom: none;
  }

  .rule-row-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
  }

  .rule-lead {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    min-width: 0;
    flex: 1;
  }

  .row-icon {
    width: 26px;
    height: 26px;
    flex-shrink: 0;
  }

  .rule-body {
    padding-left: 36px;
    min-width: 0;
  }

  .rule-title-line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 8px;
  }

  .rule-title-line strong {
    font-size: 0.91rem;
    font-weight: 580;
  }

  .kw-text,
  .kw-empty {
    margin: 0;
    font-size: 0.81rem;
    line-height: 1.45;
    overflow-wrap: anywhere;
  }

  .kw-text {
    color: var(--muted);
  }

  .filter-box {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px;
    min-height: 38px;
    border: 1px solid var(--border-control);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }

  .filter-box:focus-within {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 24%, transparent);
  }

  .filter-box input {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    padding: 7px 0;
    font-size: 0.88rem;
    outline: none;
  }

  .filter-box input::-webkit-search-cancel-button {
    display: none;
  }

  .tag-dict-row {
    border-bottom: 1px solid var(--border);
  }

  .tag-dict-row:last-child {
    border-bottom: none;
  }

  .tag-dict-btn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    padding: 10px 14px;
    border: none;
    background: transparent;
    text-align: left;
    transition: background-color 100ms ease;
  }

  .tag-dict-btn:hover {
    background: var(--surface-elev);
  }

  .tag-dict-lead {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .tag-dict-lead strong {
    font-size: 0.89rem;
    font-weight: 560;
    color: var(--text);
  }

  .tag-dict-meta {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.79rem;
    color: var(--muted);
    flex-shrink: 0;
  }

  .tag-dict-btn:hover .tag-dict-meta {
    color: var(--accent);
  }

  .empty-surface {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 8px;
    padding: 26px 18px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
  }

  .empty-title {
    margin: 0;
    font-size: 0.94rem;
    font-weight: 600;
  }

  .empty-sub {
    margin: 0;
    font-size: 0.85rem;
    max-width: 46ch;
  }

  @media (pointer: coarse), (max-width: 767px) {
    .btn-sm {
      min-height: 40px;
      padding: 6px 12px;
      font-size: 0.85rem;
    }

    .probe-input-row,
    .filter-box {
      min-height: 44px;
    }

    .probe-input-row input,
    .filter-box input {
      font-size: 16px;
    }

    .tag-dict-btn {
      min-height: 44px;
      padding: 10px 12px;
    }

    .rule-row {
      padding: 11px 12px;
    }
  }
</style>
