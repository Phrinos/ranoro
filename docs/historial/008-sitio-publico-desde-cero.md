# 008 · SITIO PÚBLICO DESDE CERO: ENDEREZADO Y PINTURA EN DURANGO (15-dic-2026)

**Estado:** construido y verde en el carril C (`plan/2026-12-15-durango-carroceria/C`, base `e03c7e786`).
**PENDIENTE commit** (lo hace el coordinador) y **PENDIENTE ship** (runbook del Corte 20; los textos legales pasan
antes por el abogado, D17). Solo lectura de producción: ninguna. No toca reglas, índices, functions, `/s/**`,
`/facturar` ni `package.json`. Corte 8 de `docs/planes/2026-12-15-durango-carroceria.md`, riesgo normal.
Decisiones D2–D11, D17, D18, D30, D31 y D32.

## Lo que pidió el dueño

Del plan, verbatim. **Objetivo:** «el sitio de enderezado y pintura en Durango, con la línea visual de D11, rápido,
accesible y sin un solo dato inventado.» **Alcance:** «grupo `(site)` con layout, fuentes y CSS propios sobre los
tokens del Corte 5. Páginas: `/`, `/enderezado-y-pintura`, `/promocion`, `/proceso` (el camino de D8 y D30–D32:
valoración con anticipo del 50 %, pintura y piezas, cita de ingreso y «7 días hábiles desde que ingresa tu vehículo,
con pintura y piezas listas»; luego las etapas; la regla de D31 también en preguntas frecuentes y términos), `/cotiza`
(dirección, mapa y el espacio del formulario del Corte 11), `/ubicacion` (mapa embebido por dirección) y
`/preguntas-frecuentes`. Sin galería (D10). Privacidad y términos reescritos (D17). `not-found`. JSON-LD AutoBodyShop:
Offer de 2000 MXN con IVA incluido, `openingHours` Mo-Sa 12:00-20:00, `sameAs` de ranoromx y FAQPage, omitiendo
nulos. `sitemap`, `robots`, `manifest` y `llms.txt` como ruta. `/landing` → `/` con 308. `/login` y
`/acceso-denegado` con la nueva línea. Borrar la landing vieja y sus assets. Imágenes de ambiente con
`imagenes-codex`, optimizadas.»

**Criterios de aceptación:** grep de `Aguascalientes|afinación|aceite|flotilla` en el sitio = 0; Server Components
salvo las islas; h1 en el SSR; `prefers-reduced-motion`, skip-link y AA; JSON-LD válido y sin inventos; Lighthouse
móvil: LCP < 2.5 s, CLS < 0.1, accesibilidad ≥ 95, SEO 100; `next build` en verde.

**Cubre:** WEB-01, WEB-02, WEB-04 a WEB-24, WEB-29, WEB-31 a WEB-40, WEB-42 a WEB-49 y los WEB-V; PIVOT-03 a
PIVOT-12; FLOT-32, FLOT-33; AUTH-V04, AUTH-28; SHARED-26 (sitio).

## Lo construido

### Rutas
- **Grupo `src/app/(site)`** (nuevo): `layout.tsx` (Server Component, `revalidate = 600`, `theme-site`, skip-link a
  `#contenido`, header, pie y JSON-LD del negocio), `page.tsx` (`/`), `enderezado-y-pintura`, `promocion`, `proceso`,
  `cotiza`, `ubicacion`, `preguntas-frecuentes`, `legal/privacidad` y `legal/terminos`. Componentes en
  `(site)/_components/`: `json-ld`, `container`, `cta-link`, `page-intro`, `legal-document`, `site-header`,
  `site-footer`, `site-nav` (la **única isla cliente**: menú móvil con `aria-expanded`, `aria-current`, Escape que
  cierra y devuelve el foco, y que se cierra solo al cambiar de ruta), `car-diagram`, `facts-band`, `ambient-image`, `stage-grid`, `path-steps`, `location`,
  `quote-panel` (el espacio del formulario del Corte 11) y `cta-band`.
- **`(public)`** conserva solo `/facturar` y `/s/[id]` (no se tocaron). Se borraron `(public)/page.tsx` y los 11
  archivos de `(public)/landing/`; `/landing` → `/` sigue con el 308 de `next.config.mjs`.
- **Legales** movidos de `src/app/legal/*` a `(site)/legal/*` y reescritos para el taller (D17): responsable Arturo
  Federico Ángel Mojica Valdelamar, correo de D5, domicilio de D2, garantía D9, anticipo D30, devolución D31, cita D32,
  promo D7 y plazo D8.
- **`src/app/not-found.tsx`** ligero (Next incrusta el árbol del `not-found` raíz en el payload RSC de **cada**
  página): `theme-site`, Wordmark, «Error 404», h1, dos CTA; sin header, pie ni lectura de config; `robots
  {index:false, follow:true}`.
- **`/login`** (claro, D11): el h1 «Ingresar» sale en el SSR (solo el botón de Google va en `Suspense`), logo de Google
  oficial en `public/brand/google-g.svg` (sin Iconify), sin foto, sin flotillas, sin versión, sin `console.log`, error
  en `Alert` en línea; popup cerrado o cancelado no muestra error. `?next=` pasa por
  `src/lib/safe-redirect.ts` → `getSafeRedirectPath` (AUTH-V04: rechaza todo lo que no empiece con `/`, `//`, `\`,
  caracteres de control, lo que `new URL` resuelva a otro origen y lo que tras normalizar empiece con `//`). `EmulatorLoginForm.tsx` con tokens.
- **`/acceso-denegado`** (claro, Server Component): sin redirección automática (WCAG 2.2.1), «Volver a ingresar» e
  «Ir al sitio».

### Datos y SEO (`src/lib/site/`)
- `content.ts`: todos los textos que se arman de `BUSINESS`, `PROMO` y las reglas (D7–D9, D30–D32): `SITE_PAGES`,
  `MAIN_NAV`, `PROMO_LINE`, `PROMISE_DAYS_TEXT`, `HOURS_TEXT`, `DEPOSIT_TEXT`, `CANCELLATION_TEXT`, `WARRANTY_TEXT`,
  `PATH_STEPS`, `STAGES`, `FAQS` (11), `OG_IMAGE_ALT`, `SITE_UPDATED_AT = '2026-12-15'`.
- `contact.ts` (server-only): `getSiteContact()` lee **solo** teléfono y WhatsApp de `workshopConfig` (D3: null y
  editables en Opciones), con `Promise.race` de 3 s; sin número no hay botón de WhatsApp ni `telephone`.
- `json-ld.ts`: grafo con `@id` — AutoBodyShop (domicilio D2, `openingHours` `Mo-Sa 12:00-20:00`, `sameAs` ranoromx,
  `hasMap`, Offer de `2000` MXN con `valueAddedTaxIncluded` y sin `priceValidUntil`), WebSite, BreadcrumbList,
  FAQPage, Service y Offer por página. `compact()` omite null y vacíos. `serializeJsonLd` escapa `<`.
- `metadata.ts`: `siteMetadata()` por página (title absoluto, canónico, `openGraph` y `twitter` completos con
  `OG_IMAGE`). Una página que define `openGraph` **reemplaza** el del padre, imagen incluida: por eso cada página
  declara la imagen.
- `seo.ts`: `PRIVATE_PATHS` (cada carpeta de `(app)` más `/login`, `/acceso-denegado`, `/api/`, `/s/`; sin
  `/flotilla`), `SITEMAP_URL`, `sitemapEntries()` desde `SITE_PAGES` con fecha fija.
- `llms.ts` + `src/app/llms.txt/route.ts` (`text/markdown`, ISR 600 s): mismo origen que el JSON-LD; teléfono y
  WhatsApp solo si existen. Se borró `public/llms.txt`.
- `src/app/robots.ts` (un solo grupo `*`), `src/app/sitemap.ts`, `src/app/manifest.ts` (Durango, colores del token
  `site/background`, ícono maskable).
- `src/app/opengraph-image.tsx` (1200×630, `ImageResponse`, fuentes TTF locales, colores por `tokenHex`): va en la
  **raíz** de `app/`; dentro de `(site)` la URL salía con hash (`/opengraph-image-12o0cb`).
- `src/lib/constants/business.ts`: `mapsPlaceQuery()` = nombre + calle + C.P. + ciudad (sin colonia, ver
  «Hallazgo del mapa»).
- `src/app/layout.tsx`: sin `next/font/google`; metadata mínima (metadataBase, applicationName, plantilla de título,
  robots, formatDetection). El JSON-LD y el OG de negocio salieron del layout raíz (WEB-05, WEB-V04).

### Fuentes, estilo y marca
- **`src/app/fonts.ts`** + `assets/fonts/`: Archivo (OFL, `OFL.txt`) local en tres recortes latín + español —
  `archivo-text.woff2` (29.6 KB, wdth 100, wght 400–900), `archivo-condensed.woff2` (20.6 KB, wdth 62, wght 800–900,
  `font-stretch: 62%`) y `archivo-wide.woff2` (12.5 KB, 112 %/800, `preload: false`); antes 90 KB en un archivo.
  Receta (fonttools en un venv): `fonttools varLib.instancer Archivo[wdth,wght].ttf wdth=100 wght=400:900` (texto),
  `wdth=62 wght=800:900` (condensada), `wdth=112 wght=800` (ancha); luego `pyftsubset --flavor=woff2 --no-hinting
  --layout-features='kern,liga,calt,ccmp,locl,mark,mkmk,tnum,lnum,pnum,case' --unicodes=U+0020-007E,U+00A0-00FF,U+0131,
  U+0152-0153,U+02C6,U+02DA,U+02DC,U+2013-2014,U+2018-201E,U+2022,U+2026,U+2039-203A,U+20AC,U+2122,U+2190-2193,
  U+2212,U+2248,U+2264-2265`. Los TTF de la imagen OG (`og-archivo-condensed-900.ttf`, `og-archivo-500.ttf`) salen
  igual sin `--flavor`. Un carácter fuera del recorte cae a Arial.
- **`src/app/globals.css`** (archivo del carril C): `--font-display` por ámbito (`:where(:root)` ancha para la app,
  `:where(.theme-site)` condensada y `color-scheme: dark`); `type-display` y `type-figure` usan `var(--font-display)`;
  se borraron `animate-marquee-*` y sus keyframes (SHARED-26).
- **Marca** (monograma R condensada en `#F2EEE8` sobre `#0E0E10` con barra `#C8102E`, generado con sharp desde el path
  del Wordmark): `public/icon-192.png`, `public/icon-512.png`, `public/icon-maskable-512.png`, `src/app/apple-icon.png`,
  `src/app/icon.svg`, `src/app/favicon.ico` (16/32/48) y `public/brand/ranoro-logo.png` (1200×300, para el JSON-LD).
  `WORDMARK` se exporta de `src/components/brand/wordmark.tsx`.
- **Imágenes de ambiente** (D10, `imagenes-codex`): `public/images/sitio/ambiente-{cabina-pintura,enderezado,
  igualado-color,pieza-terminada,preparacion,pulido}-v1.webp`. **Pendientes de visto bueno del dueño.** El pie dice
  «Las fotografías del sitio son ilustrativas».
- **Borrados:** `public/home.jpg`, `public/login.jpg`, `public/og.jpg`, `public/ranoro1.jpg`, `public/ranoro2.jpg`,
  `public/ranoro-logo-negro.png`, `public/llms.txt`. `public/ranoro-logo.png` se queda: lo usan la app y `/facturar`.

## Cobertura por id

- **Resueltos en este corte:** WEB-01 (home Server Component con metadata), WEB-02 (308 conservado), WEB-04 y PIVOT-03
  (metadata de negocio por página), WEB-05 (JSON-LD solo en el sitio), WEB-06 (Archivo local por variable; sin Inter
  ni `--font-headline`), WEB-07 (tokens del sitio en `.theme-site`, decisión del Corte 5), WEB-08 (utilidades
  muertas: ya no existen), WEB-10 (sitio y login sin Iconify), WEB-11 (hero sin estado inicial oculto), WEB-12,
  PIVOT-11 y PIVOT-12 (legales del taller), WEB-13 (legales dentro de `(site)`), WEB-14 (OG nueva), WEB-15, WEB-16 y
  PIVOT-10 (imágenes viejas borradas), WEB-17 y WEB-18 (sin testimonios ni marquee), WEB-19 (sin «Abiertos hoy»),
  WEB-20 y WEB-21 (sin promos ni servicios de mecánica), WEB-22 y WEB-44 (datos de `business.ts`), WEB-23 (mapa por
  `mapsPlaceQuery`, `loading="lazy"`), WEB-24 (ranoromx), WEB-31, PIVOT-06 y FLOT-32 (robots), WEB-32 (sitemap),
  WEB-33 y PIVOT-05 (manifest), WEB-34 y PIVOT-04 (llms.txt como ruta), WEB-35, PIVOT-08 y AUTH-V04 (login), WEB-36
  y PIVOT-07 (404), WEB-38 (pie nuevo), WEB-39 (sin CTA flotante: banda de CTA estática al final de cada página),
  WEB-40 (sin modal), WEB-42 (sin galería, D10), WEB-43 (header servidor + isla), WEB-47 (comprobado: `/s/abc`
  responde `X-Robots-Tag: noindex, nofollow, noarchive`; login y acceso denegado con `robots` noindex en su layout),
  WEB-48 (WebP), WEB-49 (sin `loading.tsx` en `(site)`), PIVOT-09 (landing reemplazada), FLOT-33 (sin «flotillas»),
  WEB-V04 (OG por página), SHARED-26 (parte del sitio: marquee).
- **Parciales o de otro corte:** WEB-09 (framer-motion ya sin importadores en `src`; quitarlo de `package.json` es del
  Corte 18), WEB-29 (`/facturar`, Corte 14), WEB-37 (`(public)/layout.tsx` y `loading.tsx` con colores fijos: Cortes
  14 y 16), WEB-45 (va en «Para AGENTS.md»), WEB-46 (`.firebase/hosting.*.cache` sigue trackeado: Corte 18), AUTH-28
  (solo la parte del login; la contraseña de `user-form` es del Corte 13), WEB-V01, V03, V07 y V08 (portal, Corte
  12), WEB-V02 (garantía única: constante del Corte 2 y portal del Corte 12), WEB-V05 (Corte 14), WEB-V06 (Corte 15),
  WEB-V09 (Corte 7).

## Decisiones tomadas (defaults técnicos reversibles)

1. `(site)` lleva marketing y legales; `(public)` se queda con `/facturar` y `/s`. ISR de 600 s.
2. Del documento `workshopConfig` el sitio solo lee teléfono y WhatsApp (D3); todo lo demás sale de `BUSINESS`. Si la
   lectura tarda más de 3 s o falla, se omite el contacto (no hay datos inventados).
3. robots con un solo grupo `*`. Los bots de entrenamiento se siguen permitiendo (status quo; decisión del dueño si la
   quiere cambiar). `/s/` en Disallow además del `X-Robots-Tag`. Sin `/flotilla`; con `/sistema-de-diseno` y
   `/solicitudes` (la carpeta del Corte 11).
4. `/facturar` fuera del sitemap (es un trámite, no una página de captación).
5. Imagen OG única en la raíz de `app/` y declarada por página.
6. Pie con «Las fotografías del sitio son ilustrativas»; «Ingresar» solo en el pie; sin crédito al desarrollador.
7. Login sin foto; acceso denegado sin redirección automática; 404 sin WhatsApp ni lectura de config (antes lo tenía
   fijo al 449 de Aguascalientes).
8. Íconos, favicon y logo nuevos con el monograma de la línea A.
9. Archivo partida en tres archivos locales; la condensada se precarga en todas las rutas (+20 KB la primera vez en la
   app); `--font-display` vive fuera de `.theme-app` para no romper el selector que parsea
   `tests/unit/design-tokens.test.ts`.
10. Manifest conserva `start_url: '/'` y `display: 'standalone'` (status quo; sin service worker).
11. `mapsPlaceQuery()` sin colonia (ver abajo).
12. La isla `site-nav.tsx` no importa `cn` de `@/lib/utils` (arrastraba `tailwind-merge` y más al cliente: el JS bajó de
    176 a 156 KB) ni lucide (SVG en línea).

## Hallazgo del mapa (para el dueño)

Con la colonia en la consulta («Catalino Herrera 205, Col. J. Guadalupe Rodríguez, …») Google Maps no ubica el
domicilio, y la variante «J. Guadalupe Rodríguez … México» abre la ficha de **otro** negocio (Finca «San Joaquín»).
Con «Ranoro, Catalino Herrera 205, 34280 Durango, Dgo.» ancla la ficha existente **«Ranoro»** en «Catarino Herrera
205, José Guadalupe Rodríguez» (5.0 ★, 3 reseñas). Google escribe la calle «**Catarino**»; D2 dice «**Catalino**».
Medido el 15-dic-2026. Falta que el dueño confirme la ortografía y, si la ficha es suya, su URL para `sameAs` y
`hasMap` (no se inventó).

## Verificación

### Grep-gates (en `tests/unit/site-seo.test.ts` y `tests/unit/design-tokens.test.ts`)
- `/aguascalientes|afinaci[oó]n|aceite|flotilla/i` sobre `(site)`, `src/lib/site`, layout, not-found, robots,
  sitemap, manifest, llms.txt, opengraph-image, login y acceso-denegado, más el texto armado desde los catálogos: **0**.
- `'use client'` en `(site)`: solo `site-nav.tsx`. `dark:` en el sitio: 0.
- Colores sueltos (hex, `rgb(`, paleta de Tailwind) en `(site)`, login, acceso-denegado, not-found y opengraph-image: 0
  (el gate del Corte 5 se amplió a esas rutas).
- Cada carpeta de `(app)` está en `PRIVATE_PATHS`; ninguna página del sitio queda bloqueada; el sitemap es igual a
  `SITE_PAGES` y cada página existe.

### Pruebas nuevas
`tests/unit/site-seo.test.ts` (19: robots, sitemap, JSON-LD con y sin teléfono, Offer, FAQPage, `mapsPlaceQuery`,
llms.txt, manifest e íconos, grep-gate, islas) y `tests/unit/safe-redirect.test.ts` (16: rutas válidas y rechazos de
`//`, `\`, tab, salto de línea, CR, NUL, `javascript:` y URLs absolutas). **Mutación** (copias en `/tmp`, nunca git):
redirect viejo, `compact` que conserva null y `/agenda` fuera de `PRIVATE_PATHS` → 8 fallas atrapadas; archivos
restaurados desde las copias.

### HTML servido (`next build` + `next start`, `medir-pagina.mjs`)
Las 9 páginas: title, descripción ≤ 165, canónico, `index,follow`, un h1, JSON-LD (AutoBodyShop, WebSite,
BreadcrumbList, FAQPage, Service y Offer según la página), `og:image` = `https://ranoro.mx/opengraph-image`, 0
imágenes sin alt. `curl`: 200 en las 9 páginas, login, acceso-denegado, `robots.txt`, `sitemap.xml`, `llms.txt`
(`text/markdown`), manifest, `opengraph-image` (PNG de 66 KB), `icon.svg`, `apple-icon`, favicon, logo y
`google-g.svg`; `/no-existe` → 404; `/landing` → 308 a `/`; `/s/abc` con `X-Robots-Tag`.

**De punta a punta con el emulador** del carril (`demo-ranoro-c1`): con teléfono «618 123 4567» y WhatsApp
«6181234567» en `workshopConfig/main` (script local protegido a `demo-*`, autor «Cambios de Claudio»), el HTML trae
`wa.me/526181234567?text=Hola…`, `"telephone":"+526181234567"`, `tel:+526181234567` y las líneas de contacto en
`llms.txt`. Sin ellos, nada de eso aparece.

### Lighthouse móvil
Por un proxy local HTTP/2 + TLS (puerto 3443 → `next start`; así sirve App Hosting):

| Página | Perf | A11y | SEO | LCP | CLS |
|---|---|---|---|---|---|
| `/` | 98 | 100 | 100 | 2.40 s (otras corridas 1.80 y 2.25) | 0 |
| `/enderezado-y-pintura` | 99 | 100 | 100 | 2.00 s | 0 |
| `/promocion` | 99 | 100 | 100 | 2.00 s | 0 |
| `/proceso` | 99 | 100 | 100 | 2.00 s | 0 |
| `/cotiza` | 99 | 100 | 100 | 2.00 s | 0 |
| `/ubicacion` | 99 | 100 | 100 | 2.00 s | 0 |
| `/preguntas-frecuentes` | 99 | 100 | 100 | 2.00 s | 0 |
| `/legal/privacidad` | 99 | 100 | 100 | 2.00 s | 0 |
| `/legal/terminos` | 99 | 100 | 100 | 2.00 s | 0 |

FCP 1.05–1.2 s y TBT 0–3 ms en todas. **Con HTTP/1.1 local** (`next start` directo, 6 conexiones con arranque lento
de TCP en la simulación) la portada queda en 2.75 s, `/proceso` 2.46 s y `/promocion` 2.68 s: el piso son ~156 KB de
JS del framework. Partimos de 2.7–3.3 s; bajaron la isla sin `cn` (176 → 156 KB), la fuente partida (90 → 51 KB), el
404 ligero y el menú con SVG en línea. Se descartó `experimental.inlineCss` (duplica el CSS en el payload RSC).
`/acceso-denegado`: perf 98, a11y 100. `/login`: perf 83, LCP 3.92 s y CLS 0.133 en HTTP/1.1; el CLS lo causa el
formulario del emulador, que se monta tras hidratar y solo existe en el carril, y el peso son ~487 KB de Firebase
(app, no sitio); SEO 58 porque es noindex, como se pide. Lighthouse no audita el 404 por su status.

### Revisión visual (chrome-devtools)
Portada móvil y escritorio, cotiza, ubicación, login y acceso denegado; fuentes condensada y de texto correctas;
la imagen diferida carga; skip-link (Tab lo enfoca, Enter mueve el foco a `#contenido`); menú móvil con teclado.
Barrido de desbordes en 8 anchos × 12 páginas: solo el h2 `sr-only` (falso positivo). Se arreglaron en el camino: h1
del hero que desbordaba entre 1056 y 1440 px (`min(19.5cqi,10.5rem)` con `@container`), h1 del 404 a 320 px,
`heading-order` en `/cotiza`, descripciones de más de 160 caracteres y puntos dobles «Dgo..».

### Gates
`npm run typecheck` 0 · `npm run typecheck:functions` 0 · `npm test` 0 (45 archivos pasan y 6 se saltan; 729 pruebas
pasan y 62 se saltan) · `npm run lint` 0 (38 avisos previos, 0 en archivos del corte) · `npm --prefix functions run
lint` 0 · `npm --prefix functions run build` 0 · `npm run build` (next build) 0: las 9 páginas del sitio y `llms.txt`
salen estáticas con revalidación de 10 min. Antes del typecheck hubo que borrar `.next/dev/types` (tipos generados de
rutas ya borradas).

### Revisión independiente
Un agente Opus en solo lectura revisó el diff contra el plan (corrección, textos, fuentes en la app, accesibilidad y
referencias rotas). Cada hallazgo se contrastó con el código antes de actuar:

| # | Hallazgo del revisor | Veredicto | Qué se hizo |
|---|---|---|---|
| 1 | Alto: `?next=/.//evil.example` (también `/..//`, `/a/..//`, `/%2e//`) salía como `//evil.example` y el router de Next lo abre en otro origen | **Confirmado** con node | `getSafeRedirectPath` rechaza también el resultado normalizado que empiece con `//`; 5 casos nuevos y una ruta con `..` válida (`tests/unit/safe-redirect.test.ts`, 21 pruebas). Mutación: sin el arreglo fallan 5 |
| 2 | Medio: exclusiones de la garantía, «presentando tu orden», «a partir de la entrega» y «objetos de valor» no salen de D9 | **Refutado como invento**: son las cláusulas que el cliente ya firma en `src/lib/constants/legal-text.ts` (`WARRANTY_CONDITIONS` y `bodyworkIntakeConditions`, texto del dueño conservado por el Corte 12) | Se quedan. El texto está duplicado entre los términos del sitio y `legal-text.ts` (no se tocó: es del Corte 12/21); unificarlo queda en notas |
| 3 | Bajo: el menú móvil seguía abierto tras «Cotiza con fotos», el logo o «atrás» | **Confirmado** | `site-nav.tsx` guarda la ruta en la que se abrió (`openAt === pathname`) y «Cotiza con fotos» lo cierra. Probado en Chrome a 390 px: abrir → Cotiza, atrás, Escape (foco al botón) y enlace del panel: siempre cerrado |
| 4 | Bajo: `aria-label="Ranoro, ir al inicio"` tapaba el texto visible «Carrocería · Durango» (WCAG 2.5.3) | **Confirmado** | Sin `aria-label`: el Wordmark se llama «Ranoro» (`role="img"`) y el texto visible completa el nombre; la ciudad sale de `BUSINESS` |
| 5 | Bajo: el sitio dice que el cliente puede rechazar la cita de ingreso y el portal aún no lo tiene | **Correcto según D32** («Si la rechaza… el taller propone otra») | Sin cambio; el rechazo lo trae el Corte 21: este sitio no se shipea sin él |
| 6 | Bajo (plausible): la condensada se precarga en toda la app | **Confirmado; ya era decisión** (núm. 9) | El comentario de `src/app/fonts.ts` decía «solo descarga la que la página usa»: se corrigió |

Además confirmó sin hallazgos: JSON-LD igual a lo visible y sin nulos, Offer, FAQPage, canónicos y OG por página,
sitemap y robots, 308 de `/landing`, ISR, el `race` de `contact.ts`, cobertura de caracteres de las tres fuentes y
cero referencias a los assets borrados.

## Pendientes para otros cortes
- **Corte 11:** el formulario va en el hueco de `quote-panel.tsx`; `/solicitudes` ya está en `PRIVATE_PATHS`.
- **Corte 15 (CSP):** permitir `frame-src https://www.google.com` (mapa) y `style-src` para los estilos en línea de
  `next/font` y de Next.
- **Corte 18:** quitar `framer-motion` de `package.json` (sin importadores); `.firebase/hosting.*.cache` trackeado
  (WEB-46); impresión de SHARED-26; `DEPOSIT` de `business.ts` duplica `DEPOSIT_RATE` del Corte 21 (unificar en el
  18 o el 20).
- **Corte 14:** `/facturar` (WEB-29, WEB-V05); **Cortes 14 y 16:** `(public)/layout.tsx` y `loading.tsx` con colores
  fijos (WEB-37); **Corte 16:** `global-error.tsx` con slate.
- **Corte 21:** `legal-text.ts` todavía dice «desde que autorizo»; el rechazo de la cita de ingreso en el portal
  (D32), que el sitio ya describe en la FAQ y en los términos: el Corte 8 no se shipea sin el 21.
- **Corte 18 o 20:** las cláusulas de garantía y «objetos de valor» están escritas dos veces (términos del sitio y
  `legal-text.ts`); derivarlas de una sola constante.
- **Corte 20 (runbook):** correr el seed de `workshopConfig` antes del ship; revisión del abogado (D17) de los
  legales, con atención a: la garantía cuenta «a partir de la entrega», medios electrónicos, jurisdicción en Durango
  y la lista de datos fiscales; visto bueno del dueño a las 6 imágenes de ambiente; ortografía «Catalino/Catarino» y
  URL de la ficha de Google.

## Para AGENTS.md
- Sección «Sitio público y SEO» (sustituye la actual): `src/app/(site)` = `/`, `/enderezado-y-pintura`, `/promocion`,
  `/proceso`, `/cotiza`, `/ubicacion`, `/preguntas-frecuentes`, `/legal/*`; `(public)` = `/facturar` y `/s/[id]`;
  `/landing` redirige a `/` (308, `next.config.mjs`). Textos en `src/lib/site/content.ts` (derivados de `BUSINESS` y
  `PROMO`), JSON-LD en `src/lib/site/json-ld.ts` (omite nulos), metadata por página con `siteMetadata()` (cada página
  declara `openGraph` completo con `OG_IMAGE`), robots y sitemap desde `src/lib/site/seo.ts`, `llms.txt` como ruta.
  Del `workshopConfig` el sitio solo lee teléfono y WhatsApp (`getSiteContact`, server-only). Acta 008.
- Islas del sitio: solo `site-nav.tsx` es cliente (test). No importar `@/lib/utils` ni lucide en una isla del sitio.
- Toda carpeta nueva de `(app)` entra a `PRIVATE_PATHS` (el test falla si no).
- Fuentes: `src/app/fonts.ts` (Archivo local recortada en `assets/fonts/`); un carácter nuevo fuera del recorte cae a
  Arial: regenerar con la receta del acta 008. `opengraph-image.tsx` vive en la raíz de `app/`.
- `src/app/not-found.tsx` debe quedarse ligero: Next lo incrusta en el payload de cada página.

## Estado del ship
- **Commit:** pendiente (coordinador). **Gates:** ver «Gates».
- **PENDIENTE ship** (runbook del Corte 20). Antes del ship: revisión del abogado de los legales (D17) y visto bueno
  de las imágenes. Orden: el seed de `workshopConfig` antes o junto con el ship; sin datos, el sitio simplemente
  omite teléfono y WhatsApp. No hay reglas, índices ni functions que ordenar.
