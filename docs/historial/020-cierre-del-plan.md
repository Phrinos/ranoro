# 020 · CIERRE DEL PLAN DURANGO-CARROCERÍA (16-dic-2026)

**Estado:** hecho y verde en el carril A (`plan/2026-12-15-durango-carroceria/A`).
- **Commit:** PENDIENTE. Lo hace el coordinador con `git add` por ruta.
- **Ship:** PENDIENTE para todo el plan (actas 001–021), con `docs/planes/runbook-ship-pivote.md`.
- **ship-check:** NO-GO, por la revisión legal de D17. Lo técnico está en verde.
- **Producción:** no se leyó ni se escribió nada (`ranoro-jm8l0`).

Es el Corte 20 de `docs/planes/2026-12-15-durango-carroceria.md`, de riesgo normal, con las decisiones D17 y D22.

## Lo que pidió el dueño (el plan, Corte 20)

> **Objetivo:** dejar el repo documentado y el ship listo para el dueño, sin shipear.
> **Alcance:** actas e INDEX; **AGENTS.md destilado** a ≤ 24,000 bytes (Durango, carrocería, flags, flotilla retirada,
> fuente única, roles, emuladores, sitio); `docs/planes/runbook-ship-pivote.md` con la secuencia de abajo; skill
> `ship-check` GO/NO-GO sin shipear; «Prompt de lo faltante».
> **Criterios de aceptación:** límite de AGENTS.md y anclas verificadas; ship-check en GO, o NO-GO justificado (el texto
> legal sin revisión de abogado da NO-GO).

«La secuencia de abajo» es la sección «## Ship» del plan: días previos, scripts, ventana nocturna de 4 pasos y después.

## Lo construido

### 1. `AGENTS.md` destilado (8,873 → 22,429 bytes; tope 24,000)
El archivo anterior describía el taller mecánico de Aguascalientes, con flotilla. Se reescribió como capa de dominio del
pivote y se le aplicaron juntas las secciones «## Para AGENTS.md» de las 19 actas que la traían: 002 a 019 y 021. Las
actas de carril no destilan; el corte final las aplica todas (`cerrar-corte` §10).

Secciones nuevas o reescritas:
- **Negocio:** promo, 7 días hábiles desde el ingreso, anticipo del 50 %, garantía, mecánica tras el flag, flotilla
  retirada, fuente única `business.ts` + `src/lib/workshop/`, flags y catálogo de carrocería.
- **Stack y deploy:** App Hosting `studio` en nodejs24, solo dos functions, copias en `functions/src/shared/`. El estado
  del ship apunta al runbook.
- **Emuladores, carriles y pruebas:** vitest `unit`/`emulator`, `TZ=UTC`, `TMPDIR` por carril, tope de 2 h de las tareas
  en segundo plano, re-sembrar tras la medianoche, `next typegen` y `@source not`.
- **Arquitectura de datos:** la lista real de servicios (acta 018), saneado con `cleanObjectForFirestore` y dinero con
  `finance-metrics` y `money.ts`.
- **Órdenes de carrocería:** ciclo con `Autorizado`, `saveService` con la fila, cobro, cancelación, anticipo, promesa,
  etapas, folio, permisos y `src/components/orders/`.
- **Caja, POS, compras e inventario.**
- **Facturación en pausa:** D16 y D35, idempotencia y límites compartidos.
- **Auth, roles, permisos y menú.**
- **Seguridad:** reglas, `private/hr`, IAM de Storage y CSP.
- **Módulos.**
- **Sitio, portal y «Cotiza con fotos».**
- **Diseño.**
- **Scripts de datos.**
- **Colecciones**, con lo cerrado por deny-by-default.
- **IA y WhatsApp retirados**, sin cambios de fondo.

Lo que salió por falso: el bullet del cron de renta, `rental.service.ts` y `personnel.service.ts`, MSI de 9 a 24, el
módulo `flotilla`, la landing `/` = `/landing` (WEB-45), «JSON-LD AutoRepair en layout» y la regla «si ya hay `invoiceId`
no re-timbra». Esta última la reemplazan `idempotencyKeyFor` y la marca de intento del acta 014.

Corrección propia, medida en `firestore.rules:446-452`: el primer borrador decía que `workshopContact` quedaba fuera del
comodín de `settings`. Lo que la regla deja fuera son `billing` y `whatsapp-agent`, que solo lee el Admin SDK.
`workshopContact` lo escribe el Superadmin y lo lee el staff.

### 2. Anclas verificadas (con script)
- **Hacia adelante:** cada identificador entre backticks del AGENTS.md final (518 únicos, medido después de los arreglos
  del verificador) existe en el árbol.
  - Las rutas se comprobaron con `-e`.
  - Las que van sin carpeta se ubicaron con `find`: `agenda-entries.ts` →
    `src/app/(app)/agenda/lib/agenda-entries.ts`, y `finance-reports.ts`, `site-nav.tsx`, `shell-auth.test.ts`,
    `orders-design.test.ts`, `finance-ui-tokens.test.ts` y `usuarios/actions.ts`.
  - Los identificadores se buscaron con `grep -rF` en `src`, `functions/src`, `scripts`, `tests`, reglas y configs.
  - Solo tres sin coincidencia, todas falsas alarmas: `'modulo:accion'` (es un ejemplo), `ECONNREFUSED` (texto de
    error) y `qa-flujos` (nombre de skill).
  - **Resultado hacia atrás:** `comm -23` vacío. Ninguna ancla del AGENTS.md anterior se queda sin hogar.
- **Hacia atrás** (`cerrar-corte` §5): `git show HEAD:AGENTS.md` contra el AGENTS.md nuevo más `docs/historial/*.md`.
  - Las anclas del AGENTS.md viejo que quedaban sin hogar volvieron al archivo cuando seguían vigentes: la lista de
    módulos, `collection()`/`doc()`, `setDoc`/`addDoc`/`updateDoc`, `date-fns-tz`, `firebase-admin-key.json`,
    `ship-msg`, `src/app/(public)`, `src/app/api/invoices/[id]/download`, `src/lib/firebase.config.ts`,
    `src/lib/services/*.service.ts`, `tests/**/*.test.ts`, los hooks y contextos de auth, `useParams` y
    `functions/src/index.ts`.
  - Quedan dos anclas históricas, con su hogar en esta acta:
    - `** → nextServer`: el rewrite del bloque `hosting` legado de `firebase.json`, que apuntaba a una function
      inexistente. Se quitó en el Corte 1, y la regla «nunca agregues `hosting`» sigue en el AGENTS.md.
    - `vehicle.dailyRentalCost`: el campo de renta diaria que leía el cron retirado `generateDailyRentalCharges`. Se
      retiró con la flotilla (acta 007), y `exportar-y-borrar-flotilla.ts` lo lista entre los campos de vehículo de
      flotilla.

### 3. `docs/planes/runbook-ship-pivote.md` (nuevo)
Cómo se armó:
1. Tres extractores Sonnet en paralelo, solo lectura:
   - el inventario de los 21 scripts de `scripts/*.ts`, con sus banderas copiadas del parser, la guarda de carril,
     dónde dejan respaldos y la reversa;
   - las tareas del dueño de las actas 001–011;
   - las de las actas 012–021.
2. La composición, en esta sesión.
3. Un verificador Opus independiente que intentó refutarlo contra el código y las actas (§5).

Estructura:
- §0 gate;
- §1 días previos: revisión legal, export, rotar llave, Google Business Profile, IAM de Storage, mediciones base y
  scripts de antes del ship;
- §2 ventana: índices, push y App Hosting, seed del taller, functions, reglas y humo;
- §3 después: facturación, copias públicas, catálogo, fechas, vehículos, POS, Opciones, `xffEntradas`, QA, sesiones y
  Search Console;
- §4 diferido: 48 h, flotilla, índices viejos y antes de encender la facturación;
- §5 rollback;
- §6 decisiones abiertas del dueño;
- §7 backlog técnico.

### 4. Gate GO / NO-GO (skill `ship-check`, 16-dic-2026)
`npm run ship` no trae gate propio: solo los dos typecheck antes de `git add -A`. Por eso se corrió aquí todo lo que
pide el plan.
- `npm run typecheck`: exit 0.
- `npm run typecheck:functions`: exit 0.
- `npm run lint`: exit 0.
- `npm --prefix functions run lint`: exit 0.
- `npm --prefix functions run build`: exit 0.
- `npm test`: 76 archivos pasan y 12 se saltan; **1138 pruebas pasan** y 136 se saltan.
- `npm run build`: exit 0 dos veces; la segunda, limpia, sin `.next`. El AGENTS.md de la raíz lo escanea Tailwind 4:
  el build confirma que el texto nuevo no rompe el CSS.
- **Estado git:** `M AGENTS.md`, `?? docs/planes/runbook-ship-pivote.md` y esta acta con su línea del INDEX. Lo que
  subiría el push son los 22 commits del plan que no están en `Prueba-Git/main` (699 archivos) más el de este corte.
- **Secretos:**
  - (a) Diff de trabajo: un solo candidato, la mención en prosa de `sk_live_` en AGENTS.md. Es AVISO.
  - (b) Archivos sin trackear: ninguno.
  - (c) Nombres sospechosos: ninguno.
  - (d) Líneas añadidas de `Prueba-Git/main..HEAD`: solo regex, placeholders, fixtures de prueba de 10 caracteres
    (`sk_live_abcdefghij`) y prosa. Son AVISO. No hay `AIza…`, `-----BEGIN`, `"private_key"` ni archivos de llave.
- **Veredicto: NO-GO**, justificado por el criterio del plan: el aviso de privacidad, los términos y los textos legales
  de la hoja (`legal-text.ts`) no tienen la revisión del abogado (D17). Lo técnico da GO.
- Pasa a GO cuando el abogado aprueba los textos (runbook §1.1) y el dueño hace los días previos (§1).
- Además, **nunca con `npm run ship` crudo**: el pivote necesita el orden del runbook. Hay que decir NO a los borrados
  de índices, SÍ a borrar dos functions, dar el rol IAM antes de `storage` y desplegar las reglas después del front.

## Decisiones tomadas (técnicas, reversibles)

1. **Destilé el AGENTS.md aunque el prompt de carril dice «no destiles».**
   - El alcance del Corte 20 es destilarlo, y `cerrar-corte` §10 dice que «el corte final del plan las aplica todas
     juntas».
   - No corre otro carril: según la bitácora, los cortes 2–19 y 21 ya cerraron, y `main` = HEAD de A (`79813cdcd`).
2. **Seed de `workshopConfig` justo después del 100 % de App Hosting** (runbook §2.3).
   - Concilia el acta 002 («justo después del ship del código»), el acta 008 («antes o junto con el ship») y el plan,
     que lo ponía en «Scripts».
   - El documento ya era público: correrlo pronto cierra el hallazgo 1b del acta 002.
3. **Índices: NO a los 8 borrados en la ventana y SÍ en un deploy posterior** (§2.1 y §4.3).
   - Concilia el plan («NO a los borrados»), el acta 007 (los de flotilla después del export) y el acta 015 (el de
     `drivers` solo sin el cron).
4. **IAM de Storage con `gcloud` explícito en los días previos**, con su verificación (acta 015), y no solo con la
   pregunta del CLI que trae el plan: el CLI la salta en silencio sin TTY.
5. **Reglas con `firebase deploy --only firestore:rules,storage`** en vez de `npm run deploy:rules`. El auxiliar incluye
   `firestore:indexes` y volvería a ofrecer los borrados.
6. **SÍ a borrar `generateDailyVehicleStats`** además de `generateDailyRentalCharges` (acta 007; el plan solo nombraba
   la primera), y `npm --prefix functions run clean` antes del deploy.
7. **Scripts que el plan ponía antes y el runbook pone después:**
   - `seed-carroceria`: el acta 009 lo pide tras el ship, y con el código viejo los tipos nuevos aparecerían en la app
     vieja.
   - `sanear-facturacion`: el acta 014 y su cabecera lo piden después del front.
   - `rellenar-fecha-entrega`: simulacro antes y `--aplicar` después, para cubrir lo que el front viejo entregue hasta
     esa noche (concilia las actas 004 y 018).
8. **`limpiar-copias-publicas`: primero `--borrar-sin-acceso`, después limpiar**, como dice su cabecera, y
   `--aplicar --limit 5` como ensayo (acta 021).
9. **`pos:delete_sale` al Asesor, después del ship, en Usuarios › Roles.** D25 ya lo decidió («el Asesor cancela ventas
   del día con motivo»); el acta 010 lo dejaba condicionado.
10. **«Confirmar Node 24» sale del runbook:** el acta 014 midió el backend `studio` en `runtime: nodejs24`. Las functions
    de producción siguen en nodejs20 y el deploy las sube a 24 (`firebase.json` › `runtime`).
11. **Los «Pendientes técnicos para el Corte 20» del acta 019 no se tocaron en código.** Van al backlog (§7 del
    runbook).
    - El alcance del Corte 20 es documentación y gate.
    - Varios caen en archivos calientes cuyos cortes dueños ya cerraron (regla 8): `app-sidebar.tsx` del carril B,
      `src/types/index.ts` de los cortes 7/9/18/21 y `firestore.rules` de los cortes 7/11/15.
    - Los demás son decisiones de producto, o arreglos de flujo sin QA posterior, que el acta 019 dejó como «técnicos
      sin decidir».
12. **No se inventaron ids nuevos.** El backlog usa los propuestos por los cortes 18 y 19 (los `C19-*`, del reporte del
    Corte 19 en la bitácora), y el resto va descrito sin id.
13. **El «Prompt de lo faltante» va en esta acta**, más abajo. La sesión es orquestada y nadie lee la respuesta final
    salvo el coordinador.

## Verificador independiente (Opus)
Agente `verifier` en Opus, solo lectura. Revisó unas 170 afirmaciones (90 del runbook y 80 del AGENTS.md) contra el
código, las actas y el plan, sin ver el razonamiento de esta sesión.

**Medios, los dos arreglados:**
- **R1. El rollback de solo el front no era seguro.** Con las reglas nuevas, el front viejo no puede crear órdenes:
  `buildPublicData` de `f0f2d7e91` escribe `customerPhone` y `vehicleId`, y el `create` de `publicServices` exige
  `keys().hasOnly(...)`. **Arreglado:** el §5 del runbook regresa front y reglas en el mismo paso, y revierte
  `migrar-roles-fleet --quitar-retirados`, el borrado de copias públicas y el de sueldos.
- **A1. El AGENTS.md decía que todo script aborta en un carril.** Cinco no tienen guarda. **Arreglado:** el AGENTS.md
  los nombra y pide `scripts/lib/script-base.ts` para los scripts nuevos.

**Bajos:**

| # | Hallazgo | Qué se hizo |
|---|---|---|
| R2 | No todo `--aplicar` imprime la línea de reversa | Arreglado: el runbook dice cuáles la imprimen y en cuáles hay que anotar la ruta del informe |
| R3 | No todos los informes van con permisos 0600 | Arreglado: se nombran los que no |
| R4 | «Entregado con pagos» no sale en `rellenar-fecha-entrega` | Arreglado: quitado de §1.5.5; ya estaba en §1.4 (`medir-finanzas`) |
| R5 | `medir-portal-agenda` no tiene un contador «sin acceso» | Arreglado: el criterio es un último simulacro de `--borrar-sin-acceso` con «Se borrarían: 0», sin contar las copias sin respaldo posible |
| R6 | Faltaba repetir «Recalcular gráficas» después de fechar las entregas | Arreglado en §3.4 |
| R7 | El gate del tablero por rol ya lo resolvió el Corte 13 (`finances:view`) | Arreglado: quitado de §6 |
| R8–R10 | `cancelService` ya revisa `invoicingLockAt`, `getUser` ya filtra los usuarios sin `name`, y las pruebas de Cancelar CFDI y del flag, el filtro de los 400 y el h1 de `/facturar` ya existen (cortes 18 y 14) | Arreglado: quitados del backlog |
| R11 | «Vehículos para el Técnico» el acta 007 lo pone antes de `migrar-roles-fleet` | Arreglado: aviso en §1.5.3; no destruye datos |
| R12 | Faltaban dos pendientes: refrescar la pestaña vieja del portal y quitar sueldo y comisión de los inmutables de `users` tras el borrado de originales | Arreglado: agregados a §4.1 y §7 |
| R13 | Los `C19-*` no salen del acta 019 | Matiz: vienen del reporte del Corte 19 en la bitácora («Ids propuestos, no reservados»). Ahora el runbook cita esa fuente |
| R14 | Dos pruebas fijan `TRUSTED_PROXY_HOPS`, y el cambio mueve también el cupo de `/facturar` | Arreglado en §3.8 |
| A2 | `quote-form.tsx` también es isla cliente | Arreglado |
| A3 | CI no hace el build de Next de la raíz | Arreglado: solo el build de functions; el de Next lo hace App Hosting |
| A4 | Faltaba `ownerWithdrawals`; `systemStats` no existe; `system` lo escribe también el servidor de Next (folio); `deleteVehicle` también se niega con citas | Arreglado |
| A5 | El plan no está versionado | Ya anotado en «Estado del ship» |
| A6 | Siete reglas de «Para AGENTS.md» no habían llegado | Arreglado: `authEndedDestination` y `ranoro_login_date`, `PublicTicketSummary`, `getSiteContact`, `orderOfPublicCopy`, `isDepositRefundCashTx`, `use-finance-data` en `src/hooks/` y `src/lib/quote-requests/shared.ts` |

**Lo que no pudo comprobar:**
- Los gates, porque escriben cachés: los corrió esta sesión (§4).
- Si el rol IAM ya está dado en producción: lo comprueba el dueño con la verificación de §1.3.

Los pendientes 3 y 5 del acta 014 que el verificador dejó «de paso» se revisaron:
- No hay prueba de `findOrderByLink` sin copia pública: va al backlog (§7).
- El grep-gate de `<Toaster` con su regex quedó en el AGENTS.md.

## Estado del ship
- **Commit:** pendiente (coordinador). Rutas de este corte:
  - `AGENTS.md`
  - `docs/planes/runbook-ship-pivote.md`
  - `docs/historial/020-cierre-del-plan.md`
  - `docs/historial/INDEX.md`
- El AGENTS.md y el runbook citan `docs/planes/2026-12-15-durango-carroceria.md`, que hoy solo existe sin versionar en
  el árbol principal. Conviene que el coordinador lo commitee con su bitácora, como hizo con el plan de línea base.
- **Ship:** PENDIENTE, con el runbook, en una ventana nocturna. Orden: índices → push y App Hosting al 100 % → seed del
  taller → functions → reglas y storage (con el IAM dado antes) → scripts de después → 48 h → diferidos.
- **Gates:** los de §4, todos en verde.

## Para AGENTS.md
Aplicado en este corte (§1). Nada pendiente.

## Prompt de lo faltante
```text
Ranoro (taller de enderezado y pintura en Durango) — el plan 2026-12-15-durango-carroceria quedó COMPLETO (cortes 1–21,
actas 001–021 y la 020 de cierre) y SIN SHIPEAR: el ship-check dio NO-GO solo por la revisión legal (D17).

Lee primero: docs/planes/runbook-ship-pivote.md (el runbook entero) y docs/historial/020-cierre-del-plan.md.

1. Revisión legal (D17): el abogado aprueba privacidad, términos y legal-text.ts (runbook §1.1), incluida la regla del
   anticipo, y se unifica la redacción de la garantía. Listo: aprobación escrita o cambios aplicados con tsc verde.
2. Días previos (runbook §1.2 a §1.6), en el árbol principal y nunca desde un carril:
   - export de Firestore;
   - rotar functions/serviceAccountKey.json;
   - Google Business Profile, Catalino o Catarino;
   - IAM de Storage con su verificación;
   - mediciones base;
   - migrar-sueldos-hr, sanear-usuarios-roles, migrar-roles-fleet y normalizar-placas (simulacro → --aplicar);
   - simulacro de rellenar-fecha-entrega.
   Listo: cada simulacro final en 0 y la verificación de IAM imprime la cuenta de Storage.
3. Ventana nocturna (runbook §2), en terminal interactiva y SIN `npm run ship`: índices (NO a borrar) → git push
   Prueba-Git main y App Hosting al 100 % → seed-workshop-config → functions (SÍ a borrar las 2 de flotilla) → reglas y
   storage. Listo: functions:list con solo 2 funciones en nodejs24, y una foto sube como Técnico.
4. Después (runbook §3): sanear-facturacion, limpiar-copias-publicas (--borrar-sin-acceso y luego limpiar),
   seed-carroceria, rellenar-fecha-entrega --aplicar, sincronizar-ultimo-servicio, cancelar-citas-vencidas, placas,
   roles fleet --quitar-retirados, POS, Opciones › Ticket, xffEntradas = 2 y la QA manual. Listo: el último simulacro de
   --borrar-sin-acceso dice «Se borrarían: 0» y la QA de §3.9 está completa.
5. A las 48 h: migrar-sueldos-hr --borrar-originales. Flotilla e índices viejos solo por orden del dueño (§4).
6. Decisiones del dueño (runbook §6) y backlog técnico (§7): abrir un plan o cortes nuevos con lo que el dueño elija.

Reglas vigentes:
- nada de commit, push ni ship sin la orden del dueño con esas palabras;
- ningún --aplicar contra producción desde una sesión de IA;
- gates antes de cualquier cambio de código: npm run typecheck, npm run typecheck:functions, npm test, npm run lint y
  el lint y el build de functions.
```
