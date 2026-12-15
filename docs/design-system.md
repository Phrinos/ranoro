# Sistema de diseño — Ranoro Durango

**Línea visual:** A · Taller de autor (decisión D11 del plan `docs/planes/2026-12-15-durango-carroceria.md`, elegida
por el dueño el 15-dic-2026). El sitio público va **oscuro** y la app interna, el login y el acceso denegado van
**claros**, sin fondos negros ni grafito. Lo definió el Corte 5 (acta `docs/historial/005-sistema-de-diseno.md`).

- **Maquetas:** `docs/diseno/direcciones-2026-12-15/A-Sitio.dc.html` (sitio) y `A-App-claro.dc.html` (app clara). La
  `A-App.dc.html` oscura quedó descartada.
- **Guía viva:** `/sistema-de-diseno` dentro de la app (permiso `admin:settings`, `noindex`). Muestra cada token,
  la tabla de contraste medida, la tipografía y todos los componentes.

## Dónde vive cada cosa

| Qué | Archivo |
|---|---|
| Valores que pinta la pantalla (variables HSL por ámbito), utilidades de tipo y movimiento | `src/app/globals.css` |
| El mismo valor en hex, grupos, usos y pares de contraste; `contrastRatio()` | `src/lib/design/tokens.ts` |
| Prueba de que CSS y catálogo coinciden, de AA en cada par y de 0 colores sueltos | `tests/unit/design-tokens.test.ts` |
| Fuente Archivo variable con eje de ancho (`--font-archivo`), `themeColor` | `src/app/layout.tsx` |
| Componentes base (shadcn/ui) | `src/components/ui/*` |
| Wordmark RANORO en contornos SVG | `src/components/brand/wordmark.tsx` |

## Ámbitos

Los dos ámbitos usan **los mismos nombres de token**; cambia el valor.

- **App (por defecto):** `:root` y `.theme-app`. Clara. Toda la plataforma interna, el login y el acceso denegado.
- **Sitio:** `.theme-site`. Oscura, esquinas rectas (`--radius: 0`), títulos condensados. La pone el layout del grupo
  `(site)` del Corte 8. Dentro del sitio, una sección clara (el formulario «Cotiza con fotos») usa `.theme-app`.

Las utilidades de color se generan con `@theme inline`: `bg-card` compila a `hsl(var(--card))` y se resuelve en cada
elemento, así que poner `.theme-site` en un contenedor cambia todo lo que tiene dentro, sin variantes `dark:`.

**No hay modo oscuro en la app.** `@custom-variant dark (&:is(.dark *))` se conserva solo para que los `dark:`
heredados queden inertes (sin ella, Tailwind 4 los activaría con `prefers-color-scheme`). No escribas `dark:` nuevos.

## Color

| Token | App | Sitio | Uso |
|---|---|---|---|
| `background` | `#F6F4F0` | `#0E0E10` | Fondo de la página |
| `foreground` | `#16161A` | `#F2EEE8` | Texto principal |
| `card`, `popover` | `#FFFFFF` | `#16161A` | Tarjetas, menús, campos, diálogos |
| `muted`, `accent` | `#F1EDE6` | `#1C1C20` / `#24242A` | Seleccionado, hover y zonas tenues |
| `secondary` | `#EDE9E2` | `#24242A` | Botón secundario |
| `muted-foreground` | `#57534D` | `#A8A39B` | Texto secundario |
| `subtle-foreground` | `#6B665F` | `#8E8A83` | Texto tenue: migas, etiquetas, notas |
| `border` | `#E4E0D8` | `#2A2A2F` | Bordes y divisiones |
| `border-strong` | `#CFC9BF` | `#5A5650` | Botón contorno, zonas punteadas |
| `input` | `#8C867C` | `#6E6A64` | Borde de campos y casillas (≥ 3:1) |
| `primary` | `#16161A` | `#C8102E` | Botón principal: grafito en la app; en el sitio el CTA es rojo |
| `ring` | `#16161A` | `#F2EEE8` | Anillo de foco |
| `brand` | `#C8102E` | `#C8102E` | Solo marca (ver reglas del rojo) |
| `brand-text` | `#C8102E` | `#E25A6B` | Texto de marca («promo») |
| `destructive` (+ `-soft`) | `#B42318` / `#FBEAE7` | `#F2867A` / `#2A1513` | Error y borrar |
| `success` (+ `-soft`) | `#17703A` / `#E6F2EA` | `#6CCB8F` / `#12251A` | Hecho, pagado, confirmado |
| `warning` (+ `-soft`) | `#8A4B00` / `#FBF0DC` | `#E9B45C` / `#2A2010` | En espera, por vencer |
| `info` (+ `-soft`) | `#1F57A3` / `#E7EEF8` | `#8DB4F2` / `#142033` | Informativo, en proceso |
| `violet` (+ `-soft`) | `#6A3FB0` / `#F1EBF9` | `#B9A0F0` / `#1F1830` | Categoría (tarjeta, meses) |
| `overlay` | `#16161A` | `#0E0E10` | Velo de diálogos (`bg-overlay/45`) |
| `chart-1` … `chart-5` | azul, verde, ámbar `#B86E00`, violeta, gris | — | Series de gráficas |
| `sidebar-*` | blanco, `#57534D`, seleccionado `#F1EDE6` | — | Menú lateral claro (lo usa el Corte 13) |

Cada estado trae `-foreground` (texto sobre el sólido: blanco en la app, `#0E0E10` en el sitio) y `-soft` (fondo
tenue). Patrón: sólido `bg-success text-success-foreground`; suave `bg-success-soft text-success border-success/25`.

### Reglas del rojo (D11)

1. En la app, el rojo de marca `brand` es **solo marca**: wordmark, barra de la sección activa del menú, etapas
   completadas, avance de la fecha compromiso y la palabra «promo» (`text-brand-text`).
2. **Nunca** va en un botón, un aviso ni un error. El botón principal es `primary`: grafito con texto blanco.
3. Error y borrar usan `destructive`, un token propio distinto de `brand`, **siempre con ícono, texto explícito y
   confirmación**; nunca solo color. El `Toast` destructivo pone el ícono de alerta solo.
4. En el sitio el rojo es el único acento y sí es el CTA («Cotiza con fotos»): por eso `primary` del sitio es rojo.
5. Lo impreso (ticket y hoja) sigue en blanco y negro.

### Insignias heredadas

Las variantes de `Badge` que ya usan las pantallas se conservan y salen de tokens: `success`/`lightGreen` → éxito
suave; `teal` → éxito sólido; `waiting` → advertencia suave; `blue` → info suave; `purple` → violeta sólido;
`lightPurple` → violeta suave; `lightRed` → destructivo suave; `delivered` → gris secundario sólido; `black` →
grafito; `white` → tarjeta con borde; `lightGray` → secundario.

## Contraste AA

Medido con la fórmula WCAG 2.x sobre los tokens. Texto ≥ 4.5:1; bordes de campos, foco y marcas gráficas ≥ 3:1
(WCAG 1.4.11). El peor par de texto es `subtle-foreground` sobre `muted` (4.88:1) en la app y `brand-text` sobre
`muted` (4.78:1) en el sitio. `tests/unit/design-tokens.test.ts` repite la medición en cada `npm test`.

| Primer plano | Fondo | Mínimo | App | Sitio |
|---|---|---|---|---|
| `foreground` | `background` | 4.5:1 | 16.43:1 | 16.69:1 |
| `foreground` | `card` | 4.5:1 | 18.04:1 | 15.61:1 |
| `foreground` | `muted` | 4.5:1 | 15.46:1 | 14.70:1 |
| `foreground` | `secondary` | 4.5:1 | 14.91:1 | 13.35:1 |
| `muted-foreground` | `background` | 4.5:1 | 6.95:1 | 7.69:1 |
| `muted-foreground` | `card` | 4.5:1 | 7.64:1 | 7.20:1 |
| `muted-foreground` | `muted` | 4.5:1 | 6.54:1 | 6.78:1 |
| `muted-foreground` | `secondary` | 4.5:1 | 6.31:1 | 6.16:1 |
| `subtle-foreground` | `background` | 4.5:1 | 5.18:1 | 5.61:1 |
| `subtle-foreground` | `card` | 4.5:1 | 5.69:1 | 5.25:1 |
| `subtle-foreground` | `muted` | 4.5:1 | 4.88:1 | 4.94:1 |
| `primary-foreground` | `primary` | 4.5:1 | 18.04:1 | 5.88:1 |
| `secondary-foreground` | `secondary` | 4.5:1 | 14.91:1 | 13.35:1 |
| `accent-foreground` | `accent` | 4.5:1 | 15.46:1 | 13.35:1 |
| `brand-foreground` | `brand` | 4.5:1 | 5.88:1 | 5.88:1 |
| `brand-text` | `background` | 4.5:1 | 5.36:1 | 5.43:1 |
| `brand-text` | `card` | 4.5:1 | 5.88:1 | 5.08:1 |
| `brand-text` | `muted` | 4.5:1 | 5.04:1 | 4.78:1 |
| `card` | `muted-foreground` | 4.5:1 | 7.64:1 | 7.20:1 |
| `destructive-foreground` | `destructive` | 4.5:1 | 6.57:1 | 7.77:1 |
| `destructive` | `background` | 4.5:1 | 5.98:1 | 7.77:1 |
| `destructive` | `card` | 4.5:1 | 6.57:1 | 7.27:1 |
| `destructive` | `destructive-soft` | 4.5:1 | 5.64:1 | 6.97:1 |
| `success-foreground` | `success` | 4.5:1 | 6.15:1 | 9.71:1 |
| `success` | `background` | 4.5:1 | 5.60:1 | 9.71:1 |
| `success` | `card` | 4.5:1 | 6.15:1 | 9.09:1 |
| `success` | `success-soft` | 4.5:1 | 5.34:1 | 8.10:1 |
| `warning-foreground` | `warning` | 4.5:1 | 6.80:1 | 10.24:1 |
| `warning` | `background` | 4.5:1 | 6.19:1 | 10.24:1 |
| `warning` | `card` | 4.5:1 | 6.80:1 | 9.58:1 |
| `warning` | `warning-soft` | 4.5:1 | 6.02:1 | 8.49:1 |
| `info-foreground` | `info` | 4.5:1 | 7.12:1 | 9.13:1 |
| `info` | `background` | 4.5:1 | 6.48:1 | 9.13:1 |
| `info` | `card` | 4.5:1 | 7.12:1 | 8.54:1 |
| `info` | `info-soft` | 4.5:1 | 6.10:1 | 7.74:1 |
| `violet-foreground` | `violet` | 4.5:1 | 7.12:1 | 8.59:1 |
| `violet` | `background` | 4.5:1 | 6.48:1 | 8.59:1 |
| `violet` | `card` | 4.5:1 | 7.12:1 | 8.03:1 |
| `violet` | `violet-soft` | 4.5:1 | 6.10:1 | 7.59:1 |
| `sidebar-foreground` | `sidebar-background` | 4.5:1 | 7.64:1 | — |
| `sidebar-foreground` | `sidebar-accent` | 4.5:1 | 6.54:1 | — |
| `sidebar-accent-foreground` | `sidebar-accent` | 4.5:1 | 15.46:1 | — |
| `sidebar-primary-foreground` | `sidebar-primary` | 4.5:1 | 18.04:1 | — |
| `input` | `background` | 3:1 | 3.29:1 | 3.59:1 |
| `input` | `card` | 3:1 | 3.61:1 | 3.36:1 |
| `ring` | `background` | 3:1 | 16.43:1 | 16.69:1 |
| `ring` | `card` | 3:1 | 18.04:1 | 15.61:1 |
| `brand` | `background` | 3:1 | 5.36:1 | 3.28:1 |
| `brand` | `card` | 3:1 | 5.88:1 | 3.07:1 |
| `chart-1` | `card` | 3:1 | 7.12:1 | — |
| `chart-2` | `card` | 3:1 | 6.15:1 | — |
| `chart-3` | `card` | 3:1 | 3.99:1 | — |
| `chart-4` | `card` | 3:1 | 7.12:1 | — |
| `chart-5` | `card` | 3:1 | 7.64:1 | — |

`subtle-foreground` del sitio no pasa sobre `secondary`/`accent` (`#24242A`, 4.49:1): ahí usa `muted-foreground`.

## Tipografía

Una sola familia, **Archivo** variable (SIL OFL), cargada con `next/font` con el eje `wdth` (62–125) y expuesta como
`--font-archivo` → `font-sans`.

| Rol | Clases | App | Sitio |
|---|---|---|---|
| Título de pantalla | `type-display text-3xl md:text-4xl` | ancho 112 %, peso 800, mayúsculas | condensada 62 %, peso 900 |
| Cifra (importes, fechas) | `type-figure text-2xl` | ancho 112 %, 800, tabular | condensada |
| Sección | `text-2xl font-bold tracking-tight` | | |
| Título de tarjeta | `CardTitle` (`text-xl font-bold`) | | |
| Cuerpo | `text-sm` (14 px) | | |
| Etiqueta | `type-eyebrow` (12 px, 0.1 em, mayúsculas, `subtle-foreground`) | | |

El ancho de `type-display` y `type-figure` sale de `--display-stretch` y `--display-weight`, que cambian por ámbito.

## Espacio, radios y sombras

- **Espacio:** la escala de 4 px de Tailwind. Tokens con nombre: `h-control` (40 px, control normal), `h-touch` /
  `min-h-touch` (44 px, táctil), `w-sidebar` (232 px, menú de la maqueta).
- **Radios:** `rounded-md` = `--radius-control` (8 px: botones y campos), `rounded-lg` = `--radius` (12 px:
  tarjetas, diálogos), `rounded-sm` = 6 px, `rounded-full` para chips. En el sitio todos valen 0.
- **Sombras:** `shadow-xs` … `shadow-2xl` con el color `--shadow-color` (grafito), suaves. Las tarjetas son planas con
  borde; las capas (menús, diálogos) llevan `shadow-lg`/`shadow-xl`.

## Movimiento

- Duraciones: `--duration-fast` 120 ms (salida), `--duration-base` 180 ms (entrada), `--duration-slow` 280 ms
  (paneles). Curvas: `ease-standard`, `ease-enter`, `ease-exit`. Transición por defecto: 160 ms `ease-standard`.
- `globals.css` implementa el subconjunto de clases de tw-animate-css que ya usaban los componentes de Radix
  (`animate-in`/`animate-out`, `fade-in-*`, `zoom-in-*`, `slide-in-from-*-N`, `slide-out-to-*`), sin dependencia
  nueva. Antes del Corte 5 esas clases no generaban CSS.
- `prefers-reduced-motion: reduce` deja animaciones y transiciones en 0.01 ms (medido: `animationDuration` 1e-05 s).

## Componentes

`src/components/ui/*` solo usa tokens (lo prueba el test). Cambios del Corte 5, todos de presentación:

- `Button`: `default` grafito, `outline` blanco con `border-strong`, `destructive` con su token; `h-control`,
  `h-touch` en `lg`; texto `font-semibold`.
- `Input`, `Textarea`, `Select`: fondo `card`, borde `input` (3:1), foco con borde `ring` y halo `ring/25`,
  placeholder `subtle-foreground`.
- `Checkbox`, `Switch`, `Slider`, `Progress`: marcado en grafito; pista `border`.
- `Tabs`: pestaña activa blanca sobre `muted` (sin grafito).
- `Table`: encabezados en mayúsculas pequeñas (`subtle-foreground`), hover `muted`.
- `Card` plana; `CardTitle` `text-xl font-bold`.
- `Dialog`, `AlertDialog`, `Sheet`: superficie `card`, velo `bg-overlay/45` (antes negro al 80 %), sin el
  deslizamiento heredado de Tailwind 3 que movía el diálogo centrado.
- `Popover`, `DropdownMenu`, `Tooltip`, `Command`: `popover` claro, `shadow-lg`.
- `Toast`: variantes `default`, `success`, `destructive` con superficie suave e ícono por variante.
- `Alert`: variantes nuevas `success`, `warning`, `info`; `destructive` con fondo suave.
- `Badge`: ver «Insignias heredadas».
- `react-calendar` (calendario de `Calendar`/`DatePicker`): reglas sin capa en `globals.css` con tokens; el día
  seleccionado va en grafito y los fines de semana ya no salen en rojo.

### Wordmark

`<Wordmark />` dibuja RANORO en contornos (no depende de que cargue la fuente), con `currentColor`:
`variant="expanded"` para la app (ancho 125 %, peso 800) y `variant="condensed"` para el sitio (62 %, 900). El alto
lo da la clase (`h-5`, `h-8`). Con `title=""` es decorativo.

### Órdenes y portal (Corte 16)

En `src/components/orders/`, compartidos por la lista, el tablero, el editor y el portal `/s/[id]`:

- `StageRail` (riel de las 10 etapas: completadas con borde `brand`, la actual en grafito con `aria-current="step"`)
  y `StageMeter` (barra segmentada «N/10 · Etapa», `role="progressbar"`).
- `PromiseMeter` (fecha compromiso en `type-figure`, «Día hábil N de 7» y barra de avance en `brand`, oculta al
  imprimir) y `PromiseChip` (fecha corta + estado). El tono sale de `PROMISE_TONE_CLASSES`: a tiempo `success`,
  por vencer y hoy `warning`, vencida `destructive`; nunca `brand`.

`tests/unit/orders-design.test.ts` aplica las reglas 1 y 2 de abajo a `servicios/`, `(public)/s/`,
`components/orders/` y a los compartidos del portal (`ServiceSheetContent`, `AppointmentScheduler`,
`PaymentDetailsDialog`, `PaymentSection`); sus dos excepciones (tinta negra de la firma y la hoja impresa) están
listadas en el test.

## Reglas para quien construya pantallas

1. Ningún color suelto: nada de hex, `rgb()`, `bg-white`, `text-black` ni la paleta de Tailwind (`red-500`…). Si
   falta un color, se agrega un token (abajo).
2. Nada de `dark:`.
3. Rojo de marca solo como marca; errores con `destructive` + ícono + texto + confirmación.
4. Títulos de pantalla con `type-display`; cifras con `type-figure`; etiquetas con `type-eyebrow`.
5. Controles de 40 px (44 px donde se toca con el dedo).

**Grep-gate** de colores sueltos (lo usa el acta 005; el test cubre `ui/`, `brand/` y la guía):

```bash
grep -rnE "#[0-9a-fA-F]{3,8}\b|rgba?\(|\b(bg|text|border|ring|fill|stroke|from|to|via|outline|decoration|shadow)-(white|black|(red|green|blue|gray|zinc|neutral|slate|stone|orange|amber|yellow|lime|emerald|teal|cyan|sky|indigo|violet|purple|fuchsia|pink|rose)-[0-9]{2,3})\b" <archivos>
```

## Agregar o cambiar un token

1. En `src/app/globals.css`, el valor HSL en `:root, .theme-app` (y en `.theme-site` si cambia en el sitio), con su
   hex en el comentario: `--nuevo: 40 25% 95.29%; /* #F6F4F0 */`.
2. Si es color de utilidad, su línea en `@theme inline`: `--color-nuevo: hsl(var(--nuevo));`.
3. El mismo hex en `src/lib/design/tokens.ts` y, si lleva texto encima, su par en `CONTRAST_PAIRS`.
4. `npm test`: falla si el hex del comentario no corresponde al HSL, si CSS y catálogo difieren o si un par no
   cumple AA.

## Lo que hereda de aquí cada corte

- **Corte 8 (sitio):** `.theme-site` en el layout de `(site)`, `<Wordmark variant="condensed" />`, `type-display`,
  y `.theme-app` en la sección clara del formulario.
- **Corte 13 (shell):** el menú y la barra superior hoy pintan `bg-black text-white` a mano; pasan a `bg-sidebar`,
  `text-sidebar-foreground`, seleccionado `bg-sidebar-accent` y la barra de la sección activa con `brand`
  (`shadow-[inset_3px_0_0_hsl(var(--brand))]` o `border-l-[3px] border-brand`; con `@theme inline` no existe la variable `--color-brand`), y el logo PNG al `<Wordmark />`.
- **Cortes 16 y 17 (órdenes, portal, tablero y caja):** cambian los colores sueltos de sus pantallas por tokens
  (`bg-green-600` → `bg-success`, `bg-blue-600` → `bg-primary`, pestañas rojas → `Tabs` del sistema, etc.).
