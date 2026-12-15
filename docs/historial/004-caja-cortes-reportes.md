# 004 · CAJA, CORTES, REPORTES Y CRON DE ESTADÍSTICAS (15-dic-2026)

**Estado:** construido y verde en el carril B (`plan/2026-12-15-durango-carroceria/B`). **PENDIENTE commit** (lo hace
el coordinador) y **PENDIENTE ship** (runbook del Corte 20; la línea base no se shipea sola). No escribió nada en
producción. Corte 4 de `docs/planes/2026-12-15-durango-carroceria.md`, riesgo alto (dinero).

## Lo que pidió el dueño

Del plan, verbatim: «que cada peso cuente una sola vez y que nada de dinero se borre sin contra-asiento». Alcance:
`src/app/(app)/administracion/**` («Eliminar» despacha según el tipo, con permiso, contra-asiento y `logAudit`);
`cash.service` (`addManualTransaction`, `postReversal`, renombrar a `LEGACY_FLEET_TX_TYPES`, borrar
`onFleetCashEntriesUpdate`); gastos fijos sobre `fixedMonthlyExpenses`; `src/lib/finance-metrics.ts` y
`src/lib/date-mx.ts` nuevos; `money.ts` (`splitIva`, `round2`); `money-helpers` sin MSI de 9 a 24 (D25);
`export.service` y gráficas; `functions/src/dashboard.ts`. Regresiones heredadas: FIN-08+03, FIN-09, FIN-V02.

Criterios de aceptación: un servicio cobrado en efectivo + tarjeta cuenta una sola vez en Corte, Movimientos y
Resumen (test con el seed); el corte no cierra con error ni con caché vacía; el id del día sale en hora de CDMX (test a
las 23:30); CSV seguro; `typecheck:functions` en verde. D25: reversas siempre contra-asiento, nunca se borran
movimientos; utilidad neta de IVA y con rótulo; se borran las constantes MSI de 9 a 24.

## Lo construido

### Una sola definición del dinero
- `src/lib/money.ts`: `round2` (con EPSILON; 0 si no es finito) y `splitIva(bruto) → {net, iva}` (IVA fijo 16 %).
- `src/lib/finance-metrics.ts` (puro, solo importa `./money`): tasas `CARD_RATE` 4.06 %, `CARD_MSI_3_RATE`,
  `CARD_MSI_6_RATE`; `commissionRate`, `paymentsCommission` (redondea por pago y luego suma), `moneyChannel`;
  `serviceMetrics`/`saleMetrics` → `{revenue, revenueNet, iva, cost, commission, profit}` con `profit` **sin IVA**
  (D25); costo congelado primero (`unitCost`/`unitPrice` del insumo, `totalCost`/`unitCost` de la venta) y el
  inventario actual solo de respaldo; `isDeliveredService`, `isCountedSale`, `isCountedPurchase`, `purchaseAmounts`;
  `monthlyEquivalent` (quincenal ×2, semanal ×52/12, inactivo 0) y `monthlyPayroll(users, finDelPeriodo)` (excluye
  archivados y a quien entra después); `LEGACY_FLEET_TX_TYPES`; `classifyCashTx` con orígenes `service`, `sale`,
  `purchase`, `supplier_payment`, `customer_payment`, `card_fee`, `manual`, `legacy_fleet`.
- Copias byte a byte en `functions/src/shared/money.ts` y `functions/src/shared/finance-metrics.ts`;
  `tests/unit/functions-shared.test.ts` falla si se desvían.
- `src/lib/money-helpers.ts` queda como fachada: sin import de `inventoryService` (BILL-22), sin MSI 9–24 (D25),
  `calcEffectiveProfit`/`calculateSaleProfit` `@deprecated` (ganancia bruta con IVA; los usa Servicios, Corte 6).
- `src/lib/date-mx.ts`: llaves de día/mes en CDMX (`mxDayKey`, `mxMonthKey`, `mxYesterdayKey`, `shiftDayKey`,
  `shiftMonthKey`), rangos con final exclusivo (`mxDayRange`, `mxDayKeysRange`, `mxMonthRange`, `isInRange`),
  `parseAnyDate` (un `yyyy-MM-dd` suelto = medianoche de CDMX), `formatMx`, `formatDayKey`, `monthOptions`,
  `dayKeyFromPickerDate`/`pickerDateFromDayKey`.
- `src/lib/finance-reports.ts`: `summarizeCashDay` (corte por método), `cutDrift`, `buildMovementRows`,
  `movementTotals`, `summarizeMonth`. `src/lib/finance-reversal.ts`: `buildReversalData`, `reversalDocId`
  (`<id>__rev`), `CashError`.
- `src/lib/csv.ts` (`sanitizeCsvCell`, `buildCsv`) y `export.service` con nombre de archivo por `mxDayKey`.

### Servicios
- `cash.service.ts` reescrito: `addManualTransaction` (valida, `round2`, `origin:'manual'`, actor de AuthContext,
  `logAudit`) y `postReversal` (transacción; id determinista; rechaza `NOT_FOUND`/`ALREADY_REVERSED`; `logAudit`).
  Borrados sin llamadores: `onFleetCashEntriesUpdate`, `deleteCashTransaction`, `onCashTransactionsUpdate`,
  `addCashTransaction`.
- `finance.service.ts` (nuevo, fuera del barrel): `onRange` (órdenes por `deliveryDateTime`, ventas por `saleDate`,
  compras por `invoiceDate`, caja por `date`), `closeDailyCut` (relee del servidor con `getDocsFromServer` y escribe en
  `runTransaction`; rechaza días futuros y duplicados; un corte reabierto se vuelve a cerrar y el cierre anterior va a
  `history`), `reopenDailyCut` (solo Superadmin, motivo obligatorio, `logAudit`), `onDailyCutsInMonth` (por rango del
  mes, FIN-V02), gastos fijos sobre `fixedMonthlyExpenses` (solo Superadmin, `logAudit`).
- `range-query.ts`: dos consultas por colección (texto ISO con un día de margen y `Timestamp`), unidas por id y
  filtradas exacto en CDMX; `includeMetadataChanges` para saber si el dato es de caché o del servidor.

### Administración
- `page.tsx`: cada pestaña carga lo suyo (se borró `hooks/use-admin-data.ts`, 8 listeners con `limit`); subtítulo
  FIN-32.
- Corte: navegación por día de CDMX, «Ayer» de verdad (FIN-15), «Cerrar corte» solo con datos confirmados por el
  servidor (FIN-09), aviso de diferencia si entró algo después del cierre, «Reabrir» solo Superadmin.
- Movimientos: rango por días de CDMX; KPI y totales solo con lo que cuenta; los cobros y pagos ligados se ven con la
  casilla «Ver cobros y pagos ligados (no suman)»; búsqueda por concepto (FIN-13); columna y KPI «Utilidad (sin
  IVA)». «Eliminar» ya no existe: el menú despacha con `lib/movement-actions.ts` (orden → `cancelService`, venta →
  `cancelSale`, compra → `deletePurchase`, movimiento manual → `postReversal`), con `ReasonDialog` y permisos.
- Resumen: líneas con IVA trasladado, ingresos sin IVA, comisiones, nómina, gastos fijos y utilidad neta sin IVA;
  aviso de nómina contada dos veces (gasto fijo de nómina o salida de caja «Pago de nómina» además de sueldos).
- Gastos fijos: el diálogo solo se cierra si guardó (FIN-14); escritura solo Superadmin en UI y servicio.
- Diálogo manual: `cashService.addManualTransaction` con el actor de `useAuthContext` y permiso en el handler (FIN-23).
- Historial de cortes (`cortes/page.tsx`): por mes, reabiertos marcados y fuera de los totales, imports muertos fuera.
- Tablero: el KPI «Utilidad estimada (sin IVA)» usa `serviceMetrics`/`saleMetrics`; `DashboardCharts` con rótulos sin
  IVA y «últimos 3 meses» (FIN-29).
- POS (`nueva-venta/components/pos-form.tsx`): el selector de pago ya no ofrece 9/12/18/24 MSI (ver Decisiones).

### Cron `functions/src/dashboard.ts`
Lee `fixedMonthlyExpenses` (SEC-04, FIN-06) con `monthlyEquivalent`; nómina con `monthlyPayroll`; meses calculados
desde la llave del mes en CDMX (FIN-12); órdenes por `deliveryDateTime` y ventas por `saleDate` con las dos consultas;
`yyyy-MM-dd` suelto = día de CDMX; campos `ingresos`, `ivaTrasladado`, `costoInsumos`, `comisiones`, `gananciaBruta`
(sin IVA), `gastosFijos`, `utilidadNeta`. Conserva el `onSchedule`, la callable con verificación de Superadmin y
`system/dashboard_stats`.

### Seed y medición
- `scripts/dev/seed-emulador.ts`: orden `emu-svc-entregado-mixto` (EMU-0006) cobrada 580 efectivo + 580 tarjeta con
  sus 3 movimientos de caja.
- `scripts/medir-finanzas.ts`: SOLO LECTURA, conteos y metadatos (sin nombres, montos individuales ni ids). Probado
  contra el emulador del carril.
- `scripts/rellenar-fecha-entrega.ts` (ronda 2): relleno de `deliveryDateTime` en órdenes «Entregado» sin él. DRY-RUN
  por defecto; ver «Ronda 2».

## Hallazgos del corte

| Id | Qué se hizo |
|---|---|
| FIN-01, SEC-09, POS-V01 | «Eliminar» crudo fuera; despacho por tipo con permiso, motivo y bitácora. POS-V01 **reproducido** leyendo el código previo (`deleteDoc` en `detalles-reporte-content.tsx:414`). |
| FIN-02, FIN-03, FIN-08 | Resumen y Movimientos desde los documentos; los cobros ligados no suman; corte por método. |
| FIN-06, SEC-04 | Cron lee `fixedMonthlyExpenses` con frecuencia e `isActive`. |
| FIN-07 | Gates en UI y handler de Administración. El gate del tablero queda para el Corte 13; las reglas, para el 15. |
| FIN-09, SEC-20 | `LiveMeta` por suscripción, `DataStatus` con error visible; cierre solo con datos del servidor. |
| FIN-10 | Consultas por rango por pestaña, sin `limit`. |
| FIN-11, FIN-12, FIN-15 | Todo en CDMX con `date-mx` (cliente) y `formatInTimeZone` (cron). |
| FIN-13 | `cashTxText` (concept → note → notes → description) en corte, movimientos y búsqueda. |
| FIN-14 | El diálogo de gasto fijo se cierra solo si guardó. |
| FIN-16 | Días futuros rechazados, reapertura auditada, aviso de diferencia, `closedBy` del AuthContext. |
| FIN-17, BILL-21 | Una definición de utilidad sin IVA para tablero, cron y Movimientos. |
| FIN-23, SEC-19 | Escrituras de caja y gastos fijos por servicio con `logAudit`. |
| FIN-26 | `monthlyEquivalent`, `parseAnyDate`, `monthOptions` únicos. **Sin hacer:** congelar nómina y gastos por mes en `monthlyBalances`. |
| FIN-27 | CSV: fórmulas neutralizadas, negativos numéricos intactos, nombre en CDMX. |
| FIN-29, FIN-32 | Imports muertos y textos. |
| FIN-30 | Constantes MSI 9–24 borradas (D25) y fuera del selector del POS. |
| FIN-V02 | **Reproducido** leyendo el código previo (`use-admin-data.ts:147`, `limit(120)` con selector de 12 meses). Arreglado con rango por mes. |
| FLOT-05, FLOT-06, FLOT-40 | `onFleetCashEntriesUpdate` borrada; filtro renombrado a `LEGACY_FLEET_TX_TYPES`; comentarios sin «flotilla». |
| BILL-22 | Import de `inventoryService` fuera de `money-helpers`. |

## Verificación

**Gates (finales, tras la ronda 2):** `npm run typecheck` 0 errores · `npm run typecheck:functions` 0 · `npm test`
14 archivos / 210 tests (con `TZ=UTC`) · `npm run lint` 0 errores, 225 advertencias (línea base 262) ·
`npm --prefix functions run lint` 0 · `npm --prefix functions run build` 0. Primera ronda: 12 archivos / 191 tests.

**Grep-gates** (todos dieron 0, salvo G12 que da «idénticas»), con `A='src/app/(app)/administracion'`:
- G1 `grep -rn 'deleteDoc' "$A"` → 0
- G2 `grep -rnE 'onFleetCashEntriesUpdate|FLOTILLA_TYPES|MSI_(9|12|18|24)' src/lib functions/src` → 0
- G3 `grep -rnE "collection\('fixedExpenses'\)" functions/src src` → 0
- G4 `grep -rn 'localStorage' "$A"` → 0
- G5 `grep -rnE '\b(collection|doc|addDoc|updateDoc|setDoc|deleteDoc)\(' "$A"` → 0
- G6 `grep -rn 'as any' "$A"` → 0
- G7 `grep -rnE "from ['\"]date-fns['\"]" "$A"` → 0
- G8 `grep -rni 'flotilla' "$A"` → 0
- G9 `grep -c 'inventoryService' src/lib/money-helpers.ts` → 0
- G10 `grep -rn 'use-admin-data\|useAdminData' src` → 0
- G11 `grep -rnE 'deleteCashTransaction|onCashTransactionsUpdate|addCashTransaction\b' src` → 0
- G12 `cmp src/lib/finance-metrics.ts functions/src/shared/finance-metrics.ts && cmp src/lib/money.ts functions/src/shared/money.ts` → idénticas
- G13 (ronda 2) `grep -n 'as any'` en `service-delivery-date.ts`, `rellenar-fecha-entrega.ts`, los dos esquemas de pago y
  sus tests → 0; `status-controls-card.tsx` conserva los 3 de la línea base
- G15 (ronda 2) `grep -c 'Object.assign(serviceData, deliveryDatePatch(serviceData))' src/lib/services/service.service.ts` → 1

**Tests y mutaciones.** `finance-reports` (27), `finance-metrics` (86), `date-mx` (47), `finance-reversal` (15),
`csv`, `functions-shared` y `money-helpers`. El fixture de reportes replica el seed del día; esperado a mano: Corte
4890 / 250.28 (efectivo 2060/150, tarjeta 2470/100.28, transferencia 360, 9 movimientos); Resumen servicios 2320,
ventas 2570, IVA 674.48, comisiones 100.28. 16 mutaciones (12 sobre los módulos de dinero, 3 sobre cron/CSV y 1 sobre
el aviso de nómina), todas detectadas y restauradas desde copia en `/tmp`, nunca con git.

**Punta a punta en los emuladores del carril** (`demo-ranoro-c3`, Next en 3003, `superadmin@ranoro.test`):
- Corte: 4890.00 / 250.28 / neto 4639.72; la orden mixta aparece 580 efectivo + 580 tarjeta. Cerrado.
- Movimientos: 4890.00 / 250.28; EMU-0006 una sola vez (1160); 6 cobros ligados ocultos. Utilidad 1620.23 = la del
  tablero (mismo número en las dos pantallas).
- Resumen: servicios 2320 (2 órdenes), ventas 2570, IVA 674.48.
- Ingreso manual 100.50 → corte avisa «+2 movimientos, neto $0.00» tras revertirlo; reversa `<id>__rev` con motivo;
  original marcado «Revertido»; Movimientos vuelve a 4890; Resumen con ingresos manuales 0.
- Reabrir (Superadmin, motivo) → volver a cerrar: el doc queda `status:'closed'`, 4990.50 / 350.78 / 11 y
  `history[0]` con el cierre de 4890 / 9 y el motivo. Bitácora: Registrar caja, Cancelar caja (reversa), Registrar
  corte ×2, Editar corte (reapertura).
- Gasto fijo semanal de 1000 → 4333.33 al mes; con categoría Nómina dispara el aviso de nómina en el Resumen.
- Asesor (el seed le da `finances:view`): ve los reportes, sin botones de registro, sin acciones de reversa, gastos
  fijos en solo lectura.
- «Cancelar venta» desde Movimientos → venta Cancelado con motivo y bitácora; sale de los totales (4570).
- `scripts/medir-finanzas.ts` contra el emulador: corre y solo cuenta.

**Verificador independiente (Opus)**: los 5 criterios CUMPLEN. Hallazgos atendidos en el corte: (1) ALTA — el POS
seguía ofreciendo 9–24 MSI y sin tasa esas ventas iban sin comisión → selector del POS filtrado; (2) aviso de nómina
ampliado a salidas de caja de nómina (neteando reversas); (3) rótulo «Compras / insumos» corregido (nadie captura
`taxes`); (4) cron: `yyyy-MM-dd` suelto en CDMX y un día de margen en la consulta de texto; (5) permiso
`finances:view` también en el handler del cierre.

## Ronda 2: hallazgos del coordinador (15-dic-2026)

El verificador del coordinador confirmó los 5 criterios y pidió seis arreglos antes de integrar:

1. **(Media) El test de las 23:30 dependía de la zona de la máquina.** `vitest.config.ts` fija `process.env.TZ='UTC'`
   (antes de crear los workers) y `test.env.TZ`; test-guarda en `date-mx.test.ts` («la suite corre fuera de la zona de
   México»). Mutación (copia en `/tmp/c4r2`): `mxDayKey` con `getFullYear/getMonth/getDate` locales → **5 fallos** con
   la config nueva (23:30, 23:59:59, fin de año, verano y «ayer»); con la config vieja en esta máquina (CST) el mismo
   mutante pasaba los 6 casos de la llave y solo lo veía el test-guarda. Restaurado con `cmp`.
2. **(Media, regresión de dinero de este corte) Órdenes Entregado sin `deliveryDateTime` fuera de los reportes.**
   - Regla única `deliveryDatePatch` en `src/lib/service-delivery-date.ts` (sin imports para que el script la cargue
     con node): si la orden queda Entregado y el campo **falta** (ausente, `null` o vacío), toma `completedAt` →
     `closedAt` → el último pago → `serviceDate` → `receptionDateTime` → `createdAt`, y `now` solo si no trae ninguna.
     El centinela serializado de `serverTimestamp` no cuenta como fecha. Un valor presente que no sabe leer **no se
     pisa** (ver «Verificador de la ronda 2»).
   - Se aplica en `denormalizeService` (`service.service.ts`), por donde pasan `saveService`, `updateService` y
     `saveMigratedServices`. `completeService` ya la ponía.
   - `status-controls-card.tsx`: elegir «Entregado» pone `deliveryDateTime` en el formulario (igual que «En Taller» pone
     la recepción). No se quitó la opción: las órdenes de $0 (garantía) solo se entregan por ahí, porque «Entregar y
     Cobrar» exige total > 0.
   - Histórico: `scripts/rellenar-fecha-entrega.ts`, DRY-RUN por defecto, `--aplicar`, `--limit N`,
     `--revertir <informe> [--aplicar]`. Proyecto de `.firebaserc` impreso en la primera línea; precondición
     `lastUpdateTime` por orden (si la cobraron entre la lectura y la escritura, no se pisa); marca
     `deliveryDateBackfill {source, value, at, byUid:'claudio', byName:'Cambios de Claudio'}` más
     `updatedByUid/Name`; un `auditLogs` por corrida aplicada; informe JSON con ids, fecha y fuente (sin datos
     personales) en `~/ranoro-informes/` o `RANORO_INFORMES_DIR`, fuera del repo. Una orden sin ninguna fecha, o con
     un valor presente ilegible, se reporta y no se toca. `--limit 0` se rechaza.
   - Probado en el emulador del carril con 6 órdenes sintéticas (campo ausente, `null`, vacío, sin fechas, con
     Timestamp y una En Taller). Dry-run: 4 sin fecha (3 con candidata, 1 sin ninguna), nada escrito. `--aplicar
     --limit 1` escribió 1. `--aplicar` escribió 2. La segunda corrida escribió 0 (idempotente). `--revertir` respetó
     una orden cambiada después y revirtió solo la otra. Las órdenes En Taller y la que no tenía fechas no se tocaron.
   - En el navegador (`superadmin`): EMU-0003 En Taller → «Entregado» en el select + pago → Guardar dejó
     `deliveryDateTime` en la orden y en `publicServices`, y la orden apareció en Movimientos del día. La orden
     rellenada por el script también apareció.
   - **Para el Corte 6 / la integración con el carril A:** la reescritura de `saveService` del Corte 3 (lista blanca
     de `src/lib/service-record.ts`) **no escribe `deliveryDateTime`**. `INTENT_FIELDS` lleva `status`,
     `appointmentDateTime` y `receptionDateTime`, y de lo que devuelve `denormalizeService` solo persiste
     `DERIVED_FIELDS`. Tras integrar A, la fecha que pone el select se descarta y una orden puede volver a quedar
     Entregado sin fecha. El Corte 6 (estados finales) debe cerrarlo de una de dos formas: `deliveryDateTime` en
     `INTENT_FIELDS`, o `deliveryDatePatch` sobre lo que escribe `saveService`. El mismo corte también debe cerrar que
     el select marque Entregado sin `completeService`: queda sin movimientos de caja (comportamiento previo).
3. **(Baja, dinero) 9–24 MSI históricos con comisión 0.** `docCommission`: si algún pago es con tarjeta a un plazo sin
   tasa y el documento guardó `cardCommission > 0`, se usa la guardada (ejemplo del verificador del coordinador:
   228.75), nunca por debajo de lo que cuestan los pagos con tasa vigente (`Math.max`). Sin pagos sin tasa se sigue
   recalculando por pago. Test nuevo; mutaciones (quitar la regla, quitar el `Math.max`) detectadas; copia de functions
   idéntica.
4. **(Baja) CSV con CR al inicio.** Casos `\r=1+1` y `\rx` en `csv.test.ts`; mutación (quitar `\r` de
   `FORMULA_START`) detectada.
5. **(Baja) Anular compra dejaba dos registros en `auditLogs`.** `deletePurchase(id, user, reason?)` deja el único
   registro, con «Motivo: …». `movement-actions.ts` ya no registra el suyo para compras. En el navegador: anular
   FX-001 con motivo → 1 registro en `auditLogs` con el motivo.
6. **Acta.** (a) y (b) en «Pendientes para otros cortes» y «Estado del ship». (c) Cerrado aquí sin tocar `src/types`:
   `isOfferedPaymentMethod` en `finance-metrics` y su `refine` en `pos-form-schema.ts` y
   `payment-details-form-schema.ts`. Probado con `tests/unit/payment-schemas.test.ts` y una mutación (quitar el
   `refine` del cobro de órdenes da 4 fallos).

### Verificador de la ronda 2 (Opus, independiente, solo lectura)
- Puntos 1, 3, 4 y 5: **CONFIRMADOS** con mutaciones propias. En el 1, el mutante hace fallar también el caso de 23:30
  de `finance-reports.test.ts`.
- Punto 2 en el árbol de B: **CONFIRMADO**. Inventario de escritores de `serviceRecords` por grep: `saveService`,
  `updateService` y `saveMigratedServices` pasan por la regla; `completeService` pone la fecha; `cancelService`, el
  portal `/s`, facturación y Mantenimiento no ponen Entregado; `functions/src` no escribe órdenes.
  - **Riesgo que trajo la primera versión, ya corregido:** si una orden Entregado guardó la fecha como Timestamp,
    `normalizeDates` (`servicios/[id]/page.tsx`) la vuelve `Invalid Date`. La regla la tomaba como faltante y la
    pisaba con `serviceDate`; la orden se movía de día en los reportes. Antes ese guardado tronaba con
    `RangeError` sin escribir. Ahora la regla solo rellena lo que falta, así que se vuelve al error previo, sin pisar
    nada (test «no pisa un valor presente…» y mutación detectada). Leer bien ese Timestamp en `normalizeDates` le toca
    al Corte 3/6 (archivo del carril A).
  - **Hueco de tests:** quitar la línea del parche en `denormalizeService` no rompe ningún test (la función no se
    exporta y habla con Firestore). Se cierra con el grep-gate G15.
- **Punto 2 al integrar el carril A: REFUTADO. Bloquea la integración.** `diff3 -m` de `service.service.ts` (B, base,
  A) sale limpio y sin marcas, así que nada avisa. Con las funciones de A y la regla de B, elegir «Entregado» y guardar
  deja `serviceRecords` Entregado **sin** `deliveryDateTime`. La fecha inferida (la `serviceDate`, no la hora de
  entrega) solo llega a `publicServices` y `vehicles`. Arreglo mínimo, en el commit de integración o en el Corte 6:
  1. En `src/lib/service-record.ts` de A, proyectar `deliveryDateTime` como campo de intención (viaja con `status` en
     el guardado explícito, convertido con `toIso`).
  2. En el `saveService` de A, si `enriched.status === 'Entregado'`, la orden remota no trae fecha y `docWrite` tampoco,
     escribir `docWrite.deliveryDateTime = enriched.deliveryDateTime`.
  3. Test a nivel de plan de guardado.

  Ponerla solo en `DERIVED_FIELDS` no basta: guardaría la fecha de recepción.
- Script: **CONFIRMADO** por lectura y `node --check`, sin ejecutarlo. Banderas, idempotencia, precondición `updateTime`
  (el SDK lo trae también en `.select()`), marca, reversa, autor e informe fuera del repo.
  - `--limit 0` ya se rechaza.
  - La reversa deja `updatedByUid/Name` en claudio (aceptado: fue un cambio de claudio).
  - No toca `publicServices` (solo informativo).
- Anotado y no hecho:
  - `deliveryDateTime` presente como número, mapa `{seconds}` o texto no ISO: `range-query` tampoco lo encuentra y ni
    la regla ni el script lo rescatan. Lo mide `medir-finanzas` («tipo de deliveryDateTime»). Si sale > 0, se extiende
    el script con su propia reversa.
  - El botón de Mantenimiento `executeFixChronology` (`config-mantenimiento-content.tsx`) usa el primer pago y otra
    cadena: debe retirarse a favor del script (D28, cortes 13/18).
  - Elegir «Entregado» en el select activa el autoguardado. Si guarda antes de «Entregar y Cobrar», `completeService`
    sale sin hacer nada: no hay pagos ni caja (anterior a este corte; Corte 6).
  - Con el relleno, toda orden Entregado cuenta como ingreso aunque no tenga pagos. Es el comportamiento previo a este
    corte (el respaldo con `completedAt`/`createdAt`); el dueño ve el tamaño en «Entregado con pagos» de
    `medir-finanzas` antes de `--aplicar`.

## Decisiones tomadas (defaults técnicos reversibles)

- **Una definición, copiada a functions** con test de deriva, en lugar de un paquete compartido.
- **Movimientos y Resumen se calculan desde los documentos** (órdenes entregadas por `deliveryDateTime`, ventas no
  canceladas por `saleDate`, compras no canceladas por `invoiceDate`). De la caja solo suman comisiones y manuales; los
  cobros/pagos ligados son detalle. Las reversas restan de la línea original.
- **El corte del día es de caja por método** e incluye todo lo de caja salvo la flotilla histórica. Una reversa se ve
  como salida en el corte (el cajón vio entrar y salir el dinero).
- **Utilidad sin IVA (D25):** se quita el IVA trasladado a órdenes y ventas; costos como se registraron; comisiones
  completas; los ingresos manuales no llevan IVA.
- **Dos vistas de costo, rotuladas:** Movimientos y tablero restan el costo de insumos de cada documento; el Resumen
  del mes resta las compras del mes (no ambos, para no contar dos veces el mismo inventario).
- **Semanal = 52/12** (antes 4.33). **Nómina por `hireDate`**, sueldos vigentes hoy; no se congelan meses.
- **Contra-asiento con id determinista `<id>__rev`;** el original no se toca.
- **Permisos sin ids nuevos:** cerrar corte `finances:view`; reabrir rol Superadministrador; gastos fijos
  Superadministrador (igual que las reglas); movimientos manuales `finances:manage_manual_entries`; reversas y
  cancelaciones `finances:delete_entries` + el permiso del dominio (`services:delete`, `pos:delete_sale`,
  `purchases:delete`).
- **MSI 9–24:** D25 borra las constantes y el dueño ya había restringido a 3 y 6 MSI (commit `6070fc842`); la línea base
  los volvió a meter en `PAYMENT_METHODS`. Sin tocar `src/types` (corte dueño): `isOfferedPaymentMethod`
  (`finance-metrics`) filtra el selector del POS y, desde la ronda 2, `pos-form-schema.ts` y
  `payment-details-form-schema.ts` los rechazan con «Ese plazo ya no se ofrece: solo 3 y 6 MSI.». Las ventas y órdenes
  viejas a esos plazos toman la `cardCommission` que guardaron al cobrar (ronda 2); sin ella, comisión 0.
- **`finance.service` fuera del barrel** para no chocar con otros carriles.
- **`dev:emu` con Turbopack no arranca** en esta línea base: Tailwind escanea
  `docs/planes/2026-12-15-durango-carroceria.hallazgos.md`, genera la utilidad `print-format-receipt` y el `@page`
  anidado rompe el parser de CSS. Se probó con `NEXT_PUBLIC_USE_EMULATORS=1 npx next dev --webpack -p 3003` (mismo
  `.env.development.local`). `globals.css` es del carril C (Corte 5).

## Bloqueado: medición en producción

El modo auto denegó correr `node scripts/medir-finanzas.ts` contra `ranoro-jm8l0` y la lectura por MCP de Firestore
(«requires approval»). No se reintentó. El diseño cubre los dos tipos de fecha y un día de margen sin medir. Lo corre
el dueño (solo lectura, sin `--aplicar`). Responde: órdenes entregadas sin `deliveryDateTime` (salen de los reportes),
ventas/órdenes con MSI 9–24, `fixedExpenses` (colección muerta) antes de quitar su regla, compras con `taxes`,
movimientos `InitialBalance` históricos (hoy cuentan como manuales), salidas ligadas que no son comisión y formato del
id de `dailyCuts`.

## Pendientes para otros cortes

- **OJO, dinero (bloquea el ship):** en `src/app/(app)/administracion/lib/movement-actions.ts`, «Cancelar orden»
  (`serviceService.cancelService`), «Cancelar venta» (`saleService.cancelSale`) y «Anular compra»
  (`purchaseService.deletePurchase`) **siguen borrando sus movimientos de caja con `batch.delete`**: este corte solo
  cambió el «Eliminar» crudo por el despacho con permiso, motivo y bitácora, y las reversas de movimientos manuales
  (`postReversal`). Los borrados se van con el **Corte 6** (`cancelService`) y el **Corte 10** (`cancelSale` y
  `deletePurchase`). **El ship no puede salir antes de esos dos cortes**: D25 («nunca se borran movimientos») no se
  cumple hasta entonces.
- **Corte 6:** `cancelService` con `buildReversalData`/`reversalDocId`/`origin` (hoy borra caja); si empieza a
  auditar, quitar el `logAudit` de `cancel-service` en `movement-actions.ts` (hoy es el único de esa ruta); las listas
  de Servicios (`history-list`, `service-list-card`, `daily-earnings`, `history-summary`) deben pasar a
  `serviceMetrics().profit` con rótulo. Estados finales y fecha de entrega: ver «Ronda 2 › 2».
- **Corte 10:** `cancelSale` y `deletePurchase` con contra-asiento (hoy borran caja; anular compra borra físico sin
  exigir Superadmin; `deletePurchase` ya recibe el motivo y deja el único registro de auditoría); pago a proveedor con
  `origin:'supplier_payment'`; abonos con `customer_payment`; compras con tarjeta sin caja; capturar `taxes` de la
  compra si se quiere costo sin IVA.
- **Corte 7/9/18 (dueños de `src/types`):** declarar en `CashDrawerTransaction` `concept`, `notes`, `relatedType`,
  `relatedId`, `paymentMethod`, `origin`, `reversalOf`, `reason`; quitar 9–24 MSI de `PaymentMethod`/`PAYMENT_METHODS`
  (y entonces `isOfferedPaymentMethod` en el selector del POS y en los `refine` de `pos-form-schema.ts` y
  `payment-details-form-schema.ts` sobra; la lectura de lo histórico debe seguir aceptando esos textos).
- **Corte 13:** FIN-07 en el tablero.
- **Corte 15 (reglas):** `cashDrawerTransactions` create staff, update/delete solo Superadmin; `dailyCuts` create con
  `closedBy == auth.uid`, update Superadmin o `status == 'reopened'`, delete Superadmin; quitar la regla de
  `fixedExpenses` tras medirla; si los sueldos van a `private/hr`, ajustar `useUsers`/`monthlyPayroll` y el cron.
- **Corte 17:** rediseño de caja sobre esta lógica (no cambiarla).
- **Corte 18:** borrar los `@deprecated` de `money-helpers` y los imports sin uso de `cashService` en `sale.service` y
  `rental.service`.

## Para AGENTS.md

- Dinero: la única definición de ingreso, IVA, costo, comisión y utilidad está en `src/lib/finance-metrics.ts`;
  `functions/src/shared/` lleva copia exacta (`tests/unit/functions-shared.test.ts`). Se edita en `src/lib` y se copia.
- La utilidad que se muestra es **sin IVA** y con rótulo «(sin IVA)» (D25).
- Caja: nunca se borra un movimiento; se revierte con `cashService.postReversal` (id `<id>__rev`). Los escritores
  nuevos guardan `origin` (`classifyCashTx` lo infiere para datos viejos).
- Fechas de reportes y cortes: `src/lib/date-mx.ts` (llaves `yyyy-MM-dd` de CDMX, rangos con final exclusivo); nada de
  `startOfDay`/`format` de date-fns en zona del navegador.
- Cortes: `financeService.closeDailyCut` relee del servidor; reabrir solo Superadmin y queda en `history`.
- Una orden «Entregado» siempre lleva `deliveryDateTime` (caja, reportes y cron consultan por ese campo):
  `deliveryDatePatch` de `src/lib/service-delivery-date.ts` en todo escritor de órdenes.
- Vitest corre en `TZ=UTC` (`vitest.config.ts`): un test de fechas que solo pasa en la zona de México está mal.
- `dev:emu` con Turbopack falla mientras Tailwind escanee `docs/` (ver acta); usar `--webpack` o excluir `docs/` del
  escaneo en `globals.css` (carril C).

## Estado del ship

- **Commit:** ninguno (lo hace el coordinador tras verificar).
- **Ship:** PENDIENTE; va con el runbook del Corte 20 y **no antes de los cortes 6 y 10** (ver «OJO, dinero» arriba).
  Orden: el front (App Hosting) y `functions` juntos; las reglas más duras del Corte 15 después del código que ya
  escribe `origin` y contra-asientos.
- **Después del ship, correr `forceGenerateDashboardStats`** (callable de Superadmin, o esperar al cron):
  `system/dashboard_stats` guarda la cifra que calculó el cron viejo, con IVA, y el tablero nuevo la muestra bajo el
  rótulo «(sin IVA)» hasta que se regenere.
- **Antes del ship (lo corre el dueño, en este orden):** `node scripts/medir-finanzas.ts` (solo lectura) y
  `node scripts/rellenar-fecha-entrega.ts` en DRY-RUN; revisar las muestras y el informe; luego `--aplicar`. Sin el
  relleno, las órdenes Entregado sin `deliveryDateTime` siguen fuera de Movimientos, Resumen y tablero.
- **Producción:** no se tocó. `medir-finanzas` y `rellenar-fecha-entrega` los corre el dueño.
