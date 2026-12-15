# 002 · FUENTE ÚNICA DEL NEGOCIO (DURANGO), FLAGS Y CATÁLOGO DE CARROCERÍA (15-dic-2026, mañana)

**Estado:** construido y verde en el carril C (`plan/2026-12-15-durango-carroceria/C`). **PENDIENTE commit**: lo hace
el coordinador, por rutas explícitas. **PENDIENTE ship** (runbook del Corte 20). **Producción sin sembrar**: el
`scripts/seed-workshop-config.ts` lo corre el dueño. No toca dinero ni reglas.

## Lo que pidió el dueño

Corte 2 de 19 del plan `docs/planes/2026-12-15-durango-carroceria.md`, en modo carril C, sin supervisión y con
ultracode autorizado: «Fuente única del negocio (Durango), flags y catálogo de carrocería». Del plan:

- `src/lib/constants/business.ts` con BUSINESS (D2–D6, D9) y PROMO ($2,000 con IVA incluido y las condiciones de D7).
- `toWaMe()` que devuelve null si no hay número, y un único `normalizePhone`.
- `src/lib/bodywork.ts` con piezas, tratamientos, las etapas de D27 y el mapa de subestados viejos.
- `src/lib/workshop/` con `getWorkshopConfig()` en servidor y `useWorkshopConfig()` en cliente, con BUSINESS de respaldo. Flags `features.mecanica`, `features.facturacion` y `serviceLine`.
- `defaultTicketSettings` derivado de BUSINESS.
- Opciones › Taller y Ticket con un solo modelo de guardado.
- Lectores de `workshopTicketInfo` (ticket, POS, ServiceSheetContent y /s/[id]) sin localStorage.
- wa.me por `toWaMe`.
- Contacto con datos personales a `settings/workshopContact`.
- `scripts/seed-workshop-config.ts` en simulacro; lo aplica el dueño.

Fuera del corte: el sitio público nuevo (Corte 8), la facturación (Corte 14) y los tipos de orden (Corte 9).

**Hallazgos que cubre:**
- PIVOT-01, 02, 14, 15, 16 y 40.
- WEB-44 y WEB-22, del lado de la app.
- SRV-35 y la infraestructura de SRV-40.
- POS-V02.
- CAT-10, 11, 12, 13, 29, 30 y V02.
- SHARED-V04 y SHARED-32.

**Criterios de aceptación:**
- El grep `4491425323|Convencion de 1914|20267|Aguascalientes` en `src/` da 0, salvo lo que retiran los cortes 7 y 8.
- `toWaMe` tiene test.
- Un campo null no se pinta.
- El ticket de 80 mm no cambia de layout.
- El seed corre en simulacro.

## Hallazgos V reproducidos antes de arreglar (por lectura de código, contra HEAD `d049ff8b9`)

- **POS-V02 / SHARED-V04:** el ticket, la hoja de servicio, el portal y el POS armaban la identidad con `localStorage.getItem('workshopTicketInfo')` sobre `defaultTicketSettings` de Aguascalientes. Ese localStorage solo existe en el navegador del admin que guardó Opciones › Ticket. Cualquier otro equipo, y el cliente en `/s/[id]`, veía Aguascalientes y `4491425323`.
- **CAT-V02:** Opciones › Mi Taller capturaba `googleMapsUrl` en `workshopConfig/main`, pero `ServiceSheetContent` usaba un enlace `share.google` fijo. Nadie leía `workshopConfig`.

## Lo construido

### 1. `src/lib/constants/business.ts` — datos fijos del negocio

No tiene imports, porque también lo cargan scripts con Node. Contiene:

- **`BUSINESS`:** domicilio de Durango, `phone: null` y `whatsapp: null` (D5: aún sin teléfono), correo, horario L-S de 12:00 a 20:00 (también en formato schema.org), redes `ranoromx` y garantía de 6 meses.
- **`PROMO`:** $2,000 por pieza con IVA incluido, máximo 7 días hábiles, `endsAt: null` y las condiciones de D7.
- **Funciones:**
  - `businessAddressLines()`, `formatBusinessAddress()` y `mapsSearchUrl()`.
  - `normalizePhone()`. Sin `+`/`00` solo acepta un número de México: 10 dígitos, o con 52, 521, 1, 01 o 044/045 delante; cualquier otro largo es un error de captura y devuelve null. Con `+`/`00` respeta la lada internacional.
  - `formatPhoneDisplay()`.
  - `toWaMe(phone, text?)`: devuelve null sin número.
  - `waShareUrl(text)`.

### 2. `src/lib/bodywork.ts` — catálogo de carrocería

- `ServiceLine` (`bodywork | mechanical`).
- `BODY_PANELS`: 19 piezas con id en inglés, etiqueta y zona.
- `TREATMENTS`: solo `repair_paint` es elegible para la promo; reemplazo, pintura especial y estructural, no.
- `BODYWORK_STAGES`: las 10 etapas de D27.
- `LEGACY_SUBSTATUS_TO_STAGE` y `legacyStageFor()`. El mapa cubre los subestados de la unión de tipos y también los que de verdad guarda el selector de la orden (`SUB_STATUS_OPTIONS`): En Diagnóstico, Esperando Refacciones, En Reparación, Pruebas Finales, Lavado, Listo para Entrega y Sin sub-estado.
- Ayudantes de progreso.

### 3. `src/lib/workshop/` — configuración editable

- **`config.ts`:** modelo puro.
  - Un solo documento `workshopConfig/main` con el perfil público, el formato del ticket, `features` y `serviceLine`.
  - Constantes y tipos: `WORKSHOP_DEFAULTS` (derivado de BUSINESS; flags apagados; `serviceLine: 'bodywork'`), `PROFILE_FIELDS`, `TICKET_FIELDS` y `TICKET_LAYOUT_LIMITS`.
  - `mergeWorkshopConfig()`: un campo ausente o de tipo inválido toma el default; un opcional en null o vacío queda null; un obligatorio nunca queda vacío; los números se mantienen en rango; los `contactPerson*` nunca se exponen.
  - `toTicketSettings()`: deja de compilar si a `TICKET_FIELDS` le falta un campo.
  - `workshopMapsUrl()`: usa la URL capturada o, si no hay, una búsqueda por domicilio.
- **`client.ts`:** store de módulo con una lectura por sesión y caché de 5 min.
  - `loadWorkshopConfig()` es para mostrar: nunca rechaza.
  - `fetchWorkshopConfig()` es para editar: lee sin caché, rechaza si falla y, si hay lecturas encimadas, solo la última actualiza el estado.
  - Escrituras:
    - `saveWorkshopProfile()`: perfil y flags. Si `settings/workshopContact` aún no existe, primero muda ahí el contacto viejo; después borra los `contactPerson*` del documento público con `deleteField()`.
    - `saveTicketLayout()`.
    - `saveWorkshopContact()`, que escribe en `settings/workshopContact`.
  - En el documento público solo se escribe `updatedAt`; borra `updatedByUid` y `updatedByName`, porque quién guardó queda en `auditLogs`.
  - Las tres escrituras dejan `auditLogs`. El del perfil nombra los campos que cambiaron y los flags (antes → después), nunca los valores.
  - `getWorkshopContact()` muestra el contacto viejo mientras `settings/workshopContact` no exista.
- **`use-workshop-config.ts`:** `useWorkshopConfig()` con `useSyncExternalStore`. El snapshot del servidor son los defaults, así que la hidratación no se desajusta.
- **`server.ts`** (`server-only`): `getWorkshopConfig()` con Admin SDK y caché de 60 s. Si falla, devuelve los defaults con los flags apagados y no guarda el error en caché. Aún no tiene consumidores: lo usarán los cortes 8 y 14.
- **`public-url.ts`:** `publicServiceUrl()` usa `https://ranoro.mx`, salvo en modo emulador, donde usa el origen local.
- **`forms.ts`:**
  - Esquemas zod de Mi Taller: teléfonos validados con `normalizePhone`, URLs http(s) y correo.
  - Esquemas zod de Ticket: `z.coerce` con los límites.
  - Conversión de formulario a modelo con `''` → null (CAT-11).

### 4. Consumidores migrados

| Archivo | Cambio |
|---|---|
| `src/lib/constants/app.ts` | `defaultTicketSettings = toTicketSettings(WORKSHOP_DEFAULTS)`; el tipo `TicketSettings` se mudó a `workshop/config.ts` |
| `ticket/components/TicketContent.tsx` | Config de `useWorkshopConfig()` + vista previa encima; calle, «Tel:» y pies solo si tienen valor; `IVA_RATE` de `money.ts` |
| `ticket/components/TicketPreviewModal.tsx` | Sin helpers de teléfono duplicados (SRV-40), sin localStorage, sin la prop `workshopInfo`; enlace público con `publicServiceUrl` |
| `ticket/components/WhatsAppSendModal.tsx` | `toWaMe` (wa.me, ya no api.whatsapp.com) (PIVOT-40); props opcionales `stageLabel` y `promisedDateLabel` para el Corte 9 |
| `(public)/s/[id]/page.tsx` | Sin estado `workshopInfo` ni localStorage |
| `components/shared/ServiceSheetContent.tsx` | Identidad de `useWorkshopConfig()`; botones de WhatsApp solo con `whatsapp`; Maps con `workshopMapsUrl` (CAT-V02); redes desde la config (se omiten si son null); «nuestros mecánicos» → «nuestro equipo»; imports muertos fuera (SHARED-32) |
| `punto-de-venta/components/sales-tab.tsx`, `nueva-venta/page.tsx` | Sin localStorage; compartir con `waShareUrl` |
| `servicios/components/cards/vehicle-info-card.tsx`, `vehiculos/[id]/page.tsx` | WhatsApp al dueño del vehículo con `toWaMe(ownerPhone)`; el botón se oculta si no hay número válido |
| `components/shared/documents-tab.tsx` | El contrato de personal usa `BUSINESS.address`; los contratos de flotilla quedan para el Corte 7 |
| `lib/utils.ts` | `optimizeImage(…, outputType)`: el logo se sube como PNG y ya no se vuelve negro (CAT-13) |
| `opciones/components/config-taller-content.tsx` (+ `info-general-card`, `contacto-adicional-card`, `funciones-card` nueva) | Un solo modelo: hidrata una vez con `fetchWorkshopConfig()` (sin caché), guardado explícito, aviso «Guardado incompleto» si el perfil se guarda y el contacto no, solo el Superadministrador guarda (UI con `fieldset disabled` y handler), el contacto va a `settings/workshopContact` solo si cambió, interruptores de Mecánica y Facturación |
| `opciones/components/config-ticket-content.tsx` (+ `header-logo-card`, `informacion-negocio-card`) | Formato del ticket en `workshopConfig/main`, hidratado con lectura fresca, sin autoguardado (CAT-30); identidad de solo lectura (sale de Mi Taller); imprimir con `useReactToPrint` y `@page 80mm` (CAT-29); slider y líneas con `TICKET_LAYOUT_LIMITS` |
| `scripts/dev/seed-emulador.ts` | Siembra `workshopConfig/main` desde `WORKSHOP_DEFAULTS` y `settings/workshopContact` sintético |

### 5. `scripts/seed-workshop-config.ts` — siembra de producción (la corre el dueño)

- **Modos:** simulacro por defecto, `--aplicar` y `--revertir <respaldo> [--aplicar]`. Los argumentos desconocidos abortan.
- **Proyecto:** el de `.firebaserc`. Si la llave `FIREBASE_SERVICE_ACCOUNT_KEY` es de otro proyecto, aborta. En emulador exige `demo-*`.
- **Qué cambia:**
  - **En la primera corrida** reescribe domicilio, teléfono, WhatsApp, correo, Maps y redes con los defaults de Durango.
    - Respeta un teléfono o WhatsApp ya capturado que no sea de lada 449.
    - Deja la marca `durangoSeedAt`. Las corridas siguientes solo llenan lo que falte, para no pisar lo que el dueño capture en Mi Taller.
  - Nombre y logo solo si faltan.
  - `features.*` y `serviceLine` solo si faltan.
  - Saca los `contactPerson*` del documento público. Con `--aplicar` los pasa a `settings/workshopContact` sin pisar lo existente; en simulacro no lee `settings/*`.
- **Respaldo:** JSON en `informes/`, también en simulacro. El informe se escribe en JSON.
- **Consola:** no imprime valores de contacto.
- **Autor:** `claudio` / «Cambios de Claudio», con `auditLogs`.
- **Verificación:** después de escribir comprueba que no queden pendientes.
- `.gitignore` ignora `/informes/`.

### 6. `@source not "../../docs"` en `src/app/globals.css`

`next dev` daba 500 en todas las rutas con «Parsing CSS source code failed».

- **Causa:** Tailwind 4 escanea `docs/`. El registro de hallazgos (commit `d049ff8b9`) cita `print-format-receipt` y `print-format-letter`, así que Tailwind generaba esas utilidades, que tienen un `@page` anidado inválido.
- **Alcance:** afecta a todos los carriles y probablemente a `next build`.
- **Arreglo:** en `globals.css` (archivo del carril C), excluir `docs/`.
- **Verificado:** `/s/emu-svc-entregado`, `/login` y `/opciones` responden 200.

## Medido (criterios de aceptación)

**1. Grep del criterio:**

```
$ command grep -rlE "4491425323|Convencion de 1914|20267|Aguascalientes" src | …conteo por archivo
src/app/(app)/flotilla/components/receipt/payment-receipt.tsx: 1   ← Corte 7 (flotilla)
src/app/(public)/landing/ContactModal.tsx: 3                        ← Corte 8 (sitio público)
src/app/(public)/landing/FinalCta.tsx: 1                            ← Corte 8
src/app/(public)/landing/Footer.tsx: 3                              ← Corte 8
src/app/(public)/landing/HeroSection.tsx: 3                         ← Corte 8
src/app/(public)/landing/LocationSection.tsx: 6                     ← Corte 8
src/app/(public)/landing/PromotionsSection.tsx: 1                   ← Corte 8
src/app/api/contracts/lease/route.ts: 1                             ← Corte 7 (contratos de flotilla)
src/app/layout.tsx: 11                                              ← Corte 8 (metadata y JSON-LD)
src/app/manifest.ts: 2                                              ← Corte 8
src/app/not-found.tsx: 1                                            ← Corte 8
src/components/shared/documents-tab.tsx: 2                          ← Corte 7 (contratos de flotilla)
src/lib/contracts/lease-text-es.ts: 1                               ← Corte 7
src/lib/contracts/types.ts: 1                                       ← Corte 7
```

Todo lo que queda es copy público (Corte 8) o flotilla (Corte 7). `public/llms.txt` (WEB-22) también es del Corte 8.

**2. Otros greps:**
- `workshopTicketInfo` en `src/`: solo `flotilla/components/receipt/payment-receipt.tsx:66` y `receipt-modal.tsx:46` (Corte 7).
- `wa.me` o `api.whatsapp.com` fuera de `business.ts`: solo `(public)/landing/*` y `not-found.tsx` (Corte 8).
- `normalizePhone`: una sola definición (`business.ts:76`).
- `share.google` y «mecánicos» en la hoja: 0.

**3. Tests:** 5 archivos nuevos con 59 tests (`business`, `workshop-config`, `bodywork`, `workshop-server` y `workshop-client`).
- `toWaMe`: nulo, con lada, con espacios, con `+`.
- `normalizePhone`: rechaza errores de captura de 11 dígitos.
- Merge con null o vacío.
- Límites del ticket.
- Fallback del servidor sin caché de error.
- Mapa de subestados reales.
- Cliente:
  - mudanza del contacto antes del `deleteField`;
  - el documento público queda sin `updatedBy*`;
  - la auditoría no trae valores;
  - `fetchWorkshopConfig` rechaza y `loadWorkshopConfig` no.
- Mutación: quitar la mudanza del contacto o volver a escribir `updatedBy*` en el documento público rompe un test cada una.
- Suite completa: 11 archivos y 75 tests.

**4. Ticket de 80 mm** (skill print-layout-verify). Copias en el scratchpad: «antes» = HEAD en el puerto 3100 y «después» = árbol en el 3101. Ruta efímera `ztest/ticket` (solo en las copias), medida con `print-measure.mjs --selector '[data-format="receipt"]' --page-in 3.15x8`:

| Caso | Antes | Después |
|---|---|---|
| Mismo contenido (los defaults viejos pasados como vista previa) | 4.67 × 3.15 in | 4.67 × 3.15 in |
| Defaults de cada versión | 4.67 × 3.15 in (Aguascalientes) | 4.54 × 3.15 in (Durango, sin la línea «Tel:» porque `phone` es null) |

- Con `pdftotext -bbox` y el mismo contenido, las 76 palabras quedan en la misma `x`. La `y` se desplaza 18 pt parejo por el botón de prueba de la copia «después», y lo único distinto es la hora de «Impreso el».
- Con `--click` en el botón de `useReactToPrint` (mismo `pageStyle` que Opciones › Ticket), se llamó a `print()` y el iframe midió 4.54 × 3.15 in.

**5. Seed en el emulador del carril** (`demo-ranoro-c1`).

Segunda ronda, ya con la marca de primera corrida. Documento viejo con `phone` 4491425323, `whatsapp` «618 999 0000» y contacto:
- El simulacro listó 14 cambios: `phone` → null y `durangoSeedAt`, y el WhatsApp de 618 se respetó.
- `--aplicar` dejó 17 campos y 0 pendientes.
- La segunda corrida dijo «Nada que cambiar».
- Después el dueño captura `phone` y `email` y se borra `instagramUrl`. El seed solo llenó `instagramUrl` y respetó el teléfono y el correo.
- `--revertir` del respaldo de `--aplicar` dejó los 8 campos originales y borró `settings/workshopContact` (404).

Primera ronda, sobre un documento viejo sintético con Aguascalientes y contacto:
- El simulacro listó 15 cambios.
- `--aplicar` escribió 16 campos, dejó 0 pendientes y movió el contacto a `settings/workshopContact` con auditoría. Conservó nombre y logo, dejó los flags en `{false,false}` y el autor quedó como «Cambios de Claudio».
- La segunda corrida dijo «Nada que cambiar».
- `--revertir` restauró el documento de 8 campos y borró `settings/workshopContact`.
- Con proyecto real y emulador, aborta.
- Los informes de prueba se borraron.

**6. Simulacro contra producción:** **denegado por el clasificador del modo auto** («Unauthorized Access»). No se rodeó: no se leyó el mismo documento por otra herramienta. Lo corre el dueño.

**7. QA en navegador real** (agente Opus, Chrome contra el emulador del carril; los 10 puntos pasan):
- `/s/emu-svc-entregado` en anónimo:
  - Con `whatsapp` null, no hay botones de WhatsApp.
  - Maps lleva a `google.com/maps/search/?api=1&query=Catalino%20Herrera%20205…`, y Facebook e Instagram a `ranoromx`.
  - El ticket muestra el domicilio de Durango, sin «Tel».
  - Un `workshopTicketInfo` falso en localStorage no aparece en la hoja ni en el ticket.
- Mi Taller:
  - Con WhatsApp «618 123 4567» e Instagram vacío, REST guarda `whatsapp` e `instagramUrl: null`, sin `contactPerson*`, y el portal muestra `https://wa.me/526181234567` sin enlace a Instagram.
  - «618 12» muestra un error de validación y no guarda.
  - Encender Facturación deja `features.facturacion: true` y un auditLog «Facturación: apagada → encendida».
- Ticket:
  - Al vaciar la línea de contacto queda `footerLine2: null`.
  - Al subir el encabezado a 11 la vista previa cambia en vivo.
  - «Imprimir» llega a `print()` sin errores.
- POS: el ticket muestra Durango.
- TicketPreviewModal: el enlace público es `http://localhost:3001/s/…` (modo emulador) y el envío va por `wa.me/52…`.
- `/vehiculos/emu-veh-1`: «Chat» abre `wa.me/524490000000`.
- Consola sin errores.
- El asesor no entra a `/opciones`: no tiene permiso, y en el código el guardado también está cerrado.

## Verificador independiente (Opus)

Revisor de solo lectura contra los criterios de aceptación y el diff. Corrió `tsc`, los 4 tests nuevos, `node --check` y eslint, todo en verde.

**Criterios de aceptación:**
- El grep, el test de `toWaMe` y el simulacro del seed cumplen.
- «null no se pinta» cumple por lectura.
- El ticket de 80 mm no es verificable por lectura (se midió aparte).

**Hallazgos y qué se hizo con cada uno:**

| # | Hallazgo | Qué se hizo |
|---|---|---|
| 1 | Guardar Mi Taller antes del seed borraba el contacto de `main` sin migrarlo: `getWorkshopContact` no leía el viejo | **Arreglado.** `saveWorkshopProfile` lo muda a settings antes del `deleteField`, y `getWorkshopContact` muestra el viejo. Hay test, mutación y navegador: con un documento viejo, guardar el nombre dejó settings con el contacto y `main` sin `contactPerson*`. |
| 1b | Mientras no corra el seed, `main` (lectura pública por reglas) puede traer `contactPerson*`, y ahora el portal lo lee | Ya era legible por cualquiera con la regla actual. Se cierra al correr el seed: el runbook pide correrlo justo después del ship. |
| 2 | `updatedByUid` y `updatedByName` del Superadmin quedaban en el documento público | **Arreglado.** Solo se escribe `updatedAt` y se borran esos dos campos; quién guardó queda en `auditLogs`. El seed sigue escribiendo `claudio` / «Cambios de Claudio» según la convención; no es dato personal. |
| 3 | El seed reescribía siempre teléfono, WhatsApp y domicilio (pisaba lo capturado) | **Arreglado** con la marca `durangoSeedAt` y la protección de teléfonos que no son de lada 449. Medido en el emulador (§5). |
| 4 | `LEGACY_SUBSTATUS_TO_STAGE` no cubría los subestados que guarda el selector (`Listo para Entrega` → reception) | **Arreglado**, con los 7 valores reales y sin leer el prototipo. Hay test. |
| 5 | `normalizePhone` aceptaba 11–15 dígitos sin `+`: `61812345678` daba un número de Australia | **Arreglado.** Sin `+` solo acepta formatos de México. Hay tests. |
| 6 | El toast decía «No se guardó ningún cambio» aunque el perfil sí se guardó | **Arreglado** con el aviso «Guardado incompleto». |
| 7 | La caché de 5 min y una lectura en vuelo podían hidratar Opciones con datos viejos y regresar el formulario tras guardar | **Arreglado.** Opciones hidrata con `fetchWorkshopConfig()`, solo la última lectura escribe el estado y `refreshAfterSave` relee o, si falla, deja lo escrito. |
| 8 | El formato del ticket en localStorage del navegador del admin no se migra | Se acepta (decisión 14): los defaults son iguales a los viejos. **Runbook:** revisar Opciones › Ticket después del ship. |
| 9a | Props `stageLabel` y `promisedDateLabel` de `WhatsAppSendModal` sin uso, como adelanto | **Se quedan.** PIVOT-40 está asignado a este corte y pide «plantillas de carrocería (aviso de etapa, fecha compromiso) usando toWaMe»; los datos llegan en el Corte 9. |
| 9b | `vehicle-info-card` deja `chatMetaLink` | Lo pide la nota del verificador de PIVOT-40, que es de este corte. |
| 9c | `@source not` en `globals.css` | Es necesario para probar en `next dev`. El archivo es del carril C. |
| — | Huecos de test (`client.ts`, subestados reales) | Cubiertos con `tests/unit/workshop-client.test.ts` y los casos nuevos de `bodywork.test.ts`. |

**Del QA:**
- Dos observaciones menores, ya atendidas:
  - el slider del logo (40–250) no coincidía con `TICKET_LAYOUT_LIMITS`;
  - la auditoría del perfil solo nombraba los flags.
- Revisado en el navegador después de los arreglos:
  - Mi Taller muestra el contacto viejo y guarda.
  - El ticket hidrata con datos frescos y el slider va de 20 a 300.
  - Guardar el ticket no deja `updatedBy*` en el documento.
  - La consola no tiene errores.

## Decisiones tomadas en el corte (técnicas y reversibles)

1. **Documento:** uno solo, `workshopConfig/main`, con el perfil, el ticket y los flags. null significa «sin dato»; un campo ausente toma el default.
2. **Flags:** apagados por defecto y ante cualquier error de lectura. Es seguro para D13 y D16: la mecánica y la facturación no se encienden solas.
3. **Seed:**
   - En la primera corrida reescribe domicilio y contacto, porque son del domicilio viejo; respeta los teléfonos capturados que no sean de lada 449.
   - Marca `durangoSeedAt`; después solo llena lo que falte.
   - Llena nombre y logo si faltan.
   - Fija flags y `serviceLine` solo si faltan.
4. **Contacto interno:** va a `settings/workshopContact`, que la regla actual permite sin tocar `firestore.rules`. Es mejor que antes, cuando era de lectura pública; restringirlo más es del Corte 15.
5. **WhatsApp del taller:** sale solo de `whatsapp`, sin caer a `phone`. Hoy no hay número (D5), así que no se muestran botones.
6. **Maps:** sin URL capturada, el enlace es una búsqueda por domicilio.
7. **Enlace público:** `publicServiceUrl` usa `https://ranoro.mx`, salvo en el emulador.
8. **Scripts con Node:** `allowImportingTsExtensions` en `tsconfig.json`, para que los scripts importen `.ts` con extensión.
9. **`ServiceLine`:** vive en `bodywork.ts`; el Corte 9 lo importa en `src/types/index.ts`.
10. **Tratamientos:** «Reparación y pintura» (golpe o rayón) es el único elegible para la promo, y hay una pieza «Otra pieza».
11. **Subestados viejos:** Ingresado → recepción; En Espera de Refacciones → desarmado; Reparando → enderezado; Completado y Entregado → entrega.
12. **Logo:** solo se sube en Mi Taller, como PNG.
13. **Permisos:** en Opciones solo el Superadministrador guarda, en la UI y en el handler.
14. **Formato del ticket guardado:** no se importa el que tenía el localStorage del navegador del admin. Los defaults nuevos son iguales a los viejos.
15. **Copy público:** landing, layout, manifest y not-found quedan para el Corte 8.
16. **Tailwind:** `@source not "../../docs"`.
17. **Autor en el documento público:** quién guardó no va en `workshopConfig/main`, solo en `auditLogs`.
18. **Teléfonos:** sin `+`, `normalizePhone` solo acepta formatos de México.

## Para AGENTS.md (lo aplica el Corte 20)

- **Datos del taller:**
  - Lo fijo va en `src/lib/constants/business.ts` (sin imports).
  - Lo editable y los flags van en `workshopConfig/main`. En cliente se leen con `useWorkshopConfig()` y en servidor con `getWorkshopConfig()` (`src/lib/workshop/`).
  - Nunca escribas domicilio, teléfono ni wa.me sueltos: usa `toWaMe()`, que es null sin número, y oculta el botón.
- **Contacto interno:** va en `settings/workshopContact`. El documento `workshopConfig/main` es de lectura pública: nunca guardes datos personales ahí.
- **Scripts Node** (`node scripts/x.ts`): importan `.ts` con extensión (`allowImportingTsExtensions`). Sus informes van a `informes/`, que está ignorado.
- **Siembra de producción:** `node --env-file=.env.local scripts/seed-workshop-config.ts` en simulacro y luego `--aplicar`, con reversa `--revertir informes/<respaldo>.json --aplicar`.
  - La corre el dueño justo después del ship del código.
  - Marca `durangoSeedAt`: volver a correrla solo llena lo que falte.
  - Después del ship, revisar Opciones › Ticket: el formato que vivía en el localStorage del admin no se migra.
- **Tailwind 4:** genera CSS a partir de cualquier texto con forma de clase en los archivos que escanea. `docs/` queda fuera con `@source not "../../docs"` en `globals.css`; no lo quites, o el registro de hallazgos vuelve a romper el CSS.

## Lo que los cortes siguientes deben saber

- **Corte 7:**
  - Los recibos de flotilla (`payment-receipt.tsx`, `receipt-modal.tsx`) todavía leen `workshopTicketInfo` y Aguascalientes.
  - Los contratos de flotilla (`documents-tab.tsx:55,96`, `lib/contracts/*`, `api/contracts/lease`) también.
  - `vehicle-info-card` ya no usa `chatMetaLink`.
- **Corte 8:**
  - Landing, `layout.tsx` (título «Taller en Aguascalientes» y JSON-LD con `+524491425323`), `manifest.ts`, `not-found.tsx` (`wa.me/524491425323`) y `public/llms.txt`.
  - Usar `BUSINESS`, `PROMO`, `toWaMe` y `getWorkshopConfig()`.
- **Corte 9:**
  - Importar `ServiceLine` en los tipos.
  - Usar `BODY_PANELS`, `TREATMENTS`, `BODYWORK_STAGES` y `legacyStageFor`.
  - Pasar `stageLabel` y `promisedDateLabel` a `WhatsAppSendModal`.
- **Corte 12:**
  - `buildPublicData` (`service.service.ts:138`) aún copia `workshopInfo`; el portal ya lee `useWorkshopConfig`.
  - Garantía en `BUSINESS.warranty`.
  - `capitalizeWords` (`utils.ts`, regex `\b\w`) escribe «SintéTico»; es previo.
  - El servicio Entregado del seed muestra «Autorización Pendiente»: le faltan firmas.
- **Corte 14:** el flag de facturación se lee con `getWorkshopConfig()` en servidor y `useWorkshopConfig()` en cliente.
- **Corte 15:** `settings/workshopContact` lo lee cualquier usuario activo y lo escribe el staff. Agregarlo a la exclusión de `firestore.rules`, junto a `billing` y `whatsapp-agent`, para que solo el Superadministrador lo lea y escriba.
- **Cortes 5 y 18:** las utilidades `print-format-letter` y `print-format-receipt` de `globals.css` tienen un `@page` anidado inválido y nadie las usa. Hay que borrarlas.
- **Otros carriles:** el 500 de `next dev` por el escaneo de `docs/`, que el Corte 3 anotó para el Corte 5, ya lo arregla el `@source not` de este corte cuando se integre.

## Estado del ship

- **Commit:** ninguno en la sesión; lo hace el coordinador.
- **Gates** (15-dic, en el worktree del carril C):
  - `npm run typecheck`: verde.
  - `npm run typecheck:functions`: verde.
  - `npm test`: 11 archivos y 75 tests.
  - `npm run lint`: 0 errores y 247 warnings. No hay warnings nuevos por archivo frente a HEAD: config-taller-content bajó de 6 a 0, ServiceSheetContent de 11 a 2 y TicketPreviewModal de 5 a 4.
  - `npm --prefix functions run lint`: verde.
  - `npm --prefix functions run build`: verde.
- **Ship:** **PENDIENTE**.
- **Orden:**
  1. Ship del código. App Hosting sirve los defaults de Durango aunque el documento siga viejo; ahí `mergeWorkshopConfig` tapa los campos ausentes, pero no los valores de Aguascalientes que ya existan.
  2. El dueño corre el seed en simulacro, lo revisa y lo corre con `--aplicar`.
  3. Hasta el paso 2, el portal y el ticket muestran lo que `workshopConfig/main` tenga en producción.
