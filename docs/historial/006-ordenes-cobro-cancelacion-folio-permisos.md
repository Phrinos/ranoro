# 006 · ÓRDENES: COBRO, ESTADOS, CANCELACIÓN, FOLIO Y PERMISOS (15-dic-2026)

**Estado:** construido y verde en el carril A (`plan/2026-12-15-durango-carroceria/A`). **PENDIENTE commit** (lo hace
el coordinador) y **PENDIENTE ship** (runbook del Corte 20). No escribió nada en producción. Corte 6 de
`docs/planes/2026-12-15-durango-carroceria.md`, riesgo alto (dinero).

## Lo que pidió el dueño

Del plan, verbatim de alcance: «`completeService` en `runTransaction` idempotente; `cancelService` con motivo y
`postReversal`; estados finales protegidos; folio por Server Action con contador RNR (D27); `PaymentDetailsDialog`
con `isSubmitting`; `status-controls-card` sin «Proveedor Externo»; `servicios/[id]` crear/editar, `getDoc` primero,
`RequirePermission`, `notFound`; pestañas por `searchParams`; Server Action del Técnico; `history-list` y
`service-list-card` con `finance-metrics`». Cubre SRV-04, 05, 07, 08, 11, 16, 17 (UI), 18, 22, 23, 25-28, 33, 41,
SRV-V02, SRV-V03; FIN-04, FIN-V01; AUTH-05; SEC-06 (servicios), SEC-07; BILL-04 (servicio); SHARED-02 (servicios).

Criterios de aceptación: (1) dos cobros concurrentes dan una sola entrega, un solo descuento de stock y ningún
movimiento duplicado (test en el emulador); (2) cancelar una orden entregada crea el contra-asiento y el `logAudit`;
(3) el folio coincide en lista, ticket y portal; (4) un rol sin permiso no guarda ni cobra (UI y handler).
Decisiones del dueño que aplican: D25 (reversas siempre contra-asiento; el Asesor cancela con motivo; borrado físico
solo Superadmin; utilidad neta de IVA y con rótulo) y D27 (se retira «Proveedor Externo»; folio de contador en
servidor con prefijo RNR; folios legacy no se tocan).

De la bitácora: el Corte 4 pidió `cancelService` con `buildReversalData`/`reversalDocId`/`origin`, quitar el
`logAudit` duplicado de `movement-actions.ts`, listas con `serviceMetrics().profit` con rótulo y, **bloqueante de la
integración A+B**, que `saveService` escriba `deliveryDateTime` en una orden Entregado sin fecha. El Corte 3 dejó: un
editor abierto antes del cobro autoguarda precios en una entregada; `completeService` no rechaza Canceladas y truena
sin `serviceAdvisorName`; el selector ofrece Entregado, Cancelado y Proveedor Externo.

## Reproducción con el código previo (antes de arreglar)

Emulador del carril A (firestore 127.0.0.1:8201, `demo-ranoro-c2`), tests temporales `tests/emulator/repro-c6*.test.ts`
(borrados al terminar):
- **FIN-V01:** dos `completeService` simultáneos sobre la misma orden → `["fulfilled","fulfilled"]`, 4 movimientos de
  caja y stock 50 → 48 (doble descuento).
- **SRV-V02:** el Técnico guardando una nota desde el editor → `PERMISSION_DENIED` (reglas L107/L136): `saveService`
  escribe `publicServices` y campos que las reglas no le dejan. La nota no cambió.
- **SRV-V03:** el Superadministrador editando una orden Entregado → guardó `writes: ["serviceItems"]` (cantidad 5) sin
  ajustar stock (50) ni caja.

## Lo construido

### Cobro transaccional (SRV-04, FIN-V01, SRV-05)
`serviceService.completeService({ serviceId, payments, nextServiceInfo, actor })` en `runTransaction`: relee la orden y
aborta con `ServiceOrderError` (`NOT_FOUND`, `NO_ACTOR`, `ALREADY_DELIVERED`, `CANCELLED`, `NOT_DELIVERABLE` para
Cotización o sin estado, `TOTAL_MISMATCH` si |totalCost − Σpagos| > 0.01, `INVALID`). Pagos normalizados
(`isOfferedPaymentMethod`, importes ≥ 0, sin ceros, con fecha). Lee vehículo, copia pública e inventario; descuenta solo
artículos que existen y guarda **`stockDiscounted`** para devolver exactamente lo mismo al cancelar. Escribe
`status`, `payments`, `deliveryDateTime`, `cardCommission` (`paymentsCommission`), `deliveredByUid/Name`, copia pública
y `lastServiceDate` (solo avanza). Caja con **ids fijos**: `<id>__pay_<i>` (Entrada, `origin:'service'`, salvo Crédito)
y `<id>__fee_<i>` (Salida, `origin:'card_fee'`). Después, `logAudit('Pagar')`. El segundo cobro concurrente relee la
orden ya entregada y falla con `ALREADY_DELIVERED`; la UI lo avisa sin volver a cobrar. **Ronda 2 (D25, nunca
reescribir un movimiento):** si la orden ya trae `deliveredByUid`, `stockDiscounted` o `cancellationTimestamp`, o si ya
existe alguno de los `__pay_i`/`__fee_i` que va a escribir (los lee con `tx.get` antes de cualquier escritura), aborta
con `ALREADY_CHARGED`: hoy las reglas dejan al Técnico regresar una orden entregada o cancelada a «En Taller» con el SDK
del cliente, y un segundo cobro pisaba `__pay_i` (y una segunda cancelación se saltaba su reversa porque `__rev` ya
existía). Reproducido antes del arreglo en el emulador (el recobro pasaba) y cubierto por el test «D25: una orden ya
cobrada o cancelada no se vuelve a cobrar…». Ya no depende de `serviceAdvisorName`. `PaymentDetailsDialog`: `onConfirm` es `Promise`, candado `useRef` + `isSubmitting`, y el diálogo
no se cierra mientras procesa.

### Cancelación con contra-asiento (SRV-11, FIN-04, BILL-04, D25)
`cancelService(serviceId, { reason, actor, allowDelivered })`: motivo y actor obligatorios. Fuera de la transacción
consulta los movimientos con `relatedId` (ids viejos aleatorios); dentro suma los ids fijos de los pagos. Ya Cancelado →
no hace nada (idempotente). CFDI vigente (`invoiceId` sin `invoiceStatus` cancelado) → `INVOICED`. Entregado sin
`allowDelivered` → rechazo. Entregada: cada movimiento ligado (salvo reversas, `legacy_fleet`, importe 0 o ya revertido)
recibe `buildReversalData` en `<id>__rev` con fecha de hoy; el stock regresa desde `stockDiscounted` (o desde las
partidas en órdenes viejas). La orden queda con `cancellationReason`, `cancellationTimestamp`, `cancelledByUid/Name`,
`previousStatus`; la copia pública pasa a Cancelado. Después, `logAudit('Cancelar')` con el número de contra-asientos.
UI: `CancelServiceDialog` (motivo obligatorio, textos según entregada o no). `movement-actions.ts` llama al nuevo
`cancelService` con `allowDelivered: true` y se quitó su `logAudit` duplicado.

`deleteQuote(serviceId, actor)`: borrado físico solo de una Cotización sin pagos ni CFDI, con sus copias públicas y
`logAudit('Eliminar')`; la UI lo ofrece solo al Superadministrador (las reglas solo le dejan borrar a él).
Borrados por muertos (SRV-27): `onServicesUpdate`, `onServicesUpdatePromise`, `onScheduledServicesUpdate`,
`deleteService`, `saveMigratedServices` y, en `services-provider.tsx`, la cadena de «Cobrar» desde las listas.

### Estados finales protegidos (SRV-V03, SRV-33, D27)
`src/lib/service-record.ts`: `EDITABLE_STATUSES = ['Cotizacion','Agendado','En Taller']`, `isFinalStatus`,
`FINAL_LOCKED_FIELDS = ['serviceItems','totalCost','status']`, `ServiceStateError` y `protectFinalState(plan, remoteRaw)`.
En una orden entregada o cancelada, partidas, total y estado no se escriben: pasan a `pulls` y a **`plan.locked`**
(el editor avisa «No se guardaron algunos cambios» y trae lo guardado). En una abierta, el guardado nunca la lleva a
Entregado, Cancelado ni a un estado retirado: lanza con el mensaje que manda a «Entregar y Cobrar» o «Cancelar orden».
`saveService` aplica `protectFinalState` dentro de la transacción. El selector (`status-controls-card`) ofrece solo los
tres editables, se bloquea en Entregado/Cancelado, ya no pone fecha de entrega, y trae el botón «Cancelar orden» /
«Cancelar cotización». El editor bloquea partidas en estado final (`lockItems`).

### Fecha de entrega (bloqueo A+B de la bitácora del Corte 4)
`saveService`: si hay cambios, el estado enriquecido es Entregado y a la orden remota le falta `deliveryDateTime`, la
escribe con la fecha que infiere `deliveryDatePatch` (vía `denormalizeService`). Test en el emulador. El select ya no
puede llevar a Entregado (solo «Entregar y Cobrar», que siempre la escribe), así que la regla del Corte 4 que ponía la
fecha al elegir «Entregado» en `status-controls-card` **pierde frente a este corte al integrar** (ver Pendientes).

### Folio RNR del servidor (SRV-16, D27)
- `src/lib/service-folio.ts` (sin imports): `formatServiceFolio(n)` → `RNR-00001` (5 dígitos, crece sin tope) y
  `displayServiceFolio(record)` → `folio` o, si falta, los últimos 6 del id **de la orden** (`serviceId` antes que `id`,
  para que la copia pública diga lo mismo).
- `src/lib/server/service-orders.ts` (`server-only`): `assignServiceFolio(db, id)` en transacción con
  `system/serviceFolioCounter` (`{last}`): si la orden ya tiene folio lo devuelve (nunca lo cambia); numera las nuevas
  (marca `folioPending`, la pone `saveService` al crear) **y las abiertas que nunca tuvieron folio**; una entregada o
  cancelada sin folio devuelve `null` y no se toca. Copia el folio a la copia pública si existe.
- `src/app/(app)/servicios/actions.ts`: `assignServiceFolioAction` (staff, idToken) y el cliente
  `src/app/(app)/servicios/lib/order-actions.ts` (`requestServiceFolio`, una llamada en vuelo por orden).
- El editor pide el folio al crear (autoguardado o «Guardar») y, si falta, al abrir; el ticket de «Guardar» y el del
  cobro esperan el folio. `displayServiceFolio` en lista, ticket (`TicketContent`), hoja/portal (`ServiceSheetContent`),
  Movimientos (`finance-reports.ts`) y su detalle, y CSV del historial.

### Permisos (SRV-17, SHARED-02, SRV-V02, AUTH)
- `src/lib/service-permissions.ts`: `serviceAbilities(perms, role)` → `view`, `create` (services:create + staff),
  `edit` (services:edit + staff o Técnico), `technicianSave`, `charge` y `cancel` (services:edit + staff),
  `cancelDelivered` (services:delete + finances:delete_entries + staff), `deleteQuote` (services:delete +
  Superadmin), `viewProfits` (services:view_profits). Superadmin tiene todo. `TECHNICIAN_FIELDS = technicianId,
  subStatus, photoReports, safetyInspection, notes`.
- Gate en UI **y** en cada handler del editor (guardar, cobrar, cancelar, borrar). `RequirePermission`:
  `services:create` en `/servicios/nuevo`, `services:view` en `/servicios/[id]` (sin `services:edit` queda de solo
  lectura) y en `/servicios`.
- **Guardado del Técnico por el servidor** (`saveServiceAsTechnicianAction`): exige rol Técnico y `services:edit`
  leído de `appRoles` (`roleHasPermission`, compara sin acentos y acepta permisos guardados como etiqueta); corre la
  misma fusión de tres vías del Corte 3 en una transacción Admin y deja solo `TECHNICIAN_FIELDS` (lo demás a
  `pulls`/`plan.locked`); nunca toca una orden cerrada. Deriva `technicianName`/firma de `users`, marca
  `lastTechnicianUpdateByUid` y copia `subStatus` a la copia pública. La fila de guardados del editor la usa cuando el
  rol es Técnico; el editor le bloquea partidas y estado. **Ronda 2:** las firmas del cliente
  (`customerSignatureReception`/`Delivery`, data URL de hasta 500,000 caracteres) no viajan en `local` ni en `base`
  (`TECHNICIAN_UNSENT_FIELDS` en `servicios/lib/order-actions.ts`): con las cuatro el cuerpo pasaba del límite de 1 MB
  de las Server Actions (`next.config.mjs` no fija `serverActions.bodySizeLimit`). El Técnico no las escribe; si las
  cambió, el cliente las agrega a `plan.locked` y a `plan.pulls` (aviso «no se guardaron» y vuelve lo del servidor).
  Test unitario con firmas de 500 KB: el cuerpo enviado mide < 10 KB.

### Editor `servicios/[id]` (SRV-07, SRV-18, SEC-06, SEC-07, AUTH-05)
Un solo componente para `/servicios/nuevo` (re-export) y `/servicios/[id]`: el modo sale de `useParams`
(`id !== 'nuevo'`). `getDoc` primero; si no existe, `notFound()` en el render (verificado en navegador: muestra el
`not-found.tsx` propio); error de carga → `error.tsx`. Vehículos, usuarios y tipos salen del `ServicesProvider`
(ya no se descargan dos veces ni se baja toda `serviceRecords`: se quitó `serviceHistory`). Inventario, categorías y
proveedores con bandera `cancelled`. `currentUser` del `AuthContext`, no de localStorage. Desde la Agenda
(`?vehicleId=&appointmentId=`) precarga el vehículo y, al crear, escribe `relatedServiceId` en la cita; la tarjeta de
la cita muestra «Ver orden» si ya tiene orden (o abre su cotización). Nuevo `src/app/(app)/servicios/error.tsx`.

### Lista, pestañas y dinero (SRV-08, SRV-22, SRV-23, SRV-25, SRV-26, SRV-28, SRV-41, FIN, D25)
- `/servicios?tab=activos|cotizaciones|historial|categorias` (validado, `router.replace`); `activos/`,
  `cotizaciones/` e `historial/` son redirects de servidor a la pestaña.
- `serviceMetrics` en `service-list-card`, `daily-earnings`, `history-summary`, CSV del historial, resumen del editor y
  tarjeta de cada trabajo: utilidad **sin IVA** con rótulo «Utilidad (sin IVA)» y solo con `services:view_profits`.
- Historial por fecha de entrega por defecto; «Sin Cobrar» = Entregado con lo cobrado sin Crédito menor al total;
  «Por cobrar» solo En Taller sin pagos. `pickTotal` prioriza `totalCost` sobre el `total` legacy.

### Medición de producción (para el dueño)
`scripts/medir-ordenes-cobro.ts`, SOLO LECTURA (projectId de `.firebaserc`, llave de `.env.local`; con
`FIRESTORE_EMULATOR_HOST` + `GCLOUD_PROJECT=demo-*` va al emulador). Cuenta órdenes por estado (incluye «Proveedor
Externo»), formatos de folio, sin folio por estado, folios repetidos, `folioPending`, contador, `total` legacy ≠
`totalCost`, Entregado sin pagos / pagos ≠ total / Crédito / sin fecha, CFDI vigente por estado y, en caja, entradas >
total (cobro duplicado), Canceladas con caja sin contra-asiento y cobros antes de entregar. Probado contra el emulador:
detecta los 4 cobros duplicados que dejó la reproducción con el código viejo. Nunca imprime ids, folios ni montos.

## Criterios de aceptación

1. **Cobros concurrentes** — `tests/emulator/service-orders.test.ts` «FIN-V01 / SRV-04»: dos `completeService` a la
   vez → uno `ALREADY_DELIVERED`, stock −2 (una vez), exactamente `__pay_0` y `__fee_0`, un `logAudit` «Pagar». En
   navegador (Asesor): triple clic en «Confirmar y Completar» → una sola Entrada y un solo «Pagar».
2. **Cancelar una entregada** — test «FIN-04 / D25»: 4 contra-asientos (`__pay_0__rev`, `__pay_1__rev`, `__fee_1__rev`
   y el de un movimiento viejo de id aleatorio), signo invertido, mismo importe, originales intactos, stock de regreso,
   un `logAudit` «Cancelar»; repetirla no duplica. En navegador (Superadmin): `__pay_0__rev` Salida $2,000 y el
   `logAudit` con el motivo.
3. **Folio** — navegador: la cotización nueva dice **RNR-00007** en el ticket, en `/s/<publicId>` y en la lista
   (`#RNR-00007`); test «SRV-16 / D27» con el contador (consecutivos sin choque en paralelo, idempotente, copia
   pública, legacy).
4. **Rol sin permiso** — Técnico: `/servicios/nuevo` → «Acceso restringido»; en una orden En Taller no ve cobrar,
   cancelar, utilidad ni edición de partidas; su nota se guarda por la Server Action. Asesor: entregada de solo
   lectura y sin «Cancelar» (le falta `services:delete`); sin utilidad. Reglas: el Técnico con el SDK cliente no
   escribe caja ni `status`/`totalCost` (test «un rol sin permiso…»). Handlers: `serviceAbilities` en cada uno
   (tests unitarios).

## Pruebas por mutación (copias en `/tmp`, restauradas y verificadas con `cmp`, luego borradas)

Sobre `service.service.ts`: quitar el rechazo de «ya entregada», quitar `protectFinalState` y perder un contra-asiento
→ fallan 4 tests de `service-orders.test.ts` (FIN-V01, FIN-04, SRV-V03, «el guardado nunca entrega ni cancela»).
Ronda 2: quitar la lectura de los ids de caja ocupados → falla «D25: una orden ya cobrada o cancelada…» (el caso sin
marcas en la orden); el código previo sin ninguna de las dos guardas ya lo hacía fallar (reproducción). Quitar el
filtro de firmas en `order-actions.ts` → falla el test unitario del cuerpo de la Server Action.

## Grep-gates

- `grep -rnE "deleteService\b|onServicesUpdatePromise|confirmCompletion|openPaymentDialog" src` → vacío.
- `grep -rn "Proveedor Externo" src --include=*.tsx` → solo el rótulo de `STATUS_LABELS` (órdenes viejas).
- `grep -n "deleteDoc\|batch.delete" src/lib/services/service.service.ts` → vacío (solo `tx.delete` de `deleteQuote`).
- `grep -rn "calcEffectiveProfit\|calcSuppliesCostFromItems" "src/app/(app)/servicios"` → vacío.
- Los `folio || id.slice(-6)` que quedan (vehículos, flotilla) equivalen a `displayServiceFolio`. **Corrección (ronda
  2):** `AppointmentDialog.tsx:482` NO equivale: usa `q.folio || q.id.slice(0,6)` (los primeros 6) y `totalAmount`
  legacy; queda para el Corte 12 (Pendientes).

## Gates

Ronda 2 (tras la verificación del coordinador), todo en el worktree del carril A:
- `npm run typecheck` y `npm run typecheck:functions`: verdes (exit 0).
- `npm test`: 22 archivos pasan y 2 se omiten (los de emulador sin `RANORO_EMULATOR_TESTS`); 334 tests pasan, 26
  omitidos.
- `npm run lint`: 0 errores, 189 avisos (todos previos o de archivos ajenos; se arreglaron los propios).
- `npm --prefix functions run lint` y `npm --prefix functions run build`: verdes (exit 0).
- **Emulador del carril** (`npm run emu` + `npm run emu:seed` del carril A: firestore 127.0.0.1:8201, projectId
  `demo-ranoro-c2`; apagado al terminar, puertos 3002/8201/9120/9319 libres):

  ```
  RANORO_EMULATOR_TESTS=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:8201 GCLOUD_PROJECT=demo-ranoro-c2 npx vitest run tests/emulator --reporter=verbose
  ✓ service-orders > FIN-V01 / SRV-04: dos cobros a la vez dan una sola entrega, un solo descuento de stock y ningún movimiento duplicado 679ms
  ✓ service-orders > el cobro rechaza cotizaciones, órdenes canceladas y pagos que no suman el total, sin escribir nada 23ms
  ✓ service-orders > D25: una orden ya cobrada o cancelada no se vuelve a cobrar aunque la regresen a un estado abierto 79ms
  ✓ service-orders > FIN-04 / D25: cancelar una orden entregada registra contra-asientos, regresa el stock y deja un logAudit; repetirla no duplica 78ms
  ✓ service-orders > cancelar sin entregar no mueve dinero; sin motivo o con CFDI vigente no se cancela (BILL-04) 26ms
  ✓ service-orders > SRV-V03: en una orden entregada el guardado no reescribe trabajos, total ni estado (los devuelve en plan.locked) 28ms
  ✓ service-orders > el guardado nunca entrega ni cancela: eso es «Entregar y Cobrar» y «Cancelar orden» 19ms
  ✓ service-orders > acta 004 (A+B): guardar una orden Entregado sin fecha de entrega la completa con la fecha inferida 20ms
  ✓ service-orders > SRV-16 / D27: el folio RNR sale del contador del servidor, es consecutivo e igual en la orden, la copia pública y la vista 3166ms
  ✓ service-orders > saveService marca la orden nueva con folioPending (y solo al crearla) 39ms
  ✓ service-orders > SRV-17 / SRV-V02: el Técnico guarda por el servidor solo sus campos; partidas y dinero se quedan como estaban 22ms
  ✓ service-orders > un rol sin permiso no cobra ni cierra la orden: las reglas lo rechazan aunque se salte la UI 20ms
  ✓ service-orders > D25: solo se borra una cotización sin cobros, con su copia pública y su logAudit 16ms
  ✓ service-save > (13 tests del Corte 3, incluido «CAT-V01 / SRV-34: … ni el guardado ni el cobro»)
  Test Files  2 passed (2)
  Tests  26 passed (26)
  ```

  El de cobros concurrentes comprueba: uno `fulfilled` y el otro `ALREADY_DELIVERED`; stock −2 una sola vez; en caja
  exactamente `<id>__fee_0` y `<id>__pay_0`; un solo `logAudit` «Pagar».
- `node scripts/medir-ordenes-cobro.ts` contra el emulador del carril: corre y no escribe.
- QA en navegador (ronda 1, `npm run dev:emu` del carril, Asesor, Técnico y Superadmin): los cuatro criterios,
  `not-found.tsx` con id inexistente, cita → orden con «Ver orden» en la Agenda.

**Revisión:** la revisión adversarial de la ronda 1 no concluyó (se detuvo sin resultado). El coordinador corrió un
verificador Opus independiente: CONFIRMADO en los 9 criterios por lectura de código, con la condición de correr los
tests de emulador en el carril (hecho, arriba) y dos endurecimientos de dinero (hechos en la ronda 2: `ALREADY_CHARGED`
en `completeService` y firmas fuera del cuerpo de la Server Action del Técnico). Sus demás notas van a Pendientes.

## Decisiones tomadas en el corte (técnicas y reversibles)

1. **Folio asignado después de crear, por Server Action** (no dentro de la transacción del cliente): `system/*` es
   `write: false`. `saveService` marca `folioPending: true` al crear; el editor pide el folio y lo reintenta al abrir.
2. **Formato `RNR-` + 5 dígitos con ceros** (`RNR-00001`), sin tope; no choca con los `RNR-` + 8 caracteres aleatorios
   de la herramienta vieja de Mantenimiento hasta los 10 millones de órdenes.
3. **Las órdenes abiertas sin folio también se numeran** al abrirlas (staff). `/facturar` busca por id, `publicId` o
   `folio`; una orden abierta al momento del ship sin folio imprimiría «#ghijkl» y no se podría facturar. Un folio
   existente nunca cambia (D27); una entregada o cancelada sin folio se queda con los últimos 6 del id.
4. **Caja con ids fijos** (`<id>__pay_<i>`, `<id>__fee_<i>`) y **`stockDiscounted`** en la orden: el cobro es
   idempotente por construcción y la cancelación devuelve exactamente lo descontado.
5. **El cobro exige que los pagos sumen el total** (±0.01, `TOTAL_MISMATCH`); lo diferido va como Crédito.
6. **Cancelar una entregada pide `services:delete` + `finances:delete_entries`** (los mismos que «Cancelar orden» de
   Movimientos); el Asesor sembrado cancela con motivo las no entregadas (D25). Reversible en `serviceAbilities`.
7. **CFDI vigente bloquea la cancelación** (`INVOICED`) en vez de solo advertir (BILL-04): no hay flujo de cancelar CFDI
   todavía (Corte 11/BILL).
8. **El Técnico guarda por Server Action con lista blanca**, sin aflojar `firestore.rules` (que no dejan al Técnico
   escribir `publicServices` ni dinero): reusa la fusión del Corte 3 en el servidor.
9. **AUTH-05: solo `relatedServiceId`** en la cita; pasarla a «Completada» es decisión de negocio (nota del
   verificador) y no se hizo.
10. **Historial por fecha de entrega por defecto** (SRV-22): las canceladas que nunca se entregaron solo salen con
    «Fecha de Recepción».
11. **Utilidad por trabajo también sin IVA** (`ServiceItemCard`: precio sin IVA − insumos) y oculta sin
    `services:view_profits`, igual que el resumen.
12. **Rutas `activos/`, `cotizaciones/`, `historial/` como redirects de servidor** a `/servicios?tab=…` (SRV-28); el
    sidebar (carril B) sigue apuntando a ellas y funciona.
13. **Ronda 2 — una orden ya cobrada o cancelada no se vuelve a cobrar** (`ALREADY_CHARGED`), aunque alguien la haya
    regresado a un estado abierto: se prefirió rechazar a «re-cobrar con ids nuevos», porque re-cobrar sobre caja ya
    revertida exige decidir qué pasa con el cobro y la reversa anteriores (decisión del dueño, no del corte).
14. **Ronda 2 — las firmas del cliente no viajan en el guardado del Técnico** (no las puede escribir y rebasaban 1 MB);
    no se subió `serverActions.bodySizeLimit` en `next.config.mjs`, que abriría el límite a todas las acciones.

## Pendientes para otros cortes

- **Integración A+B (coordinador):** en `status-controls-card.tsx` gana la versión de este corte (sin «Entregado» en el
  selector); la regla del Corte 4 que ponía `deliveryDateTime` al elegirlo queda sin uso. `service.service.ts` y
  `movement-actions.ts` también los tocó el Corte 4: el `cancelService` correcto es el de este corte (contra-asiento).
- **Corte 13 (carril B, sidebar y permisos):** apuntar «Cotizaciones» e «Historial» a `/servicios?tab=…` (hoy
  redirigen y el ítem activo del menú es «Mis Servicios»); el dashboard del Técnico truena con `permission-denied` en el
  listener de ventas (`dashboard.service.ts:50`, visto en QA); página de inicio por rol y destello de «Acceso
  restringido» (SHARED-V03).
- **Corte de tipos (7/9/18, `src/types/index.ts`):** agregar a `ServiceRecord` los campos nuevos `folioPending`,
  `stockDiscounted`, `deliveredByUid/Name`, `cancelledByUid/Name`, `cancellationTimestamp`, `previousStatus`,
  `lastTechnicianUpdateByUid` (hoy entran por el índice `[k: string]: any`).
- **Corte 15 (reglas, `firestore.rules`; verificador del coordinador, ronda 2):**
  - Con el Técnico guardando por el servidor, su `update` directo de `serviceRecords` ya no se usa y se puede cerrar.
    Mientras exista: agregar `stockDiscounted`, `deliveryDateTime`, `folio`, `cardCommission`, `deliveredByUid`,
    `deliveredByName`, `cancellationReason`, `cancellationTimestamp`, `cancelledByUid`, `cancelledByName` y
    `previousStatus` a los campos que no puede tocar, y **prohibirle cambiar el estado de una orden final** (hoy
    `firestore.rules` ~L121-124 solo le impide LLEGAR a Entregado/Cancelado, no SALIR de ellos: así reabría una orden
    cobrada; `completeService` ya lo frena con `ALREADY_CHARGED`, pero la orden queda reabierta).
  - Los permisos finos (`services:edit`, `services:delete`, `finances:delete_entries`, y por tanto `allowDelivered`)
    hoy solo se evalúan en el cliente: las reglas dejan escribir caja y `serviceRecords` a todo el staff. Un Asesor sin
    permiso podría cobrar o cancelar una orden entregada desde devtools. Cerrar en reglas (o mover cobro y
    cancelación a Server Actions con `roleHasPermission`).
  - Bloquear en reglas la edición y cancelación de órdenes con CFDI vigente (BILL-04 pide reglas, no solo código).
  - `system/serviceFolioCounter` ya queda cubierto por `system/*` (`write: false`).
- **Corte 12 (agenda):** `AppointmentDialog.tsx:482` muestra `q.folio || q.id.slice(0,6)` (los primeros 6 del id) y
  `totalAmount` legacy: cambiar a `displayServiceFolio(q)` y al total de `serviceMetrics`/`totalCost`.
- **Corte 16 (pantallas):** en `service-list-card.tsx` el rótulo «sin IVA» de la utilidad solo existe como tooltip
  (`title`) y `sr-only`; D25 pide el rótulo visible.
- **Cortes 13/18 (D28, Mantenimiento):** retirar «Inyectar folios» (`config-mantenimiento-content.tsx:380`): pone
  folios aleatorios `generateTicketId()` y compite con el consecutivo.
- **Corte 7 (vehículos):** `vehiculos/[id]/page.tsx:340` puede usar `displayServiceFolio` (hoy equivalente).
- **Siembra del emulador:** no trae `serviceTypes` y el editor exige tipo en cada trabajo; en QA se agregó uno a mano
  al emulador del carril. Agregarlo a `scripts/dev/seed-emulador.ts`.
- **Facturación (BILL):** flujo de cancelar CFDI (motivo 03 y estado asíncrono) para poder cancelar una orden
  facturada.
- **Orden del historial por folio:** «Folio (Reciente)» ordena como texto: los `RNR-` aleatorios viejos quedan antes
  que los consecutivos. Ordenar por `createdAt` o por el número cuando haya volumen.
- **Producción (dueño, antes del ship):** correr `node scripts/medir-ordenes-cobro.ts` (solo lectura) y mirar en
  especial:
  - «Entregado: pagos frente al total → sin pagos»: cancelarlas devolvería al inventario stock que quizá nunca se
    descontó (sin `stockDiscounted`, `cancelService` devuelve lo de las partidas).
  - «anomalías por orden → <estado abierto>: con movimientos de caja»: cobrarlas duplicaría entradas (sus movimientos
    viejos tienen id aleatorio y la guarda de ids fijos no los ve); y cancelarlas sin entregar no los revierte.
  - Además «Proveedor Externo», cobros duplicados y Canceladas con caja viva. Cualquier corrección, con script en
    dry-run que corre el dueño.
- **Decisión de negocio pendiente (dueño):** `cancelService` también revierte la comisión de terminal (`card_fee`,
  `<id>__fee_<i>__rev`) de una orden entregada. Confirmar si el banco devuelve esa comisión al cancelar; si no la
  devuelve, la reversa debe excluir `origin: 'card_fee'` (cambio de una línea en `cancelService` y su test).

## Para AGENTS.md

- Órdenes: el cobro es SOLO `serviceService.completeService({serviceId, payments, actor})` (transacción, caja con ids
  `<id>__pay_<i>`/`<id>__fee_<i>`, `stockDiscounted`); cancelar es SOLO `cancelService(id, {reason, actor,
  allowDelivered})` (contra-asiento `<id>__rev`, nunca borrar caja). `saveService` nunca entrega ni cancela
  (`protectFinalState`); en una orden cerrada no reescribe partidas, total ni estado (`plan.locked`).
- Folio de órdenes: lo asigna el servidor (`assignServiceFolio`, contador `system/serviceFolioCounter`, `RNR-00001`);
  mostrarlo siempre con `displayServiceFolio`. Un folio existente nunca se cambia.
- Permisos de órdenes: `serviceAbilities(perms, role)` en la UI y en cada handler; el Técnico guarda por
  `saveServiceAsTechnicianAction` (lista blanca `TECHNICIAN_FIELDS`), nunca con `saveService`.
- Utilidad en pantallas de servicios: `serviceMetrics().profit` con rótulo «Utilidad (sin IVA)» y solo con
  `services:view_profits`.
- Un cobro nunca reescribe caja: `completeService` aborta con `ALREADY_CHARGED` si la orden ya trae `deliveredByUid`,
  `stockDiscounted` o `cancellationTimestamp`, o si algún `__pay_i`/`__fee_i` ya existe. No quitar esa guarda.

## Estado del ship

- **Commit:** PENDIENTE (lo hace el coordinador tras verificar).
- **Ship:** PENDIENTE, con el runbook del Corte 20 (no antes de los cortes 10, 13 y 15).
- **Orden:** sin reglas ni índices nuevos; el código va por App Hosting. Antes del ship el dueño corre
  `node scripts/medir-ordenes-cobro.ts` (solo lectura).
