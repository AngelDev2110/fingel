export type ContainerIconGroup = 'storage' | 'rooms' | 'tech' | 'tools' | 'kitchen' | 'personal';

export const CONTAINER_ICON_GROUPS: ReadonlyArray<{ id: ContainerIconGroup; label: string }> = [
  { id: 'storage', label: 'Almacén' },
  { id: 'rooms', label: 'Espacios' },
  { id: 'tech', label: 'Tech' },
  { id: 'tools', label: 'Herramientas' },
  { id: 'kitchen', label: 'Cocina' },
  { id: 'personal', label: 'Personal' },
];

export const CONTAINER_ICON_OPTIONS = [
  // Almacén (10)
  { key: 'box', label: 'Caja', group: 'storage', keywords: ['contenedor', 'carton', 'guardar'] },
  {
    key: 'package',
    label: 'Paquete',
    group: 'storage',
    keywords: ['envio', 'caja cerrada', 'envuelto'],
  },
  {
    key: 'archive',
    label: 'Clóset o cajón',
    group: 'storage',
    keywords: ['cajon', 'gabinete', 'archivero', 'mueble'],
  },
  {
    key: 'briefcase',
    label: 'Maletín o estuche',
    group: 'storage',
    keywords: ['portafolio', 'estuche', 'trabajo'],
  },
  {
    key: 'backpack',
    label: 'Mochila o bolsa',
    group: 'storage',
    keywords: ['morral', 'escuela', 'excursion'],
  },
  {
    key: 'shopping-basket',
    label: 'Canasta',
    group: 'storage',
    keywords: ['cesta', 'despensa', 'mercado'],
  },
  {
    key: 'shopping-bag',
    label: 'Bolsa',
    group: 'storage',
    keywords: ['compras', 'bolsa', 'tienda'],
  },
  {
    key: 'luggage',
    label: 'Maleta o viaje',
    group: 'storage',
    keywords: ['equipaje', 'vacaciones', 'viaje'],
  },
  {
    key: 'folder',
    label: 'Carpeta',
    group: 'storage',
    keywords: ['documentos', 'papeles', 'archivos'],
  },
  {
    key: 'warehouse',
    label: 'Bodega o almacén',
    group: 'storage',
    keywords: ['cuarto util', 'almacen', 'deposito'],
  },

  // Espacios (12)
  {
    key: 'home',
    label: 'Casa o zona',
    group: 'rooms',
    keywords: ['hogar', 'cuarto', 'habitacion'],
  },
  { key: 'bed', label: 'Recámara', group: 'rooms', keywords: ['dormitorio', 'cama', 'habitacion'] },
  {
    key: 'sofa',
    label: 'Sala o sillón',
    group: 'rooms',
    keywords: ['living', 'estancia', 'mueble'],
  },
  {
    key: 'armchair',
    label: 'Estudio o lectura',
    group: 'rooms',
    keywords: ['sillon', 'oficina', 'descanso'],
  },
  {
    key: 'lamp',
    label: 'Iluminación o buró',
    group: 'rooms',
    keywords: ['lampara', 'luz', 'mesa'],
  },
  {
    key: 'bath',
    label: 'Baño',
    group: 'rooms',
    keywords: ['ducha', 'regadera', 'aseo', 'toallas'],
  },
  {
    key: 'door-open',
    label: 'Entrada o pasillo',
    group: 'rooms',
    keywords: ['recibidor', 'puerta', 'vestibulo'],
  },
  {
    key: 'washing-machine',
    label: 'Lavandería',
    group: 'rooms',
    keywords: ['lavadora', 'ropa sucia', 'cuarto lavado'],
  },
  {
    key: 'car',
    label: 'Cochera o auto',
    group: 'rooms',
    keywords: ['garage', 'estacionamiento', 'coche', 'carro'],
  },
  {
    key: 'sprout',
    label: 'Jardín o patio',
    group: 'rooms',
    keywords: ['plantas', 'terraza', 'macetas', 'exterior'],
  },
  {
    key: 'tent',
    label: 'Camping o exterior',
    group: 'rooms',
    keywords: ['campamento', 'aire libre', 'acampada'],
  },
  {
    key: 'umbrella',
    label: 'Lluvia o playa',
    group: 'rooms',
    keywords: ['paraguas', 'sombrilla', 'intemperie'],
  },

  // Tech (16)
  {
    key: 'cable',
    label: 'Cables',
    group: 'tech',
    keywords: ['hdmi', 'usb', 'extensor', 'alambre'],
  },
  {
    key: 'plug',
    label: 'Cargadores y enchufes',
    group: 'tech',
    keywords: ['corriente', 'adaptador', 'eliminador'],
  },
  {
    key: 'usb',
    label: 'USB y memorias',
    group: 'tech',
    keywords: ['pendrive', 'flash', 'sd', 'almacenamiento'],
  },
  {
    key: 'cpu',
    label: 'Electrónica',
    group: 'tech',
    keywords: ['componentes', 'tech', 'hardware', 'pc'],
  },
  {
    key: 'laptop',
    label: 'Laptop o cómputo',
    group: 'tech',
    keywords: ['computadora', 'portatil', 'macbook'],
  },
  {
    key: 'monitor',
    label: 'Escritorio o pantalla',
    group: 'tech',
    keywords: ['pc', 'oficina', 'display'],
  },
  {
    key: 'smartphone',
    label: 'Celular y accesorios',
    group: 'tech',
    keywords: ['telefono', 'iphone', 'movil', 'funda'],
  },
  {
    key: 'tv',
    label: 'Televisión',
    group: 'tech',
    keywords: ['pantalla', 'streaming', 'control', 'cine'],
  },
  {
    key: 'headphones',
    label: 'Audífonos',
    group: 'tech',
    keywords: ['auriculares', 'audio', 'musica'],
  },
  {
    key: 'speaker',
    label: 'Bocinas y sonido',
    group: 'tech',
    keywords: ['altavoz', 'audio', 'estereo'],
  },
  {
    key: 'camera',
    label: 'Foto o video',
    group: 'tech',
    keywords: ['camara', 'lentes', 'tripie', 'gopro'],
  },
  {
    key: 'gamepad-2',
    label: 'Videojuegos',
    group: 'tech',
    keywords: ['consola', 'switch', 'control', 'gaming'],
  },
  {
    key: 'router',
    label: 'Red o Wi-Fi',
    group: 'tech',
    keywords: ['modem', 'internet', 'ethernet'],
  },
  {
    key: 'hard-drive',
    label: 'Discos y respaldos',
    group: 'tech',
    keywords: ['ssd', 'hdd', 'backup', 'memoria'],
  },
  {
    key: 'battery-charging',
    label: 'Pilas y baterías',
    group: 'tech',
    keywords: ['powerbank', 'recargables', 'energia'],
  },
  {
    key: 'printer',
    label: 'Impresora y tintas',
    group: 'tech',
    keywords: ['papel', 'hojas', 'escaner', 'toner'],
  },

  // Herramientas (8)
  {
    key: 'wrench',
    label: 'Herramientas',
    group: 'tools',
    keywords: ['llave', 'ferreteria', 'reparacion'],
  },
  {
    key: 'toolbox',
    label: 'Caja de herramientas',
    group: 'tools',
    keywords: ['taller', 'kit', 'mantenimiento'],
  },
  {
    key: 'hammer',
    label: 'Martillo y carpintería',
    group: 'tools',
    keywords: ['clavos', 'madera', 'construccion'],
  },
  {
    key: 'drill',
    label: 'Taladro y eléctricas',
    group: 'tools',
    keywords: ['brocas', 'atornillador', 'motor'],
  },
  {
    key: 'screwdriver',
    label: 'Desarmadores',
    group: 'tools',
    keywords: ['destornillador', 'tornillos', 'puntas'],
  },
  {
    key: 'paint-roller',
    label: 'Pintura y hogar',
    group: 'tools',
    keywords: ['brocha', 'rodillo', 'pared', 'acabados'],
  },
  {
    key: 'flashlight',
    label: 'Linterna y emergencia',
    group: 'tools',
    keywords: ['lampara', 'apagon', 'luz'],
  },
  {
    key: 'scissors',
    label: 'Tijeras y manualidades',
    group: 'tools',
    keywords: ['corte', 'costura', 'cutter', 'cinta'],
  },

  // Cocina y hogar (8)
  {
    key: 'utensils',
    label: 'Cocina y cubiertos',
    group: 'kitchen',
    keywords: ['platos', 'trastes', 'comedor'],
  },
  {
    key: 'cooking-pot',
    label: 'Ollas y sartenes',
    group: 'kitchen',
    keywords: ['cocinar', 'bateria cocina', 'moldes'],
  },
  {
    key: 'refrigerator',
    label: 'Despensa o refri',
    group: 'kitchen',
    keywords: ['comida', 'alimentos', 'alacena'],
  },
  {
    key: 'coffee',
    label: 'Café y tazas',
    group: 'kitchen',
    keywords: ['termo', 'te', 'cafetera', 'vasos'],
  },
  {
    key: 'wine',
    label: 'Bebidas y copas',
    group: 'kitchen',
    keywords: ['bar', 'botellas', 'cristaleria'],
  },
  {
    key: 'broom',
    label: 'Limpieza',
    group: 'kitchen',
    keywords: ['escoba', 'jabon', 'detergente', 'trapos'],
  },
  {
    key: 'lightbulb',
    label: 'Focos y electricidad',
    group: 'kitchen',
    keywords: ['bombilla', 'led', 'repuestos'],
  },
  {
    key: 'fan',
    label: 'Clima o ventilación',
    group: 'kitchen',
    keywords: ['ventilador', 'calefactor', 'aire'],
  },

  // Personal y ocio (18)
  {
    key: 'shirt',
    label: 'Ropa',
    group: 'personal',
    keywords: ['camisa', 'playera', 'prendas', 'vestuario'],
  },
  {
    key: 'footprints',
    label: 'Calzado',
    group: 'personal',
    keywords: ['zapatos', 'tenis', 'botas', 'sandalias'],
  },
  {
    key: 'glasses',
    label: 'Lentes y accesorios',
    group: 'personal',
    keywords: ['gafas', 'anteojos', 'sol'],
  },
  {
    key: 'watch',
    label: 'Relojes y joyería',
    group: 'personal',
    keywords: ['pulsera', 'anillos', 'collar'],
  },
  {
    key: 'wallet',
    label: 'Cartera y tarjetas',
    group: 'personal',
    keywords: ['dinero', 'efectivo', 'identificacion'],
  },
  {
    key: 'key-round',
    label: 'Llaves',
    group: 'personal',
    keywords: ['candado', 'duplicados', 'casa', 'auto'],
  },
  {
    key: 'book-open',
    label: 'Libros o documentos',
    group: 'personal',
    keywords: ['lectura', 'manuales', 'revistas'],
  },
  {
    key: 'notebook',
    label: 'Papelería y cuadernos',
    group: 'personal',
    keywords: ['libreta', 'plumas', 'oficina', 'notas'],
  },
  {
    key: 'pill',
    label: 'Medicinas y botiquín',
    group: 'personal',
    keywords: ['farmacia', 'pastillas', 'salud'],
  },
  {
    key: 'heart-pulse',
    label: 'Salud y primeros auxilios',
    group: 'personal',
    keywords: ['termometro', 'oximetro', 'curaciones'],
  },
  {
    key: 'dumbbell',
    label: 'Deporte y ejercicio',
    group: 'personal',
    keywords: ['gym', 'pesas', 'entrenamiento'],
  },
  {
    key: 'guitar',
    label: 'Música e instrumentos',
    group: 'personal',
    keywords: ['cuerdas', 'instrumento', 'audio'],
  },
  {
    key: 'palette',
    label: 'Arte y dibujo',
    group: 'personal',
    keywords: ['pintura', 'pinceles', 'colores', 'hobby'],
  },
  {
    key: 'paw-print',
    label: 'Mascotas',
    group: 'personal',
    keywords: ['perro', 'gato', 'correa', 'veterinaria'],
  },
  {
    key: 'gift',
    label: 'Regalos o temporada',
    group: 'personal',
    keywords: ['navidad', 'fiesta', 'decoracion', 'envoltura'],
  },
  {
    key: 'baby',
    label: 'Bebé o infancia',
    group: 'personal',
    keywords: ['pañales', 'niños', 'bebe'],
  },
  {
    key: 'toy-brick',
    label: 'Juguetes y juegos',
    group: 'personal',
    keywords: ['lego', 'mesa', 'rompecabezas'],
  },
  {
    key: 'snowflake',
    label: 'Invierno o frío',
    group: 'personal',
    keywords: ['chamarras', 'cobijas', 'guantes', 'bufandas'],
  },
] as const;

export type ContainerIconOption = (typeof CONTAINER_ICON_OPTIONS)[number];
export type ContainerIconKey = ContainerIconOption['key'];

const VALID_KEYS = new Set<string>(CONTAINER_ICON_OPTIONS.map((o) => o.key));

const LEGACY_EMOJI_MAP: Record<string, ContainerIconKey> = {
  '📦': 'box',
  '🏠': 'home',
  '🛏️': 'bed',
  '🛏': 'bed',
  '🗄️': 'archive',
  '🗄': 'archive',
  '🧰': 'briefcase',
  '🔌': 'cable',
  '🔧': 'wrench',
  '💻': 'cpu',
  '🎒': 'backpack',
  '🧺': 'shopping-basket',
  '📚': 'book-open',
  '🚗': 'car',
  '📁': 'folder',
  '💡': 'lamp',
  '👕': 'shirt',
  '📷': 'camera',
};

/**
 * Resolves any stored container icon value (including legacy v0.1 emojis)
 * into a guaranteed valid SVG icon key.
 */
export function resolveContainerIconKey(raw: string | null | undefined): ContainerIconKey {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return 'box';
  if (VALID_KEYS.has(trimmed)) return trimmed as ContainerIconKey;
  return LEGACY_EMOJI_MAP[trimmed] ?? 'box';
}
