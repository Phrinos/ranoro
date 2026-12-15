# 001 · LÍNEA BASE VERIFICADA Y EMULADORES POR CARRIL (15-dic-2026, madrugada)

**Estado:** construido y verde. **PENDIENTE commit** (lo hace el coordinador del plan, por rutas explícitas y sin
push) y **NO se shipea sola**: esta base trae regresiones que arreglan los cortes 4, 10, 13 y 15 del plan grande.

## Lo que pidió el dueño

Plan `docs/planes/2026-12-15-linea-base.md`, corte 1 de 1, paso previo del plan grande
`docs/planes/2026-12-15-durango-carroceria.md` (3 carriles, 19 cortes). Los carriles parten del último commit, así que
antes había que (a) consolidar en `main` el árbol que dejó una sesión de Antigravity (≈106 cambios sin commit,
23:30–02:44 del 15-dic-2026) y (b) dejar emuladores listos para que ninguna sesión pruebe contra producción.

- **D1:** commitear ese trabajo como base verificada; no shipearlo solo. No se revierte nada de él.
- **D20:** las sesiones pueden leer Firestore de producción solo en lectura (conteos y metadatos); nunca escribir,
  nunca `settings/*`, nunca datos personales en reportes. Para probar escrituras: emuladores.
- Fuera de alcance: cualquier arreglo de lógica de negocio (caja, órdenes, POS, flotilla, facturación, reglas).

## Lo construido

### 1. Árbol quieto
Último cambio de código fuente en `src/`, `functions/src/` y reglas: 02:42:56 (`src/lib/services/admin.service.ts`).
Después solo hubo un paquete a las **03:26:39** (`firebase.json`, `package.json`, `functions/package.json`,
`.github/workflows/ci.yml`, el mismo segundo) seguido de la compilación de 03:26:48-49 (`tsconfig.tsbuildinfo`,
`functions/lib/*.js`). Es el cierre de la misma sesión de Antigravity: su contenido es justo lo que el plan describe
(`ship` con typecheck y `--project`, vitest, CI) y no hubo ningún cambio entre 03:26:49 y el arranque de este corte
(04:47). No se bloqueó (ver «Decisiones»).

### 2. Gates sobre el árbol heredado
Los seis gates del coordinador ya pasaban al llegar. Los 8 errores de ESLint que midió la auditoría ya estaban
corregidos en el árbol (Antigravity los arregló a las 02:42; p. ej. `admin.service.ts:140,165,196,217,238` ya llevan
`{ cause: error }`). No hizo falta ningún arreglo mínimo. Los 262 warnings se quedan (los limpia el corte 18).

### 3. `functions/lib` fuera del repo (FIN-28)
`git rm -r --cached functions/lib` (6 archivos: `dashboard.js`, `index.js`, `stats-cron.js` y los huérfanos de
abr-2026 sin fuente `index.js.map`, `inventory.js`, `migration.js`) y `functions/.gitignore` nuevo con `lib/` y
`node_modules/`. En disco se corrió `npm --prefix functions run clean && build`: `lib/` queda con solo los 3 que
compila `functions/src`. `firebase.json` conserva el `predeploy` (`lint` + `build`) del codebase `backend`, así que el
deploy de functions sigue compilando antes de subir (el CLI sube `functions/` según el `ignore` de `firebase.json`, no
según `.gitignore`). La eliminación queda **en el índice** (staged).

### 4. Emuladores en el cliente y en el Admin SDK
- `src/lib/emulators.ts` (nuevo): `emulatorSettings` es `null` salvo con `NEXT_PUBLIC_USE_EMULATORS=1`; entonces lee
  `NEXT_PUBLIC_EMU_HOST` (127.0.0.1), `NEXT_PUBLIC_EMU_PROJECT_ID` (`demo-ranoro`; truena si no empieza con `demo-`),
  `NEXT_PUBLIC_EMU_AUTH_PORT` (9100), `NEXT_PUBLIC_EMU_FIRESTORE_PORT` (8181) y `NEXT_PUBLIC_EMU_STORAGE_PORT` (9299),
  cada una por su nombre literal (Next solo inlinea así).
- `src/lib/firebaseClient.ts`: en modo emulador inicializa con `apiKey: 'demo-api-key'`, `projectId`/`authDomain`/
  `storageBucket` demo y sin `databaseURL`, y llama `connectFirestoreEmulator`, `connectStorageEmulator` y
  `connectAuthEmulator` una sola vez por instancia (registro `WeakSet` en `globalThis.__ranoroEmulatedInstances`; Auth
  por `auth.emulatorConfig`). Sin la variable el código es el de antes.
- `src/lib/firebaseAdmin.ts`: firebase-admin ya respeta `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST` y
  `FIREBASE_STORAGE_EMULATOR_HOST`, pero `.env.local` (que `preparar-carril.sh` copia a cada worktree) trae
  `FIREBASE_SERVICE_ACCOUNT_KEY` de producción: con ella el projectId sería `ranoro-jm8l0`, los datos caerían en otro
  espacio del emulador y `verifyIdToken` rechazaría los tokens del emulador. Ahora, en modo emulador, completa los tres
  `*_EMULATOR_HOST` desde `emulatorSettings` si faltan e inicializa **sin la llave**, solo con `projectId`
  (`GCLOUD_PROJECT` → `NEXT_PUBLIC_EMU_PROJECT_ID` → `demo-ranoro`), y **truena si no empieza con `demo-`**:
  firebase-admin adjunta por su cuenta las credenciales por defecto (ADC) de la máquina, y con un projectId `demo-*`
  nada que escape del emulador llega a un proyecto real. `getAdminAuth()` truena si Firestore está emulado y falta
  `FIREBASE_AUTH_EMULATOR_HOST`. En producción (sin esas variables) el camino es idéntico.
- `tests/unit/firebase-admin-emulator.test.ts` (nuevo, 4 casos; mutación del candado `demo-*` → la prueba falla).
- `src/app/login/EmulatorLoginForm.tsx` (nuevo) + `src/app/login/page.tsx`: formulario correo/contraseña que solo se
  monta con `emulatorSettings` (el login real es solo Google; el popup del emulador también funciona porque la siembra
  vincula google.com a cada usuario).
- `tests/unit/emulators.test.ts` (nuevo, 4 casos): sin variable → `null`; defaults de `firebase.json`; puertos del
  carril; rechaza un projectId que no sea `demo-*`.

### 5. Siembra sintética — `scripts/dev/seed-emulador.ts`
Corre con Node 24 (type stripping, sin dependencias nuevas). Aborta si falta `FIRESTORE_EMULATOR_HOST` o
`FIREBASE_AUTH_EMULATOR_HOST`, o si `GCLOUD_PROJECT` no es `demo-*`; inicializa sin credenciales y no lee `.env*`.
Idempotente (IDs fijos `emu-*`; dos corridas, mismos conteos). Autoría `claudio` / `Cambios de Claudio`.

| uid | correo | rol |
|---|---|---|
| `emu-superadmin` | `superadmin@ranoro.test` | `Superadministrador` |
| `emu-asesor` | `asesor@ranoro.test` | `Asesor` |
| `emu-tecnico` | `tecnico@ranoro.test` | `Técnico` |

Contraseña de los tres (solo emulador): `ranoro-emu-123`. Conteos: `appRoles` 3, `appointments` 1,
`cashDrawerState` 1 (`initialBalance`), `cashDrawerTransactions` 6, `inventoryItems` 10, `publicServices` 5, `sales` 3,
`serviceRecords` 5 (Cotizacion, Agendado, En Taller, Entregado con pago, Cancelado), `users` 3, `vehicles` 6 (placas
`EMU-001`…`EMU-006`), `workshopConfig/main` 1. Sin `dailyCuts`, para poder probar el cierre del día. Roles y permisos
salen de `placeholderAppRoles` (`src/lib/constants/app.ts`) y de `src/lib/permissions.ts`.

### 6. Scripts — `scripts/dev/emu.sh` y npm
- `npm run emu` → `firebase emulators:start --only auth,firestore,storage --project demo-ranoro`, más
  `--config firebase.carril.json` si existe.
- `npm run emu:seed` → la siembra con los `*_EMULATOR_HOST` y `GCLOUD_PROJECT` exportados.
- `npm run dev:emu` → `next dev --turbopack -p $PORT` con `NEXT_PUBLIC_USE_EMULATORS=1`.
- Precedencia: entorno > `.env.development.local` (parseado como `CLAVE=valor`, sin ejecutarlo) > defaults de
  `firebase.json`. Valida que el projectId sea `demo-*`.

### 7. Gancho de carril — `scripts/dev/carril.sh crear|sincronizar|quitar`
Para «**Preparar carril:** `bash scripts/dev/carril.sh`» del plan grande (lo invoca
`~/.claude/skills/orquestar-cortes/scripts/preparar-carril.sh` con `CARRIL`, `CARRIL_IDX`, `CARRIL_WT`,
`REPO_PRINCIPAL` y el cwd en el worktree).
- Antes de escribir nada comprueba que los tres archivos generados estén en `.gitignore`.
- `crear`/`sincronizar`: `npm ci` en raíz y `functions/` si falta `node_modules` o si alguna versión instalada
  (`node_modules/.package-lock.json`) difiere de `package-lock.json` (los opcionales pueden faltar); genera
  `firebase.carril.json` (puertos de `firebase.json` + 10·N, hub 4400+10N, logging 4500+10N, websocket de Firestore
  9151+10N, UI apagada, `singleProjectMode`) y el mismo env en `.env.development.local` y `.env.production.local`
  (`PORT=3000+N`, `NEXT_PUBLIC_USE_EMULATORS=1`, `NEXT_PUBLIC_EMU_*`, projectId propio `demo-ranoro-cN` en
  `NEXT_PUBLIC_EMU_PROJECT_ID` y `GCLOUD_PROJECT`, y los tres `*_EMULATOR_HOST`). Escribe vía temporal + `mv`.
- `quitar`: borra solo esos tres archivos.
- Se niega a correr en el árbol principal y acepta `CARRIL_IDX` 1–4 (con 5, el auth del carril caería en el 9150 del
  websocket por defecto del árbol principal).
- `.gitignore`: `firebase.carril.json` y `ui-debug.log*` (`.env.development.local` y `.env.production.local` ya
  estaban).

### 8. `next dev` reescribía AGENTS.md
Al levantar `dev:emu`, Next 16.5 agregó dos bloques en inglés al final de `AGENTS.md` («This is NOT the Next.js you
know» y «Next.js upgrade reminders») y avisa que los re-agrega en cada arranque. En cada worktree de carril eso dejaría
`AGENTS.md` sucio (y `git worktree remove` fallaría por «cambios sin commitear»). `next.config.mjs` ahora lleva
`agentRules: false` y `experimental.agentUpgrade: false`; al reiniciar, Next retiró solo los bloques y `AGENTS.md`
quedó idéntico a `HEAD`.

### 9. AGENTS.md al día con la base (7,056 → 8,428 bytes)
Lo que la base de Antigravity cambió y AGENTS.md aún decía: el paquete npm ya no se llama `studio` sino `ranoro`;
`billing.service.ts` (y `src/ai/flows/billing-flow.ts`) se borraron y Facturapi vive en `src/lib/server/facturapi.ts`
(server-only, lee `settings/billing`); `firebase.json` ya no tiene el bloque `hosting` legacy; el `ship` ya no es
`git add -A` → commit → push → `firebase deploy --only functions,firestore:rules,firestore:indexes,storage` sino que
antes corre ambos typecheck y despliega con `--project ranoro-jm8l0`; hay CI de GitHub y vitest; functions en Node 24;
`AuthProvider` en `src/lib/contexts/auth-context.tsx` y `RequirePermission`. Se agregó la sección «Emuladores y
carriles» y el puntero a este INDEX.

## Medido (criterios de aceptación)

| Criterio | Resultado |
|---|---|
| `npm run typecheck` | verde |
| `npm run typecheck:functions` | verde |
| `npm test` | 6 archivos / 16 tests verdes (8 nuevos: `emulators.test.ts` y `firebase-admin-emulator.test.ts`) |
| `npm run lint` | 0 errores, 262 warnings (igual que al llegar) |
| `npm --prefix functions run lint` | verde |
| `npm --prefix functions run build` | verde (`lib/` = 3 archivos) |
| `git ls-files functions/lib` | vacío |
| Secretos en diff + sin trackear | ninguno (solo un comentario que menciona `sk_live_`) |

**Prueba de punta a punta (árbol principal, 04:55–05:05):** `npm run emu` + `npm run emu:seed` + `npm run dev:emu`.
En Chrome (contexto aislado) se entró con `superadmin@ranoro.test` por el formulario del emulador: `/dashboard`
mostró «¡Hola, Sara!», ingresos del día $3,730.00, 3 servicios activos y 2 alertas de stock; `/servicios` listó la
orden `EMU-0003` (Chevrolet Aveo 2015 - EMU-003). `/s/emu-svc-entregado` (acción de servidor con Admin SDK) mostró el
servicio sembrado aunque `.env.local` trae la llave de producción. Red capturada con DevTools (54 peticiones
fetch/xhr/websocket/preflight) y `performance.getEntriesByType('resource')` (92 recursos):

```
http://localhost:3000                                                          75
https://api.iconify.design/logos.json                                           1   (íconos)
http://127.0.0.1:9100/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key
http://127.0.0.1:9100/identitytoolkit.googleapis.com/v1/accounts:lookup?key=demo-api-key
http://127.0.0.1:8181/google.firestore.v1.Firestore/Listen/channel?database=projects/demo-ranoro/...   14
hosts *.googleapis.com: 0 · apariciones de ranoro-jm8l0: 0 · apariciones de la apiKey real (AIza…): 0
```

(La primera corrida, antes de sustituir la `apiKey`, mandaba la clave web real como `?key=` al emulador local; nunca
salió de `127.0.0.1`, pero se cambió por `demo-api-key` para no dejar rastro del proyecto real.)

**Carriles (worktrees temporales con `git worktree add --detach` en `/tmp/ranoro-lb-carriles`, con los archivos de
este corte copiados porque aún no están commiteados):**

```
$ CARRIL=c1 CARRIL_IDX=1 bash scripts/dev/carril.sh crear
node_modules de .: al día
node_modules de functions: al día
carril c1 (crear): Next :3001 · auth :9110 · firestore :8191 · storage :9309
$ CARRIL=c2 CARRIL_IDX=2 bash scripts/dev/carril.sh crear
carril c2 (crear): Next :3002 · auth :9120 · firestore :8201 · storage :9319
$ … sincronizar (ambos)   → mismos puertos, sin npm ci, exit 0
$ … quitar (ambos)        → borrado: firebase.carril.json · borrado: .env.development.local · exit 0; otra vez: exit 0
CARRIL_IDX=7 → «CARRIL_IDX debe ser 1, 2, 3 o 4 (llegó '7')…» exit 1 · CARRIL_IDX vacío → exit 1
modo «borrar» → uso, exit 2 · en el árbol principal → «… es el árbol principal, no el worktree de un carril» exit 1
lock de functions cambiado + node_modules raíz ausente → «npm ci en .» y «npm ci en functions», exit 0 (6.6 s)
git worktree remove (ambos) → quitados
```

Los emuladores del árbol principal (hub 4400, websocket 9150) y los del carril 1 (`--config firebase.carril.json`:
hub 4410, websocket 9161) corrieron **a la vez** sin chocar; la siembra del carril cayó en `:8191` (6 vehículos) y
`projects/ranoro-jm8l0` en ese emulador quedó vacío.

**Segunda ronda, con el gancho final** (tras el verificador; worktrees nuevos en `/tmp/ranoro-lb-carriles2`):

```
crear/sincronizar c1 → node_modules de .: al día con su lock · node_modules de functions: al día con su lock
  carril c1: Next :3001 · proyecto demo-ranoro-c1 · auth 127.0.0.1:9110 · firestore 127.0.0.1:8191 · storage 127.0.0.1:9309
crear/sincronizar c2 → carril c2: Next :3002 · proyecto demo-ranoro-c2 · auth :9120 · firestore :8201 · storage :9319
.env.development.local == .env.production.local
versión de date-fns alterada en functions/node_modules/.package-lock.json → «npm ci en functions»
.gitignore sin firebase.carril.json → «… no está en .gitignore … (no escribí nada)» exit 1, ningún archivo creado
emuladores c1 y c2 a la vez → hub 4410 y 4420; hub-demo-ranoro-c1.json y hub-demo-ranoro-c2.json separados
siembra en ambos → :8191 demo-ranoro-c1 = 6 vehículos · :8201 demo-ranoro-c2 = 6 · :8191 demo-ranoro = 0 · :8191 ranoro-jm8l0 = 0
quitar c1 y c2 → borrado: firebase.carril.json, .env.development.local, .env.production.local · exit 0
```

Con el árbol de este corte copiado al worktree del carril 1, `npm run dev:emu` levantó Next en `:3001` (cargó
`.env.development.local, .env.local, .env`), no tocó `AGENTS.md`, y en Chrome se entró con el superadmin: el dashboard
mostró los mismos datos sembrados y la red fue `127.0.0.1:9110` (`key=demo-api-key`) y `127.0.0.1:8191`
(`projects/demo-ranoro-c1`), sin nada hacia `:8181`/`:9100`/`:9299` del árbol principal ni hacia `*.googleapis.com`;
`/s/emu-svc-entregado` (Admin SDK) leyó del emulador del carril. Al terminar se apagaron Next y todos los emuladores,
se cerraron las pestañas, se quitaron los worktrees y no quedó nada escuchando en los puertos usados.

## Verificador independiente (Opus)

Refutó por medición las 7 afirmaciones del corte (cliente, Admin SDK, gancho, `emu.sh`, siembra, `next.config` y
login). Sin bloqueantes; confirmó el resto con citas de `node_modules` (p. ej. firebase-admin 14.6 respeta las tres
`*_EMULATOR_HOST` si se asignan antes de instanciar; `verifyIdToken` acepta tokens del emulador sin firma) y arrancó
el emulador con un `firebase.carril.json` de `CARRIL_IDX=3`. Lo que encontró y cómo quedó:

| Hallazgo (menor) | Resolución |
|---|---|
| Adoptar un `node_modules` clonado con `npm ls --depth=0` no detecta versiones distintas a las del lock (pasa con 0) | El gancho compara cada versión de `package-lock.json` contra `node_modules/.package-lock.json`; probado |
| El Admin SDK en modo emulador no exigía `demo-*` y con ADC en la máquina Auth podía salir a la nube si faltaba `FIREBASE_AUTH_EMULATOR_HOST` | Candado `demo-*` en `getAdminDb()` y guarda en `getAdminAuth()`; 4 pruebas nuevas |
| El gancho escribía y después comprobaba el `.gitignore` | Ahora comprueba antes de escribir; probado |
| `getFunctions(app)` del dashboard queda fuera del emulador | Anotado (falla contra `demo-*`, nunca contra producción) |
| De paso: `next build/start` en un carril no cargaría `.env.development.local` y usaría la llave de producción | El gancho escribe también `.env.production.local` |
| De paso: todos los carriles compartían `demo-ranoro` y el hub se registra por proyecto | projectId propio `demo-ranoro-cN` |
| De paso: el parser de `emu.sh` no quitaba comillas ni aceptaba `export K=V` | Corregido; probado aislado (sin ejecución de `$(…)`) |
| De paso: `agentUpgrade: false` también apaga el aviso de vulnerabilidades de Next | Se acepta; `npm audit` cubre eso (0 vulnerabilidades hoy) |

## Regresiones conocidas de esta base (auditoría `wf_07779df4-b85`) y qué corte del plan grande las arregla

| Hallazgo | Qué es | Corte |
|---|---|---|
| FIN-08 + FIN-03 | Doble conteo en Movimientos | 4 |
| FIN-09 | El corte del día puede cerrar en ceros | 4 |
| FIN-V02 | Regresión de finanzas (detalle en la auditoría) | 4 |
| POS-18 | Regresión del punto de venta (detalle en la auditoría) | 10 |
| AUTH-V03 | La regla de `users` deja fuera a los usuarios legacy (doc cuyo id no es el uid; `useAuth` los busca por correo pero `getUserData()` de las reglas lee `users/$(request.auth.uid)`) | 13 y 15 |

**Esta base NO se shipea sola.**

## Decisiones tomadas en el corte (técnicas y reversibles)

1. **No bloquear por el paquete de 03:26:39.** La regla del plan bloquea ante cambios posteriores a 02:44 en
   `package.json`; ese paquete es el cierre de la misma sesión (contenido = lo que el plan describe), quedó 10 s antes
   de la recompilación de 03:26 que el plan ya conocía, y no hubo nada más en 80 minutos.
2. **Admin SDK sin credenciales en modo emulador** (ver §4).
3. **`apiKey` ficticia en modo emulador** (ver la prueba de punta a punta).
4. **Formulario de login solo-emulador** para que el QA automatizado entre sin el popup de Google.
5. **`agentRules: false` y `experimental.agentUpgrade: false`** en `next.config.mjs` (ver §8).
6. **`CARRIL_IDX` 1–4** en el gancho; **UI del emulador apagada**, **projectId `demo-ranoro-cN`** y
   **`.env.production.local`** en los carriles.
7. **Limpieza de `functions/lib` en disco** (`clean` + `build`) para que los huérfanos no se suban en el próximo deploy.

## Lo que el plan grande debe saber

- Declarar en sus reglas comunes «**Preparar carril:** `bash scripts/dev/carril.sh`». Con eso cada carril levanta
  `npm run emu`, `npm run emu:seed` y `npm run dev:emu` en sus puertos. **Solo `dev:emu`**: `npm run dev` fija `-p 3000`
  (Next lee el puerto de la línea de comandos antes que de `.env*`), choca entre carriles y en el árbol principal
  apunta a producción (verificación Opus del coordinador).
- El commit de este corte debe incluir las eliminaciones **staged** de `functions/lib/*`.
- En modo emulador el botón «Actualizar» del dashboard llama la callable `forceGenerateDashboardStats` de
  `dashboard.service.ts`; el emulador de functions no se levanta, así que fallará (contra `demo-ranoro`, nunca contra
  producción).
- Siembra: con el rol Técnico, la pantalla de administración sale vacía porque las reglas le niegan `sales`, caja,
  `dailyCuts`, `purchases` y `fixedMonthlyExpenses` (lo que las reglas prevén; no se tocaron).
- npm 12 bloquea los scripts de instalación que no están en `allowScripts` (`@firebase/util`, `protobufjs`,
  `fsevents`); no rompió nada en estas pruebas.
- La base cambió dependencias: functions usa ahora `firebase-admin` ^14.6 y `firebase-functions` ^7.4 en Node 24, y
  se quitaron los `overrides` de `postcss`/`uuid` (raíz y functions). `firebase-functions` 7.4 admite admin 14 y
  `npm audit` da 0 vulnerabilidades en raíz y en functions (medido al cerrar).

## Estado del ship

- **Commit:** pendiente; lo hace el coordinador del plan tras verificar (rutas explícitas, sin push).
- **Gates:** los seis en verde (tabla de arriba).
- **PENDIENTE ship — y NO se shipea sola.** El primer ship debe esperar a que el plan grande cierre al menos los cortes
  4, 10, 13 y 15. Cuando toque: App Hosting (push a `main`) antes que reglas más duras; `npm run ship` ya corre ambos
  typecheck y despliega con `--project ranoro-jm8l0`.
