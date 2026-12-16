# Plan: Ranoro en Durango — enderezado y pintura, rediseño total, retiro de flotilla y saneo

**Creado:** 2026-12-15 · **Repo:** ranoro · **Cortes:** 20 (del 2 al 21; el 21 se agregó el 15-dic con el plan corriendo, por la D8 nueva) · **Coordinador:** en segundo plano

> Contrato del plan. Lo escribe la sesión coordinadora con las respuestas del usuario (cuestionario previo) y NO se
> edita mientras corre, salvo para anotar en «Decisiones respondidas» la respuesta a un corte bloqueado o el `Carril`
> que le falte a un corte, y eso SOLO con `scripts/anotar-plan.sh` (el coordinador en segundo plano no puede usar Edit
> sobre el repo; nunca EnterWorktree). Lo que va pasando lo escribe `correr-corte.sh` en
> `2026-12-15-durango-carroceria.bitacora.md`, una entrada por intento; cada sesión hija la lee.
>
> Viene después de `docs/planes/2026-12-15-linea-base.md` (Corte 1: línea base de Antigravity commiteada, lint en
> verde, `functions/lib` fuera de git, emuladores conectados y gancho `scripts/dev/carril.sh`). Su acta es la 001.

## Contexto (para cada hija)

El taller se mudó a **Durango** y por ahora solo hace **enderezado y pintura**: promoción de **$2,000 MXN por pieza
reparada y pintada, IVA incluido**, con entrega en **7 días hábiles o menos**. La mecánica vuelve después (se apaga por
flag, no se borra). La **flotilla** se elimina completa: la cubre otra plataforma. El sitio público se rehace desde cero
con una línea visual premium, y la app interna se rediseña con el mismo sistema de diseño. La auditoría forense del
15-dic-2026 (workflow `wf_07779df4-b85`) dejó **369 hallazgos confirmados y 75 hallazgos V** en
`docs/planes/2026-12-15-durango-carroceria.hallazgos.md`: cada corte arregla los ids que lista en «Cubre».

## Reglas comunes

- **Commit:** local al cerrar cada corte verificado, por rutas explícitas, sin push (D22).
- **Ship:** no; lo corre el dueño al final con el runbook del Corte 20.
- **Gates del coordinador:** los de integración (abajo).
- **Sesiones:** modelo Opus 5.5 (lo fija el lanzador) · **ultracode en todos los cortes** (`--ultracode`, D21) · esfuerzo
  de settings · tope US$200 por intento (US$300 en los cortes 5, 8 y 9, D23) · 8 h máximo · Fable 5.2 solo por
  escalación tras dos retomas fallidas, y con aviso.
- **Si un corte se bloquea:** seguir con los cortes que no dependen de él (D24) y avisar.
- **Cierre de cada corte:** skill `cerrar-corte` (acta preasignada en `docs/historial/`, su línea en el INDEX, gates).
  El AGENTS.md lo destila el Corte 20; antes, solo se le toca una línea si el corte cambia un invariante, y siempre
  ≤ 24,000 bytes.
- **Avisos:** escritorio y teléfono al terminar o detenerse.
- **Fuera de alcance en todo el plan:** `npm run ship`, `git push`, `firebase deploy`, cualquier `--aplicar` contra
  producción, `hosting` de `firebase.json` (legacy muerto) y reintroducir IA, Gemini o WhatsApp (los enlaces `wa.me`
  se quedan, D3).
- **Paralelo:** hasta 3 carriles
- **Gates de integración:**
  ```bash
  npm run typecheck
  npm run typecheck:functions
  npm test
  npm run lint
  npm --prefix functions run lint
  npm --prefix functions run build
  ```
- **Preparar carril:** `bash scripts/dev/carril.sh` *(gancho del Corte 1: crear | sincronizar | quitar; `npm ci` en root y functions, puertos de Next y emuladores por CARRIL_IDX, `.env.development.local` y `firebase.carril.json` ignorados por git)*
- **Aislamiento:** el gancho da puertos propios por carril (Next y emuladores auth, firestore, storage).
- **Unión en conflictos:** `docs/historial/INDEX.md`

### Reglas de trabajo de cada hija
1. Leer primero su sección de este plan, sus ids en `docs/planes/2026-12-15-durango-carroceria.hallazgos.md` (buscar
   por id) y el acta 001. Las líneas del registro son del 15-dic 02:44: buscar por símbolo.
2. **Hallazgos V** (los encontró el verificador; nadie más los revisó): reproducir antes de arreglar. Lo que no se
   reproduce se informa en el acta como «no reproducido» y no se toca.
3. Scripts de datos en `scripts/*.ts` (skill `script-produccion-seguro`): dry-run por defecto y `--aplicar`
   explícito; `projectId` leído de `.firebaserc`; autor `claudio` / «Cambios de Claudio»; idempotentes; conteos antes
   y después; `node --check` o `tsc` del script. **Los corre el dueño**; la hija solo los prueba en dry-run.
4. Producción (D20): solo lectura de conteos y metadatos (MCP de Firebase de solo lectura o scripts en dry-run). Nunca
   escribir, nunca leer `settings/*`, nunca datos personales en reportes ni actas.
5. Escrituras de prueba solo en los emuladores del carril (`npm run emu`, `npm run emu:seed`, `npm run dev:emu`). En un
   carril, **nunca `npm run dev`**: fija `-p 3000`, choca entre carriles y en el árbol principal apunta a producción.
6. Nunca inventar datos del negocio: lo que no esté en las decisiones va en `null` y la UI lo omite (D3, D10).
7. Lo que `tsc` no ve (ids de permisos, nombres de colección, rutas por string, claves de flags) se cierra con un
   grep-gate cuyo comando y resultado quedan en el acta.
8. Los archivos calientes se editan solo en los cortes que los declaran en «Recursos» (tabla abajo). El sidebar
   (`src/components/layout/app-sidebar.tsx`) y `src/lib/permissions.ts` solo en el carril B; `src/app/globals.css` y
   `src/app/layout.tsx` solo en el carril C. Si otro corte necesita un cambio ahí, lo deja anotado en su acta como
   pendiente para el corte dueño.
9. Fuente única del negocio: después del Corte 2, todo dato del taller (dirección, horario, correo, redes, promo,
   garantía, flags) sale de `src/lib/constants/business.ts` y de `src/lib/workshop/`; nunca se escribe a mano en
   otro archivo.

### Archivos calientes
| Recurso | Archivos | Cortes |
|---|---|---|
| tipos | `src/types/index.ts` | 7, 9, 18, 21 |
| reglas | `firestore.rules`, `storage.rules`, `firestore.indexes.json` | 7, 11, 15 |
| functions-dashboard | `functions/src/dashboard.ts`, `functions/src/stats-cron.ts`, `functions/src/index.ts` | 4, 9, 15 |
| paquete | `package.json`, `package-lock.json`, `functions/package*.json` | 15, 18 |

## Decisiones respondidas

| # | Corte | Pregunta | Respuesta del usuario |
|---|---|---|---|
| D1 | 1 | Árbol de Antigravity sin commitear | Ya cerró: se commitea como línea base verificada (Plan 1), sin shipearla sola. |
| D2 | todos | Dirección | Catalino Herrera 205, Col. J. Guadalupe Rodríguez, C.P. 34280, Durango, Dgo. |
| D3 | 2, 8, 11 | Teléfono y WhatsApp | Aún no hay. Van en `null`, editables en Opciones; el botón de WhatsApp aparece solo cuando se capture el número. |
| D4 | 2, 8, 12 | Horario | Lunes a sábado de 12:00 a 20:00; domingo cerrado. |
| D5 | 2, 8 | Correo público | Uno solo: `arturo@sinerg-ia.mx` (contacto, privacidad y ARCO). Se quitan `contacto@ranoro.com`, `privacidad@ranoro.com` y `contador@casadenobles.com`. |
| D6 | 2, 8 | Redes | facebook.com/ranoromx e instagram.com/ranoromx. Se retira ranoromecanica. |
| D7 | 2, 8, 9 | Promoción | $2,000 por pieza, IVA incluido (desglosado dentro). Aplica a piezas con daño reparable. No incluye reemplazo de piezas, pinturas especiales (tricapa, perlado, mate) ni daño estructural. Sujeta a valoración en taller. Sin fecha de fin. |
| D8 | 8, 9, 12, 16, 17, 19, 21 | Plazo de entrega | REESCRITA por el dueño el 15-dic (antes contaba desde la autorización; la implementan los cortes 9 y 12 y la corrige el 21). Son 7 días hábiles, de lunes a sábado, sin festivos de la LFT art. 74 ni cierres del taller, contados **desde que el vehículo ingresa al taller** (pasa a `En Taller`). Para entonces la pintura y las piezas ya están listas. El camino previo (D30–D32): cita de valoración para revisar el color, cobrar el anticipo y mandar hacer la pintura; compra de piezas; y la cita de ingreso, que propone el taller y confirma el cliente. Palabras del dueño: «los 7 días hábiles empiezan desde que ingresa el vehículo… ya que tenemos todo entra el coche y en 7 días hábiles se repara». La fecha compromiso queda fija y solo se recalcula con motivo registrado. |
| D9 | 2, 8, 12 | Garantía | 6 meses en pintura y mano de obra. Única: reemplaza las de 30, 60 y 90 días. |
| D10 | 8 | Imágenes del sitio | Solo IA (skill `imagenes-codex`) para ambiente. Sin galería ni antes/después en el sitio, sin testimonios y sin cifras inventadas. |
| D11 | 5, 8, 13, 16, 17 | Línea visual | ELEGIDA (dueño, 15-dic): **A · Taller de autor, con la app interna CLARA**. Palabras del dueño: «Usa la dirección Taller de autor pero el admin claro, no me gusta negro». **Sitio público** (Corte 8): A tal cual, oscuro (`docs/diseno/direcciones-2026-12-15/A-Sitio.dc.html`): grafito `#0E0E10`/`#16161A`, Archivo con su eje de ancho para títulos y cifras, rojo `#C8102E` como único acento y el dibujo técnico del auto con la pieza marcada. **App interna, login y acceso denegado** (cortes 5, 13, 16, 17): clara, sin fondos negros ni grafito en ningún lado, tampoco en el menú ni en la barra superior. La referencia es `/Users/phrinos/.claude/orquestador/ranoro/2026-12-15-durango-carroceria/referencias/A-App-claro.dc.html`, que se lee por esa ruta y que el Corte 5 copia a `docs/diseno/direcciones-2026-12-15/` dentro de su commit. Tokens base: fondo `#F6F4F0`, tarjetas y menú `#FFFFFF`, seleccionado `#F1EDE6`, bordes `#E4E0D8` y `#CFC9BF`, texto `#16161A`, secundario `#57534D` y tenue `#6B665F` (todos AA medidos; el peor es 4.88:1). La tipografía es la misma Archivo. **Reglas del rojo**, que resuelven el choque que señaló el Corte 5: en la app el rojo de marca `#C8102E` es solo marca (wordmark, barra de la sección activa, etapas completadas, avance de la fecha compromiso y la palabra «promo»). Nunca va en un botón ni en un aviso. El botón principal es grafito `#16161A` con texto blanco. Destructivo y error usan un token propio (`--destructive`), distinto del de marca, siempre con ícono, texto explícito y confirmación, nunca solo color. Los colores de estado los define el Corte 5 con AA. No hay modo oscuro en la app. Lo impreso (ticket y hoja) sigue en blanco y negro. |
| D12 | 5, 13, 16, 17 | Plataforma interna | Rediseño completo: el sistema de diseño en toda la app; rehechas las pantallas clave (órdenes de carrocería, tablero, caja y shell); el resto hereda los tokens. |
| D13 | 2, 9, 13 | Mecánica | Se apaga con el flag `features.mecanica=false`. Código, catálogos e historial se conservan. |
| D14 | 7, 13 | Módulos que se quedan | Órdenes, vehículos, caja, usuarios, POS con inventario y compras, facturación, agenda, y personal con comisiones. La flotilla se va completa. |
| D15 | 7 | Datos de flotilla | Script de exportación en dry-run más borrado con `--aplicar`, solo por orden expresa del dueño y después del ship. Mientras tanto, deny-by-default. Permisos: `fleet:view` → `vehicles:view`; `fleet:create` y `fleet:edit` → `vehicles:manage`; `fleet:delete` → `vehicles:delete`. |
| D16 | 14 | Facturación | En pausa: con `features.facturacion=false`, `/facturar` muestra un aviso con `noindex` y la app oculta «Timbrar». El código se corrige igual. Para reactivarla, el dueño actualiza el domicilio en el SAT y en Facturapi y enciende el flag. |
| D17 | 8 | Aviso de privacidad | Responsable: Arturo Federico Ángel Mojica Valdelamar, con el domicilio de D2 y el correo de D5. Revisión de abogado antes de publicar (gate del ship). |
| D18 | 8, 11 | Captación | Formulario «Cotiza con fotos»: nombre, contacto, vehículo, piezas y hasta 6 fotos. Crea una solicitud en la plataforma con límite anti-abuso. WhatsApp solo cuando exista número. |
| D19 | 10 | Crédito en el POS | Se mantiene: saldo por cliente (abonos y pendiente). Las ventas a crédito no se autofacturan. |
| D20 | todos | Producción | Las sesiones pueden leer Firestore de producción (conteos y metadatos). Nunca `--aplicar`, nunca `settings/*`, nunca datos personales en los reportes. |
| D21 | todos | Ultracode | En todos los cortes. |
| D22 | todos | Commits | Locales por corte verificado, por rutas explícitas, sin push. |
| D23 | todos | Tope por intento | US$200; US$300 en los cortes 5, 8 y 9. |
| D24 | todos | Corte bloqueado | Siguen los carriles que no dependen de él. |
| D25 | 4, 6, 10, 17 | Dinero (default de la auditoría, aprobado con el plan) | Las reversas son siempre contra-asiento; nunca se borran movimientos. El Asesor cancela ventas del día con motivo; el borrado físico queda solo para Superadmin. La utilidad se muestra neta de IVA y con rótulo. Se borran las constantes MSI de 9 a 24 meses. |
| D26 | 13, 15 | Personal y roles (default aprobado) | Tres roles fijos (Superadministrador, Asesor, Técnico) con editor limitado. Sueldo y comisión pasan a `users/{uid}/private/hr`; la comisión es por orden. |
| D27 | 6, 9, 12 | Operación del taller (default aprobado) | Etapas: recepción → valuación → desarmado → enderezado → preparación → pintura → pulido → armado → lavado → entrega; el cliente ve la etapa y la línea de progreso. La Agenda fusiona las órdenes en estado Agendado y mide el cupo en vehículos. Se retira el estado «Proveedor Externo». El folio sale de un contador en servidor con prefijo RNR; los folios legacy no se tocan. |
| D28 | 13, 18, 19 | Mantenimiento y sistema (default aprobado) | Las herramientas de Mantenimiento que escriben en masa pasan a scripts con dry-run. Se elimina la campana de notificaciones. El QA usa emuladores con seed, nunca producción. El pie del ticket del desarrollador se conserva y queda editable. |
| D29 | 5 | ¿Qué línea visual eliges para Ranoro Durango (D11): A, B o C? (bloqueo del Corte 5, intento 1) | A · Taller de autor: el sitio público va oscuro y la app interna, el login y el acceso denegado van CLAROS. El detalle completo, con tokens, reglas del rojo y la ruta de la maqueta clara, está en la fila D11 de «Decisiones», que ya dice ELEGIDA. Retomar el Corte 5 con esa fila. |
| D30 | 21, 8, 17, 19 | Anticipo (dueño, 15-dic) | **50 % del total de la orden, fijo** (el asesor no lo cambia; `round2`), cobrado en la cita de valoración o cuando el cliente llega sin cita. Registrarlo pasa la orden a `Autorizado`. Entra a caja el día del cobro (corte de ese día). Al entregar se cobra el saldo: total menos anticipo. Si después cambia la cotización, el anticipo no se recalcula. |
| D31 | 21, 8, 17, 19 | Cancelación con anticipo (dueño, 15-dic) | Si **aún no se pidió la pintura** (`paintOrderedAt` vacío), el anticipo se devuelve completo con un contra-asiento. Si ya se pidió, **no se devuelve** y cuenta como ingreso del taller en la fecha de la cancelación. La regla se publica en los términos del sitio y en los textos legales de la hoja de servicio. |
| D32 | 21, 12, 19 | Cita de ingreso (dueño, 15-dic) | **La propone el taller** en la Agenda, solo con la pintura y todas las piezas recibidas, y **el cliente la confirma** en su portal. Si la rechaza, la orden vuelve a `Autorizado` y el taller propone otra. El cliente solo agenda por su cuenta la cita de valoración. |
| D33 | 12, 21 | «Confirmar mi cita» del portal (dueño, 15-dic) | Sí: cuenta como cita confirmada en la Agenda, como ya hace el Corte 12. Vale igual para la cita de valoración y para la de ingreso. |
| D34 | 21, 20 | Copias públicas que ya no dan acceso (dueño, 15-dic) | **Se borran después del ship**: son 431 en producción, medidas por el Corte 12. Las borra `scripts/limpiar-copias-publicas.ts --borrar-sin-acceso`, en simulacro por defecto, con respaldo JSON antes y `--aplicar` explícito. Lo corre el dueño. |
| D35 | 14 | ¿Cómo demuestra el cliente en /facturar que el ticket es suyo? Hoy basta folio + monto, y el folio RNR es consecutivo y el monto de promoción predecible: un tercero puede timbrar la orden de otro a su RFC. Opciones: A enlace /s/ con publicId aleatorio; B folio + monto + placas; C código de facturación aleatorio impreso; D dejarlo así. (bloqueo del Corte 14, intento 1) | A: las órdenes se facturan solo desde el enlace del cliente /s/…, que lleva el publicId aleatorio; teclear el folio RNR ya no basta. Las ventas de mostrador siguen con su folio (id aleatorio) + monto. Sin campos nuevos; quien perdió el enlace lo pide al taller. Se quita el límite por folio (R2). Respuesta del dueño, 15-dic. |

## Cortes

### Corte 2 — Fuente única del negocio (Durango), flags y catálogo de carrocería
- **Objetivo:** que todo dato del taller salga de una sola fuente, con Durango, la promo, la garantía y los flags, y
  que exista el catálogo de piezas, tratamientos y etapas de carrocería.
- **Alcance:**
  - `src/lib/constants/business.ts`: `BUSINESS` (D2–D6, D9); `PROMO` (2000, IVA incluido, condiciones de D7);
    `toWaMe()` devuelve `null` sin número; un único `normalizePhone`.
  - `src/lib/bodywork.ts`: `BODY_PANELS`, `TREATMENTS`, `BODYWORK_STAGES` (D27) y un mapa legacy de los subestados
    viejos.
  - `src/lib/workshop/`: `getWorkshopConfig()` en servidor, `useWorkshopConfig()` en cliente con `BUSINESS` como
    respaldo; flags `features.mecanica`, `features.facturacion` y `serviceLine`.
  - `defaultTicketSettings` derivado de `BUSINESS`. Opciones › Taller y Ticket con un solo modelo de guardado.
  - Los lectores de `workshopTicketInfo` (ticket, POS, `ServiceSheetContent`, `/s/[id]`) dejan de usar localStorage.
  - Los enlaces `wa.me` pasan por `toWaMe`. El contacto con datos personales va a `settings/workshopContact`.
  - `scripts/seed-workshop-config.ts` (dry-run; lo aplica el dueño).
  - No toca: el sitio público nuevo (Corte 8), la facturación (Corte 14) ni los tipos de orden (Corte 9).
- **Cubre:** PIVOT-01, PIVOT-02, PIVOT-14, PIVOT-15, PIVOT-16, PIVOT-40; WEB-44 y WEB-22 (lado app); SRV-35 e
  infraestructura de SRV-40; POS-V02; CAT-10, CAT-11, CAT-12, CAT-13, CAT-29, CAT-30, CAT-V02; SHARED-V04, SHARED-32.
- **Criterios de aceptación:**
  - grep de `4491425323|Convencion de 1914|20267|Aguascalientes` en `src/` = 0, salvo lo que retiran los cortes 7 y 8
    (listado en el acta);
  - `toWaMe` con test (número nulo, con lada, con espacios);
  - un campo `null` no se pinta en ticket, hoja ni portal;
  - el ticket de 80 mm sin cambios de layout (skill `print-layout-verify`);
  - el seed corre en dry-run.
- **Decisiones:** D2–D7, D9, D13, D16.
- **Sesión:** defaults.
- **Riesgo:** alto (el ticket y el portal leen estos datos; datos personales del contacto).
- **Depende de:** —
- **Carril:** C
- **Acta:** 002
- **Recursos:** —

### Corte 3 — Editor de órdenes: integridad de datos
- **Objetivo:** que guardar una orden nunca pierda ni pise datos.
- **Alcance:** `src/app/(app)/servicios/[id]/page.tsx` (`normalizeForForm` solo hidrata), `service-editor.tsx` (la
  firma de entrega va a su campo; callback de inventario reparado), `ServiceItemCard`, diálogos fuera del `<form>`,
  `SafetyChecklist` con `shouldDirty`, `useAutosave` con esquema mínimo, `saveService` con lista blanca (no escribe
  status, pagos ni firmas; no manda `null` a `publicServices`; `createdAt` solo al crear) y
  `scripts/medir-integridad-ordenes.ts` (solo lectura). No toca cobro, estados ni folio (Corte 6).
- **Cubre:** SRV-03, SRV-09, SRV-10, SRV-12, SRV-13, SRV-14, SRV-31, SRV-32, SRV-34, SRV-37, SRV-38, SRV-V01;
  PIVOT-20; PIVOT-21 (firma); CAT-V01 (servicio).
- **Criterios de aceptación:**
  - test de ida y vuelta de tipo y descripción de cada partida;
  - una fila sin tipo bloquea el guardado con mensaje;
  - `publicId` y `createdAt` se conservan entre guardados;
  - el diálogo de compra no envía la orden;
  - el script reporta conteos (lectura de producción permitida, D20) y el acta los registra sin datos personales.
- **Decisiones:** D20.
- **Sesión:** defaults.
- **Riesgo:** alto (datos de clientes).
- **Depende de:** —
- **Carril:** A
- **Acta:** 003
- **Recursos:** —

### Corte 4 — Caja, cortes, reportes y cron de estadísticas
- **Objetivo:** que cada peso cuente una sola vez y que nada de dinero se borre sin contra-asiento.
- **Alcance:** `src/app/(app)/administracion/**` («Eliminar» despacha según el tipo, con permiso, contra-asiento y
  `logAudit`); `cash.service` (`addManualTransaction`, `postReversal`; renombrar `LEGACY_FLEET_TX_TYPES`; borrar
  `onFleetCashEntriesUpdate`); gastos fijos sobre `fixedMonthlyExpenses`; `src/lib/finance-metrics.ts` y
  `src/lib/date-mx.ts` nuevos; `money.ts` (`splitIva`, `round2`); `money-helpers` (sin MSI de 9 a 24, D25);
  `export.service` y gráficas; `functions/src/dashboard.ts`. Arregla las regresiones heredadas FIN-08+03, FIN-09 y
  FIN-V02 (acta 001).
- **Cubre:** FIN-01, FIN-02, FIN-03, FIN-06 a FIN-17, FIN-23, FIN-26, FIN-27, FIN-29, FIN-30, FIN-32, FIN-V02;
  SEC-04, SEC-09, SEC-19, SEC-20; POS-V01; FLOT-05, FLOT-06, FLOT-40; BILL-21, BILL-22.
- **Criterios de aceptación:**
  - un servicio cobrado en efectivo más tarjeta cuenta una sola vez en Corte, Movimientos y Resumen (test con el seed);
  - el corte no cierra con error ni con caché vacía;
  - el id del día sale en hora de CDMX (test a las 23:30);
  - CSV seguro (sin inyección de fórmulas);
  - `typecheck:functions` en verde.
- **Decisiones:** D25.
- **Sesión:** defaults.
- **Riesgo:** alto (dinero).
- **Depende de:** —
- **Carril:** B
- **Acta:** 004
- **Recursos:** functions-dashboard

### Corte 5 — Sistema de diseño (la línea visual elegida)
- **Objetivo:** tokens y componentes base con la línea visual de D11, sin tocar la lógica de ninguna pantalla.
- **Alcance:** primero leer D11; si dice PENDIENTE, bloquear con la pregunta antes de trabajar. Referencia:
  `docs/diseno/direcciones-2026-12-15/` (los artboards de la dirección elegida, sitio y app). Tokens de Tailwind 4
  (`@theme`) en `src/app/globals.css`: color, tipografía con `next/font`, espaciado, radios, sombras y movimiento con
  `prefers-reduced-motion`. Restyle de `src/components/ui/*` (shadcn). Wordmark SVG si la dirección lo pide. Guía viva
  en `/sistema-de-diseno` (permiso `admin:settings`, `noindex`). `docs/design-system.md`. No toca lógica de pantallas,
  sidebar ni sitio.
- **Cubre:** base visual de D11 y D12 (sin ids de la auditoría).
- **Criterios de aceptación:**
  - las pantallas existentes no se rompen: capturas antes y después de 8 pantallas clave en el emulador;
  - contraste AA verificado en los pares de tokens;
  - 0 colores sueltos nuevos fuera de los tokens (grep en el acta).
- **Decisiones:** D11, D12.
- **Sesión:** tope US$300.
- **Riesgo:** normal.
- **Depende de:** —
- **Carril:** C
- **Acta:** 005
- **Recursos:** —

### Corte 6 — Órdenes: cobro, estados, cancelación, folio y permisos
- **Objetivo:** que cobrar, entregar y cancelar una orden sea atómico, idempotente y auditado.
- **Alcance:** `completeService` en `runTransaction`, idempotente; `cancelService` con motivo y `postReversal`;
  estados finales protegidos; folio por Server Action con contador RNR (D27); `PaymentDetailsDialog` con
  `isSubmitting`; `status-controls-card` sin «Proveedor Externo»; `servicios/[id]`: crear o editar, `getDoc` primero,
  `RequirePermission` y `notFound`; pestañas por `searchParams`; Server Action del Técnico; `history-list` y
  `service-list-card` con `finance-metrics`.
- **Cubre:** SRV-04, SRV-05, SRV-07, SRV-08, SRV-11, SRV-16, SRV-17 (UI), SRV-18, SRV-22, SRV-23, SRV-25 a SRV-28,
  SRV-33, SRV-41, SRV-V02, SRV-V03; FIN-04, FIN-V01; AUTH-05; SEC-06 (servicios), SEC-07; BILL-04 (servicio);
  SHARED-02 (servicios).
- **Criterios de aceptación:**
  - dos cobros concurrentes dan una sola entrega, un solo descuento de stock y ningún movimiento duplicado (test en
    el emulador);
  - cancelar una orden entregada crea el contra-asiento y el `logAudit`;
  - el folio coincide en lista, ticket y portal;
  - un rol sin permiso no guarda ni cobra (UI y handler).
- **Decisiones:** D25, D27.
- **Sesión:** defaults.
- **Riesgo:** alto (dinero).
- **Depende de:** 3, 4
- **Carril:** A
- **Acta:** 006
- **Recursos:** —

### Corte 7 — Retiro de flotilla y saneo de vehículos
- **Objetivo:** que no quede rastro de flotilla en código, tipos, reglas, índices ni crons, con tsc en verde en cada
  paso, y que vehículos quede sano con sus propios permisos.
- **Alcance:** el mapa FLOT de CP1 a CP7 del registro de hallazgos:
  - borrar `src/app/(app)/flotilla/**`, `rental.service`, `api/contracts/lease` y `src/lib/contracts/`;
  - quitar tipos y campos de flotilla, el grupo `fleet` de permisos, `placeholderAppRoles` y la sección Flotilla del
    sidebar;
  - quitar el cron `generateDailyRentalCharges`, conservando `initializeApp()` antes de los `export *` en
    `functions/src/index.ts`;
  - en `firestore.rules`, quitar el bloque de flotilla (deny-by-default) y sus 4 índices;
  - `documents-tab` queda solo con el contrato de personal;
  - `vehiculos/**`: permisos `vehicles:*`; borrar un vehículo con órdenes se bloquea; placa normalizada; KPI;
    `notFound`;
  - el dashboard sale del skeleton;
  - scripts `migrar-roles-fleet.ts` (D15), `medir-vehiculos.ts` y `exportar-y-borrar-flotilla.ts` (exporta a JSON en
    dry-run; borra solo con `--aplicar`, por orden del dueño y después del ship).
- **Cubre:** FLOT-01 a FLOT-41 salvo FLOT-06, FLOT-23, FLOT-32, FLOT-33 y FLOT-35, más los FLOT-V; PIVOT-30, PIVOT-31,
  PIVOT-33; CAT-01, CAT-03 a CAT-06, CAT-19 a CAT-22, CAT-24 a CAT-27, CAT-34, CAT-V01, CAT-V04; FIN-18 a FIN-21,
  FIN-31; SEC-12, SEC-15 (flotilla); SHARED-07, SHARED-12, SHARED-14, SHARED-24, SHARED-33; SEC-06 (vehículos).
- **Criterios de aceptación:**
  - los grep-gates de FLOT-41 en 0 (comandos y salida en el acta);
  - test de permisos de vehículos;
  - functions compila y el orden de `initializeApp` es correcto;
  - los tres scripts corren en dry-run.
- **Decisiones:** D14, D15.
- **Sesión:** defaults.
- **Riesgo:** alto (borrado de módulo, reglas y cron).
- **Depende de:** 2, 4
- **Carril:** B
- **Acta:** 007
- **Recursos:** tipos, reglas

### Corte 8 — Sitio público desde cero
- **Objetivo:** el sitio de enderezado y pintura en Durango, con la línea visual de D11, rápido, accesible y sin un
  solo dato inventado.
- **Alcance:** grupo `(site)` con layout, fuentes y CSS propios sobre los tokens del Corte 5. Páginas: `/`,
  `/enderezado-y-pintura`, `/promocion`, `/proceso` (el camino de D8 y D30–D32: valoración con anticipo del 50 %,
  pintura y piezas, cita de ingreso y «7 días hábiles desde que ingresa tu vehículo, con pintura y piezas listas»;
  luego las etapas; la regla de D31 también en preguntas frecuentes y términos), `/cotiza` (dirección, mapa y el
  espacio del formulario del Corte 11), `/ubicacion` (mapa embebido por dirección) y `/preguntas-frecuentes`. Sin
  galería (D10). Privacidad y términos reescritos (D17). `not-found`. JSON-LD AutoBodyShop: Offer de 2000 MXN con IVA
  incluido, `openingHours` Mo-Sa 12:00-20:00, `sameAs` de ranoromx y FAQPage, omitiendo nulos. `sitemap`, `robots`,
  `manifest` y `llms.txt` como ruta. `/landing` → `/` con 308. `/login` y `/acceso-denegado` con la nueva línea. Borrar
  la landing vieja y sus assets. Imágenes de ambiente con `imagenes-codex`, optimizadas. Referencia de diseño:
  `docs/diseno/direcciones-2026-12-15/`. No toca `/s/**`, `/facturar` ni `package.json`.
- **Cubre:** WEB-01, WEB-02, WEB-04 a WEB-24, WEB-29, WEB-31 a WEB-40, WEB-42 a WEB-49 y los WEB-V; PIVOT-03 a
  PIVOT-12; FLOT-32, FLOT-33; AUTH-V04, AUTH-28; SHARED-26 (sitio).
- **Criterios de aceptación:**
  - grep de `Aguascalientes|afinación|aceite|flotilla` en el sitio = 0;
  - Server Components salvo las islas; h1 en el SSR;
  - `prefers-reduced-motion`, skip-link y AA;
  - JSON-LD válido y sin inventos;
  - Lighthouse móvil: LCP < 2.5 s, CLS < 0.1, accesibilidad ≥ 95, SEO 100;
  - `next build` en verde.
- **Decisiones:** D2–D11, D17, D18, D30, D31, D32.
- **Sesión:** tope US$300.
- **Riesgo:** normal (el texto legal es gate del ship, no de este corte).
- **Depende de:** 2, 5
- **Carril:** C
- **Acta:** 008
- **Recursos:** —

### Corte 9 — Pivote de dominio: enderezado y pintura
- **Objetivo:** que la orden sea de carrocería por pieza, con fecha compromiso en días hábiles, y que lo mecánico viva
  detrás del flag.
- **Alcance:** `src/lib/business-days.ts` (`addBusinessDaysMX`: lunes a sábado, festivos de la LFT art. 74, cierres
  configurables, zona CDMX) con tests. Tipos: `serviceLine`, `promisedDeliveryDate`, `promiseStartedAt`,
  `bodyworkStage`, `stageLog`; por partida `panel`, `treatment`, `listPrice` y `promoApplied`; fotos `before` o `after`
  por pieza. Subestados de carrocería. Pestaña «Carrocería y pintura» en el editor. Lo mecánico (checklist,
  kilometraje, próximo servicio, Lista de Precios) detrás de `features.mecanica`. Fotos antes y después por pieza.
  Partida por pieza con el precio promo de $2,000 con IVA incluido. La fecha compromiso se fija al autorizar. Ticket
  con piezas y fecha. Lista con etapa y contador. `functions/src/dashboard.ts` agrupa por línea y pieza.
  `scripts/seed-carroceria.ts`.
- **Cubre:** PIVOT-18, PIVOT-19, PIVOT-21 a PIVOT-25, PIVOT-27, PIVOT-28, PIVOT-32, PIVOT-38 y los PIVOT-V que toquen
  la orden; SRV-20, SRV-21, SRV-24; SHARED-16; CAT-15, CAT-18.
- **Criterios de aceptación:**
  - tests de días hábiles: viernes + 7 con sábados hábiles; 16-sep, 25-dic, 1-ene y tercer lunes de noviembre;
  - la promesa no cambia al volver a guardar;
  - con `features.mecanica=false` no aparece nada mecánico y con `true` vuelve;
  - ticket verificado con `print-layout-verify`.
- **Decisiones:** D7, D8, D13, D27.
- **Sesión:** tope US$300.
- **Riesgo:** alto (modelo de datos de la orden).
- **Depende de:** 2, 6
- **Carril:** A
- **Acta:** 009
- **Recursos:** tipos, functions-dashboard

### Corte 10 — Punto de venta, inventario, compras y crédito de clientes
- **Objetivo:** ventas, compras y stock correctos y reversibles, con el crédito de clientes funcionando.
- **Alcance:** `src/app/(app)/punto-de-venta/**`, `sale.service`, `purchase.service` e `inventory.service`.
  `cancelSale` transaccional con contra-asiento; `unitCost` y `totalCost`; compras a crédito con `dueDate`; crédito de
  clientes (D19): saldo por cliente, abonos que entran a caja y pendiente visible; ajuste de stock como delta;
  consultas por rango; ticket POS de 80 mm; placeholders con lada 618. Arregla la regresión heredada POS-18.
- **Cubre:** POS-01, POS-03 a POS-07, POS-09 a POS-16, POS-18 a POS-20, POS-22, POS-24 a POS-31, POS-V03 a POS-V06;
  FIN-V03, FIN-V04, FIN-25; SEC-13; BILL-19; SHARED-08, SHARED-09, SHARED-19; BILL-04 (venta).
- **Criterios de aceptación:**
  - compra a crédito con vencimiento;
  - una doble cancelación se rechaza y el stock se restaura una sola vez;
  - «Crédito pendiente» = Σ(total − pagado) con abonos;
  - la utilidad histórica no cambia;
  - ticket medido con `print-layout-verify`.
- **Decisiones:** D19, D25.
- **Sesión:** defaults.
- **Riesgo:** alto (dinero).
- **Depende de:** 2, 4
- **Carril:** B
- **Acta:** 010
- **Recursos:** —

### Corte 11 — «Cotiza con fotos»: formulario público y buzón de solicitudes
- **Objetivo:** que un cliente mande fotos y piezas desde el sitio y el taller lo convierta en cotización.
- **Alcance:** Server Action pública `submitQuoteRequest`: zod y honeypot; límite por IP más tope diario global; hasta 6
  imágenes comprimidas en el cliente a WebP (canvas nativo, sin dependencias nuevas), 5 MB como máximo; Storage
  `quote-requests/{id}/` con Admin SDK; doc `quoteRequests` con estados nueva, contactada, convertida y descartada;
  consentimiento del aviso de privacidad. Formulario en `/cotiza` con la línea visual. Buzón `/solicitudes` con
  `services:view`: lista, detalle con fotos y «Convertir en cotización» (crea la orden con piezas y fotos). Reglas:
  staff lee y actualiza; nadie crea desde el cliente; `storage.rules` deja leer solo a staff. La entrada del sidebar
  la agrega el Corte 13 (regla 8): dejarla anotada en el acta.
- **Cubre:** D18 (sin ids de la auditoría).
- **Criterios de aceptación:**
  - envío completo en el emulador;
  - el límite corta a partir del umbral;
  - un anónimo no puede leer `quoteRequests` ni las fotos;
  - la conversión crea la orden con sus piezas y fotos;
  - sin datos personales en logs;
  - formulario AA.
- **Decisiones:** D3, D17, D18.
- **Sesión:** defaults.
- **Riesgo:** alto (escritura pública y datos personales).
- **Depende de:** 2, 5, 8
- **Carril:** C
- **Acta:** 011
- **Recursos:** reglas

### Corte 12 — Portal `/s/[id]`, agenda y listas operativas
- **Objetivo:** que el cliente vea su orden de carrocería sin ver de más, y que la agenda reciba sus citas.
- **Alcance:** `buildPublicData` con lista blanca (etapa, fecha compromiso, fotos, piezas y folio; sin
  `workshopInfo`). `/s/[id]` con su `error` y `not-found`. Acciones de `/s`: cancelar regresa la orden a Cotizacion; la
  cita llega a la Agenda. `ServiceSheetContent`: etapas y fecha compromiso, desglose por pieza, textos legales de
  carrocería y garantía de 6 meses tomada de `BUSINESS`. Agenda: rondas sin tope, CDMX, `agenda:manage`, horario de
  D4, fusión con órdenes Agendadas (D27).
- **Cubre:** SRV-15, SRV-19, SRV-26, SRV-29, SRV-30, SRV-36, SRV-39, SRV-V04; PIVOT-13, PIVOT-17, PIVOT-26, PIVOT-29;
  AUTH-07 a AUTH-10, AUTH-20, AUTH-21, AUTH-27, AUTH-V01; SHARED-17, SHARED-23, SHARED-31, SHARED-V01; CAT-V03;
  WEB-27, WEB-28; SEC-06 (portal).
- **Criterios de aceptación:**
  - `/s/{id}` en incógnito muestra Durango, etapa, promesa y piezas, y nada fuera de la lista blanca;
  - test de la lista blanca;
  - una cita pedida desde el portal aparece en `/agenda`.
- **Decisiones:** D4, D8, D9, D27.
- **Sesión:** defaults.
- **Riesgo:** alto (datos personales públicos).
- **Depende de:** 2, 9
- **Carril:** A
- **Acta:** 012
- **Recursos:** —

### Corte 13 — Auth, roles, permisos, navegación y shell nuevo
- **Objetivo:** acceso correcto y estable para los tres roles, con el shell rediseñado.
- **Alcance:** `useAuth` con `cancelled` y generación; expulsión solo por snapshot definitivo. `roles-context` con
  `rolesLoaded`. Sidebar y topnav rediseñados con el sistema de diseño: `usePermissions`, estado activo, entrada
  `/solicitudes`, sin campana (D28), lo mecánico detrás del flag. `usuarios/**` con los 3 roles fijos (D26).
  `personal/**`. Inicio por rol. Scripts para los usuarios legacy y para dar `agenda:manage` al Asesor. `usePermissions`
  no truena con `role` o `name` ausentes (C1V-AUTH-B01). El logout limpia la caché persistente de Firestore
  (`terminate` + `clearIndexedDbPersistence`) para que otra sesión no vea documentos cacheados (C1V-SEC-CACHE-01). El cambio de la
  regla de `users` (lectura propia, regresión heredada AUTH-V03) se entrega al Corte 15 y se anota en el acta.
- **Cubre:** AUTH-01, AUTH-04, AUTH-06, AUTH-11, AUTH-13, AUTH-15, AUTH-18, AUTH-20 a AUTH-26, AUTH-28, AUTH-V03,
  AUTH-V05, AUTH-V06; SHARED-02, SHARED-05, SHARED-11, SHARED-20 a SHARED-22, SHARED-V02, SHARED-V03; SEC-05, SEC-06,
  SEC-10; CAT-28; FIN-07; PIVOT-28, PIVOT-39; C1V-AUTH-B01, C1V-SEC-CACHE-01, C1V-UX-02.
- **Criterios de aceptación:**
  - un usuario archivado termina en `/acceso-denegado`;
  - un `permission-denied` transitorio no expulsa;
  - sin «Acceso restringido» durante la carga;
  - shell AA y responsive, con capturas en móvil y escritorio.
- **Decisiones:** D11, D12, D13, D26, D28.
- **Sesión:** defaults.
- **Riesgo:** alto (acceso).
- **Depende de:** 2, 5, 7
- **Carril:** B
- **Acta:** 013
- **Recursos:** —

### Corte 14 — Facturación CFDI 4.0 y pausa
- **Objetivo:** facturación correcta e idempotente, apagada por flag mientras el SAT no tenga el domicilio nuevo.
- **Alcance:** `src/lib/server/facturapi.ts`, `src/app/(public)/facturar/**`, `src/app/(app)/facturacion/**` y la
  descarga. Flag de pausa (D16): aviso en `/facturar` con `noindex` y fuera del sitemap; se ocultan «Timbrar» y los
  botones relacionados. Sin mock persistido. Solo timbran órdenes Entregadas y ventas Completadas. `idempotency_key`.
  Rate limit con IP confiable. `NFC`. El total cuadra con el ticket. Un único `<Toaster/>` en la raíz (este corte es del
  carril C, dueño de `layout.tsx`). Acción «Cancelar CFDI». Scripts para
  medir los `mock_inv_*` y el `facturapiPass`. Revisar `apphosting.yaml` (`maxInstances` 2) y confirmar en la
  documentación vigente que el runtime de App Hosting acepta Node 24 (`engines` de la base, C1V-DEP-NODE24-01); dejar
  ambas decisiones en el acta. Rate limit compartido entre instancias y sin crecimiento ilimitado del Map
  (C1V-SEC-RL-01).
- **Cubre:** BILL-01 a BILL-25, BILL-V01, BILL-V02 (salvo BILL-19, BILL-21 y BILL-22); SEC-01 a SEC-03, SEC-17,
  SEC-18, SEC-V01, SEC-V02; SHARED-01; WEB-03, WEB-30; PIVOT-35, PIVOT-36; C1V-SEC-RL-01, C1V-DEP-NODE24-01.
- **Criterios de aceptación:**
  - con el flag apagado no se puede timbrar ni por UI ni llamando la action;
  - sin llave live no se persiste nada;
  - test de 409 e idempotencia;
  - grep de `<Toaster` = 1.
- **Decisiones:** D16.
- **Sesión:** defaults.
- **Riesgo:** alto (fiscal).
- **Depende de:** 4, 8
- **Carril:** C
- **Acta:** 014
- **Recursos:** —

### Corte 15 — Seguridad: reglas, índices, storage, RR. HH. y cabeceras
- **Objetivo:** reglas de mínimo privilegio probadas en el emulador, sueldos fuera del doc de usuario y cabeceras de
  seguridad.
- **Alcance:** `firestore.rules`: el Técnico con lista blanca y estados finales inmutables; finanzas solo para
  `isStaff`; borrado solo Superadmin; `dailyCuts` con `closedBy`; `users` con lectura propia (arregla AUTH-V03) y
  `private/hr`; quitar reglas muertas tras medir. Índices sin consulta fuera. `storage.rules` con tipo, tamaño y ruta.
  Suite `@firebase/rules-unit-testing` en el emulador del carril. Migrar los lectores de sueldo y los scripts de
  sueldo (copiar primero, borrar después del ship). `server-auth` sin `apiKey`. Cabeceras CSP, HSTS, X-Frame-Options y
  Referrer-Policy en `next.config.mjs`. `settings/whatsapp-agent` sigue excluido del comodín de `settings`. Lo que
  trae el Corte 21: el estado `Autorizado` y los campos de anticipo (`depositAmount`, `depositPaidAt`,
  `retainedDeposit`, pagos `kind: 'deposit'`), pintura (`paint`) y `appointmentKind` no los escribe el Técnico ni el
  cliente; la suite lo prueba.
- **Cubre:** SEC-10, SEC-11, SEC-14 a SEC-16, SEC-V03, SEC-V04; FIN-16, FIN-22; AUTH-V02; SHARED-V05, SHARED-10;
  SRV-17, SRV-V02; CAT-35; BILL-07; PIVOT-37; C1V-RULES-TEC-01 (roles fuera de `isStaff` y usuarios legacy que
  pierden todas las lecturas y las subidas a Storage), C1V-STO-IAM-01 (documentar en el acta el rol
  `roles/firebaserules.firestoreServiceAgent` que necesitan las reglas cruzadas de Storage).
- **Criterios de aceptación:** la suite prueba que el Técnico no cierra órdenes ni lee sueldos, que el Asesor no borra
  cortes, que un anónimo hace `get` de `publicServices` pero no `list`, que `quoteRequests` es solo para staff y que un
  archivado lee su propio doc; toda query compuesta tiene su índice; cabeceras verificadas con `curl -I` en dev.
- **Decisiones:** D20, D26.
- **Sesión:** defaults.
- **Riesgo:** alto (seguridad).
- **Depende de:** 4, 6, 11, 13, 14, 21
- **Carril:** C
- **Acta:** 015
- **Recursos:** reglas, functions-dashboard, paquete

### Corte 16 — Rediseño de las pantallas de órdenes y del portal
- **Objetivo:** las pantallas de órdenes y el portal con el sistema de diseño, sin cambiar la lógica.
- **Alcance:** tablero de órdenes por etapa (kanban de carrocería) y lista; editor de orden de carrocería; portal
  `/s/[id]`, con lo que agrega el Corte 21: la tarjeta «Antes del ingreso», el estado `Autorizado` y las fases y
  citas del portal. Referencia: la maqueta clara de D11. Solo presentación.
- **Cubre:** D12 (pantallas de órdenes y portal).
- **Criterios de aceptación:** capturas antes y después en móvil y escritorio; AA; tests y gates en verde; el ticket no
  cambia.
- **Decisiones:** D11, D12.
- **Sesión:** defaults.
- **Riesgo:** normal.
- **Depende de:** 5, 12, 21
- **Carril:** A
- **Acta:** 016
- **Recursos:** —

### Corte 17 — Rediseño del tablero y de caja
- **Objetivo:** tablero con KPIs de carrocería y caja con el sistema de diseño, con las mismas cifras.
- **Alcance:** dashboard con piezas en proceso, entregas a tiempo frente a la fecha compromiso e ingresos con
  `finance-metrics`; Corte diario, Movimientos y Resumen con el sistema de diseño, con los anticipos y los
  anticipos retenidos del Corte 21 visibles y rotulados. La lógica no cambia.
- **Cubre:** D12 (tablero y caja).
- **Criterios de aceptación:** capturas; AA; las cifras coinciden con las de antes del rediseño en el seed del
  emulador.
- **Decisiones:** D11, D12, D25.
- **Sesión:** defaults.
- **Riesgo:** normal.
- **Depende de:** 4, 5, 13, 21
- **Carril:** B
- **Acta:** 017
- **Recursos:** —

### Corte 18 — Limpieza transversal
- **Objetivo:** cero código muerto y cero dependencias sin uso, con lint limpio de imports.
- **Alcance:** desinstalar `@react-pdf/renderer`, `framer-motion`, `next-themes` e `@iconify/react` si llegan a 0 usos,
  y regenerar el lock; CSS muerto; ESLint sin warnings de imports y variables sin usar (hoy 238); código muerto
  comprobado por grep; `permissions.ts` solo con ids evaluados; `vehicle.service.ts` separado; herramientas de
  Mantenimiento convertidas a scripts (D28); índices que entregaron otros cortes; `.firebase/` en `.gitignore` y fuera
  de git; basura heredada (`.agents/workflows/fbs-to-agy-export.md`, `functions/functions/package-lock.json`,
  `functions/.eslintrc.json`, `functions/.DS_Store`); metadata de los locks al día con `npm install --package-lock-only`
  en raíz y functions (C1V-LOCK-META-01).
- **Cubre:** SHARED-04, SHARED-10, SHARED-18, SHARED-25 a SHARED-30, SHARED-34; AUTH-14, AUTH-16, AUTH-19, AUTH-V07;
  FIN-24; CAT-02, CAT-07 a CAT-09, CAT-16, CAT-17, CAT-23, CAT-31 a CAT-33, CAT-36, CAT-37; POS-24; SEC-13, SEC-14;
  FLOT-23; WEB-09, WEB-46; C1V-LOCK-META-01; y todo id del registro que siga abierto y sea de limpieza.
- **Criterios de aceptación:** `npm ls` sin las dependencias retiradas; build, lint con 0 warnings de unused,
  typecheck y tests en verde; test de cobertura de `ALL_PERMISSIONS`.
- **Decisiones:** D28.
- **Sesión:** defaults.
- **Riesgo:** normal.
- **Depende de:** 2–17, 21
- **Carril:** A
- **Acta:** 018
- **Recursos:** paquete, tipos

### Corte 19 — QA con navegador real
- **Objetivo:** probar de punta a punta, por rol y dispositivo, sin tocar producción.
- **Alcance:** skill `qa-flujos` sobre emuladores con seed; Superadmin, Asesor y Técnico; móvil y escritorio:
  1. orden de carrocería por pieza, fotos, etapas y promesa;
  2. cobro con doble clic y ticket;
  3. portal en incógnito y cita;
  4. «Cotiza con fotos» → buzón → cotización;
  5. POS con crédito y abono;
  6. corte y resumen cuadrados;
  7. facturación pausada;
  8. sitio: Lighthouse, JSON-LD, accesibilidad y `reduced-motion`;
  9. ausencia total de flotilla;
  10. coherencia visual entre sitio y app;
  11. camino previo al ingreso (D8, D30–D32): valoración agendada en el portal → anticipo del 50 % (doble clic) →
      pintura y piezas → ingreso propuesto por el taller y confirmado en el portal → promesa desde el ingreso → cobro
      del saldo; y las dos cancelaciones, sin pintura pedida (contra-asiento) y con pintura pedida (anticipo retenido),
      cuadradas en el Corte y el Resumen.
- **Cubre:** verificación de todo el plan.
- **Criterios de aceptación:** 0 bloqueantes; arreglos reversibles por id; hojas impresas medidas; LCP y CLS
  reportados.
- **Decisiones:** D28.
- **Sesión:** defaults.
- **Riesgo:** normal.
- **Depende de:** 18
- **Carril:** A
- **Acta:** 019
- **Recursos:** —

### Corte 20 — Cierre del plan
- **Objetivo:** dejar el repo documentado y el ship listo para el dueño, sin shipear.
- **Alcance:** actas e INDEX; **AGENTS.md destilado** a ≤ 24,000 bytes (Durango, carrocería, flags, flotilla
  retirada, fuente única, roles, emuladores, sitio); `docs/planes/runbook-ship-pivote.md` con la secuencia de abajo;
  skill `ship-check` GO/NO-GO sin shipear; «Prompt de lo faltante».
- **Cubre:** cierre.
- **Criterios de aceptación:** límite de AGENTS.md y anclas verificadas; ship-check en GO, o NO-GO justificado (el
  texto legal sin revisión de abogado da NO-GO).
- **Decisiones:** D17, D22.
- **Sesión:** defaults.
- **Riesgo:** normal.
- **Depende de:** 19
- **Carril:** A
- **Acta:** 020
- **Recursos:** —

### Corte 21 — Antes del ingreso: valoración, anticipo, pintura y piezas; promesa desde el ingreso
- **Objetivo:** que la plataforma siga el trabajo real del taller (D8 reescrita, D30–D34): cita de valoración con
  anticipo, pintura y piezas, cita de ingreso propuesta por el taller y confirmada por el cliente, y una fecha
  compromiso de 7 días hábiles que cuenta desde que el vehículo ingresa.
- **Alcance:** decisiones de arquitectura cerradas por el dueño y la sesión principal; no se improvisan.
  1. **Estado nuevo `Autorizado`**, solo en carrocería: anticipo pagado y en espera de pintura y piezas.
     - El ciclo es `Cotizacion` → `Agendado` (valoración, opcional) → `Autorizado` → `Agendado` (ingreso) →
       `En Taller` → `Entregado`.
     - Registrar el anticipo pasa la orden a `Autorizado`, desde `Cotizacion` o desde la cita de valoración.
     - Entra en `src/schemas/service-form.ts`, en `EDITABLE_STATUSES` (`src/lib/service-record.ts`) y en cada lugar
       que hoy nombra `'Agendado'` (unos 16 archivos: listas, tarjetas, controles de estado, búsqueda, dashboard,
       agenda, portal y hoja de servicio).
     - La mecánica, con el flag encendido, sigue con su flujo de antes.
  2. **`appointmentKind: 'valuation' | 'intake'`** en la orden. La Agenda (`agenda-entries.ts`, `AppointmentCard`)
     muestra «Valoración» o «Ingreso», y una cita vieja sin tipo se lee como ingreso. D33: «Confirmar mi cita» cuenta
     como confirmada en las dos.
  3. **Promesa desde el ingreso** (`src/lib/service-promise.ts`, `src/lib/bodywork-order.ts`, `service.service.ts`,
     `src/app/(public)/s/actions.ts`).
     - `shouldFixPromise` fija la promesa solo al pasar a `En Taller`; `AUTHORIZED_STATUSES` deja de existir como
       disparador.
     - El portal ya no fija promesa al agendar.
     - `fixServicePromise` pasa a «Registrar ingreso hoy» y exige `En Taller`.
     - Cancelar o rechazar una cita no toca ninguna promesa, porque antes del ingreso no la hay.
     - Como el pivote no está shipeado, no hay migración.
  4. **El anticipo (D30) es un pago de la orden**, con el patrón de los abonos del Corte 10 (transacción, id de caja
     fijo por orden y `requestId`).
     - Es el 50 % fijo del total, con `round2`, y se registra en `payments[]` con `kind: 'deposit'`, más
       `depositAmount` y `depositPaidAt` en la orden.
     - Genera un movimiento de caja `origin: 'service'` en el día en que se cobra (entra al corte de ese día).
     - La comisión de tarjeta del anticipo se registra una sola vez, al cobrarlo.
     - La venta de la orden se reconoce al entregar, como hoy (el Resumen no cuenta doble).
     - `completeService` cobra y valida total − anticipos.
     - Solo lo registra quien puede cobrar, con permiso en la UI y en el submit.
  5. **Cancelación con anticipo (D31)** en `cancelService`, con motivo y `logAudit`.
     - Sin `paintOrderedAt`: contra-asiento del anticipo con `postReversal`.
     - Con `paintOrderedAt`: sin reversa. `retainedDeposit` en la orden, y `finance-metrics` lo cuenta como ingreso
       en la fecha de la cancelación, neto de IVA y rotulado.
  6. **Materiales:**
     - `paint: { colorCode, orderedAt, receivedAt }`;
     - las piezas de reemplazo son partidas sin promoción (D7) con `supplyStatus: 'pendiente' | 'pedida' |
       'recibida'`; ligarlas a Compras es opcional.
     - «Proponer ingreso» se habilita solo con la pintura recibida y todas las piezas recibidas (D32).
     - Pasar a `En Taller` exige el anticipo registrado.
  7. **Portal `/s/[id]`:**
     - desde cotización, el cliente agenda su valoración, con el texto «revisamos color y piezas; se deja anticipo del
       50 %»;
     - ve «Autorizada · preparando pintura y piezas» con el anticipo recibido;
     - confirma o rechaza el ingreso propuesto (rechazar regresa a `Autorizado`);
     - ve la fecha compromiso solo después del ingreso.
     - La lista blanca de `buildPublicData` suma solo lo necesario.
  8. **Editor y listas:** tarjeta «Antes del ingreso» (anticipo, pintura, piezas y «Proponer ingreso») y la fase
     visible en la lista. Usa los componentes que ya existen; el rediseño es del Corte 16.
  9. **Impresos:** el ticket de 80 mm (también como recibo del anticipo) y la hoja de servicio muestran el anticipo y el
     saldo. Los textos legales de `ServiceSheetContent` llevan la regla de D31 y el arranque de los 7 días desde el
     ingreso. Se miden con print-layout-verify.
  10. **Seeds:** `scripts/dev/seed-emulador.ts` y `scripts/seed-carroceria.ts` con una orden en cada fase.
  11. **D34:** `scripts/limpiar-copias-publicas.ts` gana `--borrar-sin-acceso`, en simulacro por defecto, con respaldo
      JSON antes, `--aplicar` explícito, conteos antes y después, y autor `claudio`. Lo corre el dueño después del ship.
  12. Los comentarios y textos que dicen «desde la autorización» o «desde que autoriza» se corrigen.
- **Cubre:** D8 (reescrita), D30, D31, D32, D33, D34; acta 009, punto 11; acta 012, pendiente 0.
- **Criterios de aceptación:**
  - tests de la máquina de estados: el anticipo pasa a `Autorizado`; sin anticipo no entra a `En Taller`; sin pintura
    y piezas recibidas no se propone el ingreso; rechazar el ingreso regresa a `Autorizado`;
  - promesa = ingreso + 7 hábiles, con test de un ingreso en viernes antes de un festivo; agendar o reagendar no la
    fija;
  - el anticipo con doble clic se cobra una sola vez; el cobro final = total − anticipo;
  - cancelación sin pintura pedida: contra-asiento en caja; con pintura pedida: anticipo retenido que aparece en el
    Resumen; las dos con motivo y auditoría;
  - el corte del día del anticipo lo cuenta; el Resumen no cuenta doble al entregar;
  - `/s/{id}` en incógnito muestra cada fase y nada fuera de la lista blanca;
  - la Agenda distingue valoración e ingreso;
  - ticket y hoja de servicio medidos;
  - grep-gate en el acta: `AUTHORIZED_STATUSES` y «desde que autoriza» = 0 en `src/`;
  - `limpiar-copias-publicas.ts --borrar-sin-acceso` en dry-run contra producción (D20), con el conteo en el acta.
- **Decisiones:** D7, D8, D20, D25, D27, D30, D31, D32, D33, D34.
- **Sesión:** tope US$300.
- **Riesgo:** alto (dinero: anticipo, saldo, reversas y retenciones).
- **Depende de:** 6, 9, 10, 12
- **Carril:** D *(carril propio, idx 4: el carril A va en orden de número y el 16 depende del 21; en A se trabarían)*
- **Acta:** 021
- **Recursos:** tipos
- **Skills:** print-layout-verify, script-produccion-seguro, frontend-design.

## Ship (lo corre el dueño después del plan; el Corte 20 lo vuelve runbook)

**Días previos:** export completo de Firestore; Google Business Profile con la dirección de Durango; revisión legal
del aviso y de los términos (incluida la regla del anticipo, D31); la facturación queda en pausa (no hace falta Facturapi); confirmar que el backend de App Hosting corre Node
24 (C1V-DEP-NODE24-01); rotar la llave de servicio local `functions/serviceAccountKey.json` (subió con los deploys de
functions anteriores al 15-dic; desde el Corte 1, `firebase.json` › functions › `ignore` la excluye).

**Scripts:** primero en dry-run y revisar conteos; luego `--aplicar` de los seguros: roles `fleet:*` → `vehicles:*` y
`agenda:manage`; usuarios legacy; seed de `workshopConfig` con Durango y flags; seed de carrocería; copia de sueldos;
limpieza de `mock_inv_*`.

**Ventana nocturna** (sin `npm run ship` crudo):
1. Índices: decir NO a los borrados y esperar a READY.
2. `git push` y esperar el 100 % de App Hosting (skill `apphosting-rollout-verify`).
3. `deploy:functions`: decir SÍ a borrar `generateDailyRentalCharges` y revisar `functions:list`.
4. `deploy:rules` en terminal interactiva: aceptar el permiso que pide para que Storage lea Firestore
   (`roles/firebaserules.firestoreServiceAgent`, C1V-STO-IAM-01); sin él se niegan todas las subidas.

**Después:** todas las sesiones abiertas se cierran una vez (cambio de formato de la fecha de login, C1V-UX-01); borrar
sueldos de `users` a las 48 h; exportar y borrar flotilla solo con la orden del dueño;
resincronizar `publicServices`; borrar las copias públicas que ya no dan acceso con
`scripts/limpiar-copias-publicas.ts --borrar-sin-acceso` (dry-run, revisar conteo y respaldo, luego `--aplicar`; D34);
Search Console. Rollback: la revisión anterior de App Hosting y las reglas del commit
anterior; la función borrada no se recrea sola.

## Verificación

- **Por corte:** el coordinador corre `verificar-corte.sh` (gates congelados, diff contra el reporte, sin basura, acta
  e INDEX) y, en riesgo alto, un verificador Opus contra los criterios de aceptación, el diff y el acta. Después
  `commit-corte.sh` e `integrar-corte.sh`.
- **De punta a punta:** el Corte 19 hace QA en emuladores (los 11 recorridos) y el Corte 20 da el ship-check.
- **Avance:** `plan-estado.sh docs/planes/2026-12-15-durango-carroceria.md --coordinador`.
