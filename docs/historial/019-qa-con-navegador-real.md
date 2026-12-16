# 019 · QA CON NAVEGADOR REAL (15 y 16-dic-2026)

**Estado:** hecho y verde en el carril A (`plan/2026-12-15-durango-carroceria/A`). **PENDIENTE commit**: lo hace el
coordinador con `git add` por ruta, incluidos los 3 archivos nuevos. **PENDIENTE ship**: va con el runbook del Corte 20.
No se leyó ni se escribió nada en producción (`ranoro-jm8l0`). Todo corrió contra los emuladores del carril
(`demo-ranoro-c2`), con el seed sintético y `dev:emu` en el 3002. El navegador solo pidió `127.0.0.1:8201/9120` y
`localhost:3002`: ninguna petición a `googleapis`. Corte 19 de `docs/planes/2026-12-15-durango-carroceria.md`, riesgo
normal, decisión D28.

Los hallazgos, el informe verbatim del workflow y el registro de los 53 arreglos están en el acta hermana
[`019-qa-con-navegador-real-hallazgos.md`](019-qa-con-navegador-real-hallazgos.md).

## Lo que pidió el dueño

Del plan, sección «Corte 19 — QA con navegador real», verbatim en lo esencial. **Objetivo:** probar de punta a punta,
por rol y dispositivo, sin tocar producción. **Alcance:** skill `qa-flujos` sobre emuladores con seed; Superadmin,
Asesor y Técnico; móvil y escritorio:
1. orden de carrocería por pieza, fotos, etapas y promesa;
2. cobro con doble clic y ticket;
3. portal en incógnito y cita;
4. «Cotiza con fotos» → buzón → cotización;
5. POS con crédito y abono;
6. corte y resumen cuadrados;
7. facturación pausada;
8. sitio: Lighthouse, JSON-LD, accesibilidad y `reduced-motion`;
9. ausencia total de flotilla;
10. coherencia visual entre sitio y app;
11. camino previo al ingreso (D8, D30–D32): valoración agendada en el portal → anticipo del 50 % (doble clic) → pintura
    y piezas → ingreso propuesto por el taller y confirmado en el portal → promesa desde el ingreso → cobro del saldo; y
    las dos cancelaciones, sin pintura pedida (contra-asiento) y con pintura pedida (anticipo retenido), cuadradas en el
    Corte y el Resumen.

**Criterios de aceptación:** 0 bloqueantes; arreglos reversibles por id; hojas impresas medidas; LCP y CLS reportados.
D28: «El QA usa emuladores con seed, nunca producción. El pie del ticket del desarrollador se conserva y queda editable.»

## Cómo se corrió

- **Preflight de `qa-flujos`:** `config=FALTA` y `BACKEND=EMULADOR posible`. Como era una sesión sin supervisión con el
  backend del emulador confirmado en cliente y servidor, la sesión escribió `qa.config.json` (chmod 600, fuera del
  repo) con las tres cuentas del seed.
- **Workflow `qa-flujo`** (corrida `c19A`, 28 agentes, 0 caídas). Hizo 6 recorridos que cubren los 11 puntos:
  - R1: Asesor en escritorio, la orden de punta a punta.
  - R2: Asesor y público, antes del ingreso, cancelaciones y caja.
  - R3: público y Asesor en móvil, Cotiza, buzón y sitio.
  - R4: Asesor en móvil, POS, crédito y caja.
  - R5: Técnico en móvil.
  - R6: Superadmin en escritorio y móvil, facturación en pausa, flotilla, usuarios y administración.
  - Además hubo un barrido de coherencia (181 vistas), verificación de cada hallazgo, arreglos en paralelo por grupos de
    archivos, gates y un humo final.
- **Resultado:** 63 hallazgos crudos, 52 únicos, 49 confirmados (3 altos, los tres arreglados) y 1 descartado (H43).
- **Lo que midió aparte la sesión principal:** Lighthouse, JSON-LD, cabeceras, impresión física, mecánica encendida y
  cierre del corte. También revisó las observaciones del humo y corrió la suite de emulador.
- **Arreglos:** 46 del workflow (`F01-1`…`F08-1`) y 7 de la sesión principal (`P01-1`…`P06-2`), cada uno con su parche
  en `~/.claude/qa-runs/2026-12-15-durango-carroceria-A/c19A/fixes/` y reversible con `qa-fix.sh revert`.

## Mediciones

### Sitio público

- **Lighthouse móvil 13.5.0**, sobre el build de producción (`next start` en el 3012 detrás de un proxy HTTP/2 con TLS
  en el 3443):

| Página | Perf | A11y | SEO | BP | LCP | CLS |
|---|---|---|---|---|---|---|
| `/` | 98 | 100 | 100 | 100 | 2.41 s | 0 |
| `/enderezado-y-pintura` | 98 | 100 | 100 | 100 | 2.48 s | 0 |
| `/promocion` | 99 | 100 | 100 | 100 | 2.1 s | 0 |
| `/proceso` | 99 | 100 | 100 | 100 | 2.1 s | 0 |
| `/cotiza` | 100 | 100 | 100 | 100 | 1.8 s | 0 |
| `/ubicacion` | 99 | 100 | 100 | 100 | 2.1 s | 0 |
| `/preguntas-frecuentes` | 99 | 100 | 100 | 100 | 2.1 s | 0 |
| `/legal/privacidad` | 99 | 100 | 100 | 100 | 2.1 s | 0 |
| `/legal/terminos` | 99 | 100 | 100 | 100 | 2.1 s | 0 |
| `/login` (noindex a propósito) | 87 | 100 | 58 | — | 3.4 s | 0.133 |
| `/acceso-denegado` (noindex) | 99 | 100 | 54 | — | — | — |

  - FCP: 0.9 s en todo el sitio.
  - El CLS de `/login` viene del formulario solo-emulador (`div.w-full.max-w-sm`), igual que en el acta 008. En
    producción ese formulario no existe.
- **JSON-LD:**
  - 0 nulos en 7 páginas.
  - `AutoBodyShop` con dirección y CP de Durango, `openingHours Mo-Sa 12:00-20:00` y `sameAs`.
  - `Offer` de 2000 MXN con `valueAddedTaxIncluded: true`, más `FAQPage` y `BreadcrumbList`.
  - Un h1 por página.
  - 0 menciones de Aguascalientes, afinación, aceite o flotilla.
- **Rastreo y rutas:**
  - `robots.txt` bloquea la app, `/s/`, `/api/` y `/login`.
  - El sitemap tiene 9 URLs, sin `/facturar`; `llms.txt` es correcto.
  - `/landing` → 308 a `/`; `/flotilla*` → 404; `/facturar` lleva `noindex, nofollow`.
  - Cabeceras CSP, HSTS, `X-Frame-Options: SAMEORIGIN` y `Referrer-Policy` presentes.
- **`/s/no-existe`:** responde HTTP 200 por el streaming de `(public)/loading.tsx`, pero muestra el not-found propio con
  `noindex` y `X-Robots-Tag`. Severidad baja; no se tocó.
- **`reduced-motion`:** respetado (R3).

### Impresión

- **Método:** arnés `print-measure.mjs` y `pdftotext -bbox`.
- **Hoja de servicio carta** (portal `/s/emu-pub-cr-*` sobre el build de producción):

| Fase | Alto | Hojas |
|---|---|---|
| Cotización | 12.72 in | 2 |
| Autorizado | 13.6 in | 2 |
| En Taller | 21.82 in | 3 |
| Entregado | 22.8 in | 3 |

  - Todas salen en 612×792 vertical.
  - Márgenes mínimos del texto: 0.86 in a izquierda y derecha, 0.82 in arriba y 1.19 in o más abajo.
  - Trae el anticipo, el saldo, la cláusula D31 y el desglose por pieza.
- **Ticket de 80 mm (Opciones › Ticket › «Imprimir»):**
  - **Antes:** hoja carta 612×792 **en blanco**, sin texto. `globals.css` oculta en `@media print` todo lo que está fuera
    de `.printable-content`, y `size: 80mm auto` es CSS inválido, así que Chrome lo descartaba.
  - **Después de P01-1:** 227×340 pt (80×120 mm), 1 hoja, texto visible y márgenes laterales de 0.09 in.
  - El logo no carga en el PDF generado desde `file://` por su `crossorigin`. Es un artefacto del método, no de la app.
- **Ticket de órdenes y POS:** se comparte como imagen (html2canvas-pro en `TicketPreviewModal`); R1 lo vio completo.
  El único camino de impresión física a 80 mm es el de Opciones.

### Dinero y caja

- **Cobro:** los cobros, anticipos (doble clic → un solo anticipo de $2,750 y un solo movimiento) y cancelaciones (una
  con contra-asiento, otra con el anticipo retenido de $2,000) cuadraron en R1, R2 y R4.
- **Cuadre de caja:** Corte, Movimientos y Resumen tomados seguidos cuadran al centavo (R2).
- **Corte del 16-dic:** concepto, método y neto dan $5,428.95 (ingresos $5,848.84 − egresos $419.89). «Cerrar corte» con
  doble clic creó **un solo** `dailyCuts/2026-12-16` (`closedBy emu-superadmin`).
- **Tablero contra Caja:** con el seed del 16-dic, «Ingresos del día · con IVA» = **$9,510.00** = suma de las filas de
  ingreso del 16-dic en Movimientos.

### Otros

- **Mecánica encendida:**
  - CAT-33 («¿Salir sin guardar?») funciona.
  - CAT-17 y CAT-31 no se pudieron probar: el seed no trae `partTypes`.
  - El flag se regresó a `false`; con él apagado, `/listadeprecios` avisa que la mecánica está apagada y el menú la
    oculta.
- **SHARED-10:** `localStorage` ya no guarda el perfil; solo quedan las claves de Firestore y `ranoro_login_date`. La
  regla `userId == auth.uid` queda propuesta, porque `firestore.rules` es un archivo caliente.
- **Flotilla:** 404 en `/flotilla*` y 0 menciones de «flotilla», «renta» o «conductor» en 26 pantallas (R6).

## Arreglos de la sesión principal

| ID | Qué | Archivos |
|---|---|---|
| P01-1 | Opciones › Ticket imprime de verdad en 80 mm: `printReceiptIframe` agrega al iframe de react-to-print un `@page` de 80 mm con el alto medido y vuelve visible el ticket; `onPrintError` con toast | `src/lib/print/receipt.ts` (nuevo), `opciones/components/config-ticket-content.tsx`, `tests/unit/receipt-print.test.ts` (nuevo) |
| P02-1 | Pie por defecto del ticket: «Administracion» → «Administración» (D28: se conserva y es editable; lo ya guardado no cambia) | `src/lib/workshop/config.ts` |
| P03-1 | **H01 (alta):** el autoguardado escribía partidas con precio negativo; ahora valida `sellingPrice` con la misma regla del guardado explícito. Prueba + mutación | `src/schemas/service-form.ts`, `tests/unit/service-record.test.ts` |
| P04-1 | H21: «Cobrado hoy» de Órdenes solo con `viewRevenue` (`finances:view` y rol de personal); el Técnico ya no ve el dinero del día | `src/lib/service-permissions.ts`, `servicios/components/shared/daily-earnings.tsx`, `servicios/components/lists/active-services-list.tsx`, `tests/unit/service-orders.test.ts` |
| P05-1 | H16: el Resumen rotulaba «Total cobrado» un total devengado; ahora dice «Total de ingresos (con IVA)» con una nota sobre el crédito pendiente. Las cifras no cambian | `administracion/components/resumen-mensual-tab.tsx` |
| P06-1 | El portal de una orden entregada decía «Saldo $2,750» y se leía como deuda; ahora dice «Saldo al entregar», el texto ya aprobado de antes de la entrega | `src/components/shared/ServiceSheetContent.tsx` |
| P06-2 | Cotiza: candado síncrono (`useRef`) en el envío. Es defensivo: el duplicado de R3 no se reprodujo con el código anterior | `src/app/(site)/_components/quote-form.tsx` |

Los otros dos altos los arregló el workflow:
- **F01-1:** el carrito de Nueva venta no se veía en móvil.
- **F01-2:** un doble toque en «Pasar a <etapa>» brincaba dos etapas.

## Lo que quedó para el dueño (no bloquea este corte)

- **Dinero:**
  - H29: las comisiones del personal se calculan sobre el total con IVA.
  - H16: el Resumen muestra lo devengado y no lo cobrado; solo se cambió el rótulo.
  - H19: el Corte no tiene fondo de caja ni efectivo esperado.
  - H36: el precio de la promo se queda al cambiar a reemplazo.
- **Copy público y esquema:**
  - H10: el portal de una orden cancelada no dice si el anticipo se devolvió o se retuvo (`depositOutcome` en la lista
    blanca).
  - Redacción final del saldo de una orden entregada: P06-1 usa «Saldo al entregar»; «Pagado al entregar» sería falso si
    el saldo se liquida a crédito.
- **Flujo:**
  - H04: el autoguardado crea la cotización en silencio en `/servicios/nuevo` y consume folio.
  - H05: el stageLog omite las etapas intermedias.
  - H39: el asesor no se entera del rechazo de la fecha de ingreso.
  - H45: la bitácora del cambio de rol no dice el rol anterior y el nuevo.
  - El Técnico puede borrar reportes de fotos (`photoReports` está en `TECHNICIAN_FIELDS`).
- **Marca:** H35: el portal y el ticket usan el logo PNG viejo y no el wordmark.

## Pendientes técnicos para el Corte 20

- **Archivos calientes:**
  - H12 y H44 en `app-sidebar.tsx`: el logo del menú es chico para tocarlo y el foco cae en «Salir».
  - `SaleReceipt` sin `cancellationReason` ni `cancellationTimestamp` en `src/types/index.ts`.
  - Regla `userId == auth.uid` (SHARED-10) en `firestore.rules`.
  - El ping de gapi que bloquea la CSP (`connect-src`).
- **Orden y portal:**
  - H23 (decisión 2 del acta 016): el editor no recibe en vivo lo que guarda el Técnico.
  - H22 parcial: queda un auditLog aunque se descarte todo lo que mandó el Técnico.
  - Tras «Entregar y cobrar», el formulario sigue mostrando la etapa anterior detrás del ticket hasta recargar; el dato
    guardado sí queda en Entrega.
  - Refrescar la pestaña vieja del portal cuando falla la acción.
- **Otros:**
  - Unas 37 clases de paleta cruda en `vehicles-table.tsx`.
  - Idempotencia del servidor para `/cotiza` (`requestId` en `submitQuoteRequest`).
  - h1 de `/facturar`.
  - `/s/no-existe` responde 200 por el streaming.
  - Un `partTypes` en el seed para probar CAT-17 y CAT-31.

## Decisiones tomadas en el corte (defaults reversibles)

1. El config de QA se sembró con las cuentas del emulador: corte sin supervisión con el backend del emulador
   confirmado.
2. P01-1 mide el alto real del ticket en el iframe, en lugar de `80mm auto`, que es inválido.
3. P05-1 y P06-1 cambian solo el rótulo, no las cifras ni el criterio.
4. P06-1 reutiliza un texto público ya aprobado en lugar de escribir uno nuevo.
5. P06-2 se deja como candado defensivo aunque el duplicado no se reprodujo.
6. Lo que toca dinero, esquema, permisos, copy público nuevo o archivos calientes queda como propuesta.
7. El desfase de la etapa tras entregar no se arregló en el formulario, por el riesgo de pisar la mezcla de tres vías.
8. El informe del workflow se copió verbatim al acta hermana, con el correo de contacto sustituido por su fuente
   (`business.ts`).

## Gates (16-dic-2026, después del último arreglo)

- `npm run typecheck` y `npm run typecheck:functions`: exit 0.
- `npm run lint` y `npm --prefix functions run lint`: exit 0.
- `npm --prefix functions run build`: exit 0.
- `npm test`: 76 archivos pasan y 12 se saltan; **1138 pruebas pasan** y 136 se saltan.
- Suite de emulador (`RANORO_EMULATOR_TESTS=1 npx vitest run --project emulator`): **12 archivos, 136 de 136**.
  - La primera corrida dio 4 fallos en `service-save.test.ts` con `ECONNREFUSED 127.0.0.1:8201`: el tope de 2 h de las
    tareas en segundo plano había apagado los emuladores a mitad de la suite.
  - Se repitió con los emuladores re-sembrados y pasó completa.
- `npm run build`: verde dos veces durante el corte (para Lighthouse y la impresión).
- Diff sin secretos; ningún archivo caliente tocado; sin basura en el árbol (`firestore-debug.log` borrado).

## Estado del ship

- **Commit:** pendiente; lo hace el coordinador. Son 83 archivos de código modificados, más `docs/historial/INDEX.md`, y
  4 nuevos: `src/lib/print/receipt.ts`, `tests/unit/receipt-print.test.ts` y las dos actas 019.
- **Ship:** **PENDIENTE**, con el runbook del Corte 20. No hay migraciones, reglas ni índices nuevos: todo es front, más
  el esquema zod del autoguardado.
- **Después del ship:** la QA visual del portal (saldo de una orden entregada) y de Opciones › Ticket › Imprimir en la
  impresora térmica real del taller. Esto último no se puede medir sin el equipo.
- **Datos de prueba:** solo en el emulador. Se limpian volviendo a sembrar con `npm run emu:seed`.

## Para AGENTS.md

- **Ticket térmico de 80 mm:** se imprime con `print: printReceiptIframe` (`src/lib/print/receipt.ts`) en
  `useReactToPrint`. `globals.css` oculta en `@media print` todo lo que está fuera de `.printable-content`, y
  `size: 80mm auto` es CSS inválido (Chrome lo descarta y saca carta). El ticket de órdenes y del POS se comparte como
  imagen; el «Imprimir» de Opciones es el único camino físico.
- **Permisos de dinero en Órdenes:** `serviceAbilities()` expone `viewRevenue` (`finances:view` y rol de personal) y
  `viewProfits`. Ningún total de dinero del día se muestra sin uno de los dos.
- **QA de navegador:** se corre con `qa-flujos` en el carril, sobre `npm run emu` + `emu:seed` + `dev:emu`, nunca contra
  producción. Las tareas en segundo plano de Claude Code se apagan a las 2 h: emuladores y servidores que duren más se
  caen a mitad de una suite (síntoma: `ECONNREFUSED 127.0.0.1:<puerto>`). El seed fecha los movimientos con relación al
  día en que corre: tras la medianoche hay que volver a sembrar antes de cotejar «hoy».
