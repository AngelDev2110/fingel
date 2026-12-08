<p align="center">
  <img src="public/icons/icon.svg" alt="Findgel" width="56" height="56" />
</p>

<h1 align="center">Findgel</h1>

<p align="center">
  Inventario doméstico local-first para encontrar y guardar tus cosas en segundos.<br />
  PWA instalable en iPhone y escritorio, desplegable a <strong>$0/mes sin tarjeta</strong> en Cloudflare.
</p>

---

## Qué incluye

- **Búsqueda instantánea (`<1 ms`):** índice local en memoria con MiniSearch, insensible a acentos en español y tolerante a errores tipográficos, más filtros rápidos por etiqueta y estado _Sin stock_.
- **Ubicaciones anidadas ilimitadas:** organiza por niveles (`Recámara / Clóset / Caja negra / Organizador de cables`) con conteo recursivo y prevención de ciclos. Mover una caja traslada todo su contenido en `O(1)`.
- **Captura sin fricción:** hoja inferior en móvil y modal en PC (`N`) con ubicaciones recientes en un toque, creación inline de subcajas, selector de cantidad, modo _Seguir agregando_ y _Deshacer_.
- **Vista de Catálogos:** administra **Categorías** rápidas (con 72 íconos SVG buscables), **Sugerencias** automáticas en `<1 ms` (probador en vivo, reglas por palabra clave y diccionario de etiquetas) y **Plantillas** iniciales del hogar.
- **Fotos privadas a $0:** compresión dual en el cliente (miniatura y vista completa), caché offline y visor Lightbox respaldado por Cloudflare Workers KV.
- **Privacidad y portabilidad:** acceso de dueño único con Passkeys (**Face ID / Windows Hello**) o clave maestra, sincronización delta offline-first y respaldo completo en JSON.

## Stack

| Capa                  | Tecnología                                                                              |
| :-------------------- | :-------------------------------------------------------------------------------------- |
| Frontend PWA          | Svelte 5, TypeScript, Vite, `vite-plugin-pwa`, IndexedDB, MiniSearch, `@lucide/svelte`  |
| Backend               | Cloudflare Workers (Static Assets + API), Hono                                          |
| Base de datos y fotos | Cloudflare D1 (SQLite + FTS5) y Cloudflare Workers KV (`MEDIA_KV`)                      |
| Seguridad             | WebAuthn Passkeys (`@simplewebauthn/server`), cookies `HttpOnly` firmadas con WebCrypto |

## Inicio rápido local

Requiere Node.js 20+ y `pnpm`.

```bash
cp .dev.vars.example .dev.vars
pnpm install
pnpm run db:migrate:local
pnpm run dev
```

- **App web (Vite):** `http://localhost:47173`
- **API y D1 local (Wrangler):** `http://127.0.0.1:47878`
- **Clave maestra local por defecto:** `findgel-dev` (configurable en `.dev.vars`)

Para cargar un inventario de prueba realista (53 ubicaciones en 5 niveles y 520 objetos):

```bash
pnpm run db:seed:local
```

## Despliegue gratuito en Cloudflare ($0, sin tarjeta)

1. Autentícate en Wrangler:
   ```bash
   pnpm exec wrangler login
   ```
2. Crea la base D1 y pega el `database_id` en `wrangler.jsonc`:
   ```bash
   pnpm exec wrangler d1 create findgel-db
   ```
3. _(Opcional, para fotos privadas)_ Crea el namespace KV y pega su `id` en `wrangler.jsonc`:
   ```bash
   pnpm exec wrangler kv namespace create MEDIA_KV
   ```
4. Aplica las migraciones en producción y configura tus secretos:
   ```bash
   pnpm run db:migrate:remote
   pnpm exec wrangler secret put SESSION_SECRET
   pnpm exec wrangler secret put OWNER_SECRET
   ```
5. Despliega la PWA y la API juntas:
   ```bash
   pnpm run deploy
   ```
6. En iPhone, abre la URL en Safari, toca **Compartir > Agregar a inicio** y registra tu Passkey desde **Ajustes**.

## Comandos principales

| Comando                  | Descripción                                                         |
| :----------------------- | :------------------------------------------------------------------ |
| `pnpm run dev`           | Levanta API local (`47878`) y frontend Vite (`47173`) en paralelo   |
| `pnpm run preview`       | Compila y sirve la app completa desde Wrangler local                |
| `pnpm run check`         | Verifica tipos con `tsc` y `svelte-check`                           |
| `pnpm run test`          | Ejecuta las pruebas unitarias con Vitest                            |
| `pnpm run format`        | Formatea todo el proyecto con Prettier + Svelte                     |
| `pnpm run format:check`  | Valida el formato sin modificar archivos                            |
| `pnpm run db:seed:local` | Carga datos de ejemplo en D1 local (`db:unseed:local` para limpiar) |
| `pnpm run deploy`        | Compila y despliega a Cloudflare Workers                            |

## Atajos de teclado

- `Ctrl K` o `/` enfoca el buscador desde cualquier vista.
- `N` abre la ventana para agregar un objeto.
- `Esc` limpia la búsqueda o cierra el diálogo activo.

## Guías del proyecto

- [docs/ANTI_AI_SLOP.md](docs/ANTI_AI_SLOP.md): principios de interfaz y criterio visual.
- [docs/UX_LOADERS_Y_FEEDBACK.md](docs/UX_LOADERS_Y_FEEDBACK.md): pautas de estados de carga, progreso y mensajes.

## Licencia

[MIT](LICENSE)
