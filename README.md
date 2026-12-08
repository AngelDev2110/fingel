# Findgel

**Findgel** es un sistema open source de inventario doméstico diseñado para encontrar y registrar dónde guardaste tus cosas en segundos, con latencia percibida de **0 ms**, costo **\$0 sin tarjeta de crédito** y experiencia PWA optimizada para **iPhone y PC**.

## Arquitectura y funciones

- **Frontend PWA:** Svelte 5 + Vite + `vite-plugin-pwa`, espejo local en IndexedDB, búsqueda instantánea en memoria con **MiniSearch** (sin acentos y tolerante a errores tipográficos) e íconos SVG uniformes con `@lucide/svelte`.
- **Interfaz visual de guardado rápido:** hoja inferior en iPhone y modal centrado en PC (`N` o `+ Guardar objeto`) con ubicaciones recientes en un toque, árbol buscable con creación inline de subcajas, stepper de cantidad, etiquetas/nota bajo divulgación progresiva, modo _Seguir agregando_ y botón _Deshacer_.
- **Buscador puro:** filtra en `<1 ms` por nombre, etiqueta, nota o ruta de contenedor, con acceso directo a guardar cuando no hay coincidencias.
- **Backend en un solo Edge Worker:** Cloudflare Workers + Static Assets + **Hono** (TypeScript en V8) + **Cloudflare D1 (SQLite)** con FTS5 y CTEs recursivos anti-ciclos.
- **Contenedores anidados ilimitados:** `Cuarto / Clóset / Caja Negra / Organizador de cables`. Mover una caja mueve todo su contenido en $O(1)$.
- **Privacidad single-owner:** Passkeys nativas (**Face ID / Windows Hello**) y cookie HttpOnly firmada con WebCrypto HMAC (<1 ms CPU).
- **Criterio visual:** reglas documentadas en [docs/ANTI_AI_SLOP.md](docs/ANTI_AI_SLOP.md).

## Desarrollo local

```bash
pnpm install
pnpm run db:migrate:local
pnpm run dev
```

- Web (Vite HMR): `http://localhost:47173`
- API + D1 local (Wrangler): `http://127.0.0.1:47878`
- Clave maestra local por defecto (`.dev.vars`): `findgel-dev`

## Despliegue gratuito en Cloudflare (\$0, sin tarjeta)

1. Inicia sesión en Wrangler:
   ```bash
   pnpm exec wrangler login
   ```
2. Crea tu base de datos D1 gratuita y pega el `database_id` en `wrangler.jsonc`:
   ```bash
   pnpm exec wrangler d1 create findgel-db
   ```
3. Aplica las migraciones en remoto:
   ```bash
   pnpm run db:migrate:remote
   ```
4. Configura tus secretos privados:
   ```bash
   pnpm exec wrangler secret put SESSION_SECRET
   pnpm exec wrangler secret put OWNER_SECRET
   ```
5. Despliega la PWA + API en un solo comando:
   ```bash
   pnpm run deploy
   ```
6. En iPhone, abre la URL en Safari, toca **Compartir** y elige **Agregar a inicio**; luego registra tu Passkey en Ajustes.

## Pruebas y verificación

```bash
pnpm run test
pnpm run check
pnpm run build
```

## Licencia

MIT
