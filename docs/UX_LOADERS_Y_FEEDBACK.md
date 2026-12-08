# Pauta UX de Loaders, Skeletons, Progreso y Mensajes en Findgel

Esta guía define los estándares vinculantes para todos los estados de carga, progreso de imágenes, transiciones asíncronas y mensajes de estado en **Findgel**. Complementa a [ANTI_AI_SLOP.md](./ANTI_AI_SLOP.md) y aplica a cualquier vista o función nueva.

---

## 1. Principio rector: cromo silencioso y honestidad

Findgel es una aplicación **local-first**: la velocidad real (`<1 ms` en búsqueda, `0 ms` percibidos en acciones frecuentes) siempre gana a los loaders decorativos. Un indicador de carga solo existe para responder dos preguntas del usuario:

1. _¿La app registró mi acción o se congeló?_
2. _¿Cuánto falta y están a salvo mis datos si falla la red?_

---

## 2. Matriz de decisión por latencia y tipo de operación

| Escenario                                                                                                                    | Latencia esperada     | Patrón obligatorio                                                                                                                                                                                                                                                                                                                                                                                                   | Prohibido                                                                                                                             |
| :--------------------------------------------------------------------------------------------------------------------------- | :-------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------ |
| **Mutación optimista local** (sumar/restar cantidad, guardar texto, mover contenedor, filtrar)                               | `0 ms` percibidos     | **Sin loader.** Actualizar la UI al instante y mostrar toast breve (con **Deshacer** cuando aplique).                                                                                                                                                                                                                                                                                                                | Spinners bloqueantes, modales de _"Guardando..."_ o bloquear la lista.                                                                |
| **Operación rápida en red o disco** (lectura de IndexedDB, sync delta de 1 cambio)                                           | `< 150–250 ms`        | **Umbral anti-parpadeo.** Esperar `150 ms` (skeletons) o `250 ms` (indicador de sync) antes de mostrar nada.                                                                                                                                                                                                                                                                                                         | Flashear un skeleton o un aviso de _"Sincronizando"_ durante 80 ms.                                                                   |
| **Carga estructural de vista** (arranque sin caché, primera sincronización tras login, lista de Passkeys)                    | `> 150 ms`            | **Skeleton estructural fiel** (`.fg-skeleton`) que replica exactamente las dimensiones del contenido real (`0 CLS`).                                                                                                                                                                                                                                                                                                 | Pantallas vacías con texto genérico o mostrar _"Sin objetos todavía"_ antes de completar la primera descarga.                         |
| **Transferencia con tamaño conocido** (subida de foto a Cloudflare KV, cargas en lote)                                       | Variable (`> 200 ms`) | **Barra `<progress value max="100">` nativa determinada** + porcentaje `tabular-nums` + fase activa + botón **Cancelar**.                                                                                                                                                                                                                                                                                            | Spinners genéricos sin porcentaje cuando `xhr.upload.onprogress` conoce los bytes enviados.                                           |
| **Espera indeterminada en un control** (verificación Passkey/clave, compresión de foto, exportar/importar JSON, sync manual) | `200 ms – 5 s`        | **Spinner `<progress>` nativo compacto** (`14–16px`) dentro del botón o fila + verbo activo en gerundio.                                                                                                                                                                                                                                                                                                             | Desactivar el botón sin explicar qué ocurre o bloquear toda la pantalla.                                                              |
| **Carga de imágenes** (miniaturas y visor ampliado)                                                                          | `50 ms – 3 s`         | **Dimensiones fijas + lazy loading + caché offline + carga progresiva:** miniaturas de `56–60px` (`240px` Retina) con `loading="lazy"`, caché `CacheFirst` en Service Worker (precargada al subir y limpiada al cerrar sesión), pulso diferido (`120 ms`) y fade `150 ms`; en Lightbox mostrar miniatura cacheada (`thumb`) con barra `<progress>` indeterminada fina arriba y crossfade a alta resolución (`full`). | Cuadros rotos del navegador, saltos de layout, descargar de nuevo fotos recién subidas o borrar la miniatura si falla la foto grande. |

---

## 3. Reglas técnicas y de accesibilidad (Modern Web Guidance)

1. **Elemento `<progress>` nativo para barras y spinners:**
   - **Barras (`ProgressBar.svelte`):** usar `<progress value={percent} max="100">` (o sin `value` para estado indeterminado) con `appearance: none`, `container-type: inline-size`, animación por `translate` en `cqi` y reglas separadas `::-webkit-progress-value` / `::-moz-progress-bar`.
   - **Spinners (`LoadingSpinner.svelte`):** usar `<progress class="fg-spinner" aria-label="...">` sin atributo `value`, con `conic-gradient()`, `@supports (background-clip: border-area)` + respaldo `mask-image`, y soporte `@media (forced-colors: active)`.
   - **Prohibido:** nunca colocar texto dentro de `<progress>`, nunca asignar `tabindex` ni llamar `.focus()` sobre `<progress>`, y nunca poner `aria-busy` sobre `<div>` genéricos sin rol.
2. **Anuncios accesibles sin ruido:**
   - Usar `role="status"` + `aria-live="polite"` para fases y finalizaciones (ej. _"Foto lista · 118 KB"_).
   - Usar `role="alert"` exclusivamente para errores accionables.
   - Marcar todos los skeletons visuales con `aria-hidden="true"` y acompañar la región con un texto breve para lectores de pantalla.
3. **Movimiento reducido (`prefers-reduced-motion: reduce`):**
   - Nunca desactivar la animación de `<progress:indeterminate>` con `animation: none` (deja ancho `0` en Chromium); en su lugar, desacelerar la duración (`10s` en barras, `6s` con arco fijo en spinners).
   - En skeletons (`.fg-skeleton`), desactivar el pulso y dejar una superficie neutra estática.
4. **Cero AI Slop visual:**
   - Sin gradientes decorativos ni shimmers brillantes tipo arcoíris; usar exclusivamente los tokens neutros cálidos (`--surface-elev`, `--border`) y el acento editorial cobalto (`--accent`).
   - Usar `font-variant-numeric: tabular-nums` en porcentajes, pesos de archivo y contadores.

---

## 4. Pauta de microcopy legible en español

Fórmula para todo estado o error: **Qué ocurre + estado de tus datos (si hay red lenta/offline) + acción siguiente si falla**.

### Reglas de redacción

- Verbos concretos en gerundio para procesos activos (_"Preparando foto..."_, _"Subiendo foto... 64%"_, _"Descargando tu inventario..."_, _"Importando respaldo..."_).
- Sin códigos técnicos en la UI (`SYNC_FAILED`, `IMPORT_FAILED`, `UPLOAD_FAILED` deben traducirse a frases humanas).
- Sin signos de exclamación gratuitos, sin saludos vacíos y sin rayas largas decorativas (`—`); usar punto medio (`·`) o punto final.
- En estados offline, tranquilizar explícitamente al usuario: _"Sin conexión · guardado en este dispositivo"_.

### Ejemplos estándar

| Contexto                         | Copy aprobado                                                         |
| :------------------------------- | :-------------------------------------------------------------------- |
| Compresión de foto               | `Preparando foto...`                                                  |
| Subida con progreso              | `Subiendo foto... 64%`                                                |
| Escritura final en servidor      | `Guardando en Cloudflare...`                                          |
| Foto completada                  | `Foto lista · 118 KB (antes 3.8 MB)`                                  |
| Lightbox cargando full           | `Cargando alta resolución...`                                         |
| Error cargando foto              | `No se pudo cargar la foto. Revisa tu conexión.` + botón `Reintentar` |
| Sync en barra superior (>250 ms) | `Sincronizando cambios...`                                            |
| Modo sin conexión                | `Sin conexión · guardado aquí`                                        |
| Error de sincronización          | `No se pudo sincronizar · Reintentar`                                 |
| Primera descarga tras login      | `Descargando tu inventario...`                                        |
| Acceso con Passkey               | `Esperando Passkey...`                                                |
| Acceso con clave maestra         | `Verificando clave...`                                                |
| Exportar / Importar JSON         | `Exportando respaldo...` / `Importando respaldo...`                   |

---

## 5. Checklist antes de aprobar cualquier nueva función asíncrona

1. ¿La acción es local-first? Si sí, ¿responde en `0 ms` sin spinner bloqueante?
2. Si requiere red o disco lento, ¿respeta el umbral de `150–250 ms` para evitar parpadeos?
3. Si sube archivos o procesa lotes, ¿muestra `<progress>` real con porcentaje `tabular-nums` y permite cancelar?
4. Si muestra imágenes, ¿tiene dimensiones explícitas (`0 CLS`), transición suave y fallback limpio offline?
5. ¿Todos los mensajes de progreso y error están en español humano y funcionan bien bajo `prefers-reduced-motion: reduce`?
