# Guía Anti AI Slop para Findgel

Este documento cataloga los patrones visuales, estructurales, tipográficos y de redacción conocidos como **AI Slop** (_interfaces genéricas producidas por promedios estadísticos de LLMs_) y define las reglas estrictas que **Findgel** debe cumplir para sentirse como una herramienta construida con intención, criterio y oficio.

---

## 1. ¿Qué es el AI Slop en UI/UX y por qué ocurre?

Cuando un modelo generativo diseña una interfaz sin restricciones concretas, converge hacia los patrones más frecuentes en su conjunto de entrenamiento: defaults de Tailwind, clones de dashboards SaaS de Dribbble 2022–2024 y convenciones de demos rápidas. El resultado funciona técnicamente, pero es inmediatamente reconocible como genérico, ruidoso y carente de identidad.

El objetivo en **Findgel** no es decorar la pantalla para que "parezca terminada", sino aplicar **cromo silencioso** (_quiet chrome_): la interfaz se aparta para que tus objetos y sus ubicaciones sean lo único que compite por tu atención.

---

## 2. Catálogo Completo de Patrones AI Slop (y Cómo Evitarlos)

### 2.1 Iconografía y Abuso de Emojis

| Patrón AI Slop (Prohibido)                                                                                             | Por qué falla                                                                                                                                          | Regla Anti-Slop en Findgel                                                                                                                                                 |
| :--------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Emojis Unicode como íconos de UI** (`📦`, `🏠`, `⚡`, `⚙`, `📍`, `✨`, `🔐`)                                         | Se renderizan distinto en iOS, Windows y Android; introducen colores saturados aleatorios; rompen la jerarquía monocromática y dan aspecto de juguete. | **Cero emojis en el cromo de la interfaz.** Usar un único sistema SVG monocromático (`@lucide/svelte`, importación directa por subruta) con `strokeWidth={1.75}` uniforme. |
| **Caracteres tipográficos crudos como controles** (`✕`, `✎`, `⇄`, `⌕`, `⬇`, `⬆`, `↻`)                                  | Tienen grosores, alturas ópticas y alineaciones inconsistentes entre fuentes del sistema.                                                              | Reemplazar todos por íconos SVG geométricos del mismo set (`16px` en controles compactos, `18px–20px` en barra principal).                                                 |
| **Íconos decorativos por relleno** (un ícono en cada título, botón o bullet aunque no aporte significado)              | Genera ruido visual y obliga al ojo a escanear ruido repetido.                                                                                         | Poner ícono solo cuando acelera el reconocimiento (navegación, acciones compactas, tipo de contenedor). Si el texto ya es claro, omitir el ícono.                          |
| **Cliché del "ícono dentro de caja brillante"** (cuadrado redondeado con fondo degradado/brillo encima de cada bloque) | Marca registrada de templates autogenerados.                                                                                                           | Usar íconos limpios sobre el fondo o con un contenedor neutro sutil únicamente en selecciones de catálogo.                                                                 |
| **Mezcla de estilos de íconos** (mezclar rellenos, duotono, trazo de 1px y trazo de 2.5px)                             | Desarma la coherencia visual inmediatamente.                                                                                                           | Un solo set, un solo peso de trazo (`1.75px`), terminaciones redondeadas consistentes.                                                                                     |

---

### 2.2 Color, Gradientes y Superficies

| Patrón AI Slop (Prohibido)                                                                          | Por qué falla                                                                                         | Regla Anti-Slop en Findgel                                                                                                                                                                  |
| :-------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Síndrome del gradiente púrpura/cyan-indigo** (`#38bdf8` → `#6366f1`, `indigo-500` → `purple-600`) | Es el cliché más reconocible de apps generadas por IA en 2024–2026.                                   | **Prohibidos los gradientes decorativos** en botones, textos, fondos e ícono de la app. Usar superficies planas y sólidas.                                                                  |
| **Modo oscuro "vacío espacial" azulado** (`#000000` o `#0e1116` con gris-slate apagado `#8e9aaf`)   | Fatiga visual por contraste extremo o texto secundario ilegible; idéntico a miles de demos genéricas. | Usar **neutros cálidos intencionales**: papel/piedra suave en modo claro (`#f8f7f4` / `#ffffff`) y grafito cálido en modo oscuro (`#141413` / `#1c1b19`), con contraste WCAG AA verificado. |
| **Halos, glows y blobs radiales de fondo** (`box-shadow` de neón, radial gradients difusos)         | Añaden ruido sin función semántica y empeoran legibilidad.                                            | Eliminar halos decorativos. Reservar anillos de foco (`outline` / `ring`) únicamente para foco de teclado accesible.                                                                        |
| **Texto con gradiente** (`background-clip: text`)                                                   | Reduce contraste y grita plantilla de landing page.                                                   | Todo texto en tinta sólida de alto contraste.                                                                                                                                               |
| **Abuso de color en estados neutros**                                                               | Cuando todo brilla en azul/verde/morado, nada destaca.                                                | **Un solo color de acento primario** reservado para acción principal y foco; colores semánticos (`danger`, `success`, `warning`) solo para estados reales.                                  |

---

### 2.3 Layout, "Carditis" y "Pill Soup"

| Patrón AI Slop (Prohibido)                                                                    | Por qué falla                                                                                                            | Regla Anti-Slop en Findgel                                                                                                                                                            |
| :-------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Carditis (tarjetas dentro de tarjetas)**                                                    | Encerrar cada fila en una tarjeta con borde, sombra y margen desperdicia espacio vertical y fragmenta el escaneo visual. | En listas de inventario usar **filas densas en una superficie continua** separadas por divisores finos de `1px`, estilo Linear / Apple Notes.                                         |
| **Pill Soup (sopa de pastillas `border-radius: 999px`)**                                      | Convertir contadores, estados, metadatos, rutas, tags y avisos en docenas de óvalos compitiendo visualmente.             | Mostrar contadores y metadatos como **texto tabular discreto** (`tabular-nums`). Limitar chips compactos (`border-radius: 6px`) a etiquetas filtrables reales o estados interactivos. |
| **Borde izquierdo de color grueso** (`border-left: 4px solid purple`)                         | Cliché clásico de componentes generados en una sola pasada.                                                              | Indicar selección con fondo sutil de superficie o una barra de acento fina y precisa (`2px`).                                                                                         |
| **Grids simétricas artificiales de 3 columnas**                                               | Relleno visual forzado que no responde al contenido real.                                                                | Diseñar la geometría en torno al flujo real: árbol lateral estrecho + lista central escaneable + hoja de captura enfocada.                                                            |
| **Glassmorphism gratuito** (`backdrop-filter: blur` sobre fondos sin sentido)                 | Reduce contraste, cuesta GPU en móviles y se ve artificial cuando no hay capas superpuestas reales.                      | Usar fondos sólidos opacos. Permitir desenfoque muy sutil solo en el `::backdrop` de un `<dialog>` modal o una barra pegajosa móvil si mantiene contraste >= 4.5:1.                   |
| **Radios inconsistentes o exagerados** (`rounded-2xl` en botones pequeños o mezcla aleatoria) | Sensación esponjosa e imprecisa.                                                                                         | Escala estricta de 3 radios: `6px` (controles/inputs/chips), `10px` (paneles/listas), `14px` (modales/sheets).                                                                        |

---

### 2.4 Tipografía y Jerarquía

| Patrón AI Slop (Prohibido)                                                                                      | Por qué falla                                                      | Regla Anti-Slop en Findgel                                                                                                                                                                    |
| :-------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Micro-etiquetas en MAYÚSCULAS con tracking exagerado** (`CONTENEDORES`, `ANALYTICS OVERVIEW`) por todos lados | Satura la jerarquía con subtítulos burocráticos innecesarios.      | Preferir mayúscula inicial normal (`Contenedores`), peso medio (`500–600`) y contraste de color.                                                                                              |
| **Números proporcionales que "bailan"** en contadores y steppers                                                | Al pulsar `+`/`-` el layout vibra horizontalmente.                 | Aplicar `font-variant-numeric: tabular-nums` en toda cantidad, contador y fecha.                                                                                                              |
| **Jerarquía plana** (todo el texto con tamaño y peso parecidos)                                                 | Obliga a leer cada línea para distinguir nombre, ubicación y nota. | Contraste claro en 3 niveles: Título de objeto (`15px`, `550`, tinta principal), Ruta/ubicación (`13px`, `500`, tinta secundaria con separador limpio), Nota (`13px`, `400`, tinta atenuada). |
| **Líneas huérfanas** en mensajes cortos y estados vacíos                                                        | Deja una palabra suelta al final de títulos o avisos.              | Usar `text-wrap: balance` en encabezados y `text-wrap: pretty` en párrafos cortos.                                                                                                            |

---

### 2.5 Microcopy y Tono de Voz

| Patrón AI Slop (Prohibido)                                                                                            | Por qué falla                                                               | Regla Anti-Slop en Findgel                                                                                                               |
| :-------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| **Epidemia de rayas largas (`—`)** en cada subtítulo, botón o ítem de ayuda                                           | Marca textual inmediata de generación por LLM.                              | Usar puntos, dos puntos o saltos visuales limpios en lugar de rayas largas decorativas.                                                  |
| **Frases entusiastas o genéricas** ("Tu inventario está listo", "Bienvenido de vuelta", "¡Potencia tu organización!") | Suena falso y agrega palabras que el usuario ignora después del primer día. | Redacción breve, literal y operativa: _"Sin objetos todavía"_, _"Guardar objeto"_, _"Mover a..."_.                                       |
| **Badges de marketing vacíos** (`Nuevo`, `Pro`, `Rápido`, `Beta ✨`) dentro de la app                                 | Distracción sin valor informativo.                                          | Solo mostrar indicadores funcionales reales (ej. estado de sincronización únicamente cuando sincroniza, falla o hay cambios pendientes). |
| **Placeholders que son manuales completos** (`Buscar o guardar: cable hdmi x2 @caja-roja #tech // nota`)              | Intimida y obliga a memorizar sintaxis para una tarea cotidiana.            | Placeholders mínimos: _"Buscar objetos o ubicaciones..."_ en el buscador; _"Ej. Cable HDMI 2m"_ en el formulario de guardado.            |

---

### 2.6 Interacción, Formularios y Ergonomía

| Patrón AI Slop (Prohibido)                                      | Por qué falla                                                                                                                                 | Regla Anti-Slop en Findgel                                                                                                                                                  |
| :-------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Forzar sintaxis tipo CLI como único flujo de creación**       | Excelente como atajo secundario, terrible como interfaz principal en celular o cuando solo quieres guardar algo rápido sin recordar símbolos. | Proveer una **interfaz visual dedicada y ultrarrápida** (Bottom Sheet en iPhone, Modal centrado en PC) con ubicación en 1 toque, stepper táctil y creación inline de cajas. |
| **Ocultar acciones críticas solo bajo `:hover`**                | En iPhone (sin hover) las acciones desaparecen o quedan ambiguas.                                                                             | Diseñar controles visibles o accesibles por toque directo (>= 40px–44px en móvil) sin depender de hover.                                                                    |
| **Animaciones largas, rebotes o shimmers innecesarios**         | Hacen sentir lenta una app cuya prioridad #1 es la velocidad.                                                                                 | Transiciones cortas y nítidas (`100–160ms ease-out`), respeto estricto a `prefers-reduced-motion: reduce`, y UI optimista instantánea (`0 ms`).                             |
| **Estados destructivos sin salida ni deshacer**                 | Genera miedo a equivocarse o fricción con modales pesados.                                                                                    | Acciones reversibles con botón **Deshacer** en el aviso temporal; confirmación inline compacta solo para borrados permanentes.                                              |
| **Indicador de "Sincronizado" permanente llamando la atención** | Un punto verde gritando todo el día añade ruido si todo funciona bien.                                                                        | Mantener el estado discreto cuando está sincronizado y resaltarlo solo cuando está sin conexión, sincronizando o con pendientes.                                            |

---

## 3. Auditoría Honesta de Findgel v0.1 (Estado Actual)

Antes del refactor, estos son los patrones de AI Slop detectados en el código actual de Findgel:

| Archivo                                                                   | Patrón detectado en v0.1                                                                                                    | Acción correctiva planeada                                                                                                                                                   |
| :------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public/icons/icon.svg` y PNGs                                            | Gradiente cyan-a-indigo (`#38bdf8` → `#6366f1`) sobre fondo oscuro genérico.                                                | Rediseñar ícono geométrico plano con paleta sobria de Findgel.                                                                                                               |
| `src/client/app.css`                                                      | Paleta genérica GitHub Dark + Tailwind Sky (`#0e1116` + `#38bdf8`), pills `999px` en exceso y sombras de tarjeta repetidas. | Migrar a neutros cálidos + un acento sobrio + escala estricta de radios + lista continua con divisores finos.                                                                |
| `src/client/components/OmniBar.svelte`                                    | Mezcla búsqueda y captura CLI obligatoria; usa `⚡`, `⌕`, `✕`, `📍`, `✨`, `📝`; preview en "pill soup".                    | Convertir en `SearchBar.svelte` limpio enfocado en búsqueda instantánea + botón directo para abrir el guardado visual (manteniendo captura rápida solo como atajo opcional). |
| `src/client/components/ResultList.svelte`                                 | Carditis (cada objeto en su propia tarjeta con borde y sombra) + emojis `📦`/`📥`.                                          | Lista unificada de filas densas con divisores de `1px`, íconos SVG Lucide y jerarquía tipográfica clara.                                                                     |
| `src/client/components/ContainerTree.svelte` y `ContainerTreeNode.svelte` | Emojis `🏠`, `📥`, `📦`, `⚡` + símbolos crudos `⇄`, `✎`, `▾`, `▸` + micro-header en MAYÚSCULAS con tracking.               | Íconos SVG Lucide uniformes (`16px`, `strokeWidth={1.75}`), jerarquía limpia y menú contextual/acciones ordenadas.                                                           |
| `src/client/components/EditDialog.svelte`                                 | `ICON_CHOICES` basado en 12 emojis Unicode (`📦`, `🛏️`, `🧰`, `🔌`, etc.).                                                  | Selector de íconos SVG curados por clave semántica (`box`, `plug`, `wrench`, `bed`, etc.) con migración retroactiva automática.                                              |
| `src/client/components/AuthGate.svelte` y `SettingsDialog.svelte`         | Emojis `📦`, `🔐`, símbolos `⬇`, `⬆`, `↻` y rayas largas `—` en la lista de ayuda.                                          | Íconos SVG consistentes, copy directo sin rayas largas decorativas.                                                                                                          |
| `src/client/App.svelte`                                                   | Sin botón primario dedicado para guardar objetos; emojis en header y títulos; sync pill permanente.                         | Botón primario `+ Guardar objeto` (y barra inferior táctil en iPhone), cero emojis, indicador de sync silencioso.                                                            |

---

## 4. Checklist de Revisión Pre-Entrega (Para Cada Cambio de UI)

Antes de aprobar cualquier componente o vista en Findgel, verificar:

1. **Cero emojis en el código UI:** Búsqueda en `src/client/` sin emojis Unicode ni caracteres de control crudos (`✕`, `✎`, `⇄`, `⚙`, `⌕`) usados como íconos.
2. **Prueba de entrecerrar los ojos (_Squint Test_):** Al ver la pantalla desenfocada, ¿destacan el buscador, el botón principal y los nombres de los objetos, o todo compite por igual en cajas y pastillas?
3. **Paleta disciplinada:** ¿Hay algún gradiente decorativo, glow o color fuera de los tokens definidos en `app.css`?
4. **Densidad y alineación:** ¿Los números usan `tabular-nums`? ¿Las filas comparten divisores limpios en vez de tarjetas redundantes?
5. **Prueba en pulgar (iPhone 390px) y teclado (Desktop):** ¿Se puede guardar un objeto en <= 4 segundos tanto con una sola mano en iPhone como sin soltar el teclado en PC?
6. **Microcopy humano:** ¿Hay rayas largas innecesarias (`—`), saludos vacíos o exclamaciones gratuitas?
7. **Accesibilidad real:** Contraste >= 4.5:1 en claro y oscuro, foco visible de teclado, diálogos nativos `<dialog closedby="any">` con fallback Safari y respeto a `prefers-reduced-motion`.
