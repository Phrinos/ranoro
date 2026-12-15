# 017 · REDISEÑO DEL TABLERO Y DE CAJA (15-dic-2026)

**Estado:** construido y verde en el carril B (`plan/2026-12-15-durango-carroceria/B`). **PENDIENTE commit** (lo hace
el coordinador) y **PENDIENTE ship** (runbook del Corte 20). No se leyó ni se escribió producción: todo se midió en el
emulador del carril. Corte 17 de `docs/planes/2026-12-15-durango-carroceria.md`, riesgo normal. Decisiones D11, D12,
D25 (y D30–D31 del Corte 21 para los anticipos).

## Lo que pidió el dueño

Del plan, verbatim: «**Objetivo:** tablero con KPIs de carrocería y caja con el sistema de diseño, con las mismas
cifras. **Alcance:** dashboard con piezas en proceso, entregas a tiempo frente a la fecha compromiso e ingresos con
`finance-metrics`; Corte diario, Movimientos y Resumen con el sistema de diseño, con los anticipos y los anticipos
retenidos del Corte 21 visibles y rotulados. La lógica no cambia. **Criterios de aceptación:** capturas; AA; las cifras
coinciden con las de antes del rediseño en el seed del emulador.»

Pendientes heredados que caen en este corte: del Corte 21, «Ingresos del día» del tablero no sumaba el anticipo
retenido del día; del Corte 5, cambiar colores fijos de pantalla por tokens (degradado del tablero, gráficas con
`chart-1..5`, borrar `dark:`); del Corte 13, la pestaña activa en rojo de `/administracion`.

## Lo construido

### Métricas puras: `src/lib/dashboard-metrics.ts` (nuevo)
- `bodyPanelCount(orden)`: partidas con `panel` del catálogo de carrocería (`getBodyPanel`).
- `currentStage(orden)`: `bodyworkStage` válido (`isStageId`) o `reception` (así arranca al ingresar, Corte 9).
- `workshopKpis(activas, ahora, { closures })`: solo carrocería. `piecesInProcess` y `vehiclesInShop` de las órdenes
  `En Taller`; `byStage` con las 10 etapas (`BODYWORK_STAGES`), vehículos y piezas; `awaitingIntake` = `Autorizado` o
  `Agendado` con anticipo (`hasDeposit`); `promises` = fechas compromiso de lo que está en el taller, con
  `promiseStatus` (días hábiles y cierres del taller), ordenadas por fecha; `latePromises`.
- `onTimeDeliveries(entregadas)`: órdenes de carrocería `Entregado` con promesa; a tiempo si el día de entrega en CDMX
  no pasa del comprometido (los tonos `delivered-on-time`/`delivered-late` de `service-promise.ts`, igual que el
  contador de la lista de órdenes); `rate` redondeado o `null` sin entregas.
- `incomeFromRows(filas)`: ingresos de las filas de Movimientos (`buildMovementRows`): órdenes entregadas, anticipos
  retenidos (D31) y ventas, con su utilidad sin IVA (D25). Sin compras ni entradas/salidas manuales.

### Tablero (`src/app/(app)/dashboard/`)
- `page.tsx` reescrito: encabezado con la fecha, «Tablero» en `type-display` y «Hola, X. Así va el taller hoy.»;
  botones «Nueva orden» (principal grafito), «Punto de venta» y «Recalcular gráficas» (solo Superadmin, como antes).
- Cuatro indicadores (`StatCard`):
  - **Ingresos del día · con IVA**: `useReportServices(mxDayRange(hoy))` + `useRangeDocs('sales', …)` →
    `buildMovementRows` → `incomeFromRows`; utilidad sin IVA y desglose «Órdenes entregadas (n)», «Anticipos retenidos
    (n)» (solo si hay) y «Ventas (n)». Costos con `useInventoryDocs()` + `inventoryCostsFrom`, igual que Movimientos
    (hallazgo D1). Cierra el pendiente del Corte 21: el anticipo retenido del día ya suma.
  - **Piezas en proceso**: piezas y vehículos dentro del taller; «Por ingresar: N»; enlace a Órdenes.
  - **Entregas a tiempo**: % del mes CDMX (`useRangeDocs('serviceRecords', mxMonthRange)`), «x de n entregas en la
    fecha compromiso» y órdenes del taller atrasadas hoy.
  - **Órdenes del día**: `isActiveOnDay` (en taller, con cita hoy y autorizadas) y «Stock bajo: n artículos» → Surtir.
- `workshop-panels.tsx` (nuevo): «Taller por etapa» (10 etapas con barra `bg-primary` proporcional) y «Fechas
  compromiso» (hasta 6, insignia por tono: atrasada `lightRed` + ícono, hoy/pronto `waiting`, a tiempo `success`; enlace
  a la orden).
- `DashboardCharts.tsx` reescrito sobre `chart-1..5`, rejilla `border` y tooltip `popover`: «Rendimiento del taller»,
  «Ingresos por línea» (`serviceLineData` del cron, Corte 9), «Piezas más trabajadas» (`panelData`, top 8) y «Órdenes y
  ventas por mes». Se quitó el pastel de tipos de servicio. Series con `isAnimationActive={false}` (recharts ignora
  `prefers-reduced-motion` y en capturas salían vacías).
- `src/lib/services/dashboard.service.ts`: tipos `DashboardStats` y afines con `EMPTY_DASHBOARD_STATS` y saneado de
  arreglos; se borraron `onSalesTodayUpdate` y `onServicesCompletedTodayUpdate` (solo los usaba el tablero; el ingreso
  del día ahora sale de las mismas consultas por rango que Caja).

### Caja (`src/app/(app)/administracion/`)
- `page.tsx`: eyebrow «Ventas y dinero», H1 «Caja» (antes «Administración»; coincide con el menú del Corte 13) y
  `Tabs` del sistema con `?tab=` (la pestaña activa ya no es roja).
- **Corte de caja** (`corte-diario-tab.tsx`): barra del día con Hoy/Ayer (`aria-pressed`), estado del corte con
  insignia, «Cerrar corte» principal y «Ver historial»; aviso `warning` si el corte guardado difiere; tres cifras
  (Ingresos con «Incluye $X de anticipos», Egresos con «Incluye $X de anticipos devueltos», Neto); «Por método de
  pago» y tarjeta nueva **«Por concepto»** (`summary.bySource`); tabla con fuente rotulada e importe con signo, flecha y
  texto oculto «Entrada/Salida».
- **Movimientos** (`movimientos-tab.tsx`, `detalles-reporte-content.tsx`): cuatro `StatCard` (Ingresos con IVA,
  Egresos, Neto, Utilidad sin IVA); franja **«Anticipos del periodo»** (cobrados, devueltos y retenidos, con número y
  la nota de que no suman otra vez); insignias de tipo por variante (`blue`, `lightPurple`, `success`, `lightRed`,
  `lightGray`), «Anticipo retenido» (`waiting`), «Anticipo» y «Devolución de anticipo» (`blue`) en las filas de caja
  ligadas; el detalle explica que el anticipo cuenta al entregar; encabezado del modal neutro con ícono.
- **Resumen del mes** (`resumen-mensual-tab.tsx`): tres `StatCard`, desglose en `dl` con tonos `success`/
  `destructive`, aviso de nómina doble como `Alert warning` y nota `info` «Anticipos del mes, aparte del resultado»
  (cobrados y devueltos del mes; informativa, no suma).
- **Gastos fijos**, **historial de cortes** (`cortes/page.tsx`: tarjeta expandible ahora es un `button` con
  `aria-expanded`, «Por concepto», `StatCard`), diálogos de corte, de movimiento manual (tipo con `aria-pressed`,
  botón principal grafito) y `data-status.tsx` (`Alert destructive`): solo tokens.
- `src/components/finance/figures.tsx` (nuevo): `StatCard`, `signTone`, `SignedAmount` y `NetAmount` (el signo menos
  va escrito; el dinero nunca se distingue solo por color).

### Rótulo del anticipo en caja (`src/lib/finance-reports.ts`)
- `DEPOSIT_CASH_SUFFIX = '__deposit'`, `isDepositCashTx` (id `<orden>__deposit`, no la reversa) e
  `isDepositRefundCashTx` (`reversalOf` = `<orden>__deposit`); `<orden>__deposit_fee` sigue siendo «Comisión de
  terminal».
- `cashSourceLabel`: «Anticipo de orden» y «Devolución de anticipo» en vez de «Cobro de orden» y «Reversa». Cambia el
  rótulo de `bySource` (también lo que guarda `closeDailyCut`), **no los totales**.
- `summarizeDepositCash(txs)` → `{ collected, collectedCount, refunded, refundedCount }`, solo `origin: 'service'`.

### Pruebas
- `tests/unit/dashboard-metrics.test.ts` (7): piezas, etapa, KPIs por etapa, promesas ordenadas y vencidas, a tiempo
  2/3 = 67 %, sin entregas `null`, ingresos = filas de Movimientos (utilidad 2,900).
- `tests/unit/finance-reports.test.ts`: el corte del día del anticipo ahora espera `bySource['Anticipo de orden']`
  = {2000, 1} y sin «Cobro de orden»; describe nuevo «rótulo del anticipo en caja (D30–D31)» (4).
- `tests/unit/deposit-cash-ids.test.ts` (1): ata el sufijo a los ids reales de `service.service.ts`
  (`serviceDepositCashId` y afines): si el Corte 21 cambia el id, la prueba cae.
- `tests/unit/finance-ui-tokens.test.ts` (3): grep-gate de colores sueltos y `dark:` en `dashboard`,
  `administracion` y `components/finance`. Mutación (copia en `/tmp/c17B`, restaurada): una línea con `text-red-500
  dark:bg-card` en `figures.tsx` → 1 fallo.

## Verificación

### Cifras antes y después (emulador del carril, `npm run emu:seed`, superadmin, 15-dic-2026)
Arnés `/tmp/c17B/scripts/capture.mjs` (Playwright, 1440 y 390 px, CDMX, es-MX): captura y extrae cada importe del
`main`. `system/dashboard_stats` se generó con `forceGenerateDashboardStats.run(...)` de `functions/lib` contra el
emulador (el seed no lo crea).

| Pantalla | Antes | Después |
|---|---|---|
| Tablero, ingresos del día | $9,510.00, utilidad $5,201.79 | igual; desglose nuevo $6,320.00 órdenes (3) + $3,190.00 ventas (4) |
| Corte de hoy | Ingresos $6,890.00, Egresos $1,331.48, Neto $5,558.52; efectivo 2,060/1,150/910, tarjeta 4,470/181.48/4,288.52, transferencia 360/0/360; 12 movimientos | igual; nuevo «Incluye $1,000.00 de anticipos devueltos» y «Por concepto»: cobro de orden 4,320 + venta 2,570 = 6,890; −1,000 − 181.48 − 150 = −1,331.48 |
| Corte de ayer | todo $0.00 | igual |
| Corte de hace 3 días | $1,900.00 (anticipo EMU-0103, efectivo) | igual; «Incluye $1,900.00 de anticipos» y «Anticipo de orden» en Por concepto |
| Movimientos (diciembre) | Ingresos $11,510.00, Egresos $818.24, Neto $10,691.76, Utilidad $6,925.93; 14 registros | igual; franja nueva: cobrados 7 = $18,450.00, devueltos 1 = $1,000.00, retenidos 1 = $2,000.00 |
| Resumen (diciembre) | Ingresos sin IVA $9,922.41, egresos $17,776.86, utilidad −$7,854.45 y las 12 líneas | igual; nota nueva $18,450.00 cobrados y $1,000.00 devueltos |

Las únicas cifras nuevas son desgloses informativos; en las salidas ahora se ve el signo (−$150.00 donde antes decía
$150.00 en rojo). Consola sin errores en escritorio ni en móvil, antes y después.

### Capturas
`docs/diseno/capturas-corte-17/` (antes y después, escritorio; después también en móvil): tablero, corte, movimientos y
resumen. El resto quedó en `/tmp/c17B/capturas/`.

### AA
Pares del sistema ya medidos por `design-tokens.test.ts` (texto de estado sobre `background`, `card` y su `*-soft`;
`subtle-foreground` y `muted-foreground` sobre superficies; `chart-1..5` sobre `card`). Medidos aparte, por los
fondos grises que usa Caja: `success` 5.27, `destructive` 5.63, `warning` 5.83, `info` 6.10 y `subtle-foreground` 4.88
sobre `muted`; sobre `secondary` 5.08 / 5.43 / 5.62 / 5.88 / 4.70. Todos ≥ 4.5:1. Íconos decorativos con
`aria-hidden`, cifras con signo escrito y flecha, `aria-pressed`/`aria-expanded` en los conmutadores.

### Grep-gate (comando de `docs/design-system.md` más `dark:`)
Sobre `src/app/(app)/dashboard`, `src/app/(app)/administracion` y `src/components/finance` (17 archivos): **0**
coincidencias (antes: 9 en el resumen, 10 en gastos fijos, 12 en el historial, 9 en el diálogo manual, 1 en
`data-status`, y el tablero y el corte completos). Lo fija `tests/unit/finance-ui-tokens.test.ts`.

### Gates (cierre)
`npm run typecheck` 0; `npm run typecheck:functions` 0; `npm test` 56 archivos / 912 pruebas (7 / 72 de emulador
omitidos); `npm run lint` 0 errores (22 avisos, ninguno en archivos del corte); `npm --prefix functions run lint` 0;
`npm --prefix functions run build` 0. Tras los arreglos del verificador, la recaptura dio las mismas cifras en las 10
pantallas y consola limpia.

Intermitencia ajena al corte: con la máquina a carga 62 (otros carriles), `tests/unit/service-listeners.test.ts`
(CAT-V03) agotó sus 5 s dos veces en la suite completa al importar `service.service`; sola pasa 2/2 y la suite pasó en
las tres corridas siguientes. Si reaparece sin carga, subirle el `timeout` a esa prueba (Corte 19).

## Hallazgos del verificador (estado)

Verificador Opus independiente sobre el diff sin commitear (solo lectura; pruebas desechables en `/private/tmp/verif-c17/`,
fuera del repo). Intentó una lectura de `serviceRecords` en producción para el hallazgo 3 y el modo automático la
bloqueó; no se retomó.

Veredictos:
1. **Caja no cambió cifras, solo el rótulo del anticipo y de su devolución — CONFIRMADA.** `summarizeCashDay`,
   `buildMovementRows`, `movementTotals` y `summarizeMonth` intactos; `__deposit_fee` no se rotula como anticipo; nadie
   lee las llaves de `dailyCuts.bySource` por nombre (solo la pantalla del historial).
2. **Ingreso del día = filas de Movimientos del día CDMX sin compras ni caja manual — CONFIRMADA** (venta cancelada,
   orden entregada y cancelada con anticipo devuelto, compra y entrada manual: medidos). **«Coincide con la definición
   vieja salvo el retenido» — REFUTADA en bordes:** la vieja sumaba solo pagos de hoy de una orden sin `totalCost`, daba
   0 a una orden con `totalAmount` sin `totalCost` y a una venta sin `totalAmount`, y contaba una entrega fechada
   mañana; su propia utilidad sí usaba el total. La nueva es la de `finance-metrics`, la misma de Movimientos: no son
   regresiones. En el seed, ambas dan $9,510.00.
3. **Funciones borradas sin otro uso — CONFIRMADA** (grep en `src`, `functions/src`, `scripts` y `tests`).
4. **Entregas a tiempo y piezas en proceso coherentes con `service-promise` y `bodywork` — CONFIRMADA**, con bordes:
   órdenes sin promesa fuera del porcentaje; una pieza fuera del catálogo no cuenta (el cron la cuenta como «other»).
5. **Anticipos sin doble conteo — CONFIRMADA; texto engañoso — REFUTADA en parte** (defecto D4).
6. **Handlers y permisos sin regresiones — CONFIRMADA** (cerrar/reabrir corte, revertir, gastos fijos, registrar
   ingreso/salida, filtros; `RequirePermission`, `canClose`, `isSuperAdmin`, `canManage`, `canEdit`).

Defectos, todos ARREGLADOS en el corte:
- **D1 (media-baja, venía de antes):** la utilidad del tablero usaba costos sin artículos archivados
  (`inventoryService.onItemsUpdate`) y Movimientos con todos. Ahora el tablero usa `useInventoryDocs()` +
  `inventoryCostsFrom`, como Movimientos; `onItemsUpdate` queda solo para «Stock bajo» (misma consulta de colección:
  el SDK comparte el listener).
- **D2 (baja):** el tablero pintaba $0.00 y «Ninguna orden atrasada» mientras cargaba. `StatCard` ya no muestra
  `caption` ni `footer` con `loading` (vale para todas las tarjetas de Caja).
- **D3 (baja):** «Ningún vehículo dentro del taller» mentía si había órdenes mecánicas o previas al pivote `En
  Taller`. Los textos dicen «de carrocería».
- **D4 (baja):** el detalle de «Devolución de anticipo» decía el texto del anticipo. Rama propia: «el anticipo nunca
  contó como ingreso y su devolución tampoco resta aquí».
- **D5 (baja):** «Lo que debe haber en caja…» describía mal el corte por método → «Entradas menos salidas del día, por
  método; no incluye el fondo de caja».
- De paso: `PromisesPanel` mostraba el `folio` crudo; ahora `displayServiceFolio` (órdenes viejas con los últimos 6 del
  id).

Sin cambio (fuera de alcance, anotados): el cron no suma el anticipo retenido (Corte 15); `cashService.postReversal`
no restringe el origen en el servicio, solo la UI (Corte 18 o 20); ninguna prueba ata `dashboard/page.tsx` a
`useReportServices` (Corte 19).

## Decisiones tomadas (defaults técnicos reversibles)

1. **El anticipo se reconoce por su id fijo de caja** (`<orden>__deposit`, Corte 21) y su devolución por
   `reversalOf`; una prueba ata el sufijo a `service.service.ts`. Sin campo nuevo en el tipo (`src/types/index.ts` no se
   toca en este corte).
2. **`bySource` del corte guarda los rótulos nuevos** («Anticipo de orden», «Devolución de anticipo»). Los cortes ya
   cerrados conservan los viejos; los totales no cambian.
3. **Ingresos del día del tablero = las filas de Movimientos del día** (órdenes, anticipos retenidos y ventas), con las
   mismas consultas por rango que Caja; sin entradas manuales (no son de la operación). Coincide con la cifra anterior
   en el seed y suma el retenido del día (pendiente del Corte 21).
4. **Costos del tablero** = los de Movimientos (`inventoryCostsFrom` de todo el inventario, archivados incluidos);
   antes `inventoryCostMap` sin archivados (hallazgo D1).
5. **Piezas en proceso** = partidas con pieza del catálogo en órdenes de carrocería `En Taller`; **por ingresar** =
   `Autorizado` o `Agendado` con anticipo.
6. **Entregas a tiempo** = mes CDMX por `deliveryDateTime`, día de entrega ≤ promesa (misma regla que la lista).
7. **Gráficas sin animación** (recharts ignora `prefers-reduced-motion`); se quitó el pastel de tipos de servicio y se
   muestran `serviceLineData` y `panelData` que el cron ya calcula (Corte 9).
8. **H1 de `/administracion` = «Caja»**, coherente con el menú del Corte 13.
9. Se borraron dos escuchas muertas de `dashboard.service.ts`; los tipos de `DashboardStats` viven ahí.
10. Signo menos ASCII («-») en importes, como `formatCurrency`.
11. El grep-gate de estas carpetas vive en un archivo propio (`finance-ui-tokens.test.ts`) para no editar la lista de
    `design-tokens.test.ts` desde dos carriles; el Corte 20 puede fundirlos.

## Pendientes para otros cortes

- **Corte 15** (cron del tablero): `functions/src/dashboard.ts` no suma `retainedDepositMetrics` en
  `financialData`/`serviceLineData`; las gráficas mensuales no ven el anticipo retenido.
- **Corte 19** (QA): el emulador no genera `system/dashboard_stats`; hace falta correr `forceGenerateDashboardStats` o
  sembrarlo para ver las gráficas.
- **Corte 18**: los hooks de finanzas (`useReportServices`, `useRangeDocs`) viven en `administracion/hooks` y el tablero
  los importa de ahí; candidato a `src/hooks`. `inventoryCostMap` y `inventoryCostsFrom` hacen lo mismo.
- **Corte 20**: los cortes cerrados antes de este cambio guardan «Cobro de orden»/«Reversa» para el anticipo en
  `bySource` (solo rótulo). El H1 «Caja» y el título del historial («Historial de cortes») cambian textos visibles.

## Para AGENTS.md

- Tablero: KPIs de carrocería en `src/lib/dashboard-metrics.ts` (puro); el ingreso del día sale de
  `buildMovementRows` + `incomeFromRows`, la misma definición que Caja › Movimientos. No volver a sumar ventas u
  órdenes por su cuenta en el tablero.
- Caja: el anticipo en caja se reconoce por el id `<orden>__deposit` (`isDepositCashTx`, `isDepositRefundCashTx`,
  `summarizeDepositCash` en `finance-reports.ts`); se muestra aparte y nunca suma otra vez.
- Cifras de dinero en pantalla: `src/components/finance/figures.tsx` (`StatCard`, `SignedAmount`, `NetAmount`); el
  signo va escrito, no solo el color. Tablero y Caja sin colores sueltos ni `dark:` (`finance-ui-tokens.test.ts`).

## Estado del ship

- **Commit:** pendiente (coordinador). Archivos: ver el reporte del corte.
- **Gates:** typecheck root y functions, 912 pruebas (56 archivos), lint root y functions, build de functions: verdes.
- **Ship:** **PENDIENTE** (runbook del Corte 20). Sin orden especial: solo front; no toca reglas, índices ni datos.
