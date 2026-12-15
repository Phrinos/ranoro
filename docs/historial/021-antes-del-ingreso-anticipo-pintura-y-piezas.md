# 021 · ANTES DEL INGRESO: VALORACIÓN, ANTICIPO, PINTURA Y PIEZAS; PROMESA DESDE EL INGRESO (15-dic-2026)

**Estado:** construido y verde en el carril D (`plan/2026-12-15-durango-carroceria/D`). **PENDIENTE commit** (lo hace
el coordinador) y **PENDIENTE ship** (runbook del Corte 20). En producción solo se leyó: el simulacro de
`limpiar-copias-publicas.ts --borrar-sin-acceso` (conteos agregados, sin ids ni datos personales). Corte 21 de
`docs/planes/2026-12-15-durango-carroceria.md`, riesgo alto (dinero: anticipo, saldo, reversas y retenciones).
Decisiones D7, D8 (reescrita), D20, D25, D27, D30, D31, D32, D33 y D34.

## Lo que pidió el dueño

Del plan, verbatim: «que la plataforma siga el trabajo real del taller (D8 reescrita, D30–D34): cita de valoración con
anticipo, pintura y piezas, cita de ingreso propuesta por el taller y confirmada por el cliente, y una fecha compromiso
de 7 días hábiles que cuenta desde que el vehículo ingresa.»

Alcance (12 puntos del plan): estado `Autorizado` solo en carrocería; `appointmentKind: 'valuation' | 'intake'`;
promesa desde el ingreso (`shouldFixPromise` solo al pasar a `En Taller`, sin `AUTHORIZED_STATUSES`, el portal no la
fija, `fixServicePromise` = «Registrar ingreso hoy»); anticipo D30 como pago de la orden con el patrón del Corte 10;
cancelación con anticipo D31; pintura y piezas de reemplazo con `supplyStatus`; portal por fase; tarjeta «Antes del
ingreso» y fase en la lista; ticket (también recibo de anticipo) y hoja con anticipo y saldo, medidos; seeds con una
orden por fase; `--borrar-sin-acceso` (D34); corregir «desde la autorización».

Criterios de aceptación: máquina de estados con pruebas; promesa = ingreso + 7 hábiles (ingreso en viernes antes de
festivo); agendar/reagendar no la fija; anticipo con doble clic se cobra una vez; cobro final = total − anticipo;
cancelación sin pintura → contra-asiento, con pintura → retenido en el Resumen, ambas con motivo y auditoría; corte del
día del anticipo lo cuenta y el Resumen no cuenta doble; `/s/{id}` en incógnito por fase sin nada fuera de la lista
blanca; Agenda distingue valoración e ingreso; ticket y hoja medidos; grep-gate; simulacro D34 contra producción.

## Lo construido

### Núcleo puro: `src/lib/bodywork-flow.ts` (nuevo)
- `DEPOSIT_RATE = 0.5`, `depositAmountFor(total)` (`round2`), `DEPOSIT_PAYMENT_METHODS` (Efectivo, Tarjeta,
  Transferencia), `APPOINTMENT_FIELDS`, `AppointmentKind` y `APPOINTMENT_KIND_LABELS` («Valoración», «Ingreso»),
  `SupplyStatus` (`pendiente | pedida | recibida`), `PaintSupply { colorCode, orderedAt, receivedAt }`.
- Dinero: `depositPaymentsOf`, `balancePaymentsOf` (los del cobro final, cuyos ids de caja son `__pay_<i>`),
  `depositPaid` y `hasDeposit` **solo de los pagos `kind: 'deposit'`**, `balanceDue = total − anticipo`,
  `depositShown` (pagos, o `depositAmount` de la copia pública: solo para mostrar), `depositCancellation` (D31).
- Materiales: `paintOf`, `paintOrderedAt`, `paintReceived`, `replacementItems`, `partsReady`, `materialsReady`,
  `intakeBlockers` y `canProposeIntake`.
- Ciclo: `bodyworkPhase` (+ `BODYWORK_PHASE_LABELS`: cotización, cita de valoración, autorizada · preparando pintura y
  piezas, pintura y piezas listas, ingreso propuesto, ingreso confirmado, en taller, entregada, cancelada),
  `bodyworkTransitionError(record, next)` y `selectableStatuses`. `appointmentKindOf`: una cita sin tipo se lee como
  ingreso (agenda, mecánica, datos viejos) salvo la de una orden de carrocería sin anticipo, que es la valoración.

### Tipos y esquema
`src/types/index.ts`: `ServiceItem.supplyStatus`, `Payment.kind: 'deposit'` y `Payment.requestId`; en
`ServiceRecord` `appointmentKind`, `depositAmount`, `depositPaidAt`, `valuationDateTime`, `paint`, `retainedDeposit`;
`Appointment.appointmentKind`. `src/schemas/service-form.ts`: `Autorizado` en el enum de estado y `supplyStatus` en la
partida. `EDITABLE_STATUSES` (`src/lib/service-record.ts`) incluye `Autorizado`; `protectFinalState` aplica
`bodyworkTransitionError` contra la orden leída en la transacción (el editor no se salta el ciclo).

### Promesa desde el ingreso (D8 reescrita)
- `src/lib/service-promise.ts`: `AUTHORIZED_STATUSES` y `promiseWithdrawalEntry` eliminados; `INTAKE_STATUS =
  'En Taller'`; `shouldFixPromise` solo al pasar a `En Taller`.
- `src/lib/bodywork-order.ts`: la promesa y la etapa Recepción se fijan al ingresar; agendar sin anticipo marca
  `appointmentKind: 'valuation'`.
- `fixServicePromise` exige `En Taller` («Registrar ingreso hoy»). El portal ya no fija ni retira promesas.
- `toPublicServiceView` oculta la promesa antes de `En Taller`/`Entregado` (copias viejas).

### Dinero (`src/lib/services/service.service.ts`)
- `registerServiceDeposit(serviceId, { requestId, method, folio?, expectedAmount, actor })`: transacción; mismo
  `requestId` → idempotente (`alreadyRegistered`, sin cobrar otra vez); solo carrocería desde `Cotizacion` o
  `Agendado`; `expectedAmount` distinto del 50 % del total guardado → `TOTAL_MISMATCH` (otra sesión cambió el total);
  caja con ids fijos `<id>__deposit` (`origin: 'service'`) y `<id>__deposit_fee` (`card_fee`), si ya existen →
  `ALREADY_DEPOSITED`; folio obligatorio con tarjeta o transferencia; pasa a `Autorizado`; desde la cita de valoración
  la guarda en `valuationDateTime` y borra los campos de cita; copia pública y `logAudit('Pagar')` (también en el
  reintento).
- `completeService`: carrocería solo desde `En Taller`; cobra `total − anticipo` (tolerancia 0.005; anticipo mayor que
  el total → `TOTAL_MISMATCH`); `payments` = anticipo + pagos del saldo; la caja del saldo sigue en `__pay_<i>`.
- `cancelService`: D31 con `depositCancellation`: sin pintura pedida, contra-asiento de `__deposit` y
  `__deposit_fee` y `depositRefunded: true`; con pintura pedida, sin reversa y `retainedDeposit`. Vale también para
  órdenes entregadas (el saldo recibe su contra-asiento). Bitácora con motivo y el destino del anticipo.
- `updatePaintSupply` (color, pedida, recibida; pedir exige anticipo; desmarcar solo en `Autorizado`),
  `proposeIntake` (rondas y cierres del taller; `intakeBlockers` → `NOT_READY`; `Agendado` + `intake` +
  `Sin Confirmar`), `withdrawIntakeProposal` (regresa a `Autorizado`). Todo en transacción y con bitácora.
- `onActiveServicesUpdate` incluye `Autorizado`; `isActiveOnDay` (`service-search.service.ts`) también.

### Reportes (D31: retenido como ingreso del día de la cancelación)
- `src/lib/finance-metrics.ts` y su copia exacta `functions/src/shared/finance-metrics.ts`: `retainedDepositOf` y
  `retainedDepositMetrics` (ingreso sin costo, comisión del anticipo). Retoma del coordinador: lo retenido se acota
  a lo que de verdad se cobró como anticipo (`min(Σ pagos kind:'deposit', retainedDeposit)`) y solo cuenta en una
  orden `Cancelado` con `paint.orderedAt` y sin `depositRefunded`; un `retainedDeposit` escrito a mano o sin pago no
  suma ingreso ni comisión.
- `src/lib/finance-reports.ts`: fila «Anticipo retenido — Orden #… (cancelada)» en Movimientos por
  `cancellationTimestamp`; `MonthSummary.retainedDeposits` y `retainedDepositCount`, con IVA separado.
- `finance.service.onCancelledServicesInRange` + `useReportServices` (une sin duplicar ids); «Anticipos retenidos
  (cancelaciones)» en el Resumen mensual, insignia en Movimientos, sin acción de cancelar sobre la fila retenida.

### Portal `/s/[id]` y acciones (`src/app/(public)/s/actions.ts`)
Agendar solo la valoración (desde `Cotizacion` o `Agendado` sin anticipo; con anticipo responde «La fecha de ingreso
la propone el taller…»); confirmar vale para las dos (D33); rechazar el ingreso regresa a `Autorizado`, cancelar la
valoración a `Cotizacion`; ninguna toca promesas. La lista blanca (`src/lib/public-service.ts`) suma solo
`appointmentKind`, `depositAmount` y `depositPaidAt`. El portal muestra cada fase («Agenda tu cita de valoración»
con «Revisamos color y piezas; se deja anticipo del 50 %», «Autorizada · preparando pintura y piezas» con anticipo y
saldo, «Confirmar ingreso» / «Rechazar esta fecha», fecha compromiso solo desde el ingreso).

### Editor, listas, agenda
- `pre-intake-card.tsx` (nuevo): anticipo (50 %, «Registrar anticipo», saldo, «Ver recibo»), pintura (confirmación al
  pedirla: desde ahí el anticipo ya no se devuelve), piezas de reemplazo (abasto por partida), ingreso (lo que falta
  según `intakeBlockers`, «Proponer ingreso», «Retirar propuesta de ingreso»). Con cambios sin guardar bloquea anticipo
  y propuesta. Diálogos nuevos `deposit-dialog.tsx` (llave por apertura, guarda de doble clic) y
  `propose-intake-dialog.tsx`.
- `[id]/page.tsx`: permisos en el handler (`abilities.charge` para el anticipo; editar y no Técnico para pintura e
  ingreso), relectura tras cada acción y sincronía de `status`/`appointmentDateTime` con la fila de guardados.
- `status-controls-card.tsx` usa `selectableStatuses` (cada opción deshabilitada con su razón);
  `cancel-service-dialog.tsx` avisa D31 con el monto; `PaymentDetailsDialog` cobra el saldo (Total / Anticipo /
  Saldo), bloquea saldo negativo y entrega sin pagos si el saldo es $0.
- Lista y tablero con la fase; Agenda con «Valoración» (violeta) e «Ingreso» (azul cielo) y selector «Tipo de cita»
  (valoración por defecto); limpieza de citas huérfanas no toca órdenes con anticipo.

### Impresos
`ServiceSheetContent.tsx` (anticipo y saldo; promesa solo desde el ingreso; cláusula D31 si la orden lleva anticipo),
`legal-text.ts` (cláusula 3: 7 días hábiles «desde que mi vehículo ingresa al taller, ya con la pintura y las piezas
listas», sin festivos ni cierres; `DEPOSIT_TERMS.full` y `.short`; se conserva el aviso de revisión legal D17),
`TicketContent.tsx` («RECIBO DE ANTICIPO» sin entregar; entregada con anticipo y «Pago del saldo»).
**Hallazgo de paso:** la hoja impresa salía EN BLANCO (3 hojas sin texto: `globals.css` oculta `body > *` al
imprimir y el portal no usaba `.printable-content`); se arregló en el componente sin tocar `globals.css`.

### Scripts
- `scripts/dev/seed-emulador.ts`: 10 órdenes `emu-cr-*`, una por fase (cotización, valoración, autorizado,
  materiales, ingreso propuesto, ingreso confirmado, en taller, entregado, cancelada retenida, cancelada devuelta) con
  caja consistente y copias públicas de `toPublicServiceData`; una copia sin acceso por categoría de D34. Las citas
  futuras (valoración e ingresos) caen en rondas del horario (12:00, 13:00, 14:00).
- `scripts/seed-carroceria.ts`: **sin cambios** (desviación del punto 10, ver Decisiones).
- `scripts/limpiar-copias-publicas.ts --borrar-sin-acceso` + `scripts/lib/public-copy-access.ts` (clasificación pura
  `classifyPublicCopy`, igual a `getPublicService`): simulacro por defecto; con `--aplicar`, respaldo JSON completo
  (0600, fuera del repo) antes, borrado por copia con precondición `lastUpdateTime`, `auditLogs` `Eliminar` de
  `claudio` / «Cambios de Claudio», conteos antes y después; `--revertir <respaldo>` recrea solo lo que falta
  (`Restaurar`). Los modos borrar y limpiar no se combinan.
- `scripts/medir-ordenes-cobro.ts`: `Autorizado` editable; `__deposit*` en órdenes abiertas y el anticipo retenido
  en caja salen como «esperado desde el Corte 21», no como anomalía.

## Medición en producción (solo lectura, D20)

`RANORO_CARRIL_A_PRODUCCION=1 node scripts/limpiar-copias-publicas.ts --borrar-sin-acceso` (sin `--aplicar`;
informe de agregados en `~/ranoro-informes/limpiar-copias-publicas-borrado-2026-12-15T19-53-03-750Z.json`):

| Categoría | Copias | Estado de la copia | Última escritura | Con firma |
|---|---|---|---|---|
| Sin orden (nadie la reclama) | 306 | otro 95, Agendado 59, Cotizacion 50, En Taller 45, Entregado 40, Cancelado 17 | 2025-06 a 2026-04 | 43 |
| Duplicada (su orden tiene otro enlace vigente) | 93 | Cotizacion 61, En Taller 32 | 2026-04 a 2026-05 | 0 |
| Vieja en el id de una orden con otro `publicId` | 24 | En Taller 23, Cotizacion 1 | 2025-10 | 0 |
| Huérfana (su `serviceId` ya no existe) | 8 | En Taller 4, Cotizacion 3, Entregado 1 | 2025-10 a 2026-07 | 0 |
| Enlace compartido / id no aceptado | 0 | | | |

`publicServices`: 1,227 (count del servidor = leídas); abren el portal 796; **sin acceso 431** (= las 431 del Corte
12). Las 431 llevan campos fuera de la lista blanca. Nada se escribió.

## Verificación

- Gates (cierre tras la retoma, 15:15): `npm run typecheck` 0; `npm run typecheck:functions` 0; `npm run lint` 0
  errores (40 avisos previos, ninguno nuevo); `npm --prefix functions run lint` 0; `npm --prefix functions run build`
  0; `npm test` 44 archivos / 638 pruebas (7 archivos / 72 de emulador omitidos sin emulador; primer cierre: 633).
- Emulador del carril (c4, `RANORO_EMULATOR_TESTS=1`): 7 archivos / 72 pruebas, con `tests/emulator/service-deposit.test.ts`
  (10 pruebas: 50 % y caja del día con comisión una vez; doble clic con la misma llave y dos llaves a la vez; total
  cambiado en otra sesión → `TOTAL_MISMATCH`; mecánica/sin total/cerrada; sin anticipo no entra a `En Taller`; sin
  pintura y piezas → `NOT_READY`; propuesta, rechazo en portal → `Autorizado`, retiro; confirmar → `En Taller` fija
  promesa; saldo = total − anticipo y `TOTAL_MISMATCH` al cobrar el total; cancelación sin pintura → `__deposit__rev`
  y `__deposit_fee__rev`; con pintura → `retainedDeposit` sin reversa; entregada con pintura → revierte el saldo y
  retiene el anticipo; desde `En Taller` no regresa). `service-promise`, `public-portal` y `service-orders` se
  ajustaron al contrato nuevo.
- Mutaciones (copia en el scratchpad, restaurada con `cmp` idéntico): anticipo siempre devuelto; sin idempotencia por
  `requestId`; saldo que ignora el anticipo; el anticipo no pasa a `Autorizado`; sin la guarda `expectedAmount`;
  `depositPaid` con `depositAmount` suelto. Las seis tumban al menos una prueba. Agente C: 7 mutaciones del
  clasificador D34, todas atrapadas.
- Unitarias nuevas o ampliadas: `bodywork-flow` (18), `public-copy-access` (24, contra el `getPublicService` real),
  `service-promise` (ingreso viernes 13-nov-2026 17:30 CDMX con el lunes 16 festivo → `2026-11-23`; viernes 18-dic →
  `2026-12-28`), `bodywork-order`, `service-orders`, `finance-reports` (corte del día del anticipo con tarjeta: entra
  2,000 y comisión 81.2 una vez; Resumen al entregar sin doble conteo; retenido 2,000 con IVA 275.86 y neto 1,724.14
  solo el día de la cancelación), `public-service`, `service-lists-ranges`.
- Script D34 en el emulador: simulacro 4 sin acceso de 20; `--aplicar --limit 2` y el resto (respaldo por corrida);
  tercera corrida 0; `--revertir` recrea 2 y repetirlo «ya existen»; `auditLogs` de `claudio`: Eliminar 4, Restaurar 2.
  `medir-ordenes-cobro.ts` en el emulador: sin anomalías.
- Impresos, primera medición (13:49–13:50, `/tmp/c21B/mediciones.md`): hoja carta antes del cambio 26.5 in con 3 hojas
  sin texto. Quedó vieja: `ServiceSheetContent` cambió a las 14:22 y `TicketContent`/`TicketPreviewModal` a las 14:08.
- **Impresos sobre el código final** (retoma del coordinador, 15:08–15:11; arnés `print-measure.mjs` de
  print-layout-verify, emuladores c4 con `emu:seed`):
  - Hoja de servicio (`/s/emu-pub-cr-<fase>` en el Next del carril, selector `.printable-content`, carta): Autorizado
    con anticipo y saldo 15.78 in → 2 hojas; En Taller 24.35 in → 3 hojas; Entregado 25.79 in → 4 hojas. Todas
    carta vertical 612×792 pt, ancho 8.5 in, con texto en cada hoja. Márgenes mínimos del texto: izquierda 1.12 in,
    derecha 1.03 in, arriba 0.84 in y abajo 1.01 in, lejos de la banda no imprimible. El arnés sale con código 1 porque
    la hoja fluye en varias páginas, como se espera. Montos: Autorizado total $3,800, anticipo $1,900 y saldo al
    entregar $1,900; En Taller $5,500 / $2,750 / $2,750, con fecha compromiso; Entregado $4,000 / $2,000 / saldo
    $2,000, con fecha compromiso y firma de entrega. PDF: `/tmp/c21D/print/hoja-autorizado.pdf`,
    `hoja-en-taller.pdf` y `hoja-entregado.pdf`.
  - Ticket 80 mm: copia APFS en `/tmp/c21D/print-harness` (ya borrada). Su ruta efímera `ztest/ticket/[id]` (copia
    en `/tmp/c21D/print/arnes-ticket-*.tsx.txt`) leía la orden real del emulador con el Admin SDK y montaba el
    `TicketContent` real dentro de `.printable-content` con la clase de recibo, con `@page 80mm 297mm`, en el puerto
    3104. Selector `[data-format="receipt"]` y `--page-in 3.15x11.69`.
    - Recibo de anticipo Autorizado: 7.28 in. Recibo de anticipo En Taller: 8.10 in, con «Entrega comprometida».
      Entregada con anticipo y «Pago del saldo»: 7.47 in.
    - Ancho 3.15 in (302 px = 80 mm), una hoja de 227×842 pt cada uno, salida 0. Texto de 0.09 in a cada lado y la
      línea más larga cabe.
    - Contenido: «RECIBO DE ANTICIPO», TOTAL, anticipo con fecha y método, «SALDO AL ENTREGAR» y la cláusula D31.
    - PDF: `/tmp/c21D/print/ticket-autorizado.pdf`, `ticket-en-taller.pdf` y `ticket-entregado.pdf`.
    - Rasterizadas para revisión visual: `ticket-autorizado-1.png` y `hoja-autorizado-1.png`.
- **Portal `/s/{id}` en contexto aislado de Chrome** (sin sesión ni caché; retoma, 15:12), una captura de página
  completa por fase en `/tmp/c21D/portal/`:
  - `portal-1-cotizacion` («Agendar valoración», anticipo estimado).
  - `portal-2-valoracion` («Cita de valoración por confirmar», con confirmar, cambiar y cancelar).
  - `portal-3-autorizado` («Autorizada · preparando pintura y piezas», anticipo $1,900 y saldo).
  - `portal-4-ingreso-propuesto` (jueves 17-dic 13:00, con «Confirmar ingreso» y «Rechazar esta fecha»).
  - `portal-5-en-taller` (ingresó el sábado 12-dic → compromiso lunes 21-dic, 7 días hábiles).
  - `portal-6-entregado` (ingresó el martes 8-dic → miércoles 16-dic) y `portal-6b-entregado-ticket-publico`: el
    ticket público mide 302 px y muestra el anticipo sin método ni folio de pago.
  - En las seis, el HTML completo (con la carga RSC) no trae `customerPhone`, el teléfono sembrado, `payments`, métodos
    de pago, `depositByName`/`depositByUid`, `valuationDateTime`, `retainedDeposit`, `depositRefunded`, folios de pago
    ni `color`.
  - La fecha compromiso solo aparece en En Taller y Entregado. Consola sin errores ni avisos.
- Retoma, pruebas reforzadas:
  - `tests/unit/public-service.test.ts`: la orden de prueba lleva `retainedDeposit: 1500` y `depositRefunded: true`
    (con 0 y false, publicarlos por error pasaba como «sin dato»), y la lista privada suma `valuationDateTime`.
  - Prueba nueva: lo retenido o devuelto no se publica aunque venga escrito como texto.
  - Mutación del mismo archivo: con la lista blanca abierta a esas claves y casos número/booleano, 3 fallos. El
    mutante mínimo (solo los nombres en `PUBLIC_ORDER_FIELDS`) pasaba 14/14 con las dos fixtures, porque el saneado
    por defecto descarta lo que no es texto; con la prueba de texto, 1 fallo. Con `valuationDateTime` en la lista,
    3 fallos.
  - `tests/unit/finance-metrics.test.ts`: describe nuevo de anticipo retenido acotado, 4 pruebas: tope al pagado, un
    999,999 forjado da 2,000, sin pago 0; sin pintura, devuelto, `Autorizado` o `Entregado` dan 0; métricas
    forjadas con ingreso 2,000 y comisión 81.2.
  - Mutaciones de `retainedDepositOf` (copia en el scratchpad, restaurada con `cmp` idéntico, y la copia de functions
    idéntica): sin tope al pagado, 2 fallos; sin exigir pintura, 2; sin `depositRefunded`, 1; cualquier estado, 1.
- Verificador Opus independiente del diff de dinero: sin cobro doble ni doble conteo; 8 hallazgos (ver abajo).
- QA en navegador del editor (agente Opus, escritorio 1366 y móvil 390, datos comprobados en Firestore): ver abajo.

### QA del editor en navegador (emulador c4, 13:55–14:40)
Veredicto: dinero y datos sin defectos. R1 anticipo (asesor en móvil desde cotización y en escritorio desde la
valoración; superadmin en una cotización nueva): 50 %, folio exigido con tarjeta o transferencia, doble y triple clic
→ un pago `deposit`, un `__deposit` (y `__deposit_fee` con tarjeta), una auditoría, `valuationDateTime` guardado. R2
pintura (aviso al pedirla), pieza recibida, «Proponer ingreso» deshabilitado con razones y con cambios sin guardar,
propuesta en `Agendado`/`intake`/`Sin Confirmar`. R3 portal: confirmar y rechazar (vuelve a `Autorizado` con el
anticipo intacto); sin teléfono, método, folio, `requestId`, autor ni color. R4 `En Taller` fija la promesa (23-dic
desde el martes 15); el saldo solo acepta total − anticipo. R5 cancelación devuelta (`__deposit__rev` y
`__deposit_fee__rev`) y retenida. R6 Agenda: Valoración (violeta) e Ingreso (azul cielo); «Nueva cita» con tipo. R7
Resumen «Anticipos retenidos (cancelaciones)» $3,900 (2 órdenes), servicios sin anticipos, Movimientos rotulados,
totales iguales con y sin ligados. R8 Técnico sin anticipo ni propuesta. `expectedAmount` probado con dos sesiones
reales (móvil con $1,000 abierto, escritorio sube el total a $4,000 → «El total de la orden cambió…», nada escrito;
el reintento registra un solo pago de $2,000).

Hallazgos de QA: H-1 (fila de botones de estado de 415 px desbordaba a 448 px en 390 y cortaba los diálogos) y O-2
(«Cancelar orden» salía de la tarjeta en 1366): ARREGLADOS con `flex-wrap` en `status-controls-card.tsx`. H-2
(encabezado fijo del editor de 449–550 px en móvil tapaba la tarjeta): ARREGLADO, fijo solo desde `xl`
(`service-editor.tsx`). H-3 (el portal de una cancelada decía «Anticipo recibido» sin saber si se devolvió):
ARREGLADO, no se muestra en canceladas. H-5 (texto «cuando la pintura y las piezas estén listas» tras rechazar con
todo listo): ARREGLADO. Los cinco re-medidos en navegador. H-4 (el editor no escucha la orden: tras una respuesta en
el portal sigue mostrando la propuesta): MITIGADO, «Retirar propuesta» relee la orden y se detiene si el cliente ya
respondió; el listener en vivo queda pendiente. O-1: el selector ofrece `En Taller` desde `Autorizado` sin pintura ni
piezas (el plan solo exige el anticipo): para el dueño. Capturas e informe en `/tmp/c21QA/`.

### Grep-gates
- `grep -rn "AUTHORIZED_STATUSES" src/` → 0.
- `grep -rniE "se autoric|que autoric|desde que autoriz|desde la autoriz|desde tu autoriz" src/` → 0 (se corrigieron
  también `closed-dates-card.tsx`, `workshop/client.ts`, `business-days.ts`, `types/index.ts` y un comentario de
  `service.service.ts`).
- `grep -rn "promiseWithdrawalEntry" src/ tests/` → 0.

## Hallazgos del verificador (estado)

1. **Anticipo distinto al que vio el cajero** (total cambiado en otra sesión) — ARREGLADO: `expectedAmount` y
   `TOTAL_MISMATCH`; la página relee la orden. Prueba de emulador y mutación.
2. **Total por debajo del anticipo no se puede entregar** — SIN CAMBIO, decisión del dueño (abajo). Hoy el cobro y el
   diálogo lo bloquean con aviso; no se mueve dinero.
3. **Cancelar una orden ENTREGADA retiene el anticipo si la pintura se pidió** — es D31 al pie de la letra; lo confirma
   el dueño (abajo).
4. **El cron del tablero no cuenta los anticipos retenidos** — pendiente del Corte 15 (`functions/src/dashboard.ts`
   es archivo caliente ajeno); el Resumen y Movimientos sí lo cuentan.
5. **`depositAmount` suelto contaba como anticipo** — ARREGLADO: el dinero y las puertas leen solo los pagos
   `kind: 'deposit'`; `depositShown` queda para mostrar la copia pública. La bitácora ya no dice «devuelto con
   contra-asiento» si no había caja que revertir.
6. **`/facturar` timbra órdenes no entregadas** (con el recibo de anticipo en mano) — del Corte 14 («solo timbran
   órdenes Entregadas»); verificar al integrar.
7. **El aviso previo de cancelación usa la orden en pantalla** — bajo; el aviso posterior dice lo que de verdad pasó.
8. **`seed-carroceria.ts` sin órdenes** — desviación anotada (Decisiones).

## Decisiones tomadas (defaults técnicos reversibles)

- La pintura va por acción transaccional con bitácora (`updatePaintSupply`), no por el formulario: `paint.orderedAt`
  decide dinero (D31). Pedirla exige anticipo; desmarcar solo en `Autorizado`.
- `supplyStatus` de las piezas de reemplazo se edita en la partida (autoguardado), sin acción aparte, para no chocar
  con la fusión de `serviceItems`.
- El ingreso solo se cita con «Proponer ingreso» y se quita con «Retirar propuesta» o el rechazo del portal; el
  selector de estado no los suple. Desde `En Taller` la orden no regresa.
- Anticipo: Efectivo, Tarjeta o Transferencia; folio obligatorio con tarjeta o transferencia; ids fijos
  `__deposit`/`__deposit_fee`; bitácora también en el reintento; `expectedAmount` contra el total guardado.
- Cobro final: tolerancia 0.005 (como el Corte 10); con saldo $0 se entrega sin pagos («Entregar sin cobro»).
- Cancelación: D31 se aplica también a órdenes entregadas; el contra-asiento del anticipo incluye su comisión
  (consistente con el Corte 6); devolver el anticipo no pide un permiso extra a quien puede cancelar.
- Al cobrar el anticipo desde una valoración agendada, la cita pasa a `valuationDateTime`.
- El dinero (saldo, devoluciones, puertas del ciclo) se lee solo de los pagos `kind: 'deposit'`; `depositAmount` es
  copia para el portal y el ticket.
- Anticipo retenido: ingreso por `cancellationTimestamp` (suscripción nueva), IVA separado, rotulado; acotado a la suma
  de los pagos `kind: 'deposit'` y solo en `Cancelado` con pintura pedida y sin devolución (retoma del coordinador).
- El ticket se midió con `@page 80mm 297mm` (alto fijo) en el arnés, porque `80mm auto` es inválido; la app no cambia.
- La promesa se oculta en la vista pública antes del ingreso (copias viejas).
- Una cita sin tipo se lee como ingreso, salvo la de carrocería sin anticipo (valoración: así la tratan las acciones).
- `isActiveOnDay` incluye `Autorizado` (lista del día y tablero, una sola regla).
- Citas nuevas de la Agenda: valoración por defecto.
- «Retirar propuesta de ingreso» relee la orden antes de llamar al servidor y se detiene si cambió (el editor no
  escucha la orden en vivo).
- El encabezado del editor es fijo solo desde `xl`; la fila de acciones de estado se acomoda en varias líneas.
- El portal no muestra anticipo ni saldo en una orden cancelada (la copia pública no sabe si se devolvió).
- **`scripts/seed-carroceria.ts` sin órdenes**: siembra el catálogo `serviceTypes` de producción; meterle órdenes por
  fase serían datos inventados en producción (D20). Las fases viven en `scripts/dev/seed-emulador.ts`.
- D34: el simulacro no guarda respaldo (llevaría datos personales); el respaldo solo con `--aplicar`.

## Para el dueño (decisiones de dinero que el plan no detalla; no bloquean el corte)

1. **Total menor que el anticipo** (D30 dice que el anticipo no se recalcula): hoy la orden no se entrega hasta
   corregir piezas. Opciones: (a) entregar y devolver el excedente con un movimiento de caja propio; (b) impedir al
   guardar que el total baje del anticipo; (c) dejarlo así. Recomendación: (a).
2. **Cancelar una orden ya entregada** con la pintura pedida retiene el anticipo como ingreso (D31 literal) y solo
   revierte el saldo. Si cancelar una entregada debe anular la venta completa, se revierte también `__deposit`.
   Recomendación: anular completa (cancelar una entregada es corregir un cobro, no un cliente que se retira).
3. **`En Taller` sin pintura ni piezas** (QA O-1): el selector lo permite con solo el anticipo, como dice el plan, y
   eso arranca los 7 días. Opciones: dejarlo como atajo (hoy) o exigir `materialsReady`. Recomendación: exigirlo salvo
   «Registrar ingreso hoy» con motivo.
4. **43 copias públicas «sin orden» llevan firma del cliente**: tras `--borrar-sin-acceso --aplicar`, el respaldo JSON
   es su único registro; guardarlo.

## Pendientes para otros cortes

- **Corte 15 (reglas y cron):** campos que el Técnico y el cliente no escriben: `depositAmount`, `depositPaidAt`,
  `depositByUid`, `depositByName`, `paint`, `retainedDeposit`, `depositRefunded`, `appointmentKind`,
  `valuationDateTime`, `intakeProposedAt`; caja `__deposit*` solo de quien cobra. En `functions/src/dashboard.ts`,
  traer también las órdenes por `cancellationTimestamp` y sumar `retainedDepositMetrics` (ya en la copia de functions).
- **Corte 17 (tablero):** «Ingresos del día» de `dashboard/page.tsx` no suma el anticipo retenido del día.
- **Corte 8 (sitio):** publicar la regla D31 en los términos del sitio (`DEPOSIT_TERMS.full` de `legal-text.ts`).
- **Corte 14 (facturación):** solo timbran órdenes `Entregado` (hallazgo 6); el CFDI de anticipo no está en el plan.
- **Corte 16 (rediseño):** la tarjeta «Antes del ingreso» y los diálogos usan los componentes que ya existían. El
  editor no escucha la orden en vivo (QA H-4): un `onSnapshot` tras el `getDoc` que refresque `savedRecord` y la
  tarjeta sin pisar el formulario. El movimiento de caja del saldo (`__pay_0`) no guarda el folio; el del anticipo sí.
- **Carril C / layout:** el `<title>` del portal dice «Aguascalientes» (`src/app/layout.tsx`); el ticket de la orden no
  se imprime desde el navegador, hoy se comparte como imagen. Lo midió la retoma; todo es previo al corte y está en
  archivos ajenos:
  - `pageStyle: "@page { size: 80mm auto }"` de Opciones › Ticket (`config-ticket-content.tsx`) es CSS inválido: Chrome
    lo descarta y saca carta 8.5×11 (`/tmp/c21D/print/probe-size-auto.pdf`). Un alto fijo (`80mm 297mm`) sí da 80 mm.
  - Los `@utility print-format-receipt` y `print-format-letter` de `globals.css` rompen la compilación del CSS en cuanto
    un componente los nombra, porque Tailwind anida un selector dentro de `@page`.
  - El ticket deja 0.09 in (2.3 mm) de texto a cada lado; en una térmica de 72 mm imprimibles se cortaría el borde.
- **Corte 19 (QA):** recorrido 11 (valoración → anticipo con doble clic → pintura → piezas → propuesta → confirmación
  → ingreso → entrega con saldo) con las órdenes `emu-cr-*`.
- **Corte 20 (runbook, tras el ship):** `node scripts/limpiar-copias-publicas.ts --borrar-sin-acceso` (simulacro:
  431) → `--aplicar --limit 5` → `--aplicar`; después la limpieza de vigentes; verificar con
  `node scripts/medir-portal-agenda.ts` (0 sin acceso). Reversa: `--revertir <respaldo> --aplicar`. Antes del ship no
  se corre: el portal viejo abre cualquier copia.
- Observación: `scripts/medir-ordenes-cobro.ts` no tiene la guarda de carril (solo lee; sin exportar el emulador va a
  producción).

## Para AGENTS.md

- Carrocería: ciclo `Cotizacion → Agendado (valoración) → Autorizado (anticipo) → Agendado (ingreso) → En Taller →
  Entregado`. Reglas puras en `src/lib/bodywork-flow.ts`; el editor no se salta el ciclo (`bodyworkTransitionError` en
  `protectFinalState`). Anticipo, pintura, propuesta y retiro del ingreso solo por sus acciones de `serviceService`.
- Dinero del anticipo: solo de `payments` con `kind: 'deposit'` (`depositPaid`); `depositAmount` es copia para
  mostrar (`depositShown`). Caja `<orden>__deposit` / `__deposit_fee`; el saldo sigue en `__pay_<i>` sobre
  `balancePaymentsOf`. Cancelación D31 con `depositCancellation`; el retenido se reporta por `cancellationTimestamp`.
- La fecha compromiso se fija solo al pasar a `En Taller` (D8 reescrita); el portal nunca la fija.

## Estado del ship

- **Commit:** PENDIENTE (coordinador). **Ship:** PENDIENTE (runbook del Corte 20). Viaja con las reglas del Corte 15
  (los campos nuevos siguen abiertos al personal hasta entonces).
- **Orden:** código (App Hosting) → reglas del Corte 15 → `limpiar-copias-publicas.ts --borrar-sin-acceso` (dueño).
- Sin migración de datos: el pivote no está en producción; no hay órdenes `Autorizado` ni anticipos que convertir.
