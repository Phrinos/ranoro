# 016 · REDISEÑO DE LAS PANTALLAS DE ÓRDENES Y DEL PORTAL (15-dic-2026)

**Estado:** construido y verde en el carril A (`plan/2026-12-15-durango-carroceria/A`). **PENDIENTE commit** (lo hace el
coordinador) y **PENDIENTE ship** (runbook del Corte 20). Solo presentación, más una lectura en vivo del editor (QA H-4
del acta 021): no cambia escrituras, dinero, reglas, índices ni functions. No leyó ni escribió nada de producción.
Corte 16 de `docs/planes/2026-12-15-durango-carroceria.md`, riesgo normal. Decisiones D11 y D12.

## Lo que pidió el dueño

Del plan, verbatim: «**Objetivo:** las pantallas de órdenes y el portal con el sistema de diseño, sin cambiar la
lógica. **Alcance:** tablero de órdenes por etapa (kanban de carrocería) y lista; editor de orden de carrocería; portal
`/s/[id]`, con lo que agrega el Corte 21: la tarjeta «Antes del ingreso», el estado `Autorizado` y las fases y citas
del portal. Referencia: la maqueta clara de D11. Solo presentación.» **Cubre:** D12 (pantallas de órdenes y portal).
**Criterios de aceptación:** «capturas antes y después en móvil y escritorio; AA; tests y gates en verde; el ticket no
cambia.» Depende de 5, 12 y 21.

D12 (plan): «Rediseño completo: el sistema de diseño en toda la app; rehechas las pantallas clave (órdenes de
carrocería, tablero, caja y shell); el resto hereda los tokens.» D11: línea A con la app clara (tokens del acta 005);
el rojo `#C8102E` solo como marca (wordmark, barra activa, etapas completadas, avance de la promesa y la palabra
«promo»), nunca en botones ni avisos; botón principal grafito; destructivo con su token, ícono, texto y confirmación;
sin modo oscuro; lo impreso en blanco y negro. Referencia visual: `docs/diseno/direcciones-2026-12-15/A-App-claro.dc.html`.

Pendiente que el acta 021 dejó a este corte: «El editor no escucha la orden en vivo (QA H-4): un `onSnapshot` tras el
`getDoc` que refresque `savedRecord` y la tarjeta sin pisar el formulario.»

## Cómo se hizo

Sesión sin supervisión con ultracode: especificación común (`/tmp/c16A/spec.md`: tokens, reglas del rojo, grep-gate,
«no cambies lógica: handlers, nombres de campo, `setValue`, permisos, escrituras») y cuatro constructores
`ui-designer` en paralelo con archivos disjuntos — A listas y tablero, B marco del editor y cobro, C piezas y
pestañas, D portal —, cada uno con capturas propias antes y después; la sesión hizo los componentes compartidos, la
prueba de diseño, el listener en vivo, los gates, las capturas finales, la medición de la hoja impresa y el
verificador Opus independiente.

## Lo construido

### Componentes compartidos (`src/components/orders/`, nuevos)
- `stage-rail.tsx`: `StageRail` (riel de las 10 `BODYWORK_STAGES` en `<ol aria-label="Etapas de la orden">`,
  `grid-cols-5 md:grid-cols-10`; completadas con borde `brand`, la actual en grafito con `aria-current="step"`,
  pendientes en `border`) y `StageMeter` (barra segmentada «N/10 · Etapa» con `role="progressbar"`).
- `promise.tsx`: `PROMISE_TONE_CLASSES` (a tiempo y entregada a tiempo `success`, por vencer y hoy `warning`, vencida y
  entregada tarde `destructive`; lo reexporta `bodywork-summary.tsx`), `PROMISE_TONE_ICON`, `PromiseChip` («Entrega d
  MMM · estado»), `promiseProgress` (días hábiles transcurridos sobre `PROMO.maxBusinessDays`) y `PromiseMeter`
  (eyebrow «Fecha compromiso», fecha en `type-figure`, «Día hábil N de 7», barra `brand` con `print:hidden`, chip y
  nota).

### Lista y tablero (constructor A)
- `servicios/page.tsx`: h1 «Órdenes», «Nueva orden» como enlace-botón, pestañas del sistema (sin rojo), vista en la URL
  (`?vista=tablero`).
- `lists/active-services-list.tsx`: sección «Órdenes del día» con selector Lista/Tablero (`aria-pressed`).
- `lists/orders-board.tsx` (nuevo): kanban de carrocería sin consultas nuevas (usa el mismo arreglo ordenado de la
  lista). Columnas «Por ingresar», las 10 etapas, «Mecánica» y «Otras» solo si tienen órdenes, «Entregadas hoy»;
  contenedor `role="region"` desplazable con `snap-x`. Las 7 órdenes sembradas salen una vez cada una.
- `cards/service-list-card.tsx`: tarjeta `<article>` con `StageMeter` y `PromiseChip`; exporta `orderVehicleLabel` y
  `OrderPromiseChip` para el tablero.
- `shared/daily-earnings.tsx`, `shared/history-summary.tsx` (KPI planos; se fueron 2 `as any`), `lists/quotes-list.tsx`
  y `lists/history-list.tsx` (tokens; el ícono de búsqueda va por `leftIcon` y ahora sí se ve; «Exportar» `outline`).

### Marco del editor y cobro (constructor B)
- `[id]/page.tsx`: migas «Órdenes / #folio» (el enlace pide confirmación si hay cambios sin guardar), h1 «Orden
  #folio» / «Cotización #folio» / «Nueva orden», carga con `role="status"`.
- `editor/service-editor.tsx`: `StageRail` entre el encabezado y las pestañas (solo carrocería `En Taller` o
  `Entregado`); pestañas en rejilla de 44 px en móvil; columna derecha de «Piezas» con `PromiseMeter`, «Cobro»,
  «Entregar y Cobrar» grafito `lg` y la tarjeta «Garantía» con `BUSINESS.warranty.text`; se quitó el `sticky top-48`
  de esa columna (con fecha, cobro y garantía era más alta que la pantalla y el botón de cobro quedaba fuera de
  vista). Las líneas del encabezado fijo que cambió el Corte 13 (`xl:sticky xl:top-14 z-40 py-4 mb-6` y su
  comentario) quedan byte a byte como en HEAD, para que el rebase no choque.
- `ServiceSummary.tsx` → «Cobro»: Total de la orden, Base (sin IVA) e IVA incluido con `splitIva`, «Anticipo recibido»
  y «Por cobrar al entregar» con `depositPaid`/`round2`; aviso si el saldo sale negativo. Solo lectura.
- `cards/bodywork-summary.tsx` (eyebrows, `StageMeter`, `PromiseChip`) y solo tokens en `status-controls-card`
  («Guardar» grafito), `autosave-indicator`, `vehicle-info-card`, `mileage-service-card`, `pre-intake-card`,
  `deposit-dialog`, `propose-intake-dialog`, `cancel-service-dialog` (`buttonVariants` destructive),
  `signature-dialog`, `vehicle-selector-dialog`, `shared/PaymentDetailsDialog.tsx` y `shared/PaymentSection.tsx`
  (`aria-label`; import muerto `PaymentMethod` fuera).
- Rótulos internos: «Resumen y Pago» → «Cobro», «Total del Servicio» → «Total de la orden», «Costo Insumos:» → «Costo
  de insumos».

### Piezas y pestañas (constructor C)
- `BodyworkItemCard.tsx`: tarjeta plana; «Pieza N», nombre, «Tratamiento · promo» (la palabra en `text-brand-text`
  solo con la promoción), precio en `type-figure` con el regular tachado (`sr-only`), abasto como insignia con ícono
  (recibida `success`, pedida `blue`, pendiente `waiting`); «Editar pieza» `outline`; campos con `id`/`htmlFor` y
  `error` del `Input`.
- `ServiceItemCard.tsx` (mecánica): fuera la paleta pastel rotativa; mismo lenguaje que la pieza.
- `editor/service-items-editor.tsx`, `ServiceSuppliesArray.tsx` (la rejilla ya no se encima en móvil),
  `tabs/tab-bodywork.tsx` (etapa → fecha compromiso con `PromiseMeter` y sus botones de siempre → fotos antes/después
  en rejilla; sin un segundo riel), `tabs/tab-reception-delivery.tsx` (íconos lucide en lugar de emojis),
  `tabs/tab-inspection.tsx`, `PhotoReportTab.tsx` (prop de presentación `bare`), `PhotoUploader.tsx` («Añadir foto
  0/10»), `SafetyChecklist.tsx` y `GuidedInspectionWizard.tsx` (semáforo con texto; `aria-pressed`),
  `dialogs/service-purchase-dialog.tsx` («Agregar inventario» deja de ser rojo; paneles apilados en móvil) y
  `service-types-content.tsx`.

### Portal `/s/[id]` (constructor D)
- `src/components/shared/ServiceSheetContent.tsx`: encabezado con el vehículo en `type-display`; tarjeta de estado por
  tono e ícono (antes `cardClass` de colores sueltos) con `StageRail` y `PromiseMeter` (el estado de la promesa se
  calcula tras hidratar con `useSyncExternalStore`, para no romper la hidratación por la hora); acciones e invitación
  dentro de la tarjeta; desglose con «· promo» en `text-brand-text`; total en grafito (antes rojo); pestañas del
  sistema. Se conservan `PRINT_SHEET` y `printable-content`.
- `public-service-portal.tsx` (aviso con tokens, `max-w-4xl`, firma con tokens; la tinta sigue `penColor="#000"`),
  `(public)/s/[id]/error.tsx` y `not-found.tsx` (tokens y h1), `shared/AppointmentScheduler.tsx` (`max-h-dvh`,
  `min-h-touch`).

### Lectura en vivo del editor (QA H-4 del acta 021)
- `serviceService.onServiceRecordUpdate(id, cb)` en `src/lib/services/service.service.ts`: `onSnapshot` del documento;
  un documento que no existe no llama al callback y un error solo se registra (lo visible se queda).
- `[id]/page.tsx`: tras el `getDoc` (efecto activo solo cuando `initialData.id === serviceId`) refresca SOLO
  `savedRecord` y `bodyworkMeta`. No toca el formulario ni la fila de guardados: `syncFlowFields`/`acceptRemote` hacen
  `reset` y podrían borrar el registro de campos modificados; la mezcla de tres vías ya protege lo ajeno al guardar.
  Tampoco `savedStatus`: de él salen `isClosed`, la solo lectura y el autoguardado, y una entrega o cancelación de otra
  sesión los apagaba con cambios sin guardar en pantalla (H2 del verificador; lo propio sigue entrando por
  `refreshSavedOrder`, como antes).
- Lo que el listener obligó a ajustar (hallazgos del verificador): «Retirar propuesta de ingreso» compara contra la
  orden **como estaba al abrir la confirmación** (`pre-intake-card.tsx` guarda la instantánea en `withdrawFrom` y
  `onWithdrawIntake(shown)`), no contra `savedRecord`, que ya va en vivo (H1); «Cobro» (`ServiceSummary`) lee los pagos
  de la orden guardada (`savedPayments={savedRecord?.payments}`) y no los del formulario, que se hidrata una vez (H3).

### Pruebas y documentación
- `tests/unit/orders-design.test.ts`: sin colores sueltos (mismo regex que `design-tokens.test`) ni `dark:` en
  `servicios/`, `(public)/s/`, `components/orders/` y los cuatro compartidos del portal; dos excepciones listadas
  (`penColor="#000"` de la firma y la línea `printable-content print:` de la hoja) y una prueba que exige que sigan
  existiendo.
- `tests/unit/service-record-listener.test.ts`: 4 pruebas del listener (ruta del documento, inexistente, error, sin id).
- `docs/design-system.md`: subsección «Órdenes y portal (Corte 16)».
- `docs/diseno/capturas-corte-16/{antes,despues}/`: selección de 6 pantallas × 2 tamaños, JPEG comprimidos (2.7 MB; el
  tablero no tiene «antes» porque no existía).

## Decisiones tomadas (defaults técnicos reversibles)

1. **Kanban sin consultas nuevas:** agrupa el mismo arreglo de la lista; columnas vacías de etapa siempre visibles
   (es la forma del taller), «Mecánica» y «Otras» solo si hay órdenes. La vista vive en la URL (`?vista=tablero`).
2. **Listener en vivo acotado** a `savedRecord`/`bodyworkMeta` (arriba). Si un día se quiere refrescar también el
   formulario o el estado, va con `acceptRemote` y prueba de campos modificados, no desde este efecto. Tras un error
   no se vuelve a suscribir: el editor sigue como antes del corte, sin datos en vivo (H5, aceptado).
3. **El folio en el movimiento de caja del saldo (`__pay_<i>`)**, que el acta 021 anotó para este corte, NO se hizo:
   es código de dinero y este corte es de presentación. Va a notas del siguiente.
4. **Un solo riel de etapas** por pantalla (el del marco del editor); la pestaña «Carrocería y pintura» no lo repite.
   La fecha compromiso sale en la columna derecha de «Piezas» y, con sus botones, en «Carrocería y pintura»: pestañas
   distintas, nunca dos veces a la vista.
5. **El resumen del encabezado fijo** (etapa N/10 y chip de la fecha) se queda aunque el riel esté debajo: el
   encabezado es fijo desde `xl` y el riel no.
6. **`(public)/layout.tsx` no se toca** (`bg-slate-50`, `selection:bg-red-500/20`): lo comparte `/facturar`, que es del
   Corte 14 (carril C).
7. **Botón de quitar foto de 32 px**, no 44: no tiene confirmación y uno grande invita a borrar por error (C).
8. **Capturas versionadas:** solo una selección comprimida; el juego completo (38 + 38) queda en `/tmp/c16A/`.
9. **Riel impreso:** `PRINT_SHEET` (sin cambios) neutraliza bordes y fondos, así que las etapas completadas llevan una
   palomita solo al imprimir (`hidden print:inline-block`); en HEAD eran `CheckCircle`/`Circle` (H4).

## Verificación

| Gate | Resultado |
|---|---|
| `npm run typecheck` | verde |
| `npm run typecheck:functions` | verde |
| `npm run lint` | 0 errores, 33 avisos; los 5 en archivos tocados ya estaban en HEAD (comprobado con `git show HEAD:<archivo> \| npx eslint --stdin`) |
| `npm --prefix functions run lint` | verde |
| `npm --prefix functions run build` | verde |
| `npm test` | 49 archivos pasan + 7 omitidos (emulador) · 812 tests pasan + 72 omitidos (corrido otra vez tras los arreglos) |
| Pruebas de emulador | `RANORO_EMULATOR_TESTS=1 FIRESTORE_EMULATOR_HOST=127.0.0.1:8201 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9120 GCLOUD_PROJECT=demo-ranoro-c2 npx vitest run tests/emulator tests/unit/firebase-admin-emulator.test.ts --testTimeout=60000 --hookTimeout=120000 --maxWorkers=2` → 8 archivos, 76/76 (antes de los arreglos H1–H4, que no tocan `src/lib`). Con los tiempos por defecto fallaron 7 por timeout de 5 s (carga de la máquina ~8.8 con otros carriles), no por aserciones |

- **Mutación del listener** (copia en el scratchpad, nunca git): quitar `snap.exists()` → falla «un documento que ya no
  existe no llega al editor»; quitar el `console.error` → falla «un error del listener se registra…». Archivo
  restaurado y comparado con `cmp`.
- **H-4 en navegador** (`/tmp/c16A/live.mjs`): editor de `emu-cr-ingreso-propuesto` abierto, la BD del emulador cambia
  `appointmentStatus` a `Confirmada` (lo que hace el portal) → la tarjeta pasa de «Sin confirmar» a «Confirmada por el
  cliente» en 67 ms, el indicador sigue en «Sin cambios» 4 s después, la BD no se pisa y no hay errores de consola;
  valor restaurado.
- **H1 en navegador** (`/tmp/c16A/live-h1.mjs`): con «¿Retirar la propuesta de ingreso?» abierto, la BD pasa la cita a
  `Confirmada` (la tarjeta lo muestra detrás del diálogo) y se pulsa «Retirar propuesta» → aviso «La orden cambió», la
  orden sigue `Agendado` con su cita. **Mutante** (pasar `record` en lugar de la instantánea, que equivale a comparar
  contra el `savedRecord` en vivo) → «Propuesta de ingreso retirada» y la orden quedó `Autorizado` sin cita: el
  hallazgo era real. Documento restaurado con `set` del original en ambos casos; archivo restaurado y comparado con `cmp`.
- **H3 en navegador** (`/tmp/c16A/live-h3.mjs`): en `emu-cr-en-taller` se agrega en la BD otro pago de anticipo de
  $100 → «Anticipo recibido» pasa de −$2,750.00 a −$2,850.00 sin recargar; restaurado.
- **Capturas:** `/tmp/c16A/capture.mjs` (Playwright, 1440×900 y 390×844 @2x, login de emulador): 11 pantallas de la app y
  8 fases del portal, antes (HEAD `275c0b370`) y después: 0 desbordes horizontales; un solo error de consola después,
  `ERR_NETWORK_IO_SUSPENDED` en `/servicios/nuevo` (red de la máquina, no de la app). Los constructores revisaron además
  «Editar pieza», recepción y entrega, el diálogo de compra y diálogos del cobro.
- **Hoja impresa del portal** (Chrome headless, carta, `.printable-content`), antes y después por fase: mismas páginas
  (cotización 2, valoración 2, autorizado 2, ingreso propuesto 2, ingreso confirmado 2, en taller 3, entregado 3,
  cancelado con retenido 2), 612×792 pt; el texto va de y = 59 pt a ≤ 708 pt (nada en la banda no imprimible).
  PDF en `/tmp/c16A/d-print/{antes,despues}/`. Tras la palomita del riel (H4), re-medido con
  `print-measure.mjs --selector '.printable-content'`: en taller 3, entregado 3 y autorizado 2 páginas, ancho 8.5 in
  (el arnés marca «excede 11 in» porque la hoja es un solo contenedor que fluye en varias páginas, igual que en HEAD);
  `/tmp/c16A/d-print/final/`.
- **Ticket:** `git diff HEAD --name-only | grep -ic ticket` → 0 (`src/app/(app)/ticket/**` y
  `config-ticket-content.tsx` intactos).
- **Grep-gate** del sistema de diseño sobre los archivos tocados: 0 (lo fija `orders-design.test.ts`).
- **AA** (WCAG 2.x, valores de `globals.css`), pares nuevos medidos por los constructores: «promo» `brand-text` sobre
  tarjeta 5.88; `subtle-foreground` sobre tarjeta 5.69; `muted-foreground` sobre `success-soft` 6.64; `destructive`
  sobre `success-soft` 5.71; texto sobre `warning-soft` 15.98; insignias `success` 5.34, `info` 6.10, `warning` 6.02;
  borde `input` sobre tarjeta 3.61. El borde punteado `border-strong` (1.65:1) de «Añadir pieza», huecos de foto y
  firma pendiente es decorativo: el texto identifica el control.

## Verificador independiente (Opus)

Agente `verifier` en Opus, sin ver el razonamiento de la sesión, con la afirmación «el diff es solo presentación,
cumple AA y la regla del rojo» para refutarla y las dos excepciones de lógica (listener y «Cobro») para juzgar. Huella
del árbol (`git diff HEAD -- src tests | shasum`) igual al inicio y al final. Veredicto: **refutado en un punto acotado
de severidad baja** (el listener); fuera de las excepciones, solo presentación **confirmado**, rojo de marca
**confirmado** (27 `*-red-NNN` y 6 `dark:` quitados, 0 añadidos; usos de `brand` solo en «promo», avance de la promesa y
etapas completadas), AA **confirmado** en los pares de tokens (mínimos: `subtle-foreground` sobre `secondary` 4.70;
completada contra etapa actual 3.07; borde `input` sobre `muted` 3.09), kanban **confirmado** (cadena if/else: cada
orden en exactamente una columna; total `serviceMetrics(s).revenue` como la lista), fórmula de «Cobro» **confirmada**
(una sola resta, signo correcto, 0 en Entregado/Cancelado).

| Id | Severidad | Hallazgo | Estado |
|---|---|---|---|
| H1 | baja | Con `savedRecord` en vivo, la guarda de «Retirar propuesta» comparaba la orden consigo misma: si el cliente confirmaba con el diálogo abierto se retiraba una cita recién confirmada | ARREGLADO (instantánea al abrir) y medido con mutante |
| H2 | baja | `savedStatus` en vivo cambiaba `isClosed` a mitad de la edición: otra sesión entrega o cancela → autoguardado y aviso al salir apagados, solo lectura y cambios sin guardar perdidos | ARREGLADO: el listener ya no toca `savedStatus` |
| H3 | baja | «Cobro» leía los pagos del formulario, que no se refresca: un anticipo nuevo no aparecía hasta recargar | ARREGLADO (`savedPayments`) y medido en navegador |
| H4 | baja | Impreso, el riel no distinguía completadas de pendientes (`PRINT_SHEET` neutraliza bordes) | ARREGLADO (palomita solo al imprimir) y re-medido |
| H5 | — | Tras un error, el listener no se vuelve a suscribir | Aceptado (no deja estado de error; vuelve al comportamiento previo) |

De paso: `aria-label` en un `svg` de `PaymentSection` sin `role` → `role="img"` (arreglado). Sin cambio, anotados en
pendientes: saltos de encabezado h1 → h4 en el editor; en `ServiceSuppliesArray` el orden visual en móvil no coincide
con el del DOM; el botón de quitar foto no pide confirmación (venía así; decisión 7). `penColor="black"` de
`signature-dialog.tsx` es tinta funcional y el regex no lo marca.

## Pendientes para otros cortes

- **Folio en el movimiento de caja del saldo** (`__pay_<i>` no guarda el folio; el del anticipo sí): código de dinero,
  para el corte de caja que corresponda (Corte 17) o el 20.
- **Corte 14 (carril C):** `src/app/(public)/layout.tsx` aún pinta `bg-slate-50` y `selection:bg-red-500/20` (lo comparten
  el portal y `/facturar`).
- **Corte 13 (shell, carril B):** en móvil el menú inferior negro queda encima del diálogo de compra; en el carril A
  el menú aún dice «Servicios» (el 13 lo cambia a «Órdenes»).
- **Sistema de diseño (`ui/`):** `ui/input.tsx` aplica `className` al envoltorio y pisa el `aria-invalid` que se le
  pasa (aquí se usó la prop `error`; otras pantallas pueden tener el mismo problema); los `TabsTrigger` miden ~32 px,
  bajo los 44 táctiles (el editor ya usa rejilla de 44 px en móvil).
- Rótulos que aún dicen «servicios»: «No hay servicios activos para hoy.», «Servicios en Periodo» y el CSV
  `historial_servicios`.
- En una cotización de carrocería «Cotización» sale dos veces (previo al corte).
- La fecha de ingreso se escribe distinto en el marco («Ingresó el sáb 12 de dic») y en la pestaña («…, 09:00»).
- Mecánica (`ServiceItemCard`, inspección, checklist y asistente) está tras `features.mecanica`, apagado en el emulador:
  compila y pasa el gate, pero no se vio en pantalla.
- `PromiseMeter` en la hoja impresa muestra la fecha sin año.
- Accesibilidad menor: saltos de encabezado h1 → h4 en el editor; en `ServiceSuppliesArray` el orden visual en móvil
  no coincide con el del DOM; quitar foto no pide confirmación (previo al corte).

## Para AGENTS.md

- **Etapa y fecha compromiso se pintan con `src/components/orders/`** (`StageRail`, `StageMeter`, `PromiseMeter`,
  `PromiseChip`, `PROMISE_TONE_CLASSES`): lista, tablero, editor y portal; no rehacerlos por pantalla. El tono de la
  promesa nunca es `brand`.
- **`tests/unit/orders-design.test.ts`** vigila colores sueltos y `dark:` en órdenes y portal; una excepción nueva va
  en su lista `ALLOWED`, con motivo.
- **El editor escucha su orden** (`serviceService.onServiceRecordUpdate`) y solo refresca `savedRecord` y
  `bodyworkMeta`; ni el formulario ni `savedStatus` (solo lectura y autoguardado) cambian desde ese listener. Toda
  guarda que compare «lo que vio el usuario» contra la orden fresca toma su instantánea al abrir la confirmación, no de
  `savedRecord`.

## Estado del ship

- **Commit:** PENDIENTE (lo hace el coordinador tras verificar).
- **Gates:** typecheck ×2, lint ×2, build de functions y `npm test` (812) en verde; emulador 76/76.
- **Ship:** PENDIENTE, con el runbook del Corte 20. No depende de reglas, índices, functions ni datos: solo front.
