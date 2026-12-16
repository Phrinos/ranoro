# 014 · FACTURACIÓN CFDI 4.0 Y PAUSA (15-dic-2026)

**Estado:** construido y verde en el carril C (`plan/2026-12-15-durango-carroceria/C`). El bloqueo del primer intento
(cómo acredita el cliente que el ticket es suyo) lo resolvió el dueño con **D35 = opción A**, implementada en la retoma
(«La orden se factura desde su enlace (D35)»). La facturación sigue en pausa por D16. **PENDIENTE commit** (lo hace el
coordinador) y **PENDIENTE ship** (runbook del Corte 20). No escribió nada en producción: allí solo leyó por MCP el
metadato del backend de App Hosting (runtime y rollout). Nunca leyó `settings/*` de producción. Todas las pruebas fueron
unitarias o en los emuladores del carril (`demo-ranoro-c1`). Corte 14 de `docs/planes/2026-12-15-durango-carroceria.md`,
**riesgo alto (fiscal)**. Decisión D16 (facturación en pausa) y D19 (crédito no se factura en línea).

## Lo que pidió el dueño

Del plan, verbatim: alcance `src/lib/server/facturapi.ts`, `src/app/(public)/facturar/**`, `src/app/(app)/facturacion/**`
y la descarga. «Flag de pausa (D16): aviso en `/facturar` con noindex y fuera del sitemap; se ocultan "Timbrar" y los
botones relacionados. Sin mock persistido. Solo timbran órdenes Entregadas y ventas Completadas. `idempotency_key`. Rate
limit con IP confiable. NFC. El total cuadra con el ticket. Un único `<Toaster/>` en la raíz. Acción "Cancelar CFDI".
Scripts para medir los `mock_inv_*` y el `facturapiPass`. Revisar `apphosting.yaml` (`maxInstances` 2) y confirmar que
App Hosting acepta Node 24 (C1V-DEP-NODE24-01); dejar ambas decisiones en el acta. Rate limit compartido entre instancias
y sin crecimiento ilimitado del Map (C1V-SEC-RL-01).»

Criterios de aceptación: con el flag apagado no se puede timbrar, ni por UI ni llamando la action; sin llave live no se
persiste nada; test de 409 e idempotencia; grep de `<Toaster` = 1. D16: con `features.facturacion=false`, `/facturar`
muestra un aviso con noindex y la app oculta «Timbrar»; el código se corrige igual.

Cubre BILL-01…BILL-25 (salvo BILL-19, BILL-21 y BILL-22, hechos en los cortes 4 y 10; BILL-20 no existe en el archivo de
hallazgos), BILL-V01, BILL-V02, SEC-01, SEC-02, SEC-03, SEC-17, SEC-18, SEC-V01, SEC-V02, SHARED-01, WEB-03, WEB-29,
WEB-30, WEB-V05, PIVOT-35, PIVOT-36, C1V-SEC-RL-01 y C1V-DEP-NODE24-01. Pendientes heredados: Toaster raíz (cortes 8, 11,
12), `/facturar?folio=` con `folio || publicId` y `findTicketAction` sin el id de la orden (Corte 12), solo órdenes
Entregadas (Corte 21: el anticipo ya tiene recibo), texto de ventas a crédito (Corte 10), concepto con la pieza (Corte 9),
IP desde un solo helper y B1 de memoria (Corte 11).

## Lo construido

### Módulos neutros (`src/lib/billing/`, se importan desde cliente y servidor)
- `policy.ts` — `INVOICE_POLICY` (48 h, cierre 20:00 el último día del mes, reemisión $250), `INVOICEABLE_STATUS`
  (`serviceRecords: 'Entregado'`, `sales: 'Completado'`), `INVOICE_MESSAGES` (todos los textos del portal, incluida la
  pausa), `invoicingDateOf` (entrega de la orden; `saleDate ?? createdAt` de la venta), `invoicingWindowError` (falla
  cerrado sin fecha legible) e `INVOICE_POLICY_TEXT` (lo leen el portal y la hoja de servicio: PIVOT-36, BILL-25).
- `customer-schema.ts` — UN esquema zod del receptor para formulario y servidor (BILL-14): `normalizeFiscalText`
  (mayúsculas, sin acentos ni diéresis, **conserva la Ñ en NFC**: BILL-10), `normalizeRfc`, validación de persona contra
  régimen y de uso contra régimen.
- `portal.ts` — `PublicTicketSummary`, `FindTicketResult`, `CreateInvoiceResult`: lo único que recibe el portal.
- `invoice-row.ts` — `InvoiceRow`, `invoiceStatusInfo`, `canRequestCancellation`, `CANCEL_MOTIVES` (solo 02 y 03).

### Servidor
- `src/lib/server/facturapi.ts` (reescrito) — **sin modo mock** (SEC-01, BILL-02, WEB-V05): `getFacturapiClient` devuelve
  cliente solo con `liveSecretKey` válida; `sk_test_` solo fuera de producción (`testKeysAllowed`), y `testSecretKey` ya
  no es respaldo (BILL-V01). Forma de pago por el método de mayor importe con el anticipo como un pago más (SEC-V02,
  BILL-09); crédito del taller detectado en cualquier pago o con `isCreditSale` (D19). Conceptos: «trabajo — pieza»
  (Corte 9), clave **78181501** para carrocería, 78181500 para mecánica legada, 01010101/H87 para mostrador; ventas con
  cantidad real solo si el precio cabe en centavos (BILL-08). `planInvoice` exige que los conceptos sumen el total.
  `idempotencyKeyFor` = `ranoro-{orden|venta}-{id}-{n.º de CFDI cancelados}` (BILL-13, SEC-02). `stampInvoice` con
  receptor en línea (sin `customers.create`: BILL-15), PUE, `tax_included` con IVA 16 %, `external_id` e
  `idempotency_key`, timeout de 25 s; un 409 recupera el CFDI por `external_id`. Correo por `sendByEmail` (Facturapi no
  lo manda solo: BILL-06, WEB-30). Cancelar (`cancelSatInvoice`) y consultar (`retrieveSatInvoice`).
- `src/lib/server/invoicing.ts` (nuevo, núcleo del portal) — `findTicketForInvoice`: valida, lee el flag, cuenta el
  intento, busca la orden por su enlace o la venta por su folio (D35, ver la retoma), y **nunca devuelve el id ni datos
  del cliente** (BILL-05); avisa plazo, estado y crédito ya en la búsqueda (BILL-23). `createInvoiceForTicket`: valida
  los datos ANTES del candado (BILL-V02), relee el flag sin caché (D16), limita, toma un candado de 90 s en transacción,
  timbra, **no persiste nada si `livemode` es false** (BILL-V01), guarda ticket + índice `cfdiInvoices/{invoiceId}` +
  `auditLogs` en un lote con reintentos (SEC-02) y suelta el candado en cualquier salida sin registro. Errores al público
  solo con mensajes propios (BILL-24).
- `src/lib/server/invoice-admin.ts` (nuevo) — historial paginado de `cfdiInvoices` (25 por página, BILL-17),
  `cancelInvoice` (motivo 02/03; el ticket recibe `canceledInvoiceIds` solo cuando queda cancelado: BILL-04),
  `refreshInvoiceStatus` (también corrige `livemode`), `readBillingConfig` y `saveBillingKey` (rechaza `sk_test_` en
  producción y borra `testSecretKey`, `facturapiUser`, `facturapiPass`: SEC-18, BILL-16).
- `src/lib/server/shared-rate-limit.ts` (nuevo) — límite compartido entre instancias (C1V-SEC-RL-01, SEC-03, BILL-03):
  documento `rateLimits/{scope}-{sha256(sal|scope|llave)}` con ventana fija, sal diaria `rateLimits/salt-{día}` (la IP
  nunca se guarda) y `expireAt` para TTL. Falla abierto; delante va el límite en memoria con tope de 2,000 llaves. Sin
  contador global (él mismo tumbaba el portal para todos).
- `src/lib/client-ip.ts` (nuevo) — la única fuente de la IP: `TRUSTED_PROXY_HOPS = 1` (el balanceador agrega «IP_CLIENTE,
  IP_BALANCEADOR» al final). `/cotiza` y `/facturar` la usan; `quote-requests/shared.ts` la re-exporta para su test.
- Actions: `src/app/(public)/facturar/actions.ts` (delgado: IP + núcleo; `findTicketAction(query)` y
  `createInvoiceAction(customer, query)` con `TicketQuery` = `{ link }` o `{ folio, total }`; nunca reciben el id del
  ticket) y `src/app/(app)/facturacion/actions.ts` (ver historial: staff con `billing:manage` validado en
  servidor, BILL-07; llave, cancelar y refrescar: solo Superadministrador). Descarga `api/invoices/[id]/download`: sin
  rama mock, exige `billing:manage`, 503 sin llave.
- `src/lib/workshop/server.ts` — `getWorkshopConfig({ fresh: true })` salta la caché de 60 s (la usa el timbrado).
- `src/lib/public-service.ts` — la copia pública ya no lleva `invoiceId`, `invoiceStatus` ni `invoiceUrl` (BILL-05); los
  viejos se borran como sobrantes con `limpiar-copias-publicas` (Corte 12).
- `src/lib/sat-catalogs.ts` (reescrito) — tabla única de 19 regímenes del catCFDI vigente (sin 628/629/630), 622 solo
  moral, 626 física y moral (BILL-11); usos G01, G03, I01-I04, I08 y S01 filtrados por régimen (BILL-12).

### Interfaz
- `src/app/layout.tsx` — **el único `<Toaster/>`** (SHARED-01, WEB-03); se quitó de `AppClientLayout.tsx`.
- `/facturar` — `page.tsx` server component, `force-dynamic`, `robots` noindex/nofollow siempre (portal transaccional) y
  canonical `/facturar`. Con el flag apagado: aviso «La facturación en línea no está disponible por el momento.» y
  `mailto:` a `BUSINESS.email`; no se monta formulario. Encendido: isla `components/facturar-portal.tsx` (buscar →
  resumen con políticas → datos fiscales → confirmación → resultado; sin enlace a `invoiceUrl`: el CFDI llega por correo)
  y `billing-form.tsx` con régimen filtrado por persona y uso filtrado por régimen. Se borraron `billing-schema.ts` y
  `layout.tsx` (WEB-29). Al timbrar, el portal reenvía la misma consulta con la que buscó (el enlace, o el folio y el
  monto tecleados), nunca el folio del resumen.
- `/facturacion` — banner de pausa con el flag apagado; «Facturas emitidas» paginada con estados, «Prueba», descargas
  PDF/XML, «Actualizar estado» y «Cancelar CFDI» (Superadministrador; diálogo con motivo 02/03); «Configuración» solo
  Superadministrador y solo con la llave secreta (sin usuario ni contraseña).
- Hoja de servicio (`ServiceSheetContent.tsx`) — las políticas salen de `INVOICE_POLICY_TEXT`; el bloque de facturación
  ya iba detrás de `features.facturacion` (Corte 12); «Ir al portal de facturación» abre `/facturar?orden={id del
  enlace}` (D35).
- `apphosting.yaml` — `concurrency` 80 → **20**; `maxInstances` 2 se queda; comentario con el runtime medido.

### Intentos sin confirmar y estados del CFDI (retoma tras la revisión, mismo día)
- **Marca de intento** `invoicingAttemptKey` + `invoicingAttemptAt` en el ticket: se pone en la transacción del candado
  ANTES de llamar a Facturapi y solo se borra con un desenlace definitivo (registrado; 400/422; llave de pruebas;
  `failed`; reanudación sin CFDI y ticket ya no facturable). Un desenlace dudoso (timeout, 5xx, red, 409 sin CFDI
  visible, registro fallido, proceso caído) suelta el candado y deja la marca.
- **Reanudación:** con marca, el portal busca primero el CFDI por `external_id` + clave (`findSatInvoice`) y lo registra
  aunque el ticket ya esté fuera de plazo o cancelado (hay que poder cancelarlo); la búsqueda pública no rechaza por
  plazo mientras haya marca. Si no hay CFDI, vuelve a aplicar las reglas y timbra con la MISMA clave.
- **`hasActiveInvoice`** (`src/lib/services/service.service.ts`, la usa también `sale.service.ts`): bloquea cancelar con
  la marca puesta y ya no cuenta un CFDI `failed`. Mensaje: «CFDI vigente o en proceso: cancélalo o concílialo primero
  en Facturación».
- **Conciliación** `reconcileInvoiceAttempts` (Superadministrador, botón «Revisar facturas en proceso» del panel):
  registra los CFDI de intentos dudosos (`source: 'conciliacion'`) o libera la marca en transacción si nadie tomó el
  ticket entretanto.
- **`failed`:** la clave queda atada al recurso. El ticket pasa el id a `failedInvoiceIds` (al timbrar, al refrescar o
  al detectarlo tras un 409: `KEY_FAILED`), la clave cuenta cancelados + fallidos y el ticket vuelve a poder facturarse.
- **`pending` (202):** se registra, el portal dice «Tu factura está en proceso» y el correo sale cuando
  «Actualizar estado» la ve `valid`. Un CFDI recuperado tras 409 sí se manda por correo. Un total distinto del ticket
  queda en `totalMismatch` del índice (tolerancia 0.005).
- **Errores de la cuenta** (401, 402, 403, 429) ya no llegan al público: solo 400/422 de validación.
- **Esquema del receptor:** tope de longitud antes de normalizar (3 MB costaban ~230 ms de CPU por llamada).

### La orden se factura desde su enlace (D35, retoma del coordinador, mismo día)
Decisión del dueño, verbatim de la fila D35 del plan: «A: las órdenes se facturan solo desde el enlace del cliente
/s/…, que lleva el publicId aleatorio; teclear el folio RNR ya no basta. Las ventas de mostrador siguen con su folio (id
aleatorio) + monto. Sin campos nuevos; quien perdió el enlace lo pide al taller. Se quita el límite por folio (R2).» El
coordinador pidió además una prueba del tercero que teclea un folio RNR válido con el monto correcto, que debe
rechazarse sin revelar si el folio existe, mutaciones con copia y la facturación apagada por D16.
- **`TicketQuery`** (`src/lib/billing/portal.ts`) = `{ link }` | `{ folio, total }`. `parseTicketQuery` (en
  `invoicing.ts`) valida la forma antes de leer nada: un enlace inválido responde igual que uno que no existe
  (`INVOICE_MESSAGES.linkNotFound`); el folio exige `[A-Za-z0-9_-]{3,60}` (es un id de documento, sin `__x__`).
- **Orden → `findOrderByLink`:** lee `publicServices/{link}` y su orden con `orderOfPublicCopy` y exige
  `isCurrentPublicLink`: exactamente la regla del portal `/s/[id]` (`src/lib/server/public-service.ts`). Sirve el
  `publicId` vigente y el id de una orden vieja sin `publicId`; una copia vieja guardada con el id de una orden que ya
  tiene otro enlace no sirve. Sin monto: el enlace es la credencial (nanoid(10), unos 60 bits; las reglas solo dejan a
  Staff listar `publicServices`).
- **Venta → `findSaleByFolio`:** `sales/{folio}` (y en mayúsculas) con el total exacto; el folio de venta es su id
  (`generateTicketId`: `RNR-` + 8 caracteres de 32, unos 40 bits). **Nunca lee órdenes ni copias públicas**: un folio de
  orden (`RNR-00001`, 5 a 7 dígitos) tecleado da el mismo mensaje, con el mismo trabajo, que uno inventado.
- **Sin límite por folio (R2):** se quitó `SEARCH_BY_FOLIO`; quedan 15 búsquedas y 6 timbrados por IP cada 10 min y 10
  por minuto por instancia.
- **`folioOf`** de una venta sin `folio` muestra su id completo si empieza con `RNR-` (como `saleFolio` del punto de
  venta); antes mostraba los últimos 6 caracteres.
- **Interfaz:** `page.tsx` lee `?orden=` (validado con `isSafePublicId`) y monta el portal en modo «Factura de tu orden de
  servicio» con el botón «Ver mi orden» y el enlace «¿Quieres facturar una compra de mostrador?». Sin `?orden=`: «Busca tu
  compra de mostrador» con la nota «¿Es una orden de servicio del taller? Se factura desde el enlace de tu orden, con el
  botón «Generar factura». Si no tienes el enlace, pídelo al taller.». El botón de la hoja del portal abre
  `/facturar?orden={service.id}` (en la vista pública `service.id` es el id del enlace: `toPublicServiceView`).
- **Mensajes:** `notFound` ahora dice «No encontramos una compra con ese folio y ese monto… Las órdenes de servicio se
  facturan desde el enlace de tu orden; si no lo tienes, pídelo al taller.» y se agregó `linkNotFound` («No encontramos
  la orden de este enlace. Pide al taller el enlace vigente de tu orden.»).
- **El enlace como credencial:** «Compartir» del editor (`src/app/(app)/servicios/[id]/page.tsx`) generaba el
  `publicId` faltante con `Math.random().toString(36)`; ahora usa `nanoid(10)`, como al crear la orden. Se corrigieron
  dos comentarios que D35 dejó falsos (`src/lib/server/service-orders.ts` y `src/lib/public-service.ts`).

**Verificador independiente de D35** (Opus, sin ver mis conclusiones; arnés propio en `/tmp/claude-verif-d35/` con 37
pruebas que registran cada lectura y escritura, y 6 mutantes propios, todos atrapados también por las pruebas del repo):
1. Un tercero con folio RNR y monto exactos no obtiene nada y la respuesta no revela si existe: **CONFIRMADA**. 12
   variantes (minúsculas, espacios, monto como texto, `{ link: 'RNR-…' }`, link y folio juntos…) en un mundo donde la
   orden existe y otro donde no: respuestas, lecturas (`rateLimits` y `sales`) y escrituras idénticas; cero lecturas de
   `serviceRecords`; ninguna otra entrada pública busca o timbra tickets.
2. La orden solo con su enlace vigente: **CONFIRMADA**. En 19 enlaces de una matriz de órdenes y copias, `/facturar`
   acepta si y solo si `/s/[id]` acepta, y resuelve la misma orden. Matiz previo (igual en los dos portales): una orden
   sin `publicId` acepta cualquier copia cuyo `serviceId` apunte a ella; el dry-run de `limpiar-copias-publicas` las
   clasifica.
3. La venta solo por su id y el monto exacto, sin leer órdenes: **CONFIRMADA** (el monto se compara redondeado a
   centavos).
4. Sin contador por folio: **CONFIRMADA** (20 IPs ajenas no bloquean al dueño del ticket).
5. El botón manda el id del enlace y `/facturar` no lo filtra: **CONFIRMADA** (solo viaja a las dos acciones; canonical
   sin query, noindex, `Referrer-Policy: strict-origin-when-cross-origin`).
6. Idempotencia, candado, reanudación y conciliación intactos: **CONFIRMADA** (la clave y el `external_id` salen del id
   de la orden, no del enlace; si el taller rota el enlace a mitad de un intento, el enlace nuevo reanuda con la misma
   clave).
- **Condición para encender el flag (medida en producción):** el verificador leyó por MCP las reglas desplegadas y
  `workshopConfig/main` (configuración pública; sin escrituras, sin `settings/*`). Las reglas de producción tienen
  `publicServices` con `allow read: if true`: cualquiera puede LISTAR las copias, que traen `folio` y `totalCost`, y
  sacar el enlace de una orden con su folio. Las reglas del repo ya lo cierran (`allow list: if isStaff()`). **Encender
  `features.facturacion` antes de desplegar las reglas del repo reabriría R1 (alta).** Hoy no hay exposición:
  `workshopConfig/main` de producción no trae `features`, así que la facturación está apagada por defecto.
- **R1 para el personal:** cualquier usuario del taller lee el `publicId` de todas las órdenes y podría facturar una
  ajena. Es alguien de dentro que ya ve las órdenes (severidad media-baja); no lo cambia D35.
- Peticiones sin `X-Forwarded-For` comparten la cubeta `sin-ip`; la medición de entradas de XFF tras el ship (acta 011)
  lo descarta.

**QA en navegador de D35** (agente Opus en los emuladores del carril `demo-ranoro-c1`, escritorio 1440 y móvil 390;
flag encendido solo en el emulador de 19:17 a 19:33 y devuelto a `{"mecanica":false,"facturacion":false}`; servidor y
emuladores apagados por PID, `lsof` de 3001/8191/9110/9309 vacío). Los 7 casos pasan en los dos tamaños: el botón de
`/s/{enlace}` abre `/facturar?orden={enlace}` y «Ver mi orden» muestra el resumen sin ids internos ni datos del cliente
(ni en el HTML ni en la respuesta de la acción); un enlace inventado o el id interno con su copia vieja dan
`linkNotFound`; la venta se encuentra por su folio (también en minúsculas) y no con otro monto; **el folio RNR real con
su monto da la misma respuesta, byte por byte, que un folio inventado**; los cambios de modo y «Volver» funcionan; con
el flag apagado, aviso de pausa en `/facturar` y sin botón en `/s/…`; 0 errores de consola en 34 cargas. Sin llave de
Facturapi el timbrado responde la pausa y no escribe nada. Hallazgos:
- **H1** (arreglado): el diálogo de confirmación repetía el código del régimen («612 - 612 - …»).
- **H2** (arreglado): el aviso de la búsqueda se titulaba siempre «No encontramos tu ticket», también ante un ticket
  encontrado pero no facturable o la pausa; ahora «No pudimos continuar».
- Sin arreglar (bajos): tras «Volver» o al cambiar de modo el foco cae en `<body>`; un `?orden=` con caracteres
  inválidos abre el modo de mostrador sin avisar. Informativo: `next dev` imprime en la terminal los argumentos de las
  Server Actions (solo en desarrollo).

### Script del dueño
- `scripts/sanear-facturacion.ts` — ver «Script del dueño» más abajo.

## Medición en producción (solo lectura de metadatos)

- MCP `apphosting_list_backends` (proyecto `ranoro-jm8l0`): backend `studio` (us-central1) con **`runtime: nodejs24`**,
  rollout vigente `build-2026-09-17-001` al 100 %, dominio `ranoro.mx` activo. C1V-DEP-NODE24-01 queda **confirmado**: el
  runtime se fija en el backend, no en `apphosting.yaml`.
- No se midieron los `mock_inv_*` ni el `facturapiPass` de producción: eso exige leer tickets y `settings/billing`, que
  D20 prohíbe a la sesión. Lo mide el dueño con el dry-run del script.

## Fuentes fiscales verificadas

- Catálogo del SAT `catCFDI_V_4_20261204.xls`: c_RegimenFiscal (19 regímenes, 601-626), c_UsoCFDI con sus regímenes
  receptores, c_ClaveProdServ 78181501 «Servicio de pintura o reparación de carrocerías de vehículos», 78181500
  «Servicios de mantenimiento y reparación de vehículos», 01010101 «No existe en el catálogo»; c_ClaveUnidad E48 y H87.
- Facturapi (docs y SDK 6.1.0 instalado): `idempotency_key` única por organización, ambiente y tipo de recurso, ≤ 100
  caracteres; clave en uso o ya usada → 409 (`idempotency_key_in_use`); tras un 400 sin recurso se puede reusar;
  `external_id` no es único; `invoices.list({ external_id })`; el correo exige `sendByEmail`; el SDK no tiene timeout.

## Verificación

- **Pruebas nuevas:** `tests/unit/facturar-portal.test.ts` (46, por las Server Actions con Firestore, Facturapi y flag
  simulados: pausa, estados, crédito, la orden solo por su enlace vigente y la venta por su folio (D35, con el tercero
  que teclea un folio RNR real y su monto: mismo mensaje que un folio inventado y ni una lectura de órdenes o copias
  públicas), búsqueda sin id, plazo, candado, 409, registro fallido, intentos sin confirmar,
  `pending`/`failed`, llave de pruebas, límite de intentos, conciliación y refresco), `tests/unit/facturapi.test.ts`
  (reescrito), `tests/unit/billing-policy.test.ts` (plazo, Ñ en NFC, catálogos, IP, ventana, costo del esquema) y
  `tests/unit/has-active-invoice.test.ts`. Se borró `tests/unit/facturar-credit-guard.test.ts` (sus casos pasaron a
  `facturar-portal`).
- **Mutaciones** (copia en `/tmp/claude-mut-c14`, nunca git): quitar el flag al timbrar, no soltar el candado, aceptar
  cualquier estado, no revisar `livemode`, devolver el id en la búsqueda, no reanudar, borrar siempre la marca, dejar la
  marca en un 400, guardar los datos capturados al recuperar, no liberar `failed`, no rotar la clave, conciliar sin el plazo de 15 min, reanudar fuera de plazo sin él, registrar un CFDI de prueba al conciliar, no renovar la hora del intento y escribir al refrescar un `pending` que no cambió: 16/16 detectadas.
  Retoma D35 (misma técnica, `/tmp/claude-mut-c14/mutate-d35.py`): el folio vuelve a buscar órdenes, el enlace sin
  `isCurrentPublicLink`, volver a poner un límite por folio, la venta sin comparar el monto, timbrar por folio de orden
  solo en la acción de timbrar, y leer órdenes en la búsqueda de ventas aunque no se use el resultado (oráculo de
  tiempo): 6/6 detectadas.
- **Grep-gates:**
  - `grep -rnE "<Toaster( |/|>)" src | wc -l` → 1 (`src/app/layout.tsx`).
  - `grep -rnE "mock_inv|mockInvoice|isMock|MOCK" src | wc -l` → 0.
  - `grep -rnE "testSecretKey|facturapiPass|facturapiUser" src` → solo `OBSOLETE_BILLING_FIELDS` (`facturapi.ts:20`).
  - `grep -rn "customers\.create" src | wc -l` → 0.
  - `grep -rni "x-forwarded-for" src` → solo `/cotiza` y `/facturar`, ambos vía `clientIpFromForwardedFor`.
  - `grep -n "billingData\|invoice" src/lib/public-service.ts` → vacío; `grep -rn "invoiceUrl" src` → vacío.
  - `as any` en los archivos nuevos y tocados → 0.
- **Script:** probado por su agente en los emuladores del carril: dry-run (0 escrituras), `--aplicar`, segundo
  `--aplicar` (0 cambios), `--limit 1` y `--revertir`; emuladores apagados por su PID al terminar.
- **Revisión independiente:** dos revisores Opus (seguridad y fiscal) sin ver mis conclusiones, con arneses propios
  fuera del repo; luego un verificador Opus de los arreglos (resultado en «Verificador de los arreglos»).

### Hallazgos de la revisión y su destino

| # | Origen | Sev. | Hallazgo | Destino |
|---|---|---|---|---|
| R1 | Seguridad | Alta | «Folio + monto» se adivina: folio consecutivo `RNR-00001` (Corte 6) y montos de promoción; un tercero timbra la orden de otro a su RFC; el Técnico lee folio y total de todas | **Resuelto para terceros con D35 (opción A)**: la orden solo por su enlace; el folio tecleado solo busca ventas. Condición: las reglas del repo desplegadas antes de encender el flag. El personal sigue leyendo el `publicId` (de dentro) |
| R2 | Seguridad | Media | El límite por folio deja bloquear 10 min a un cliente legítimo | **Arreglado con D35**: se quitó el límite por folio |
| R3 | Seguridad | Baja | Normalizar 3 MB costaba ~230 ms de CPU, antes del límite | Arreglado: topes antes del `transform`; prueba < 100 ms |
| R4 | Seguridad y fiscal | Baja | 401/402/403/429 de Facturapi llegaban al público | Arreglado: solo 400/422 |
| R5 | Seguridad | Baja | El Técnico puede escribir `deliveryDateTime`, `invoicingLockAt`, `canceledInvoiceIds`… | Corte 15 (reglas) |
| F1 | Fiscal | Alta | CFDI huérfano: desenlace dudoso y reintento rechazado por plazo o estado antes de buscar el CFDI | Arreglado: marca de intento, reanudación, conciliación |
| F2 | Fiscal | Media | `pending` que termina `failed` bloqueaba el ticket para siempre | Arreglado: `failedInvoiceIds`, clave rotada, aviso `pending`, correo al quedar vigente |
| F3 | Fiscal | Baja | El CFDI recuperado nunca se mandaba por correo | Arreglado |
| F4 | Fiscal | Baja | Descuadre de total tolerado a 2 centavos y solo en log | Arreglado: `totalMismatch`, 0.005 |
| F5 | Fiscal | Riesgo | Redondeo de Facturapi con `tax_included` no documentado | Runbook: pruebas `sk_test` de $500.00 y $104.00 antes de encender |
| P1 | Ambos | Previo | `cancelService` de órdenes no mira `invoicingLockAt` | Carril A; con la marca, `hasActiveInvoice` ya bloquea el caso dudoso |

### Verificador de los arreglos

**Ronda 1** (verificador Opus con arnés propio sobre el código de la primera tanda de arreglos):
- F2 (pending → failed) y F3 (correo del CFDI recuperado): **CONFIRMADOS CERRADOS**.
- F1: **REFUTADO a medias**. Lo que encontró:
  - N1 / S1–S3: la reanudación y la conciliación borraban la marca con un «no encontrado» mientras Facturapi aún podía
    estar procesando la petición (la reserva de una clave interrumpida dura 10 min; un 202 queda `pending`).
  - S7b: la conciliación borraba la marca con datos leídos antes de que el portal la renovara (carrera).
  - N3: la conciliación registraba un CFDI de prueba (`livemode: false`) como real.
- Riesgos que señaló y quedan documentados, sin arreglo:
  - **N2:** un CFDI con la misma clave que se cancela fuera de la app deja un 409 permanente; se resuelve en el panel de
    Facturapi.
  - **N4:** una carrera entre «Actualizar estado» y la conciliación puede mandar el correo dos veces (inofensivo).
  - **S4:** si `list({ external_id })` no devuelve `idempotency_key`, KEY_FAILED no se detecta y el ticket queda con
    marca hasta conciliar: se comprueba con `sk_test` en el runbook.
  - Sin llave live no hay forma de resolver marcas; la conciliación revisa 50 marcas por colección sin orden.

**Arreglos de la ronda 2:**
- `ATTEMPT_SETTLE_MS = 15 min` y `attemptSettled()`: ni el portal ni la conciliación borran una marca por «no
  encontrado» antes de 15 min desde `invoicingAttemptAt` (sin hora legible cuenta como vencida).
- Al reanudar y volver a timbrar, el portal renueva `invoicingAttemptAt`.
- La conciliación borra la marca en una transacción que vuelve a leer y exige la misma clave, la misma
  `invoicingAttemptAt` y sin candado vigente.
- La conciliación solo registra CFDI con `livemode: true`.
- La conciliación también refresca los `cfdiInvoices` en `pending` (manda el correo al quedar vigentes) y el botón se
  llama «Revisar facturas en proceso».
- Pruebas nuevas en `facturar-portal.test.ts` y mutaciones M13–M16 detectadas.

**Ronda 2** (el mismo verificador repitió sus ataques contra el código actual, sin aflojar expectativas; sus 8 pruebas
originales ahora fallan justo en el paso que demostraba el defecto, y 7 nuevas siguen cada caso hasta el final):
- **S1, S2, S3, S7b y N3: CERRADOS.** A los 30 s la conciliación deja la marca (`unresolved`) y la caja sigue
  bloqueada; a los 16 min registra el CFDI que Facturapi terminó. El reintento del portal antes de 15 min responde «en
  proceso» y el siguiente registra el CFDI; si de verdad no se timbró, a los 16 min libera. La transacción de la
  conciliación ve el `invoicingAttemptAt` renovado por el portal. Un CFDI de prueba ya no se registra.
- **R-N1 (regresión menor), arreglado aquí:** cada pulsación dejaba una entrada de bitácora por cada CFDI que seguía
  `pending`. Ahora la conciliación consulta primero y solo escribe si el estado cambió (prueba nueva y mutación M17).
- **Siguen abiertos y aceptados:**
  - **N2 / S5:** además, mientras el cliente reintente cada menos de 15 min, cada reanudación vuelve a fechar el intento
    y la conciliación no libera (R-S5c). Es el mismo caso raro (CFDI cancelado fuera de la app con la clave vigente) y
    el límite de intentos lo acota; se resuelve en el panel de Facturapi.
  - **S4:** no concluyente hasta probar `list` con `sk_test` (runbook).
  - **N4 / S9:** dos correos y dos entradas de bitácora si el portal y la conciliación registran el mismo CFDI a la vez.
  - Un intento dudoso bloquea cancelar en caja al menos 15 min, aunque la petición nunca haya llegado a Facturapi.
  - La conciliación usa el `livemode` que trae `list`; el SDK lo marca obligatorio (`index.d.ts:420-421`).

## Decisiones tomadas (defaults técnicos reversibles)

1. **`cfdiInvoices/{invoiceId}`** es un índice solo de servidor (sin regla: deny-by-default) con los datos fiscales; el
   ticket ya no guarda `billingData` ni `invoiceUrl` (BILL-07, BILL-17).
2. **Cancelar CFDI** sigue disponible con el flag apagado, solo Superadministrador y solo motivos 02 y 03 (01 y 04 piden
   un CFDI sustituto o global que este sistema no emite).
3. **Tras un CFDI cancelado el portal no re-emite**: se pide en el taller. `canceledInvoiceIds` cambia la clave de
   idempotencia para la re-emisión legítima.
4. **Llave de pruebas** solo fuera de producción y lo que timbra nunca se persiste (el portal dice «Factura de prueba»).
5. **Sin fecha legible del ticket** no se factura (falla cerrado).
6. **Límite de intentos:** 15 búsquedas por IP cada 10 min, 6 timbrados por IP cada 10 min, más 10 por minuto por
   instancia; sin contador por folio (D35) ni global; el compartido falla abierto.
7. **`/facturar` noindex siempre** (también con el flag encendido): portal transaccional sin contenido que indexar.
8. **El portal no busca solo** al abrir con `?orden=` ni con `?folio=&total=`: espera el botón «Ver mi orden» o
   precarga los campos (no gasta el límite sin pedirlo).
9. **Política $250 y 48 h** se conserva tal cual (copy existente, ahora centralizada); el dueño la confirma antes de
   encender el flag.
10. **Clave 78181501** para toda partida de carrocería; el contador la revisa (sobre todo reemplazo de pieza, que es un
    bien).
11. **Usos del CFDI**: los 8 que aplican a un taller (G01, G03, I01-I04, I08, S01), sin la serie D (deducciones
    personales) ni CN01.
12. **`concurrency: 20`** en App Hosting (B1 del acta 011): 80 cuerpos de 6 MB no caben en 512 MiB; 20 sí, sin costo.
    Capacidad: 40 peticiones simultáneas con `maxInstances: 2`, de sobra para el taller.
13. **Correo de aclaraciones:** `BUSINESS.email` (D5).
14. **`(public)/layout.tsx` y `loading.tsx`** (colores fijos, WEB-37) quedan para el Corte 16, para no chocar con el
    carril A.
15. **Marca de intento + conciliación manual** (sin webhook ni cron): el portal reanuda solo y el Superadministrador
    concilia lo que quede; una orden o venta con marca no se cancela hasta resolverla.
16. **`hasActiveInvoice` y sus dos mensajes** se cambiaron aquí aunque viven en `service.service.ts` y `sale.service.ts`
    (carril A): son la guarda de cancelación de la facturación; el cambio es de tres líneas.
17. **El panel no re-emite** tras un CFDI cancelado ni fallido: la clave `-N` la usa el portal; una re-emisión manual
    va por el panel de Facturapi (decisión del contador si hace falta otra cosa).
18. **No se bloquearon llaves `sk_live_` fuera de producción** (riesgo previo que señaló el revisor fiscal): con
    emuladores la llave sale del emulador, y en `next dev` contra producción timbrar es tan legítimo como en la app.
19. **Ventas en mostrador con renglón `isService`** siguen con 01010101/H87; «Tarjeta» sin distinguir débito va como 04;
    un anticipo cobrado en otro mes sale en un solo CFDI PUE a la entrega. Las tres son del contador.
20. **Plazo de 15 min** para dar por muerto un intento sin CFDI (Facturapi reserva la clave 10 min y reintenta un
    `pending`); antes de eso la marca se queda y el portal responde «en proceso».
21. **La conciliación también resuelve los `pending`** (refresca y manda el correo) en vez de un cron o un webhook.
22. **N2, N4 y S4 se documentan sin arreglo** (ver «Verificador de los arreglos»): son raros, inofensivos o se
    comprueban con `sk_test` antes de encender el flag.
23. **D35, detalles técnicos:** por el enlace no se pide el monto (el enlace es la credencial y el monto viajaba en la
    misma URL); el parámetro se llama `?orden=`; el folio tecleado busca solo `sales/{id}` (las ventas no guardan campo
    `folio` y su ticket imprime el id completo: `TicketContent.tsx`); un enlace inválido responde igual que uno
    inexistente. Los textos nuevos del portal (modo enlace, nota para órdenes, `notFound` y `linkNotFound`) traducen la
    decisión del dueño y salen al público solo cuando se encienda el flag: el dueño los revisa con lo demás del
    runbook.
24. **Los enlaces viejos `/facturar?folio=RNR-…&total=…`** (del botón anterior a este corte) ya no encuentran la orden:
    caen en el modo de ventas con la nota de pedir el enlace. Desde la pausa (D16) el botón no se muestra.

## Script del dueño

`scripts/sanear-facturacion.ts` (dry-run por defecto; lo corre el DUEÑO en producción después del ship):
1. Facturas simuladas `mock_inv_*` en `serviceRecords`, `sales` y `publicServices`: quita `invoiceId`, `invoiceStatus`,
   `invoiceUrl`, `invoicedAt`, `billingData`, `invoiceCancellationStatus` e `invoicingLockAt` (el ticket vuelve a poder
   facturarse).
2. CFDI reales del código viejo: crea `cfdiInvoices/{invoiceId}` (`source: 'legado'`, `livemode: null`) y quita
   `billingData` e `invoiceUrl` del ticket. Los conflictos (id repetido, índice de otro ticket…) solo se reportan.
3. `settings/billing`: reporta SOLO sí/no de cada campo y borra `testSecretKey`, `facturapiUser`, `facturapiPass`. Sin
   reversa por diseño (no respalda secretos).
- Respaldo 0600 en `~/ranoro-informes/` (o `RANORO_INFORMES_DIR`) con lo que quitan las partes 1 y 2; `--revertir
  <respaldo>` lo deshace. Una entrada de `auditLogs` por documento (autor `claudio` / «Cambios de Claudio»). `--limit N`
  para ensayar. Desde un carril sin `FIRESTORE_EMULATOR_HOST` aborta (como los otros scripts).
- Comandos: `node scripts/sanear-facturacion.ts` → `node scripts/sanear-facturacion.ts --aplicar`. Un segundo dry-run
  debe dar 0 en todo.
- El `livemode: null` del legado se muestra como real; «Actualizar estado» en el panel lo corrige con el dato de
  Facturapi.

## Pendientes para otros cortes

- **Corte 15 (reglas):** política TTL sobre `rateLimits.expireAt` (`fieldOverrides` de `firestore.indexes.json` o en el
  runbook); reglas que impidan editar o borrar órdenes y ventas con CFDI vigente desde el cliente; quitar `billingData` e
  `invoiceUrl` de lo que las reglas dejan escribir en tickets; confirmar que el comodín de `settings` sigue excluyendo
  `billing`; `cfdiInvoices` y `rateLimits` sin regla (deny-by-default); que el Técnico no escriba `deliveryDateTime`,
  `invoicingLockAt`, `invoicingAttemptKey`, `invoicingAttemptAt`, `canceledInvoiceIds`, `failedInvoiceIds` ni
  `paymentMethod` de una orden (R5: reabriría el plazo o tocaría la clave de idempotencia).
- **Carril A (`service.service.ts`):** `cancelService` de órdenes no revisa `invoicingLockAt` como sí lo hace la venta
  (riesgo bajo: el candado dura 90 s). El comentario de `sale.service.ts:57` dice «TTL de 60 s»; ahora es 90 s (el margen
  de 5 min sigue cubriéndolo).
- **Corte 18 o 19 — pendientes BAJOS** (hallazgos del verificador Opus del coordinador al integrar; no se arreglaron
  aquí, por instrucción):
  1. Ninguna prueba cubre «Cancelar CFDI»: bajar el `minRole` de la acción a staff no hace fallar nada.
  2. Ninguna prueba cubre que `src/app/(public)/facturar/page.tsx` respete el flag (el servidor sí está probado:
     búsqueda y timbrado con el flag apagado).
  3. Quitar `if (!copy.exists) return null` de `findOrderByLink` (`src/lib/server/invoicing.ts`) no hace fallar ninguna
     prueba: falta un caso de enlace sin copia pública que `/s/[id]` rechaza y `/facturar` debe rechazar igual.
  4. Los 400 de Facturapi llegan textuales al público (`src/lib/server/facturapi.ts`, hacia las líneas 359-363),
     incluidos errores del emisor (p. ej. de su configuración fiscal): conviene filtrar los que no son del receptor.
  5. El grep-gate de `<Toaster` debe usar la regex `"<Toaster( |/|>)"` (como este acta y «Para AGENTS.md»): el literal
     `<Toaster` también cuenta el tipo `ToasterToast`.

## Pregunta al dueño (resuelta: D35 = A)

El primer intento del corte terminó **bloqueado** con esta pregunta; el dueño eligió la opción A (fila D35 del plan) y
la retoma la implementó («La orden se factura desde su enlace (D35)»). Texto de la pregunta, tal como se hizo:

Hoy el cliente acredita su ticket solo con folio + monto. Con el folio consecutivo `RNR-00001` del Corte 6 y montos de
promoción (2,000 × piezas, IVA incluido), un tercero los adivina y timbra la orden de otro cliente a su propio RFC; un
CFDI de más de $1,000 ya no se cancela sin que el receptor (el atacante) acepte. Ningún límite de intentos lo cierra:
la llave tiene poca entropía. Opciones:
- **A (recomendada):** las órdenes se facturan solo desde el enlace del portal del cliente (`/s/…`): el botón «Generar
  factura» lleva el `publicId` (aleatorio) y el folio `RNR-…` tecleado ya no basta. Las ventas de mostrador siguen con
  su folio (id aleatorio) y monto. Sin campos nuevos; quien perdió el enlace lo pide al taller.
- **B:** folio + monto + placas del vehículo para órdenes (el enlace las salta). Sirve con el ticket impreso.
- **C:** un código de facturación aleatorio impreso en el ticket y en `/s/…`, exigido con folio y monto.
- **D:** dejarlo así (folio + monto + límite), asumiendo el riesgo.
Con A, B o C se quita además el límite por folio (R2).

## Runbook del Corte 20 y tareas del dueño

1. Tras el ship: `node scripts/sanear-facturacion.ts` (dry-run) → revisar conteos → `--aplicar`. Rotar la contraseña
   del panel de Facturapi si el dry-run dice que estaba guardada.
2. Correr `limpiar-copias-publicas` (Corte 12): ahora también borra `invoiceId`, `invoiceStatus` e `invoiceUrl` de las
   copias públicas.
3. Actualizar el domicilio fiscal y el CP de Durango del emisor en el panel de Facturapi y ante el SAT (PIVOT-35:
   lugar de expedición).
4. Antes de encender `features.facturacion`: **comprobar que las reglas del repo están desplegadas** (en producción
   `publicServices` hoy permite listar a cualquiera y con eso se saca el enlace de una orden por su folio: D35 depende
   de `allow list: if isStaff()`); el dueño revisa los textos del portal (modo enlace de la orden y la nota
   para quien no tiene el enlace, D35); el contador revisa claves (78181501) y la política de 48 h/$250; facturas de prueba con llave `sk_test_` en desarrollo de $500.00 y $104.00 para confirmar que
   el total del CFDI cuadra con el ticket (F5). En esa misma prueba, confirmar que `invoices.list({ external_id })`
   devuelve `idempotency_key` (S4: sin él, una clave `failed` no se detecta).
5. Un CFDI en `pending` manda su correo cuando alguien pulsa «Actualizar estado» o «Revisar facturas en proceso» y ya
   es vigente (no hay webhook ni cron).
6. Política TTL de `rateLimits` (Corte 15).

## Para AGENTS.md

- **Facturación (acta 014):** `features.facturacion` apaga búsqueda y timbrado en el servidor (`src/lib/server/invoicing.ts`
  relee el flag con `getWorkshopConfig({ fresh: true })`); el portal `/facturar` solo recibe `PublicTicketSummary`
  (nunca el id ni datos del cliente). Sin modo mock: sin `sk_live_` no se timbra; `sk_test_` solo fuera de producción y
  nunca se persiste. Solo `Entregado`/`Completado`; crédito del taller nunca en línea (D19).
- **Un CFDI por ticket:** `idempotency_key` = `idempotencyKeyFor` (cambia solo con `canceledInvoiceIds` +
  `failedInvoiceIds`), candado `invoicingLockAt` de 90 s en transacción, 409 → recuperar por `external_id`. Un desenlace
  dudoso deja `invoicingAttemptKey`: se reanuda buscando el CFDI antes de aplicar reglas, bloquea cancelar
  (`hasActiveInvoice`) y lo resuelve «Revisar facturas en proceso» (`reconcileInvoiceAttempts`). Los datos fiscales
  viven solo en `cfdiInvoices/{invoiceId}` (servidor); el ticket guarda `invoiceId`, `invoiceStatus`,
  `invoiceCancellationStatus`.
- **Quién factura qué (D35):** la orden solo por el enlace de su portal (`/facturar?orden={id del enlace}`, la misma
  regla `isCurrentPublicLink` que `/s/[id]`); el folio tecleado busca solo `sales/{id}` con el monto exacto y nunca lee
  órdenes ni copias públicas (el folio `RNR-00001` es consecutivo). Sin límite por folio. Ver `parseTicketQuery` y
  `findTicket` en `src/lib/server/invoicing.ts`.
- **IP del cliente:** solo `clientIpFromForwardedFor` de `src/lib/client-ip.ts` (`TRUSTED_PROXY_HOPS`). Límites
  compartidos con `consumeSharedLimit` (`rateLimits`, hash con sal del día).
- **Un solo `<Toaster/>`**, en `src/app/layout.tsx` (grep-gate `grep -rnE "<Toaster( |/|>)" src` = 1).
- **Catálogos SAT** en `src/lib/sat-catalogs.ts` (catCFDI vigente); el esquema del receptor es uno:
  `src/lib/billing/customer-schema.ts`.

## Estado del ship

- **Integración (rebase sobre la rama base):** chocó solo `src/components/shared/ServiceSheetContent.tsx`, con el
  rediseño del Corte 16 (carril A). Se quedó el diseño del Corte 16, las políticas de `INVOICE_POLICY_TEXT` (fuente
  única, PIVOT-36) en lugar del texto fijo y el enlace de D35 `/facturar?orden={service.id}` en lugar de
  `?folio=…&total=…`, detrás de `features.facturacion` (D16). Se comprobó sin conflicto que
  `src/app/(app)/servicios/[id]/page.tsx` y `src/lib/services/service.service.ts` generan el `publicId` con
  `nanoid(10)`.
- **Commit:** ninguno en el primer cierre (lo hace el coordinador). Archivos del corte: ver el reporte del carril. Ojo: el subagente de la
  UI de `/facturar` hizo `git rm --cached` de `billing-schema.ts` y `layout.tsx` (borrados de todos modos): esas dos
  bajas ya están en el índice.
- **Gates (tras la retoma D35):** `npm run typecheck` y `typecheck:functions` verdes; `npm test` 57 archivos y 1,003
  pruebas en verde (82 omitidas); `npm run lint` 0 errores (19 avisos previos, ninguno en archivos del corte);
  `npm --prefix functions run lint` y `build` verdes; grep-gates igual que arriba y 0 restos del límite por folio
  (`SEARCH_BY_FOLIO`, `facturar-folio`, `findTicketByFolio`). En el primer intento, con la máquina a carga 98-204,
  `tests/unit/service-listeners.test.ts` (previo, Corte 12) agotó su tope de 5 s; con carga normal pasa. Los tipos de
  `.next/types` de un build viejo que aún citaban `facturar/layout.tsx` se regeneraron con `npx next typegen`.
- **PENDIENTE ship** (Corte 20). Orden: el front (App Hosting) antes de `sanear-facturacion` y
  `limpiar-copias-publicas`; las reglas del Corte 15 después del front. Con `features.facturacion=false` el ship es
  seguro; encenderlo es decisión del dueño tras el runbook, y **nunca antes de que las reglas del repo estén
  desplegadas** (D35 depende de que `publicServices` no se pueda listar).
