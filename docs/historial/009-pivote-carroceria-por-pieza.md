# 009 · PIVOTE DE DOMINIO: ENDEREZADO Y PINTURA POR PIEZA (15-dic-2026)

**Estado:** construido y verde en el carril A (`plan/2026-12-15-durango-carroceria/A`). **PENDIENTE commit** (lo hace
el coordinador) y **PENDIENTE ship** (runbook del Corte 20). No escribió nada en producción: el script
`seed-carroceria` lo corre el dueño. Corte 9 de `docs/planes/2026-12-15-durango-carroceria.md`, riesgo alto (modelo
de datos de la orden). Decisiones D7, D8, D13 y D27.

## Lo que pidió el dueño

Del plan, verbatim: «que la orden sea de carrocería por pieza, con fecha compromiso en días hábiles, y que lo mecánico
viva detrás del flag». Alcance: `src/lib/business-days.ts` (`addBusinessDaysMX`: lunes a sábado, festivos de la LFT
art. 74, cierres configurables, zona CDMX) con tests. Tipos `serviceLine`, `promisedDeliveryDate`,
`promiseStartedAt`, `bodyworkStage`, `stageLog`; por partida `panel`, `treatment`, `listPrice` y `promoApplied`;
fotos `before` o `after` por pieza. Subestados de carrocería. Pestaña «Carrocería y pintura» en el editor. Lo mecánico
(checklist, kilometraje, próximo servicio, Lista de Precios) detrás de `features.mecanica`. Partida por pieza con el
precio promo de $2,000 con IVA incluido. La fecha compromiso se fija al autorizar. Ticket con piezas y fecha. Lista con
etapa y contador. `functions/src/dashboard.ts` agrupa por línea y pieza. `scripts/seed-carroceria.ts`.

Cubre PIVOT-18, 19, 21 a 25, 27, 28, 32, 38 y los PIVOT-V que tocan la orden; SRV-20, 21 y 24; SHARED-16; CAT-15 y
CAT-18.

Criterios de aceptación: tests de días hábiles (viernes + 7 con sábados hábiles; 16-sep, 25-dic, 1-ene y tercer lunes
de noviembre); la promesa no cambia al volver a guardar; con `features.mecanica=false` no aparece nada mecánico y con
`true` vuelve; ticket verificado con `print-layout-verify`.

D7: $2,000 por pieza, IVA incluido, solo daño reparable, sujeta a valoración. D8: 7 días hábiles de lunes a sábado sin
festivos de la LFT art. 74, contados desde que el cliente autoriza; la fecha queda fija y solo se recalcula con motivo.
D13: `features.mecanica=false`; se conservan código, catálogos e historial. D27: 10 etapas, se retira «Proveedor
Externo», folio RNR.

## Lo construido

Cómo se repartió: la sesión hizo días hábiles, promesa, modelo de datos, editor, pestaña de carrocería, fotos y la QA
en el navegador. Un agente `frontend-next` (Opus) hizo listas, ticket, flag en hoja/cobro/vehículo, checklist y Lista
de Precios. Un agente `backend-api` (Opus) hizo el tablero, el portal, el guardado del Técnico, la tarjeta de cierres y
las pruebas con mutación. Un agente `data-migration` (Opus) escribió el seed. Un verificador Opus independiente revisó
el diff contra los criterios.

### Días hábiles y fecha compromiso (D8, PIVOT-24)
- `src/lib/business-days.ts` (nuevo): `lftHolidays(year)` (1-ene, primer lunes de febrero, tercer lunes de marzo,
  1-may, 16-sep, tercer lunes de noviembre, 25-dic y el 1-oct de transmisión sexenal desde 2024),
  `isBusinessDayMX`, `addBusinessDaysMX(inicio, n, { closures })` y `businessDaysBetweenMX`. Todo sobre llaves de día
  `yyyy-MM-dd` en `America/Mexico_City`; el domingo nunca es hábil y el sábado sí.
- `src/lib/service-promise.ts` (nuevo): `PROMISE_BUSINESS_DAYS` (= `PROMO.maxBusinessDays`, 7),
  `AUTHORIZED_STATUSES = ['Agendado', 'En Taller']`, `computeServicePromise`, `shouldFixPromise` (solo carrocería, solo
  si aún no hay promesa y el estado destino es autorizado), `reschedulePromise` (suma días hábiles a la fecha vigente;
  motivo ≥ 5 letras, 1 a 60 días; lanza `PromiseError`), `promiseStatus` (tono y «Faltan N días hábiles» / «Vence hoy»
  / «Atrasada N»), `hasPromise`.
- `src/lib/bodywork-order.ts` (nuevo): `appendStageLog`, `bodyworkWriteExtras` (al pasar a En Taller sin etapa pone
  Recepción; cada cambio de etapa anexa `{stage, at, byUid, byName}` a `stageLog`; fija la promesa cuando el guardado
  escribe un `status` autorizado y no había promesa) y `deliveryStageExtras` (al entregar, etapa Entrega).
- `src/lib/services/service.service.ts`: `saveService` recibe `actor` y suma `bodyworkWriteExtras` dentro de la
  transacción, con los cierres de `loadWorkshopConfig()`; `completeService` deja la etapa en Entrega;
  `fixServicePromise` (botón «Registrar autorización hoy», idempotente) y `rescheduleServicePromise` (con motivo,
  anexa a `promiseLog`), ambas transaccionales y con `logAudit`. La copia pública del cobro ya no lleva `payments`
  (PIVOT-V20).
- `src/app/(public)/s/actions.ts`: agendar desde el portal es la autorización del cliente; `scheduleAppointmentAction`
  fija la promesa en la misma transacción (con los cierres de `getWorkshopConfig()`), solo en `serviceRecords`.
- `src/lib/server/service-orders.ts`: `saveServiceAsTechnician` anota en `stageLog` el cambio de etapa con el nombre de
  `users/{uid}`; solo le pasa `{ bodyworkStage }` a `bodyworkWriteExtras`, así que el Técnico nunca fija ni mueve la
  promesa. `TECHNICIAN_FIELDS` suma `bodyworkStage`.
- Cierres: `workshopConfig/main.closedDates` (`normalizeClosedDates`, `MAX_CLOSED_DATES`) y `saveWorkshopClosures`
  en `src/lib/workshop/`; tarjeta «Días de cierre» en Opciones › Mi Taller (`config-taller/closed-dates-card.tsx`),
  solo Superadministrador, rechaza domingos, festivos de ley y repetidos.

### Modelo de la orden y de la partida (PIVOT-18, 19, 22, 23; SHARED-16)
- `src/lib/bodywork.ts` (de Corte 2, ampliado): `serviceLineOf` (sin `serviceLine` = mecánica legado),
  `BODY_PANELS` (19), `TREATMENTS` (4; solo `repair_paint` es elegible a promo), `BODYWORK_STAGES` (10),
  `MECHANICAL_SUBSTATUSES`, `LEGACY_SUBSTATUSES`, `ServiceSubStatus`. Copia exacta en `functions/src/shared/bodywork.ts`
  vigilada por `tests/unit/functions-shared.test.ts`.
- `src/types/index.ts`: campos de la orden (`serviceLine`, `bodyworkStage`, `stageLog`, `promisedDeliveryDate`,
  `promiseStartedAt`, `promisedBusinessDays`, `promiseLog`), de la partida (`panel`, `treatment`, `listPrice`,
  `promoApplied`) y del reporte de fotos (`category` con `before`/`after`, `panel`). `SafetyInspection` como objeto
  indexado con `notes` y el helper `safetyPoint` (SHARED-16).
- `src/schemas/service-form.ts`: en carrocería, pieza y tratamiento obligatorios; promo solo en tratamiento elegible y
  a $2,000; «El precio regular no puede ser menor que el precio al cliente.» si `listPrice < sellingPrice`.
- `src/lib/service-record.ts`: `EDITOR_FIELDS` suma `serviceLine` y `bodyworkStage`; `FINAL_LOCKED_FIELDS` suma
  `bodyworkStage` (una orden cerrada no cambia de etapa); `listPrice` redondeado o `null`; `hydrateServiceItems` ya no
  copia el tratamiento a la descripción vacía de una pieza.

### Editor de la orden (PIVOT-19, 21, 25; SRV-20, 21)
- `status-controls-card.tsx`: en carrocería y En Taller, selector «Etapa» con las 10 etapas; en mecánica, subestados de
  `MECHANICAL_SUBSTATUSES` (más el valor legado si la orden lo trae). «Proveedor Externo» sale de las opciones; queda
  solo la etiqueta para mostrar órdenes viejas y el enum de zod para poder volver a guardarlas.
- `BodyworkItemCard.tsx` (nuevo): Pieza, Tratamiento, Descripción, interruptor de promo (fija $2,000 y bloquea el
  precio; apagado o no elegible deja `listPrice = null`), «Precio al cliente (IVA incluido)», «Precio regular
  (opcional)» con el ahorro, materiales y utilidad. Partida nueva por defecto: `newBodyworkItem()` (reparación y
  pintura con promo).
- `service-editor.tsx`: cabecera con etapa «n/10» y fecha compromiso (`BodyworkHeaderSummary`); pestañas Piezas,
  «Carrocería y pintura» (solo carrocería), Recepción y Entrega, y «Servicio Mecánico» solo con `showMechanical`.
  Selector «Línea de servicio» solo en cotización, fuera del modo Técnico y con la mecánica encendida.
- `tabs/tab-bodywork.tsx` (nuevo): línea de 10 pasos, «Etapa actual» y «Pasar a X», «Bitácora de etapas»; tarjeta de
  fecha compromiso con tono, «Cambiar fecha con motivo» (diálogo con vista previa) y «Registrar autorización hoy» para
  órdenes autorizadas sin promesa; historial «Cambios de fecha»; fotos Antes/Después por pieza (hasta 10 por columna).
- `PhotoUploader.tsx`: varias fotos a la vez, recortadas al espacio libre; sin `capture="environment"` (abría la
  cámara en lugar de la galería en el celular). `PhotoReportTab.tsx` filtra por `category` conservando el índice real
  del field array (SRV-21, PIVOT-V04) y sin `as any`. `PhotoReportModal.tsx` borrado (no tenía quien lo abriera).
- `servicios/[id]/page.tsx`: errores por pieza («Pieza #2: Selecciona la pieza.»); el borrador nace en la línea que
  diga `workshopConfig` (carrocería si la mecánica está apagada); handlers de promesa con gate de permiso.
- `tab-inspection.tsx` y `tab-reception-delivery.tsx`: las cargas diferidas quedan tipadas (sin `any`).

### Lo mecánico detrás del flag (D13, PIVOT-27, PIVOT-V10, SRV-24)
Regla única: `showMechanical = config.features.mecanica && serviceLineOf(orden) === 'mechanical'`. Aplicada en el
editor (kilometraje, próximo servicio, pestaña del checklist), `TicketContent.tsx` («PRÓXIMO SERVICIO»),
`PaymentDetailsDialog.tsx` (tarjeta del próximo servicio), `ServiceSheetContent.tsx` (próximo servicio y checklist) y
`vehiculos/[id]/page.tsx` (kilometraje, próximo servicio y columna KM; aquí solo el flag). La Lista de Precios muestra
un aviso con la mecánica apagada. `SafetyChecklist.tsx`: la firma del técnico sale de los datos del técnico, no del
asesor (SRV-24); sin `as any`, también en `GuidedInspectionWizard.tsx`.

### Listas, ticket y hoja (PIVOT-V21, PIVOT-22/23)
- `src/lib/utils.ts`: `getStatusInfo(status, subStatus?, bodyworkStage?)` devuelve ícono de lucide y una variante
  válida de `Badge`; en carrocería y En Taller, la etapa. `service-list-card.tsx`: sin Iconify (el ícono siempre salía
  genérico), chip «n/10 · etapa», barra de avance y contador de la fecha compromiso con `promiseStatus` (cuenta los
  cierres) y `PROMISE_TONE_CLASSES` compartido.
- `TicketContent.tsx`: por pieza, pieza + descripción + tratamiento; «Precio regular» tachado si `listPrice` es mayor;
  «* Promoción por pieza» y al pie la promo y sus condiciones (de `PROMO`); «Entrega comprometida: dd/MM/yyyy».
- `ServiceSheetContent.tsx`: fotos antes/después agrupadas por pieza en el orden del catálogo; el combustible acepta
  '0'…'8' y las etiquetas viejas (PIVOT-21, parte de combustible).

### Lista de Precios (CAT-15, CAT-18, PIVOT-28)
`RequirePermission` con `inventory:view|create|edit` (los mismos del menú) y cada escritura revisa su permiso; fuera
«vía IA» e «IA activa». El módulo se conserva (D13). Con `features.mecanica=false` la página muestra solo el
encabezado y el aviso (retoma del coordinador, abajo).

### Tablero (PIVOT-32)
`functions/src/dashboard-groups.ts` (nuevo, puro): `serviceLineStats` y `panelStats`. `dashboard.ts` agrega a
`system/dashboard_stats` `serviceLineData.totals` (siempre Enderezado y pintura, Mecánica y Ventas POS),
`serviceLineData.byMonth` y `panelData` (de mayor a menor ingreso). `revenue` es lo cobrado con IVA, el mismo dato que
`ingresos`. `financialData` y `operationalData` no cambian.

### Seed (PIVOT-38)
`scripts/seed-carroceria.ts`: siembra 4 `serviceTypes` `carroceria_<treatmentId>` (uno por tratamiento, con
`serviceLine: 'bodywork'`), dry-run por defecto, `--aplicar`, `--revertir <respaldo> --aplicar`, projectId de
`.firebaserc`, autor `claudio` / «Cambios de Claudio», idempotente, conteos antes y después, respaldo en
`~/ranoro-informes`, guarda de carril. Probado en el emulador del carril.

### Arreglos tras el verificador independiente (Opus)
El verificador confirmó los puntos 1, 2, 4 a 11 (días hábiles con bordes de medianoche CDMX y festivos de 2018 a 2036,
promesa fija con mutación, promo, etapas, tablero, copia pública, fotos, ticket, higiene y seed) y refutó en parte el 3
con cuatro defectos BAJOS, arreglados en el corte y medidos otra vez con sus mismos arneses de render:
- La hoja pública pintaba el kilometraje con la mecánica apagada (`ClientInfo` en `ServiceSheetContent.tsx`): ahora
  depende de `showMechanical` (render: `kmBadge: []`).
- El selector «Sub-estado» aparecía en órdenes legado En Taller con la mecánica apagada: `status-controls-card.tsx` lee
  `useWorkshopConfig` y lo condiciona a `features.mecanica`.
- Dos partidas «Otra pieza» compartían la sección de fotos: cada «Otra pieza» lleva su sección y sus reportes guardan
  `itemId` (esquema `photoReportSchema`); la hoja pública las agrupa igual (render: 3 partidas → 3 secciones).
- Nada fijaba «sin `payments` en la copia pública»: la prueba de cobro lo exige (`not.toHaveProperty('payments')`),
  validada por mutación.
Además, de sus riesgos BAJOS: `fixServicePromise` rechaza una cotización (antes solo lo impedía la UI) y
`saveServiceAsTechnician` rechaza una etapa fuera del catálogo o en una orden que no es de carrocería; ambas con prueba
de emulador validada por mutación. El ticket ya no imprime «Entrega comprometida» en una orden cancelada.

### Retoma del coordinador (verificador Opus independiente)
El verificador del coordinador sostuvo el núcleo: días hábiles contra un oráculo de 2024 a 2050, promesa fija al volver
a guardar, precio y cobro, listas blancas, tablero, seed y ticket. Pidió tres arreglos chicos antes de integrar:
1. **Media, anterior al corte (Corte 7):** «Editar vehículo» desde la orden (`[id]/page.tsx` › `handleSaveVehicle`)
   llamaba `inventoryService.addVehicle(data)` sin id. La revisión de placa duplicada encontraba al propio vehículo y
   fallaba con «La placa … ya está registrada en otro vehículo». Ahora pasa por `saveVehicleFromOrder(data,
   editingVehicle?.id)` (nuevo, `src/app/(app)/servicios/lib/order-vehicle.ts`):
   - con id usa `saveVehicle(data, id)`, avisa «Vehículo actualizado» y no toca el vehículo ni el cliente de la orden;
   - sin id sigue creando («Vehículo Creado»).
   Prueba de emulador `tests/emulator/order-vehicle.test.ts` (2): editar con id actualiza el mismo documento y la placa
   sigue en uno solo; sin id, la placa repetida se rechaza y una nueva se crea normalizada. Mutación (`editingId &&
   false`): falla con el mismo error que veía el usuario. Navegador: /servicios/emu-svc-cotizacion como Superadmin →
   aviso «Vehículo actualizado», la orden queda «Sin cambios» y la placa EMU001 sigue en un solo documento.
2. **Baja (criterio 3):** `listadeprecios/page.tsx` con `features.mecanica=false` mostraba también las pestañas y la
   edición. Ahora:
   - con la mecánica apagada solo se ven el encabezado y el aviso, y no se leen los catálogos;
   - mientras carga la configuración aparece un spinner;
   - con la mecánica encendida se ve el editor de siempre (`PricingListEditor`).
   Navegador: con `false`, solo el aviso; con `true`, las pestañas «Vehículos», «Precios Globales» y «Nuevo Grupo», sin
   aviso. El enlace del sidebar (`app-sidebar.tsx:73`, carril B) no se tocó: queda para el Corte 13.
3. **Baja:** `buildPublicData` no copiaba `serviceLine`, así que la hoja y el ticket públicos trataban toda orden como
   mecánica (con el flag encendido, la hoja pública de una orden de carrocería mostraba el kilometraje). Ahora copia
   `serviceLine` en la lista blanca; una orden legado sigue sin línea (`omitEmpty`). Prueba nueva en
   `tests/emulator/service-promise.test.ts`: la de carrocería publica `'bodywork'` y la legado no inventa línea.
   Mutación (`serviceLine: undefined`): falla.

Además se quitó un parpadeo de `service-editor.tsx`: el aviso «Orden de mecánica de antes del cambio a carrocería.»
salía un instante con la mecánica encendida mientras cargaba la configuración. Ahora solo se pinta cuando la
configuración ya cargó (`ready` o `error`).

### Solo desarrollo
`next.config.mjs`: con `NEXT_PUBLIC_USE_EMULATORS=1` (y solo así) `next/image` acepta el host del emulador de Storage
(`dangerouslyAllowLocalIP`). Sin la variable la config queda igual que antes (verificado con node).

## Datos / Pendientes

### QA en el navegador (emulador del carril, `demo-ranoro-c2`)
- Asesor, mecánica apagada: /servicios/nuevo en carrocería, sin selector de línea; la validación nombra la pieza; se
  creó la cotización RNR-00008 con Defensa delantera (promo $2,000) y Cofre (reemplazo $3,500), total $5,500.
- Cotización → En Taller (martes 15-dic): `bodyworkStage 'reception'`, `promisedDeliveryDate '2026-12-23'` (7
  hábiles), `stageLog` con el asesor. Reprogramar +2 con motivo: sábado 26-dic (brinca el 25-dic), `promiseLog` con 1
  entrada. Pasar a Valuación y guardar: la promesa sigue en 26-dic y `promiseStartedAt` igual (**criterio: la promesa
  no cambia al volver a guardar**).
- Fotos: dos fotos de un golpe en «Antes» de Defensa delantera, quitar una y guardar → `photoReports` con
  `{category:'before', panel:'front_bumper', photos: 1}`.
- Técnico: Estado bloqueado, sin «Cambiar fecha con motivo»; pasa a Desarmado y guarda por Server Action →
  `stageLog` con «Tomás Técnico (EMU)», promesa intacta. Con el 24-dic como cierre el contador baja de 9 a 8 días
  hábiles sin mover la fecha fija.
- Flag: con `features.mecanica=false`, una orden legado muestra «Orden de mecánica de antes del cambio a
  carrocería.» sin pestaña mecánica; con `true` vuelven kilometraje, próximo servicio, pestaña «Servicio Mecánico» y
  el selector de línea (**criterio del flag**). El flag se regresó a `false`.
- Lista /servicios?tab=activos: «Etapa 2 de 10: Valuación», barra y «Entrega 26 dic · Faltan 9 días hábiles».
- Ticket: el agente frontend lo midió con el arnés de `print-layout-verify` (`print-measure.mjs`, selector
  `[data-format="receipt"]`, página 3.15 in): carrocería 4 piezas 7.60 × 3.15 in, mecánica 4.81 / 4.19 in, una página,
  texto entre x 6.4 y 220.9 pt de 227 pt (**criterio del ticket**). Evidencia en `/tmp/ranoro-c9-ticket/`.

### Pruebas
Nuevas: `business-days` (viernes + 7, 16-sep, 25-dic, 1-ene, tercer lunes de noviembre, cierres), `service-promise`,
`bodywork-order` (15), `service-form-schema` (7), `dashboard-groups` (5), `status-info` (5), `seed-carroceria` (9),
casos nuevos en `service-record`; emulador: `service-promise` (8 + 1 de la retoma), `order-vehicle` (2, retoma) y un
caso en `service-orders` (etapa del Técnico).
Cada prueba nueva se validó por mutación (35 mutaciones del agente backend; 5 de la sesión: los cierres de
`saveService` y de `fixServicePromise`, los pagos en la copia pública, la cotización en `fixServicePromise` y la etapa
inválida del Técnico; 1 del verificador sobre `hasPromise`), con copia en el scratchpad y restauración comprobada con
`cmp`.

### Gates (15-dic-2026, tras la retoma)
- `npm run typecheck` → 0; `npm run typecheck:functions` → 0.
- `npm test` → 31 archivos y 433 pruebas pasan; 4 archivos y 38 pruebas omitidas (las de emulador).
- `npm run lint` → 0 errores, 122 avisos (todos ya existían; en los archivos del corte quedan 5 preexistentes).
- `npm --prefix functions run lint` → 0; `npm --prefix functions run build` → 0.
- `RANORO_EMULATOR_TESTS=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:8201 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9120
  GCLOUD_PROJECT=demo-ranoro-c2 npx vitest run tests/emulator` → 4 archivos, 38 pruebas pasan.

### Grep-gates
```
grep -rn "Proveedor Externo" src functions/src
  status-controls-card.tsx:37 (etiqueta para órdenes legado), service-form.ts:71 (enum), service-record.ts:358 (comentario)
grep -rn "PhotoReportModal" src                → 0
grep -rn 'capture="environment"' src            → 0
grep -rniE "vía IA|IA activa|gemini|genkit" src functions/src → 0
git diff -U0 | grep -E "^\+.*as any" + archivos nuevos → 0
```

### Ya resuelto en cortes anteriores (no se tocó)
PIVOT-V18 (borrador en modo edición), PIVOT-V03 (el script ya no existe), PIVOT-V17 (la tarjeta del vehículo ya usa
`toWaMe`) y la firma de entrega de PIVOT-21 (ya usa `customerSignatureDelivery`).

### No reproducido / fuera del carril
- **Imprimir el ticket desde la app sale en blanco** (medido por el agente frontend con el arnés): `globals.css` oculta
  `body > *` al imprimir salvo `.printable-content`, y la impresión de Opciones › Ticket (react-to-print) no lo lleva;
  además `@page { size: 80mm auto }` lo ignora Chrome (sale carta; `80mm 297mm` sí da 227 × 842 pt), y la utilidad de
  recibo de 80 mm de `globals.css` (línea 149) mete `@page` dentro de una utilidad de Tailwind: si una clase la usa en
  el código, el CSS generado no se puede leer y la app da 500. Preexistente (está en main). El ticket de una orden no
  tiene botón de imprimir (`TicketPreviewModal` define `handlePrint` y nadie lo llama): se comparte como imagen o por
  WhatsApp. **Pendiente: carril C** (`globals.css`) **y Corte 10** (ticket POS de 80 mm con `print-layout-verify`).

### Para otros cortes
- **Corte 12:** completar la copia pública. `buildPublicData` ya copia `serviceLine` (retoma); faltan la fecha
  compromiso, la etapa, la pieza y el tratamiento de cada partida, las fotos por pieza y `nextServiceInfo` en
  `publicServices`, siempre con lista blanca. El portal y el Técnico hoy no los escriben ahí. Además,
  `vehicle-info-card.tsx:35-53` copia `currentMileage` del vehículo a `mileage` al elegirlo, también en órdenes de
  carrocería.
- **Corte 13 (carril B):** esconder «Lista de Precios» del sidebar con el flag (`app-sidebar.tsx:73`; la página ya
  muestra solo el aviso con la mecánica apagada).
- **Corte 17:** la UI del tablero debe leer `serviceLineData` y `panelData`; `pieData` y `lineData` siguen agrupando por
  el `serviceType` de la orden, que las órdenes nuevas no traen («Servicio General»).
- **Corte de facturación:** `facturapi.ts:123` usa `item.name` (el tratamiento) como concepto, sin la pieza.
- `saveWorkshopClosures` escribe la lista completa sin transacción; dos Superadministradores a la vez pueden perder un
  cambio (la tarjeta relee antes de guardar).
- Avisos del seed: PIVOT-38 proponía otra lista de tipos (se sembró uno por tratamiento); editar un tipo en la
  pantalla de tipos de servicio le cambia el nombre (capitalizeWords) y deja de coincidir.
- **Corte 15 (reglas):** `firestore.rules` (sin cambios aquí) deja al Técnico escribir directo con el SDK web
  `promisedDeliveryDate`, `promiseLog`, `stageLog` y `bodyworkStage`, también en órdenes cerradas si no cambia `status`;
  hoy esa protección solo vive en la app y en la Server Action (lectura del verificador, no medido en el emulador).
- **Corte 12:** las copias públicas viejas que ya traen `payments` los conservan (las escrituras usan `merge: true`);
  limpiarlas con un script cuando se haga la lista blanca. El texto legal de garantía («30 días o 1,000 km»,
  `src/lib/constants/legal-text.ts`) sigue en la hoja pública con la mecánica apagada: es copy al público, lo decide el
  dueño.
- Notas menores (no bloquean): la promesa se calcula con el reloj del equipo que guarda (el editor es cliente); la
  caché de `getWorkshopConfig` del servidor puede tardar en ver un cierre nuevo en las promesas del portal; las fotos de
  una pieza que se borra quedan en `photoReports`; con la mecánica apagada una cotización legado (sin `serviceLine`)
  no se puede pasar a carrocería; `Date.parse` del portal acepta días imposibles (preexistente).

### Decisiones tomadas en el corte (defaults técnicos reversibles)
1. Partida nueva de carrocería = reparación y pintura con promo a $2,000; sin promo, `listPrice = null`.
2. La promesa se fija al pasar a Agendado o En Taller (los dos estados que implican autorización del cliente) y desde
   el portal al agendar; una orden autorizada sin promesa se registra con «Registrar autorización hoy».
3. Reprogramar suma días hábiles a la fecha vigente (no a hoy), entre 1 y 60, con motivo de al menos 5 letras.
4. La etapa inicial (Recepción) la pone el guardado al pasar a En Taller, no el formulario; Entrega la pone el cobro.
5. `bodyworkStage` queda bloqueado en órdenes cerradas (`FINAL_LOCKED_FIELDS`).
6. El selector de línea solo aparece en cotización y con la mecánica encendida; con la mecánica apagada toda orden
   nueva es de carrocería. Sin `serviceLine` = mecánica legado.
7. Fotos por pieza = `photoReports` con `category` before/after y `panel` (no una colección nueva).
8. «Proveedor Externo» sale de las opciones, pero sigue en el enum y en las etiquetas para no romper órdenes viejas.
9. El portal fija la promesa también a una orden de carrocería ya «Agendado» sin promesa cuando el cliente reagenda
   (caso casi imposible: el editor la fija al autorizar).
10. Seed: un `serviceType` por tratamiento del catálogo.
11. D8 se aplica literal: los 7 días hábiles cuentan desde la autorización aunque la cita sea posterior. El verificador
    midió el caso: autoriza el 15-dic con cita el 11-ene → promesa 23-dic y la orden sale «Atrasada» antes de que llegue
    el auto. Si el dueño prefiere contar desde la cita (o desde que el auto entra), es un cambio de una línea en la base
    de `computeServicePromise`; conviene decidirlo antes del Corte 12, que publica la fecha al cliente.
12. El Técnico solo puede guardar una etapa del catálogo y solo en órdenes de carrocería (si no, se rechaza todo el
    guardado); «Registrar autorización hoy» exige que la orden ya esté en Agendado o En Taller.
13. Cada «Otra pieza» tiene su propia sección de fotos (`itemId` en el reporte); las piezas del catálogo se agrupan por
    pieza.
14. (Retoma) «Editar vehículo» desde la orden guarda con el id del vehículo y no cambia el vehículo ni el cliente de la
    orden.
15. (Retoma) Lista de Precios con la mecánica apagada: solo el aviso, sin leer catálogos; spinner mientras carga la
    configuración.
16. (Retoma) `serviceLine` entra a la lista blanca de `publicServices`; el legado queda sin línea.
17. (Retoma) El editor no pinta el aviso de orden legado mientras carga la configuración.

### Estado del ship
- Commit: **PENDIENTE** (coordinador). Ship: **PENDIENTE** (Corte 20). Sube con App Hosting el front y con
  `firebase deploy --only functions` el tablero; no cambia reglas ni índices.
- Tras el ship, el dueño corre el seed: `node scripts/seed-carroceria.ts` (dry-run), luego `--aplicar`, luego dry-run de
  nuevo para ver 0 pendientes. Antes de esto, el editor funciona igual (los tipos del seed solo alimentan catálogos).

## Para AGENTS.md
- **Orden de carrocería (acta 009):** `serviceLineOf(orden)` (sin `serviceLine` = mecánica legado). Lo mecánico se
  muestra solo con `config.features.mecanica && serviceLineOf(orden) === 'mechanical'`.
- **Fecha compromiso (D8):** días hábiles con `addBusinessDaysMX` (`src/lib/business-days.ts`: lunes a sábado, LFT art.
  74, `workshopConfig/main.closedDates`). Se fija una vez (`shouldFixPromise`/`bodyworkWriteExtras`) y solo se mueve con
  `rescheduleServicePromise` (motivo + `promiseLog`). Nunca recalcularla en un guardado.
- **Etapas:** 10 en `BODYWORK_STAGES`; cada cambio anexa a `stageLog` (también el del Técnico por Server Action);
  `bodyworkStage` está en `FINAL_LOCKED_FIELDS`.
- `src/lib/bodywork.ts` tiene copia exacta en `functions/src/shared/bodywork.ts` (test de deriva).
- Fotos por pieza: `photoReports[]` con `category` 'before'|'after' y `panel`; `PhotoReportTab` filtra por categoría.
