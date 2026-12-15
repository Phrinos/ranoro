# 012 · PORTAL `/s/[id]`, AGENDA Y LISTAS OPERATIVAS (15-dic-2026)

**Estado:** construido y verde en el carril A (`plan/2026-12-15-durango-carroceria/A`). **PENDIENTE commit** (lo hace
el coordinador) y **PENDIENTE ship** (runbook del Corte 20). No escribió nada en producción: allí solo leyó los permisos
del rol Asesor (metadato, sin datos personales). Corte 12 de `docs/planes/2026-12-15-durango-carroceria.md`, riesgo alto
(datos personales públicos). Decisiones D2, D3, D4, D7, D8, D9, D13, D17 y D27.

## Lo que pidió el dueño

Del plan, verbatim: «que el cliente vea su orden de carrocería sin ver de más, y que la agenda reciba sus citas.»
Alcance: «`buildPublicData` con lista blanca (etapa, fecha compromiso, fotos, piezas y folio; sin `workshopInfo`).
`/s/[id]` con su `error` y `not-found`. Acciones de `/s`: cancelar regresa la orden a Cotizacion; la cita llega a la
Agenda. `ServiceSheetContent`: etapas y fecha compromiso, desglose por pieza, textos legales de carrocería y garantía de
6 meses tomada de `BUSINESS`. Agenda: rondas sin tope, CDMX, `agenda:manage`, horario de D4, fusión con órdenes
Agendadas (D27).»

Cubre SRV-15, SRV-19, SRV-26, SRV-29, SRV-30, SRV-36, SRV-39, SRV-V04; PIVOT-13, PIVOT-17, PIVOT-26, PIVOT-29;
AUTH-07 a AUTH-10, AUTH-20, AUTH-21, AUTH-27, AUTH-V01; SHARED-17, SHARED-23, SHARED-31, SHARED-V01; CAT-V03;
WEB-27, WEB-28; SEC-06 (portal).

Criterios de aceptación: `/s/{id}` en incógnito muestra Durango, etapa, fecha compromiso y piezas, y nada fuera de la
lista blanca; prueba de la lista blanca; una cita pedida desde el portal aparece en `/agenda`.

## Reproducción con el código previo (antes de arreglar)

- **AUTH-V01 / SRV-V04** (reproducido en navegador, emulador del carril, código de `HEAD`): una cotización agendada
  desde `/s/{id}` para el 17-dic quedó `Agendado` con `appointmentDateTime`, y `/agenda` (asesor) no la mostró: la
  agenda vieja solo escuchaba la colección `appointments`.
- **SHARED-V01** (reproducido leyendo el código de `HEAD`): `ServiceSheetContent` recibía `onCancelAppointment` y se lo
  ignoraba; `StatusCard` recibía un `handleCancelAppointment` interno que llamaba la Server Action y solo mostraba un
  toast, sin recargar la página. Además la acción dejaba la orden en `Cancelado` (terminal) mientras el texto prometía
  «puedes volver a agendar».
- **CAT-V03** (reproducido leyendo `git show HEAD:src/lib/services/service.service.ts`, líneas 231-234: el error del
  listener del historial del vehículo llamaba `callback([])`) y fijado con prueba + mutación (abajo).

## Lo construido

### Copia pública con lista blanca (PIVOT-17, SRV-15, SEC-06 portal)
- `src/lib/public-service.ts` (nuevo, puro): `PUBLIC_ORDER_FIELDS` (folio, línea, estado y subestado, etapa de
  carrocería, fecha compromiso y sus días, nombre del cliente, asesor y su firma, `vehicleIdentifier` (sin `vehicleId`
  desde la retoma), fechas, cita, partidas,
  total, recomendaciones, condiciones del vehículo, objetos del cliente, gasolina, fotos, firmas del cliente),
  `PUBLIC_MECHANICAL_FIELDS` (kilometraje, próximo servicio, checklist de seguridad: solo órdenes mecánicas o legacy),
  `PUBLIC_SYSTEM_FIELDS` (serviceId, isPublic, fechas de sistema, campos de factura). Sanitiza cada partida (pieza,
  tratamiento, precio de lista, promo) y cada foto. `toPublicServiceData` arma la copia; `stalePublicFields` lista lo
  que sobra en una copia vieja; `toPublicServiceView` es lo único que llega al navegador; `PUBLIC_WORKSHOP_FIELDS` /
  `toPublicWorkshop` recortan la config del taller (sin correo ni textos internos).
- Fuera de la copia: teléfono y correo del cliente, pagos, notas, `workshopInfo`, `originalQuoteItems`, insumos,
  costos. Nunca se borra un campo de la lista blanca por estar ausente en la orden (no se pierde una firma).
- `service.service.ts`: `buildPublicData` usa la lista blanca y borra lo sobrante al reescribir; `saveService`,
  `completeService`, `fixServicePromise` y `rescheduleServicePromise` actualizan la copia (la fecha compromiso ya se
  publica; antes la copia no la llevaba). `src/lib/server/service-orders.ts` (`saveServiceAsTechnician`) igual.

### Portal `/s/[id]` (SRV-26, SRV-39, WEB-28, SHARED-17, SHARED-31)
- `page.tsx` es server component: decodifica y valida el id (`isSafePublicId`, `/^[a-zA-Z0-9_-]{3,80}$/`), lee la
  copia con Admin SDK (`src/lib/server/public-service.ts`, `server-only`) y la config del taller, y pasa solo vistas
  recortadas. Sin `getPublicServiceData` (la Server Action que escribía «auto-repair» en cada visita) ni `getDoc`
  anónimo duplicado. `error.tsx` con `reset()` y `not-found.tsx` propio con la dirección de Durango.
- `public-service-portal.tsx` (cliente): firmar, agendar, confirmar y cancelar llaman las Server Actions y luego
  `router.refresh()`; avisos en la propia página (no depende de toasts: el `Toaster` raíz es del Corte 14). El ticket
  (`TicketPreviewModal`) se carga con `next/dynamic` solo para órdenes entregadas.
- `ServiceSheetContent.tsx` reescrito sin `forwardRef` ni Server Actions importadas: encabezado con folio, cliente con
  nombre bien capitalizado y sin teléfono, «Etapa N de 10» con la lista de etapas, fecha compromiso con «Entrega en N
  días hábiles o menos desde tu autorización», desglose por pieza con «Promoción por pieza» y precio de lista tachado,
  totales con IVA, tarjetas de firma (recepción y entrega) con sus cláusulas, pestaña «Fotos», checklist solo en
  mecánica, pie con `<address>` (Catalino Herrera 205, Durango; teléfono solo si existe), horario de D4, mapa y redes
  con íconos SVG locales (`social-icons.tsx`; sin `@iconify`). Pestaña «Cotización Original» retirada (SHARED-17).
  Imágenes de hosts no configurados en `next.config` van `unoptimized` (una foto externa tumbaba el portal entero).
  Bloque de facturación solo si `features.facturacion`.

### Acciones de `/s` (SRV-19, SHARED-V01, AUTH-V01, SRV-V04)
- `src/app/(public)/s/actions.ts` transaccional (Admin SDK): `scheduleAppointmentAction` (solo `Cotizacion` o
  `Agendado`; valida día y ronda con `checkAppointmentInstant` y los cierres del taller; deja `Agendado` +
  `appointmentStatus: 'Sin Confirmar'` y fija la fecha compromiso si toca), `confirmAppointmentAction`,
  `cancelAppointmentAction` (solo desde `Agendado`; regresa a `Cotizacion` y retira cita y fecha compromiso),
  `saveSignatureAction` (data URL PNG ≤ 500,000 caracteres; recepción en `En Taller`/`Entregado`, entrega solo en
  `Entregado`; nunca sobrescribe). Cada acción reescribe la copia pública con la lista blanca y deja `auditLogs` con
  `userName: 'Cliente (portal)'` (agendar, confirmar, cancelar y firmar; las dos últimas desde la retoma).
- Solo atiende el enlace vigente de la orden (`isCurrentPublicLink`, retoma): una orden con `publicId` no se toca por
  otra copia. La orden de una copia se resuelve con `orderOfPublicCopy` (`serviceId`; si falta, la orden cuyo
  `publicId` es el enlace; si no, el mismo id), igual en la página que en las acciones.

### Horario y selector de citas (PIVOT-29, WEB-27, SHARED-23)
- `src/lib/appointment-slots.ts`: rondas de 60 min de 12:00 a 19:00 derivadas de `BUSINESS.hours` (D4), días de cita =
  días hábiles de D8 (lunes a sábado sin feriados LFT) menos `closedDates`, máximo 180 días, hora siempre en CDMX.
- `AppointmentScheduler.tsx`: calendario en `es-MX`, hoy habilitado si quedan rondas futuras, domingos/feriados/cierres
  deshabilitados, botones por ronda; sin `as any`.

### Textos legales (PIVOT-13, PIVOT-26)
- `src/lib/constants/legal-text.ts`: condiciones de ingreso de carrocería (autorización de enderezado y pintura, objetos
  de valor, 7 días hábiles fijos desde la autorización, texto de promo desde `PROMO`), condiciones de ingreso mecánicas
  (órdenes legacy), `WARRANTY_CONDITIONS` desde `BUSINESS.warranty.text` (6 meses en pintura y mano de obra, D9) y las
  frases de firma. Encabezado: pendiente de revisión legal (D17). Fuera «30 días o 1,000 km».

### Agenda (AUTH-07 a AUTH-10, AUTH-21, AUTH-27, AUTH-V01, PIVOT-29)
- Fusión D27: `onScheduledServicesUpdate` (órdenes `Agendado`) + citas de `appointments` en
  `src/app/(app)/agenda/lib/agenda-entries.ts` (`buildAgendaEntries`, sin duplicar por `relatedServiceId` /
  `relatedQuoteId`; órdenes sin fecha en su tarjeta). Placa desde el vehículo, la orden o su `vehicleIdentifier`.
- Rondas sin tope (todas las citas de la ronda se ven), «Otros horarios» para citas fuera de ronda, día en CDMX,
  listener por rango (±7 días) con `onError`, cupo contado en vehículos distintos (sin % de ocupación).
- Diálogo: «Ninguna cotización» ya no vincula la primera, limpiar campos borra con `deleteField`, vehículo temporal con
  marca/modelo/año (`appointment-form.ts`); búsqueda por placa exacta o prefijo normalizado (límite 20) en vez de
  bajar todos los vehículos.
- `agenda:manage` gatea «Nueva cita», editar, confirmar, cancelar y eliminar en UI y en los handlers, con
  `ConfirmDialog` para cancelar/eliminar. La tarjeta de una orden Agendada «Sin Confirmar» trae «Confirmar»
  (`serviceService.confirmScheduledAppointment`, transaccional, con copia pública y bitácora).
- Código muerto fuera: `TIME_SLOTS`, `STATUS_DOT`, `onLegacyAgendaUpdate`, `getAppointmentById`,
  `onAppointmentsUpdate`; en `personnel.service.ts`: `onPersonnelUpdate`, `onPersonnelUpdatePromise`, `savePersonnel`,
  `onAreasUpdate`, `saveArea`, `deleteArea` (AUTH-20).

### Listas operativas (SRV-29, SRV-30, SRV-36, CAT-V03)
- Activos, historial y cotizaciones: callback de error con aviso ámbar y «Reintentar» (el spinner ya no se queda);
  límites de día y rangos en CDMX con helpers puros (`historyQueryBounds`, `historyPresetRange`, `dayQueryBounds`,
  `isActiveOnDay` en `service-search.service.ts`) y re-suscripción al cambiar de día.
- Búsqueda por folio o placa en toda la historia (`searchServicesByFolioOrPlate`) con su sección «Encontradas por folio o
  placa en toda la historia».
- `onServicesForVehicleUpdate` ya no vacía el historial del vehículo ante un error (CAT-V03).
- `vehicle-info-card.tsx` copia el kilometraje solo en órdenes mecánicas.
- `capitalizeWords` (`src/lib/utils.ts`) reconoce letras con acento (antes «martínez» salía «MartíNez»).

### Script para las copias públicas viejas
- `scripts/limpiar-copias-publicas.ts` (patrón `script-produccion-seguro`): dry-run por defecto, `--aplicar`,
  `--limit N`, `--revertir <respaldo.json>`; proyecto desde `.firebaserc`; aborta en un carril sin
  `FIRESTORE_EMULATOR_HOST`; borra de cada `publicServices/*` los campos fuera de la lista blanca (y los mecánicos en
  órdenes de carrocería) con precondición `lastUpdateTime`, respaldo previo (0600, fuera del repo), `auditLogs` como
  `claudio` / «Cambios de Claudio», conteos antes/después y nunca imprime ids ni datos personales. Lo corre el dueño
  **después** del ship del Corte 12 (con el código viejo, la acción «auto-repair» volvería a copiar campos).

## Medición en producción (solo lectura, D20)

- `appRoles` (Firebase MCP, proyecto `ranoro-jm8l0`): el rol **Asesor no tiene `agenda:view` ni `agenda:manage`**; el
  Técnico tampoco. La página `/agenda` sigue abierta con `services:view`, pero tras el ship el Asesor no podrá crear,
  confirmar ni cancelar citas hasta que el script del Corte 13 le dé `agenda:manage` (el plan lo tiene en su alcance).
- No se contaron campos de las copias públicas en producción: ese conteo por campo lo da el dry-run del script del
  dueño.
- **Retoma del coordinador**: `RANORO_CARRIL_A_PRODUCCION=1 node scripts/medir-portal-agenda.ts` (solo lectura,
  agregados; informe `~/ranoro-informes/medir-portal-agenda-2026-12-15T18-01-17-619Z.json`):
  - **Órdenes 796; copias públicas 1,227.** Con `publicId` igual a su id: 48 (todas con copia). Con `publicId`
    distinto: 748 (todas con su copia vigente). **24 de esas 748 conservan además una copia VIEJA en
    `publicServices/{id de la orden}`**: el caso del punto 2 de la verificación. Ninguna orden sin `publicId`, ninguna
    con un `publicId` inválido y ningún `publicId` compartido por dos órdenes.
  - Copias por tipo: 524 vigentes con `serviceId`; **272 vigentes SIN `serviceId`**; 306 sin `serviceId` y sin orden
    (ni por `publicId` ni por id); 93 duplicadas de una orden que tiene otro enlace vigente; 24 viejas en el id de la
    orden; 8 huérfanas (su `serviceId` ya no existe). Con el código viejo, las acciones del portal fallaban en las
    272 vigentes sin `serviceId` («El servicio asociado ya no existe»: buscaban la orden con el id del enlace). Ahora
    se resuelven por `publicId`, y la primera escritura les pone `serviceId`. Las 431 que no son vigentes
    (306 + 93 + 24 + 8) ya no abren el portal; siguen guardando datos hasta que corra el script (quita lo que no está en la lista blanca)
    y se pueden leer con el SDK hasta que el Corte 15 cierre la regla. Borrarlas es decisión del dueño.
  - **`appointmentDateTime` como Timestamp: 0** en `appointments` (1 cita, en texto) y 0 en `serviceRecords` (26 en
    texto). La consulta por rango de texto de la Agenda no pierde ninguna cita; no hace falta relleno.

## Verificación

### Gates (finales, después de la retoma del coordinador)
- `npx tsc --noEmit` → exit 0; `npx tsc --noEmit -p functions/tsconfig.json` → exit 0.
- `npm test` → 42 archivos pasan | 6 omitidos; 574 pruebas pasan | 62 omitidas (las de emulador).
- Emulador del carril (`RANORO_EMULATOR_TESTS=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:8201 GCLOUD_PROJECT=demo-ranoro-c2 npx
  vitest run tests/emulator`) → 6 archivos, 62 pruebas pasan.
- `npm run lint` → 0 errores, 44 avisos (ninguno en archivos del corte; `eslint` sobre los archivos tocados → exit 0).
- `functions`: `npm run lint` exit 0, `npm run build` exit 0 (sin cambios en `functions/`).
- `node --check` de `medir-portal-agenda`, `limpiar-copias-publicas` y `normalizar-placas` → exit 0.
- Humo tras la retoma (`npm run dev:emu`, 3002): `/s/emu-svc-entregado` sirve el portal y el HTML no contiene
  `"vehicleId"`, teléfono, técnico ni queja del cliente; `/s/no-existe-xyz` → `not-found` propio.

### Pruebas nuevas o cambiadas
- Unitarias: `appointment-slots` (9), `public-service` (12: llaves exactas escritas a mano para carrocería, mecánica
  y partidas, lista blanca del taller y `isCurrentPublicLink`),
  `capitalize-words` (3), `service-listeners` (2: CAT-V03 y SRV-29), `agenda-entries` (18), `agenda-appointment-form`,
  `service-lists-ranges`, `service-search`.
- Emulador: `tests/emulator/public-portal.test.ts` (11; la retoma sumó la copia vieja en el id de la orden y la copia
  vigente sin `serviceId`, y la bitácora de confirmar y firmar: lectura del servidor con lista blanca e ids inválidos; agendar en
  ronda con copia pública y auditoría; horas y días inválidos sin escritura; cancelar regresa a cotización, registra
  la fecha retirada en `promiseLog` y permite reagendar; reagendar retira el subestado de cita legado; límite por
  enlace; reglas de firma; `saveService` limpia la copia vieja y conserva la firma; el taller confirma la cita desde la
  Agenda). Unitaria nueva: `rate-limit` (3). `service-promise.test.ts` del
  Corte 9: fechas fijas de diciembre cambiadas por rondas válidas futuras y la copia pública ahora debe llevar la fecha
  compromiso (antes la prueba exigía que no).

### Mutaciones (copias en `/tmp/c12A-mut`, restauradas con `cp` y verificadas con `cmp`)
- Reponer `callback([])` en el error del historial del vehículo → falla la prueba CAT-V03.
- Agregar `'customerPhone'` a `PUBLIC_ORDER_FIELDS` → fallan 3 pruebas de `public-service`.
- Cancelar a `'Cancelado'` en vez de `'Cotizacion'` → falla 1 prueba del emulador.
- (Revisión) Contar «Completada»/«No se presentó» como citas abiertas → falla 1 prueba de `agenda-entries`; quitar la
  comparación de día → falla 1.
- (Revisión) No escribir la entrada de `promiseLog` al cancelar → falla 1 prueba del emulador; límite de 12 → 100 →
  falla 1; aceptar cualquier `http(s)` en fotos → fallan 2 de `public-service`.
- (Retoma, copias en `/tmp/c12A-mut2`) Lista blanca: `technicianName` → 2, `customerComplaints` → 2, `notes` de la
  partida → 2, `vehicleId` → 3. Sin el chequeo de enlace vigente en las acciones → 1; en la lectura → 1; sin
  `portalAudit` al confirmar → 1; al firmar → 1; sin la búsqueda por `publicId` en `orderOfPublicCopy` → 1.

### QA en navegador (emulador del carril, `npm run dev:emu` en 3002, contextos aislados)
- `/s/{orden de carrocería En Taller}` con una copia vieja sembrada con teléfono, pagos, notas y `workshopInfo`: el HTML
  servido no contiene ninguno; se ven la dirección de Durango, el horario, «Etapa 4 de 10: Enderezado», la fecha
  compromiso, Cofre y Defensa delantera con «Promoción por pieza» y un nombre con acentos bien capitalizado. Firma de
  recepción: guardar vacío muestra el error en línea; trazada, queda registrada.
- Móvil 390 px correcto. `/s/no-existe-xyz` → `not-found` propio (`noindex`); id mal codificado → 400.
- Cotización: calendario en español, domingos y 25-dic/1-ene deshabilitados, rondas 12:00–19:00; agendada el 17-dic
  15:00 → «Cita por confirmar» y fecha compromiso; **en `/agenda` (asesor) aparece en la ronda de 15:00 con su folio
  RNR**, «Sin confirmar: 1», «1 vehículo» (criterio cumplido). Cancelar desde el portal → vuelve a cotización y la
  agenda la quita en vivo.
- Orden mecánica legacy entregada: firma de entrega con la garantía de 6 meses, «Ver ticket» abre el ticket por import
  dinámico; consola sin errores.

### Script en el emulador
- Dry-run con datos del seed: 0 copias por limpiar. Con 2 copias viejas sembradas (una de carrocería con teléfono,
  pagos con `Timestamp`, `workshopInfo`, kilometraje y firma; una mecánica con teléfono y kilometraje): dry-run contó
  teléfono 2, pagos 1, `workshopInfo` 1, kilometraje 1; `--aplicar` escribió 2 y el después dio 0; la de carrocería
  perdió el kilometraje y la mecánica lo conservó; la firma se conservó; segunda corrida 0 (idempotente); respaldo
  0600; `--revertir` restauró todo, `Timestamp` incluido. Sin variables del emulador, el guardián del carril aborta.

### Grep-gates
```
$ grep -rn "getPublicServiceData" src tests scripts | wc -l
       0
$ grep -rn "cancelAppointmentAction\|@/app/(public)/s/actions" src/components | wc -l
       0
$ grep -rn "@iconify" src/components/shared/ServiceSheetContent.tsx "src/app/(public)/s" | wc -l
       0
$ grep -rn "30 días" src/lib/constants/legal-text.ts src/components/shared/ServiceSheetContent.tsx | wc -l
       0
$ grep -rn "OriginalQuoteContent" src | wc -l
       0
$ grep -rnw "TIME_SLOTS\|onLegacyAgendaUpdate\|onPersonnelUpdate\|onAreasUpdate" src | wc -l
       0
$ grep -rn "Aguascalientes" src/components/shared/ServiceSheetContent.tsx src/lib/constants/legal-text.ts "src/app/(public)/s" | wc -l
       0
$ grep -rn "customerPhone\|payments\|\"notes\"\|internalNotes" src/lib/public-service.ts | wc -l
       0
$ grep -rn "as any" <archivos nuevos y reescritos del corte> | wc -l
       0
$ git diff HEAD | grep -c "^+.*as any"      # el diff quita más de 20 y no agrega ninguno
       0
$ git diff HEAD --name-only -- src/types/index.ts src/lib/permissions.ts firestore.rules storage.rules firestore.indexes.json src/app/globals.css src/app/layout.tsx package.json package-lock.json functions src/components/layout | wc -l
       0
```
El único `workshopInfo` que queda en `service.service.ts` es el comentario que explica por qué se borra. `<Toaster`
sigue montado solo en `src/app/(app)/AppClientLayout.tsx` (igual que en `HEAD`; el raíz es del Corte 14).

### Revisión independiente (agente `security-reviewer`, Opus, solo lectura) y lo que se hizo con cada hallazgo
Sin fugas de teléfono, pagos, notas, uids ni bitácoras en el HTML/RSC del portal, ni escritores que salten la lista
blanca. Siete hallazgos, todos medidos por el revisor (función pura o emulador) o leídos:

1. **Media — la cita del portal desaparecía de `/agenda`** si la orden ya tenía ligada una cita no cancelada
   (p. ej. la de valoración ya «Completada» de otro día). **Arreglado:** `buildAgendaEntries` solo oculta la orden si
   una cita **abierta** (Pendiente o Confirmada) apunta a ella **el mismo día de CDMX**. Pruebas nuevas (valoración
   atendida, «No se presentó», cita abierta de otro día) y dos mutaciones que las rompen. Marcar «Completada» la cita
   al crear la orden desde «Iniciar» queda fuera (es de `servicios/[id]/page.tsx`, Cortes 3/6).
2. **Media — la fecha compromiso publicada puede quedar antes de la cita** (cita a 19-ene, promesa 23-dic). Es D8
   literal (7 días hábiles desde la autorización; el Corte 9 decidió que agendar es autorizar) y el acta 009 (punto 11)
   ya lo dejó como **decisión del dueño, no bloqueante**. No se cambió la regla: va como pregunta en el reporte
   (recomendación: contar desde el día de la cita o desde que el auto entra; es una línea en la base de
   `computeServicePromise` y la cláusula de `legal-text.ts`).
3. **Baja — la regla deja leer la copia cruda sin login** (`firestore.rules`, `get: if true` en `publicServices`):
   hasta que corra el script, las copias viejas siguen entregando teléfono y pagos a quien tenga el enlace y use el SDK.
   `firestore.rules` es archivo caliente de los Cortes 7, 11 y 15: **va al Corte 15** (`allow get: if isStaff()` y
   `keys().hasOnly([...])` en escritura). Correr el script justo después del ship.
4. **Baja — el taller no podía confirmar la cita de una orden.** **Arreglado:** `serviceService.confirmScheduledAppointment`
   (transacción, copia pública y bitácora) y botón «Confirmar» en la tarjeta de la orden en `/agenda`, gateado con
   `agenda:manage` en UI y handler. Prueba de emulador; verificado en navegador (portal → agenda → confirmar → el portal
   muestra «Cita confirmada»).
5. **Baja — fotos de cualquier dominio llegaban al portal** (un pixel de rastreo le daría la IP del cliente a otro
   dominio). **Arreglado:** `projectStorageUrl` solo acepta archivos del Storage del proyecto (bucket actual y el
   `appspot.com` viejo) o del emulador de Storage; las firmas en URL, igual. Prueba y mutación.
6. **Baja — la fecha compromiso cambiaba sin motivo en la orden** al cancelar y reagendar desde el portal.
   **Arreglado:** cancelar agrega a `promiseLog` una entrada «retirada» (`newDate: null`, `promiseWithdrawalEntry`) y el
   editor la pinta como «→ retirada». `promiseLog` no viaja a la copia. Prueba de emulador y mutación.
7. **Baja — acciones del portal sin límite.** **Arreglado:** `createRateLimiter` (`src/lib/rate-limit.ts`, en memoria
   por instancia): 12 escrituras por enlace cada 10 minutos. Pruebas unitarias y de emulador; mutación.

Riesgo de datos señalado: firmas viejas en base64 sin prefijo se habrían ocultado en el portal. **Arreglado sin medir
producción:** la lista blanca reconoce el base64 de PNG/JPEG por su cabecera y lo publica como data URL. Preexistente
arreglado: reagendar dejaba `subStatus: 'Confirmada'` con la cita nueva «Sin Confirmar»; ahora retira el subestado de
cita legado (prueba de emulador). Preexistente que queda: `readOrder` acepta una copia no canónica (un enlace viejo a
`{serviceId}` actualiza su propia copia, no la de `main.publicId`).

### Retoma del coordinador (verificador Opus independiente: CONFIRMADO, sin fugas medidas)
Defectos que pidió cerrar antes de integrar, y lo hecho:

1. **La prueba de la lista blanca no podía fallar** (comparaba contra la propia lista). Ahora compara
   `Object.keys(data).sort()` con una lista escrita a mano en la prueba (carrocería y mecánica) y las llaves de cada
   partida; el ejemplo trae `customerComplaints`, `technicianName`, `serviceItems[].notes` y `vehicleId` como datos que
   no deben salir. Mutaciones (copia en `/tmp/c12A-mut2`, restaurada y verificada con `cmp`): `technicianName` o
   `customerComplaints` en la lista → fallan 2 pruebas cada una; publicar `notes` de la partida → fallan 2; reponer
   `vehicleId` → fallan 3.
2. **`readOrder` aceptaba copias que no son la vigente de la orden.** `isCurrentPublicLink`: si la orden tiene
   `publicId` y el enlace es otro, «no encontrado», en las acciones y en la página. Prueba de emulador (la copia vieja
   en el id de la orden no lee, no agenda, no confirma, no cancela y no escribe bitácora; el enlace vigente sí; la orden
   vieja sin `publicId` entra por su id) y mutaciones en acciones y lectura (falla 1 cada una). La medición destapó las
   272 copias vigentes sin `serviceId` (ver Medición): sin resolverlas, el cambio las habría dejado en 404, así que
   `orderOfPublicCopy` las resuelve por `publicId` (prueba de emulador y mutación: falla 1). **/facturar** devuelve el
   id de la orden a quien tenga folio y total (`findTicketAction`): va al Corte 14.
3. **`vehicleId` viajaba a la copia** sin que el portal lo usara: fuera de `PUBLIC_ORDER_FIELDS` (ahora es un campo
   sobrante que el script quita). `scripts/normalizar-placas.ts` contaba las copias por `vehicleId`: ahora las cuenta
   por su orden (`publicId` o el id de la orden).
4. **Confirmar y firmar desde el portal no dejaban bitácora:** ahora llaman `portalAudit` (pruebas de emulador y
   mutaciones: falla 1 cada una).
5. **Fechas de cita como Timestamp:** 0 en producción (ver Medición); nada que rellenar.
6. Anotado en Pendientes: «Confirmar mi cita» del cliente; garantías viejas en `terminos` y la landing (Corte 8);
   `TicketPreviewModal` con `@iconify/react` (Corte 18).

`scripts/limpiar-copias-publicas.ts` ahora resuelve cada copia como el portal (`serviceId`; si falta, la orden por
`publicId`), para que las 272 vigentes sin `serviceId` se limpien con la línea correcta de su orden y su bitácora
apunte a ella. Probado en el emulador con una copia sin `serviceId` de una orden de carrocería: se quitaron el
teléfono y el kilometraje, la bitácora quedó en la orden correcta y el `vehicleId` de las copias del seed también salió.

## Hallazgos del corte (estado por id)

| Id | Estado |
|---|---|
| SRV-15 | Cerrado: la copia lleva fotos, condiciones, objetos, gasolina, firmas y factura; checklist y kilometraje solo en mecánica. Pagos y vehículo embebido fuera a propósito. |
| SRV-19 | Cerrado: cancelar refresca y regresa a cotización; el texto dice que se puede reagendar. |
| SRV-26 | Cerrado en el portal (`/s/[id]/error.tsx`, `not-found.tsx`); `/servicios/[id]` ya los tenía (Corte 6). |
| SRV-29 | Cerrado: listeners con `onError`, aviso y «Reintentar». |
| SRV-30 | Cerrado: días y rangos en CDMX con helpers puros. |
| SRV-36 | Parcial: folio y placa en toda la historia; nombre del cliente e id corto siguen sobre el rango cargado. |
| SRV-39 | Cerrado: lectura en servidor, sin auto-repair ni `getDoc` duplicado; sin WhatsApp ni iconify; ticket por import dinámico. |
| SRV-V04 | Reproducido y cerrado (fusión de la agenda). |
| PIVOT-13 | Cerrado (textos de carrocería y garantía de 6 meses); revisión legal D17 pendiente del dueño. |
| PIVOT-17 | Cerrado (lista blanca + prueba + script de limpieza). |
| PIVOT-26 | Cerrado: etapas, fecha compromiso y promo; bloques mecánicos solo en órdenes mecánicas. |
| PIVOT-29 | Cerrado: rondas de D4 desde `BUSINESS.hours`; sin 08:30/13:30 ni % de ocupación. |
| AUTH-07, AUTH-08, AUTH-09, AUTH-10 | Cerrados. |
| AUTH-20 | Cerrado en `personnel.service` y agenda; `archivePersonnel` queda (lo usa `staff-list-tab`). |
| AUTH-21 | Cerrado en agenda; `roles-content` y `ROLE_COLORS` son del Corte 18. |
| AUTH-27 | Cerrado (gate `agenda:manage` en UI y handlers + `ConfirmDialog`); requiere el script del Corte 13 antes de usarse en prod. |
| AUTH-V01 | Reproducido y cerrado. |
| SHARED-17 | Cerrado (pestaña retirada). |
| SHARED-23 | Cerrado (hoy habilitado, `es-MX`). |
| SHARED-31 | Cerrado (SVG locales). |
| SHARED-V01 | Reproducido y cerrado. |
| CAT-V03 | Reproducido y cerrado (prueba + mutación). |
| WEB-27 | Cerrado (horario de fuente única). |
| WEB-28 | Cerrado en `ServiceSheetContent`; el portal aún importa `TicketPreviewModal` de `(app)` por `next/dynamic`. |
| SEC-06 (portal) | Cerrado. |

## Decisiones tomadas (defaults técnicos reversibles)

1. Rondas de una hora de 12:00 a 19:00 (la última termina a las 20:00, cierre de D4), derivadas de `BUSINESS.hours`.
2. Días de cita = días hábiles de D8 menos `closedDates`; el mismo día se puede agendar solo en rondas futuras; máximo
   180 días adelante.
3. La lista blanca conserva nombre del cliente, campos de factura y datos de recepción (`vehicleId` salió en la
   retoma: el portal no lo usa); los campos
   mecánicos solo van en órdenes mecánicas o legacy. Un campo de la lista blanca ausente en la orden no se borra de la
   copia (para no perder firmas).
4. El portal lee en el servidor con Admin SDK; sin lectura anónima desde el navegador ni escritura «auto-repair».
5. Cancelar desde el portal: `Agendado` → `Cotizacion`, retirando cita, subestado de cita y fecha compromiso, con
   auditoría «Cliente (portal)».
6. Avisos en la página del portal en vez de toasts (el `Toaster` raíz es del Corte 14).
7. Facturación en la hoja solo con `features.facturacion` (texto y enlace sin cambios: Corte 14).
8. La garantía de 6 meses (D9, único texto) se muestra también en órdenes mecánicas legacy; sus condiciones de ingreso
   mecánicas se conservan para esas órdenes.
9. Íconos de redes como SVG locales; imágenes de hosts no configurados sin optimizador.
10. La config del taller que llega al navegador se recorta a `PUBLIC_WORKSHOP_FIELDS` (sin correo).
11. Agenda: búsqueda por placa exacta o prefijo (antes «contiene»), «Otros horarios» para citas fuera de ronda, rondas
    pasadas de hoy permitidas en la agenda interna (clientes sin cita), cupo sin tope ni índices nuevos.
12. La prueba del Corte 9 `service-promise` se actualizó: la copia pública ahora publica la fecha compromiso.
13. Una orden se esconde en la agenda solo si una cita abierta (Pendiente/Confirmada) ligada a ella cae el mismo día de
    CDMX; si no, se pintan las dos.
14. Fotos y firmas en URL solo del Storage del proyecto (bucket actual y `appspot.com`) o del emulador; base64 sin
    prefijo con cabecera PNG/JPEG se publica como data URL.
15. Límite del portal: 12 escrituras por enlace cada 10 minutos, en memoria por instancia (sin colección nueva).
16. Cancelar desde el portal registra la fecha retirada en `promiseLog` (`newDate: null`), y reagendar retira el
    subestado de cita legado.
17. D8 se mantiene literal aunque el portal ya publique la fecha (decisión del dueño pendiente, acta 009 punto 11).
18. (Retoma) Solo el enlace vigente de una orden abre el portal y sus acciones; una copia sin `serviceId` se resuelve por
    el `publicId` de la orden; una copia sin orden o con `publicId` compartido da «no encontrado».
19. (Retoma) `vehicleId` fuera de la copia pública; confirmar y firmar desde el portal también se auditan.

## Runbook del Corte 20 y tareas del dueño

0. **Decisión del dueño (D8, no bloquea el código):** la fecha compromiso cuenta desde que el cliente agenda, aunque la
   cita sea posterior, y el portal ya la publica (cita 19-ene → promesa 23-dic). Opciones: (a) dejar D8 literal; (b)
   contar desde el día de la cita; (c) desde que el auto entra (En Taller). Recomendación: (b) o (c), antes del ship.
1. Antes o junto con el ship: el script del Corte 13 da `agenda:manage` al Asesor (medido: hoy no lo tiene).
2. Después del ship (código nuevo sirviendo): desde el árbol principal, `node scripts/limpiar-copias-publicas.ts`
   (dry-run; revisar conteos por campo) y luego `node scripts/limpiar-copias-publicas.ts --aplicar`. Respaldo e informe
   en `~/ranoro-informes`; reversa con `--revertir <respaldo.json> --aplicar`.
3. Revisión legal (D17) de `src/lib/constants/legal-text.ts` antes de publicar los textos.

## Pendientes para otros cortes

- **Corte 13:** script de `agenda:manage` para el Asesor (bloquea el uso de la agenda tras el ship).
- **Corte 14:** `Toaster` raíz; texto y enlace de políticas de facturación y campos de factura en la copia;
  `/facturar?folio=` usa `folio || publicId`.
- **Corte 15:** la lectura anónima de `publicServices` en `firestore.rules` ya no la usa el portal (lee en servidor):
  cerrarla (`allow get: if isStaff()`; el SDK cliente solo la lee staff dentro de transacciones) y limitar las llaves
  de escritura con `keys().hasOnly([...])` de la lista blanca.
- **Cortes 3/6 (`servicios/[id]/page.tsx`):** al crear la orden desde «Iniciar» de una cita, marcar la cita
  «Completada» (hoy queda abierta; la agenda ya no la confunde con una cita posterior de otro día).
- **Corte 18:** `staff-list-tab` (`handleArchive`/`archivePersonnel` sin JSX que lo llame), `admin.service`,
  `roles-content`, `ROLE_COLORS`.
- **Corte 8 / carril C:** el título de metadata raíz aún dice «Taller en Aguascalientes»; `src/app/not-found.tsx` aún
  enlaza un `wa.me` de Aguascalientes; iconify en la landing.
- **Corte 14:** `/facturar` (`findTicketAction`) devuelve el id de la orden a quien tenga folio y total; con el id ya
  no se abre el portal de una orden que tiene otro `publicId`, pero conviene no devolverlo.
- **Corte 8:** textos de garantía viejos: «90 días naturales o 1,000 kilómetros» en `src/app/legal/terminos/page.tsx`
  (línea 142 aprox.) y «60 días o 1000 km» en la landing; la garantía vigente es la de 6 meses de D9.
- **Corte 18:** `TicketPreviewModal` (que el portal carga por `next/dynamic`) sigue usando `@iconify/react`.
- **Decisión de negocio del dueño:** el cliente puede pulsar «Confirmar mi cita» en el portal y la Agenda la cuenta
  como confirmada sin que el taller confirme. Opciones: dejarlo así, o que el portal marque «el cliente confirmó» sin
  cambiar «Sin confirmar» para el taller.
- **Dueño:** 431 copias públicas que ya no abren el portal (306 sin orden, 93 duplicadas, 24 viejas en el id de la
  orden, 8 huérfanas). El script les quita lo que no está en la lista blanca; borrarlas es decisión suya (otro script,
  con respaldo).
- Abiertos menores: categorías de la agenda siguen saliendo de `serviceTypes` mecánicos; búsqueda del historial por
  nombre o id corto fuera del rango cargado; editar una cita no escribe `updatedBy`.

## Para AGENTS.md

- La copia pública `publicServices/*` se arma SOLO con `toPublicServiceData` (`src/lib/public-service.ts`, lista blanca);
  todo cambio de campos del portal pasa por esa lista y por la lista escrita a mano de su prueba. Teléfono, pagos,
  notas, `vehicleId` y `workshopInfo` nunca van. Solo el enlace vigente (`isCurrentPublicLink`) abre el portal; la
  orden de una copia se resuelve con `orderOfPublicCopy`.
- El portal `/s/[id]` lee en el servidor (`src/lib/server/public-service.ts`) y escribe solo con las Server Actions de
  `src/app/(public)/s/actions.ts`, que reescriben la copia con la lista blanca y auditan como «Cliente (portal)».
- Horario y rondas de citas salen de `src/lib/appointment-slots.ts` (D4 + días hábiles D8 + `closedDates`); no hay
  horarios fijos en componentes.
- Las URLs de fotos y firmas que llegan al portal pasan por `projectStorageUrl` (solo el Storage del proyecto); las
  acciones del portal pasan por `createRateLimiter`.
- La agenda fusiona `appointments` con las órdenes `Agendado` (`agenda-entries.ts`); gestionar citas exige
  `agenda:manage` en UI y handlers.

## Estado del ship

- **Commit:** pendiente (lo hace el coordinador).
- **¿Shipeado?** **PENDIENTE ship** (Corte 20).
- **Orden:** el script de `agenda:manage` (Corte 13) antes o con el ship; `limpiar-copias-publicas` después del ship.
