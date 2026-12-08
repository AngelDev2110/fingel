import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PROJECT_DIR = path.resolve(import.meta.dirname, '..');
const isUnseed = process.argv.includes('--clean');

function sqlStr(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function slugify(input) {
  return (
    input
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'sin-nombre'
  );
}

function buildSeedData() {
  const now = Date.now();
  const baseTime = now - 1000 * 60 * 60 * 24 * 14;
  let clock = baseTime;
  const nextCreatedAt = () => {
    clock += 45_000;
    return clock;
  };

  // 48 realistic nested containers up to 5 levels deep
  const rawContainers = [
    // Level 0: Zones / Rooms
    {
      id: 'seed-c-recamara',
      parentId: null,
      name: 'Recámara principal',
      icon: 'bed',
      desc: 'Segundo piso',
    },
    { id: 'seed-c-sala', parentId: null, name: 'Sala', icon: 'lamp', desc: 'Planta baja' },
    { id: 'seed-c-estudio', parentId: null, name: 'Estudio', icon: 'cpu', desc: 'Oficina en casa' },
    {
      id: 'seed-c-cocina',
      parentId: null,
      name: 'Cocina y alacena',
      icon: 'home',
      desc: 'Planta baja',
    },
    {
      id: 'seed-c-cochera',
      parentId: null,
      name: 'Cochera y bodega',
      icon: 'car',
      desc: 'Almacenamiento pesado',
    },
    {
      id: 'seed-c-lavado',
      parentId: null,
      name: 'Cuarto de lavado y baño',
      icon: 'shopping-basket',
      desc: 'Limpieza y botiquín',
    },

    // Recámara -> subcontainers
    {
      id: 'seed-c-closet',
      parentId: 'seed-c-recamara',
      name: 'Clóset',
      icon: 'archive',
      desc: 'Puerta corrediza',
    },
    {
      id: 'seed-c-repisa-sup',
      parentId: 'seed-c-closet',
      name: 'Repisa superior',
      icon: 'box',
      desc: 'Cajas de plástico',
    },
    {
      id: 'seed-c-caja-elec',
      parentId: 'seed-c-repisa-sup',
      name: 'Caja transparente electrónica',
      icon: 'cpu',
      desc: 'Tapa gris 30L',
    },
    {
      id: 'seed-c-org-cables',
      parentId: 'seed-c-caja-elec',
      name: 'Organizador de cables negro',
      icon: 'cable',
      desc: 'Estuche con cierre y divisiones',
    },
    {
      id: 'seed-c-estuche-adap',
      parentId: 'seed-c-caja-elec',
      name: 'Estuche rígido adaptadores',
      icon: 'briefcase',
      desc: 'Adaptadores, hubs y memorias',
    },
    {
      id: 'seed-c-caja-camaras',
      parentId: 'seed-c-repisa-sup',
      name: 'Caja de cámaras y foto',
      icon: 'camera',
      desc: 'Con espuma protectora',
    },
    {
      id: 'seed-c-cajon-invierno',
      parentId: 'seed-c-closet',
      name: 'Cajón ropa de invierno',
      icon: 'shirt',
      desc: 'Bufandas, guantes, térmicos',
    },
    {
      id: 'seed-c-cajon-acc',
      parentId: 'seed-c-closet',
      name: 'Cajón accesorios y relojes',
      icon: 'box',
      desc: 'Lentes, correas, carteras',
    },
    {
      id: 'seed-c-mochila-viaje',
      parentId: 'seed-c-closet',
      name: 'Mochila de viaje 35L',
      icon: 'backpack',
      desc: 'Colgada a la derecha',
    },
    {
      id: 'seed-c-buro',
      parentId: 'seed-c-recamara',
      name: 'Buró izquierdo',
      icon: 'lamp',
      desc: 'Dos cajones',
    },
    {
      id: 'seed-c-buro-c1',
      parentId: 'seed-c-buro',
      name: 'Cajón superior buró',
      icon: 'archive',
      desc: 'Uso diario noche',
    },

    // Sala -> subcontainers
    {
      id: 'seed-c-mueble-tv',
      parentId: 'seed-c-sala',
      name: 'Mueble de TV',
      icon: 'archive',
      desc: 'Bajo pantalla principal',
    },
    {
      id: 'seed-c-cajon-consolas',
      parentId: 'seed-c-mueble-tv',
      name: 'Cajón consolas y controles',
      icon: 'cpu',
      desc: 'Lado izquierdo',
    },
    {
      id: 'seed-c-comp-video',
      parentId: 'seed-c-mueble-tv',
      name: 'Compartimento cables de video',
      icon: 'cable',
      desc: 'Detrás de puerta abatible',
    },
    {
      id: 'seed-c-librero',
      parentId: 'seed-c-sala',
      name: 'Librero',
      icon: 'book-open',
      desc: 'Pared norte',
    },
    {
      id: 'seed-c-carpeta-docs',
      parentId: 'seed-c-librero',
      name: 'Carpeta documentos importantes',
      icon: 'folder',
      desc: 'Fólder acordeón negro',
    },
    {
      id: 'seed-c-carpeta-garantias',
      parentId: 'seed-c-librero',
      name: 'Carpeta garantías y manuales',
      icon: 'folder',
      desc: 'Fólder azul',
    },
    {
      id: 'seed-c-caja-juegos',
      parentId: 'seed-c-librero',
      name: 'Repisa juegos de mesa',
      icon: 'box',
      desc: 'Nivel inferior',
    },

    // Estudio -> subcontainers
    {
      id: 'seed-c-escritorio',
      parentId: 'seed-c-estudio',
      name: 'Escritorio',
      icon: 'cpu',
      desc: 'Estación principal',
    },
    {
      id: 'seed-c-esc-izq',
      parentId: 'seed-c-escritorio',
      name: 'Cajón izquierdo escritorio',
      icon: 'archive',
      desc: 'Papelería y notas',
    },
    {
      id: 'seed-c-esc-der',
      parentId: 'seed-c-escritorio',
      name: 'Cajón derecho escritorio',
      icon: 'archive',
      desc: 'Cables diarios y USBs',
    },
    {
      id: 'seed-c-bandeja-cables',
      parentId: 'seed-c-escritorio',
      name: 'Bandeja bajo escritorio',
      icon: 'cable',
      desc: 'Regletas y fuentes',
    },
    {
      id: 'seed-c-archivero',
      parentId: 'seed-c-estudio',
      name: 'Archivero metálico',
      icon: 'archive',
      desc: '3 gavetas junto a ventana',
    },
    {
      id: 'seed-c-gav-facturas',
      parentId: 'seed-c-archivero',
      name: 'Gaveta 1: Facturas y contratos',
      icon: 'folder',
      desc: 'Carpetas por año',
    },
    {
      id: 'seed-c-gav-pc',
      parentId: 'seed-c-archivero',
      name: 'Gaveta 2: Componentes PC',
      icon: 'cpu',
      desc: 'Hardware de respaldo',
    },
    {
      id: 'seed-c-bolsa-ram',
      parentId: 'seed-c-gav-pc',
      name: 'Bolsa antiestática discos y RAM',
      icon: 'box',
      desc: 'SSDs, memorias y adaptadores',
    },
    {
      id: 'seed-c-tornillos-pc',
      parentId: 'seed-c-gav-pc',
      name: 'Caja tornillería PC',
      icon: 'wrench',
      desc: 'Compartimentos pequeños',
    },
    {
      id: 'seed-c-gav-audio',
      parentId: 'seed-c-archivero',
      name: 'Gaveta 3: Audio y micrófonos',
      icon: 'camera',
      desc: 'Interfaz, cables XLR y filtros',
    },
    {
      id: 'seed-c-estante-maker',
      parentId: 'seed-c-estudio',
      name: 'Estante electrónica maker',
      icon: 'cpu',
      desc: 'Proyectos DIY',
    },
    {
      id: 'seed-c-caja-arduino',
      parentId: 'seed-c-estante-maker',
      name: 'Caja Arduino y sensores',
      icon: 'cpu',
      desc: 'Organizador transparente 18 espacios',
    },
    {
      id: 'seed-c-caja-soldadura',
      parentId: 'seed-c-estante-maker',
      name: 'Caja soldadura y medición',
      icon: 'wrench',
      desc: 'Cautín, multímetro y flux',
    },

    // Cocina -> subcontainers
    {
      id: 'seed-c-alacena',
      parentId: 'seed-c-cocina',
      name: 'Alacena alta',
      icon: 'archive',
      desc: 'Puerta derecha',
    },
    {
      id: 'seed-c-caja-reposteria',
      parentId: 'seed-c-alacena',
      name: 'Caja repostería y café',
      icon: 'shopping-basket',
      desc: 'Filtros, moldes, báscula',
    },
    {
      id: 'seed-c-cajon-utensilios',
      parentId: 'seed-c-cocina',
      name: 'Cajón utensilios varios',
      icon: 'archive',
      desc: 'Pilas, encendedores, ligas',
    },
    {
      id: 'seed-c-bajo-tarja',
      parentId: 'seed-c-cocina',
      name: 'Gabinete bajo tarja',
      icon: 'shopping-basket',
      desc: 'Bolsas y repuestos',
    },

    // Cochera -> subcontainers
    {
      id: 'seed-c-estante-metal',
      parentId: 'seed-c-cochera',
      name: 'Estante metálico',
      icon: 'archive',
      desc: '5 niveles pared oeste',
    },
    {
      id: 'seed-c-caja-roja',
      parentId: 'seed-c-estante-metal',
      name: 'Caja roja de herramientas',
      icon: 'wrench',
      desc: 'Nivel 2, caja grande con broches',
    },
    {
      id: 'seed-c-charola-llaves',
      parentId: 'seed-c-caja-roja',
      name: 'Charola llaves y dados',
      icon: 'wrench',
      desc: 'Bandeja removible superior',
    },
    {
      id: 'seed-c-org-pijas',
      parentId: 'seed-c-caja-roja',
      name: 'Organizador pijas y taquetes',
      icon: 'box',
      desc: 'Maletín amarillo 24 divisiones',
    },
    {
      id: 'seed-c-caja-electricidad',
      parentId: 'seed-c-estante-metal',
      name: 'Caja azul electricidad',
      icon: 'cable',
      desc: 'Cintas, contactos, extensiones',
    },
    {
      id: 'seed-c-caja-jardin',
      parentId: 'seed-c-estante-metal',
      name: 'Caja verde jardinería',
      icon: 'shopping-basket',
      desc: 'Nivel 1 abajo',
    },
    {
      id: 'seed-c-caja-camping',
      parentId: 'seed-c-estante-metal',
      name: 'Caja amarilla camping',
      icon: 'backpack',
      desc: 'Nivel 4 arriba',
    },
    {
      id: 'seed-c-gabinete-auto',
      parentId: 'seed-c-cochera',
      name: 'Gabinete del auto',
      icon: 'car',
      desc: 'Junto al portón',
    },
    {
      id: 'seed-c-caja-navidad',
      parentId: 'seed-c-estante-metal',
      name: 'Caja temporada y decoración',
      icon: 'box',
      desc: 'Nivel 5 hasta arriba',
    },

    // Lavado y baño -> subcontainers
    {
      id: 'seed-c-botiquin',
      parentId: 'seed-c-lavado',
      name: 'Botiquín',
      icon: 'briefcase',
      desc: 'Gabinete espejo baño',
    },
    {
      id: 'seed-c-repisa-limpieza',
      parentId: 'seed-c-lavado',
      name: 'Repisa limpieza y lavandería',
      icon: 'shopping-basket',
      desc: 'Encima de lavadora',
    },
    {
      id: 'seed-c-canasta-focos',
      parentId: 'seed-c-lavado',
      name: 'Canasta focos y pilas',
      icon: 'lamp',
      desc: 'Repisa media',
    },
  ];

  const usedSlugs = new Set();
  const containers = rawContainers.map((c) => {
    let slug = slugify(c.name);
    if (usedSlugs.has(slug)) {
      let i = 2;
      while (usedSlugs.has(`${slug}-${i}`)) i += 1;
      slug = `${slug}-${i}`;
    }
    usedSlugs.add(slug);
    const createdAt = nextCreatedAt();
    return {
      id: c.id,
      parentId: c.parentId,
      name: c.name,
      slug,
      description: c.desc,
      icon: c.icon,
      createdAt,
      updatedAt: now,
    };
  });

  const items = [];
  let itemIdx = 1;
  const addItem = (name, containerId, qty = 1, unit = '', tags = [], desc = '') => {
    const createdAt = nextCreatedAt();
    items.push({
      id: `seed-i-${String(itemIdx++).padStart(4, '0')}`,
      containerId,
      name,
      quantity: qty,
      unit,
      description: desc,
      tags,
      createdAt,
      updatedAt: now,
    });
  };

  // ---- 1. Hand-crafted ultra-realistic household items (~160 items) ----
  // Organizador de cables negro
  addItem(
    'Cable HDMI 2.1 trenzado 2m',
    'seed-c-org-cables',
    2,
    'pzas',
    ['cables', 'video', 'hdmi'],
    'Negro con puntas doradas, soporta 4K 120Hz',
  );
  addItem(
    'Cable DisplayPort 1.4 1.8m',
    'seed-c-org-cables',
    1,
    'pza',
    ['cables', 'video', 'monitor'],
    'Con seguro en conector',
  );
  addItem(
    'Cable USB-C a USB-C 100W Anker',
    'seed-c-org-cables',
    3,
    'pzas',
    ['cables', 'usb-c', 'carga'],
    'Trenzado gris 1.8 metros',
  );
  addItem(
    'Cable USB-C a Lightning original Apple',
    'seed-c-org-cables',
    2,
    'pzas',
    ['cables', 'apple', 'iphone'],
    'Blanco 1 metro',
  );
  addItem(
    'Cable USB-A a USB-C 1.5m',
    'seed-c-org-cables',
    4,
    'pzas',
    ['cables', 'usb-c'],
    'Para periféricos y discos',
  );
  addItem(
    'Cable Micro-USB corto carga',
    'seed-c-org-cables',
    3,
    'pzas',
    ['cables', 'micro-usb'],
    'Para lámparas y controles viejos',
  );
  addItem(
    'Cable Ethernet Cat6 gris 5m',
    'seed-c-org-cables',
    2,
    'pzas',
    ['cables', 'red', 'ethernet'],
    'Enrollado con velcro azul',
  );
  addItem(
    'Cable Ethernet Cat6a plano 10m',
    'seed-c-org-cables',
    1,
    'pza',
    ['cables', 'red', 'ethernet'],
    'Blanco plano para pasar bajo puerta',
  );
  addItem(
    'Cable auxiliar 3.5mm macho-macho',
    'seed-c-org-cables',
    2,
    'pzas',
    ['cables', 'audio'],
    '1.2 metros negro',
  );
  addItem(
    'Cable óptico Toslink audio digital',
    'seed-c-org-cables',
    1,
    'pza',
    ['cables', 'audio'],
    'Con tapones protectores',
  );
  addItem(
    'Cable de alimentación PC tipo C13',
    'seed-c-org-cables',
    3,
    'pzas',
    ['cables', 'energia'],
    'Grueso 1.5m',
  );
  addItem(
    'Cable figura 8 (C7) alimentación',
    'seed-c-org-cables',
    2,
    'pzas',
    ['cables', 'energia'],
    'Para bocina y consola',
  );
  addItem(
    'Cable USB-B impresora',
    'seed-c-org-cables',
    1,
    'pza',
    ['cables', 'impresora'],
    'Azul 2 metros',
  );
  addItem(
    'Cable cargador reloj inteligente magnético',
    'seed-c-org-cables',
    1,
    'pza',
    ['cables', 'carga', 'reloj'],
    'Repuesto en bolsita',
  );
  addItem(
    'Cintas velcro organizadoras de cable',
    'seed-c-org-cables',
    24,
    'pzas',
    ['cables', 'organizacion'],
    'Negras y grises reutilizables',
  );

  // Estuche rígido adaptadores
  addItem(
    'Hub USB-C 7 en 1 Ugreen',
    'seed-c-estuche-adap',
    1,
    'pza',
    ['adaptadores', 'usb-c', 'tech'],
    'HDMI, Ethernet, SD, microSD y 3 USB-A',
  );
  addItem(
    'Adaptador USB-C a HDMI 4K',
    'seed-c-estuche-adap',
    1,
    'pza',
    ['adaptadores', 'video', 'hdmi'],
    'Aluminio gris espacial',
  );
  addItem(
    'Adaptador USB-C a Ethernet Gigabit',
    'seed-c-estuche-adap',
    1,
    'pza',
    ['adaptadores', 'red'],
    'TP-Link blanco',
  );
  addItem(
    'Adaptador USB-A a USB-C compacto',
    'seed-c-estuche-adap',
    4,
    'pzas',
    ['adaptadores', 'usb-c'],
    'Metálicos pequeños',
  );
  addItem(
    'Adaptador microSD a SD',
    'seed-c-estuche-adap',
    5,
    'pzas',
    ['adaptadores', 'memoria'],
    'SanDisk y Kingston',
  );
  addItem(
    'Lector de tarjetas USB 3.0',
    'seed-c-estuche-adap',
    1,
    'pza',
    ['adaptadores', 'memoria', 'foto'],
    'Doble ranura SD/microSD',
  );
  addItem(
    'Adaptador de viaje universal enchufe',
    'seed-c-estuche-adap',
    2,
    'pzas',
    ['viaje', 'energia', 'adaptadores'],
    'Europa, UK y América',
  );
  addItem(
    'Cargador GaN 65W 3 puertos',
    'seed-c-estuche-adap',
    1,
    'pza',
    ['carga', 'usb-c', 'viaje'],
    '2 USB-C y 1 USB-A plegable',
  );
  addItem(
    'Cargador MacBook 67W original',
    'seed-c-estuche-adap',
    1,
    'pza',
    ['carga', 'apple', 'laptop'],
    'Con cubo de extensión',
  );
  addItem(
    'Power bank 20000mAh Anker',
    'seed-c-estuche-adap',
    1,
    'pza',
    ['bateria', 'viaje', 'carga'],
    'Carga rápida PD 30W',
  );
  addItem(
    'Llave extractora de SIM',
    'seed-c-estuche-adap',
    3,
    'pzas',
    ['celular', 'accesorios'],
    'En bolsa mini con clip',
  );

  // Caja cámaras y foto
  addItem(
    'Batería cámara Sony NP-FW50',
    'seed-c-caja-camaras',
    3,
    'pzas',
    ['fotografia', 'bateria', 'sony'],
    'Una original y dos RavPower',
  );
  addItem(
    'Cargador doble USB baterías Sony',
    'seed-c-caja-camaras',
    1,
    'pza',
    ['fotografia', 'carga', 'sony'],
    'Pantalla LCD de nivel',
  );
  addItem(
    'Cable HDMI a mini-HDMI 1.5m',
    'seed-c-caja-camaras',
    1,
    'pza',
    ['cables', 'video', 'hdmi', 'fotografia'],
    'Para monitor externo de cámara',
  );
  addItem(
    'Memoria SDXC 128GB SanDisk Extreme Pro',
    'seed-c-caja-camaras',
    2,
    'pzas',
    ['memoria', 'fotografia'],
    'V30 U3 en estuche rígido',
  );
  addItem(
    'Memoria SDXC 64GB Sony Tough',
    'seed-c-caja-camaras',
    1,
    'pza',
    ['memoria', 'fotografia'],
    'Respaldo video 4K',
  );
  addItem(
    'Trípode compacto Joby GorillaPod',
    'seed-c-caja-camaras',
    1,
    'pza',
    ['fotografia', 'video'],
    'Con cabezal de bola',
  );
  addItem(
    'Filtro polarizador circular 58mm',
    'seed-c-caja-camaras',
    1,
    'pza',
    ['fotografia', 'lentes'],
    'En caja acrílica',
  );
  addItem(
    'Kit de limpieza de lentes y soplador',
    'seed-c-caja-camaras',
    1,
    'kit',
    ['fotografia', 'limpieza'],
    'Pera de aire, líquido y paño microfibra',
  );
  addItem(
    'Cámara instantánea Instax Mini',
    'seed-c-caja-camaras',
    1,
    'pza',
    ['fotografia'],
    'Color grafito con 2 cartuchos',
  );

  // Mueble TV y Sala
  addItem(
    'Cable HDMI corto 1m consola',
    'seed-c-comp-video',
    2,
    'pzas',
    ['cables', 'video', 'hdmi', 'sala'],
    'Para Apple TV y Nintendo Switch',
  );
  addItem(
    'Cable RCA audio y video retro',
    'seed-c-comp-video',
    1,
    'pza',
    ['cables', 'video', 'consolas'],
    'Amarillo, rojo y blanco',
  );
  addItem(
    'Control inalámbrico Pro Controller',
    'seed-c-cajon-consolas',
    2,
    'pzas',
    ['consolas', 'juegos'],
    'Uno negro y uno edición gris',
  );
  addItem(
    'Control DualSense PS5 blanco',
    'seed-c-cajon-consolas',
    2,
    'pzas',
    ['consolas', 'juegos'],
    'Uno con drift ligero marcado atrás',
  );
  addItem(
    'Control remoto aire acondicionado sala',
    'seed-c-cajon-consolas',
    1,
    'pza',
    ['sala', 'clima'],
    'Usa 2 pilas AAA',
  );
  addItem(
    'Audífonos Sony WH-1000XM5',
    'seed-c-cajon-consolas',
    1,
    'pza',
    ['audio', 'bluetooth'],
    'En su estuche beige rígido',
  );
  addItem(
    'Catan juego de mesa base',
    'seed-c-caja-juegos',
    1,
    'pza',
    ['juegos', 'sala'],
    'Completo con expansión 5-6 jugadores',
  );
  addItem(
    'Baraja española y póker Bicycle',
    'seed-c-caja-juegos',
    2,
    'pzas',
    ['juegos', 'sala'],
    'Plastificadas',
  );

  // Documentos y garantías
  addItem(
    'Pasaporte vigente',
    'seed-c-carpeta-docs',
    1,
    'pza',
    ['documentos', 'viaje', 'importante'],
    'División 1 con funda protectora',
  );
  addItem(
    'Acta de nacimiento certificada',
    'seed-c-carpeta-docs',
    2,
    'pzas',
    ['documentos', 'importante'],
    'Originales en mica',
  );
  addItem(
    'Cartilla de vacunación y seguros',
    'seed-c-carpeta-docs',
    1,
    'pza',
    ['documentos', 'salud'],
    'Póliza gastos médicos impresa',
  );
  addItem(
    'Llave de repuesto del auto',
    'seed-c-carpeta-docs',
    1,
    'pza',
    ['llaves', 'auto', 'importante'],
    'Sobre metálico anti-RFID',
  );
  addItem(
    'Llave duplicado puerta principal',
    'seed-c-carpeta-docs',
    2,
    'pzas',
    ['llaves', 'casa'],
    'Etiqueta azul',
  );
  addItem(
    'Factura y garantía monitor 4K',
    'seed-c-carpeta-garantias',
    1,
    'pza',
    ['documentos', 'garantias'],
    'Vigente hasta 2028',
  );
  addItem(
    'Manual lavadora y secadora',
    'seed-c-carpeta-garantias',
    1,
    'pza',
    ['manuales', 'casa'],
    'Incluye tabla de códigos de error',
  );
  addItem(
    'Manual cafetera espresso',
    'seed-c-carpeta-garantias',
    1,
    'pza',
    ['manuales', 'cocina'],
    'Instrucciones de descalcificación',
  );

  // Estudio: Escritorio, Archivero PC, Audio, Maker
  addItem(
    'Memoria USB 64GB instalador Linux y Windows',
    'seed-c-esc-der',
    2,
    'pzas',
    ['memoria', 'pc', 'usb'],
    'Ventoy cargada con ISOs',
  );
  addItem(
    'Cable USB-C corto 30cm transferencia rápida',
    'seed-c-esc-der',
    2,
    'pzas',
    ['cables', 'usb-c', 'pc'],
    '10Gbps para SSD externo',
  );
  addItem(
    'Disco duro externo 2TB Toshiba',
    'seed-c-esc-der',
    1,
    'pza',
    ['almacenamiento', 'respaldo', 'pc'],
    'Respaldo fotos 2020-2026',
  );
  addItem(
    'SSD externo NVMe 1TB Samsung T7',
    'seed-c-esc-der',
    1,
    'pza',
    ['almacenamiento', 'pc', 'ssd'],
    'Gris metálico, proyectos actuales',
  );
  addItem(
    'Desarmador de precisión iFixit Manta',
    'seed-c-esc-der',
    1,
    'kit',
    ['herramientas', 'pc', 'electronica'],
    'Estuche magnético con 112 puntas',
  );
  addItem(
    'Notas adhesivas Post-it cuadradas',
    'seed-c-esc-izq',
    6,
    'paq',
    ['papeleria', 'oficina'],
    'Amarillas y pasteles',
  );
  addItem(
    'Plumas de gel negro 0.5mm Pilot',
    'seed-c-esc-izq',
    8,
    'pzas',
    ['papeleria', 'oficina'],
    'Caja abierta',
  );
  addItem(
    'Marcadores permanentes Sharpie negro',
    'seed-c-esc-izq',
    4,
    'pzas',
    ['papeleria', 'etiquetas'],
    'Punta fina para rotular cajas',
  );
  addItem(
    'Etiquetas adhesivas blancas para cajas',
    'seed-c-esc-izq',
    120,
    'pzas',
    ['papeleria', 'organizacion'],
    'Hojas precortadas 5x3 cm',
  );
  addItem(
    'Engrapadora metálica y caja de grapas',
    'seed-c-esc-izq',
    1,
    'kit',
    ['papeleria', 'oficina'],
    'Grapas estándar 26/6',
  );
  addItem(
    'Regleta multicontacto supresor picos 8 entradas',
    'seed-c-bandeja-cables',
    1,
    'pza',
    ['energia', 'escritorio'],
    'Tripp Lite con interruptor',
  );
  addItem(
    'Fuente de poder monitor secundario 19V',
    'seed-c-bandeja-cables',
    1,
    'pza',
    ['energia', 'monitor'],
    'Etiquetada con cinta blanca',
  );
  addItem(
    'SSD NVMe M.2 1TB WD Black SN850X',
    'seed-c-bolsa-ram',
    1,
    'pza',
    ['pc', 'ssd', 'almacenamiento'],
    'Sin usar, repuesto',
  );
  addItem(
    'Memoria RAM DDR5 32GB (2x16GB)',
    'seed-c-bolsa-ram',
    1,
    'kit',
    ['pc', 'ram', 'hardware'],
    'En empaque plástico original',
  );
  addItem(
    'Pasta térmica Arctic MX-6 4g',
    'seed-c-bolsa-ram',
    2,
    'pzas',
    ['pc', 'mantenimiento'],
    'Con espátula aplicadora',
  );
  addItem(
    'Aire comprimido para limpieza PC',
    'seed-c-gav-pc',
    2,
    'pzas',
    ['pc', 'limpieza'],
    'Con popote rojo pegado al costado',
  );
  addItem(
    'Tornillos M.2 y separadores motherboard',
    'seed-c-tornillos-pc',
    1,
    'kit',
    ['pc', 'tornilleria'],
    'Bolsita etiquetada M.2 + #6-32',
  );
  addItem(
    'Ventilador Noctua 120mm PWM',
    'seed-c-gav-pc',
    2,
    'pzas',
    ['pc', 'hardware'],
    'Con adaptadores low-noise',
  );
  addItem(
    'Micrófono condensador USB Shure MV7',
    'seed-c-gav-audio',
    1,
    'pza',
    ['audio', 'microfono'],
    'En caja con filtro antipop',
  );
  addItem(
    'Cable XLR balanceado 3m',
    'seed-c-gav-audio',
    2,
    'pzas',
    ['cables', 'audio', 'xlr'],
    'Conectores Neutrik',
  );
  addItem(
    'Interfaz de audio Focusrite Scarlett Solo',
    'seed-c-gav-audio',
    1,
    'pza',
    ['audio', 'estudio'],
    '3ra generación roja',
  );
  addItem(
    'Raspberry Pi 4 Model B 4GB',
    'seed-c-caja-arduino',
    2,
    'pzas',
    ['electronica', 'maker', 'linux'],
    'Con disipadores instalados',
  );
  addItem(
    'Placa ESP32 DevKit Wi-Fi + Bluetooth',
    'seed-c-caja-arduino',
    5,
    'pzas',
    ['electronica', 'maker', 'iot'],
    'USB-C nuevas en espuma',
  );
  addItem(
    'Protoboard 830 puntos',
    'seed-c-caja-arduino',
    3,
    'pzas',
    ['electronica', 'maker'],
    'Blancas con rieles de alimentación',
  );
  addItem(
    'Cables jumper Dupont surtidos',
    'seed-c-caja-arduino',
    120,
    'pzas',
    ['electronica', 'cables', 'maker'],
    'Macho-macho, macho-hembra y hembra-hembra',
  );
  addItem(
    'Kit resistencias 1/4W surtido 600 pzas',
    'seed-c-caja-arduino',
    1,
    'kit',
    ['electronica', 'maker'],
    'De 10 ohm a 1M ohm',
  );
  addItem(
    'Cautín eléctrico regulable 60W',
    'seed-c-caja-soldadura',
    1,
    'pza',
    ['herramientas', 'electronica', 'soldadura'],
    'Con 5 puntas intercambiables',
  );
  addItem(
    'Soldadura estaño 60/40 con núcleo resina',
    'seed-c-caja-soldadura',
    2,
    'rollos',
    ['electronica', 'soldadura'],
    '0.8 mm',
  );
  addItem(
    'Multímetro digital autorango Fluke',
    'seed-c-caja-soldadura',
    1,
    'pza',
    ['herramientas', 'electronica', 'medicion'],
    'Funda amarilla con puntas',
  );
  addItem(
    'Tubo termocontráctil surtido',
    'seed-c-caja-soldadura',
    1,
    'caja',
    ['cables', 'electronica', 'reparacion'],
    'Diámetros 1.5mm a 10mm',
  );

  // Cochera: Herramientas, Electricidad, Jardín, Camping, Auto
  addItem(
    'Taladro rotomartillo inalámbrico DeWalt 20V',
    'seed-c-caja-roja',
    1,
    'pza',
    ['herramientas', 'taladro'],
    'Con 2 baterías y cargador',
  );
  addItem(
    'Juego de brocas concreto, madera y metal',
    'seed-c-caja-roja',
    1,
    'kit',
    ['herramientas', 'taladro'],
    'Estuche Bosch 40 piezas',
  );
  addItem(
    'Martillo de uña mango fibra de vidrio',
    'seed-c-caja-roja',
    1,
    'pza',
    ['herramientas'],
    '16 oz Truper',
  );
  addItem(
    'Flexómetro 5 metros Stanley',
    'seed-c-caja-roja',
    2,
    'pzas',
    ['herramientas', 'medicion'],
    'Cinta ancha con imán',
  );
  addItem(
    'Nivel de burbuja magnético 30cm',
    'seed-c-caja-roja',
    1,
    'pza',
    ['herramientas', 'medicion'],
    'Aluminio reforzado',
  );
  addItem(
    'Pinzas de punta fina con corte',
    'seed-c-caja-roja',
    1,
    'pza',
    ['herramientas', 'pinzas'],
    'Mango aislado rojo',
  );
  addItem(
    'Pinzas pelacables automáticas',
    'seed-c-caja-roja',
    1,
    'pza',
    ['herramientas', 'electricidad'],
    'Calibre 10 a 24 AWG',
  );
  addItem(
    'Pinzas de presión tipo perico 10 pulgadas',
    'seed-c-caja-roja',
    1,
    'pza',
    ['herramientas', 'plomeria'],
    'Acero cromo-vanadio',
  );
  addItem(
    'Cúter metálico retráctil con navajas',
    'seed-c-caja-roja',
    2,
    'pzas',
    ['herramientas', 'corte'],
    'Incluye 10 repuestos',
  );
  addItem(
    'Destornillador plano y cruz juego 6 pzas',
    'seed-c-caja-roja',
    1,
    'kit',
    ['herramientas'],
    'Punta imantada',
  );
  addItem(
    'Pegamento epóxico bicomponente',
    'seed-c-caja-roja',
    2,
    'pzas',
    ['reparacion', 'adhesivos'],
    'Secado 5 minutos',
  );
  addItem(
    'Cinta teflón plomería 1/2 pulgada',
    'seed-c-caja-roja',
    4,
    'rollos',
    ['plomeria', 'reparacion'],
    'Alta densidad',
  );
  addItem(
    'Juego llaves Allen milimétricas y estándar',
    'seed-c-charola-llaves',
    2,
    'kits',
    ['herramientas', 'llaves'],
    'Punta de bola',
  );
  addItem(
    'Juego de dados y matraca 3/8 pulgada',
    'seed-c-charola-llaves',
    1,
    'kit',
    ['herramientas', 'auto'],
    'De 8mm a 19mm',
  );
  addItem(
    'Llaves españolas combinadas 8-17mm',
    'seed-c-charola-llaves',
    1,
    'kit',
    ['herramientas', 'llaves'],
    'En soporte plástico',
  );
  addItem(
    'Taquetes plásticos 1/4 pulgada con pija',
    'seed-c-org-pijas',
    80,
    'pzas',
    ['tornilleria', 'pared'],
    'Grises para concreto y tablaroca',
  );
  addItem(
    'Pijas punta broca para madera 1.5 pulgadas',
    'seed-c-org-pijas',
    100,
    'pzas',
    ['tornilleria', 'madera'],
    'Cabeza Phillips',
  );
  addItem(
    'Clavos acerados para concreto 2 pulgadas',
    'seed-c-org-pijas',
    50,
    'pzas',
    ['tornilleria', 'pared'],
    'Compartimento esquina derecha',
  );
  addItem(
    'Cinchos de plástico negros 20cm',
    'seed-c-org-pijas',
    95,
    'pzas',
    ['organizacion', 'cables'],
    'Bolsa con cierre',
  );
  addItem(
    'Extensión eléctrica uso rudo naranja 10m',
    'seed-c-caja-electricidad',
    1,
    'pza',
    ['electricidad', 'cables'],
    'Calibre 12 con tierra',
  );
  addItem(
    'Extensión eléctrica blanca 3m',
    'seed-c-caja-electricidad',
    2,
    'pzas',
    ['electricidad', 'cables'],
    'Uso interior',
  );
  addItem(
    'Cinta de aislar negra 3M Scotch Super 33+',
    'seed-c-caja-electricidad',
    3,
    'rollos',
    ['electricidad', 'cintas'],
    'Vinilo profesional',
  );
  addItem(
    'Contacto dúplex aterrizado repuesto',
    'seed-c-caja-electricidad',
    4,
    'pzas',
    ['electricidad', 'casa'],
    'Blancos con placa',
  );
  addItem(
    'Probador de voltaje sin contacto',
    'seed-c-caja-electricidad',
    1,
    'pza',
    ['electricidad', 'medicion'],
    'Tipo pluma con luz LED',
  );
  addItem(
    'Cables pasa corriente calibre 6',
    'seed-c-gabinete-auto',
    1,
    'pza',
    ['auto', 'emergencia'],
    '4 metros en bolsa redonda',
  );
  addItem(
    'Bomba de aire portátil recargable Xiaomi',
    'seed-c-gabinete-auto',
    1,
    'pza',
    ['auto', 'bicicleta', 'emergencia'],
    'Inflador digital USB-C',
  );
  addItem(
    'Triángulos reflejantes de emergencia',
    'seed-c-gabinete-auto',
    2,
    'pzas',
    ['auto', 'emergencia'],
    'Estuche rojo rígido',
  );
  addItem(
    'Cera rápida y paños microfibra auto',
    'seed-c-gabinete-auto',
    1,
    'kit',
    ['auto', 'limpieza'],
    'Meguiars + 6 microfibras',
  );
  addItem(
    'Lámpara de cabeza recargable LED',
    'seed-c-caja-camping',
    2,
    'pzas',
    ['camping', 'iluminacion', 'emergencia'],
    'Carga USB-C, luz roja y blanca',
  );
  addItem(
    'Sleeping bag compacto 5°C',
    'seed-c-caja-camping',
    2,
    'pzas',
    ['camping', 'viaje'],
    'Verde olivo y azul marino',
  );
  addItem(
    'Estufa portátil de camping y cartucho gas',
    'seed-c-caja-camping',
    1,
    'kit',
    ['camping', 'cocina'],
    'Plegable en estuche naranja',
  );
  addItem(
    'Tijeras de podar bypass',
    'seed-c-caja-jardin',
    1,
    'pza',
    ['jardin', 'herramientas'],
    'Hoja acero carbono',
  );
  addItem(
    'Manguera expandible jardín 15m con pistola',
    'seed-c-caja-jardin',
    1,
    'pza',
    ['jardin', 'agua'],
    'Conector rápido de latón',
  );

  // Cocina, Baño, Lavado, Recámara varios
  addItem(
    'Báscula gramera digital cocina',
    'seed-c-caja-reposteria',
    1,
    'pza',
    ['cocina', 'cafe'],
    'Precisión 0.1g con temporizador',
  );
  addItem(
    'Filtros de papel café V60 tamaño 02',
    'seed-c-caja-reposteria',
    180,
    'pzas',
    ['cocina', 'cafe'],
    'Dos paquetes sin blanquear',
  );
  addItem(
    'Termómetro digital de cocina para carne',
    'seed-c-caja-reposteria',
    1,
    'pza',
    ['cocina', 'medicion'],
    'Sonda plegable',
  );
  addItem(
    'Termo acero inoxidable 750ml Hydro Flask',
    'seed-c-alacena',
    2,
    'pzas',
    ['cocina', 'viaje'],
    'Negro mate y azul cobalto',
  );
  addItem(
    'Pilas recargables AA Eneloop Pro',
    'seed-c-canasta-focos',
    12,
    'pzas',
    ['pilas', 'bateria'],
    'En 3 estuches de 4',
  );
  addItem(
    'Pilas AAA alcalinas Duracell',
    'seed-c-canasta-focos',
    16,
    'pzas',
    ['pilas', 'bateria'],
    'Paquete sellado',
  );
  addItem(
    'Pilas botón CR2032 litio',
    'seed-c-canasta-focos',
    8,
    'pzas',
    ['pilas', 'bateria'],
    'Para controles, AirTag y báscula',
  );
  addItem(
    'Foco LED luz cálida E27 9W Philips',
    'seed-c-canasta-focos',
    6,
    'pzas',
    ['iluminacion', 'focos', 'casa'],
    '2700K en caja',
  );
  addItem(
    'Foco LED luz neutra E27 12W',
    'seed-c-canasta-focos',
    4,
    'pzas',
    ['iluminacion', 'focos', 'casa'],
    '4000K para estudio y cocina',
  );
  addItem(
    'Foco inteligente Wi-Fi RGB',
    'seed-c-canasta-focos',
    2,
    'pzas',
    ['iluminacion', 'focos', 'iot'],
    'Compatible HomeKit/Matter',
  );
  addItem(
    'Termómetro digital clínico',
    'seed-c-botiquin',
    1,
    'pza',
    ['salud', 'botiquin'],
    'Estuche transparente',
  );
  addItem(
    'Gasas estériles y venda elástica 10cm',
    'seed-c-botiquin',
    1,
    'kit',
    ['salud', 'botiquin'],
    'Caja sellada',
  );
  addItem(
    'Oxímetro de pulso digital',
    'seed-c-botiquin',
    1,
    'pza',
    ['salud', 'botiquin'],
    'Usa 2 pilas AAA',
  );
  addItem(
    'Candado TSA de combinación para maleta',
    'seed-c-mochila-viaje',
    2,
    'pzas',
    ['viaje', 'seguridad'],
    'Negros con cable flexible',
  );
  addItem(
    'Báscula colgante para equipaje',
    'seed-c-mochila-viaje',
    1,
    'pza',
    ['viaje', 'medicion'],
    'Hasta 50 kg',
  );
  addItem(
    'Tapones de oídos silicona avión',
    'seed-c-mochila-viaje',
    2,
    'pares',
    ['viaje', 'audio'],
    'En cajita acrílica',
  );
  addItem(
    'Lentes de sol polarizados Ray-Ban',
    'seed-c-cajon-acc',
    1,
    'pza',
    ['accesorios', 'viaje'],
    'Estuche negro rígido',
  );
  addItem(
    'Correas de repuesto Apple Watch 45mm',
    'seed-c-cajon-acc',
    3,
    'pzas',
    ['accesorios', 'reloj', 'apple'],
    'Nylon gris, silicona negra y piel',
  );
  addItem(
    'Antifaz de seda para dormir',
    'seed-c-buro-c1',
    1,
    'pza',
    ['recamara', 'viaje'],
    'Gris oscuro',
  );

  // A few intentionally unassigned items to test the "Sin asignar" inbox view
  addItem(
    'Control universal por programar',
    null,
    1,
    'pza',
    ['pendiente', 'sala'],
    'Dejado sobre la mesa del comedor',
  );
  addItem(
    'Adaptador coaxial antena TV',
    null,
    2,
    'pzas',
    ['pendiente', 'cables'],
    'Falta guardar en caja de electrónica',
  );
  addItem(
    'Llave allen de mueble IKEA',
    null,
    3,
    'pzas',
    ['pendiente', 'herramientas'],
    'Mover a charola de llaves',
  );
  addItem(
    'Batería externa vieja 5000mAh',
    null,
    1,
    'pza',
    ['pendiente', 'bateria'],
    'Revisar si aún retiene carga',
  );
  addItem(
    'Manual router Wi-Fi 6',
    null,
    1,
    'pza',
    ['pendiente', 'manuales'],
    'Archivar en carpeta de garantías',
  );

  // A few items with stock 0 to test the "Sin stock (0)" quick filter
  addItem(
    'Pilas AA alcalinas repuesto',
    'seed-c-canasta-focos',
    0,
    'pzas',
    ['pilas', 'hogar'],
    'Se terminaron la semana pasada, comprar paquete',
  );
  addItem(
    'Cinta de aislar gris',
    'seed-c-caja-electricidad',
    0,
    'rollos',
    ['electricidad', 'cables'],
    'Pendiente de reponer',
  );
  addItem(
    'Cartuchos Instax Mini película',
    'seed-c-caja-camaras',
    0,
    'paq',
    ['fotografia'],
    'Comprar paquete doble antes del próximo viaje',
  );
  addItem(
    'Cinchos de plástico blancos 15cm',
    'seed-c-org-pijas',
    0,
    'pzas',
    ['organizacion', 'cables'],
    'Se acabaron al ordenar el escritorio',
  );

  // ---- 2. Realistic catalog expansion (~420 additional varied household items = ~570 total) ----
  const realisticBatches = [
    {
      containerId: 'seed-c-org-cables',
      tags: ['cables', 'conectividad'],
      variants: [
        ['Cable USB-C ángulo 90 grados', ['1m negro', '2m gris', '0.5m trenzado']],
        ['Cable Thunderbolt 4 certificado', ['0.8m negro', '1m trenzado']],
        ['Cable HDMI a DisplayPort activo', ['1.8m negro']],
        ['Cable USB-A extensión macho-hembra', ['1m negro', '2m azul', '3m reforzado']],
        ['Cable audio TRS balanceado 6.3mm', ['1.5m negro', '3m mallado']],
        ['Cable divisor Y audio 3.5mm', ['corto 20cm', 'con micrófono separado']],
        ['Cable SATA III datos con seguro', ['recto 45cm', 'ángulo 90 grados']],
        ['Cable cargador USB-C trenzado imantado', ['1m azul', '2m gris']],
        ['Cable Lightning corto para power bank', ['30cm blanco', '25cm negro']],
        ['Cable FireWire / legado cámara vieja', ['1.5m transparente']],
        ['Cable Micro-HDMI para Raspberry Pi', ['1m negro', '1.8m delgado']],
        ['Cable USB-C a DisplayPort 8K', ['1.8m aluminio', '2m trenzado']],
      ],
    },
    {
      containerId: 'seed-c-estuche-adap',
      tags: ['adaptadores', 'tech'],
      variants: [
        ['Adaptador corriente USB 20W compacto', ['blanco', 'negro mate']],
        ['Adaptador USB-C a jack 3.5mm DAC', ['Apple blanco', 'Ugreen trenzado']],
        ['Adaptador HDMI hembra-hembra cople', ['dorado', 'ángulo 90 grados']],
        ['Adaptador VGA a HDMI con audio', ['negro con cable USB']],
        ['Adaptador DVI a HDMI pasivo', ['negro compacto']],
        ['Memoria USB 32GB respaldo', ['metálica Samsung', 'SanDisk Ultra', 'Kingston azul']],
        ['Memoria microSD 64GB', ['clase 10 cámara seguridad', 'respaldo consola']],
        ['Dongle Bluetooth 5.3 USB', ['TP-Link nano']],
        ['Dongle receptor inalámbrico mouse Logitech', ['Unifying', 'Bolt']],
        ['Protector de silicona puerto USB-C', ['paquete 10 pzas negro']],
      ],
    },
    {
      containerId: 'seed-c-caja-arduino',
      tags: ['electronica', 'maker'],
      variants: [
        ['Sensor temperatura y humedad', ['DHT22', 'BME280 I2C', 'DS18B20 sumergible']],
        ['Módulo relé estado sólido', ['1 canal 5V', '2 canales 5V', '4 canales optoacoplado']],
        ['Pantalla OLED 0.96 pulgadas I2C', ['blanca', 'azul-amarillo']],
        ['Pantalla LCD 16x2 con módulo I2C', ['fondo azul', 'fondo verde']],
        ['Regulador de voltaje buck', ['LM2596 ajustable', 'MT3608 elevador', 'AMS1117 3.3V']],
        ['Microcontrolador Arduino', ['Nano USB-C', 'Uno R3', 'Pro Micro ATmega32U4']],
        ['Sensor ultrasónico distancia', ['HC-SR04', 'VL53L0X láser']],
        ['Motor paso a paso 28BYJ-48 con driver', ['ULN2003 5V']],
        ['Servomotor micro SG90', ['plástico 180°', 'MG90S engrane metálico']],
        ['Botones pulsadores táctiles 6x6mm', ['caja surtida alturas']],
        ['LEDs 5mm difusos', ['rojos', 'verdes', 'azules', 'blancos cálidos', 'RGB ánodo común']],
        ['Capacitores electrolíticos surtidos', ['10uF a 1000uF 25V']],
        ['Transistores NPN/PNP', ['2N2222', 'BC547', 'IRLZ44N MOSFET']],
        ['Buzzer piezoeléctrico', ['activo 5V', 'pasivo 5V']],
        ['Conector JST XH 2.54mm', ['2 pines', '3 pines', '4 pines']],
      ],
    },
    {
      containerId: 'seed-c-caja-soldadura',
      tags: ['electronica', 'soldadura', 'herramientas'],
      variants: [
        ['Malla desoldadora cobre', ['2.0mm', '3.0mm']],
        ['Bomba extractora de soldadura', ['aluminio azul', 'punta silicona']],
        ['Flux en jeringa no-clean', ['10cc Amtech', 'pasta en lata']],
        ['Alcohol isopropílico 99%', ['botella 500ml', 'atomizador 100ml']],
        ['Tercera mano con lupa y pinzas', ['base pesada metálica']],
        ['Puntas repuesto cautín T12', ['cincel D24', 'cuchilla K', 'punta fina I']],
        ['Esponja de latón limpiadora de cautín', ['en contenedor metálico']],
        ['Pinzas antiestáticas ESD', ['rectas finas', 'curvas']],
        ['Tapete de silicona térmico reparación', ['azul con compartimentos']],
        ['Cinta Kapton resistente al calor', ['10mm', '20mm']],
      ],
    },
    {
      containerId: 'seed-c-org-pijas',
      tags: ['tornilleria', 'herramientas'],
      variants: [
        [
          'Tornillos máquina acero inoxidable',
          ['M3 x 10mm', 'M3 x 20mm', 'M4 x 16mm', 'M5 x 25mm', 'M6 x 30mm'],
        ],
        ['Tuercas hexagonales y de seguridad', ['M3', 'M4', 'M5', 'M6']],
        ['Rondanas planas y de presión', ['M3', 'M4', 'M5', 'M6', '1/4 pulgada']],
        ['Taquetes expansivos tablaroca', ['mariposa metálica', 'rosca nylon']],
        ['Armellas y alcayatas cerradas', ['chicas 18mm', 'medianas 25mm', 'grandes 40mm']],
        ['Pijas cabeza plana para bisagra', ['3/4 pulgada', '1 pulgada']],
        ['Clavos sin cabeza carpintería', ['1 pulgada', '1.5 pulgadas', '2 pulgadas']],
        [
          'Grapas sujetacable para pared',
          ['redondas 6mm', 'redondas 8mm', 'planas cable Ethernet'],
        ],
        [
          'Fieltros protectores adhesivos muebles',
          ['redondos 20mm', 'cuadrados 40mm', 'tira recortable'],
        ],
      ],
    },
    {
      containerId: 'seed-c-caja-roja',
      tags: ['herramientas', 'hogar'],
      variants: [
        ['Lija de agua y madera', ['grano 80', 'grano 120', 'grano 220', 'grano 400']],
        [
          'Cinta adhesiva técnica',
          ['duct tape gris', 'masking tape azul pintor', 'doble cara 3M VHB'],
        ],
        ['Brocha de cerda natural', ['1 pulgada', '2 pulgadas', '3 pulgadas']],
        ['Espátula flexible resane', ['2 pulgadas', '4 pulgadas']],
        ['Resanador para pared blanco', ['tubo 250g']],
        ['Lubricante multiusos WD-40', ['lata grande 311g', 'lata chica con popote']],
        ['Silicón transparente antihongos', ['cartucho baño', 'tubo chico']],
        ['Pistola calafateadora metálica', ['estándar naranja']],
        ['Segueta con arco metálico', ['con 3 hojas repuesto']],
        ['Prensa rápida tipo F carpintería', ['6 pulgadas', '12 pulgadas']],
        ['Guantes de trabajo anticorte', ['talla M gris', 'talla L nitrilo']],
        ['Lentes de seguridad transparentes', ['antiempañantes 3M']],
        ['Escuadra metálica carpintero', ['30cm acero inoxidable']],
        ['Juego de limas de aguja', ['6 piezas mango goma']],
        ['Extractor de tornillos barridos', ['set 4 medidas']],
      ],
    },
    {
      containerId: 'seed-c-caja-electricidad',
      tags: ['electricidad', 'hogar'],
      variants: [
        ['Apagador sencillo de pared', ['blanco', 'gris grafito']],
        ['Apagador de escalera 3 vías', ['blanco', 'marfil']],
        ['Conector rápido Wago 221', ['2 vías', '3 vías', '5 vías']],
        ['Capuchón roscado para cables', ['amarillo', 'rojo', 'azul']],
        ['Clavija aterrizada de repuesto', ['uso rudo amarilla', 'angular blanca']],
        ['Cable eléctrico calibre 14 THW', ['negro 5m', 'blanco 5m', 'verde tierra 5m']],
        ['Cable dúplex calibre 16', ['blanco 6m', 'negro 4m']],
        ['Canaleta adhesiva para ocultar cables', ['blanca 20x10mm', 'media caña piso']],
        ['Temporizador mecánico enchufe', ['24 horas']],
        ['Enchufe inteligente Wi-Fi medidor consumo', ['Tapo P110', 'Kasa mini']],
        ['Fusibles de vidrio 5x20mm', ['1A', '5A', '10A']],
        ['Lámpara de emergencia recargable pared', ['30 LEDs']],
      ],
    },
    {
      containerId: 'seed-c-esc-izq',
      tags: ['papeleria', 'oficina'],
      variants: [
        ['Cuaderno punteado pasta dura', ['A5 negro', 'A5 gris', 'B5 cuadriculado']],
        ['Carpeta de argollas carta', ['blanca 1 pulgada', 'negra 2 pulgadas']],
        ['Micas protectoras tamaño carta', ['paquete 50 pzas']],
        ['Clips metálicos y broches Baco', ['chicos #1', 'grandes mariposa', 'broches 8cm']],
        ['Tijeras de oficina acero inoxidable', ['8 pulgadas mango negro']],
        ['Regla metálica graduada', ['30cm con corcho', '15cm bolsillo']],
        ['Lápices grafito Staedtler', ['HB', '2B', '2H']],
        ['Portaminas 0.5mm y minas HB', ['Pentel GraphGear', 'tubo minas 0.5mm']],
        ['Resaltadores fluorescentes', ['amarillo', 'verde', 'azul', 'naranja']],
        ['Borrador blanco migajón y sacapuntas', ['Staedtler Mars']],
        ['Sobres manila tamaño carta y oficio', ['paquete 20 pzas']],
        ['Cinta adhesiva transparente con despachador', ['Scotch Magic 19mm']],
        ['Pegamento en barra Pritt', ['grande 42g']],
        ['Plumones para pizarrón blanco', ['negro', 'azul', 'rojo', 'verde']],
      ],
    },
    {
      containerId: 'seed-c-gav-pc',
      tags: ['pc', 'hardware'],
      variants: [
        ['Adaptador de bahía 2.5 a 3.5 pulgadas', ['metálico negro']],
        ['Filtro magnético antipolvo gabinete', ['120mm', '140mm', '240mm']],
        ['Cable splitter PWM ventiladores', ['1 a 2', '1 a 3 trenzado']],
        ['Soporte metálico anti-sag tarjeta gráfica', ['ajustable negro']],
        ['Disipador aluminio SSD M.2', ['perfil bajo con thermal pad']],
        ['Thermal pad silicona conductiva', ['1.0mm', '1.5mm', '2.0mm']],
        ['Carcasa externa USB-C para SSD M.2', ['aluminio gris NVMe']],
        ['Carcasa externa USB 3.0 para disco 2.5', ['transparente SATA']],
        ['Switch de red Ethernet 5 puertos', ['TP-Link metálico Gigabit']],
        ['Antenas Wi-Fi SMA repuesto', ['par 6dBi negras']],
        ['Batería CMOS CR2032 motherboard', ['blíster 4 pzas']],
        ['Teclado mecánico compacto 65% respaldo', ['switches táctiles marrones']],
        ['Mouse inalámbrico portátil respaldo', ['Logitech Pebble negro']],
        ['Keycaps PBT repuesto juego', ['gris oscuro español ISO/ANSI']],
      ],
    },
    {
      containerId: 'seed-c-gav-audio',
      tags: ['audio', 'estudio'],
      variants: [
        ['Adaptador plug 3.5mm a 6.3mm', ['dorado roscado', 'estéreo simple']],
        ['Espuma paravientos para micrófono', ['negra mediana', 'lavalier chica']],
        ['Brazo articulado de escritorio', ['negro con prensa']],
        ['Clip sujetador de micrófono dinámico', ['estándar con adaptador rosca']],
        ['Adaptador rosca 3/8 a 5/8 pulgadas', ['latón para pedestal']],
        ['Audífonos in-ear monitoreo cable', ['KZ gris', 'almohadillas espuma memoria']],
        ['Cable TRS a doble TS 6.3mm', ['2 metros']],
        ['Micrófono lavalier clip 3.5mm', ['cable 2m con bolsa']],
        ['Grabadora de voz portátil Zoom', ['con funda y cable USB']],
      ],
    },
    {
      containerId: 'seed-c-caja-camaras',
      tags: ['fotografia', 'video'],
      variants: [
        ['Tapa de lente frontal', ['52mm', '58mm', '67mm', '77mm']],
        ['Tapa de cuerpo cámara montura E', ['negra repuesto']],
        ['Anillo adaptador step-up filtro', ['52mm a 58mm', '58mm a 67mm']],
        ['Zapata rápida Arca-Swiss repuesto', ['aluminio negra con tornillo 1/4']],
        ['Correa de muñeca cámara Peak Design', ['gris ceniza con anclas']],
        ['Luz LED portátil bicolor bolsillo', ['USB-C CRI 95+']],
        ['Difusor silicona luz LED portátil', ['blanco suave']],
        ['Estuche impermeable para tarjetas SD', ['capacidad 12 tarjetas']],
        ['Bolsas de sílica gel antihumedad', ['paquete 20 sobres']],
      ],
    },
    {
      containerId: 'seed-c-caja-camping',
      tags: ['camping', 'exterior'],
      variants: [
        ['Mosquetón aluminio carga ligera', ['rojo', 'negro', 'azul']],
        ['Cuerda paracord 550', ['15m verde olivo', '10m naranja']],
        ['Lona impermeable multiusos', ['3x2m azul', '2x2m gris']],
        ['Navaja multiusos Victorinox', ['roja clásica', 'funda cinturón']],
        ['Encendedor de plasma recargable', ['impermeable naranja']],
        ['Pastillas potabilizadoras de agua', ['frasco 50 tabletas']],
        ['Manta térmica de emergencia', ['plateada compacta']],
        ['Silla plegable ultraligera camping', ['en bolsa negra']],
        ['Estacas de aluminio para casa de campaña', ['juego 10 piezas']],
        ['Silbato de emergencia metálico', ['con cordón reflejante']],
        ['Repelente de insectos en spray', ['DEET 25%']],
        ['Linterna de mano táctica 1000 lúmenes', ['batería 18650 recargable']],
      ],
    },
    {
      containerId: 'seed-c-caja-jardin',
      tags: ['jardin', 'exterior'],
      variants: [
        ['Guantes jardinería impermeables', ['verdes con garras', 'tela reforzada']],
        ['Pala de mano y cultivador acero', ['mango madera']],
        ['Semillas huerto urbano', ['albahaca', 'cilantro', 'tomate cherry', 'menta']],
        ['Fertilizante orgánico humus de lombriz', ['bolsa 2kg']],
        ['Atomizador de presión 1.5 litros', ['boquilla ajustable latón']],
        ['Conectores rápidos manguera 1/2', ['hembra con paro', 'cople doble', 'adaptador llave']],
        ['Alambre forrado para sujetar plantas', ['rollo 20m verde']],
        ['Macetas de plástico vivero repuesto', ['10cm', '15cm']],
      ],
    },
    {
      containerId: 'seed-c-gabinete-auto',
      tags: ['auto', 'mantenimiento'],
      variants: [
        ['Líquido limpiaparabrisas concentrado', ['botella 1 litro azul']],
        ['Fusibles automotrices mini surtidos', ['caja 5A a 30A con pinza']],
        ['Medidor de presión de llantas', ['digital llavero', 'pluma metálica']],
        ['Embudo plástico cuello largo', ['rojo para aceite y anticongelante']],
        ['Trapo de microfibra secado grueso', ['amarillo 40x40cm', 'azul 60x40cm']],
        ['Parasol plegable parabrisas', ['plateado reflectante']],
        ['Soporte magnético celular rejilla', ['MagSafe negro']],
        ['Cargador de auto doble USB-C 45W', ['aluminio gris']],
        ['Kit reparación ponchaduras emergencia', ['mechas y punzón']],
        ['Aceite sintético 5W-30 repuesto', ['litro sellado']],
      ],
    },
    {
      containerId: 'seed-c-botiquin',
      tags: ['salud', 'botiquin'],
      variants: [
        ['Curitas adhesivas resistentes al agua', ['caja surtida 40 pzas']],
        ['Cinta micropore hipoalergénica', ['1.25cm', '2.5cm']],
        ['Alcohol etílico 70% antiséptico', ['botella 250ml']],
        ['Agua oxigenada y antiséptico spray', ['botella chica']],
        ['Tijeras punta roma botiquín', ['acero inoxidable']],
        ['Pinzas finas para astillas', ['acero con funda']],
        ['Compresa fría/caliente reutilizable gel', ['azul mediana']],
        ['Suero oral en sobres electrolitos', ['sabor limón', 'sabor naranja']],
        ['Cubrebocas KN95 empaquetados', ['paquete 10 pzas']],
        ['Guantes de nitrilo desechables', ['caja 20 pzas talla M']],
      ],
    },
    {
      containerId: 'seed-c-repisa-limpieza',
      tags: ['limpieza', 'hogar'],
      variants: [
        ['Paños de microfibra limpieza hogar', ['vidrios azul', 'cocina verde', 'polvo amarillo']],
        ['Esponjas doble uso cocina', ['paquete 6 pzas']],
        ['Cepillo de cerdas duras juntas', ['mango ergonómico']],
        ['Bolsas biodegradables basura', ['grandes 70x90cm', 'medianas 50x70cm', 'chicas baño']],
        ['Bicarbonato de sodio limpieza', ['bolsa 1kg']],
        ['Vinagre blanco destilado limpieza', ['garrafa 2 litros']],
        ['Rodillo quitapelusa con repuestos', ['3 rollos adhesivos']],
        ['Pinzas de madera y plástico ropa', ['bolsa 36 pzas']],
        ['Bolsas de malla para ropa delicada', ['chica', 'mediana', 'grande']],
      ],
    },
    {
      containerId: 'seed-c-caja-reposteria',
      tags: ['cocina', 'reposteria'],
      variants: [
        ['Molde de silicona para panqué', ['rectangular gris', 'muffins 12 cavidades']],
        ['Tazas y cucharas medidoras acero', ['juego completo anillado']],
        ['Papel encerado para hornear', ['rollo 10 metros']],
        ['Espátula miserable silicona', ['roja resistente calor', 'negra chica']],
        ['Batidor de globo acero inoxidable', ['mediano 25cm']],
        ['Colador de malla fina', ['chico té', 'grande harina']],
        ['Bolsas resellables tipo Ziploc', ['chicas snack', 'medianas', 'grandes congelador']],
        ['Papel aluminio y película plástica', ['rollo industrial']],
        ['Molinillo manual de café', ['fresas acero en funda']],
      ],
    },
    {
      containerId: 'seed-c-cajon-utensilios',
      tags: ['cocina', 'hogar'],
      variants: [
        ['Encendedor largo recargable cocina', ['gris metálico']],
        ['Ligas de hule resistentes', ['bolsa surtida']],
        ['Pinzas selladoras de bolsas alimentos', ['juego 12 pzas colores']],
        ['Destapador y sacacorchos dos tiempos', ['acero negro']],
        ['Afilador manual de cuchillos', ['dos etapas cerámica']],
        ['Tijeras de cocina desmontables', ['acero inoxidable']],
        ['Abrelatas mariposa reforzado', ['mango negro']],
        ['Popotes reutilizables acero con cepillo', ['juego 4 pzas']],
      ],
    },
    {
      containerId: 'seed-c-cajon-invierno',
      tags: ['ropa', 'invierno', 'viaje'],
      variants: [
        ['Guantes térmicos pantalla táctil', ['negros talla M', 'grises forro polar']],
        ['Gorro tejido beanie lana', ['negro', 'azul marino', 'gris']],
        ['Bufanda de lana ligera', ['cuadros gris', 'camel']],
        ['Camiseta térmica manga larga Heattech', ['negra M', 'blanca M']],
        ['Calcetines térmicos merino senderismo', ['par gris', 'par verde']],
        ['Impermeable plegable de bolsillo', ['azul marino con bolsa']],
      ],
    },
    {
      containerId: 'seed-c-caja-navidad',
      tags: ['temporada', 'decoracion'],
      variants: [
        ['Serie de luces LED cálidas', ['10 metros cable verde', '5 metros alambre cobre']],
        ['Extensiones delgadas para árbol', ['verdes 3m']],
        ['Esferas y adornos irrompibles', ['caja 36 piezas doradas y rojas']],
        ['Ganchos metálicos para esferas', ['caja 100 pzas']],
        ['Papel regalo y moños adhesivos', ['rollos surtidos cumpleaños y navidad']],
        ['Bolsas de regalo reutilizables', ['chicas', 'medianas', 'grandes']],
        ['Velas aromáticas y portavelas', ['vainilla', 'canela', 'lavanda']],
      ],
    },
    {
      containerId: 'seed-c-carpeta-docs',
      tags: ['documentos', 'casa'],
      variants: [
        ['Contrato de renta / escrituras copia', ['carpeta roja']],
        ['Recibos predial y agua históricos', ['sobre manila 2023-2026']],
        ['Comprobantes fiscales constancia SAT', ['copias actualizadas']],
        ['Tarjeta de circulación y póliza auto', ['copia respaldo en casa']],
        ['Credenciales y carnets respaldo', ['sobre plástico']],
        ['Claves de recuperación 2FA impresas', ['sobre sellado seguridad']],
      ],
    },
    {
      containerId: 'seed-c-gav-facturas',
      tags: ['documentos', 'oficina'],
      variants: [
        ['Facturas equipo de cómputo', ['2024', '2025', '2026']],
        ['Recibos mantenimiento hogar', ['plomería', 'electricidad', 'clima']],
        ['Estados de cuenta archivados', ['carpeta azul']],
        ['Contratos servicios internet y telefonía', ['hoja con número de cliente']],
      ],
    },
  ];

  for (const batch of realisticBatches) {
    for (const [baseName, specs] of batch.variants) {
      for (const spec of specs) {
        const qty = itemIdx % 5 === 0 ? 4 : itemIdx % 3 === 0 ? 2 : 1;
        const unit = qty > 1 ? 'pzas' : 'pza';
        addItem(
          `${baseName} (${spec})`,
          batch.containerId,
          qty,
          unit,
          batch.tags,
          `Detalle: ${spec}`,
        );
      }
    }
  }

  const categories = [
    {
      id: 'preset-cables',
      name: 'Cables y cargadores',
      icon: 'cable',
      defaultContainerId: 'seed-c-org-cables',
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
      ],
      sortOrder: 1,
    },
    {
      id: 'preset-herramientas',
      name: 'Herramientas',
      icon: 'wrench',
      defaultContainerId: 'seed-c-caja-roja',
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
      ],
      sortOrder: 2,
    },
    {
      id: 'preset-electronica',
      name: 'Electrónica',
      icon: 'cpu',
      defaultContainerId: 'seed-c-estuche-adap',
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
      ],
      sortOrder: 3,
    },
    {
      id: 'preset-documentos',
      name: 'Documentos y llaves',
      icon: 'folder',
      defaultContainerId: 'seed-c-carpeta-docs',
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
      ],
      sortOrder: 4,
    },
    {
      id: 'preset-ropa',
      name: 'Ropa y accesorios',
      icon: 'shirt',
      defaultContainerId: 'seed-c-cajon-invierno',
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
        'guantes',
      ],
      sortOrder: 5,
    },
    {
      id: 'preset-hogar',
      name: 'Hogar y cocina',
      icon: 'home',
      defaultContainerId: 'seed-c-caja-reposteria',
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
        'pilas',
      ],
      sortOrder: 6,
    },
    {
      id: 'preset-auto',
      name: 'Auto y movilidad',
      icon: 'car',
      defaultContainerId: 'seed-c-gabinete-auto',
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
      defaultContainerId: 'seed-c-botiquin',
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
      ],
      sortOrder: 8,
    },
  ].map((cat) => ({
    ...cat,
    createdAt: baseTime,
    updatedAt: now,
  }));

  return { containers, items, categories };
}

function generateSql(unseedOnly) {
  const lines = ['PRAGMA foreign_keys = OFF;'];

  // Always clean prior seed rows first so seeding is 100% idempotent
  lines.push("DELETE FROM items WHERE id LIKE 'seed-%';");
  lines.push("DELETE FROM containers WHERE id LIKE 'seed-%';");
  lines.push("DELETE FROM categories WHERE id LIKE 'preset-%' OR id LIKE 'seed-%';");

  if (!unseedOnly) {
    const { containers, items, categories } = buildSeedData();

    for (const c of containers) {
      lines.push(
        `INSERT INTO containers (id, parent_id, name, slug, description, icon, color, image_key, created_at, updated_at, deleted_at) VALUES (${sqlStr(c.id)}, ${c.parentId ? sqlStr(c.parentId) : 'NULL'}, ${sqlStr(c.name)}, ${sqlStr(c.slug)}, ${sqlStr(c.description)}, ${sqlStr(c.icon)}, '', NULL, ${c.createdAt}, ${c.updatedAt}, NULL);`,
      );
    }

    for (const i of items) {
      const tagsJson = JSON.stringify(i.tags);
      const tagsText = i.tags.join(' ');
      lines.push(
        `INSERT INTO items (id, container_id, name, quantity, unit, description, tags_json, tags_text, image_key, created_at, updated_at, deleted_at) VALUES (${sqlStr(i.id)}, ${i.containerId ? sqlStr(i.containerId) : 'NULL'}, ${sqlStr(i.name)}, ${i.quantity}, ${sqlStr(i.unit)}, ${sqlStr(i.description)}, ${sqlStr(tagsJson)}, ${sqlStr(tagsText)}, NULL, ${i.createdAt}, ${i.updatedAt}, NULL);`,
      );
    }

    for (const cat of categories) {
      lines.push(
        `INSERT INTO categories (id, name, icon, default_container_id, default_tags_json, keywords_json, sort_order, created_at, updated_at, deleted_at) VALUES (${sqlStr(cat.id)}, ${sqlStr(cat.name)}, ${sqlStr(cat.icon)}, ${cat.defaultContainerId ? sqlStr(cat.defaultContainerId) : 'NULL'}, ${sqlStr(JSON.stringify(cat.defaultTags))}, ${sqlStr(JSON.stringify(cat.keywords))}, ${cat.sortOrder}, ${cat.createdAt}, ${cat.updatedAt}, NULL);`,
      );
    }

    console.log(
      `Prepared seed: ${containers.length} nested containers, ${items.length} realistic items, and ${categories.length} linked categories.`,
    );
  } else {
    console.log('Prepared cleanup for all seed-* records and preset categories.');
  }

  lines.push('PRAGMA foreign_keys = ON;');
  return lines.join('\n');
}

const sql = generateSql(isUnseed);
const tmpFile = path.join(os.tmpdir(), `findgel-seed-${Date.now()}.sql`);
fs.writeFileSync(tmpFile, sql, 'utf8');

try {
  execFileSync(
    process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
    ['exec', 'wrangler', 'd1', 'execute', 'findgel-db', '--local', '--file', tmpFile],
    { cwd: PROJECT_DIR, stdio: ['ignore', 'pipe', 'inherit'], shell: process.platform === 'win32' },
  );
  console.log(isUnseed ? 'Seed cleanup complete.' : 'Local D1 seeded successfully.');
} finally {
  fs.rmSync(tmpFile, { force: true });
}
