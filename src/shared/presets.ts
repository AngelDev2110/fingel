import type { ContainerIconKey } from './icons';
import { normalizeSearch, stripDiacritics } from './normalize';
import type { Category } from './types';

export interface CategoryPresetDefinition {
  id: string;
  name: string;
  icon: ContainerIconKey;
  defaultTags: string[];
  keywords: string[];
  sortOrder: number;
}

export interface StarterLocationTemplate {
  key: string;
  name: string;
  parentKey: string | null;
  icon: ContainerIconKey;
  linkedCategoryId?: string;
}

export interface StarterLocationGroup {
  root: StarterLocationTemplate;
  children: StarterLocationTemplate[];
}

export function normalizeTag(raw: string): string {
  return raw
    .replace(/^#+/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9áéíóúüñ_-]/g, '')
    .slice(0, 32);
}

export function tagCanonicalKey(tag: string): string {
  return stripDiacritics(normalizeTag(tag));
}

export function normalizeKeywordList(input: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    const clean = stripDiacritics(raw).toLowerCase().replace(/\s+/g, ' ').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export const DEFAULT_CATEGORY_PRESETS: readonly CategoryPresetDefinition[] = [
  {
    id: 'preset-cables',
    name: 'Cables y cargadores',
    icon: 'cable',
    defaultTags: ['cables', 'cargadores'],
    keywords: [
      'cable',
      'hdmi',
      'usb',
      'cargador',
      'adaptador',
      'extensor',
      'corriente',
      'ethernet',
      'displayport',
      'lightning',
      'regleta',
      'eliminador',
    ],
    sortOrder: 1,
  },
  {
    id: 'preset-herramientas',
    name: 'Herramientas',
    icon: 'wrench',
    defaultTags: ['herramientas', 'ferreteria'],
    keywords: [
      'desarmador',
      'destornillador',
      'martillo',
      'pinzas',
      'llave',
      'taladro',
      'broca',
      'tornillo',
      'clavo',
      'cinta',
      'nivel',
      'flexometro',
      'metro',
      'llave allen',
      'cutter',
      'navaja',
    ],
    sortOrder: 2,
  },
  {
    id: 'preset-electronica',
    name: 'Electrónica',
    icon: 'cpu',
    defaultTags: ['electronica', 'tech'],
    keywords: [
      'mouse',
      'teclado',
      'audifonos',
      'bateria',
      'pila',
      'memoria',
      'ssd',
      'disco',
      'hub',
      'control',
      'camara',
      'bocina',
      'router',
      'microfono',
      'webcam',
    ],
    sortOrder: 3,
  },
  {
    id: 'preset-documentos',
    name: 'Documentos y llaves',
    icon: 'folder',
    defaultTags: ['documentos', 'importante'],
    keywords: [
      'pasaporte',
      'factura',
      'garantia',
      'llave',
      'llaves',
      'acta',
      'contrato',
      'recibo',
      'manual',
      'poliza',
      'tarjeta',
      'carpeta',
      'ine',
      'visa',
    ],
    sortOrder: 4,
  },
  {
    id: 'preset-ropa',
    name: 'Ropa y accesorios',
    icon: 'shirt',
    defaultTags: ['ropa', 'accesorios'],
    keywords: [
      'chamarra',
      'tenis',
      'gorra',
      'lentes',
      'reloj',
      'cinturon',
      'bufanda',
      'mochila',
      'cartera',
      'sueter',
      'guantes',
    ],
    sortOrder: 5,
  },
  {
    id: 'preset-hogar',
    name: 'Hogar y cocina',
    icon: 'home',
    defaultTags: ['hogar', 'cocina'],
    keywords: [
      'foco',
      'filtro',
      'vela',
      'termo',
      'tupper',
      'sarten',
      'mantel',
      'linterna',
      'tijeras',
      'pegamento',
      'pilas',
    ],
    sortOrder: 6,
  },
  {
    id: 'preset-auto',
    name: 'Auto y movilidad',
    icon: 'car',
    defaultTags: ['auto', 'movilidad'],
    keywords: [
      'gato',
      'fusible',
      'bomba',
      'casco',
      'candado',
      'aceite',
      'limpiador',
      'llanta',
      'reflejante',
      'bicicleta',
    ],
    sortOrder: 7,
  },
  {
    id: 'preset-salud',
    name: 'Salud y botiquín',
    icon: 'briefcase',
    defaultTags: ['salud', 'botiquin'],
    keywords: [
      'termometro',
      'venda',
      'gasa',
      'medicina',
      'pastilla',
      'alcohol',
      'curita',
      'cubrebocas',
      'oximetro',
      'gel',
    ],
    sortOrder: 8,
  },
];

export const STARTER_HOME_LOCATIONS: readonly StarterLocationTemplate[] = [
  {
    key: 'escritorio',
    name: 'Escritorio',
    parentKey: null,
    icon: 'cpu',
    linkedCategoryId: 'preset-electronica',
  },
  {
    key: 'cajon-cables',
    name: 'Cajón de cables',
    parentKey: 'escritorio',
    icon: 'cable',
    linkedCategoryId: 'preset-cables',
  },
  { key: 'recamara', name: 'Recámara', parentKey: null, icon: 'bed' },
  {
    key: 'closet',
    name: 'Clóset',
    parentKey: 'recamara',
    icon: 'shirt',
    linkedCategoryId: 'preset-ropa',
  },
  {
    key: 'cajon-documentos',
    name: 'Cajón de documentos',
    parentKey: 'recamara',
    icon: 'folder',
    linkedCategoryId: 'preset-documentos',
  },
  {
    key: 'cocina',
    name: 'Cocina',
    parentKey: null,
    icon: 'home',
    linkedCategoryId: 'preset-hogar',
  },
  {
    key: 'cochera',
    name: 'Cochera',
    parentKey: null,
    icon: 'car',
    linkedCategoryId: 'preset-auto',
  },
  {
    key: 'caja-herramientas',
    name: 'Caja de herramientas',
    parentKey: 'cochera',
    icon: 'wrench',
    linkedCategoryId: 'preset-herramientas',
  },
  {
    key: 'botiquin',
    name: 'Botiquín',
    parentKey: null,
    icon: 'briefcase',
    linkedCategoryId: 'preset-salud',
  },
];

export function createInitialCategories(now = Date.now()): Category[] {
  return DEFAULT_CATEGORY_PRESETS.map((preset) => ({
    id: preset.id,
    name: preset.name,
    icon: preset.icon,
    defaultContainerId: null,
    defaultTags: [...preset.defaultTags],
    keywords: [...preset.keywords],
    sortOrder: preset.sortOrder,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  }));
}

export function groupStarterHomeLocations(
  templates: readonly StarterLocationTemplate[] = STARTER_HOME_LOCATIONS,
): StarterLocationGroup[] {
  const roots = templates.filter((t) => t.parentKey === null);
  const byParent = new Map<string, StarterLocationTemplate[]>();
  for (const tpl of templates) {
    if (tpl.parentKey !== null) {
      const list = byParent.get(tpl.parentKey) ?? [];
      list.push(tpl);
      byParent.set(tpl.parentKey, list);
    }
  }
  return roots.map((root) => ({
    root,
    children: byParent.get(root.key) ?? [],
  }));
}

export function findMissingPresetCategories(
  activeCategories: readonly Category[],
): CategoryPresetDefinition[] {
  const activeIds = new Set(activeCategories.map((c) => c.id));
  const activeNames = new Set(activeCategories.map((c) => normalizeSearch(c.name)));
  return DEFAULT_CATEGORY_PRESETS.filter(
    (preset) => !activeIds.has(preset.id) && !activeNames.has(normalizeSearch(preset.name)),
  );
}
