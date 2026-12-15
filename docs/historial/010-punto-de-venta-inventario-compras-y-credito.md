# 010 · PUNTO DE VENTA, INVENTARIO, COMPRAS Y CRÉDITO DE CLIENTES (15-dic-2026)

**Estado:** construido y verde en el carril B (`plan/2026-12-15-durango-carroceria/B`). **PENDIENTE commit** (lo hace
el coordinador) y **PENDIENTE ship** (runbook del Corte 20). No escribió nada en producción: allí solo midió, en solo
lectura y con agregados. Corte 10 de `docs/planes/2026-12-15-durango-carroceria.md`, riesgo alto (dinero). Decisiones
D19 y D25.

## Lo que pidió el dueño

Del plan, verbatim: «ventas, compras y stock correctos y reversibles, con el crédito de clientes funcionando».
Alcance: `src/app/(app)/punto-de-venta/**`, `sale.service`, `purchase.service` e `inventory.service`; «`cancelSale`
transaccional con contra-asiento; `unitCost` y `totalCost`; compras a crédito con `dueDate`; crédito de clientes
(D19): saldo por cliente, abonos que entran a caja y pendiente visible; ajuste de stock como delta; consultas por rango;
ticket POS de 80 mm; placeholders con lada 618. Arregla la regresión heredada POS-18.»

Cubre POS-01, POS-03 a 07, POS-09 a 16, POS-18 a 20, POS-22, POS-24 a 31, POS-V03 a V06; FIN-V03, FIN-V04, FIN-25;
SEC-13; BILL-19; SHARED-08, 09 y 19; BILL-04 (venta).

Criterios de aceptación: compra a crédito con vencimiento; una doble cancelación se rechaza y el stock se restaura una
sola vez; «Crédito pendiente» = Σ(total − pagado) con abonos; la utilidad histórica no cambia; ticket medido con
`print-layout-verify`.

D19: «Se mantiene: saldo por cliente (abonos y pendiente). Las ventas a crédito no se autofacturan.» D25: reversas
siempre con contra-asiento; el Asesor cancela con motivo; borrado físico solo Superadmin.

## Reproducción con el código previo (antes de arreglar)

Prueba temporal `tests/emulator/repro-c10.test.ts` contra el emulador del carril (8211, `demo-ranoro-c3`), borrada
después de reproducir:

| Hallazgo | Lo que hacía el código previo |
|---|---|
| POS-V04 | Una venta cobrada con «Crédito» quedaba `{"status":"Completado","creditFields":[],"cashDocs":0}`: sin cuenta por cobrar. |
| FIN-V03 / POS-04 | `cancelSale` **borraba** la caja (`cashBefore:1, cashAfter:0`); dos cancelaciones concurrentes regresaban el stock dos veces (10 en vez de 9). Ningún `.tsx` llamaba a `cancelSale` (grep). |
| POS-V05 | `registerPurchase` descartaba la nota (`hasNote:false`). |
| POS-V06 | «P. venta» vacío → `salePriceAfter:0`; en la UI `Number('')` = 0 (`register-purchase-dialog.tsx` ~218). |
| FIN-V04 / POS-03 | La cuenta por pagar se guardaba `status:'Pendiente'`, sin `amount`, `totalAmount` 44; el KPI `filter(status==='pending').reduce(amount)` daba `0`; `dueDate` era un Timestamp. `registerPayableAccountPayment` no tenía llamador en la UI. |
| POS-V03 | En el navegador (localhost:3003, superadmin): desde `?tab=inventario`, «Punto de Venta › Ventas» del menú cambiaba la URL a `?tab=ventas` pero seguía mostrando Inventario. |
| POS-V01 | Ya lo cubría el despacho del Corte 4 en Movimientos; ahora va a las reversas nuevas (`cancelSale`, `voidPurchase`). |

## Lo construido

### Módulos puros (`src/lib/pos/`, nuevos)
- `errors.ts`: `PosError(code, message)` con `NO_ACTOR`, `INVALID`, `NOT_FOUND`, `ITEM_NOT_FOUND`,
  `INSUFFICIENT_STOCK`, `PAYMENT_MISMATCH`, `CANCELLED`, `INVOICED`, `NOT_ALLOWED`, `OVERPAID`, `IN_USE`;
  `posErrorMessage(error, fallback)` también traduce `CashError` y `permission-denied`.
- `sale-math.ts`: `WALK_IN_CUSTOMER`, `POS_PAYMENT_METHODS` (solo los que se ofrecen), `CREDIT_PAYMENT_METHODS`,
  `needsPaymentFolio`, `saleLineTotal`, `saleTotals` (total, subtotal e IVA con `splitIva`), `settleSalePayments`
  (faltante o excedente que no cabe en el efectivo → `PAYMENT_MISMATCH`; el cambio sale solo del efectivo, de atrás
  hacia adelante), `saleCreditAmount`/`saleCreditPaid`/`saleCreditState` (lee `creditAmount` o, en ventas viejas,
  Σ pagos «Crédito»), `customerKey` (últimos 10 dígitos del teléfono o nombre normalizado) y
  `summarizeCustomerCredit`.
- `purchase-math.ts`: métodos de compra y de pago a proveedor, `payableState` (acepta el esquema viejo
  `amount`/`pending`/`overdue`/`partial`), `totalPayablePending`, `purchaseDateFromPicker` (día elegido en CDMX + la
  hora actual; un día futuro se rechaza) y `dueDateKeyFromPicker` (no antes del día de la compra).
- `inventory-math.ts`: `roundQty` (3 decimales), `itemStock`, `isArchivedItem`, `isOutOfStock`, `isLowStock`
  (umbral por defecto 5), `aggregateQuantities`.

### Servicios
- **`sale.service.ts`** (reescrito): `registerSale` en `runTransaction` e idempotente por `saleId` (un reintento
  devuelve `alreadyRegistered`); rechaza artículo inexistente o archivado y producto sin stock suficiente; congela
  `unitCost` por renglón, `totalCost` y `costBasis:'frozen'`; guarda `cashReceived`, `changeGiven`, teléfono
  normalizado y, si hay crédito, `creditAmount`, `creditPaid` 0, `creditPayments` [] y `creditStatus` 'Pendiente'
  (exige nombre del cliente); caja con ids fijos `<venta>__pay_i` (`origin` 'sale', nunca para «Crédito») y
  `<venta>__fee_i` ('card_fee'); movimiento de inventario 'sale'. `cancelSale` en transacción: ya cancelada →
  `alreadyCancelled`, salvo que sea la misma petición con la respuesta perdida (mismo autor y motivo, menos de 10
  minutos: `src/lib/pos/retry.ts`), que se reporta como éxito propio con los `cancellationReversals` guardados y se
  audita entonces; con CFDI vigente → `INVOICED`; otro día sin `allowPastDays` → `NOT_ALLOWED`; contra-asiento
  (`__rev`) de cada cobro, comisión y abono; regresa el stock descontado y registra lo que no pudo regresar.
  `registerCreditPayment`: llave `requestId` por intento (`newPaymentRequestId`; un reintento devuelve
  `alreadyRegistered`, no abona dos veces y audita el importe que quedó guardado, no el reenviado), folio obligatorio con tarjeta o transferencia, no pasa del pendiente
  (`OVERPAID`), caja `<venta>__abono_n` ('customer_payment') y `__abono_n_fee`; el abono guarda su folio. `cancelSale`
  tampoco cancela mientras el portal timbra (`invoicingLockAt` de menos de 5 minutos). Se quitaron `onSalesUpdate`,
  `updateSale` y `deleteSale`.
- **`purchase.service.ts`** (reescrito): `registerPurchase(input, actor)` idempotente con `purchaseId`; proveedor y
  artículos deben existir, no archivados ni servicios; suma stock, `costPrice` = costo de compra y `salePrice` solo si
  se capturó; guarda nota, IVA, `invoiceDate` del selector y `dueDate` como `yyyy-MM-dd`; a crédito crea la cuenta por
  pagar con el MISMO id de la compra y sube `debtAmount`; en efectivo, caja `<compra>__pay` ('purchase') fechada HOY
  aunque la factura sea de otro día (como el código previo); tarjeta y transferencia no tocan caja. `updatePurchaseMeta` (folio, nota y vencimiento). `voidPurchase`: estado Cancelado (nada
  se borra; el reintento propio se reconoce igual que en `cancelSale`, con `voidReversals`), contra-asiento de toda su caja incluidos los pagos al proveedor, resta el stock, cancela la cuenta y baja
  la deuda por lo pendiente; costo y precio no se regresan. `payPayable`: llave `requestId` por intento como el abono (y
  la misma bitácora en el reintento); no paga de más; caja `<compra>__pay_n` ('supplier_payment', `relatedType` 'PagoProveedor') solo en efectivo.
- **`inventory.service.ts`** (parte de inventario): `saveItem` al editar nunca escribe `stock`; `adjustStock` en
  transacción con movimiento 'adjustment' (anterior y nuevo); `setItemArchived` (se archiva, no se borra); listados
  filtran archivados; categorías con nombre único sin distinguir mayúsculas, renombrar arrastra a los artículos en
  lotes de 450 salvo que otra categoría conserve el nombre viejo, y una en uso no se borra salvo que sea un duplicado
  exacto; proveedores sin escribir `debtAmount` desde el formulario y sin borrar si tienen deuda. Se quitaron
  `deleteItem`, `updateInventoryStock`, `getSuppliesCostForItem`, los gastos fijos de `monthlyFixedExpenses` (FIN-25,
  SEC-13) y `getOilsCatalog`.

### Dinero compartido
- `finance-metrics.ts` (y su copia en `functions/src/shared/`): `saleCost` respeta `costBasis:'frozen'` aunque el
  costo sea 0 (POS-20).
- `money.ts` (y copia): `toNumber` sin el ternario de ramas iguales; `facturapi.ts` y `ServiceSheetContent.tsx`
  importan `IVA_RATE`/`splitIva` (BILL-19, SHARED-09). `facturapi.ts` manda la cantidad real del renglón (antes
  `max(1, cantidad)`: con el `unitPrice` que ahora guarda la venta, 0.5 × $100 se habría facturado como $100).
- Tolerancia de dinero: los pagos, el abono y el pago a proveedor comparan con medio centavo (antes 0.01: se aceptaba
  pagar $99.99 una venta de $100 o abonar $100.01 sobre $100). `grep -rnE "\b(0\.16|1\.16)\b" src` fuera de `money.ts` → vacío.

### Pantallas (`src/app/(app)/punto-de-venta/**`)
- `page.tsx`: pestañas por permiso; la activa sale de `?tab` validado contra las visibles (POS-V03, POS-31).
- `hooks/use-pos-data.ts`: `usePosCatalog`, `useSalesInRange`/`usePurchasesInRange` por llaves de día CDMX con
  ambos extremos incluidos (POS-05, POS-18), `useOpenPayables` y `useOpenCreditSales` con error visible.
- Nueva venta (`nueva-venta/page.tsx`, `pos-form.tsx`): buscador compartido, tope de stock en el carrito, balance
  «Falta / Cambio / Excede» igual que `settleSalePayments`, errores visibles, teléfono con placeholder `618 123 4567`,
  folio estable por intento y candado contra doble clic; el ticket es el que devuelve `registerSale`.
- Ventas (`sales-tab.tsx`): KPIs sin canceladas con `salesKpis(ventas, costos)` de `sale-math.ts`; el mapa id →
  `costPrice` (activos y archivados) lo arma `page.tsx` y es obligatorio, así que las 67 ventas viejas sin costo
  congelado se costean con el inventario de hoy, igual que en el tablero y en Movimientos. Utilidad sin IVA solo con
  `inventory:view_costs`; insignias de crédito, «Cancelar venta» con motivo (`pos:delete_sale`; otro día además `finances:delete_entries`).
- Crédito (`credit-tab.tsx`, `dialogs/credit-payment-dialog.tsx`, nuevos): saldo por cliente, ventas y abonos
  desplegables, «Registrar abono» con `pos:create_sale`. Menú lateral: «Crédito de clientes».
- Compras (`purchases-tab.tsx`, `register-purchase-dialog.tsx`; nuevos `payable-payment-dialog.tsx`,
  `purchase-detail-dialog.tsx`, `purchase-meta-dialog.tsx`): vencimiento obligatorio a crédito, cuentas por pagar con
  «Pagar», detalle, «Editar datos» solo metadatos, «Anular» con motivo.
- Inventario, categorías y proveedores (`inventory-tab.tsx`, `pos-kpis.tsx`, `item-dialog.tsx`, nuevo
  `stock-adjust-dialog.tsx`, `categories-tab.tsx`, `category-dialog.tsx`, `suppliers-tab.tsx`, `supplier-dialog.tsx`):
  ajuste de stock como conteo físico con diferencia, archivar, margen sin IVA, saldo por pagar y comprado en 12 meses.

### Fuera del módulo, mínimo
- `administracion/lib/movement-actions.ts`: cancelar venta y anular compra desde Movimientos van a `cancelSale` y
  `voidPurchase`; el abono enlaza a `/punto-de-venta?tab=credito`.
- `(public)/facturar/actions.ts`: una venta a crédito no se timbra en el portal (D19), ni al buscarla ni al crear.
- `ticket/components/TicketContent.tsx`: IVA con `splitIva`; «Recibido en efectivo / Cambio» y «A crédito / Abonado /
  Saldo pendiente»; los pagos usan el tamaño de letra configurado. `unified-preview-dialog.tsx`: contenedor de 302 px.
- `InventorySearchDialog.tsx`: usa el inventario que recibe o una sola lectura (SHARED-08), sin `console.log`.
- `date-picker-with-range.tsx`: rango con `startOfDay`/`endOfDay` y sin el estado `month` muerto (SHARED-19).
- `servicios/components/dialogs/service-purchase-dialog.tsx` (carril A): firma nueva de `registerPurchase`, métodos
  de compra, vencimiento a crédito, id de compra estable por apertura (un reintento no duplica) e imports muertos fuera.
- `scripts/dev/seed-emulador.ts`: el Asesor con `pos:delete_sale` (D25), proveedor, categorías, compra y venta a
  crédito sintéticas.

### Scripts (los corre el dueño)
- `scripts/medir-pos.ts`: solo lectura, sin argumentos, guarda de carril; agregados de ventas, compras, cuentas,
  proveedores, inventario, caja y roles (`pos:delete_sale`, `finances:delete_entries`, `inventory:edit`); además
  renglones de venta sin `inventoryItemId`, documentos sin `name` y cuántas cuentas por pagar o ventas a crédito
  abiertas hay frente al tope de 500 de la pantalla; informe en `~/ranoro-informes/`.
- `scripts/marcar-credito-pos.ts`: dry-run por defecto, `--aplicar`, `--limit N`, `--desde yyyy-MM-dd`,
  `--revertir <informe> [--aplicar]`; da `creditAmount`/`creditStatus` a ventas a crédito anteriores al corte con la
  marca `creditBackfill` (autor `claudio`/«Cambios de Claudio») y su `auditLogs`; precondición `lastUpdateTime`; la
  reversa no toca ventas con abonos.

## Medición en producción (solo lectura, D20)

`RANORO_CARRIL_A_PRODUCCION=1 node scripts/medir-pos.ts` desde el carril (informe con agregados en
`~/ranoro-informes/medir-pos-2026-12-15T15-51-46-545Z.json`) y un cruce de solo lectura de caja contra compras:

- **Ventas:** 67 (63 Completado, 4 Cancelado). Ninguna con costo congelado (todas se siguen costeando con el
  inventario de hoy; solo las nuevas congelan). **0 ventas a crédito**, viejas o nuevas, y 0 con crédito y CFDI.
- **Compras:** 416 (281 Tarjeta, 135 Efectivo), todas Completado, **ninguna a crédito**; 0 cuentas por pagar; 35
  proveedores sin deuda.
- **Inventario:** 114 artículos (4 servicios); **11 productos con stock negativo**, 44 en cero, 4 con
  `supplierId 'none'`, 1 sin precio de venta; 27 categorías con **4 nombres repetidos**.
- **Caja ligada al POS:** 55 de «Venta» y 281 de «Compra», todos sin `origin` (legacy). El cruce: 133 de compras en
  efectivo, **121 de compras con Tarjeta** (y 125 compras con Tarjeta tienen `cashTransactionId`), 3 con método
  distinto y 24 sin compra ligada. Una versión anterior del código asentaba en caja también las compras con tarjeta;
  el código vigente antes de este corte ya solo asentaba efectivo, y este corte lo conserva.
- **Roles:** solo el Superadministrador tiene `pos:delete_sale`; ningún rol de producción tiene la combinación con
  `finances:delete_entries` más que él.

Segunda medición (retoma del coordinador, misma orden; informe
`~/ranoro-informes/medir-pos-2026-12-15T16-43-43-092Z.json`), con las preguntas nuevas:

- **`inventory:edit` (ajustar stock):** Superadministrador y **Asesor**. El Asesor ya puede ajustar los 11 negativos.
- **Renglones sin `inventoryItemId`:** **37 ventas no canceladas** tienen un renglón de producto sin él; sus **14
  `itemId` distintos no existen** en `inventoryItems`. Cancelar una de ellas regresa el stock al vacío y avisa «N
  artículo(s) ya no existían y no recibieron stock» (ver Pendientes).
- **Documentos sin `name`:** 0 categorías, 0 artículos y 0 proveedores.
- **Abiertos frente al tope de 500:** 0 cuentas por pagar abiertas y 0 ventas a crédito abiertas.
- Lo demás, igual: 67 ventas sin costo congelado, 11 negativos, 4 categorías repetidas, 0 crédito y 0 cuentas.

## Verificación

### Criterios de aceptación
1. **Compra a crédito con vencimiento:** test «compra a crédito con vencimiento…» y en el navegador (QA-FAC-010:
   vencimiento obligatorio, días pasados deshabilitados, cuenta por pagar con 30/12/2026).
2. **Doble cancelación:** test «dos cancelaciones a la vez…» (stock una vez; cada cobro un solo `__rev`).
3. **Crédito pendiente con abonos:** test de crédito (abono, `OVERPAID`, cancelación revierte el abono) y unitarios de
   `saleCreditState`/`summarizeCustomerCredit`; en el navegador $905 → abono de $100 → $805.
4. **Utilidad histórica:** test «la utilidad de una venta pasada no cambia cuando una compra cambia el costo» (costo
   40, utilidad 46.21 antes y después).
5. **Ticket de 80 mm:** ver abajo.

### Ticket medido (`print-layout-verify`)
Copia APFS del carril en el scratchpad con una ruta `ztest` efímera que monta el `TicketContent` real (efectivo con
cambio; y crédito con 5 renglones largos, MSI con folio, efectivo, crédito y 2 abonos), servida en el puerto 3113 y
medida con el arnés del skill (copia local con márgenes de PDF en 0): ancho 3.15 in (302 px = 80 mm); texto entre 2.2 y
77.8 mm; alto 124 mm y 197 mm; ningún renglón cortado. Copia y servidor borrados al terminar. Hallazgos ajenos (ver
Pendientes): `@page { size: 80mm auto }` es inválido en Chrome y cae a carta, y la utilidad `print-format-receipt` de
`globals.css` genera CSS inválido si alguien la usa.

### Navegador (localhost:3003, emuladores del carril)
- POS-V03: el menú cambia a `?tab=credito` y muestra Crédito.
- Venta en efectivo $120 con $200 → «Cambio $80»; ticket con «Recibido en efectivo / Cambio»; en Firestore
  `costBasis:'frozen'`, `totalCost` 60, pago 120.
- Venta a crédito: sin nombre → «Para vender a crédito escribe el nombre del cliente.»; teléfono `12345` → «El teléfono
  debe tener 10 dígitos.»; con datos → ticket «A crédito / Saldo pendiente».
- Abono por transferencia sin folio → lo pide; con folio → pendiente $185 y el folio visible en la lista.
- Cancelar esa venta: «1 contra-asiento»; caja `__abono_0` y `__abono_0__rev`; stock de vuelta a 3.
- Compra a crédito $425 → pago de $500 rechazado («No puede pasar del pendiente ($425.00)») → pago $200 → «Pago
  parcial» → anular: `__pay_0__rev`, stock 15 → 10, deuda 725 → 300, precio de venta 170 intacto, nota guardada.
- Ajuste de stock 3 → 2.5 («Diferencia: −0.5»).
- Técnico: solo Inventario y Categorías, sin costos ni acciones; `?tab=ventas` cae a Inventario.
- Slow 3G con recarga sin caché en Ventas: carga y pinta; consola sin errores ni avisos.
- Los arreglos posteriores del verificador (llave del abono y del pago, medio centavo, fecha de caja de la compra) se
  probaron en el emulador, por mutación y con `tsc`; el recorrido en el navegador no se repitió.

### Pruebas por mutación (copias en `/tmp/c10/mut` y `/tmp/c10/mut2`, restauradas desde la copia y comparadas con `cmp`)
Primera tanda, seis atrapadas: quitar el «ya cancelada» de `cancelSale` (falla doble cancelación), el
`INSUFFICIENT_STOCK` (falla POS-11), el `OVERPAID` del abono (falla crédito), el `OVERPAID` del pago a proveedor (falla
FIN-V04), el gemelo de `deleteCategory` (falla categorías repetidas) y el `costBasis` congelado de `saleCost` (falla el
unitario POS-20).

Segunda tanda (arreglos del verificador), nueve atrapadas: sin la llave del abono y sin la del pago a proveedor (fallan
crédito y FIN-V04), sin el candado de timbrado (falla «venta de otro día…»), tolerancia 0.01 en faltante y en
excedente (falla «un centavo cuenta»), en el abono y en el pago a proveedor (fallan los 70.01), `max(1, cantidad)` en
el CFDI (falla `facturapi.test.ts`) y la caja de la compra fechada con la factura (falla «compra en efectivo…»).

### Grep-gates
- Permisos usados por los archivos del corte contra `src/lib/permissions.ts`: 25 revisados, 0 faltantes
  (`/tmp/c10/gate-perm.sh`).
- Colecciones de los tres servicios contra `firestore.rules` (`match /<col>/`): 14 de 14 con regla.
- `?tab=` enlazados: compras 3, credito 2, inventario 2, proveedores 1, ventas 5; todos en `TABS` de `page.tsx`.
- Orígenes de caja escritos: 'sale', 'card_fee', 'purchase', 'supplier_payment', 'customer_payment'; todos en
  `CASH_ORIGINS`.
- `grep -rnE "usePosData\b|deletePurchase|updateInventoryStock|getSuppliesCostForItem|getOilsCatalog|onSalesUpdate\b|validatedFolios" src`
  → solo `validatedFolios` en `components/shared/PaymentSection.tsx` (de órdenes, no del POS).
- `localStorage` y `from 'firebase/firestore'` en `punto-de-venta/**`: vacío.

### Gates
- `npm run typecheck` y `npm run typecheck:functions`: verdes.
- `npm test`: 26 archivos pasan, 3 omitidos (emulador); 396 pruebas pasan, 39 omitidas.
- `npm run lint`: 0 errores, 89 avisos en todo el repo; en los archivos del corte quedan 2, previos, en
  `ServiceSheetContent.tsx`.
- `npm --prefix functions run lint` y `npm --prefix functions run build`: verdes.
- Emulador del carril (`npm run emu` + `npm run emu:seed`; firestore 127.0.0.1:8211, `demo-ranoro-c3`):
  `RANORO_EMULATOR_TESTS=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:8211 GCLOUD_PROJECT=demo-ranoro-c3 npx vitest run tests/emulator`
  → 3 archivos, 39 pruebas (13 de `pos.test.ts`).
- Copias de `functions/src/shared/` idénticas (`diff -q` vacío).
- Scripts: `tsc` del árbol los incluye; `node --check` de ambos; `medir-pos.ts` corrido en el emulador y en producción
  (solo lectura); dry-run, `--aplicar`, repetición idempotente,
  `--revertir` (respeta una venta con abono) y la guarda de carril probados en el emulador (proyecto aparte
  `demo-repro-c10`).

### Retoma del coordinador (su verificador Opus: 9 de 10 criterios; cinco pedidos)

1. **Utilidad de Ventas inflada (media, dinero).** `sales-tab.tsx` llamaba `saleMetrics(v)` sin mapa: con las 67
   ventas viejas sin costo congelado, el costo salía 0. Arreglo: `salesKpis(sales, costs)` con el mapa obligatorio
   (`costs: CostLookup`, sin `?`) y `page.tsx` lo arma de `items` + `archivedItems`. Prueba: «KPIs de Ventas: la
   utilidad de una venta vieja usa el costo del inventario, también de un artículo archivado» (utilidad 160 con mapa;
   200 sin él). Mutaciones: quitar `costs` dentro de `salesKpis` → falla esa prueba; quitar `costs={itemCosts}` en
   `page.tsx` → `tsc`: `error TS2741: Property 'costs' is missing in type '{}' but required in type 'SalesTabProps'`.
2. **Respuesta perdida (baja).** Si el commit se aplicó y el SDK (o el usuario) reintenta, la segunda vuelta veía la
   operación hecha, no dejaba bitácora y la pantalla decía «ya estaba cancelada». Ahora: `cancelSale` y `voidPurchase`
   tratan como propia una cancelación del mismo autor, con el mismo motivo y de hace menos de 10 minutos
   (`isOwnRetry`, `src/lib/pos/retry.ts`): devuelven éxito con los contra-asientos que guardó la primera vuelta
   (`cancellationReversals`, `voidReversals`) y auditan una vez. `registerCreditPayment` y `payPayable` ya
   reconocían su `requestId`; ahora además auditan el importe y método que quedaron guardados, y los diálogos dicen
   «Abono registrado» / «Pago registrado». Pruebas en el emulador: se hace la operación, se borra su bitácora (lo que
   habría pasado con la respuesta perdida) y se repite: éxito, una sola bitácora y ningún contra-asiento extra; con
   otro motivo u otro autor sigue siendo «ya cancelada». La prueba de doble cancelación usa dos motivos distintos (dos
   peticiones distintas) y comprueba una sola bitácora. Límite aceptado: dos envíos idénticos y simultáneos del mismo
   usuario se reportan ambos como éxito y se auditan dos veces; el dinero y el stock no cambian (los diálogos tienen
   candado contra doble clic).
3. **Guarda D19 sin prueba (baja).** Nueva `tests/unit/facturar-credit-guard.test.ts` con `getAdminDb` y Facturapi
   simulados y la hora fija (15-dic 12:00 CDMX): una venta nueva a crédito, una vieja sin `creditAmount` y una a
   crédito ya liquidada no se encuentran ni se timbran (`CREDIT_SALE_ERROR`) y Facturapi recibe 0 llamadas; la de
   contado se timbra una vez. Mutaciones en copia del scratchpad (`/tmp/c10/mut3`, restauradas y comparadas con
   `cmp`): quitar la guarda al timbrar → fallan los tres casos; quitarla al buscar → fallan los tres casos.
4. **Emulador del carril.** `npm run emu` + `npm run emu:seed` (firestore 127.0.0.1:8211, `demo-ranoro-c3`) y
   `RANORO_EMULATOR_TESTS=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:8211 GCLOUD_PROJECT=demo-ranoro-c3 npx vitest run tests/emulator --reporter=verbose`:

   ```
   ✓ pos.test.ts › registra la venta en transacción: stock, costo congelado, caja con ids fijos y cambio solo del efectivo
   ✓ pos.test.ts › no vende más de lo que hay ni un artículo archivado (POS-11)
   ✓ pos.test.ts › dos cancelaciones a la vez: el stock regresa una sola vez y cada cobro recibe un solo contra-asiento (POS-04)
   ✓ pos.test.ts › respuesta perdida al cancelar: el reintento de la misma petición es éxito propio y se audita una vez
   ✓ pos.test.ts › una venta de otro día solo la cancela quien puede revertir dinero; con CFDI vigente no se cancela (D25, BILL-04)
   ✓ pos.test.ts › venta a crédito: saldo, abonos que entran a caja, sin pasarse, y la cancelación revierte el abono (D19, POS-V04)
   ✓ pos.test.ts › compra a crédito con vencimiento: cuenta por pagar, deuda, stock y costo; P. Venta vacío no pisa el precio
   ✓ pos.test.ts › la utilidad de una venta pasada no cambia cuando una compra cambia el costo (POS-20)
   ✓ pos.test.ts › pagos al proveedor y anulación con contra-asiento (FIN-V04, POS-V01)
   ✓ pos.test.ts › compra en efectivo sale de caja con id fijo; con tarjeta no toca caja
   ✓ pos.test.ts › ajuste de stock como delta con movimiento; editar no pisa el stock (POS-14)
   ✓ pos.test.ts › categorías: renombrar arrastra a los artículos y una en uso no se borra (POS-15)
   ✓ pos.test.ts › categorías repetidas de antes: no se crea otra por mayúsculas y la sobrante se borra sin llevarse los artículos
   (+ 12 de service-orders.test.ts y 14 de service-save.test.ts, todas ✓)
   Test Files  3 passed (3)
        Tests  39 passed (39)
   ```

   Se repitió igual (3 archivos, 39/39) al final, después de las mutaciones. Emulador apagado y puertos 8211, 9130,
   9329, 4430, 4530 y 9181 libres.
5. **Runbook y pendientes:** secciones «Runbook del Corte 20 y tareas del dueño» y «Pendientes para otros cortes».

Mutaciones de la retoma, todas atrapadas: K1 y K2 (punto 1), G1 y G2 (punto 3), R1 `cancelSale` sin reintento propio,
R2 `voidPurchase` sin reintento propio, R3 abono propio sin bitácora, R4 pago a proveedor propio sin bitácora, R5
abono propio que audita lo reenviado y R6 ventana de reintento sin límite (unitaria de `isOwnRetry`).

### Verificador independiente (Opus, sin ver mi razonamiento)
Revisó el diff de dinero (servicios de venta, compra e inventario, `src/lib/pos/`, `finance-metrics`,
`movement-actions`, la guarda de `/facturar` y los dos scripts) con pruebas propias fuera del repo:

| # | Hallazgo | Veredicto | Qué se hizo |
|---|---|---|---|
| 1 | Abono y pago a proveedor sin llave: el SDK web reintenta la transacción si el commit da `unavailable`/`deadline-exceeded`/`unknown`/`internal`, y un commit aplicado con la respuesta perdida escribía `__abono_1` (doble entrada a caja); igual si el usuario reintentaba tras el aviso. | PLAUSIBLE, media | Arreglado: `requestId` por intento desde el diálogo; reintento → `alreadyRegistered`. Pruebas en el emulador. |
| 2 | CFDI de venta con cantidad < 1: `max(1, cantidad)` × el `unitPrice` nuevo facturaba el doble (0.5 × $100 → $100). Hoy la pantalla de venta solo deja enteros. | CONFIRMADO, baja | Arreglado en `facturapi.ts` con prueba de las dos formas de renglón. |
| 3 | Se aceptaba un centavo de diferencia (pagos, crédito, abono, pago a proveedor). | CONFIRMADO, baja | Arreglado: medio centavo; formulario con el mismo criterio. |
| 4 | Cancelar una venta mientras el portal la timbra dejaba venta cancelada con CFDI vigente. | PLAUSIBLE, baja | Arreglado: `invoicingLockAt` reciente → `INVOICED`. El portal ya rechaza una venta cancelada dentro de su transacción. |
| 5 | Anular una compra vieja no revierte pagos a proveedor viejos (id aleatorio, `relatedType` 'Manual'). | No aplica hoy | Producción tiene 0 cuentas por pagar (medido); sin datos afectados. |
| 6 | La regla de días de D25 solo se aplica en el cliente; las reglas dejan escribir ventas y caja a cualquier Asesor. | Riesgo aceptado | Corte 15 (reglas). |

Refutado por el verificador: la consulta de caja fuera de la transacción de `cancelSale` no pierde movimientos (los
ids nuevos se derivan dentro). Confirmado sin defecto: doble cancelación y doble anulación, cálculo del cambio,
permisos de `movement-actions`, la guarda D19 de `/facturar` (bloquea crédito nuevo, viejo y liquidado sin llamar a
Facturapi), la copia idéntica de `finance-metrics` y los scripts (dry-run sin escrituras, idempotencia con
`lastUpdateTime`, reversa que respeta abonos, guarda de carril). Notas suyas sin arreglar: tras un commit ambiguo,
`registerSale`/`adjustStock` no dejan bitácora (el dinero queda bien); `onOpenCreditSales` corta en 500 sin avisar
(hoy 0 ventas a crédito); `deleteSupplier` no comparte transacción con `registerPurchase`. Además vio que la caja de
una compra en efectivo con fecha pasada caía en ese día: se regresó a la fecha de hoy, como el código previo.

## Hallazgos del corte (estado por id)

| Id | Estado |
|---|---|
| POS-01 | Cerrado: vencimiento obligatorio a crédito (esquema, selector con mínimo, servicio); el diálogo no se cierra si falla. |
| POS-03, FIN-V04 | Cerrados: `payableState` lee los dos esquemas; KPI de pendiente y vencidas; cuentas por pagar con pago; deuda del proveedor visible. |
| POS-04, FIN-V03 | Cerrados: `cancelSale` transaccional con contra-asiento, desde Ventas y desde Movimientos. |
| POS-05, SHARED-19 | Cerrados: rango por días CDMX con ambos extremos; presets con `endOfDay`. |
| POS-06 | Cerrado: la fecha elegida se respeta (día CDMX + hora actual) y editar no la cambia. |
| POS-07 | Cerrado: editar solo cambia folio, nota y vencimiento; lo demás se anula y se registra de nuevo. |
| POS-09 | Cerrado: el proveedor ya no navega a una ruta que no existe. |
| POS-10 | Cerrado: errores visibles y el balance solo anuncia cambio cuando cabe en el efectivo. |
| POS-11 | Cerrado: el servicio rechaza vender sin stock y el carrito topa en el stock; KPIs con `isLowStock`/`isOutOfStock`. |
| POS-12 | Cerrado: permisos en pestañas, botones y handlers. |
| POS-13 | Cerrado: se archiva con confirmación en vez de borrar. |
| POS-14 | Cerrado: editar no escribe stock; ajuste como conteo con movimiento. |
| POS-15 | Cerrado: renombrar arrastra artículos; en uso no se borra; repetidos sin atascarse. |
| POS-16 | Cerrado: «Sin proveedor» guarda `''` y limpia `supplierName`. |
| POS-18 | Cerrado: sin listeners de colecciones completas. |
| POS-19, SHARED-09, BILL-19 | Cerrados: IVA con `splitIva` redondeado; sin 0.16 a mano. |
| POS-20 | Cerrado: costo congelado por renglón; la utilidad pasada no cambia. |
| POS-22 | Cerrado: detalle de compra con su cuenta por pagar. |
| POS-24 | Parcial: fuera lo muerto del POS (`deleteItem`, `updateInventoryStock`, `getSuppliesCostForItem`, gastos fijos, `getOilsCatalog`, `isCard`/`isTransfer`); lo de vehículos, precios y aceites sigue en `inventory.service.ts` (no es de este corte). |
| POS-25, POS-27, POS-28 | Cerrados: sin validar-folio muerto, buscador único, autor de la sesión (sin `localStorage` ni «Sistema»). |
| POS-26, SHARED-08 | Cerrados: la UI del POS no llama a Firestore directo; el buscador no abre un listener por apertura. |
| POS-29 | Cerrado: las lecturas van en la transacción; artículo inexistente aborta la venta o compra. |
| POS-30 | Cerrado: cantidades con decimales en stock, alerta y compras. |
| POS-31, POS-V03 | Cerrados: `?tab` validado y la pestaña sigue a la URL. |
| POS-V04 | Cerrado: crédito de clientes (D19). |
| POS-V05, POS-V06 | Cerrados: nota guardada; «P. venta» vacío conserva el precio. |
| FIN-25, SEC-13 | Cerrados: gastos fijos muertos fuera de `inventory.service.ts`. |
| BILL-04 (venta) | Cerrado: con CFDI vigente no se cancela (`INVOICED`). |

## Decisiones tomadas (defaults técnicos reversibles)

1. Vender más de lo que hay se rechaza; si el stock está mal se corrige con «Ajustar stock». En producción hay 11
   productos con stock negativo que no se podrán vender hasta ajustarlos.
2. Devengo: la venta a crédito cuenta el día de la venta; los abonos son `customer_payment` (entran a caja, no son
   ingreso nuevo).
3. Cancelar una venta del día: `pos:delete_sale`; de otro día: además `finances:delete_entries`. Desde Movimientos
   sigue el permiso de esa pantalla (Corte 4).
4. Sin borrado físico de ventas en la UI.
5. Anular una compra revierte toda su caja (también los pagos al proveedor) y no regresa costo ni precio.
6. Compras con tarjeta o transferencia no escriben caja (igual que el código vigente).
7. La cuenta por pagar usa el id de la compra; `dueDate` se guarda como `yyyy-MM-dd`.
8. Los artículos se archivan, no se borran.
9. Categorías: nombre único sin distinguir mayúsculas; renombrar no se lleva los artículos si otra categoría conserva
   el nombre viejo; un duplicado exacto se puede borrar aunque el nombre esté en uso.
10. Un proveedor con deuda no se borra; el formulario nunca escribe `debtAmount`.
11. Texto del portal para ventas a crédito: «Las ventas a crédito no se facturan en línea. Solicita tu factura
    directamente en el taller.» (operativo y neutro; lo puede revisar el Corte 14).
12. `tests/unit/payment-schemas.test.ts`: el fixture tenía `unitPrice` 50 con pago 100; se puso 100.
13. Seed del emulador: el Asesor con `pos:delete_sale` (D25).
14. Las ventas a crédito anteriores al corte solo aparecen en Crédito tras `marcar-credito-pos.ts` (hoy producción
    tiene 0).
15. El ticket muestra los pagos con el tamaño de letra configurado (se quitó un `text-xs` fijo).
16. El abono guarda su folio; el formulario de venta avisa «crédito sin nombre» aunque falte otro folio.
17. Alta rápida de artículo desde una compra: nace con stock 0 y la cantidad entra por la compra; el costo $0 se
    bloquea en la pantalla.
18. Abono y pago a proveedor idempotentes con una llave por apertura del diálogo (`requestId`), como `saleId` y
    `purchaseId`.
19. La caja de una compra en efectivo se fecha el día que se registra, aunque la factura sea de otro día (no escribir
    en un día cuyo corte pudo cerrarse; el gasto devengado sigue en `invoiceDate`).
20. Una venta con timbrado iniciado hace menos de 5 minutos no se cancela (el portal usa 60 s; el margen cubre el reloj
    de la caja).
21. Comparaciones de dinero con tolerancia de medio centavo.
22. Reintento propio de cancelar o anular: mismo autor, mismo motivo y menos de 10 minutos (no se agregó llave de
    petición a los tres diálogos que cancelan o anulan). Dos envíos idénticos y simultáneos del mismo usuario quedan
    auditados dos veces, sin efecto en dinero ni stock.
23. El mapa de costos de los KPIs de Ventas es obligatorio en la firma (`salesKpis`, `SalesTabProps`) para que `tsc`
    impida volver a omitirlo.

## Runbook del Corte 20 y tareas del dueño

1. **Antes de operar el POS nuevo, ajustar los 11 productos con stock negativo** (Inventario › «Ajustar stock», con un
   conteo físico): el POS ya no vende más de lo que hay, así que no se podrán vender hasta ajustarlos. El Asesor ya
   tiene `inventory:edit` en producción (medido), así que puede hacerlo él o el Superadministrador.
2. **D25: dar `pos:delete_sale` al rol Asesor de producción** si el dueño confirma que el Asesor cancela las ventas
   del día (hoy solo lo tiene el Superadministrador). Es un cambio de datos de roles: lo hace el dueño en Usuarios ›
   Roles; no se toca `firestore.rules`.
3. Fusionar o borrar las 4 categorías repetidas (Inventario › Categorías; el duplicado exacto se borra sin llevarse los
   artículos).
4. `node scripts/medir-pos.ts` antes y después del ship; `node scripts/marcar-credito-pos.ts` (dry-run primero) solo
   si aparece alguna venta a crédito vieja (hoy 0).
5. Para cancelar desde Movimientos una de las 37 ventas viejas con renglones sin `inventoryItemId`, contar con el
   aviso de stock no restaurado y ajustar a mano el artículo que corresponda (ver Pendientes).

## Pendientes para otros cortes

- **Corte 14 (facturación):** revisar el texto de ventas a crédito del portal; `facturapi.ts` ya importa `IVA_RATE`.
- **Corte 15 (reglas):** `sales` y `cashDrawerTransactions` siguen escribibles por el staff desde el cliente; validar
  en reglas `payments`, `creditPayments`, `creditStatus` y la caja inmutable; bloquear cambios a una venta con CFDI;
  dar `pos:delete_sale` al rol Asesor de producción (hoy solo lo tiene el Superadministrador) si el dueño lo confirma
  (D25 dice que el Asesor cancela).
- **Corte 18 (limpieza y tipos):** `SaleReceipt` no declara `creditAmount`, `creditPayments`, `creditStatus`,
  `costBasis`, `cashReceived`, `changeGiven`; `InventoryItem` no declara `isArchived`; tipos de gastos fijos y de
  `CashDrawerTransaction`; MSI 9–24 en `PaymentMethod`. Lo de vehículos, precios y aceites de `inventory.service.ts`
  (resto de POS-24) y los `as any` de esa zona.
- **Carril A (órdenes):** `servicios/components/new-inventory-item.ts` usa `addItem` sin actor y con stock inicial que
  la compra vuelve a sumar; el vencimiento de `service-purchase-dialog` no tiene mínimo; una orden cobrada con
  «Crédito» no genera cuenta por cobrar (D19 habla del POS). `ItemDialog` ahora manda `supplierId ''` en vez de
  `'none'`.
- **Corte 5 o 18 (estilos e impresión):** la utilidad `print-format-receipt` de `globals.css` anida `@page` en una
  clase y rompe el build si alguien la usa; `@page { size: 80mm auto }` (en `config-ticket-content.tsx` y en esa
  utilidad) es inválido en Chrome y cae a carta: usar `80mm <alto>`; el diálogo del ticket del POS lleva `no-print`, así
  que hoy el POS solo copia o comparte la imagen.
- **Pantalla móvil de nueva venta:** dos columnas de ancho fijo (ui-designer).
- **Listados con tope de 500 sin aviso:** `onOpenPayables` (`purchase.service.ts`) y `onOpenCreditSales`
  (`sale.service.ts`) leen hasta 500 abiertos y no avisan si hay más; hoy hay 0 y 0 (medido).
- **Ventas viejas con `inventoryItemId` null:** `cancelSale` cae al `itemId` de la línea (en el código previo era un
  id aleatorio), no encuentra el artículo y avisa de stock no restaurado. En producción: 37 ventas no canceladas, 14
  `itemId` distintos, ninguno existe. Arreglo posible: resolver por nombre o pedir el artículo al cancelar.
- **Documentos sin `name`:** las lecturas de categorías, artículos y proveedores ordenan con `orderBy('name')`, y
  Firestore omite los documentos sin ese campo, que desaparecen del listado. Hoy hay 0 en las tres colecciones
  (medido).
- **Sin bitácora tras un commit ambiguo** en `registerSale`, `registerPurchase` y `adjustStock` (el dinero y el stock
  quedan bien); el mismo patrón de reintento propio se les puede aplicar.

## Para AGENTS.md

- **POS (acta 010):** las ventas se registran solo con `saleService.registerSale` (transacción, idempotente por
  `saleId`, costo congelado `costBasis:'frozen'`, caja `<venta>__pay_i`/`__fee_i`) y se cancelan solo con `cancelSale`
  (contra-asiento `__rev`, nunca borrar). Crédito D19: `creditAmount`, `creditPayments`, `creditStatus`
  (`Pendiente`/`Pagado Parcialmente`/`Pagado`/`Cancelado`); los abonos van por `registerCreditPayment` (con `requestId` de
  `newPaymentRequestId`, fijo por intento) con caja `<venta>__abono_n` y `origin:'customer_payment'`; las ventas a crédito no se timbran en `/facturar`.
- **Compras:** `registerPurchase` (idempotente con `purchaseId`), `voidPurchase` (anular, nunca borrar), `payPayable`
  (con `requestId`; `<compra>__pay_n`, `origin:'supplier_payment'`); la cuenta por pagar lleva el id de la compra, `totalAmount`,
  `paidAmount` y `dueDate` `yyyy-MM-dd`; solo el efectivo toca la caja, con fecha del día en que se registra.
- **Inventario:** el stock solo cambia por movimientos (venta, compra, cancelación, `adjustStock`); editar un artículo
  no escribe `stock`; los artículos se archivan (`isArchived`).
- **Utilidad de ventas:** toda utilidad de ventas pasa el mapa de costos del inventario (`saleMetrics(v, costs)`,
  `salesKpis`); una venta anterior al Corte 10 no trae costo congelado.
- **Reintentos:** una cancelación o anulación del mismo autor y motivo de hace menos de 10 minutos es la misma
  petición (`isOwnRetry`); se reporta como éxito y se audita una vez.
- **Scripts del POS:** `scripts/medir-pos.ts` (solo lectura) y `scripts/marcar-credito-pos.ts` (dry-run; `--aplicar`,
  `--desde`, `--revertir`).

## Estado del ship

- **Commit:** PENDIENTE (lo hace el coordinador tras verificar).
- **Ship:** PENDIENTE; va con el runbook del Corte 20. No depende de reglas nuevas: el código funciona con las reglas
  vigentes. Lo que el dueño hace antes de operar (stock negativo, `pos:delete_sale` del Asesor, categorías repetidas,
  `medir-pos` y `marcar-credito-pos`) está en «Runbook del Corte 20 y tareas del dueño».
- **Producción:** sin escrituras. Solo lectura de agregados (D20).
