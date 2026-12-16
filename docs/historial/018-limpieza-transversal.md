# 018 · LIMPIEZA TRANSVERSAL (15-dic-2026)

**Estado:** construido y verde en el carril A (`plan/2026-12-15-durango-carroceria/A`). **PENDIENTE commit** (lo hace el
coordinador, con `git add` por ruta, incluidos los borrados) y **PENDIENTE ship** (runbook del Corte 20). En producción no
se leyó ni se escribió nada: todo corrió en la suite unitaria, en `next build` y en los emuladores del carril
(`demo-ranoro-c2`). Corte 18 de `docs/planes/2026-12-15-durango-carroceria.md`, riesgo normal, decisión D28.

## Lo que pidió el dueño

Del plan, sección «Corte 18», verbatim en lo esencial. **Objetivo:** cero código muerto y cero dependencias sin uso, con
lint limpio de imports. **Alcance:** desinstalar `@react-pdf/renderer`, `framer-motion`, `next-themes` e `@iconify/react`
si llegan a 0 usos y regenerar el lock; CSS muerto; ESLint sin warnings de imports y variables sin usar («hoy 238»;
medido al arrancar: 18); código muerto comprobado por grep; `permissions.ts` solo con ids evaluados; `vehicle.service.ts`
separado; herramientas de Mantenimiento convertidas a scripts (D28); índices que entregaron otros cortes; `.firebase/` en
`.gitignore` y fuera de git; basura heredada (`.agents/workflows/fbs-to-agy-export.md`,
`functions/functions/package-lock.json`, `functions/.eslintrc.json`, `functions/.DS_Store`); metadata de los locks con
`npm install --package-lock-only` en raíz y functions (C1V-LOCK-META-01). **Cubre** SHARED-04, SHARED-10, SHARED-18,
SHARED-25 a SHARED-30, SHARED-34; AUTH-14, AUTH-16, AUTH-19, AUTH-V07; FIN-24; CAT-02, CAT-07 a CAT-09, CAT-16, CAT-17,
CAT-23, CAT-31 a CAT-33, CAT-36, CAT-37; POS-24; SEC-13, SEC-14; FLOT-23; WEB-09, WEB-46; C1V-LOCK-META-01; y todo id
abierto que sea de limpieza (aparecieron BILL-18, SEC-23, SHARED-13, PIVOT-V11, PIVOT-V12 y los bajos de las actas 004,
007, 010, 011, 012, 013 y 015). **Aceptación:** `npm ls` sin las dependencias retiradas; build, lint con 0 warnings de
unused, typecheck y tests en verde; prueba de cobertura de `ALL_PERMISSIONS`.

## Lo construido

Ultracode autorizado: un workflow (`wf_3d07444f-373`) con cinco paquetes en paralelo sobre archivos disjuntos (A catálogo,
B dinero, C mantenimiento, D auth, E interfaz), un paquete F de tipos después, y dos verificadores Opus (A-B-C y D-E-F).
La sesión hizo lo transversal (dependencias, locks, basura, ESLint) y atendió los hallazgos de los verificadores.

**Dependencias y basura (sesión).** `npm uninstall` de `@react-pdf/renderer`, `framer-motion`, `next-themes`,
`@iconify/react` y `use-debounce` (también sin usos); `npm install --package-lock-only` en raíz y en `functions/`
(engines del lock de functions pasó de 22 a 24). `npm ls` de los cinco: `(empty)`; `npm audit`: 0 vulnerabilidades.
`sharp` se queda: lo usa Next para imágenes (knip da falso positivo, igual que `postcss-load-config`, que es solo un tipo
en JSDoc). Borrados del disco (trackeados; el coordinador hace `git add` de cada ruta borrada):
`.firebase/hosting.cHVibGlj.cache`, `.agents/workflows/fbs-to-agy-export.md`, `functions/functions/package-lock.json`,
`functions/.eslintrc.json`, `.idx/dev.nix` y `.idx/mcp.json` (Firebase Studio: Node 20 y projectId `demo-app`).
`functions/.DS_Store`, `knip_output.txt` y `ts_errors.txt` ya no existían. `.gitignore` lleva `.firebase/`.

**ESLint (SHARED-34, sesión).** Activadas como error las reglas de react-hooks v7 que hoy dan 0 (static-components,
use-memo, void-use-memo, immutability, globals, error-boundaries, purity, set-state-in-render, config, gating;
unsupported-syntax como warn). Fuera, medidas el 15-dic: set-state-in-effect (24), refs (11), incompatible-library (11) y
preserve-manual-memoization (1). Quitado el glob muerto `src/functions/**` y los de `tailwind.config.*`/`prettier.config.*`;
quitado `sourceType: 'script'` (el paquete es ESM) y `functions/eslint.config.js` como `commonjs`. Una sola config en
`functions/`. `npm run lint` y `npm --prefix functions run lint`: 0 errores y 0 avisos.

**Paquete A (catálogo).** Nuevos `src/lib/services/vehicle.service.ts` y `pricing.service.ts` (POS-24: lo de vehículos y
precios sale de `inventory.service.ts`; borradas `getVehicleCount`, `getVehicleDocRef`, `onVehiclesUpdatePromise`,
`onServiceTypesUpdatePromise`), `src/lib/pricing/catalog.ts` y `tests/unit/pricing.test.ts`. CAT-16: `calcServicePrice`
devuelve líneas «Insumo faltante» / «Aceite faltante» y `hasMissing`, todo con `round2`. CAT-17: «Otro (escribir)» con
estado propio `customType`. CAT-31: el borrador de aceites se compara con su base y un snapshot ajeno no pisa cambios sin
guardar (aviso). CAT-32: `seedDefaultPartTypes` en un `writeBatch` con `planPartTypeSeed`. CAT-33: «¿Salir sin guardar?»
en el detalle de grupo. CAT-23: grep-gate en 0; `createNewMake`/`deleteMake` se movieron a `vehicleService` (sí se usan).

**Paquete B (dinero).** FIN-24: fuera `get/setInitialBalance` y `get/setMonthlyBalances` de `cash.service.ts`, sus tipos
y los `match` de `cashDrawerState` y `monthlyBalances` en `firestore.rules` (quedan en deny-by-default; los datos se
conservan). SHARED-30: `parseMoney` en `src/lib/money.ts` (copia exacta en `functions/src/shared/money.ts`) para texto
con formato de moneda; `PaymentDetailsDialog` y `PaymentSection` lo usan. `inventoryCostsFrom` único en
`money-helpers.ts` (sin los `@deprecated`). `isBeingInvoiced` en `service.service.ts` y `cancelService` rechaza con
`invoicingLockAt` vigente. `DEPOSIT_RATE = DEPOSIT.percent / 100` desde `business.ts`. `use-finance-data` pasó a
`src/hooks/`. Seed sin `cashDrawerState` y con `IVA_RATE`/`round2` (PIVOT-V11). Facturapi: un 400/422 solo llega textual
al público si nombra un dato del receptor (`RECEIVER_FIELD`).

**Paquete C (mantenimiento, D28).** Fuera la pestaña Mantenimiento de Opciones
(`config-mantenimiento-content.tsx`, 586 líneas, lecturas completas y escrituras masivas desde el navegador). Nuevos
`scripts/cancelar-citas-vencidas.ts` y `scripts/sincronizar-ultimo-servicio.ts` sobre `scripts/lib/mantenimiento.ts` y
`scripts/lib/script-base.ts`: dry-run por defecto, `--aplicar`, `--limit`, `--revertir`, autor `claudio` /
«Cambios de Claudio», informe en `~/ranoro-informes/`. «Normalizar folios» se retiró sin script (D27: los folios legacy
no se tocan), «Fechas de entrega» ya la cubre `scripts/rellenar-fecha-entrega.ts` y «Stock negativo» ya lo mide
`scripts/medir-pos.ts` (poner 0 perdería información; decide el dueño).

**Paquete D (auth).** AUTH-14: prueba de cobertura de `ALL_PERMISSIONS` en `tests/unit/permissions.test.ts`;
`LEGACY_ID_MAP` sin entradas vacías. AUTH-19: `src/app/(app)/personal/lib/commission-rows.ts` (archivados solo en los
meses con órdenes, sin sueldo base, `round2`). Solicitudes con `staffOnly` en `navigation.ts`; `canSeeNavItem`,
`visibleNavSections` y `homeHref` reciben el rol. `/acceso-denegado` con texto neutral y «Volver a ingresar». Bajos del
acta 013: carrera del último Superadministrador (`guardedUserWrite` transaccional), día de sesión guardado en el equipo y
porcentaje de comisión con `round2`.

**Paquete E (interfaz).** SHARED-26/27: fuera `ThemeProvider`, `@custom-variant dark`, las clases `dark:`, las
animaciones de accordion y `fade-out`; un solo `@media print`. SHARED-18: `Badge` pinta el 0. SHARED-29: el `className`
de `Input` va al `<input>` y el nuevo `containerClassName` al contenedor; los 116 usos con `className` de 37 archivos
pasaron idénticos a `containerClassName` (aspecto sin cambio, comparado por script). SHARED-28:
`src/lib/table-manager.ts` (`isDateSortKey` explícito, `clampPage`). Ícono de WhatsApp como SVG local en
`social-icons.tsx`: `api.iconify.design` sale de la CSP. Warnings de lint de imports y variables: 0.

**Paquete F (tipos).** Fuera `AppRoleName` (`AppRole.name: string`), `NavigationEntry`, `Area`, `Personnel`,
`CashDrawerTransaction`, `MonthlyFixedExpense`, `TicketType` y re-exports sin importador; `User` sin `monthlySalary` ni
`commissionRate` (viven en `private/hr`, acta 015); `SaleReceipt` tipado sin índice `any`; 9/12/18/24 MSI fuera de
`PaymentMethod` y `PAYMENT_METHODS` (D25; `isOfferedPaymentMethod` sigue rechazando lo histórico). `QuoteRequest` no se
movió: vive con sus constantes y validaciones en `src/lib/quote-requests/shared.ts`.

## Hallazgos de los verificadores y lo que se hizo

Verificador A-B-C: 19 comprobaciones bien (tsc raíz y functions, eslint, 1126 pruebas, reglas 36/36, `vehicle.service`
idéntico a lo movido…). Verificador D-E-F: 16 bien (116 pares de `Input` idénticos, CSS compilado sin `dark` ni
accordion, CSP…). Atendidos en la sesión:

- **Medio (auth):** `guardedUserWrite` hacía `auth.updateUser` dentro del callback de la transacción, que el Admin SDK
  repite con concurrencia optimista. Ahora la transacción solo lee rol y archivo, aplica la guarda, escribe y devuelve el
  estado previo; Auth va después y, si falla, `restoreStanding` deshace (con `FieldValue.delete()` si no había rol). Al
  editar: `getUser` (sin cuenta = legado, no escribe) y `getUserByEmail` (correo de otra cuenta = rechazo) ANTES de
  escribir. `tests/unit/usuarios-acciones.test.ts` simula los reintentos: 17/17, y la mutación con el efecto dentro del
  callback hace fallar 2.
- **Medio (auth):** el día de sesión solo se escribía al cerrar; un login fresco con el día viejo guardado parecía sesión
  vieja. Nuevo `src/lib/auth/session-day.ts` (`LOGIN_DATE_KEY`, `markSessionStart`, `readSessionDay`, `writeSessionDay`)
  y `/login` llama `markSessionStart()` antes de navegar. `tests/unit/session-day.test.ts`.
- **Medio (auth, BAJO-2):** el paquete D conservaba la caché si había escrituras sin confirmar cuando Auth ya cerró;
  esa cola ya no se puede esperar (Firestore cambió de usuario) y dejaba datos en un equipo compartido
  (C1V-SEC-CACHE-01). Revertido a `endSession(destination, { signOut: false })`, que borra la caché sin esperar.
- **Medio (mantenimiento):** `sincronizar-ultimo-servicio` podía retroceder la fecha de un vehículo cuya entrega más
  reciente aún no tiene `deliveryDateTime`, y convertía fechas que no son texto. Ahora salta ambos casos y los cuenta;
  el encabezado exige correr antes `rellenar-fecha-entrega.ts --aplicar`. 14/14 y simulacro en el emulador sin escribir.
- **Bajo (catálogo):** CAT-31 adoptaba el snapshot propio tras guardar con datos viejos del cierre; ahora lee
  `dirty`/`baseOils` de un `useRef`. El bote de basura de aceites se ve y actúa solo con `canDelete`.
- **Bajo (Facturapi):** «El RFC del emisor no se encuentra en la LCO del SAT» pasaba la lista blanca por decir «RFC».
  Nuevo `ISSUER_MENTION` (emisor, organización, certificado, CSD, serie, folio): manda al mensaje genérico aunque cite un
  campo del receptor. Probado por mutación.
- **Bajos de texto y copia:** descripción de Opciones, comentario de `isOfferedPaymentMethod` (las dos copias idénticas),
  `round2` en subtotal e IVA del seed, y `toNumber`/`toNumberLoose` locales de `ServiceSummary`, `ServiceItemCard` y
  `service-items-editor` cambiados por `parseMoney`.
- **Reclamos falsos detectados:** F dijo que no quedaba `as any` (quedan 55; eran 60). E dio WEB-09 y FLOT-23 como «ya
  cerrados»: en HEAD el `package.json` aún listaba las dos dependencias, las quitó este corte. B dijo que el seed quedaba
  con `round2` y no era así (corregido aquí).
- **Carrera de la suite de emulador (anterior a este corte):** `service-orders` (SRV-16) fallaba al correr la carpeta
  entera porque `quote-requests` convierte una solicitud y toma un folio del mismo `system/serviceFolioCounter`. Pasaba
  sola. `vitest.config.ts` ahora tiene dos proyectos: `unit` en paralelo y `emulator` con `fileParallelism: false`.
  Tres corridas seguidas: 12/12 archivos, 136/136.

## Estado por id

| Id | Estado | Nota |
|---|---|---|
| SHARED-04 | ya cerrado | `capitalizeWords` con `\p{L}` y `tests/unit/capitalize-words.test.ts` |
| SHARED-10 | ya cerrado | 0 lectores de `authUser`; la regla `userId == auth.uid` queda para Corte 19 |
| SHARED-13 | ya cerrado | `money-helpers` no importa servicios |
| SHARED-18 | cerrado | `Badge` pinta el 0 |
| SHARED-25 | ya cerrado | el ícono del toast sale de `variant` |
| SHARED-26 | cerrado | CSS muerto fuera; `--chart-*`/`--sidebar-*` y animate-in/out son vivos; impresión a QA |
| SHARED-27 | cerrado | sin tema oscuro |
| SHARED-28 | cerrado | `src/lib/table-manager.ts` |
| SHARED-29 | cerrado | `Input` con `containerClassName` |
| SHARED-30 | cerrado | `parseMoney` |
| SHARED-34 | cerrado | `no-explicit-any` sigue apagado (55 `as any`) y 4 reglas de react-hooks fuera (47 avisos) |
| AUTH-14 | cerrado | cobertura de `ALL_PERMISSIONS` |
| AUTH-16 | ya cerrado | `authUser` sin lectores |
| AUTH-19 | cerrado | `commission-rows.ts` |
| AUTH-V07 | cerrado | `WorkshopAppointment` ya no existía |
| FIN-24 | cerrado | sin lectores ni reglas de `cashDrawerState`/`monthlyBalances` |
| CAT-02, 07, 08, 09, 36, 37 | cerrado | D28: pestaña fuera, dos scripts nuevos |
| CAT-16, 17, 23, 31, 32, 33 | cerrado | ver paquete A |
| POS-24 | cerrado | `vehicle.service.ts` y `pricing.service.ts` |
| SEC-13, SEC-14, SEC-23 | ya cerrado | grep en 0; `firebase.json` sin `hosting` |
| BILL-18 | ya cerrado | no hay `billing.service.ts` |
| FLOT-23, WEB-09 | cerrado | dependencias desinstaladas en este corte |
| WEB-46 | cerrado | `.firebase/` borrado e ignorado; los dos `.txt` ya no existían |
| C1V-LOCK-META-01 | cerrado | locks regenerados |
| PIVOT-V11 | cerrado | 1.16 solo estaba en el seed |
| PIVOT-V12 | no reproducido | 48 h y $250 solo en `INVOICE_POLICY` |

Índices compuestos: revisados los cuatro de los cortes anteriores, todos con consulta viva; sin cambio.

## Decisiones tomadas en la sesión (técnicas, reversibles)

- Borrar `.idx/` (configuración de Firebase Studio con Node 20 y projectId `demo-app`).
- react-hooks v7 parcial: solo las reglas que hoy dan 0; las cuatro con avisos quedan anotadas.
- BAJO-2: si Auth ya cerró, se pierde la cola sin conexión de esa persona antes que dejar sus datos en la caché.
- Auth fuera de la transacción de usuarios, con restauración del estado previo si falla.
- El día de sesión se marca al entrar por `/login`.
- Archivados en comisiones sin sueldo base y solo en meses con órdenes.
- `QuoteRequest` no se mueve a `src/types`.
- Ícono de WhatsApp monocromo local (adiós iconify).
- `Input`: `className` al control, `containerClassName` al contenedor.
- Reglas de `cashDrawerState` y `monthlyBalances` cerradas (deny-by-default), datos conservados.
- La suite de emulador corre sus archivos en serie.
- El alta de insumo desde la orden (`new-inventory-item.ts`) no se tocó: duplica stock con la compra (bug del Corte 10),
  queda propuesto abajo.

## Grep-gates (15-dic-2026, carril A)

En `src` y `functions/src`, 0 coincidencias de: imports de `framer-motion|next-themes|@iconify/react|@react-pdf/renderer|use-debounce`;
`dark:`; `iconify`; `cashDrawerState`; `monthlyBalances`; `ThemeProvider`; `get/setInitialBalance|get/setMonthlyBalances`;
`config-mantenimiento`; `AppRoleName|WorkshopAppointment|InitialCashBalance`; `accordion-(down|up)`. `as any` en `src`:
55. knip: solo `sharp` y `postcss-load-config` (falsos positivos).

## Gates

- `npm run typecheck` y `npm run typecheck:functions`: verde.
- `npm run lint`: 0 errores, 0 avisos. `npm --prefix functions run lint`: verde. `npm --prefix functions run build`: verde.
- `npm test`: 75 archivos / 1134 pruebas verdes (12 archivos y 136 pruebas de emulador saltadas sin la variable).
- Emulador del carril (`RANORO_EMULATOR_TESTS=1`, `demo-ranoro-c2`): 12 archivos / 136 pruebas, tres corridas seguidas.
- `npm run build` (`next build`): verde, 40 páginas.
- `npm ls` de las cinco dependencias retiradas: `(empty)`; `npm audit`: 0.
- Diff (139 archivos, +1115/−2659, más 18 nuevos) sin secretos; `git status` sin basura.

## Estado del ship

- **Commit:** PENDIENTE (coordinador). Los borrados van con `git add <ruta>` de cada archivo borrado.
- **Ship:** PENDIENTE (Corte 20). El orden normal sirve: el push sube el front que ya no lee `cashDrawerState` ni
  `monthlyBalances`, y luego `firebase deploy` sube las reglas que los cierran. No hay migración.
- **Tras el ship (dueño, en este orden, primero en simulacro):** `scripts/rellenar-fecha-entrega.ts`, luego
  `scripts/sincronizar-ultimo-servicio.ts`, y `scripts/cancelar-citas-vencidas.ts`.

## Para AGENTS.md

- «Capa de servicios»: la lista real es `service.service.ts`, `service-search.service.ts`, `sale.service.ts`,
  `inventory.service.ts`, `vehicle.service.ts` (vehículos y catálogo de marcas), `pricing.service.ts` (listas de precios),
  `cash.service.ts`, `finance.service.ts`, `admin.service.ts`, `agenda.service.ts`, `purchase.service.ts`,
  `quote-request.service.ts`, `dashboard.service.ts`, `export.service.ts`. Ya no hay `rental` ni `personnel`.
- «Colecciones»: `cashDrawerState` y `monthlyBalances` sin lectores ni reglas (deny-by-default, datos conservados).
- `Input` (`src/components/ui/input.tsx`): `className` estiliza el control; el contenedor va en `containerClassName`.
- Las herramientas de mantenimiento son scripts con dry-run (`scripts/cancelar-citas-vencidas.ts`,
  `scripts/sincronizar-ultimo-servicio.ts`); no hay pestaña Mantenimiento en Opciones.
- `scripts/dev/emu.sh` usa un `TMPDIR` propio por carril (los blobs de Storage ya no se cruzan).
- El día de sesión vive en `src/lib/auth/session-day.ts`; `/login` lo marca al entrar.
- Solicitudes (`/solicitudes`) es `staffOnly` en `navigation.ts`.
- `use-finance-data` vive en `src/hooks/`.
- `vitest.config.ts` tiene proyectos `unit` y `emulator`; el de emulador corre sus archivos en serie.
- `parseMoney` (`src/lib/money.ts`) es el único parser de importes capturados como texto.

## Pendientes

- **Dueño:**
  - Órdenes cobradas con «Crédito» no crean cuenta por cobrar; se recomienda quitar «Crédito» de los métodos de órdenes.
  - La garantía tiene textos distintos en `src/app/(site)/legal/terminos/page.tsx` y `legal-text.ts` (Corte 20 y
    abogado, D17).
  - Los 11 stocks negativos.
  - Correr los scripts de mantenimiento tras el ship (orden arriba).
  - Si hace falta un campo `archivedAt` para fechar archivados.
- **Corte 19 (QA):**
  - Impresión: `@page 80mm auto` y el `@media print` consolidado.
  - Clases de `Input` que nunca llegaron al control.
  - CAT-17/31/33 con mecánica encendida.
  - `/acceso-denegado`, y archivar o cambiar rol (ahora transaccional).
  - Solicitudes para el Técnico.
  - SHARED-10: regla `userId == auth.uid`.
- **Ids propuestos (sin reservar):**
  - C18-STOCK-DUP: `new-inventory-item.ts` llama `addItem` sin actor y con stock inicial que la compra vuelve a sumar.
  - C18-VENCE-MIN: mensaje de fecha mínima de vencimiento en `service-purchase-dialog`.
  - C18-HOOKS-4: las cuatro reglas de react-hooks con 47 avisos.
  - C18-ANY-55: 55 `as any` y `no-explicit-any` apagado.
