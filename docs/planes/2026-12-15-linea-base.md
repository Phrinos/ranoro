# Plan: Línea base verificada y emuladores por carril

**Creado:** 2026-12-15 · **Repo:** ranoro · **Cortes:** 1 · **Coordinador:** esta sesión (la que escribió el plan)

> Contrato del plan. Lo escribe la sesión coordinadora con las respuestas del usuario (cuestionario previo) y NO se
> edita mientras corre, salvo para anotar en «Decisiones respondidas» la respuesta a un corte bloqueado, y eso SOLO con
> `scripts/anotar-plan.sh`. Lo que va pasando lo escribe `correr-corte.sh` en `2026-12-15-linea-base.bitacora.md`.
>
> Este plan es el paso previo del plan grande `docs/planes/2026-12-15-durango-carroceria.md` (3 carriles, 19 cortes):
> los carriles parten del último commit, así que primero hay que consolidar en `main` el árbol que dejó otra sesión
> y dejar los emuladores listos para que ninguna sesión pruebe contra producción.

## Reglas comunes

- **Commit:** lo hace el coordinador al cerrar el corte verificado, por rutas explícitas y sin push. **Autorizado por
  el dueño (D1)** aunque incluya trabajo de otra sesión: ese trabajo ES el objeto del corte.
- **Ship:** no. Esta línea base NO se shipea sola (trae regresiones que arreglan los cortes 4, 13 y 15 del plan grande).
- **Gates del coordinador:**
  ```bash
  npm run typecheck
  npm run typecheck:functions
  npm test
  npm run lint
  npm --prefix functions run lint
  npm --prefix functions run build
  ```
- **Sesiones:** modelo Opus 5.5 (lo fija el lanzador) · ultracode · esfuerzo de settings · tope US$200 por intento · 6 h
  máximo.
- **Si el corte se bloquea:** detener el plan y avisar.
- **Cierre del corte:** skill `cerrar-corte` (acta 001 en `docs/historial/`, INDEX y AGENTS.md ≤ 24,000 bytes).
- **Avisos:** escritorio y teléfono al terminar o detenerse.
- **Lo ajeno en el árbol:** ~106 cambios sin commit de una sesión de Antigravity (23:30–02:44 del 15-dic-2026):
  reglas endurecidas, acciones públicas de `/s`, functions, vitest + `tests/unit/*`, `.github/workflows/ci.yml`,
  `error.tsx`/`not-found.tsx`, `src/lib/server/facturapi.ts`, `src/lib/contexts/auth-context.tsx`,
  `src/components/auth/`, `ship` con typecheck y `--project`, actualización de dependencias, etc. **No se revierte nada
  de eso**; se verifica, se completa lo mínimo para que los gates pasen y se commitea.
- **Fuera de alcance:** cualquier arreglo de lógica de negocio (caja, órdenes, POS, flotilla, facturación, reglas):
  todo eso lo hace el plan grande. Aquí solo línea base + entorno.

## Decisiones respondidas

| # | Corte | Pregunta | Respuesta del usuario |
|---|---|---|---|
| D1 | 1 | ¿Qué hacer con los ~106 cambios sin commit de Antigravity? | Ya cerró: commitearlo como base verificada; no shipearlo solo. |
| D20 | 1 | ¿Pueden las sesiones leer Firestore de producción? | Sí, solo lectura (conteos y metadatos); nunca escribir, nunca `settings/*`, nunca datos personales en reportes. Para probar escrituras: emuladores. |

## Cortes

### Corte 1 — Línea base verificada y emuladores por carril
- **Objetivo:** que `main` contenga, verificado y con los gates en verde, el trabajo que dejó Antigravity, y que cada
  carril del plan grande pueda levantar Next y los emuladores de Firebase en sus propios puertos sin tocar producción.
- **Alcance:**
  1. Confirmar que el árbol está quieto (último cambio de código fuente 02:44; `functions/lib/*.js` se recompiló a
     las 03:26 y se va a destrackear). Si aparece un cambio posterior a las 02:44 en `src/`, `functions/src/`, reglas o
     `package.json`, **bloquear** y reportar (otra sesión sigue viva).
  2. Correr los gates. Arreglar lo mínimo para que pasen:
     - los 8 errores de ESLint medidos el 15-dic: `src/app/(app)/servicios/components/lists/history-list.tsx:177`
       (`no-unused-expressions`), `src/components/shared/PaymentDetailsDialog.tsx:75` (`no-useless-assignment`),
       `src/lib/services/admin.service.ts:139,164,195,216,237` (`preserve-caught-error`: agregar `{ cause }`),
       `src/lib/services/rental.service.ts:72` (`no-useless-assignment`; el archivo se borra en el plan grande, aquí
       solo el arreglo mínimo);
     - lo que falle de `npm test`, `typecheck:functions` o el lint/build de functions, con arreglo mínimo y anotado.
     Los warnings (263) NO se tocan aquí (los limpia el corte 18 del plan grande).
  3. `git rm -r --cached functions/lib` y `lib/` en `functions/.gitignore` (hallazgo FIN-28: había artefactos
     huérfanos compilados). Verificar que `firebase.json` sigue teniendo el `predeploy` que compila functions antes de
     desplegar; si no, reportarlo (no cambiar el deploy).
  4. Emuladores en el cliente: en `src/lib/firebaseClient.ts`, si `NEXT_PUBLIC_USE_EMULATORS === '1'`, conectar
     `connectAuthEmulator`, `connectFirestoreEmulator` y `connectStorageEmulator` una sola vez, con host y puertos
     tomados de `NEXT_PUBLIC_EMU_*` (defaults = los de `firebase.json`: auth 9100, firestore 8181, storage 9299). El
     Admin SDK (`src/lib/firebaseAdmin.ts`) ya respeta `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST` y
     `FIREBASE_STORAGE_EMULATOR_HOST`: verificarlo y documentarlo. En producción (sin la variable) nada cambia.
  5. `scripts/dev/seed-emulador.ts` (corre SOLO si `FIRESTORE_EMULATOR_HOST` está definido; aborta si no): datos
     sintéticos con autor `claudio` / «Cambios de Claudio»: un usuario por rol (Superadministrador, Asesor, Técnico)
     con contraseña conocida en Auth del emulador y su doc `users/{uid}`, `appRoles`, `workshopConfig/main` mínimo,
     ~6 vehículos, órdenes en cada estado (Cotizacion, Agendado, En Taller, Entregado, Cancelado), 3 ventas, 10 ítems
     de inventario y un día de caja. Ningún dato real.
  6. Scripts npm: `emu` (`firebase emulators:start --only auth,firestore,storage --project demo-ranoro` o el
     `--config` del carril si existe `firebase.carril.json`), `emu:seed` y `dev:emu` (Next con
     `NEXT_PUBLIC_USE_EMULATORS=1`). Usar un projectId `demo-*` para que el emulador nunca hable con la nube.
  7. Gancho de carril `scripts/dev/carril.sh crear|sincronizar|quitar` (lo invoca
     `/Users/phrinos/.claude/skills/orquestar-cortes/scripts/preparar-carril.sh` con `CARRIL`, `CARRIL_IDX` (1, 2, 3…),
     `CARRIL_WT` y `REPO_PRINCIPAL` en el entorno y el cwd en el worktree):
     - `crear` y `sincronizar`: `npm ci` en root y en `functions/` si el lock cambió o falta `node_modules`;
       generar `firebase.carril.json` (copia de `firebase.json` con los puertos de emuladores desplazados
       `+ 10*CARRIL_IDX`, UI apagada o en puerto propio) y `.env.development.local` con `PORT=3000+CARRIL_IDX`,
       `NEXT_PUBLIC_USE_EMULATORS=1`, los `NEXT_PUBLIC_EMU_*` y los `*_EMULATOR_HOST` del carril;
     - `quitar`: nada destructivo fuera del worktree (borrar solo esos dos archivos generados);
     - `firebase.carril.json` y `.env.development.local` en `.gitignore`;
     - idempotente; sale ≠ 0 con mensaje claro si algo falla; probado creando un worktree temporal en el scratchpad
       con `git worktree add`, corriendo `crear` y `quitar`, y quitando el worktree con `git worktree remove`.
  8. `docs/historial/INDEX.md` (nuevo) y el acta `docs/historial/001-linea-base-y-emuladores.md`, que lista además las
     regresiones que la auditoría (workflow `wf_07779df4-b85`) encontró en este árbol y qué corte del plan grande las
     arregla: FIN-08+FIN-03 (doble conteo en Movimientos) y FIN-09 (corte que puede cerrar en ceros) → corte 4;
     FIN-V02 → corte 4; POS-18 → corte 10; AUTH-V03 (regla de `users` deja fuera a los usuarios legacy) → cortes 13
     y 15; y que esta base NO se shipea sola.
  9. AGENTS.md: una línea en «Stack y deploy» sobre emuladores (`npm run emu`, `emu:seed`, `dev:emu`) y el gancho de
     carril, corregir lo que la base cambió (el `ship` ahora corre typecheck y usa `--project ranoro-jm8l0`; hay CI de
     GitHub con lint; vitest en `tests/`), y que siga ≤ 24,000 bytes.
- **Criterios de aceptación:**
  - los 6 gates del coordinador en verde (lint: 0 errores; los warnings pueden seguir);
  - `git ls-files functions/lib` vacío;
  - `npm run emu` + `npm run emu:seed` + `npm run dev:emu`: se inicia sesión con el usuario Superadministrador
    sembrado y el panel carga datos del emulador; en la consola de red no hay ninguna llamada a
    `firestore.googleapis.com` ni a `identitytoolkit.googleapis.com` del proyecto `ranoro-jm8l0` (con captura o log
    en el acta); sin la variable, el cliente apunta a producción como antes;
  - `scripts/dev/carril.sh crear` y `quitar` probados en un worktree temporal (salida en el acta), con puertos
    distintos para `CARRIL_IDX=1` y `2`;
  - `docs/historial/INDEX.md` con su línea 001 y el acta escrita;
  - el reporte lista TODAS las rutas para el commit (incluidas las ~106 de Antigravity, las borradas y las nuevas sin
    trackear), y nada queda corriendo (emuladores, Next).
- **Decisiones:** D1, D20.
- **Sesión:** defaults · ultracode · tope US$200.
- **Riesgo:** alto (commitea trabajo ajeno y es la base de todo el plan grande; el coordinador suma un verificador Opus).
- **Depende de:** —
- **Acta:** 001
