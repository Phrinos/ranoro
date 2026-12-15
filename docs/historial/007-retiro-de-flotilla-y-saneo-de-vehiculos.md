# 007 · RETIRO DE FLOTILLA Y SANEO DE VEHÍCULOS (15-dic-2026)

**Estado:** construido y verde en el carril B (`plan/2026-12-15-durango-carroceria/B`). **PENDIENTE commit** (lo hace
el coordinador) y **PENDIENTE ship** (runbook del Corte 20). No escribió nada en producción. Corte 7 de
`docs/planes/2026-12-15-durango-carroceria.md`, riesgo alto (borrado de módulo, reglas y cron). Decisiones D14 y D15.

## Lo que pidió el dueño

Del plan, verbatim: «que no quede rastro de flotilla en código, tipos, reglas, índices ni crons, con tsc en verde en
cada paso, y que vehículos quede sano con sus propios permisos». Alcance: borrar `src/app/(app)/flotilla/**`,
`rental.service`, `api/contracts/lease` y `src/lib/contracts/`; quitar tipos y campos de flotilla, el grupo `fleet` de
permisos, `placeholderAppRoles` y la sección Flotilla del sidebar; quitar el cron `generateDailyRentalCharges`
conservando `initializeApp()` antes de los `export *`; quitar el bloque de flotilla de `firestore.rules`
(deny-by-default) y sus 4 índices; `documents-tab` solo con el contrato de personal; `vehiculos/**` con permisos
`vehicles:*`, borrado bloqueado si hay órdenes, placa normalizada, KPI y `notFound`; el tablero sale del skeleton; y
los scripts `migrar-roles-fleet.ts` (D15), `medir-vehiculos.ts` y `exportar-y-borrar-flotilla.ts`.

Cubre FLOT-01 a FLOT-41 (salvo FLOT-06, 23, 32, 33 y 35) más los FLOT-V; PIVOT-30, 31 y 33; CAT-01, CAT-03 a 06,
CAT-19 a 22, CAT-24 a 27, CAT-34, CAT-V01 y CAT-V04; FIN-18 a 21 y FIN-31; SEC-12, SEC-15 (flotilla), SEC-06
(vehículos); SHARED-07, 12, 14, 24 y 33.

Criterios de aceptación: grep-gates de FLOT-41 en 0 (comandos y salida aquí); test de permisos de vehículos;
`functions` compila con `initializeApp` en orden; los tres scripts corren en dry-run.

D14: la flotilla se va completa. D15: `fleet:view`→`vehicles:view`; `fleet:create` y `fleet:edit`→`vehicles:manage`;
`fleet:delete`→`vehicles:delete`; los datos de flotilla se exportan (dry-run) y se borran con `--aplicar` solo por
orden del dueño y después del ship; mientras tanto, deny-by-default.

## Lo construido

Cómo se repartió: la sesión hizo el retiro de flotilla, el tablero, permisos, functions, reglas y la QA; un agente
`data-migration` (Opus) escribió los tres scripts y los probó en el emulador del carril; un agente `frontend-next`
(Opus) saneó `vehiculos/**`. Diff total del corte: ~60 archivos, ~6,000 líneas borradas.

### Retiro de flotilla (D14)
- Borrados (29 archivos, 4,767 líneas): `src/app/(app)/flotilla/**` (23 archivos: diálogos de cargo, cargo diario,
  conductor, vehículo, gasto, pago y retiro; estado de cuenta, tablas, KPIs, recibo, `use-fleet-data` y las dos rutas
  `[id]` con su `error.tsx` y `not-found.tsx`), `src/app/api/contracts/lease/route.ts`,
  `src/lib/contracts/{LeasePdf.tsx,format.ts,lease-text-es.ts,types.ts}`, `src/lib/services/rental.service.ts` y su
  `export *` del barrel (mismo paso, FLOT-03b), `scripts/fix-roles-permissions.ts` (FLOT-34: one-off peligroso, su
  lista de permisos válidos ya no existía) y `functions/src/stats-cron.ts` (ver «Functions»).
- `personnel.service.ts`: fuera las secciones Drivers y Manual Debts (8 exports) y sus imports (FLOT-04).
  `inventory.service.ts`: fuera `onFleetVehiclesUpdate` (FLOT-V01), `savePaperwork`/`deletePaperwork`/`saveFineCheck`
  (FLOT-09b) y el CRUD de `vehicleGroups` (SHARED-14).
- `src/types/index.ts`: fuera OwnerWithdrawal, VehicleExpense, DailyRentalCharge, RentalPayment, ManualDebtEntry,
  Fine, Paperwork, FineCheck, Driver (FLOT-07, FLOT-09), GroupItemOption, VehicleGroup, EngineData, FinancialSummary,
  Infraction y WorkshopAppointment (SHARED-14); de `Vehicle`, los 13 campos solo-flotilla (FLOT-08). Un comentario
  sobre `Vehicle` avisa que los docs viejos pueden traerlos y apunta al script que los limpia.
- `src/lib/utils.ts`: fuera `calculateDriverDebt`, `capitalizeSentences`, `getMonthName`, `CURRENCY_FORMATTER` y
  `getToday` (FLOT-10, SHARED-12); el re-export queda solo `formatMXN as formatCurrency`.
- `unified-preview-dialog.tsx`: solo la prop `sale` (FLOT-11, FLOT-V03, SHARED-24).
- `documents-tab.tsx`: solo el contrato de personal (FLOT-21; sin `VehicleData`, `DriverContract`, `OwnerContract` ni la
  prop `context`, que `personal/[id]` deja de pasar en el mismo paso, FLOT-22). La ciudad sale de `BUSINESS`
  (Durango, Dgo.); el documento impreso ya no lleva «(Pendiente de insertar cláusulas…)» y en pantalla, fuera del área
  impresa, un aviso `role="note"`: «Esta plantilla solo trae los datos generales; no incluye las cláusulas del
  contrato. Agrégalas y revísalas con tu abogado antes de firmar.» (PIVOT-33, SHARED-33). El salario sale con
  `formatMXN` y un salario 0 ya no imprime un «0» suelto.
- Sidebar: fuera el grupo «Flotilla» y sus íconos; «Ver Vehículos» con `['vehicles:view', 'vehicles:manage']`; fuera
  «Flotilla» del menú móvil, `bottomNavLabels` y `groupIcons` (FLOT-17). `placeholderAppRoles` borrado (FLOT-16).
- `/agenda`: el gate era `fleet:view`; ahora `services:view`, `services:create` o `agenda:view` (FLOT-V02).
- Opciones › Mantenimiento: «Integridad Flotilla» → «Integridad de Vehículos» (FLOT-31, CAT-V04); la auditoría de
  huérfanos contaba `ownerId`, campo que no existe, y marcaba TODOS los vehículos (CAT-06): ahora cuenta `ownerName`
  vacío o placa vacía. De paso, «2 acciónes» → «2 acciones».
- Seed del emulador: sin `fleet:*` ni `isFleetVehicle`; el umbral de sanidad del catálogo pasa de 40 a 30 permisos
  (quedan 34; con 40 la siembra abortaba).

### Permisos (D15)
- `src/lib/permissions.ts`: fuera el grupo «Logística y Flotilla» (7 ids; quedan 34) (FLOT-14).
  `RETIRED_FLEET_PERMISSIONS` es la única fuente del mapeo: `fleet:view`→`vehicles:view`; `fleet:create` y
  `fleet:edit`→`vehicles:manage`; `fleet:delete`→`vehicles:delete`; `fleet:manage`→`vehicles:view`+`vehicles:manage`;
  `fleet:manage_drivers`, `fleet:manage_rentals`, `fleet:delete_rentals`, `rentals:view` y `rentals:manage`→nada.
  El archivo no importa nada: `scripts/migrar-roles-fleet.ts` lo importa por URL.
- `usePermissions.ts`: `LEGACY_ID_MAP` = `RETIRED_FLEET_PERMISSIONS` + los legacy que ya había (FLOT-15). Un rol
  guardado con `fleet:edit` sigue pudiendo editar vehículos sin migrar nada (FLOT-37).
- Roles (`roles-content.tsx`): el editor abre con `normalizePermissions(role.permissions)` (guardar ya no arrastra ids
  retirados, FLOT-37) y las tarjetas muestran los permisos efectivos (FLOT-V05).
- `tests/unit/permissions.test.ts` (+4 y +2 pruebas): el catálogo no tiene `fleet`/`rentals`; el mapa D15 exacto;
  renta y conductores no dan nada; todo destino existe en el catálogo; **ningún literal `'modulo:accion'` de `src/`
  fuera del catálogo** (recorre el árbol; atrapa un `fleet:view` olvidado en un gate, que tsc no ve); y el detalle de
  vehículo y el sidebar con los ids de vehículos. Mutación: `agenda:view`→`fleet:view` en `agenda/page.tsx` → la prueba
  falla con `src/app/(app)/agenda/page.tsx: fleet:view`; restaurado desde copia en `/tmp`.

### Tablero (FIN-18 a FIN-21)
- Fuera conductores, vehículos, `PaymentDialog` y el botón «Pago Flotilla» (FLOT-02).
- Sale del skeleton: `DATA_SOURCES` (`active`, `completed`, `sales`, `stats`, `inventory`) y `isLoading` hasta que
  todas respondan **o fallen**; un fallo se registra (`console.warn`) y deja un aviso `role="status"` («Algunos datos
  del tablero no se pudieron cargar…»). Para eso, `onError` opcional y aditivo en `onActiveServicesUpdate`
  (`service.service.ts`, archivo del carril A; cambio mínimo), `onDashboardStatsUpdate`, `onSalesTodayUpdate` e
  `inventoryService.onItemsUpdate` (FIN-21).
- «Recalcular gráficas» solo para Superadministrador, con chequeo también en el handler y la leyenda «Las gráficas se
  recalculan solas cada día a las 00:05» (FIN-19). El saludo sale de `useAuthContext()`, no de localStorage.
- «Servicios Activos» ya no suma los entregados hoy; subtítulo «En taller y agendados para hoy» (FIN-20).
- «Surtir» → `/punto-de-venta?tab=inventario` (FIN-18; la ruta vieja no existía).

### Functions
- `functions/src/index.ts` queda en `initializeApp()` y luego `export * from './dashboard'` (FLOT-25, PIVOT-31). En
  `functions/lib/index.js` compilado, `initializeApp` (L19) va antes del `__exportStar` (L20).
- **Además se borró `generateDailyVehicleStats`** (`stats-cron.ts`): su único lector eran los KPI del directorio de
  vehículos, que ahora se calculan en memoria con los vehículos ya cargados (CAT-22). Con eso FIN-31 (tragaba errores y
  usaba la hora del servidor) se resuelve por eliminación. La regla de `systemStats` se queda: la mide y la quita el
  Corte 15.
- Producción, medido por MCP (solo metadatos): siguen desplegadas `generateDailyRentalCharges` y
  `generateDailyVehicleStats` (y `generateDashboardStats`, `forceGenerateDashboardStats`), todas en **nodejs20**
  us-central1; el backend de App Hosting `studio` corre nodejs24. En el deploy del Corte 20, `firebase deploy` pedirá
  confirmar el borrado de las dos funciones: **decir SÍ**.

### Reglas e índices
- `firestore.rules`: el bloque «Flotilla (solo Staff)» (7 `match`) se reemplazó por un comentario que nombra las 7
  colecciones: las cierra el deny-by-default y sus datos solo se leen con Admin SDK (FLOT-28, D15). Los comentarios de
  roles ya no nombran la flotilla (FLOT-V04).
- `firestore.indexes.json`: fuera los 4 índices de `manualDebts`, `dailyRentalCharges`, `rentalPayments` y `drivers`
  (de 9 a 5; quitado textual, sin reformatear el archivo) (FLOT-29, SEC-15 en su parte de flotilla).
- `storage.rules` sin cambios: flotilla nunca subió archivos (FLOT-30).

### Vehículos (`src/app/(app)/vehiculos/**`, `src/lib/vehicles/**`, `inventory.service`)
- Módulos nuevos y puros en `src/lib/vehicles/`: `plate.ts` (`normalizePlate`: mayúsculas, sin acentos, solo letras y
  dígitos; sin imports, lo usan los scripts), `plate-lookup.ts` (`plateLookupCandidates`: la normalizada, la tal cual y
  las variantes con guion y con espacio entre letras y dígitos, máximo 4 valores para el `in`), `errors.ts`
  (`VehicleRuleError`, `vehicleErrorMessage`, `logVehicleError`), `directory.ts` (`computeVehicleKpis`,
  `matchesVehicleSearch`), `catalog.ts` (alta, renombre y baja de modelos sin perder `generations`;
  `normalizeMakeName`), `colors.ts` (`vehicleColorHex`), `permissions.ts` (`vehicleAccess`,
  `VEHICLE_PAGE_PERMISSIONS`).
- Permisos (CAT-19, FLOT-13, CAT-V04): lista y detalle envueltos en `RequirePermission` con `vehicles:view` o
  `vehicles:manage`; Nuevo/Editar con `vehicles:manage` y Eliminar con `vehicles:delete`, en la UI **y** en los
  handlers. Fuera del formulario el switch «Flotilla» y los campos de renta del esquema y de los defaults (FLOT-12).
- Borrado (CAT-01, CAT-V01 parte de vehículos): `deleteVehicle` consulta del servidor `serviceRecords` y `appointments`
  por `vehicleId` (`limit(1)`) y si hay alguno lanza «Este vehículo tiene órdenes de servicio o cotizaciones; no se
  puede eliminar.» o «…tiene citas en la agenda…». Lo usan las tres rutas (tabla, Auditoría con `ConfirmDialog`,
  detalle); `deleteCollectionDoc` quedó sin llamadores y se borró (CAT-26). La Auditoría ya no recomienda «elimina los
  duplicados»: solo se elimina un registro sin historial (la fusión no existe todavía). Reproducido antes del arreglo
  en un proyecto aislado del emulador: un `batch.update` sobre un vehículo borrado aborta el lote entero (404 «no
  entity to update»), que es lo que dejaba sin cobrar las órdenes de un vehículo borrado.
- Placa (CAT-21): `saveVehicle`/`addVehicle` guardan `normalizePlate` y antes de escribir buscan del servidor otra
  placa igual entre las candidatas; al editar sin cambiar la placa no se revisa (para poder corregir duplicados viejos).
  Error: «La placa X ya está registrada en otro vehículo (marca, modelo y dueño). Selecciona ese vehículo en lugar de
  registrarlo de nuevo, o corrige la placa.». El campo normaliza al escribir y exige al menos 3 letras o números; tabla
  y Auditoría agrupan duplicados por la placa normalizada.
- Guardado (CAT-03): sin try/catch que se trague el error; si falla, el diálogo se queda abierto con un solo toast y el
  mensaje de la regla (o uno genérico para red/permisos) y tiene candado contra doble envío.
- Catálogo (CAT-04, CAT-05, CAT-26, CAT-27): todo por el servicio (`getVehicleCatalog`, `getVehicleCatalogCached` con
  caché de 5 min que se invalida en cada cambio, `createNewMake`, `deleteMake`, `addMakeModel`, `renameMakeModel`,
  `deleteMakeModel`); marcas en mayúsculas, duplicado sin distinguir mayúsculas ni acentos y alta en transacción;
  altas, renombres y bajas de modelos en transacción y solo sobre el elemento afectado; el formulario carga el catálogo
  con `cancelled` y conserva marca/modelo actuales aunque no estén en el catálogo; escrituras con `vehicles:manage`.
- KPI (CAT-22) con `computeVehicleKpis` sobre los vehículos ya cargados (sin `systemStats`, sin
  `onSystemVehicleStatsUpdate`); búsqueda en memoria (CAT-24: fuera `searchVehicles`, `remoteResults`, `isSearching`);
  código muerto fuera y la fecha de último servicio, que se calculaba sin mostrarse, ahora sale en la tarjeta (CAT-25);
  ejemplo de teléfono «618 123 4567» (Durango).
- `[id]` (CAT-20, SEC-06): `getVehicleById` primero con `cancelled`; `notFound()` solo si el doc no existe (muestra
  el `not-found.tsx` propio); error de red/permisos → estado con «Reintentar», nunca 404; luego `onVehicleDocUpdate`
  solo para vivo (no dispara 404 y ante error solo registra). Botón de regreso = `Link` a `/vehiculos` y el color sale
  de `vehicleColorHex`, nunca del texto capturado como CSS (CAT-34).
- De paso: etiquetas ligadas a su campo, la lista de marcas con botones, WhatsApp y filas del historial como enlaces,
  y el menú de acciones móvil ya no deja pasar el clic a la tarjeta.
- Pruebas nuevas: `tests/unit/vehicles.test.ts` y `tests/unit/vehicles-catalog.test.ts` (24 pruebas).

### Scripts (D15; los corre el dueño)
Comunes: proyecto de `.firebaserc` y llave del mismo proyecto; con emulador exigen `demo-*`; banderas desconocidas o
repetidas abortan; informes y respaldos en `~/ranoro-informes/` (o `RANORO_INFORMES_DIR`), carpeta 0700 y archivos
0600, nunca dentro del repo; autor `claudio` / «Cambios de Claudio».
- `scripts/migrar-roles-fleet.ts`: el mapeo sale de `RETIRED_FLEET_PERMISSIONS` (lo importa por URL). Modo aditivo por
  defecto (agrega `vehicles:*` y conserva los `fleet:*`, seguro antes del ship: el front viejo aún pide `fleet:edit`);
  `--quitar-retirados` después del ship; `--rol` para ensayar; `--revertir <respaldo> [--aplicar]` solo sobre roles que
  siguen como los dejó. Cada rol cambia en el mismo lote que su `auditLogs`, con precondición `lastUpdateTime`; respaldo
  antes de la primera escritura. Aborta si un destino del mapa no está en el catálogo.
- `scripts/medir-vehiculos.ts`: solo lectura, sin argumentos; `select`, `count()` y `getAll` con `fieldMask`; informe
  solo con agregados.
- `scripts/exportar-y-borrar-flotilla.ts`: dry-run exporta a JSON (conserva tipos de Firestore y subcolecciones) y dice
  qué borraría; `--aplicar` borra en lotes ≤ 400 con precondición por doc; aborta si el archivo releído no cuadra, si
  el conteo del servidor no coincide o si hay cargos diarios con fecha de las últimas 48 h (salvo `--forzar`);
  `--incluir-campos-vehiculo` quita además los campos de flotilla de `vehicles`; `--restaurar <export> [--aplicar]`
  recrea con `create()` (nunca pisa). Nunca borra docs de `vehicles`, ni `cashDrawerTransactions`, ni `auditLogs`
  (solo agrega una entrada por corrida).
- Pruebas que escriben: en el emulador del carril con un projectId aislado (`demo-ranoro-c7-pruebas`), incluidos
  aplicar, precondiciones con ediciones simultáneas, idempotencia, reversa y restauración (los 13 docs y sus tipos
  volvieron idénticos). En `demo-ranoro-c3`, los tres en dry-run con exit 0 y «Nada se escribió».

### Ronda 2 (tras el verificador)
- **Guarda de carril (A1):** antes, sin `FIRESTORE_EMULATOR_HOST` exportada los scripts cargaban `.env.local` y iban a
  PRODUCCIÓN aunque el árbol fuera un carril. Ahora los cuatro abortan antes de leer `.firebaserc`/`.env.local` y antes
  de `initializeApp` si `.env.development.local` o `.env.production.local` declaran el emulador y el entorno no lo
  trae; la salida explícita es `RANORO_CARRIL_A_PRODUCCION=1` (imprime un AVISO). El árbol principal del dueño no tiene
  esos archivos: su flujo no cambia. Probado con llave señuelo (`project_id` inexistente): desde el carril abortan; con
  la salida explícita llegan hasta la llave señuelo; en un árbol sin los archivos pasan la guarda.
- **`scripts/normalizar-placas.ts` (A2, CAT-21):** dry-run por defecto, `--aplicar`, `--limit N`, `--revertir
  <respaldo> [--aplicar]`. Solo cambia `vehicles.licensePlate` a `normalizePlate(placa)` cuando difieren y el resultado
  no queda vacío; cada vehículo en un lote con su `auditLogs` («Editar», `entityType 'Vehículo'`, claudio), con
  `updatedByUid`/`updatedByName` y precondición `lastUpdateTime`; respaldo 0600 solo con `--aplicar` y antes de la
  primera escritura (el dry-run no deja placas en disco; en consola solo salen patrones); la reversa solo toca la placa
  que sigue como la dejó. No toca `serviceRecords` ni `publicServices` (su copia de la placa queda con el texto viejo,
  cosmético). Probado en un proyecto aislado del emulador: aplicar parcial y total con una edición simultánea frenada
  por la precondición, idempotencia, reversa que no pisa una edición a mano y respaldo de otro destino rechazado.
- **`medir-vehiculos` mide además** el patrón de las placas guardadas distintas de su normalizada (A mayúscula, a
  minúscula, 9 dígito) y, por rol, si tendrá acceso a `/vehiculos` y a `/agenda` con el código nuevo (permisos vigentes +
  `RETIRED_FLEET_PERMISSIONS`; la regla de vehículos sale de `vehicleAccess`, importado por URL) y cuántos usuarios
  activos tiene; cuenta ids retirados por prefijo `fleet|rentals|drivers`.
- **Mapa D15 ampliado:** el dry-run de `migrar-roles-fleet` en producción encontró ids que el catálogo ya no traía:
  `fleet:manage_vehicles` (en los dos roles) y `drivers:create`/`drivers:archive`. Se agregaron a
  `RETIRED_FLEET_PERMISSIONS`: `fleet:manage_vehicles`→`vehicles:manage` (igual que `fleet:create`/`fleet:edit` en D15) y
  `drivers:*`→nada. Hoy no da nada nuevo: esos roles ya tienen `vehicles:manage`.
- **Tablero (A3):** como Técnico, las reglas niegan `sales` (solo Superadmin y Asesor) y el aviso «Algunos datos…» salía
  siempre. Un `permission-denied` en `sales` ahora es «no aplica» (sin aviso); los demás fallos siguen avisando.
- **Menor:** el ítem «Agenda» del menú pide lo mismo que la página (`services:view`, `services:create` o
  `agenda:view`; antes solo `services:view`, B3 preexistente); `tests/unit/permissions.test.ts` también atrapa literales
  con backtick (mutación con `` `fleet:edit` `` → falla; restaurado desde copia); las reglas de vehículos rechazadas
  van a `console.warn` (`logVehicleError`; con `console.error` el overlay de Next las contaba como «issue»); fuera
  `writeBatch`, `orderBy` y `OILS_CATALOG_DOC` sin uso de `inventory.service.ts`; comentarios desfasados corregidos.

## Medición en producción (solo lectura, D20)
Por MCP (metadatos) y con `medir-vehiculos`, `migrar-roles-fleet` y `normalizar-placas` en dry-run desde el carril
(`RANORO_CARRIL_A_PRODUCCION=1`). Sin datos personales; los informes con agregados quedaron en `~/ranoro-informes/`
(fuera del repo, 0600). Nada se escribió.
- Functions desplegadas: `forceGenerateDashboardStats`, `generateDailyRentalCharges`, `generateDailyVehicleStats`,
  `generateDashboardStats` (nodejs20, us-central1). App Hosting `studio` en nodejs24.
- `vehicles`: 627; `isFleetVehicle == true`: 13 (11 con 44 órdenes); con algún campo de flotilla: 584 (casi todo
  valores por defecto: `isFleetVehicle` presente en 486, `dailyRentalCost` en 550 con 12 con valor). `ownerId`: 0; sin
  `ownerName`: 0; placa vacía: 0. Placas distintas de su normalizada: 17 (patrones: « AAA999A» 4, «aaa999a» 4,
  «AAA999A » 3, «AAA999a» 2, «AA » 1, «AAA999A.» 1, «AA9999A » 1, «aaaa» 1: ocho con espacios al borde, que la
  búsqueda de duplicados de la app no encuentra hasta normalizarlas). Duplicadas: 39 grupos, 42 sobrantes. Marcas que
  difieren solo en mayúsculas: 1 (RAM 4 / Ram 1). `vehicleData`: 37 docs. `systemStats/vehicles` no existe.
- `serviceRecords`: 796; 6 apuntan a 1 vehículo que no existe (CAT-V01: los arregla el Corte 3 al integrar).
- Flotilla (se conserva bajo deny-by-default): `drivers` 22, `rentalPayments` 911, `dailyRentalCharges` 4,611
  (último cargo 2026-12-14: el cron sigue vivo), `manualDebts` 252, `ownerWithdrawals` 122, `vehicleExpenses` 37,
  `fleetMonthlyBalances` 0. Caja por `relatedType`: Flotilla 428, GastoVehiculo 11, RetiroSocio 90.
- `appRoles` (3): Superadministrador y Asesor con 10 ids retirados cada uno (el aditivo solo les agrega
  `vehicles:delete`); 19 ids desconocidos distintos en los 3 roles (legacy de antes, no se tocan).
- **Acceso por rol con el código nuevo:** Superadministrador sí/sí (4 usuarios activos); Asesor sí/sí (0); **Tecnico
  NO a vehículos**, sí a agenda (1 usuario activo). En HEAD la lista y el detalle de vehículo no tenían gate (Tecnico
  llegaba por URL o desde una orden); ahora piden `vehicles:view` o `vehicles:manage` (plan: «`vehiculos/**`: permisos
  `vehicles:*`»). Si el Técnico debe seguir viéndolos, el dueño le da `vehicles:view` en Usuarios › Roles antes del ship.

## Verificación

Gates (raíz del worktree, al cierre):

| Gate | Resultado |
|---|---|
| `npm run typecheck` (tras `npx next typegen`) | 0 errores |
| `npm run typecheck:functions` | 0 errores |
| `npm test` | 21 archivos, 299 pruebas en verde |
| `npm run lint` | 0 errores, 156 warnings (eran 262 en la línea base y 247 en el acta 002; ninguno nuevo por archivo frente a HEAD) |
| `npm --prefix functions run lint` y `run build` | sin errores; `functions/lib` limpio: `index.js`, `dashboard.js`, `shared/` |
| `node --check` de los 4 scripts | ok |
| Los 3 scripts del plan en dry-run contra `demo-ranoro-c3` | exit 0, «Nada se escribió» |

FLOT-V06 reproducido: al borrar las rutas, `tsc` falla en `.next/dev/types/validator.ts` (TS2307 de `flotilla/**` y
`contracts/lease`) hasta correr `npx next typegen` (o `next dev`/`build`). El árbol limpio no tiene ese archivo.

### Grep-gates (FLOT-41)
Script `/tmp/ranoro-c7-gates.sh`, corrido desde la raíz (`T=(src functions/src scripts tests firestore.rules
firestore.indexes.json storage.rules)`):

```bash
G1  grep -rnE "['\"\`](fleet|rentals):" $T | grep -vE '^(src/lib/permissions.ts|tests/unit/permissions.test.ts|tests/unit/vehicles.test.ts|scripts/migrar-roles-fleet.ts):'
G1b grep -nE 'fleet:|rentals:' src/lib/permissions.ts
G2  grep -rnE 'rentalService|rental\.service|personnelService\.(onDrivers|saveDriver|getDriverById|assignVehicleToDriver|onManualDebts|saveManualDebt|deleteManualDebt)|onFleet(Vehicles|CashEntries)Update' $T
G3  grep -rnwE 'RentalPayment|DailyRentalCharge|ManualDebtEntry|VehicleExpense|OwnerWithdrawal|FleetMonthlyBalance|Driver|FineCheck|Paperwork|Fine' src functions/src | grep -vE "'OwnerWithdrawal'"
G4  grep -rnE 'isFleetVehicle|dailyRentalCost|assignedDriver|gpsCost|insuranceCost|adminCost|ownerLicence|ownerAddress|fineChecks' src
G5  grep -rniE 'flotilla' src functions/src firestore.rules firestore.indexes.json storage.rules
G6  grep -rn '@react-pdf' src functions/src
G7  grep -rnE "['\"](drivers|rentalPayments|dailyRentalCharges|manualDebts|ownerWithdrawals|vehicleExpenses|fleetMonthlyBalances)['\"]" src functions/src firestore.indexes.json
G8  grep -rnE 'generateDailyRentalCharges|contracts/lease|lib/contracts|LeasePdf' src functions/src functions/lib firestore.rules
G9  grep -rn '/flotilla' src
G10 grep -rn 'workshopTicketInfo' src
```

Salida al cierre: **G1 0 · G2 0 · G3 0 · G4 0 · G6 0 · G7 0 · G8 0 · G10 0**. Excepciones, todas legítimas (las juzgó
también el verificador):
- G1 excluye el mapa D15, sus dos pruebas y el script de migración; G1b = 12 líneas, todas del mapa y su comentario
  (`src/lib/permissions.ts:111-125`).
- G3 excluye solo el texto `'OwnerWithdrawal'` dentro de `LEGACY_FLEET_TX_TYPES` (filtro histórico de caja, FLOT-06,
  Corte 4).
- G5 = 20: comentarios que documentan el retiro (`src/types/index.ts:298-299`, `src/lib/permissions.ts:110`,
  `roles-content.tsx:63`, `firestore.rules:219,221`); lo histórico de finanzas (FLOT-06: `finance-reports.ts:62`,
  `finance-reversal.ts:41`, `finance-metrics.ts:214,216,226` y su copia en `functions/src/shared/`); y textos públicos
  que el plan asigna al Corte 8 (FLOT-33: `layout.tsx:166`, `landing/ServicesSection.tsx:45,47`,
  `login/page.tsx:71,81`; FLOT-32: `robots.ts:7`).
- G9 = 1: `src/app/robots.ts:7` (`'/flotilla'` en `PRIVATE_PATHS`, Corte 8, FLOT-32).

### QA en navegador (emulador del carril, `npm run dev:emu` en :3003, Chrome DevTools)
- **Superadmin:** el tablero sale del skeleton, sin «Pago Flotilla» ni Flotilla en el menú; «Recalcular gráficas» con su
  leyenda; «Surtir» → `/punto-de-venta?tab=inventario`. Menú Vehículos = «Ver Vehículos» y «Lista de Precios».
  Mantenimiento › «Integridad de Vehículos» › Auditar → «Todos los vehículos tienen propietario y placa registrados.»
  Roles: un rol sembrado con `fleet:view`, `fleet:edit`, `fleet:delete`, `drivers:create`, `rentals:view` y
  `services:view` se muestra como `vehicles:view`, `vehicles:manage`, `vehicles:delete`, `services:view`. Contrato de
  personal: «En la ciudad de Durango, Dgo.», sin «Pendiente», con el aviso en pantalla.
- **Vehículos (superadmin):** borrar `emu-veh-1` (tiene cotización) desde el detalle → ConfirmDialog y toast «Este
  vehículo tiene órdenes de servicio o cotizaciones; no se puede eliminar.»; id inválido → `not-found.tsx` propio
  («Vehículo no encontrado»). Catálogo: «nissan» se guarda «NISSAN»; «Nissan» otra vez → «La marca NISSAN ya existe.».
  Alta con placa «emu 001» → el campo muestra «EMU001» y se rechaza por la placa «EMU-001» de otro vehículo, con el
  diálogo abierto; «qa-777 x» → se guarda «QA777X», los KPI se actualizan al momento (7 vehículos) y se borra desde la
  tabla (sin historial) con «Vehículo eliminado».
- **Técnico:** tablero sin «Recalcular» y, tras A3, sin aviso; `/agenda` entra (con `agenda:view`); `/vehiculos` sin
  «Nuevo Vehículo» y su menú solo con «Ver Vehículo»; el detalle sin Editar ni Eliminar. Slow 3G sin caché directo al
  detalle: sin destello de 404; lista → detalle → atrás → detalle, bien.

### Verificador independiente (Opus, solo lectura)
Primera pasada: «refutado en parte», sin defectos altos. A1 (media: scripts a producción sin la variable desde un
carril), A2 (baja: formas viejas de placa fuera de las 4 candidatas), A3 (baja: aviso permanente al Técnico), A4 (baja:
comentarios contra la ampliación del mapa), A5 (acta a medias al momento de verificar) y A6 (detalles: backtick en la
prueba, JSDoc, comentario de `stats-cron`, FIN-21 parcial). Todo atendido en la ronda 2 salvo FIN-21 parcial (ver
pendientes). Refutó como defecto del corte la parte de órdenes de CAT-V01 (es del Corte 3, ya arreglada en `ee895dbde`
sin choque de integración). Lo dio por bueno: gates, `initializeApp` antes de los `export *`, D15 exacto, las tres
rutas de borrado y su bloqueo medido en el emulador, placa, `[id]`, catálogo, tablero sin skeleton eterno, reglas
(drivers da 403 también al Asesor) y salvaguardas de los scripts.

Segunda pasada (mismo verificador, sobre la ronda 2): A1 a A6 y B3 **cerrados**, sin defectos altos ni medios
nuevos. A1 lo midió con `sandbox-exec` (red bloqueada y `.env.local` ilegible): los 4 scripts abortan con el mensaje del
carril antes de cualquier red. A3 lo midió con el SDK web contra el emulador (`permission-denied` para Técnico, datos
para Asesor). Detalle nuevo atendido en el turno: los `catch` de `normalizar-placas` contaban cualquier error como
«cambió desde la lectura»; ahora solo la precondición (códigos 9/5) cuenta así y lo demás va a «fallaron por otro
error» con exit 1 (probado en un proyecto aislado del emulador: aplicar 3, segunda corrida 0, reversa 2 con 1 placa
editada a mano que no se pisa). Riesgos que aceptó: la placa de producción «AA » quedará «AA» (ya era inválida: la app
exige 3 caracteres incluso al editar; ese vehículo necesita que alguien corrija su placa) y un `permission-denied`
transitorio de `sales` para staff ya no avisa (se registra y se conservan los datos previos, como pide la convención).

## Hallazgos del corte (estado por id)

| Ids | Estado |
|---|---|
| FLOT-01, 02, 03, 03b, 04, 05, 07, 08, 09, 09b, 10, 11, 12, 13, 14, 15, 16, 17, 19, 20, 21, 22, 25, 28, 29, 31, 34 | Hechos (ver «Lo construido»). FLOT-05 ya lo había hecho el Corte 4 |
| FLOT-24, 30, 38 | Sin cambios a propósito (html2canvas sí se usa; Storage nunca tuvo flotilla; régimen SAT 606 no es renta) |
| FLOT-26 | Resuelto desde el Corte 1 (`functions/lib` fuera de git) |
| FLOT-36, 37, 39 | Datos que se conservan; `migrar-roles-fleet`, `exportar-y-borrar-flotilla` y `medir-vehiculos`. Los 13 vehículos con `isFleetVehicle` siguen en el directorio, inertes; el dueño decide |
| FLOT-40, 41 | FLOT-40 ya limpio (Corte 4); FLOT-41 = grep-gates de arriba |
| FLOT-06, 23, 32, 33, 35 | Fuera de este corte por el plan (Corte 4, 18, 8, 8 y 20) |
| FLOT-V00 | No reproducido: nadie más editaba flotilla |
| FLOT-V01, V02, V03, V04, V05, V06 | Hechos (V06 reproducido; se arregla con `next typegen`) |
| FLOT-V07 | Del Corte 18 (`personnelService` casi muerto) |
| FLOT-V08 | La llave ya está en el `ignore` desde el Corte 1; rotarla es del runbook del ship |
| PIVOT-30, 31, 33 | Hechos |
| CAT-01, 03, 04, 05, 06, 19, 20, 21, 22, 24, 25, 26, 27, 34, V04 | Hechos. CAT-21 completo con `normalizar-placas` (lo corre el dueño). CAT-27: la parte de la lista de precios queda fuera (`listadeprecios` no es de este corte) |
| CAT-V01 | Parte de vehículos hecha (borrado bloqueado); la de órdenes es del Corte 3 (arreglada en el carril A) |
| FIN-18, 19, 20, 31 | Hechos (FIN-31 por eliminación del cron). FIN-19: queda sin decidir si el tablero lleva gate propio por rol |
| FIN-21 | Parcial: sin conductores ni vehículos y sin skeleton eterno; sigue escuchando todo `inventoryItems` para las alertas de stock (Firestore no compara `quantity` contra `lowStockThreshold` en el servidor: hace falta un agregado) |
| SEC-06 (vehículos), SEC-12, SEC-15 (flotilla) | Hechos |
| SHARED-07, 12, 14, 24, 33 | Hechos |

## Decisiones tomadas (defaults técnicos reversibles)
1. Mapa D15 en una sola fuente (`RETIRED_FLEET_PERMISSIONS`), leída por la app y por el script. Además de los 4 ids de
   D15: `fleet:manage`→`vehicles:view`+`vehicles:manage`, `fleet:manage_vehicles`→`vehicles:manage`, y renta y
   conductores (`fleet:manage_drivers`, `fleet:manage_rentals`, `fleet:delete_rentals`, `rentals:*`, `drivers:*`)→nada.
   **El dueño debe validar la ampliación** (hoy no da acceso nuevo a ningún rol de producción).
2. Se borró también `generateDailyVehicleStats` (`stats-cron.ts`): su único lector eran los KPI de vehículos, que ahora
   salen de memoria; FIN-31 se resuelve por eliminación. La regla `systemStats` se queda para el Corte 15.
3. Tablero: conjunto de fuentes cargadas, `onError` opcional y aditivo en los listeners (incluido
   `onActiveServicesUpdate` de `service.service.ts`, archivo del carril A, con cambio mínimo), y `permission-denied`
   en `sales` = «no aplica».
4. Contrato laboral sin el marcador «Pendiente» en lo impreso y con aviso en pantalla de que faltan las cláusulas.
5. Los vehículos de flotilla se quedan inertes en el directorio (FLOT-39); sus campos se limpian solo con
   `exportar-y-borrar-flotilla --incluir-campos-vehiculo`.
6. `CashDrawerTransaction` (campos `concept`, `notes`, `relatedType`, `relatedId`, `paymentMethod`, `origin`,
   `reversalOf`, `reason`) y quitar 9–24 MSI de `PaymentMethod`, que el Corte 4 dejó a «Corte 7/9/18»: diferidos al
   Corte 18 (o 10), fuera del alcance de flotilla.
7. `package.json` (`@react-pdf/renderer`, FLOT-23) se queda para el Corte 18; AGENTS.md (FLOT-35) para el Corte 20.
8. Vehículos: chequeos de placa y de borrado con lecturas del servidor (`getDocsFromServer`): sin conexión, guardar o
   borrar falla con «Sin conexión…» en vez de quedar en cola con un dato posiblemente viejo.
9. Scripts: pruebas de escritura en projectIds aislados del emulador (`demo-ranoro-c7-pruebas`, `demo-c7-verify`,
   `demo-repro-c7`), nunca en `demo-ranoro-c3`; guarda de carril con salida explícita `RANORO_CARRIL_A_PRODUCCION=1`.
10. `normalizar-placas` es un cuarto script (no lo nombraba el plan) para cerrar CAT-21 en los datos viejos.

## Pendientes para otros cortes
- **Corte 20 (runbook del ship):** en `deploy:functions` decir **SÍ a borrar `generateDailyRentalCharges` y también
  `generateDailyVehicleStats`** (el plan solo nombra la primera) y revisar `functions:list`; producción corre nodejs20 y
  el código pide Node 24. El paso «Índices: decir NO a los borrados» deja vivos los 4 índices de flotilla: inofensivo;
  borrarlos tras `exportar-y-borrar-flotilla`. El predeploy no limpia `functions/lib`: en una copia local vieja,
  `stats-cron.js` viajaría en el paquete como archivo muerto (`index.js` ya no lo exporta); `npm --prefix functions run
  clean` antes lo evita. Orden de scripts del dueño: ver «Estado del ship».
- **Corte 8:** `/flotilla` en `robots.ts` (FLOT-32) y los textos públicos de «flotillas» (FLOT-33), `public/llms.txt`.
- **Corte 15 (reglas):** `systemStats` y `vehicleGroups` ya no tienen lectores; `vehicles` delete lo puede hacer
  cualquier staff (CAT-35: el bloqueo por órdenes vive en el cliente; lo fuerte es borrar con Admin SDK o limitar la
  regla); la función `isAnyRole` de `firestore.rules` no se usa (aviso del emulador, preexistente).
- **Corte 18:** `@react-pdf/renderer` en `package.json`; `defaultSuperAdmin` y casi todo `personnelService` muertos;
  campos de `CashDrawerTransaction` y MSI (decisión 6); funciones sin llamadores en `inventory.service`
  (`getVehicleCount`, `getVehicleDocRef`, `onVehicleDataUpdate`, `onVehicleMakeDataUpdate`, `saveMigratedServices`, que
  además escribe vehículos sin normalizar).
- **Carril A (órdenes):** «editar vehículo» desde `servicios/[id]` llama `addVehicle` y crea otro (ahora falla con el
  error de placa duplicada; el arreglo es `saveVehicle(data, id)`); CAT-V03 (el listener del historial hace
  `callback([])` ante cualquier error); `onActiveServicesUpdate` recibió un `onError` opcional en este carril.
- **Corte 13 (navegación/tablero):** el sidebar ya no tiene Flotilla; queda decidir si el tablero lleva gate por rol
  (FIN-19) y si el Técnico debe ver los KPI de dinero.
- **Sin dueño en el plan:** fusión de vehículos duplicados con historial (reasignar `serviceRecords.vehicleId` y
  `publicServices.vehicleId`, recalcular `lastServiceDate`); unificar marcas con mayúsculas mezcladas (RAM/Ram); el
  chequeo de placa no es transaccional (lo fuerte sería un índice `vehiclePlates/{PLACA}` con reglas y migración).

## Para AGENTS.md
- La flotilla se retiró (dic-2026, acta 007): sin módulo, sin `rental.service`, sin `generateDailyRentalCharges` ni
  `generateDailyVehicleStats`; sus colecciones (`drivers`, `rentalPayments`, `dailyRentalCharges`, `manualDebts`,
  `ownerWithdrawals`, `vehicleExpenses`, `fleetMonthlyBalances`) solo se leen con Admin SDK
  (`scripts/exportar-y-borrar-flotilla.ts`). Quitar de «Reglas de negocio» el bullet del cron de renta y de la capa de
  servicios `rental.service.ts`.
- Permisos: los ids retirados se traducen en `RETIRED_FLEET_PERMISSIONS` (`src/lib/permissions.ts`), única fuente para
  `normalizePermissions` y los scripts. `tests/unit/permissions.test.ts` exige que todo literal `'modulo:accion'` de
  `src/` exista en `ALL_PERMISSIONS`: un permiso nuevo va primero al catálogo.
- Vehículos: placa siempre con `normalizePlate` (`src/lib/vehicles/plate.ts`) al guardar y comparar; borrar va por
  `inventoryService.deleteVehicle`, que se niega si hay órdenes o citas; los KPI del directorio salen de los vehículos
  cargados (no de `systemStats`).
- Scripts de datos: desde un carril abortan si no se exporta `FIRESTORE_EMULATOR_HOST` (salida explícita
  `RANORO_CARRIL_A_PRODUCCION=1`); informes en `~/ranoro-informes/`.
- Tras borrar una ruta de `src/app`, correr `npx next typegen` antes de `tsc` (FLOT-V06).

## Estado del ship
- **Commit:** ninguno (lo hace el coordinador tras verificar).
- **Ship:** PENDIENTE; va con el runbook del Corte 20. No escribió nada en producción.
- **Antes del ship (lo corre el dueño, desde el árbol principal, en este orden):**
  1. `node scripts/medir-vehiculos.ts` (línea base, solo lectura).
  2. Decidir si el rol **Tecnico** conserva vehículos: si sí, darle `vehicles:view` en Usuarios › Roles.
  3. `node scripts/migrar-roles-fleet.ts` y luego `--aplicar` (aditivo: seguro con el front actual).
  4. `node scripts/normalizar-placas.ts`, luego `--aplicar --limit 2`, luego `--aplicar`.
- **En el deploy:** SÍ a borrar `generateDailyRentalCharges` y `generateDailyVehicleStats`.
- **Después del ship:** `normalizar-placas --aplicar` otra vez (idempotente; atrapa lo que capturó el front viejo);
  `migrar-roles-fleet --quitar-retirados` (dry-run y luego `--aplicar --quitar-retirados`). **Solo por orden expresa
  del dueño**, con el cron ya borrado y 48 h sin cargos: `exportar-y-borrar-flotilla` (dry-run, luego `--aplicar
  [--incluir-campos-vehiculo]`). Verificar con `medir-vehiculos`. Cada `--aplicar` imprime su línea de reversa
  (`--revertir`/`--restaurar`, del archivo más reciente al más viejo).
- **Rollback:** la revisión anterior de App Hosting; las funciones borradas no se recrean solas (redeploy del commit
  anterior de `functions`).
