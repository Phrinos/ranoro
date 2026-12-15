# 003 · EDITOR DE ÓRDENES: INTEGRIDAD DE DATOS (15-dic-2026, madrugada)

**Estado:** construido y verde en el carril A (`plan/2026-12-15-durango-carroceria/A`), con una segunda vuelta
tras la verificación del coordinador (sección «Verificación del coordinador: segunda vuelta»). **PENDIENTE commit**
(lo hace el coordinador tras verificar) y **PENDIENTE ship** (va con el runbook del Corte 20). No rediseña cobro,
estados ni folio (Corte 6); sí corrige el total que se cobra y detiene el cobro de una orden ya cerrada. No escribe
nada en producción: la producción solo se leyó para conteos (D20).

## Lo que pidió el dueño

Corte 3 de `docs/planes/2026-12-15-durango-carroceria.md`: «que guardar una orden nunca pierda ni pise datos».
Riesgo alto (datos de clientes). Alcance: `servicios/[id]/page.tsx` (`normalizeForForm` solo hidrata),
`service-editor.tsx` (la firma de entrega a su campo; callback de inventario reparado), `ServiceItemCard`,
diálogos fuera del `<form>`, `SafetyChecklist` con `shouldDirty`, `useAutosave` con esquema mínimo, `saveService`
con lista blanca (no escribe status, pagos ni firmas; no manda `null` a `publicServices`; `createdAt` solo al crear)
y `scripts/medir-integridad-ordenes.ts` (solo lectura). Cubre SRV-03, 09, 10, 12, 13, 14, 31, 32, 34, 37, 38,
SRV-V01, PIVOT-20, PIVOT-21 (firma) y CAT-V01 (servicio).

Criterios: (1) test de ida y vuelta de tipo y descripción; (2) una fila sin tipo bloquea con mensaje; (3) `publicId`
y `createdAt` se conservan entre guardados; (4) el diálogo de compra no envía la orden; (5) el script reporta
conteos y el acta los registra sin datos personales.

## Reproducción con el código previo (antes de arreglar)

En el emulador del carril (`demo-ranoro-c2`, 06:08), con una prueba temporal que llamaba al `saveService`
anterior tal como lo usaba la página (se borró al terminar):

```
SRV-V01 copias públicas tras 2 guardados: 2
SRV-31 createdAt 1 vs 2: cambió: true
SRV-09 serviceRecords: status Cotizacion · firma null   (el portal había puesto Agendado + firma)
SRV-09 publicServices: status Cotizacion · firma null
CAT-V01 saveService(Entregado) con vehículo inexistente → not-found
SRV-34 completeService con vehículo inexistente → not-found · status En Taller · movimientos 0
```

SRV-03/PIVOT-20 se reprodujo en la prueba unitaria contra el `normalizeForForm` viejo (la descripción salía igual
al tipo) y SRV-10 por lectura: React propaga el `submit` sintético de un portal al `<form>` ancestro del árbol de
componentes, aunque en el DOM el diálogo esté fuera.

## Lo construido

### Núcleo puro: `src/lib/service-record.ts` (nuevo)
- **Categorías de campos.** `EDITOR_FIELDS` (vehículo, km, asesor, técnico, partidas, total, notas, quejas,
  recomendaciones, subestado, fotos, inspección, combustible, condiciones, pertenencias, próximo servicio **y las dos
  firmas del cliente**) los escriben el autosave y el guardado explícito. `INTENT_FIELDS` (`status`,
  `appointmentDateTime`, `receptionDateTime`) solo el guardado explícito. `CREATE_ONLY_FIELDS` (`serviceDate`) solo
  al crear. `DERIVED_FIELDS` se recalculan de `vehicles`/`users`. Nunca se escriben desde el editor: `payments`,
  `folio`, `invoice*`, y `createdAt`/`publicId` salvo al crear.
- **`hydrateServiceRecord` / `hydrateServiceItems`** (reemplazan `normalizeForForm`): solo hidratan. Legacy B
  (`serviceType` + `name` sin `itemName`) → `name = serviceType`, `itemName = name`; legacy C (solo `name`) →
  `itemName = name`; una partida que ya trae `itemName` conserva su `name` aunque le quede un `serviceType` viejo.
  `sellingPrice = sellingPrice ?? price` (161 partidas viejas traen `price`), `serviceDate = serviceDate ??
  receptionDateTime ?? ahora`, firmas vacías → `undefined`. Nunca reescriben el documento al cargar.
- **`toServicePayload`**: lo que se manda a guardar. No remapea partidas, descarta insumos sin `supplyId` o con
  cantidad ≤ 0, `totalCost = round2(Σ sellingPrice)`, fechas a ISO y `category: 'service'` a los reportes de fotos
  que no la traen (lo mismo que hace el esquema zod, para que no cuente como cambio).
- **`planServiceWrite({ base, local, remote, mode })`**: mezcla de tres vías por campo. Sin cambio local y con
  cambio remoto → *pull* (el formulario adopta el valor remoto). Campo de intención en autosave → *deferred*.
  Local igual al remoto → se omite. Local y remoto cambiaron distinto → *conflict*: ese campo no se escribe, el resto
  sí (trabajos y total van juntos). Firma o status vacíos nunca se escriben (`NEVER_EMPTY_FIELDS`). Si el documento
  no existe (alta), se escriben los campos no vacíos.
- **`baseAfterWrite`**: la base de la siguiente fusión se calcula con lo leído **dentro** de la transacción más lo
  escrito; los campos diferidos o en conflicto conservan la base anterior. **`reconcileAfterSave`**: qué valores del
  servidor entran al formulario y cuáles son los nuevos defaults; si el usuario tocó un campo traído mientras se
  guardaba, se queda su valor y la base conserva la anterior (el siguiente guardado lo marca como conflicto).
  La usan la página y el test de emulador. **`clearedFields`**: lo que este guardado vació.
- `canonical`/`sameValue` comparan sin falsos cambios: `null`, `undefined`, `''` y vacíos son equivalentes; fechas
  (Date, ISO, Timestamp) a ISO; llaves ordenadas. El centinela `{_methodName}` de un `serverTimestamp()` mal
  serializado no cuenta como fecha.

### `saveService({ values, base, mode })` en `src/lib/services/service.service.ts`
Una `runTransaction`: lee la orden y calcula el plan; los campos en conflicto no se escriben y vuelven en
`plan.conflicts`. `publicId` = el remoto; si la orden existe sin él, su propio id (la copia canónica de las órdenes
viejas es `publicServices/{id}`); si es alta, el del formulario o `nanoid(10)`. Se escribe solo si cambió. Al crear
agrega `id`, `status` y `createdAt` (`serverTimestamp`). Denormaliza vehículo/asesor/técnico solo si cambiaron.
`set(..., { merge: true })` solo con cambios. La copia pública se escribe con cambios, en guardado explícito o si no
existe, con `omitEmpty` (nunca `null`), con `deleteField()` para lo que el usuario vació y sin `createdAt` salvo al
crearla. Devuelve `record` (lectura posterior, para mostrar y cobrar), `synced` y `base` (de la transacción). En una
orden sin entregar ni cancelar, si el total guardado no coincide con la suma de las partidas o falta, lo corrige a esa
suma aunque el usuario no haya tocado los trabajos (`totalCostCorrection`). El vehículo (`lastServiceDate`) se lee dentro de la transacción y se
actualiza solo si existe y la fecha es posterior (CAT-V01, SRV-34). `completeService` ganó la guarda
`getDoc(vehicleRef).exists()` antes del `update` (SRV-34); `cancelService` ya escribía la copia con `merge` y no toca
el vehículo. `updateService` y `saveMigratedServices` ya no mandan `createdAt` indefinido a la copia pública, y
`updateService` solo copia el `createdAt` de la orden si es una fecha (no el centinela `{_methodName}`).

### Fila de guardados: `src/lib/service-save-queue.ts` (nuevo, segunda vuelta)
`createServiceSaveQueue(deps)` sirve al autoguardado, «Guardar», «Entregar y Cobrar» y la resolución de conflictos, que
comparten una sola fila. Cada guardado toma la foto del formulario (copia profunda) y la base **al ejecutarse**, no
al encolarse, y reconcilia en el mismo paso. La guarda de dinero del explícito corre contra lo ya guardado: si dice
que no, lanza `SaveBlockedError` sin escribir. Si el formulario ya no es válido al ejecutarse, el explícito lanza
`SaveBlockedError` (`incompleteForm`) y el autoguardado devuelve `skipped: 'blocked'`. Si no hay nada del editor por
guardar, el autoguardado devuelve `skipped: 'unchanged'`. `acceptRemote(fields, synced, apply?)` registra la
elección del diálogo de conflicto dentro de la fila. `onPendingChange` cuenta los pasos en fila: la página
deshabilita «Guardar» y «Entregar y Cobrar» mientras no sea 0. La usan la página y el test de emulador (`Editor`),
así que el test ejerce el mismo código.

### Página y editor
- `servicios/[id]/page.tsx`: guarda por la fila (`saveExplicit`, `handleQuietSave`, `resolveConflict`); el estado
  `savesInFlight` llega al editor como `isSaving`. Si quedan campos en conflicto, un diálogo «Otra persona cambió esta
  orden» los nombra y ofrece «Usar la versión guardada» (los trae al formulario) o «Conservar mis cambios» (toma lo
  del servidor como base y vuelve a guardar). Cerrarlo deja los campos pendientes. El autosave avisa un mismo
  conflicto una sola vez. «Guardar» y «Entregar y Cobrar» no navegan ni abren el cobro si hubo conflicto. La flecha
  «←» pide confirmación si hay cambios sin guardar. El borrador nace con `publicId` (nanoid) e `itemName: ""`.
  `handleQuietSave` no escribe si no hay cambios del editor (estado/cita pendientes quedan para el explícito). Un
  autoguardado que ya estaba en vuelo cuando el usuario resolvió un conflicto no vuelve a abrir el diálogo
  (`conflictEpochRef`). «Entregar y Cobrar» no abre el cobro si el guardado trajo la orden ya Entregada o Cancelada.
- `ServiceSummary.tsx`: los pagos son de solo lectura (lista, total pagado y la nota «Los pagos se capturan al cobrar,
  con «Entregar y Cobrar»»). Antes, el `PaymentSection` editable del editor no se guardaba y el indicador decía
  «Guardado» (SRV-33). `PaymentSection` sigue solo en el diálogo de cobro.
- `service-editor.tsx`: prop `isSaving`. «Guardar» y «Entregar y Cobrar» se deshabilitan con
  `isSubmitting || isSaving`, porque el `isSubmitting` de react-hook-form vuelve a false con el `reset()` de un
  autoguardado.
- `service-editor.tsx`: el contenedor pasa de `<form id="service-form">` a `<div>` (SRV-10). La firma de entrega
  va a `customerSignatureDelivery` (SRV-13; antes `deliverySignatureDataUrl`, que nadie leía). Prop nueva
  `onNewInventoryItemCreated` cableada (SRV-12).
- `ServiceItemCard.tsx`: observa `serviceItems.i.name` (el tipo); tipo y descripción en rojo con `aria-invalid` y
  mensaje; la tarjeta colapsada dice «Falta tipo y descripción». `service-items-editor.tsx` abre la primera partida
  inválida al intentar guardar.
- `src/schemas/service-form.ts`: `name` obligatorio («Selecciona el tipo de servicio.») e `itemName` obligatorio
  («Escribe la descripción del trabajo.») (SRV-14). Firmas `nullable().optional()`. Nuevo
  `serviceAutosaveSchema`: vehículo y al menos una partida completa (SRV-32). Se quitó el `superRefine` que exigía
  pagos = total al estar Entregado. Validaba pagos que el editor ya no captura, y bloqueaba cualquier edición de una
  entregada descuadrada. Lo reemplaza `editorMoneyGuard` (ver segunda vuelta).
- `useAutosave.ts`: opción `canSave` → estado `blocked` («Autoguardado en pausa», `autosave-indicator.tsx`) sin
  escribir. `onSave` devuelve los nuevos defaults y el hook hace `reset(..., { keepValues: true })`. La foto del
  guardado es una copia profunda (`cloneFormValues`: `getValues()` solo copia el primer nivel y react-hook-form muta
  en sitio las partidas). `onSave`/`canSave` van por ref (antes, una función nueva en cada render reiniciaba el
  intervalo con cada tecla). `markSaved()` y el indicador vuelve a «Guardado» si el formulario queda limpio por un
  guardado hecho fuera del hook. Si `onSave` devuelve `null` (la fila no guardó porque ya no cumplía el mínimo), el
  estado pasa a «blocked», no a «Guardado».
- `photoReportSchema` con `.passthrough()`: guardar ya no quita `id`, `date` ni otras llaves a los reportes viejos.
- `SafetyChecklist.tsx`: fotos con `shouldDirty: true` (SRV-38).
- `service-purchase-dialog.tsx`: `stopPropagation` en su `submit` y alta de insumo por
  `createInventoryItemFromForm` (`servicios/components/new-inventory-item.ts`, vía `inventoryService.addItem`) en
  vez de `addDoc` directo (SRV-37).

### Script de medición: `scripts/medir-integridad-ordenes.ts` (nuevo, solo lectura)
`node scripts/medir-integridad-ordenes.ts` (producción, projectId de `.firebaserc`, llave
`FIREBASE_SERVICE_ACCOUNT_KEY` de `.env.local` sin imprimirla) o con `FIRESTORE_EMULATOR_HOST` (exige `demo-*`).
`--json` opcional. Imprime solo conteos, nunca ids, nombres ni teléfonos. Cero escrituras. En la segunda vuelta
sumó: total ausente por estado, cobro ≠ suma de partidas tal como las muestra el editor (por estado), partidas con
`sellingPrice` vacío y `price`, y entregadas con pagos ≠ partidas o sin arreglo de pagos. De los pagos solo suma el
importe: ni métodos ni folios.

## Medido en producción (D20, solo lectura, 15-dic-2026 06:19 CDMX)

Leídos: `serviceRecords` 796 · `publicServices` 1,227 · `vehicles` 627. Sin datos personales.

| Concepto | Conteo |
|---|---|
| Órdenes | 796 (Entregado 777 · Cancelado 9 · Cotizacion 6 · En Taller 2 · Agendado 2) |
| Partidas | 826: forma A (name + itemName) 531 · B legacy (`serviceType`) 83 · C (solo name) 212 · sin tipo 0 |
| SRV-03 descripción pisada (`itemName === name`, sin `serviceType`) | 499 partidas en 485 órdenes; B pisada 7 |
| B con `itemName` vacío | 70 partidas |
| `sellingPrice` ausente | 161 partidas (154 traen `price` ≠ 0) |
| `totalCost` ≠ Σ partidas | 183 órdenes (116 con `totalCost` ausente); `totalCost` ausente 272, de ellas 257 con `totalAmount`/`total` |
| ↳ por estado (segunda vuelta, 08:04) | ≠ Σ: Entregado 179 · Cotizacion 3 · En Taller 1. Ausente: Entregado 261 · Cancelado 9 · Agendado 2 |
| Cobro con el total guardado ≠ Σ partidas como las muestra el editor (`sellingPrice` o `price`) | 339: Entregado 324 · Cancelado 9 · **Cotizacion 3 · Agendado 2 · En Taller 1 = 6 sin entregar expuestas** (las corrige el primer guardado) |
| Partidas con `sellingPrice` como texto / vacío con `price` | 0 / 0 |
| Entregadas con Σ pagos ≠ Σ partidas / sin arreglo `payments` | 3 / 140 (el editor ya no deja cambiar sus importes; lo demás sí) |
| `deliverySignatureDataUrl` | 0 órdenes → **no hace falta migrar firmas** (SRV-13) |
| Firma de recepción en la orden | con valor 23 · `null` 125 · ausente 648 |
| Firma de entrega en la orden | con valor 8 · `null` 132 · ausente 656 |
| Órdenes sin `publicId` | 0 |
| Copias públicas | 1,227: 602 sin `serviceId` (296 enlazables por su id, 306 sin orden) · 8 apuntan a una orden inexistente |
| Copias huérfanas (la orden existe con otro `publicId`) | 93 (3 de cotizaciones + 90) |
| Órdenes con más de una copia | 70 (117 copias sobran); 24 con dos copias «canónicas» |
| Copias canónicas sin la firma que la orden sí tiene | 0 (recepción y entrega) |
| Copia con `status` ≠ la orden | 24 (todas de órdenes Entregado) |
| Copias con firma en `null` explícito | recepción 860 · entrega 842 |
| `createdAt` de la orden | mapa `{_methodName}` 544 · ausente 252 · **0 interpretables como fecha** |
| `updatedAt` | Timestamp 413 · ausente 252 · mapa `{_methodName}` 131 |
| Orden con vehículo inexistente (CAT-V01) | 6 (Cancelado 4 · Entregado 2) |
| Órdenes sin `vehicleId` | 0 |
| `serviceDate` | ISO 727 · ausente 69 |
| `serviceTypes` | 7 tipos con nombre (la validación de tipo obligatorio se puede cumplir) |

Lectura: el daño de SRV-03 ya está hecho en 499 partidas (la descripción original no se puede recuperar; el corte
solo evita que siga pasando). Las firmas no se perdieron en las copias canónicas. `createdAt` está corrupto en
**todas** las órdenes: un `serverTimestamp()` serializado como mapa o ausente. Por eso un `orderBy('createdAt')`
no ordena nada útil (ver «Para otros cortes»).

## Criterios de aceptación

| # | Criterio | Evidencia |
|---|---|---|
| 1 | Ida y vuelta de tipo y descripción | `tests/unit/service-record.test.ts` (formas A, B, C, `price` legacy) y `tests/emulator/service-save.test.ts` (SRV-03). Navegador: partida nueva «Hojalatería y Pintura» + descripción → en Firestore `name`/`itemName` distintos y `totalCost` 4480 = Σ. |
| 2 | Fila sin tipo bloquea con mensaje | Unitaria (`serviceItems.1.name`, «Selecciona el tipo de servicio.»). Navegador: «Guardar» con un trabajo vacío → mensajes bajo tipo y descripción + toast «Formulario Incompleto — Trabajo #3: …»; no se escribió nada; el autosave pasó a «Autoguardado en pausa». |
| 3 | `publicId` y `createdAt` se conservan | Emulador: V01+SRV-31 (varios guardados, una copia) y orden legacy sin `publicId`, que adopta `publicServices/{id}` en vez de crear una segunda copia. Navegador: autosave, compra y guardado explícito sobre la misma orden → `publicId` y `createdAt` idénticos y una sola copia pública. |
| 4 | El diálogo de compra no envía la orden | Navegador: «Registrar Compra» completo (proveedor, artículo, folio) → compra registrada, insumo agregado al trabajo, un solo auditLog (el de la compra), sin navegación ni guardado explícito de la orden. |
| 5 | Conteos sin datos personales | Tabla de arriba (el script solo imprime conteos). |

Además (emulador, 13/13, contra el `saveService` real y la fila real): SRV-09 (firma y cita del portal sobreviven al autosave y a
«Guardar» con el editor abierto); conflicto parcial (los trabajos de otro usuario no se pisan, las notas sí se
guardan, el total queda coherente y «Conservar mis cambios» escribe lo mío); una escritura ajena entre el commit y
la lectura posterior no se revierte en el siguiente guardado; vaciar el kilometraje lo quita de la copia pública;
SRV-13 (la firma de entrega se autoguarda en `customerSignatureDelivery` y llega al portal); CAT-V01/SRV-34 (guardar
Entregado y `completeService` con vehículo borrado funcionan y no crean vehículo fantasma) y `lastServiceDate` que no
retrocede. Segunda vuelta: dos guardados encolados (autoguardado en vuelo y «Guardar» detrás, y al revés) con una
escritura ajena en medio no pisan `status`, recomendaciones ni fotos ajenas; y el total viejo (3000 con partidas que
suman 4000) o ausente (partida con `price` 850) se corrige al guardar, pero el de una orden entregada no. Unitarias:
43 en `tests/unit/service-record.test.ts` y 8 en `tests/unit/service-save-queue.test.ts`. Esta última usa un
Firestore de mentira con la misma fusión: así CI cubre la fila sin emulador.

### Prueba en navegador: cómo se hizo
`npm run dev:emu` **no compila** en este árbol (ver «Rotura de `next dev` por el registro de hallazgos»). La prueba
se hizo con una copia del worktree en `/tmp` sin `docs/` ni `.env`/`.env.local`, con `next dev` en el puerto
3002 del carril y contra los emuladores del carril (`demo-ranoro-c2`), superadmin del emulador. Se sembraron a mano
en el emulador un proveedor y un tipo de servicio sintéticos (`emu-c3-*`) porque la siembra no trae ninguno. Al
terminar se cerró la pestaña, se apagó el servidor y se borró la copia.

Segunda ronda, ya con el conflicto parcial: con la orden abierta se cambiaron las notas desde Admin SDK y se
editaron en el formulario. Al guardar apareció «Otra persona cambió esta orden» nombrando «notas». «Conservar mis
cambios» dejó en Firestore mis notas, con el toast «Se guardaron tus cambios». En un segundo conflicto, «Usar la
versión guardada» trajo al formulario la nota ajena; el indicador quedó en «Guardado» y la BD conservó la nota y la
recomendación ajenas, sin escrituras extra (`updatedAt` sin cambio).

Tercera ronda (segunda vuelta, 07:40–08:10, mismo método). Resultados:
- **«Guardar» deshabilitado:** con «Entregar y Cobrar» en curso, «Guardar» pasó a deshabilitado entre 100 y 280 ms
  después del clic y volvió a habilitarse al terminar.
- **Total viejo:** con el total guardado en $1,000 y partidas que suman $2,480, el diálogo de cobro pidió **$2,480**.
  En Firestore la orden y su copia pública quedaron en 2480.
- **Pagos de solo lectura:** el resumen ya no tiene controles de pago. La orden entregada muestra «Efectivo ·
  EMU-P-0001 $1,000.00 · Total pagado».
- **Entregada descuadrada** (pagos 1000, partidas 1160):
  - cambiar notas y «Guardar» funcionó;
  - subir el precio a 1300 dio «Esta orden ya se cobró por $1,000.00: los trabajos no pueden sumar $1,300.00 desde
    el editor.», sin escribir nada.
- **Estado «Entregado» desde el selector** en una agendada: dio «Para entregar la orden usa «Entregar y Cobrar»: ahí
  se registran los pagos.», sin escribir.
- **Orden cancelada por otra persona** con el editor abierto: «Entregar y Cobrar» trajo el estado Cancelado y avisó
  «No se abrió el cobro — La orden quedó cancelada.», sin abrir el diálogo.
- **Consola:** sin errores.

## Pruebas por mutación (copias en `/tmp/c3-mut*/`, restauradas y verificadas con `cmp`)

| Mutación | Tests que fallan |
|---|---|
| M1: la hidratación vuelve a poner la descripción = tipo | 1 |
| M2: un conflicto se escribe en vez de quedar fuera | 1 |
| M3: `publicId` nuevo en cada guardado | 4 (emulador) |
| M4: el autosave escribe los campos de intención | 2 |
| M5: la base sale de la lectura posterior al commit | 2 |
| M6: la foto del guardado es superficial (`getValues()` sin clonar) | 1 |
| M7: el `serviceType` viejo gana sobre el `name` guardado | 1 |
| M8: lo vaciado no se quita de la copia pública | 1 |
| M9: la orden legacy sin `publicId` recibe un nanoid | 1 |
| M10: trabajos y total sueltos en el conflicto | 1 (tras reforzar el test: al principio sobrevivía) |
| M11: diferidos y conflictos toman la base nueva | 2 |
| M12: la fila toma la foto al encolar (segunda vuelta) | 2 unitarias + 2 de emulador |
| M13: la fila toma la base al encolar | 2 unitarias |
| M14: `saveService` no aplica `totalCostCorrection` | 1 de emulador (el verificador midió 5 con su arnés) |
| M15: la corrección del total también toca entregadas | 1 unitaria + 1 de emulador |
| M16: el selector puede marcar Entregado | 1 unitaria |
| M17: una entregada puede cambiar importes sin cuadrar con lo cobrado | 1 unitaria |
| M18: `sellingPrice: ""` no cae a `price` | 1 unitaria |

## Grep-gates

```
grep -rn "deliverySignatureDataUrl" src | wc -l                                  → 0 (HEAD: 1, el mapeo viejo)
grep -c "<form" src/app/(app)/servicios/components/editor/service-editor.tsx      → 1, y es el comentario de SRV-10
grep -rnE "addDoc|setDoc|updateDoc|collection\(|@/lib/firebaseClient" src/app/(app)/servicios/components
                                                                                  → 2 preexistentes (PhotoUploader: storage;
                                                                                    services-provider: db); el diálogo de compra ya no
grep -rn "saveService(" src (llamadores)                                          → 1: servicios/[id]/page.tsx:306
grep -rn "onSaveQuiet\|normalizeForForm" src | wc -l                              → 0
```

## Gates

| Gate | Resultado |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm run typecheck:functions` | exit 0 |
| `npm test` | 8 archivos pasan + 1 omitido · 67 tests pasan + 13 omitidos (los de emulador, sin `RANORO_EMULATOR_TESTS`) |
| `npm run lint` | 0 errores · 257 warnings (línea base 262; −5, ninguno nuevo por archivo) |
| `npm --prefix functions run lint` | exit 0 |
| `npm --prefix functions run build` | exit 0 |
| Tests de emulador | `RANORO_EMULATOR_TESTS=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:8201 GCLOUD_PROJECT=demo-ranoro-c2 npx vitest run tests/emulator` → 13/13 (tras `npm run emu` + `npm run emu:seed`) |
| `NODE_ENV=production npx next build` | exit 0 con el warning de CSS de abajo (corrido en la primera vuelta; no se repitió tras la revisión ni la segunda vuelta, que no tocan CSS ni configuración) |

## Rotura de `next dev` por el registro de hallazgos (pendiente para el Corte 5, carril C)

El commit `d049ff8b9` (registro de hallazgos) agregó un `.md` en `docs/planes/` que menciona por su nombre la
utilidad de ticket térmico de `src/app/globals.css:147` (la `@utility` con `@media print { @page { … } }` y
propiedades sueltas). Tailwind 4 detecta las clases escaneando también los `.md` del repo, así que ahora genera esa
utilidad, que antes nadie usaba. Al generarla, anida el selector dentro de `@page`, y eso es CSS inválido.
Efectos medidos:
- `next dev` / `npm run dev:emu`: **Build Error** «Parsing CSS source code failed … Unexpected token Delim('.')» en
  todas las páginas (también en el árbol principal, que tiene el mismo `docs/`).
- `next build` de producción: solo «Found 1 warning while optimizing generated CSS»; exit 0. **No bloquea el ship.**
- Aislado: el mismo `globals.css` compilado con `@tailwindcss/postcss` + lightningcss falla con `docs/` en la base y
  pasa sin `docs/`.

Arreglo propuesto para el dueño de `globals.css` (Corte 5): `@source not "../../docs";` en `globals.css` y sacar el
`@page` de esa `@utility` a un bloque `@media print` global. Mientras tanto, toda prueba en navegador de un carril
necesita el truco de la copia sin `docs/`. Este corte no tocó `globals.css` (archivo caliente del carril C) ni
el registro del plan. **Esta acta evita escribir el nombre literal de la clase por la misma razón.**

## Decisiones tomadas en el corte (técnicas y reversibles)

1. **Mezcla de tres vías dentro de una transacción**, más allá de la «lista blanca» simple del plan. Una lista
   blanca sola seguía pisando lo que el portal o el cobro cambiaron con el editor abierto (SRV-09). La mezcla
   adopta lo remoto que el usuario no tocó y deja fuera, con aviso, lo que ambos tocaron.
2. **`status`, cita y recepción solo en guardado explícito; las firmas se autoguardan.** Todos solo si cambiaron
   respecto de la base, y estado y firmas nunca se escriben vacíos. El plan decía «no escribe status ni firmas»,
   pero el editor sí es la vía legítima para capturar la firma de recepción/entrega y mover el estado. Primero las
   firmas quedaron también como «intención»; la revisión adversarial mostró que así una firma capturada se perdía
   al salir sin pulsar «Guardar» (el canvas no avisa). Una firma no vacía y distinta de la base no tiene ambigüedad,
   y si el portal firmó a la vez, la mezcla lo marca como conflicto.
3. `serviceDate` solo al crear. Las 69 órdenes viejas sin `serviceDate` siguen sin él: no se inventa.
4. El contenido del editor va en un `<div>`, no en un `<form>`. Se pierde «Enter para guardar», que no era
   un flujo documentado. «Guardar» y «Entregar y Cobrar» llaman a `handleSubmit` explícito.
5. El autosave exige vehículo y partidas completas (`serviceAutosaveSchema`): un borrador incompleto no crea
   documentos (SRV-32). El guardado explícito exige el esquema completo.
6. Respaldo de `price` cuando falta `sellingPrice`, solo en la hidratación: no se reescribe nada sin que el usuario
   guarde.
7. **Sin script de migración de firmas**: 0 candidatas en producción.
8. **Sin script de limpieza de copias públicas** (117 sobrantes, 306 sin orden, 93 huérfanas). Borrar copias
   públicas es irreversible y algunas pueden ser enlaces que el cliente ya tiene. Queda propuesto para un corte
   con decisión del dueño.
9. `completeService` solo recibió la guarda de existencia del vehículo. El resto del cobro es del Corte 6.
10. La siembra del emulador no tiene `serviceTypes` ni `suppliers`. No se tocó la siembra (no es alcance);
    queda anotado.
11. **Conflicto parcial con diálogo**, no aborto total: un choque en un campo no debe impedir guardar los demás
    (antes, un choque en notas dejaba sin guardar todo lo del autosave). El usuario elige «Usar la versión
    guardada» o «Conservar mis cambios»; cerrar el diálogo deja la decisión para después y el autosave no repite el
    mismo aviso. Trabajos y total van siempre juntos para que el total nunca contradiga las partidas.
12. **Sin red el guardado falla de forma visible** (`runTransaction` exige servidor). No se agregó cola sin
    conexión: el formulario conserva lo tecleado, el indicador lo dice y el navegador avisa al cerrar la pestaña.
    Una cola offline con mezcla de tres vías es trabajo aparte.
13. **Orden legacy sin `publicId` adopta su propio id** (su copia canónica es `publicServices/{id}`) en vez de
    estrenar un nanoid y dejar dos copias. En producción hoy son 0, pero el camino existe.
14. **Lo que el usuario vacía se borra de la copia pública** con `deleteField()` (nunca `null`), para que el
    portal no muestre un kilometraje o una nota que ya no existen.
15. **Guarda de salida solo en la flecha «←»** del editor (`window.confirm` si hay cambios sin guardar). La guarda
    del sidebar es del carril B (archivo caliente); la pestaña ya avisaba con `beforeunload`.
16. **La fila toma foto y base al ejecutar cada guardado** (segunda vuelta), no al encolar. Tomar la base del ancestro
    de la foto también cerraba la pérdida, pero marcaba como conflicto de «otra persona» lo que el mismo usuario
    siguió tecleando durante el guardado anterior. La validación se repite al ejecutar: si el formulario quedó
    inválido entretanto, el explícito avisa y no escribe.
17. **El total que se guarda y se cobra es la suma de las partidas** en toda orden sin entregar ni cancelar: el
    guardado lo corrige aunque el usuario no toque los trabajos. Las entregadas y canceladas conservan su total, que
    es lo que se cobró. Con los trabajos en conflicto no se corrige hasta que el usuario elija.
18. **Pagos de solo lectura en el editor**, sin reintroducir la escritura de `payments` en `saveService`. Se capturan
    en el diálogo de «Entregar y Cobrar» (`completeService`).
19. **La regla de dinero sale del esquema zod a `editorMoneyGuard`**, porque depende de lo ya guardado.
    - Marcar Entregado desde el selector se detiene: solo «Entregar y Cobrar» entrega.
    - En una entregada, los importes solo pueden cambiar si siguen cuadrando con lo cobrado.
    - Una entregada que ya estaba descuadrada (3 en producción) o sin arreglo de pagos (140) se puede editar en lo
      demás.

    Antes, el `superRefine` exigía pagos = total. Se cumplía tecleando pagos que no se guardaban, así que entregar
    desde el selector dejaba la orden Entregada sin pagos. Con los pagos ya de solo lectura, ese mismo `superRefine`
    bloqueaba cualquier edición de esas entregadas (regresión que señaló el verificador de la segunda vuelta).
20. **«Entregar y Cobrar» no cobra una orden cerrada.** Si el guardado previo trae el estado Entregado o Cancelado
    (otra persona la cerró con el editor abierto), avisa y no abre el diálogo. Es un arreglo de 6 líneas en el
    handler de este corte. La guarda de fondo en `completeService` sigue pendiente para el Corte 6.
21. **`sellingPrice` vacío cae a `price`** al hidratar. Si se tomara como 0, la corrección del total borraría el
    importe real. En producción hoy son 0 casos.

## Para otros cortes

- **Corte 6 (cobro, estados, folio):** el guardado del editor es `serviceService.saveService({ values, base, mode })`
  con `mode: 'autosave' | 'explicit'`. `base` es el payload persistido (`recordToPayload`). Devuelve
  `{ record, synced, base, plan, created }`; no lanza por conflicto: los campos en choque vienen en
  `plan.conflicts` y quien llama decide (la página abre el diálogo y no cobra). La base siguiente es la `base`
  devuelta, nunca la de `record`. Al mover el cobro a una transacción, conservar la guarda de vehículo
  inexistente (SRV-34/CAT-V01). El selector de estado todavía ofrece Entregado/Cancelado/Proveedor Externo
  (SRV-05, Corte 6); Entregado ya lo detiene `editorMoneyGuard` y el editor nunca guarda `payments`.
  Pendientes de dinero que este corte deja medidos o anotados (SRV-33 y relacionados):
  - Un editor abierto desde antes del cobro puede escribir precios en una orden ya entregada. Su autoguardado lleva
    `serviceItems` y `totalCost` (el verificador midió 4600 con 4000 pagados) porque la base del editor aún dice
    «En Taller». Arreglo sugerido: en `saveService`, si el remoto está Entregado o Cancelado y la base no, tratar
    trabajos y total como conflicto, o rechazarlos.
  - El Superadmin solo puede corregir importes de una entregada si siguen cuadrando con lo cobrado
    (`editorMoneyGuard`). Una corrección real de cobro (reembolso o pago extra) necesita flujo propio. Si se
    permitiera desde el editor, `totalCost` quedaría distinto de la suma de pagos.
  - `completeService` solo se protege contra Entregado. La página ya no abre el cobro si el guardado trajo
    Cancelado, pero la guarda de fondo (que `completeService` rechace una cancelada) es del Corte 6.
  - `completeService` falla si la orden no tiene `serviceAdvisorName`: el movimiento de caja lleva
    `userName: undefined` y Firestore lo rechaza. Lo midió el verificador; la prevalencia no se midió.
- **Carril B (sidebar):** la guarda de cambios sin guardar al salir del editor por el menú lateral (la flecha «←» ya
  la tiene; `useAutosave().hasUnsavedChanges` es la señal).
- **Cortes 9 y 12:** el mapa de combustible y el portal `/s/[id]` no se tocaron. El portal escribe firma y cita, y el
  editor ya no las pisa: el test de emulador SRV-09 lo cubre.
- **Corte 5 (carril C):** la rotura de `next dev` de arriba.
- **Corte 19 (QA):** sin el arreglo del Corte 5, `dev:emu` no compila; la siembra no trae `serviceTypes` ni
  `suppliers`.
- **Hallazgos nuevos (ids propuestos en el reporte, no registrados aquí):** `createdAt` corrupto en las 796
  órdenes (afecta los `orderBy('createdAt')` del panel); `updatedAt` como mapa en 131; 117 copias públicas
  sobrantes, 306 sin orden y 93 huérfanas; 24 copias con `status` distinto al de la orden.
- La ruta del técnico sigue sin poder guardar por reglas (preexistente; reglas = cortes 7, 11, 15).
- **Pendientes ajenos anotados en la segunda vuelta** (no se arreglaron aquí):
  - Guardar una orden vieja reescribe `customerName` y `customerPhone` con el dueño actual del vehículo
    (`denormalizeService` en `DERIVED_FIELDS`). Decidir si la orden congela al cliente del día del servicio.
  - Al vaciar técnico o asesor el id queda vacío, pero el nombre sigue: `denormalizeService` lo vuelve a buscar por
    nombre. Hoy la UI no ofrece vaciarlos (los selectores no tienen opción vacía); si se agrega, limpiar nombre y
    firma junto con el id.
  - El `createdAt` corrupto que `updateService` copiaba a `publicServices` **sí se arregló aquí**: era una línea en
    un archivo del corte. Ahora solo se copia si es una fecha.

## Para AGENTS.md

- **Órdenes de servicio: escritura desde el editor.** Solo por `serviceService.saveService({ values, base, mode })`
  (`src/lib/services/service.service.ts`, mezcla de tres vías de `src/lib/service-record.ts`). `status`, cita y
  recepción son «intención»: solo en `mode: 'explicit'`. Estado y firmas nunca se escriben vacíos. Un choque no
  aborta: viene en `plan.conflicts` y el usuario elige. La siguiente base es la `base` que devuelve `saveService`.
  `payments`, `folio`, `invoice*`, `createdAt` y `publicId` no se escriben desde el editor (salvo al crear). La copia
  en `publicServices` va sin `null` (`omitEmpty`; lo vaciado, con `deleteField`). Partida: `name` = tipo de
  servicio, `itemName` = descripción; ninguno se remapea al guardar.
- **Foto del formulario:** `cloneFormValues(form.getValues())`; `getValues()` solo copia el primer nivel y
  react-hook-form muta en sitio los objetos anidados.
- **Guardados del editor en fila** (`src/lib/service-save-queue.ts`): autoguardado, «Guardar», cobro y conflictos
  pasan por `createServiceSaveQueue`, que toma la foto y la base al ejecutar cada guardado. Nada llama a
  `saveService` por fuera de la fila desde el editor. «Guardar» se deshabilita con la señal propia de la fila
  (`isSaving`), no con el `isSubmitting` de react-hook-form.
- **Dinero en el editor:** el total que se guarda y se cobra es la suma de las partidas (`totalCostCorrection`; las
  entregadas y canceladas no se corrigen). Los pagos solo se capturan al cobrar. En el editor son de solo lectura y
  `editorMoneyGuard` impide entregar desde el selector o descuadrar lo ya cobrado.
- **Hidratar no es guardar.** `hydrateServiceRecord` solo prepara el formulario. Nada al cargar una orden puede
  escribir en Firestore.
- **Diálogos con `<form>` propio** (compra, alta de insumo) no se montan dentro de otro `<form>`: React propaga el
  `submit` de un portal al ancestro (SRV-10). El editor de órdenes es un `<div>`.
- **Tests de emulador:** `tests/emulator/*` solo corren con
  `RANORO_EMULATOR_TESTS=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:<puerto> GCLOUD_PROJECT=demo-…`; en `npm test`/CI quedan
  omitidos.
- **Tailwind escanea `docs/`:** un nombre de clase en un `.md` genera la utilidad. Hasta que `globals.css` lleve
  `@source not` para `docs/`, no escribir en documentos nombres de utilidades propias rotas (acta 003).

## Revisión adversarial independiente (Opus)

Un agente Opus independiente, con el código y no con mis conclusiones, revisó el corte contra los emuladores del
carril. Primera ronda, diez hallazgos:
1. La base de la siguiente fusión salía de la lectura posterior al commit, de modo que una escritura ajena en ese
   hueco se revertía (media-alta, reproducido). **Arreglado** con `baseAfterWrite`. Lo prueban el test de emulador
   con escritura inyectada y la mutación M5.
2. La foto del guardado era superficial (`getValues()`): lo tecleado en una partida durante el guardado entraba a
   la base (media, reproducido). **Arreglado** con `cloneFormValues` (M6).
3. Zod contra la base cruda: los reportes de fotos sin `category` daban conflicto falso. **Arreglado**
   (`payloadPhotoReports` + `.passthrough()`).
4. Un `serviceType` viejo ganaba sobre el `name` ya guardado por el editor nuevo. **Arreglado** (M7).
5. Una orden legacy sin `publicId` duplicaba su copia pública. **Arreglado**: adopta su id (M9).
6. Vaciar un campo no llegaba a la copia pública. **Arreglado** con `deleteField` (M8).
7. Un conflicto abortaba todo el guardado. **Arreglado** con el conflicto parcial y el diálogo (decisión 11; M10 y
   M11).
8. Las firmas ya no se autoguardaban, y no había guarda de navegación. **Arreglado**: firmas en `EDITOR_FIELDS` y
   confirmación en la flecha «←». La guarda del sidebar queda para el carril B.
9. Sin red, la transacción falla. **No se cambió**: es una decisión documentada (decisión 12).
10. `canSave` reiniciaba el intervalo con cada render. **Arreglado** (refs).

También señaló tests débiles: una aserción vacua en la unitaria y la clase `Editor` del emulador, que reimplementaba
la página. Se reforzaron: el `Editor` usa ahora `reconcileAfterSave` y `cloneFormValues`, las mismas que la página.

**Segunda ronda** (verificar los arreglos y buscar defectos nuevos): se le envió y **no devolvió informe antes del
primer cierre**; se detuvo sin resultado. La verificación independiente la hizo después el coordinador (abajo).

## Verificación del coordinador: segunda vuelta (15-dic-2026, 07:20–08:15)

El verificador Opus del coordinador confirmó los criterios 1-5. En las carreras (a), (b) y (d) no se pierden datos.
Pidió arreglar, en este mismo corte:

1. **ALTA — residuo de SRV-09.** Escenario (c): un autoguardado y un guardado explícito a la vez pisaban datos sin
   conflicto. `runSave` tomaba la foto al encolar y la base al ejecutar. Además «Guardar» seguía habilitado durante
   «Guardando…»: el `isSubmitting` de react-hook-form vuelve a false con el `reset()` del autoguardado.
   **Arreglado:** fila con foto y base al ejecutar (decisión 16), más la señal `isSaving`.
   **Evidencia:** dos tests de emulador contra el `saveService` real (dos guardados encolados, en ambos órdenes, con
   una escritura ajena en medio) y cuatro unitarios de la fila. Las mutaciones M12 y M13 rompen 4 y 2 tests. En el
   navegador, «Guardar» se ve deshabilitado durante el guardado.
2. **MEDIA, dinero.** «Entregar y Cobrar» cobraba `result.record.totalCost`, y guardar no corregía un total viejo o
   ausente. **Arreglado:** `totalCostCorrection` (decisión 17).
   **Evidencia:** unitarios; el test de emulador (3000 → 4000, ausente → 850, la entregada no se toca); mutaciones
   M14 y M15; y en el navegador el cobro pidió $2,480 con el total guardado en $1,000.
   **Desglose en producción:** de los 183 descuadres, Entregado 179, Cotizacion 3 y En Taller 1. De las 272 sin
   total, Entregado 261, Cancelado 9 y Agendado 2. Quedan **6 órdenes sin entregar expuestas** (Cotizacion 3,
   Agendado 2, En Taller 1); las corrige su primer guardado.
3. **MEDIA.** Los pagos del editor se perdían en silencio. **Arreglado:** sección de solo lectura (decisión 18), sin
   tocar `saveService`. El pendiente del Corte 6 (SRV-33) está en «Para otros cortes».
4. **Limpieza.** Se borraron `/tmp/c3-css`, `/tmp/c3-mut` y `/tmp/c3-mut2`.
5. **Pendientes ajenos.** Anotados en «Para otros cortes». El de `createdAt` en `updateService` se arregló (una línea).

Después, un **segundo verificador Opus independiente** (con el código, no con mis conclusiones) confirmó cerrados los
tres defectos.
- **Escenarios que corrió:** tres guardados en fila con escrituras ajenas y tecleo en cada vuelo; un formulario que
  se vuelve inválido entre encolar y ejecutar; el hook real con react-hook-form real; un cobro de punta a punta; y
  partidas con `price`, total como texto y total legacy en `total`.
- **Mutaciones:** la de la fila rompe 4 tests y la del total, 5.
- **Efectos nuevos que encontró, todos arreglados y medidos:**
  - El `superRefine` de pagos dejaba al Superadmin sin poder editar nada en una entregada descuadrada, porque ya no
    hay dónde capturar pagos → `editorMoneyGuard` (decisión 19; M16 y M17; probado en el navegador).
  - El indicador decía «Guardado» cuando la fila no guardó nada → `onSave` devuelve `null` y el estado pasa a
    «blocked».
  - Con `sellingPrice: ""` y `price`, la corrección escribía 0 → cae a `price` (decisión 21; M18; 0 casos en
    producción).
- **Riesgos menores que encontró:**
  - Un autoguardado en vuelo reabría el diálogo de conflicto después de resolverlo → `conflictEpochRef`.
  - Se podía cobrar una orden que otro canceló con el editor abierto (venía de antes; dinero) → la página ya no abre
    el cobro (decisión 20; probado en el navegador).
- No dejó archivos en el repo.

## Estado del ship

- **Commit:** ninguno (lo hace el coordinador). Archivos: 12 modificados y 11 nuevos (lista en el reporte).
- **¿Shipeado?** **PENDIENTE ship** (runbook del Corte 20). No hay migración de datos ni cambio de reglas o
  índices; el cambio es solo de front (App Hosting) y no depende de otro ship.
- **Orden:** ninguno propio. El arreglo de `next dev` (Corte 5) no condiciona el ship.
