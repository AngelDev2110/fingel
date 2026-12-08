# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Usuario principal:** Dueño único en su hogar que usa **Findgel** desde **iPhone (Safari / PWA instalada en pantalla de inicio)** y **PC (escritorio)** para recordar y actualizar dónde guardó sus pertenencias cotidianas (cables, adaptadores, herramientas, documentos, accesorios, repuestos).
- **Audiencia secundaria (Open Source):** Desarrolladores y usuarios técnicos que clonan el repositorio y despliegan su propia instancia personal en el plan gratuito de Cloudflare Workers + D1.

## Product Purpose

Resolver el olvido cotidiano de dónde se guardó un objeto en casa (por ejemplo, si un cable está en una caja del clóset o en el organizador de cables del escritorio).

El éxito del producto se mide por dos objetivos operativos:

1. Encontrar la ubicación exacta de cualquier objeto en menos de 2 segundos.
2. Registrar o mover un objeto en menos de 4 segundos con fricción mínima, evitando el abandono típico de apps de inventario doméstico.

## Positioning

Inventario doméstico **local-first** de costo cero (sin tarjeta de crédito) desplegable en un único Edge Worker con SQLite (Cloudflare D1), que combina:

- Búsqueda instantánea en memoria (`<1 ms`, insensible a acentos en español y tolerante a errores tipográficos) y escritura optimista (`0 ms` percibidos) respaldada por sincronización delta con D1.
- Contenedores anidados ilimitados donde mover una caja física traslada automáticamente todo su contenido en una sola operación $O(1)$.
- Separación explícita entre un **buscador puro** y una **interfaz visual dedicada para guardar objetos** con ubicaciones recientes en un toque y creación inline de subcajas.

## Operating Context

- **Escenarios de uso reales:** De pie junto a un clóset, escritorio o cochera usando una sola mano en el iPhone (a veces con señal inestable), o en el escritorio de PC reorganizando cajas y buscando rápido con teclado (`Ctrl+K`, `N`).
- **Instalación móvil:** Diseñada como PWA instalable en pantalla de inicio en iOS para operar a pantalla completa y evitar la purga de caché de 7 días de Safari (ITP), manteniendo a Cloudflare D1 como fuente de verdad durable.
- **Idioma:** Español únicamente por ahora.

## Capabilities and Constraints

- **Capacidades confirmadas (MVP actual):**
  - Contenedores anidados ilimitados con prevención de ciclos (cliente y SQLite `WITH RECURSIVE`), conteo recursivo de objetos y movimiento completo de subárboles.
  - Guardado visual de objetos (nombre, ubicación, cantidad, unidad opcional, etiquetas y nota bajo divulgación progresiva, modo _Seguir agregando_ y _Deshacer_).
  - Buscador puro `<1 ms` (MiniSearch en IndexedDB/RAM) y búsqueda FTS5 en servidor.
  - Sincronización delta entre iPhone y PC con cola de mutaciones idempotente y respaldo offline.
  - Autenticación de dueño único con Passkeys nativas (Face ID / Windows Hello) y clave maestra de recuperación con WebCrypto (`<1 ms` CPU).
  - Portabilidad total de datos mediante exportación e importación completa en JSON y base SQLite estándar.
- **Restricciones duraderas:**
  - Costo estrictamente de \$0/mes y sin requerir tarjeta de crédito en la nube (Cloudflare Workers + Static Assets + D1 + Cloudflare Workers KV para fotos privadas).
  - Respetar el límite de 10 ms de CPU activa en Cloudflare Workers Free.
  - Terminología principal en español: _Objetos_, _Ubicaciones_ / _Contenedores_, _Sin asignar_.
- **Capacidades v1.1 ya implementadas:**
  - Fotos privadas en objetos y contenedores almacenadas en Cloudflare Workers KV (`1 GB` gratis sin tarjeta), con compresión dual en el cliente (`1280px` completa + `160px` miniatura), progreso real de subida y visor Lightbox progresivo.
- **Decisiones explícitamente abiertas / futuras (v1.2+):**
  - Filtros rápidos (_Por reponer / stock 0_, etiquetas), estado _Prestado / Fuera de sitio_ y acciones en lote.
  - Inventario compartido multi-usuario y soporte multi-idioma (no comprometidos actualmente).
  - Etiquetas QR físicas imprimibles e historial de movimientos.

## Brand Commitments

- **Nombre:** Findgel.
- **Tono y voz:** Directo, breve y operativo en español; sin saludos vacíos, sin signos de exclamación gratuitos ni rayas largas decorativas.
- **Restricciones de identidad vinculantes:** Cero emojis Unicode en la interfaz (solo íconos SVG uniformes), buscador puro separado de la captura visual, y adhesión a las reglas documentadas en `docs/ANTI_AI_SLOP.md` y `docs/UX_LOADERS_Y_FEEDBACK.md`.

## Evidence on Hand

- Aplicación web funcional en `src/client/`, `src/server/` y `src/shared/` con 19 pruebas unitarias en Vitest (`pnpm run test`) y verificación de tipos (`pnpm run check`).
- Seed de desarrollo realista en `scripts/seed-dev.mjs` (53 contenedores anidados hasta 5 niveles y 520 objetos domésticos reales) para pruebas de velocidad y precisión.
- Documentación operativa y de diseño en `README.md`, `docs/ANTI_AI_SLOP.md` y esquema SQL en `migrations/0001_init.sql`.
- **Ausencias explícitas (no fabricar):** Sin testimonios de terceros, sin métricas de usuarios externos ni casos de estudio públicos.

## Product Principles

1. **Velocidad antes que ceremonias:** Cada acción frecuente (buscar, sumar/restar cantidad, guardar, mover) debe completarse en segundos con respuesta visual inmediata.
2. **Buscar no es programar:** El buscador busca; guardar usa una interfaz directa sin exigir memorizar sintaxis ni llenar formularios largos.
3. **La jerarquía física manda:** Cualquier contenedor puede vivir dentro de otro y moverse entero sin reescribir manualmente sus objetos.
4. **Cero costos y cero encierro:** Funciona a \$0 sin tarjeta de crédito y permite exportar e importar el inventario completo en cualquier momento.
5. **Cromo silencioso:** La interfaz se aparta para priorizar nombres de objetos y rutas de ubicación por encima de decoración o adornos.

## Accessibility & Inclusion

- Navegación completa por teclado en escritorio (`Ctrl+K` / `/` para buscar, `N` / `C` para guardar, `Esc` para cerrar o limpiar) y áreas táctiles amplias en iPhone.
- Contraste legible en modo claro y oscuro, foco visible de teclado, diálogos nativos accesibles y respeto a `prefers-reduced-motion`.
