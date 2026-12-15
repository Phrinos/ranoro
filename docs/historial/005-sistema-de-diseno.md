# 005 · SISTEMA DE DISEÑO: LÍNEA A CON LA APP CLARA (15-dic-2026)

**Estado:** construido y verde en el carril C (`plan/2026-12-15-durango-carroceria/C`). **PENDIENTE commit** (lo hace
el coordinador) y **PENDIENTE ship** (runbook del Corte 20). Solo presentación: no cambia datos, reglas, índices,
functions ni lógica de pantallas. No leyó ni escribió nada de producción. Corte 5 de
`docs/planes/2026-12-15-durango-carroceria.md`, riesgo normal. Decisiones D11, D12 y D29.

## Lo que pidió el dueño

Del plan, verbatim: «tokens y componentes base con la línea visual de D11, sin tocar la lógica de ninguna pantalla.»
Alcance: «Tokens de Tailwind 4 (`@theme`) en `src/app/globals.css`: color, tipografía con `next/font`, espaciado,
radios, sombras y movimiento con `prefers-reduced-motion`. Restyle de `src/components/ui/*` (shadcn). Wordmark SVG si
la dirección lo pide. Guía viva en `/sistema-de-diseno` (permiso `admin:settings`, `noindex`). `docs/design-system.md`.
No toca lógica de pantallas, sidebar ni sitio.»

Criterios de aceptación: capturas antes y después de 8 pantallas clave en el emulador; contraste AA verificado en los
pares de tokens; 0 colores sueltos nuevos fuera de los tokens (grep en el acta).

**D11, ELEGIDA por el dueño el 15-dic** (palabras del dueño: «Usa la dirección Taller de autor pero el admin claro, no
me gusta negro»): sitio público A tal cual, oscuro (Corte 8); app interna, login y acceso denegado **claros, sin
fondos negros ni grafito en ningún lado, tampoco en el menú ni en la barra superior**. Tokens base: fondo `#F6F4F0`,
tarjetas y menú `#FFFFFF`, seleccionado `#F1EDE6`, bordes `#E4E0D8` y `#CFC9BF`, texto `#16161A`, secundario `#57534D`,
tenue `#6B665F`. Reglas del rojo: `#C8102E` solo es marca (wordmark, barra de la sección activa, etapas completadas,
avance de la fecha compromiso, la palabra «promo»); nunca en un botón ni en un aviso; botón principal grafito
`#16161A` con texto blanco; destructivo y error con token propio `--destructive`, con ícono, texto y confirmación,
nunca solo color; colores de estado con AA medido; sin modo oscuro en la app; lo impreso sigue en blanco y negro.

## Intento 1 (bloqueado)

06:54 → 06:55: D11 decía PENDIENTE y el plan pedía detenerse con la pregunta. Se preguntó A, B o C (recomendación: B).
El dueño eligió A con la app clara (D29) y el coordinador relanzó el corte con el worktree al día con `main`
(`a5270317d`, cortes 3, 4, 6, 7, 9, 10 y 12 integrados).

## Lo construido

- **`src/app/globals.css`** (reescrito; archivo caliente del carril C):
  - Dos ámbitos con los mismos nombres de token: `:root, .theme-app` (app clara, 51 colores) y `.theme-site` (sitio
    oscuro, 38 colores; lo que no redefine lo hereda). Los valores son tripletas HSL con su hex en comentario.
  - `@theme inline` mapea `--color-*: hsl(var(--*))`: la utilidad compila a `hsl(var(--x))` y se resuelve por
    elemento, así que `.theme-site` recolorea su subárbol. Consecuencia: Tailwind **no emite** las variables
    `--color-*` (medido: 0 apariciones de `--color-brand:` en el CSS compilado); en estilos en línea se usa
    `hsl(var(--brand))`.
  - Tokens nuevos: `border-strong`, `subtle-foreground`, `overlay`, `brand`, `brand-foreground`, `brand-text`,
    `success`, `warning`, `info`, `violet` (cada uno con `-foreground` y `-soft`), `destructive-soft`.
  - `@theme`: `--font-sans` (Archivo), espaciado `sidebar` (14.5rem), `control` (40 px), `touch` (44 px); radios
    `sm/md/lg` desde `--radius-control` y `--radius` (el sitio va a 0); sombras con `--shadow-color`; curvas
    `--ease-standard/enter/exit` y duraciones `--duration-fast/base/slow`.
  - Utilidades `type-display` (ancho y peso por ámbito: 112 %/800 en la app, 62 %/900 en el sitio), `type-figure`
    (cifras tabulares) y `type-eyebrow`.
  - Subconjunto de animaciones compatible con `tw-animate-css` (`animate-in/out`, `fade-*`, `zoom-*`, `slide-*`): las
    clases ya estaban en los componentes y en ~40 pantallas, pero no generaban CSS porque el paquete nunca se
    instaló. Sin dependencia nueva (`package.json` no es del carril C).
  - `prefers-reduced-motion: reduce` global: animaciones y transiciones a 0.01 ms, una iteración, sin scroll suave.
  - Calendario (`react-calendar`): sus reglas van **fuera de capa** con `div.react-calendar`, porque la hoja propia
    del paquete no tiene capa y le gana a cualquier capa de Tailwind.
  - **Quitado:** `print-format-letter` y `print-format-receipt` (el `@page` anidado que pedían los cortes 2, 3, 4 y
    10; 0 usos en `src`), la regla muerta `.printable-content.print-format-receipt`, `text-shadow`,
    `animate-fade-in-up`, `animate-scroll` y sus keyframes (0 usos), el bloque de tokens `.dark` y su autofill, el
    bloque de compatibilidad de bordes `gray-200` y `--font-headline` (Inter Tight, 0 usos). Se conserva
    `@custom-variant dark (&:is(.dark *))`: deja inertes las 73 clases `dark:` heredadas en pantallas (nadie pone
    `.dark`; `ThemeProvider` arranca en claro sin sistema).
- **`src/app/layout.tsx`** (solo fuente y color del navegador): Archivo de `next/font/google` con eje `wdth`, variable
  `--font-archivo` en `<html>`; `themeColor` único claro (`APP_THEME_COLOR`). Metadata y JSON-LD de Aguascalientes
  sin tocar (Corte 8).
- **`src/lib/design/tokens.ts`** (nuevo): catálogo en TS de los tokens por ámbito (espejo de `globals.css`), grupos y
  usos para la guía, 54 pares de contraste con su mínimo (4.5 texto, 3 no-texto) y `contrastRatio()` WCAG 2.x.
- **`tests/unit/design-tokens.test.ts`** (nuevo, 110 pruebas): tripleta = hex del comentario; catálogo ↔ CSS en los
  dos sentidos; ratios de referencia; cada par ≥ su mínimo por ámbito; reglas del rojo (primario grafito con blanco,
  primario ≠ marca, destructivo ≠ marca en los dos ámbitos, superficies de la app y del menú claras); y **grep-gate**
  de colores sueltos sobre `src/components/ui`, `src/components/brand` y la guía.
- **`src/components/ui/*`** (23 archivos, solo clases): botón principal grafito, `outline` con `border-strong` sobre
  tarjeta, alturas `h-control`/`h-touch`; `Badge` con sus 17 variantes heredadas mapeadas a tokens (sin `dark:` ni
  paleta); `Alert` con `success`, `warning` e `info`; `Toast` con ícono por variante (el destructivo trae su
  triángulo solo) y «Cerrar» para lector de pantalla; `Tabs` con activo claro (tarjeta y negritas, no grafito);
  campos en `bg-card` con borde `input` (3:1) y foco `ring`; overlays `bg-overlay/45`; cabeceras de tabla en
  versalitas tenues; `Sheet` dice «Cerrar» en vez de «Close»; `calendar.tsx` pierde un import sin uso.
- **`src/components/brand/wordmark.tsx`** (nuevo): «RANORO» en contornos SVG de Archivo (OFL), ancho (`wdth` 125,
  `wght` 800) para la app y condensado (`wdth` 62, `wght` 900) para el sitio; `currentColor`, con `aria-label` o
  `aria-hidden`. Generado con fontTools (instancia de la fuente variable), sin depender de la fuente en tiempo de
  ejecución.
- **`/sistema-de-diseno`** (`src/app/(app)/sistema-de-diseno/`): `RequirePermission permission="admin:settings"`,
  `robots: noindex, nofollow, nocache`. Muestra colores con su hex, reglas del rojo (etapas, avance, destructivo con
  confirmación), tabla de contraste medida en vivo por ámbito, tipografía, espacio, radios, sombras, movimiento,
  todos los componentes y un panel del ámbito del sitio.
- **`docs/design-system.md`** (nuevo): la referencia para quien construya pantallas (tokens, reglas, contraste, qué
  hereda cada corte, cómo agregar un token).
- **`docs/diseno/direcciones-2026-12-15/A-App-claro.dc.html`**: copia byte a byte (verificado con `cmp`) de la
  maqueta clara del orquestador; el `README.md` de la carpeta marca A como elegida con la app clara y la app oscura
  `A-App.dc.html` como descartada.
- **`docs/diseno/capturas-corte-05/{antes,despues}/`**: las capturas del criterio de aceptación (2.2 MB; la guía
  reducida a 1100 px de ancho).

## Decisiones tomadas (defaults técnicos reversibles)

1. **Formato HSL en tripletas** (`--primary: 240 8% 9%`), no hex ni `oklch`: `agenda/page.tsx` usa
   `hsl(var(--foreground))` y `hsl(var(--secondary)/0.8)` en línea; cambiar el formato la rompía.
2. **`@theme inline` + ámbitos por clase** en vez de un tema por archivo: el sitio (Corte 8) solo pone `theme-site`.
3. **`.theme-site` definido ya** con los valores de `A-Sitio.dc.html`: primario = rojo de marca (CTA del sitio, D11 lo
   permite fuera de la app), radio 0, título condensado.
4. **Borde de campos `#8C867C`** (token `input`, 3.29:1 sobre el fondo) en vez de `#CFC9BF`: WCAG 1.4.11 pide 3:1
   para el contorno de un control. `#CFC9BF` queda como `border-strong` (separadores fuertes, botón outline).
5. **Paleta de estado** (todos con texto blanco ≥ 6:1 y como texto ≥ 5.3:1 sobre fondo, tarjeta y su `-soft`):
   destructivo `#B42318`, éxito `#17703A`, advertencia `#8A4B00`, información `#1F57A3`, violeta `#6A3FB0` (categoría,
   no estado). Gráficas: `#1F57A3`, `#17703A`, `#B86E00`, `#6A3FB0`, `#57534D` (≥ 3:1 sobre tarjeta).
6. **`secondary` `#EDE9E2`** (un paso más oscuro que el seleccionado `#F1EDE6`) para que el botón secundario se
   distinga del fondo; `muted-foreground` = secundario `#57534D` y `subtle-foreground` = tenue `#6B665F`.
7. **Tokens del menú claros** (`sidebar-*`: blanco, texto `#57534D`, activo `#F1EDE6`). El menú y la barra superior
   de hoy siguen con `bg-black` fijo en `app-sidebar.tsx`, que es del carril B: lo cambia el Corte 13.
8. **Animaciones en CSS propio** (subconjunto de `tw-animate-css`) en vez de instalar el paquete. Efecto visible: los
   contenedores de página con `animate-in fade-in` ahora sí aparecen con un fundido de 180 ms.
9. **Variantes heredadas de `Badge`** (`waiting`, `delivered`, `lightRed`, `teal`, `black`…) se conservan con su
   significado y se mapean a tokens; quitarlas tocaría pantallas.
10. **Tooltips y popovers claros**; overlays de diálogo grafito al 45 % (no es fondo: es velo).
11. **Toast destructivo con ícono automático** (`AlertTriangle`): D11 pide «nunca solo color» y hoy ninguna pantalla
    le pasa ícono.
12. **Wordmark en contornos** (no texto con la fuente): no depende de la carga de Archivo ni del ancho variable del
    navegador.
13. **`themeColor` único claro** (`#F6F4F0`); el oscuro `#0b0b0b` se quitó (no hay modo oscuro).
14. **La guía no se enlaza en el menú** (el menú es del carril B); se entra por URL.
15. **Capturas versionadas en `docs/diseno/capturas-corte-05/`** para que el criterio de aceptación sea auditable
    después del corte.

## Verificación

### Capturas antes y después (criterio 1)

Emulador del carril C (`npm run emu`, `npm run emu:seed`, `npm run dev:emu` en el puerto 3001; projectId
`demo-ranoro-c1`), Chrome headless 1440×900, sesión de `superadmin@ranoro.test`. Antes = `HEAD` `a5270317d` sin
cambios; después = este corte.

| Pantalla | Ruta | Antes | Después |
|---|---|---|---|
| Login | `/login` | `antes/01-login.jpg` | `despues/01-login.jpg` |
| Tablero | `/dashboard` | `antes/02-dashboard.jpg` | `despues/02-dashboard.jpg` |
| Órdenes | `/servicios` | `antes/03-servicios.jpg` | `despues/03-servicios.jpg` |
| Orden | `/servicios/emu-svc-en-taller` | `antes/04-orden.jpg` | `despues/04-orden.jpg` |
| Punto de venta | `/punto-de-venta` | `antes/05-punto-de-venta.jpg` | `despues/05-punto-de-venta.jpg` |
| Caja | `/administracion` | `antes/06-caja.jpg` | `despues/06-caja.jpg` |
| Agenda | `/agenda` | `antes/07-agenda.jpg` | `despues/07-agenda.jpg` |
| Vehículos | `/vehiculos` | `antes/08-vehiculos.jpg` | `despues/08-vehiculos.jpg` |
| Órdenes (móvil 390×844) | `/servicios` | `antes/m03-servicios.jpg` | `despues/m03-servicios.jpg` |
| Orden (móvil 390×844) | `/servicios/emu-svc-en-taller` | `antes/m04-orden.jpg` | `despues/m04-orden.jpg` |
| Guía | `/sistema-de-diseno` | — | `despues/09-sistema-de-diseno.jpg` |

**0 errores de página** en las dos corridas (`pageerror` de Playwright). Ninguna pantalla se rompió. Cambia lo
esperado: letra Archivo, botones principales grafito (p. ej. «Agregar Ítem» de la orden era rojo), cabeceras de
tabla en versalitas, bordes de campo más visibles. Siguen con colores fijos de pantalla (no son de `ui/`): la barra
superior negra con la pestaña roja, el «Guardar» verde y el «Entregar y Cobrar» azul de la orden, el degradado del
tablero, las pestañas rojas de varias pantallas. Son de los cortes 13, 16 y 17. El desborde horizontal del editor de
orden en móvil ya estaba antes.

Comprobado además en el navegador: body con `font-family: Archivo, "Archivo Fallback", …`; `.type-display` con
`font-stretch: 112%`; con `prefers-reduced-motion: reduce`, `.animate-in` mide `animationDuration: 1e-05s`;
`/sistema-de-diseno` sirve `<meta name="robots" content="noindex, nofollow, nocache"/>`; `tecnico@ranoro.test` ve
«Acceso restringido». CSS compilado: `zoom-in-95` → `calc(95 / 100)`, `slide-in-from-top-2`, `rounded-md` →
`var(--radius-control)`, `bg-primary` → `hsl(var(--primary))`.

### Contraste AA (criterio 2)

54 pares en `CONTRAST_PAIRS`, medidos con la fórmula WCAG 2.x y fijados por `tests/unit/design-tokens.test.ts` en los
dos ámbitos. Tabla completa en `docs/design-system.md` § Contraste AA y en vivo en la guía. Los ajustados:

| Par | Ámbito | Medido | Mínimo |
|---|---|---|---|
| `subtle-foreground` / `muted` | app | 4.88:1 | 4.5 |
| `brand-text` / `muted` | sitio | 4.78:1 | 4.5 |
| `brand-foreground` / `brand` (blanco sobre `#C8102E`) | ambos | 5.88:1 | 4.5 |
| `input` / `background` (contorno de campo) | app | 3.29:1 | 3 |
| `chart-3` / `card` | app | 3.99:1 | 3 |

`subtle-foreground` del sitio sobre `secondary` (`#24242A`) da 4.49:1: el doc lo marca como «no usar ahí» y el
catálogo no lo declara como par permitido.

### Colores sueltos (criterio 3)

Comando (el mismo que trae `docs/design-system.md`):

```bash
RE="#[0-9a-fA-F]{3,8}\b|rgba?\(|\b(bg|text|border|ring|fill|stroke|from|to|via|outline|decoration|shadow)-(white|black|(red|green|blue|gray|zinc|neutral|slate|stone|orange|amber|yellow|lime|emerald|teal|cyan|sky|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3})\b"
grep -rnE "$RE" src/components/ui src/components/brand "src/app/(app)/sistema-de-diseno" src/app/layout.tsx
git diff -U0 -- src | grep -E '^\+' | grep -vE '^\+\+\+' | grep -E "$RE" | grep -v '/\* #'
```

Salida: una sola línea, `src/app/layout.tsx:121: "Av. de la Convención de 1914 Sur #1421, …"` (falso positivo: es el
número de calle del JSON-LD viejo, previo; lo reescribe el Corte 8). Líneas agregadas por el diff con color suelto:
**0**. En `src/components/ui` había 22 coincidencias y 9 clases `dark:` en `HEAD`; ahora 0 y 0. Los únicos hex nuevos
son los valores de token (`globals.css`, en comentario junto a la tripleta, y `src/lib/design/tokens.ts`), y el test
los obliga a coincidir.

### Pruebas por mutación (copias en `/tmp`, nunca git)

- Tripleta alterada en `globals.css` → 1 prueba en rojo.
- `subtle-foreground` del sitio a `#8E8A83` en `tokens.ts` → 4 en rojo (catálogo ↔ CSS y contraste).
- `bg-green-100` en `badge.tsx` → el grep-gate en rojo.
- Restaurado desde la copia → 110 en verde.

### Gates

Corridos al final, con el árbol en su estado de entrega:

- `npm run typecheck` → 0.
- `npm run typecheck:functions` → 0.
- `npm test` → 0 (43 archivos en verde y 6 omitidos; 684 pruebas en verde y 62 omitidas; incluye las 110 de
  `design-tokens.test.ts`).
- `npm run lint` → 0 errores y 43 avisos, ninguno en archivos de este corte (el aviso de `calendar.tsx` se quitó).
- `npm --prefix functions run lint` → 0; `npm --prefix functions run build` → 0.
- `npm run build` no se corrió (no lo pide el `AGENTS.md`; queda para el ship). El CSS se compiló y revisó en
  `dev:emu` con Turbopack: ya no hay `@page` anidado ni el aviso de `print-format-receipt`.

### Revisión independiente

Se lanzó un revisor Opus sobre el diff (Tailwind y ámbitos, animaciones con Radix y elementos `fixed`, mapeo de
`Badge`, test vacuo, cambios de lógica en `ui/`, contraste recalculado, colores sueltos). **No terminó** antes de
la entrega y se detuvo junto con el servidor y los emuladores: no hay hallazgos suyos que reportar. Queda para el
verificador del coordinador. Puntos a mirar: los contenedores de página con `animate-in` ahora sí animan (un
`transform` en curso puede afectar un hijo `position: fixed` durante 180 ms), y `Toast` ahora elige ícono por
variante.

## Pendientes para otros cortes

- **Corte 8 (sitio):** envolver el sitio en `theme-site` (los formularios claros, en `theme-app`); `Wordmark
  variant="condensed"`; títulos con `type-display`; quitar la metadata y el JSON-LD de Aguascalientes de
  `layout.tsx`. **`/login` y `/acceso-denegado` (que el plan le da al Corte 8) van CLAROS** (D29): ámbito de la app,
  no `theme-site`; hoy el login trae foto, el PNG del logo rojo y el texto «flotillas corporativas»; si se quiere, `disallow: /sistema-de-diseno` en `robots.ts` (ya trae `noindex`). Las utilidades
  `animate-marquee-*` de la landing vieja siguen en `globals.css` hasta que se borre la landing.
- **Corte 13 (shell):** `app-sidebar.tsx` y la barra superior siguen con `bg-black text-white`, `bg-red-600` y
  `border-white/10` fijos: pasar a los tokens `sidebar-*` (ya claros), barra de la sección activa con
  `border-l-[3px] border-brand` o `shadow-[inset_3px_0_0_hsl(var(--brand))]`, el PNG del logo por `<Wordmark />` y,
  si se quiere, el enlace a `/sistema-de-diseno` bajo Opciones.
- **Cortes 16 y 17 (pantallas):** los colores fijos de pantalla (pestañas rojas, «Guardar» verde, «Entregar y
  Cobrar» azul, degradado del tablero) pasan a tokens; las gráficas usan `chart-1..5` (hoy 0 usos); las 73 clases
  `dark:` de pantallas se pueden borrar.
- **Corte 18 (limpieza):** `Textarea` fuerza modo controlado (`value={String(value ?? '')}`): sin `value`/`onChange`
  queda de solo lectura y React avisa en consola (preexistente; la guía lo usa controlado). `next-themes` y
  `ThemeProvider` sobran (no hay modo oscuro). El resto de avisos de lint son de pantallas.
- **Impresión (fuera de este corte):** `config-ticket-content.tsx:102` usa `@page { size: 80mm auto }`, que Chrome
  no acepta y cae a carta (lo anotó el Corte 10). `globals.css` ya no tiene ningún `@page`.

## Para AGENTS.md

- Colores, radios, sombras, tipografía y movimiento salen SOLO de los tokens de `src/app/globals.css` (espejo en
  `src/lib/design/tokens.ts`, fijado por `tests/unit/design-tokens.test.ts`); nada de hex, `rgb()`, `bg-white`,
  `text-black`, paleta de Tailwind ni `dark:` en pantallas nuevas. Un color que falte se agrega como token en los dos
  archivos. Referencia: `docs/design-system.md`; guía viva en `/sistema-de-diseno`.
- App, login y acceso denegado son claros (ámbito `:root`/`.theme-app`); el sitio público usa `.theme-site`. No hay
  modo oscuro.
- Rojo de marca (`brand`, `#C8102E`) solo como marca; el botón principal es grafito (`primary`); error y borrado usan
  `destructive` con ícono, texto y confirmación.
- En estilos en línea se usa `hsl(var(--token))`: con `@theme inline` las variables `--color-*` no existen.

## Estado del ship

- **Commit:** pendiente (lo hace el coordinador).
- **¿Shipeado?** **PENDIENTE ship** (Corte 20).
- **Orden:** sin dependencias de datos ni de reglas; viaja con el resto del plan. La fuente Archivo se descarga en el
  build (`next/font/google`), igual que antes Inter.
