# 015 · SEGURIDAD: REGLAS, ÍNDICES, STORAGE, RR. HH. Y CABECERAS (15-dic-2026)

**Estado:** construido y verde en el carril C (`plan/2026-12-15-durango-carroceria/C`). **PENDIENTE commit** (lo hace el
coordinador) y **PENDIENTE ship** (runbook del Corte 20, abajo: la copia de sueldos va ANTES del ship y el borrado de los
originales 48 h después). En producción solo se leyó: la lista de colecciones y los conteos de `workAreas` y
`masterCatalogData`, los índices compuestos desplegados y la política IAM del proyecto (para C1V-STO-IAM-01). Nunca se
leyó `settings/*` ni datos personales de producción. Las pruebas corrieron en la suite unitaria y en los emuladores del
carril (`demo-ranoro-c1`). Corte 15 de `docs/planes/2026-12-15-durango-carroceria.md`, **riesgo alto**. Decisiones
D20 (lectura de producción solo de metadatos) y D26 (tres roles fijos; sueldo fuera del doc de usuario).

## Lo que pidió el dueño

Del plan, sección «Corte 15», verbatim en lo esencial: reglas de mínimo privilegio probadas en el emulador, sueldos
fuera del doc de usuario y cabeceras de seguridad. `firestore.rules`: Técnico con lista blanca y estados finales
inmutables; finanzas solo `isStaff`; borrado solo Superadministrador; `dailyCuts` con `closedBy`; `users` con lectura
propia (AUTH-V03) y `private/hr`; quitar reglas muertas tras medir. Índices sin consulta, fuera. `storage.rules` con tipo,
tamaño y ruta. Suite `@firebase/rules-unit-testing` en el emulador del carril. Migrar lectores y scripts de sueldo
(copiar primero, borrar después del ship). `server-auth` sin `apiKey`. Cabeceras CSP, HSTS, X-Frame-Options y
Referrer-Policy en `next.config.mjs`. `settings/whatsapp-agent` sigue excluido del comodín. Los campos del Corte 21
(`Autorizado`, `depositAmount`, `depositPaidAt`, `retainedDeposit`, pagos `kind:'deposit'`, `paint`, `appointmentKind`)
no los escribe el Técnico ni el cliente, y la suite lo prueba. Cubre SEC-10, SEC-11, SEC-14 a SEC-16, SEC-V03, SEC-V04,
FIN-16, FIN-22, AUTH-V02, SHARED-V05, SHARED-10, SRV-17, SRV-V02, CAT-35, BILL-07, PIVOT-37, C1V-RULES-TEC-01 y
C1V-STO-IAM-01.

Criterios de aceptación: la suite prueba que el Técnico no cierra órdenes ni lee sueldos, que el Asesor no borra cortes,
que un anónimo hace get de `publicServices` pero no list, que `quoteRequests` es solo del staff y que un archivado lee su
propio doc; toda consulta compuesta tiene su índice; cabeceras verificadas con `curl -I` en dev.

## Lo construido

### `firestore.rules` (reescrita)

- **Ayudas:** `isActiveUser` (existe y no está archivado), `getUserRole`, y tres roles por texto exacto:
  `isSuperAdmin` = 'Superadministrador', `isStaff` = Superadministrador o 'Asesor', `isTechnician` = 'Tecnico' o
  'Técnico' (producción guarda 'Tecnico'). `isAnyRole` = uno de los tres. Un rol con otro texto ('Cajero' legado) no lee
  nada de la operación (C1V-RULES-TEC-01). `signedBy(campo)` exige `campo == request.auth.uid`; `appendsOneOwnEntry`
  exige que un arreglo crezca en una sola entrada firmada y conserve el prefijo (con guarda para el arreglo vacío: el
  slice `after[0:0]` falla en las reglas). `hasText` evita que un `null` se cuele como valor. `mxDay`/`isoMillis` dan el
  día de CDMX (UTC−6 fijo desde 2022) de un timestamp o de un ISO.
- **`users/{uid}`:** el directorio lo leen los tres roles; el propio usuario lee su doc aunque esté archivado o tenga un
  rol legado (AUTH-V03). El usuario solo cambia su `phone`, su `signatureDataUrl` y `updatedAt` (lista blanca: un campo
  nuevo nace protegido; hoy la app no tiene ese camino). Alta, baja y edición ajena: Superadministrador.
- **`users/{uid}/private/hr`** (D26): lectura del staff y del propio usuario; escritura solo del Superadministrador, con
  exactamente `monthlySalary`, `commissionRate`, `updatedAt`, `updatedByUid` y `updatedByName`; sueldo ≥ 0 o null,
  comisión de 0 a 100 o null, firmado por `updatedByUid`.
- **`serviceRecords`:** lectura de los tres roles. El staff crea órdenes abiertas, sin campos de CFDI. Al editar, el
  staff no toca los campos de CFDI; con CFDI vigente o intento abierto no cambia estado, dinero, anticipo ni cancelación
  (BILL-04, también el Superadministrador). El Asesor no reabre un estado final (de Entregado solo pasa a Cancelado) ni
  cambia un folio ya asignado; el Superadministrador sí. El Técnico, solo en una orden abierta y firmando
  `lastTechnicianUpdateByUid`, cambia solo `subStatus`, `photoReports`, `safetyInspection`, `notes` y `updatedAt`: ni
  estado, ni dinero, ni anticipo, ni `paint`, ni citas, ni folio (SEC-V03, SRV-17). Su guardado normal va por la Server
  Action de lista blanca del acta 006 (SRV-V02). Borrado: Superadministrador y sin CFDI vigente.
- **`publicServices`:** `get` público (el id es el `publicId` aleatorio), `list` solo del staff, escritura del staff con
  la lista blanca exacta de `src/lib/public-service.ts` (quitar llaves sobrantes siempre se puede); borrado del
  Superadministrador.
- **Cancelar una orden** (no Superadministrador): lleva `cancellationReason` y la firma `cancelledByUid` de quien cancela
  (como `cancelService`); el Superadministrador queda libre (herramientas de mantenimiento).
- **`sales`:** lectura y alta del staff, firmada por `registeredById` y en estado 'Completado'. Al editar: sin tocar los
  campos de CFDI; con CFDI vigente, sin tocar importes ni estado, ni el Superadministrador. Cancelar con motivo
  (`isSaleCancellation`): el Asesor solo las ventas de hoy (día de CDMX), el Superadministrador cualquiera (D25). Abonos
  (`isCreditPayment`): una entrada nueva, positiva, firmada por `userId` y con id `<venta>__abono_<n>`; `creditPaid` sube
  exactamente ese monto y no pasa de `creditAmount` + 0.01; y en la misma transacción existe en caja
  `<venta>__abono_<n>` de tipo Entrada por el mismo monto (`existsAfter`/`getAfter`). Así la suma de `creditPayments`, que
  es lo que usa la app, no se separa de `creditPaid` ni de la caja. El resto de la
  edición, solo el Superadministrador. Borrado: Superadministrador y sin CFDI vigente.
- **Finanzas (FIN-22, SEC-V04):** `cashDrawerTransactions` lectura del staff; alta del staff firmada por `userId`, tipo
  Entrada o Salida e importe de 0 a menos de 10 millones; corregir o borrar solo el Superadministrador. `dailyCuts`:
  lectura del staff; lo cierra quien firma `closedBy`, con id de día `YYYY-MM-DD` que no sea futuro en CDMX; reabrir es
  del Superadministrador; volver a cerrar un corte reabierto agrega al historial una entrada con los mismos `income`,
  `expenses`, `netBalance` y `transactionCount` del cierre anterior (FIN-16). `cashDrawerState`, `monthlyBalances` y `fixedMonthlyExpenses`: lectura del staff, escritura
  del Superadministrador. `system/*`: lectura del staff, escritura de nadie (solo las Functions).
- **Catálogo y operación:** `inventoryItems`, `vehicles`, `appointments` y el resto de registros: lectura de los tres
  roles o del staff, alta y edición del staff, **borrado del Superadministrador** (CAT-35, SEC-V04). Los catálogos
  (`inventoryCategories`, `vehicleData`, `pricingGroups`, `oilsCatalog`, `partTypesCatalog`) conservan la escritura y el
  borrado del staff. `serviceTypes` lo escribe el Superadministrador. `purchases`: una compra cancelada no la revive el
  Asesor.
- **Configuración (PIVOT-37):** `workshopConfig` lectura pública, escritura del Superadministrador. `settings/{id}`: solo
  el Superadministrador (el staff además lee `workshopContact`, para la vista de solo lectura de Opciones › Mi Taller), y
  `billing` y `whatsapp-agent` quedan fuera para cualquier cliente (el servidor los lee por Admin
  SDK). `auditLogs`: lectura del Superadministrador, alta de los tres roles firmada por `userId`, nunca se reescribe.
- **Reglas muertas fuera (SEC-14):** `inventory`, `vehicleGroups`, `fixedExpenses` y `systemStats` no existen en
  producción; `workAreas` (2 docs de 2025) y `masterCatalogData` (1 doc) no tienen lector ni escritor en el código. Sus
  reglas salen y quedan cerradas por denegación por defecto; los datos no se tocan.

### `storage.rules`

- `service-photos/{serviceId}/{fileName}`: `get` público (las URLs con token del portal y de las órdenes viejas), `list`
  de los tres roles, alta de los tres roles solo si no existe (`resource == null`: en Storage sobrescribir es `create`),
  con `serviceId` y nombre seguros, JPEG/PNG/WebP de más de 0 y menos de 10 MB; nada de SVG ni HTML. Actualizar, nadie;
  borrar, el Superadministrador.
- `workshop-logos/{fileName}`: igual, solo el Superadministrador sube (5 MB).
- `quote-requests/**`: lectura del staff; escritura de nadie desde el cliente (las sube el servidor, acta 011).

### Índices (`firestore.indexes.json`, SEC-15)

Un barrido de todas las consultas compuestas del código confirmó que las cinco que existen tienen índice:
`serviceRecords` (status in + serviceDate desc), (vehicleId ==/in + serviceDate desc), (vehicleId + status +
serviceDate) y `quoteRequests` (status + createdAt desc). Salen `cashDrawerTransactions(type, date)` y
`appointments(status, updatedAt)`, sin consumidor. Entra el TTL de `rateLimits.expireAt` (`fieldOverrides`, `ttl: true`)
para que el límite del portal no acumule documentos. Se validó con `FirestoreApi.validateSpec` de firebase-tools: «spec
válida: 4 índices, 1 override».

### Sueldo y comisión a `users/{uid}/private/hr` (AUTH-V02, SHARED-V05, SEC-11, D26)

- `src/lib/hr.ts` (sin imports; `functions/src/shared/hr.ts` es copia exacta que vigila
  `tests/unit/functions-shared.test.ts`): ruta, `HR_KEYS`, `staffHrFromData`, `staffHrFromInput`, `staffHrError` (los
  mismos límites que las reglas), `visibleHr`, `readableHr` y `payrollRows` (la nómina sale SOLO del hr).
- `adminService.saveUser` escribe usuario y hr en un `writeBatch`: el hr con `set` sin merge y las 5 llaves; al editar,
  el doc de usuario lleva `deleteField()` en los dos campos.
- Lectores migrados: `/usuarios/[id]` (si el hr no se puede leer, bloquea el guardado para no pisarlo con vacío; si el
  usuario aún no tiene doc hr, el formulario parte del sueldo que sigue en `users`, para que guardar no lo borre),
  `/personal` (directorio, detalle y Comisiones muestran «—» si no se puede leer, nunca $0), el resumen mensual de
  Administración (`usePayrollRows`) y el cron del tablero (`db.getAll` de los hr).
- El cron del tablero, de paso, suma el anticipo retenido de las órdenes canceladas por su fecha de cancelación, con el
  mismo criterio que `buildMovementRows` del cliente (una prueba compara el cron con `summarizeMonth`).
- `scripts/migrar-sueldos-hr.ts`: simulacro por defecto; `--aplicar` copia, `--borrar-originales` borra (también en
  simulacro sin `--aplicar`), `--forzar` pisa un hr distinto, `--ids` acota y `--revertir <respaldo>` deshace. Cada
  usuario va en su transacción con su entrada en `auditLogs` (autor `claudio` / «Cambios de Claudio»). El respaldo (0600)
  guarda ids y sueldos para la reversa; la consola solo muestra conteos e ids enmascarados.
- `scripts/medir-finanzas.ts` mide las dos fuentes y cuenta «campo viejo sin hr» y «distinto del hr».
- El seed del emulador escribe hr y la comisión como porcentaje (5 y 10, antes 0.05 y 0.1).
- La firma (`signatureDataUrl`) se queda en `users`: la necesita el editor de órdenes y D26 solo cubre sueldo y
  comisión.

### Interfaz alineada con «borrar solo Superadministrador» y D25

- `vehicleAccess(permissions, role)`: `canDelete` exige `vehicles:delete` y ser Superadministrador (lista, tabla,
  detalle, auditoría de vehículos y `scripts/medir-vehiculos.ts`).
- Proveedores y citas: el botón de borrar solo aparece al Superadministrador, y su handler lo vuelve a comprobar.
- Ventas de otro día: en el punto de venta y en «Cancelar venta» de Movimientos solo las cancela el
  Superadministrador; el mensaje del servicio lo dice así.
- Opciones › Mantenimiento › «Limpiar citas fantasma» firma la cancelación (`cancelledByUid`, `cancelledByName`,
  `cancellationTimestamp`).
- `PhotoUploader` recorta a 80 caracteres el nombre original (las reglas aceptan hasta 160).

### Otros

- `src/lib/server-auth.ts` sin la rama `x-api-key` (`apiKey`, `isService`, `timingSafeEqualStr`; SEC-16).
- Código muerto fuera (SEC-14): `onMasterVehicleDataUpdate`, `createMasterMake`, `renameMasterMake`,
  `deleteMasterMake`, `onVehicleDataUpdate`, `onVehicleMakeDataUpdate` y `MASTER_CATALOG_COLLECTION`. Las funciones de
  `workAreas` ya no existían.
- **CSP** en `next.config.mjs` para todas las rutas, aplicada (no solo de reporte). En producción:

  ```
  default-src 'self'; script-src 'self' 'unsafe-inline' https://apis.google.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://firebasestorage.googleapis.com; font-src 'self'; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://firebasestorage.googleapis.com https://us-central1-ranoro-jm8l0.cloudfunctions.net https://api.iconify.design; frame-src 'self' https://www.google.com https://ranoro-jm8l0.firebaseapp.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; upgrade-insecure-requests
  ```

  En dev, `'unsafe-eval'` solo con `NODE_ENV=development` y los orígenes de los emuladores solo con
  `NEXT_PUBLIC_USE_EMULATORS=1`; sin `upgrade-insecure-requests` cuando hay emuladores en http. Sin nonces: el sitio se
  prerenderiza y Next mete en línea los scripts del RSC; un nonce obligaría a renderizar cada página por petición (guía
  instalada `node_modules/next/dist/docs/app/guides/content-security-policy.md`, «Without Nonces»). HSTS, `nosniff`,
  `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy` y `Permissions-Policy` ya estaban y siguen igual.
- Dependencia de desarrollo `@firebase/rules-unit-testing` ^6.0.0 (par de firebase ^13); `npm audit`: 0
  vulnerabilidades.

## Medición en producción (solo lectura, D20)

- Colecciones de primer nivel: app-locks, appRoles, appointments, auditLogs, cashDrawerTransactions, counters,
  dailyRentalCharges, database, drivers, fixedMonthlyExpenses, inventoryCategories, inventoryItems, inventoryMovements,
  manualDebts, masterCatalogData, ownerWithdrawals, pricingGroups, publicQuotes, publicServices, purchases,
  rentalPayments, sales, serviceRecords, serviceTypes, settings, suppliers, system, users, vehicleData, vehicleExpenses,
  vehicles, workAreas, workshopConfig. No existen `inventory`, `fixedExpenses`, `systemStats`, `vehicleGroups`,
  `cashDrawerState`, `monthlyBalances`, `dailyCuts`, `payableAccounts` ni `spaAppointments`.
- `workAreas`: 2 docs (2025). `masterCatalogData`: 1 doc.
- Índices desplegados (10): drivers(isArchived, assignedVehicleId), serviceRecords(status asc, serviceDate desc),
  appointments(status, updatedAt), cashDrawerTransactions(type, date desc), serviceRecords(vehicleId, serviceDate desc),
  manualDebts(driverId, date), spaAppointments(status, updatedAt), serviceRecords(status asc, serviceDate asc),
  rentalPayments(driverId, paymentDate), dailyRentalCharges(driverId, date desc). El deploy de índices propondrá borrar
  los que ya no están en el JSON.
- Usuarios (acta 013): 6, con 4 Superadministrador, 1 Tecnico activo y 1 Tecnico archivado; 0 Asesor; `appRoles` con
  'Tecnico' sin acento. Por eso las reglas aceptan las dos grafías.
- **IAM y reglas vivas de Storage (C1V-STO-IAM-01; corregido en la retoma tras el verificador):** el agente de servicio
  de Storage (`service-<núm>@gcp-sa-firebasestorage.iam.gserviceaccount.com`) tiene `roles/firebasestorage.serviceAgent`,
  pero **no** `roles/firebaserules.firestoreServiceAgent` (no existe el binding). Las reglas que sirven HOY el bucket de
  la app (release `firebase.storage/ranoro-jm8l0.firebasestorage.app`, ruleset `0ec29afe` del 17-sep-2026, leído con la
  API de Firebase Rules) **no** consultan Firestore: dejan escribir fotos y logos con `request.auth != null` y
  `image/.*`. Por eso hoy las fotos SÍ suben. El `storage.rules` del repo ya traía `firestore.get` antes de este corte,
  pero nunca se desplegó con él. **Con las reglas nuevas de este corte, que sí consultan Firestore, y sin ese rol, después
  del ship NO sube ninguna foto ni logo:** las reglas cruzadas fallan cerradas. El bucket legado
  (`firebase.storage/ranoro-jm8l0`, ruleset `dbd6fd0d` de 2025) niega todo; ojo, `firebase_get_security_rules(storage)`
  del MCP de Firebase lee ESE bucket y da una lectura falsa del que usa la app.
- **Órdenes que el «Compartir» viejo dejaba sin enlace (H2, solo lectura con la API REST y máscara de campos; el script
  imprimió solo conteos):** 796 órdenes; 1 con CFDI vigente o intento abierto; 0 con `cancellationReason: null`; 0 en las
  que el guardado viejo cambiaba un campo de CFDI o uno bloqueado. Hoy no hay ninguna afectada; el arreglo evita las
  futuras.

## Verificación

- `tests/emulator/firestore-rules.test.ts` (nueva): 34 pruebas por rol (Superadministrador, Asesor, 'Tecnico', 'Técnico',
  archivado, 'Cajero' legado, anónimo). Siembra con `withSecurityRulesDisabled` e ids con prefijo de corrida; nunca
  `clearFirestore` (emulador compartido).
- `tests/emulator/pos-asesor.test.ts` (nueva, retoma H1): 3 pruebas de `sale.service` como Asesor (cliente del
  emulador con su token): dos cancelaciones simultáneas, dos abonos distintos simultáneos y el mismo abono dos veces.
- `tests/emulator/public-portal.test.ts`: +1 prueba (retoma H2), «Compartir» una orden vieja con CFDI vigente y textos
  en `null`.
- `tests/emulator/storage-rules.test.ts` (nueva): 8 pruebas (tipos, tamaño, rutas, sobrescritura, borrado, roles,
  anónimo, logos, `quote-requests`).
- `tests/emulator/staff-hr.test.ts` (nueva): 6 pruebas del guardado y del script contra las reglas reales; probada por
  mutación (sin `deleteField` reprueban 2; el script pisando un hr distinto sin `--forzar` reprueba 1).
- `tests/emulator/service-orders.test.ts`: la prueba de D25 ahora afirma que el Técnico NO reabre una orden final; la
  reapertura de prueba se hace con Admin SDK.
- `tests/unit/firestore-rules-sync.test.ts` (nueva): ata a TypeScript las listas que las reglas repiten (copia pública =
  `PUBLIC_*_FIELDS`; Técnico ⊂ `TECHNICIAN_FIELDS` y sin campos prohibidos; todo campo de CFDI que escribe el servidor
  está protegido; roles = `RULES_ROLE_NAMES` y `STAFF_ROLES`, también en `storage.rules`; `private/hr` = `HR_KEYS` y tope
  de comisión; exclusión de `billing` y `whatsapp-agent`). Probada por mutación: quitar 'Tecnico', quitar `billingData`
  de la protección o darle `paint` al Técnico reprueba cada una.
- `tests/unit/security-headers.test.ts` (nueva): 10 pruebas en tres escenarios (producción, dev con emuladores, build de
  carril); atrapa las 7 mutaciones probadas.
- `curl -I` en dev (`npm run dev:emu`, puerto 3001): `/`, `/cotiza`, `/login`, `/s/<id>`, `/servicios`, `/facturar` y
  `/ubicacion` responden 200 con CSP, HSTS, `nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy` y
  `Permissions-Policy`; `/s/...` además con `X-Robots-Tag`.
- Navegador real (chrome-devtools) con un registro de `securitypolicyviolation` (control positivo con una imagen
  externa): sitio público, login con Google en modo emulador (gapi + iframe), y los tres roles por sus pantallas,
  subida de fotos, vista previa e impresión del ticket. Única violación: «Recalcular gráficas» llama al host de Functions
  del proyecto `demo-*`, que no existe en modo emulador (ya fallaba antes de la CSP).

### Grep-gates (lo que tsc no ve)

| Comando | Resultado |
|---|---|
| `grep -cE "x-api-key\|apiKey\|isService\|timingSafe" src/lib/server-auth.ts` | 0 |
| `grep -rn "x-api-key" src \| wc -l` | 0 |
| `grep -rn "masterCatalogData\|MASTER_CATALOG\|workAreas" src functions/src \| wc -l` | 0 |
| `grep -c '"hosting"' firebase.json` | 0 |
| `grep -n "whatsapp-agent" firestore.rules` | sigue en la exclusión del comodín de `settings` (y lo vigila `firestore-rules-sync.test.ts`) |
| `grep -rnE "\.monthlySalary\|monthlySalary:" src functions/src` fuera de `hr.ts` y `types` | solo lectores del hr, `saveUser` (borra el campo viejo) y `monthlyPayroll` sobre `PayrollRow` |

## Decisiones tomadas (defaults técnicos reversibles)

1. El hr lo lee el staff y el propio usuario; lo escribe solo el Superadministrador. La nómina no cae al campo viejo:
   sin la copia previa al ship sale en «—» o en 0 (por eso el runbook copia antes).
2. La firma se queda en `users` (la usa el editor; D26 solo cubre sueldo y comisión). Riesgo residual: el personal
   activo, incluido el Técnico, sigue leyéndola.
3. `publicServices` conserva `get: if true` (criterio del plan) con lista blanca de escritura; el `list` es del staff.
4. La lista blanca directa del Técnico es más estrecha que la de la Server Action: sin `technicianId` ni
   `bodyworkStage`, que solo cambian por el servidor.
5. Borrado solo del Superadministrador en registros (órdenes, ventas, compras, cuentas por pagar, proveedores, caja,
   cortes, vehículos, citas, artículos); los catálogos conservan el borrado del staff.
6. El candado de CFDI vigente aplica también al Superadministrador (en órdenes y ventas).
7. El Asesor cancela solo ventas del mismo día de CDMX (UTC−6 fijo); Movimientos ya no le pasa `allowPastDays`.
8. `settings/*` solo para el Superadministrador, y `billing` y `whatsapp-agent` cerrados a todo cliente (el cliente nunca
   lee `billing`). `settings/workshopContact` lo escribe el Superadministrador y lo lee el staff.
9. `system/*` lectura del staff; las lecturas operativas exigen uno de los tres roles.
10. Fotos: `get` público (URLs con token del portal y legado), `list` restringido, sin SVG ni sobrescritura.
11. `cashDrawerState` y `monthlyBalances` no tienen escritor en el cliente: escritura del Superadministrador.
12. TTL en `rateLimits.expireAt`.
13. Reglas muertas fuera; los datos de `workAreas` y `masterCatalogData` se quedan.
14. CSP sin nonces, con `'unsafe-inline'` en scripts y estilos; `api.iconify.design` permitido mientras el ticket use
    `@iconify/react`; sin `preload` en HSTS (decisión del dueño) ni COOP (`same-origin` rompe `signInWithPopup`).
15. La comisión es un porcentaje de 0 a 100 en todas partes (reglas, zod, script y seed).
16. Tras la revisión adversarial: directorio de `users` solo para los tres roles, autoedición por lista blanca, abono
    atado a su movimiento de caja, cancelación de orden firmada, tope al importe de caja y corte sin días futuros ni
    historial inventado. `appRoles` sigue legible para cualquier usuario activo (solo nombres de rol y permisos).
17. (Retoma) `updateService` escribe en la orden solo lo que cambia, en vez de tratar `null` y `''` como iguales en la
    regla: la regla sigue estricta, y ningún guardado parcial toca campos que no cambian.
18. (Retoma) La pelea de dos escrituras de caja de la misma venta se resuelve en el cliente: ante `permission-denied`
    se relee la venta del servidor (`getDocFromServer`); la cancelación responde «ya cancelada» y el abono reintenta
    hasta 3 veces si cambió la lista de abonos. Cualquier otro `permission-denied` se propaga igual que antes.

## Revisión adversarial (dos revisores en Opus, medido en el emulador)

**Seguridad** (`/tmp/c15C/review-seguridad.md`, sin hallazgos altos):
- Medio, el abono revisaba `creditPaid` y la app suma `creditPayments[].amount`: un Asesor podía saldar una venta sin
  caja o subir una deuda con un monto negativo → **arreglado** (abono atado a caja y a `creditPaid`).
- Medio, cualquier usuario activo (rol legado incluido) leía el directorio → **arreglado** (`isAnyRole() || isSelf`).
- Medio, el staff podía cancelar una orden a nombre de otro → **arreglado** (firma y motivo). Lo demás del hallazgo
  (pagos o anticipo sin su movimiento de caja, entradas ajenas en `stageLog`) queda como riesgo aceptado: abajo.
- Medio (lectura), editar en la versión nueva a un usuario sin doc hr le borraba el sueldo → **arreglado** (precarga).
- Bajos: autoedición por lista negra → lista blanca; importe de caja sin tope (Infinity) → tope; corte de días futuros e
  historial inventado al volver a cerrar → id de día no futuro e historial igual al cierre anterior. **Arreglados.**

**Regresiones** (`/tmp/c15C/review-regresiones.md`; las suites de flujos corridas como Asesor: 68 de 72, y las 4 que
fallan son R1, dos intencionales y el `getUser` sin `name`):
- R3, Opciones › Mi Taller no cargaba para un no Superadministrador con `admin:settings` → **arreglado** (lectura de
  `workshopContact` para el staff).
- R4, «Limpiar citas fantasma» sin firma → **arreglado**.
- P2, nombres de foto de más de 160 caracteres → **arreglado** (recorte en `PhotoUploader`).
- R1 y R2, carreras de caja: quedaron como riesgo aceptado en el primer cierre; **arreglados en la retoma** (abajo, H1).
- El `getUser` que truena sin `name` lo disparaban usuarios sin nombre que sembraba `storage-rules.test.ts`: la prueba
  ya les pone nombre (y se nombraron los que había dejado en el emulador del carril).

Cada arreglo tiene su caso en `tests/emulator/firestore-rules.test.ts`, y tres se probaron por mutación (sin la caja del
abono, sin la firma de cancelación y sin el día válido del corte, la suite reprueba).

## Retoma tras el verificador independiente (Opus)

El verificador confirmó el corte y dejó cuatro hallazgos bajos y una nota del arnés; los cuatro se arreglaron aquí y
cada arreglo se probó por mutación (copia en `/tmp/c15C/`, restaurada con `cp` y comprobada con `cmp`).

- **H3, el acta decía algo falso del IAM de Storage.** Se corrigió la medición (arriba): hoy las fotos SÍ suben, porque
  el ruleset vivo no consulta Firestore; tras el ship, sin el rol, no sube ninguna. El paso 3 del runbook quedó como
  🔴 BLOQUEANTE, con el comando que lo concede, el que lo comprueba y el aviso del MCP.
- **H2, «Compartir» daba `permission-denied`, también al Superadministrador, en una orden vieja con CFDI vigente y
  `cancellationReason: null`.** La causa: `updateService` reescribía la orden entera con `cleanObjectForFirestore`
  (`src/lib/forms.ts`), que vuelve `''` los `null` de campos de texto, y la regla del candado de CFDI lo tomaba como
  cambio. El arreglo no abre la regla: `updateService` escribe en la orden solo `data`, lo que cambia, y la copia
  pública se sigue armando con la orden completa. Prueba en `public-portal.test.ts`; con la escritura vieja reprueba
  con `PERMISSION_DENIED` como Superadministrador. En producción no hay ninguna orden afectada hoy (conteo arriba).
- **H1, dos cancelaciones simultáneas de la misma venta por un Asesor:** la segunda recibía `PERMISSION_DENIED` (la
  regla exige que la venta no esté Cancelado), y el usuario veía un error aunque la venta sí se canceló. Ahora
  `cancelSale` relee la venta del servidor ante `permission-denied` y, si ya está Cancelado, responde `alreadyCancelled`
  igual que al Superadministrador; si no, propaga el error. Con dos abonos distintos pasaba lo mismo: la regla exige
  que el abono nuevo sea la entrada `n` y que `creditPaid` sea el anterior más el monto. Ahora `registerCreditPayment`,
  ante `permission-denied`, relee: si ya está el abono con su `requestId`, responde «ya registrado»; si la lista de
  abonos cambió desde el intento, reintenta (hasta 3 veces); si no, propaga el error. Pruebas en
  `tests/emulator/pos-asesor.test.ts`: sin el respaldo reprueban las 3.
- **H4, sobrevivían dos mutaciones de `firestore.rules`.** Nuevas pruebas: nadie crea su propio doc de `users` (ni con
  rol de Técnico ni de Superadministrador en el doc), el Asesor no da de alta a otro y el Superadministrador sí; el
  usuario archivado no lee su propio `private/hr`. Con `allow create: if isSuperAdmin() || isSelf(userId)` reprueba la
  primera; con el hr propio sin `isActiveUser()`, la segunda.
- **Arnés (H5):** pendiente para el Corte 18 o 20, abajo. No se tocó `scripts/dev/carril.sh`.

## Riesgos aceptados y documentados

- **Dinero de la orden desde la consola del Asesor:** las reglas no atan `payments`, `depositAmount`/`depositPaidAt` ni
  `stageLog`/`promiseLog` a su movimiento de caja o a su firma; un Asesor con acceso a la consola podría escribirlos sin
  caja. Los flujos de la app sí lo hacen en transacción (actas 006 y 021).
- **Permisos dados al rol equivocado (P1):** si el Superadministrador le da `agenda:manage` (u otro permiso que escriba la
  orden) al Técnico, la regla le niega lo que esté fuera de su lista blanca.

- Los permisos finos (`services:edit`, `finances:delete_entries`…) no se pueden imponer en las reglas: las reglas van
  por rol y la interfaz afina dentro de él.
- Un ID token sigue valiendo hasta 1 h tras archivar a alguien (las reglas no comparan `auth_time`); lo mitiga la
  expulsión de `useAuth` y que las reglas releen `isArchived` en cada petición.
- Hasta el borrado de los originales (48 h tras el ship), producción sigue teniendo `monthlySalary` en `users`, legible
  para el personal activo. AUTH-V02 y SHARED-V05 quedan cerrados en el código y en los datos solo tras ese paso.

## Runbook del Corte 20 y tareas del dueño

1. **Antes del ship:** `node scripts/migrar-sueldos-hr.ts` (simulacro) y luego `--aplicar` con las credenciales de
   producción. Revisar «hr distinto» e «inválido»; un distinto se pisa con `--aplicar --forzar --ids …` solo con el OK del
   dueño. `node scripts/medir-finanzas.ts` debe dar «campo viejo sin hr: 0».
2. **Ship:** reglas, índices y front juntos (`firebase deploy --only …,firestore:rules,firestore:indexes,storage` del
   ship). El deploy de índices crea `serviceRecords(vehicleId, status, serviceDate desc)` y `quoteRequests(status,
   createdAt desc)` y propondrá borrar los 8 de producción que ya no están en el JSON (los 4 de flotilla,
   `spaAppointments`, `serviceRecords(status, serviceDate asc)` y los dos sin consulta); se acepta en la terminal (o `--force`), pero el de `drivers` solo cuando ya no exista
   `generateDailyRentalCharges` (el Corte 7 la borra en ese mismo deploy).
3. **🔴 IAM — BLOQUEANTE, ANTES del deploy de `storage`:** sin `roles/firebaserules.firestoreServiceAgent` en el agente
   de Storage, las reglas nuevas niegan TODA subida (fotos de órdenes y logo). No hay que fiarse del aviso del CLI.
   firebase-tools 15.34 (`lib/rulesDeploy.js`, `checkStorageRulesIamPermissions`) solo pregunta «Cloud Storage for
   Firebase needs an IAM Role to use cross-service rules. Grant the new role?» en modo interactivo. Con
   `--non-interactive`, sin TTY o si detecta un agente de IA (`lib/command.js`, `detectAIAgent`), **se lo salta en
   silencio** y despliega igual. Y si la consulta de IAM falla, solo deja un aviso. El dueño lo concede antes del ship:

   ```bash
   PN=$(gcloud projects describe ranoro-jm8l0 --format='value(projectNumber)')
   gcloud projects add-iam-policy-binding ranoro-jm8l0 \
     --member="serviceAccount:service-${PN}@gcp-sa-firebasestorage.iam.gserviceaccount.com" \
     --role="roles/firebaserules.firestoreServiceAgent" --condition=None
   ```

   Para comprobarlo (debe imprimir esa cuenta de servicio):

   ```bash
   gcloud projects get-iam-policy ranoro-jm8l0 --flatten="bindings[].members" \
     --filter="bindings.role=roles/firebaserules.firestoreServiceAgent" --format="value(bindings.members)"
   ```

   Tras el ship, subir una foto real como Técnico y como Asesor. Para ver las reglas vivas no sirve
   `firebase_get_security_rules(storage)` del MCP (lee el bucket legado `ranoro-jm8l0`, que niega todo): hay que leer el
   release `firebase.storage/ranoro-jm8l0.firebasestorage.app` (consola de Firebase › Storage › Reglas, o la API
   `firebaserules.googleapis.com/v1/projects/ranoro-jm8l0/releases`).
4. **48 h después:** `--borrar-originales` en simulacro y luego con `--aplicar`. Un rollback de App Hosting es seguro
   mientras no se hayan borrado los originales.
5. **QA tras el ship:** popup real de Google en Chrome de escritorio y Safari de iPhone con la consola abierta (CSP);
   Firestore, Storage y tokens reales en `/dashboard`, una orden con fotos y `/solicitudes/<id>`; «Recalcular gráficas»
   contra la callable real; abrir dos o tres órdenes viejas con fotos (si alguna usa un host distinto de
   `firebasestorage.googleapis.com`, `img-src` la bloquea); HSTS por https; subir una foto como Técnico; que el Asesor no
   vea botones de borrar.

## Pendientes para otros cortes

- **Corte 18:** quitar `monthlySalary?` y `commissionRate?` de `User` y `monthlySalary?` de `Personnel` en
  `src/types/index.ts` (archivo caliente, no de este corte); las funciones sin llamador de `cash.service`
  (`setInitialBalance`, `getInitialBalance`, `setMonthlyBalances`, `getMonthlyBalances`); el ícono de WhatsApp de
  iconify por un SVG local (y entonces quitar `api.iconify.design` de la CSP y de su prueba).
- **Tras el borrado de originales:** `firestore.rules` puede quitar `monthlySalary` y `commissionRate` de los inmutables
  del auto-update de `users`.
- `getUser` de `service.service.ts` truena si un doc de `users` no tiene `name` (`u.name.toLowerCase()`); en producción
  los 6 tienen nombre, pero conviene blindarlo cuando se toque ese archivo.
- **Corte 18 o 20, arnés de carriles (H5):** `tests/emulator/storage-rules.test.ts` puede caer con `ENOENT` en
  `${os.tmpdir()}/firebase/storage/blobs`, porque todos los carriles comparten esa carpeta: el emulador de Storage de un
  carril la borra al apagarse y le quita los blobs al de otro. Arreglo: un `TMPDIR` propio por carril (en el gancho de
  carriles o en `npm run emu`). No se tocó `scripts/dev/carril.sh`, que es el gancho congelado del plan; mientras tanto,
  si cae así, se vuelve a correr con el emulador recién levantado.

## Para AGENTS.md

- Sueldo y comisión viven en `users/{uid}/private/hr` (`src/lib/hr.ts`, copia exacta en `functions/src/shared/hr.ts`);
  nunca se leen ni se escriben en `users/{uid}`; la nómina se arma con `payrollRows`.
- Reglas por rol fijo (texto exacto, 'Tecnico' y 'Técnico'); borrar registros es solo del Superadministrador; las listas
  que `firestore.rules` repite de TypeScript las ata `tests/unit/firestore-rules-sync.test.ts`, y cada regla la prueba
  `tests/emulator/firestore-rules.test.ts` (`RANORO_EMULATOR_TESTS=1`, `--no-file-parallelism`; nunca `clearFirestore`).
- La CSP vive en `next.config.mjs` (`contentSecurityPolicy()`); un origen nuevo (SDK, mapa, CDN) se agrega ahí y en
  `tests/unit/security-headers.test.ts`.
- `storage.rules` consulta Firestore: el agente de Storage necesita `roles/firebaserules.firestoreServiceAgent`, y el CLI
  se lo salta en silencio sin TTY, con `--non-interactive` o con un agente de IA; las reglas vivas del bucket de la app se
  leen del release `firebase.storage/ranoro-jm8l0.firebasestorage.app`, no con el MCP (lee el bucket legado).

## Estado del ship

- **Commit:** pendiente (coordinador). **Ship:** PENDIENTE (Corte 20), con el orden del runbook de arriba.
- **Gates (15-dic, final):** `npm run typecheck` 0 errores; `npm run typecheck:functions` 0; `npm test` 67 archivos y
  1070 pruebas en verde (11 archivos de emulador se saltan sin la variable); `npm run lint` 0 errores y 18 avisos, todos
  de antes; `npm --prefix functions run lint` y `run build` en verde; emulador del carril
  (`RANORO_EMULATOR_TESTS=1 npx vitest run tests/emulator --no-file-parallelism`) 11 archivos y 129 pruebas en verde, dos
  corridas seguidas. `npm audit` 0 vulnerabilidades.
- **Gates tras la retoma (15-dic):** `npm run typecheck` y `typecheck:functions` 0 errores; `npm test` 67 archivos y 1070
  pruebas en verde (12 archivos de emulador se saltan sin la variable); `npm run lint` 0 errores y los mismos 18 avisos
  de antes; `npm --prefix functions run lint` y `run build` en verde; eslint de los archivos tocados limpio; emulador
  del carril (puertos 8191, 9110 y 9309) 12 archivos y 134 pruebas en verde, también reglas y Storage, dos corridas
  seguidas. Emuladores apagados y puertos libres al cerrar.
