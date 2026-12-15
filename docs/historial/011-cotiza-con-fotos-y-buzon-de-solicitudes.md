# 011 · «COTIZA CON FOTOS»: FORMULARIO PÚBLICO Y BUZÓN DE SOLICITUDES (15-dic-2026)

**Estado:** construido y verde en el carril C (`plan/2026-12-15-durango-carroceria/C`). **PENDIENTE commit** (lo hace
el coordinador) y **PENDIENTE ship** (runbook del Corte 20: reglas, índice nuevo y front juntos). Retomado el mismo día
para cerrar los hallazgos bajos del verificador (sección «Retoma del verificador»). No escribió nada en producción;
allí solo leyó los roles IAM de la cuenta de cómputo de App Hosting y el código HTTP de `ranoro.mx` y de la URL
`*.run.app` del backend (metadatos). Todas las escrituras fueron en los emuladores del carril (`demo-ranoro-c1`). Corte 11 de
`docs/planes/2026-12-15-durango-carroceria.md`, riesgo alto (escritura pública y datos personales). Decisiones D3, D17
y D18.

## Lo que pidió el dueño

Del plan, verbatim: «que un cliente mande fotos y piezas desde el sitio y el taller lo convierta en cotización.»
Alcance: «Server Action pública `submitQuoteRequest`: zod y honeypot; límite por IP más tope diario global; hasta 6
imágenes comprimidas en el cliente a WebP (canvas nativo, sin dependencias nuevas), 5 MB como máximo; Storage
`quote-requests/{id}/` con Admin SDK; doc `quoteRequests` con estados nueva, contactada, convertida y descartada;
consentimiento del aviso de privacidad. Formulario en `/cotiza` con la línea visual. Buzón `/solicitudes` con
`services:view`: lista, detalle con fotos y «Convertir en cotización» (crea la orden con piezas y fotos). Reglas: staff
lee y actualiza; nadie crea desde el cliente; `storage.rules` deja leer solo a staff. La entrada del sidebar la agrega
el Corte 13 (regla 8): dejarla anotada en el acta.»

Cubre D18 (sin ids de la auditoría). Criterios: envío completo en el emulador; el límite corta a partir del umbral; un
anónimo no puede leer `quoteRequests` ni las fotos; la conversión crea la orden con sus piezas y fotos; sin datos
personales en logs; formulario AA.

## Lo construido

### Contrato compartido (`src/lib/quote-requests/`)
- `shared.ts` — módulo puro (lo importa la isla del sitio: sin zod ni Firebase). `QUOTE_REQUESTS_COLLECTION =
  'quoteRequests'`, `QUOTE_PHOTOS_PREFIX = 'quote-requests'`, estados `QUOTE_REQUEST_STATUSES` (`nueva`, `contactada`,
  `convertida`, `descartada`) con `QUOTE_STATUS_LABELS`, `MANUAL_QUOTE_STATUSES` y `canChangeQuoteStatus` (a mano solo
  entre nueva, contactada y descartada; `convertida` solo la pone el servidor y ya no se mueve). `QUOTE_LIMITS`
  (1–6 fotos, 850 KB por foto —seis al tope caben en el total—, 5 MiB en total, lado mayor 1600 px, 3 por IP al día, 50 al día en total, 2.5 s mínimos
  de llenado, topes de texto). `QUOTE_PANELS` sale de `BODY_PANELS` (Corte 9) más `OTHER_PANEL_ID = 'other'`.
  `QUOTE_FORM_FIELDS` (la trampa es `cq_x7`: un nombre sin significado, para que ni el autocompletado ni un gestor de
  contraseñas la llenen). Tipos `QuoteRequest`, `QuotePhoto`, `QuoteStatusLogEntry`,
  `SubmitQuoteResult`, `QuoteQuotaState`. Helpers puros: `refundQuoteQuota` (devuelve un cupo), `sniffImageType` (WebP/JPEG por los bytes, no por el
  `type` del cliente), `clientIpFromForwardedFor` (penúltima entrada de `X-Forwarded-For`: la que agrega el
  balanceador de Google; la primera la escribe el cliente), `applyQuoteQuota` (cuota por día CDMX).
- `schema.ts` — `quoteFieldsSchema` (zod 4): nombre, teléfono **o** correo (al menos uno; teléfono normalizado con
  `normalizePhone`), marca y modelo obligatorios, año 1950..año+1 y color opcionales, piezas (≥1, sin repetir),
  «Otra pieza» obligatoria si se marcó `other`, descripción ≤600, consentimiento `true` literal. `cleanText` normaliza
  NFC, quita caracteres de control (salvo salto y tabulador) y compacta espacios. `quoteFieldErrors` devuelve un
  mensaje por campo, también los del `superRefine` (zod 4 lo corre aunque fallen otros campos: medido).
- `compress.ts` (cliente) — `compressQuotePhoto`: `createImageBitmap` con `imageOrientation: 'from-image'` (respaldo
  `<img>`), intentos 1600/0.8 → 1280/0.72 → 1024/0.65 hasta quedar bajo `maxPhotoBytes`; WebP y JPEG si el navegador no codifica
  WebP. Sin dependencias nuevas.
- `order.ts` — la conversión pura: `quoteOrderItems` (una partida por pieza, `repair_paint`, promoción $2,000,
  `listPrice: null`; «Otra pieza» lleva lo que escribió el cliente), `quoteOrderPhotoReports` (fotos asignadas a una
  pieza → `category: 'before'` con `panel` e `itemId` para `other`; las demás → `category: 'reception'`, título
  «Fotos que mandó el cliente»), `quoteOrderNotes` (color y lo que dijo el cliente, como notas internas; el correo no: decisión 12),
  `orderPhoneOf` (52+10 → 10 dígitos), `quoteOrderFields`.
- `permissions.ts` — `quoteInboxAbilities(permissions, role)`: ver = staff + `services:view`; cambiar estado = staff +
  `services:edit`; convertir = staff + `services:create` (Superadministrador todo). El Técnico tiene `services:view`
  pero NO entra al buzón (las solicitudes traen contacto del cliente; reglas y UI lo niegan).

### Servidor
- `src/lib/server/quote-requests.ts` (server-only): `prepareQuotePhotos` (1..6, tipo por bytes, topes por foto y
  total); `reserveQuoteQuota` (transacción sobre `quoteRequestQuota/current`; guarda `sha256(sal del día + IP)` cortado,
  nunca la IP; sal aleatoria por día; sin regla en `firestore.rules` → deny-by-default para clientes) y
  `releaseQuoteQuota` (devuelve el cupo si el guardado falla);
  `createQuoteRequest` (sube `quote-requests/{id}/{n}.webp|jpg` con token de descarga nuevo y `cacheControl` privado,
  luego `create` del doc con `status: 'nueva'`, `source: 'site'`, `privacyConsentAt`, `privacyNoticePath` y bitácora
  inicial «Cliente (sitio)»; si algo falla borra lo subido); `convertQuoteRequest` en tres pasos: (1) aparta la
  solicitud con `conversion { serviceId, claimedAt, byUid }` (apartado de 2 min, `CONVERSION_LEASE_MS`), (2) copia las
  fotos a `service-photos/{serviceId}/solicitud-<intento>-N.ext` con token nuevo, (3) transacción (exige que el
  apartado siga siendo el propio): crea la orden
  (`status: 'Cotizacion'`, `serviceLine: 'bodywork'`, `vehicleId: ''`, `folioPending: true`, `quoteRequestId`), su
  copia pública por la lista blanca `toPublicServiceData` (Corte 12), cierra la solicitud como `convertida` con
  `serviceId` y bitácora, y escribe `auditLogs`. Después asigna el folio con `assignServiceFolio` (Corte 6). Si falla,
  borra las copias de ese intento y suelta solo `claimedAt`/`byUid` (el reintento usa la misma orden). Idempotente: una
  solicitud ya convertida, también por otro a mitad del intento, devuelve la orden que sí existe (`alreadyConverted`).
  `quotePhotoDownloadUrl` arma la URL de descarga (emulador o `firebasestorage.googleapis.com`).
- `src/lib/firebaseAdmin.ts`: `getAdminBucket()` y `adminBucketName()` (emulador `<projectId>.appspot.com`; producción
  `firebaseConfig.storageBucket`). En modo emulador sin `FIREBASE_STORAGE_EMULATOR_HOST` lanza en vez de escribir al
  bucket real.
- `src/app/(site)/cotiza/actions.ts` — `submitQuoteRequest(form: FormData)`: trampa llena o envío en menos de 2.5 s →
  `{ ok: true }` fingido sin escribir; limitador en memoria (`createRateLimiter`, 8 intentos por IP en 10 min); zod →
  errores por campo; fotos; cuota en Firestore ('ip' → «Ya recibimos varias solicitudes desde tu conexión hoy…»,
  'global' → «Hoy recibimos muchas solicitudes…»); creación, devolviendo el cupo si falla. Log:
  `[cotiza] solicitud recibida { id, fotos, xffEntradas }` y, en error, solo `e.message` recortado. Sin nombre, teléfono, correo ni IP en logs.
- `src/app/(app)/solicitudes/actions.ts` — `convertQuoteRequestAction({ idToken, requestId, assignments })`:
  `requireActionAuth` con rol staff + `roleHasPermission(…, 'services:create')`, zod del id y de la asignación de cada
  foto (pieza de la solicitud o `null` = general), nombre y firma del asesor leídos de `users/{uid}`.
- `next.config.mjs`: `experimental.serverActions.bodySizeLimit: "6mb"` (el de fábrica, 1 MB, rechazaría las fotos antes
  de llegar a la acción). Aplica a todas las Server Actions; cada una sigue validando su entrada.

### Formulario `/cotiza` (sitio, línea A)
- `src/app/(site)/_components/quote-form.tsx` — única isla nueva del sitio (sin `cn`, lucide ni react-hook-form):
  fieldsets «Tus datos», «Tu vehículo», «Piezas dañadas» (casillas de `QUOTE_PANELS`; «¿Cuál es la otra pieza?» al
  marcar «Otra pieza»), «Fotos del daño» (botón con foco visible, contador `aria-live`, miniaturas con quitar),
  consentimiento con enlace al aviso (`/legal/privacidad`, nueva pestaña), trampa oculta (`aria-hidden`, fuera de
  pantalla y del tabulador, `autoComplete="off"` y `data-1p-ignore`/`data-lpignore`/`data-bwignore`/
  `data-form-type="other"` para que los gestores de contraseñas no la llenen), botón rojo de marca «Enviar solicitud». `method="post"` y el botón deshabilitado hasta hidratar (nunca un envío nativo por GET con datos en la URL).
  Validación ligera en el cliente y la del servidor manda: error por
  campo con `aria-invalid` + `aria-describedby`, resumen `role="alert"` y foco al primer campo con error; al corregir un
  campo su error se quita (teléfono y correo juntos). Éxito: «Recibimos tu solicitud.» con foco y horario de
  `BUSINESS.hours`.
- `quote-panel.tsx` acepta `form`: en `/cotiza` muestra el formulario y, debajo, el correo como alternativa (WhatsApp
  solo si `BUSINESS` trae número, D3); en la portada sigue con los pasos y un CTA «Llenar el formulario» a
  `/cotiza#formulario` más «Enviar por correo».
- `globals.css`: `:where(.theme-app) { color-scheme: light; }` — el panel claro dentro del sitio heredaba
  `color-scheme: dark` y las casillas sin marcar se pintaban rellenas (no se distinguían de las marcadas; visto en QA).

### Buzón `/solicitudes` (app, línea clara)
- `src/lib/services/quote-request.service.ts` — `onQuoteRequestsUpdate` (por estado, `createdAt desc`, 100),
  `countNewQuoteRequests` (`getCountFromServer`, para el contador del menú del Corte 13), `getQuoteRequest`,
  `onQuoteRequestUpdate`, `setQuoteRequestStatus` (transacción, `canChangeQuoteStatus`, bitácora +1, `updatedByUid`
  del actor, `logAudit`), `quotePhotoUrl`. Se importa directo: NO se agregó al barrel `src/lib/services/index.ts`.
- `page.tsx` (lista con pestañas por estado en `?estado=`, `onSnapshot` con `cancelled`, carga/error con Reintentar/
  vacío), `[id]/page.tsx` (`getDoc` primero y 404 real, `onSnapshot` después sin 404 desde el listener; contacto con
  `tel:`, WhatsApp `wa.me` y `mailto:`; vehículo, piezas, lo que dice el cliente, historial, consentimiento; acciones
  con permiso revalidado en el handler; fotos), `error.tsx` y `[id]/error.tsx` + `[id]/not-found.tsx`,
  `components/quote-photo-grid.tsx` (`<img>` sin optimizador de Next para no cachear fotos privadas),
  `components/convert-quote-dialog.tsx` (piezas a $2,000 y total; a qué pieza va cada foto, «Foto general» por
  defecto o la única pieza si hay una; toast con folio y salto al editor), `components/quote-shared.tsx`.

### Reglas e índice
- `firestore.rules` › `match /quoteRequests/{id}`: lee `isStaff()`; `create` y `delete` falsos; `update` solo staff,
  solo entre nueva/contactada/descartada, solo las llaves `status`, `statusLog`, `updatedAt`, `updatedByUid`,
  `updatedByName`, con `updatedByUid == request.auth.uid` y `appendsOwnLogEntry()`: la bitácora crece en uno, lo
  anterior queda igual y la entrada nueva es del propio usuario y del estado nuevo.
- `storage.rules`: `isStaff()` y `match /quote-requests/{requestId}/{fileName}` con `read: isStaff()`, `write: false`.
- `firestore.indexes.json`: `quoteRequests` (`status` ASC, `createdAt` DESC), en el formato compacto del archivo.
- Delta de reglas: solo agrega acceso de staff a lo nuevo; nada existente se aflojó.

## Medición en producción (solo lectura)

- `gcloud projects get-iam-policy ranoro-jm8l0` filtrado a `firebase-app-hosting-compute`: `roles/developerconnect.readTokenAccessor`,
  `roles/firebase.sdkAdminServiceAgent`, `roles/firebaseapphosting.computeRunner`. El Admin SDK de Next en App Hosting
  arranca con ADC (`initializeApp()` sin variables en `apphosting.yaml`), y `firebase.sdkAdminServiceAgent` trae los
  permisos de objetos de Storage: subir y copiar fotos no falla por permisos.

## Verificación

- **Gates (tras la retoma del verificador):** `npm run typecheck` verde · `npm run typecheck:functions` verde ·
  `npm test` **47 archivos / 760 pruebas verdes, 72 omitidas** (las de emulador sin `RANORO_EMULATOR_TESTS`) · `npm run lint` 0 errores (38 avisos, todos
  previos; los archivos del corte con 0) · `npm --prefix functions run lint` y `run build` verdes.
- **Unitarias** `tests/unit/quote-requests.test.ts` (21): validación y errores juntos (incluidos los del refine),
  consentimiento, topes, `cleanText`, nombres de campos, tipo por bytes, IP del balanceador, cuota por IP/global/día
  nuevo, estados, permisos (Técnico sin buzón), partidas y reportes de fotos, la orden pasa `serviceFormSchema`, la
  copia pública no lleva teléfono, notas, correo, `quoteRequestId` ni `vehicleId`, la orden no lleva el correo, y la
  URL de producción de las fotos pasa `projectStorageUrl` (Corte 12). Más
  `tests/unit/quote-requests-action.test.ts` (10, de la retoma: abajo).
- **Emulador** `tests/emulator/quote-requests.test.ts` (10, con `RANORO_EMULATOR_TESTS=1` y los puertos del carril):
  envío completo (doc `nueva` + fotos en Storage; la cuota no contiene la IP); trampa y envío instantáneo no guardan;
  no-imagen, sin fotos y sin consentimiento se rechazan; **límite**: 3 pasan, la 4.ª se rechaza, cambiar el prefijo de
  `X-Forwarded-For` no da cupo, otra IP pasa, y con `total = 50` nadie entra; **reglas Firestore**: anónimo y Técnico
  sin `get`/`list`, Asesor lee, nadie crea ni borra, nadie pone `convertida`, sin +1 en bitácora o firmando como otro →
  denegado, no se toca `customerName`; **Storage**: anónimo y Técnico sin `getBytes`, Asesor sí, nadie sube;
  **conversión concurrente** (dos a la vez) → una sola orden con sus partidas, `photoReports` [before defensa, before
  otra pieza, reception], fotos descargables, folio RNR, copia pública sin datos personales, solicitud `convertida`,
  idempotente y un solo `auditLogs`; más las dos de la revisión (abajo). La limpieza borra también lo que deje una prueba que falle (por prefijo de corrida; medido en la
  retoma, hallazgo 5).
- **Mutaciones** (copias en el scratchpad, restauradas con `cp` y comprobadas con `cmp`): lectura de `quoteRequests`
  con `isActiveUser` → 1 falla; sin «+1» en la bitácora → 1; fotos `read: true` → 1; sin trampa → 1; cuota con `>` → 3;
  IP = primera entrada de XFF → 3. **6/6 atrapadas** (más 3/3 de los arreglos de la revisión y 5/5 de la retoma,
  abajo).
- **QA en navegador** (Next con `npm run dev:emu` contra el emulador del carril; anónimo, Asesor y Técnico): envío vacío
  → error por campo y foco en «Nombre»; envío completo con 2 fotos (una JPEG que el navegador pasó a WebP) → «Recibimos
  tu solicitud.» y doc `nueva` con `1.webp`/`2.webp`; log del servidor `[cotiza] solicitud recibida { id, fotos: 2 }`
  sin datos personales; móvil 390 px sin desborde, casillas en claro tras el arreglo de `color-scheme`; buzón del Asesor
  con lista, detalle, fotos, «Marcar como contactada» (bitácora con su nombre) y conversión → toast «Folio RNR-00010» y
  el editor abre la cotización sin vehículo, 2 piezas $4,000, notas con color/correo/descripción (desde la retoma ya
  sin el correo), foto 1 como «antes» de
  la defensa y foto 2 en Recepción; el Técnico ve «Solo para el Asesor y el Superadministrador» en lista y detalle.
- **AA:** los pares de color del formulario (texto, pista, error, resumen sobre `destructive-soft`, borde de campo,
  foco, botón de marca) están en `CONTRAST_PAIRS` de `src/lib/design/tokens.ts` y pasan `tests/unit/design-tokens.test.ts`;
  cada campo con `<label>`, errores ligados por `aria-describedby`, foco visible, objetivos ≥ 24 px (las casillas van
  en etiquetas de 44 px).

## Revisión de seguridad independiente

Revisor `security-reviewer` (Opus) sobre el diff completo, sin ver este razonamiento. **Ningún hallazgo alto**; 2 medios
y 8 bajos, ninguno expone datos de un cliente a terceros ni escala permisos. Cada uno se verificó contra el código o la
documentación antes de actuar:

| # | Sev. | Hallazgo | Veredicto y acción |
|---|---|---|---|
| M1 | Media | Con ~17 IP cualquiera llena el tope global de 50 y bloquea el formulario el resto del día (una «foto» de 3 bytes `FF D8 FF` pasa el olfateo) | **Real, riesgo residual.** El tope global es requisito del plan (acota el buzón y el costo). La defensa de fondo es App Check con reCAPTCHA Enterprise (llave, consola y costo: decisión del dueño) → **pendiente del dueño en el runbook del Corte 20** (el alcance del Corte 15 no lo incluye; corregido en la retoma). El aviso del tope ya manda al correo, que está bajo el formulario. |
| M2 | Media | La IP depende de la forma de `X-Forwarded-For`; si la URL `*.run.app` acepta tráfico directo, la penúltima la elige el atacante | **Forma confirmada en la documentación** del balanceador de Google (`[lo del cliente,] CLIENT_IP, LOAD_BALANCER_IP`: la penúltima). **El acceso directo a `run.app` no existe** (corregido en la retoma; la primera entrega lo dio por real): aunque el ingress sea «all», la IAM del servicio está vacía (sin invocador público) y `curl -I` a la URL `*.run.app` del backend da **403 de Google Frontend**, mientras `ranoro.mx` da 200 (lo midió el verificador y se repitió en la retoma). No hay ingress que restringir. Se agregó al log de éxito `xffEntradas` (cuántas entradas, nunca las IP) para confirmar la forma con la primera solicitud real (runbook). |
| B1 | Baja | `bodySizeLimit: 6mb` vale para todas las Server Actions y el cuerpo se carga en memoria antes de autenticar (512 MiB × concurrencia 80) | **Real, no medido el frontal.** Va al Corte 14, que ya revisa `apphosting.yaml` (opciones: subida por Route Handler con `Content-Length`, o menos concurrencia). |
| B2 | Baja | La cuota se gasta aunque el guardado falle | **Arreglado:** `releaseQuoteQuota` devuelve el cupo si `createQuoteRequest` falla (mismo `now`). Además se midió (solo lectura de IAM, sin datos personales) que la cuenta de cómputo de App Hosting tiene `roles/firebase.sdkAdminServiceAgent`, que incluye los permisos de objetos de Storage: el primer uso de Admin Storage en Next no falla por permisos. |
| B3 | Baja | Si la conversión falla, se pierde el id de la orden y las copias quedan huérfanas en `service-photos/` | **Arreglado:** cada intento copia a `solicitud-<intento>-N`, borra sus copias si falla y suelta solo `claimedAt`/`byUid`, conservando `conversion.serviceId` para el reintento. Ya no suelta el apartado de otro. |
| B4 | Baja | Si otro ya convirtió, se devolvía el id propio (una orden que no existe) | **Arreglado:** devuelve `latest.serviceId` con `alreadyConverted` y borra sus copias. El paso 3 exige además que el apartado siga siendo el propio (`claimedAt`). |
| B5 | Baja | Enviar antes de hidratar mandaba nombre, teléfono y correo en la URL (GET) | **Arreglado:** `method="post"` y el botón sale deshabilitado del servidor hasta hidratar (sin botón activo no hay envío implícito). Medido con `curl`: `<button type="submit" disabled="">`. |
| B6 | Baja | Sin forma de borrar ni plazo de conservación (ARCO); no se guarda la versión del aviso | **Decisión del dueño (D17)**: plazo de conservación y borrado. Queda en notas. |
| B7 | Baja | El staff podía reescribir la bitácora o firmar la entrada nueva como otro | **Arreglado en reglas:** `appendsOwnLogEntry()` exige el prefijo intacto (`after[0:n] == before`) y la entrada nueva con `byUid == request.auth.uid` y el estado nuevo. |
| B8 | Baja | 6 fotos × 1.5 MB rebasaban los 5 MiB (y arriba de 6 MB el aviso culpaba a la conexión) | **Arreglado:** `maxPhotoBytes` baja a 850 KB (6 × 850 KB ≤ 5 MiB, con prueba unitaria); la compresión ya apuntaba muy por debajo. |

Pruebas nuevas por los arreglos: emulador 10/10 (bitácora reescrita, entrada de otro y entrada con otro estado →
denegadas; conversión con Storage que falla a la segunda copia → sin copias, apartado sin fecha y reintento con la misma
orden; cupo devuelto), unitarias 21/21 (`refundQuoteQuota`, tope por foto × 6 ≤ total). **Mutaciones de los arreglos
3/3 atrapadas:** sin el prefijo de la bitácora → 1 falla; el `catch` vuelve a borrar todo el apartado → 1; sin devolver
el cupo → 1.

## Retoma del verificador (15-dic-2026)

El verificador independiente (Opus) no encontró defectos altos ni medios; dejó ocho bajos que se cerraron en este mismo
corte:

| # | Hallazgo | Qué se hizo |
|---|---|---|
| 1 | Premisa falsa en M2: `run.app` no acepta tráfico directo | Corregida la fila M2 y quitado el pendiente «restringir el ingress» del Corte 14. Repetido el `curl -I`: `*.run.app` → 403 Google Frontend, `ranoro.mx` → 200. |
| 2 | El runbook decía «`xffEntradas` ≥ 2 confirma» | Ahora dice **exactamente 2**, medido en una solicitud sin `X-Forwarded-For` propio, con qué significa 3 y 1 y qué hacer en cada caso (runbook, abajo). |
| 3 | App Check quedó en el Corte 15, que no lo incluye | Pasa a pendiente del dueño en el runbook del Corte 20. |
| 4a | Quitar el corte por IP de la acción dejaba las 21 unitarias en verde | `tests/unit/quote-requests-action.test.ts` prueba la acción con Firestore y Storage simulados: cuota 'ip' y 'global' no guardan; con cupo guarda una vez con la penúltima IP de XFF y el mismo `now`; si el guardado falla devuelve el cupo (misma IP y `now`) y contesta genérico; trampa y envío instantáneo fingen éxito sin reservar; el 9.º intento en 10 min se corta antes de leer nada; 7 fotos no llegan a la cuota. |
| 4b | Sin prueba del tope de 6 fotos ni del de 850,000 bytes | Misma prueba, sobre `prepareQuotePhotos` real: 6 pasan y 7 no; 850,000 bytes pasa y 850,001 no; 6 × 850,000 pasan juntas. Los números van fijos (D18), no leídos de `QUOTE_LIMITS`. |
| 5 | La limpieza por prefijo del emulador usaba un rango vacío (`>= RUN` junto con `< RUN`) | **Era una mala lectura, pero se arregló igual.** El límite superior llevaba el carácter U+F8FF literal, que no se ve al leer el archivo, y por eso parecía `< RUN`. Medido en los emuladores del carril, con la primera prueba forzada a fallar antes de anotar su id: con el carácter literal (la primera entrega) quedan 0 solicitudes y 0 fotos; con un rango vacío de verdad (control `RUN_END = RUN`) quedan 1 solicitud y 2 fotos. Para que no se vuelva a leer mal, el límite ahora es `` RUN_END = `${RUN}\uf8ff` `` con escape ASCII, y con él también quedan 0 y 0. |
| 6 | La trampa `website` la podía llenar el autocompletado o un gestor de contraseñas, y entonces el cliente veía éxito y la solicitud se perdía | Nombre `cq_x7`, `id` sin significado, `autoComplete="off"`, `data-1p-ignore`, `data-lpignore`, `data-bwignore`, `data-form-type="other"`, `tabIndex={-1}`, fuera de pantalla y `aria-hidden`. |
| 7 | El correo del cliente se copiaba a `notes` de la orden, que lee cualquier usuario activo (Técnico incluido) | Fuera de `quoteOrderNotes`. La orden no tiene campo de correo (`ServiceRecord` y `Vehicle` solo tienen `ownerPhone`), así que queda en la solicitud (solo staff), a la que la orden apunta con `quoteRequestId`. La unitaria comprueba que ningún campo de la orden lo lleva. |
| 8 | El menú del Corte 13 enseña «Solicitudes» al Técnico | Anotado para el Corte 18 (pendientes); `navigation.ts` es del carril B y no se tocó. |

**Mutaciones de la retoma, 5/5 atrapadas** (copias en el scratchpad, restauradas con `cp` y comprobadas con `cmp`):
sin el corte `quota === "ip"` en la acción → 1 falla (antes de la retoma, 0); sin el tope de 6 fotos → 2; sin el tope
por foto → 1; tope por foto con `>=` → 2; sin devolver el cupo en la acción → 1.

## Decisiones tomadas (defaults técnicos reversibles)

1. Teléfono **o** correo (al menos uno), porque el sitio no publica teléfono (D3) y el aviso ya contempla ambos.
2. Entre 1 y 6 fotos (mínimo una: es «Cotiza con fotos»).
3. WebP en el navegador y JPEG de respaldo si no codifica WebP; el servidor decide el tipo por los bytes.
4. Topes: 850 KB por foto (seis caben en el total), 5 MiB en total; `bodySizeLimit` de Server Actions a 6 MB.
5. Cuota: 3 por IP y 50 en total al día (día CDMX) en `quoteRequestQuota/current`, con hash + sal diaria (sin IP
   cruda); más un limitador en memoria por instancia (8 intentos en 10 min).
6. Trampa `cq_x7` + 2.5 s mínimos de llenado, con éxito fingido. El nombre no significa nada y lleva `autoComplete="off"`
   y las marcas que ignoran los gestores de contraseñas: si el navegador la llenara, el cliente vería «enviado» y la
   solicitud se perdería.
7. La IP sale de la penúltima entrada de `X-Forwarded-For` (formato del balanceador de Google en App Hosting).
8. Tipos en `src/lib/quote-requests/shared.ts`, no en `src/types/index.ts` (archivo caliente de los cortes 7, 9, 18 y 21).
9. Estados en minúsculas en español (`nueva`…); `convertida` solo desde el servidor.
10. Cambios de estado manuales por el SDK del cliente bajo reglas estrictas (bitácora +1, firma propia).
11. Conversión en el servidor con apartado de 2 min; fotos copiadas a `service-photos/{serviceId}/` con token nuevo
    (la orden no depende de las fotos de la solicitud); por pieza → «antes», generales → Recepción.
12. La orden nace en `Cotizacion` sin vehículo (se liga en el editor); color y descripción van a notas internas. El
    correo NO: la orden no tiene campo de correo y las notas las lee también el Técnico; se queda en la solicitud
    (solo staff), enlazada por `quoteRequestId`.
13. El formulario vive solo en `/cotiza`; la portada enlaza a `/cotiza#formulario`.
14. Fotos del buzón con `<img>` (sin optimizador de Next) para no cachear fotos privadas en el servidor.
15. Permisos de la UI: ver `services:view`, cambiar estado `services:edit`, convertir `services:create`, siempre con rol
    staff; el servidor revalida `services:create`.
16. El grep-gate del sitio (`tests/unit/site-seo.test.ts`) ahora admite dos islas: menú y formulario de cotización.

## Pendientes para otros cortes

- **Corte 14 («rate limit con IP confiable», C1V-SEC-RL-01):** reemplazar el limitador en memoria por uno compartido
  y dejar la fuente de la IP en un solo helper con los saltos confiables como constante (hoy
  `clientIpFromForwardedFor` en `src/lib/quote-requests/shared.ts` toma la penúltima entrada), para que corregirla
  tras la medición del runbook sea cambiar un número. No hay ingress que restringir: `*.run.app` ya da 403.
  B1: el `bodySizeLimit` de 6 MB vale para todas las Server Actions; revisar memoria/concurrencia de `apphosting.yaml`
  o pasar la subida a un Route Handler con `Content-Length`.
- **Corte 15 (seguridad):** la suite de reglas de `quoteRequests` y `quote-requests/` ya está en
  `tests/emulator/quote-requests.test.ts`; la CSP debe permitir `blob:` en `img-src` (vistas previas del formulario) y
  `firebasestorage.googleapis.com` (buzón). `storage.rules` lee Firestore: en producción hace falta el rol
  `roles/firebaserules.firestoreServiceAgent` (C1V-STO-IAM-01).
- **Corte 18:** el Corte 13 dejó «Solicitudes» en `src/lib/navigation.ts` (línea 65 en `main`) con
  `permissions: ['services:view']`, y `NavItem` no filtra por rol: el Técnico la ve y, al entrar, lee «Solo para el
  Asesor y el Superadministrador». Hay que filtrarla por rol: un campo de rol en `NavItem` evaluado en `canSeeNavItem`,
  o la misma regla de `quoteInboxAbilities` (`src/lib/quote-requests/permissions.ts`). `navigation.ts` es archivo
  caliente del carril B: coordinarlo. Si se quiere contador, `countNewQuoteRequests()` de
  `src/lib/services/quote-request.service.ts`. Además, si se consolida, mover `QuoteRequest` a `src/types/index.ts` y
  agregar el servicio al barrel.
- **Previo, no de este corte:** aviso de Next en el editor «Image … has "fill" and parent element with invalid
  "position"» en las fotos por pieza de la pestaña «Carrocería y pintura» (Corte 9).

## Runbook del Corte 20 y tareas del dueño

- El ship sube juntos `firestore.rules`, `storage.rules`, `firestore.indexes.json` (índice nuevo de `quoteRequests`) y
  el front; sin el índice, la lista del buzón falla hasta que se construya. `storage.rules` lee Firestore: el agente de
  reglas necesita `roles/firebaserules.firestoreServiceAgent` (C1V-STO-IAM-01) o el staff no verá las fotos.
- Tras el ship: mandar una solicitud real desde `/cotiza` con un navegador normal (sin `X-Forwarded-For` propio: nada
  de `curl -H`, extensiones ni proxy que lo agreguen) y revisar en el log `[cotiza] solicitud recibida` el valor de
  `xffEntradas`. Con un encabezado propio no se distinguen los casos, porque el atacante también puede agregar
  entradas. Después abrirla en `/solicitudes` como Asesor.
  - **Exactamente 2** (`IP_CLIENTE, IP_BALANCEADOR`): la penúltima es el cliente. Correcto, no hay nada que hacer.
  - **3:** hay un salto más detrás del balanceador, así que la penúltima es una IP fija de Google y **todos los clientes
    comparten cupo**: desde la 4.ª solicitud del día nadie entra, y el limitador en memoria se vuelve uno solo para
    todos (8 intentos en 10 min). Es urgente: tomar la antepenúltima (dos saltos confiables) en
    `clientIpFromForwardedFor`, ajustar su unitaria y shipear el arreglo. Mientras tanto el formulario admite 3
    solicitudes al día por cada IP de Google que aparezca ahí: en la práctica, casi ninguna.
  - **1:** el frontal solo escribe `IP_CLIENTE` y no agrega la suya. Si un atacante manda su propio
    `X-Forwarded-For: X`, llega `X, IP_CLIENTE` y **la penúltima la escribe él**: cambia de cupo en cada envío y solo
    lo frena el tope global de 50. Hay que tomar la última entrada (un salto confiable), ajustar la unitaria y shipear.
  - Cualquier otro número: no tocar el código a ciegas; revisar la documentación vigente del balanceador de App Hosting.
- **Pendiente del dueño — App Check (M1):** con unas 17 IP cualquiera llena el tope global de 50 y deja el formulario
  sin cupo el resto del día. La defensa de fondo es App Check con reCAPTCHA Enterprise en `submitQuoteRequest`, antes de
  la cuota. Requiere crear la llave en la consola y tiene costo por verificación: lo decide el dueño. Ningún corte del
  plan lo incluye.
- Decisiones del dueño que este corte no tomó (no bloquean): cuánto tiempo se guardan las solicitudes descartadas y sus
  fotos (derechos ARCO / aviso de privacidad, D17) y si quiere aviso por correo de solicitudes nuevas (hoy solo el
  buzón). El seed del emulador no trae solicitudes de ejemplo: se crean desde `/cotiza`.

## Para AGENTS.md

- **«Cotiza con fotos» (acta 011):** la solicitud pública entra solo por `submitQuoteRequest`
  (`src/app/(site)/cotiza/actions.ts`, Admin SDK) a `quoteRequests` + Storage `quote-requests/{id}/`; reglas: staff lee,
  nadie crea ni borra desde el cliente, cambios a mano solo entre `nueva`/`contactada`/`descartada` con bitácora +1, y
  `convertida` solo la pone `convertQuoteRequest` (`src/lib/server/quote-requests.ts`). Contrato y topes en
  `src/lib/quote-requests/shared.ts`; la cuota diaria vive en `quoteRequestQuota/current` (hash con sal del día, nunca
  la IP). Sin datos personales en logs.
- **Buzón `/solicitudes`:** solo staff (Superadministrador y Asesor) aunque el Técnico tenga `services:view`; permisos en
  `quoteInboxAbilities` (`src/lib/quote-requests/permissions.ts`).
- **Datos del cliente de «Cotiza con fotos»:** el correo se queda en la solicitud y nunca va a `notes` ni a otro campo
  libre de la orden, que lee también el Técnico. La trampa del formulario lleva nombre sin significado (`cq_x7`), nunca
  `website`, `url` ni `company`.

## Estado del ship

- **Commit:** ninguno (lo hace el coordinador). Archivos del corte: ver el reporte del carril.
- **Gates (tras la retoma):** typecheck raíz y functions verdes; `npm test` 47 archivos / 760 pruebas (72 omitidas);
  lint 0 errores (38 avisos previos); functions lint y build verdes; emulador 10/10 en los emuladores del carril (con
  `emu:seed`), sin restos tras la limpieza (medido con una prueba forzada a fallar); mutaciones 9/9 más 5/5 de la retoma. `tests/unit/service-listeners.test.ts`
  (previo, no de este corte) falló dos veces por su tope de 5 s con la máquina cargada y los emuladores encendidos;
  pasa sola y en la suite completa con los emuladores apagados.
- **PENDIENTE ship** (Corte 20). Reglas, índice y front van en el mismo ship.
