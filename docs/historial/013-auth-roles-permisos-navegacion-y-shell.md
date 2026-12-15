# 013 · AUTH, ROLES, PERMISOS, NAVEGACIÓN Y SHELL NUEVO (15-dic-2026)

**Estado:** construido y verde en el carril B (`plan/2026-12-15-durango-carroceria/B`). **PENDIENTE commit** (lo hace
el coordinador) y **PENDIENTE ship** (runbook del Corte 20). No escribió nada en producción: allí solo leyó metadatos de
`appRoles` y de `users` (rol y archivado; sin datos personales). El script `sanear-usuarios-roles` NO se corrió contra
producción, ni en seco: el clasificador del modo auto negó la conexión y quedó para el dueño. Corte 13 de
`docs/planes/2026-12-15-durango-carroceria.md`, riesgo alto (acceso). Decisiones D11, D12, D13, D26 y D28. Tuvo una
segunda vuelta pedida por el coordinador tras su verificador (ver «Segunda vuelta del coordinador»).

## Lo que pidió el dueño

Del plan, verbatim: «acceso correcto y estable para los tres roles, con el shell rediseñado.» Alcance: «`useAuth` con
`cancelled` y generación; expulsión solo por snapshot definitivo. `roles-context` con `rolesLoaded`. Sidebar y topnav
rediseñados con el sistema de diseño: `usePermissions`, estado activo, entrada `/solicitudes`, sin campana (D28), lo
mecánico detrás del flag. `usuarios/**` con los 3 roles fijos (D26). `personal/**`. Inicio por rol. Scripts para los
usuarios legacy y para dar `agenda:manage` al Asesor. `usePermissions` no truena con `role` o `name` ausentes
(C1V-AUTH-B01). El logout limpia la caché persistente de Firestore (`terminate` + `clearIndexedDbPersistence`) para que
otra sesión no vea documentos cacheados (C1V-SEC-CACHE-01). El cambio de la regla de `users` (lectura propia, regresión
heredada AUTH-V03) se entrega al Corte 15 y se anota en el acta.»

Criterios: un usuario archivado termina en `/acceso-denegado`; un `permission-denied` transitorio no expulsa; sin
«Acceso restringido» durante la carga; shell AA y responsive, con capturas en móvil y escritorio.

## Medición en producción (solo lectura, D20)

Con la herramienta de Firestore en solo lectura, enmascarando a `role` e `isArchived` (sin nombres, correos ni sueldos):
- `appRoles`: 3 documentos. `Superadministrador`, `Asesor` (trae `finances:view`, **no** trae `agenda:view` ni
  `agenda:manage`) y `Tecnico` **sin acento** (`dashboard:view`, `services:edit`, `services:view_history`,
  `services:view`).
- `users`: 6 documentos, todos con id de 28 caracteres (uid de Auth): 4 `Superadministrador`, 1 `Tecnico` activo (sin
  campo `isArchived`) y 1 `Tecnico` archivado. **Ningún Asesor** y **ningún usuario heredado** (id ≠ uid): la parte C del
  script debería salir en 0 en producción.

## Lo construido

### Sesión: expulsión solo con dato definitivo (AUTH-01, AUTH-24, SHARED-22, SHARED-V02, C1V-SEC-CACHE-01)
- `src/lib/auth/session-guard.ts` (nuevo, puro): `verdictFromRead` (una lectura de caché nunca expulsa; el servidor sin
  perfil o archivado expulsa) y `confirmAccess` (solo un `permission-denied` abre la revisión: renueva el token con
  `getIdToken(true)`; si Auth contesta `user-disabled`/`user-not-found`/`user-token-expired`/`invalid-user-token`
  expulsa; si no, relee con `getDocFromServer` y solo un segundo `permission-denied` expulsa; red y demás errores
  esperan). `retryDelayMs` 2/5/15/30 s.
- `src/hooks/useAuth.ts` reescrito: cada evento de `onAuthStateChanged` abre una «generación» (`genRef`); lo que llega
  de una generación vieja se descarta. `getDoc` primero y después `onSnapshot` con `includeMetadataChanges`; si la
  escucha falla se confirma con el servidor y se vuelve a escuchar con espera creciente. `endSession(destino)`: corta
  la escucha, `signOut`, `clearFirestoreCache()` y `window.location.replace` (la instancia de Firestore queda terminada,
  así que se recarga). Si Auth cierra la sesión por su cuenta (otra pestaña salió, cuenta deshabilitada o token
  revocado) también pasa por `endSession`: a `/acceso-denegado` si ocurrió mientras se renovaba el token para confirmar
  el acceso (`probingRef`), a `/login` si no. Sin perfil en `localStorage` (AUTH-16: se borra la clave vieja `authUser`
  al arrancar y al salir) y sin el respaldo por correo. Cierre al cambiar de día en CDMX intacto.
- `src/lib/firebaseClient.ts`: `clearFirestoreCache(timeoutMs = 3000)` hace `terminate(db)` +
  `clearIndexedDbPersistence(db)`. Deja una bandera en `localStorage` (`ranoro_firestore_cache_clear_pending`) antes de
  borrar; si el borrado no terminó, el siguiente arranque lo repite antes de cualquier lectura (se encola primero).
- `AppClientLayout`: sin sesión manda a `/login?next=…` con `window.location.replace` (recarga completa: si otra
  pestaña cerró la sesión, su borrado ya terminó esta instancia de Firestore).
- **Tras la revisión independiente** (detalle en «Revisión independiente: resultado»): sin `setPersistence` (la sesión
  vive en IndexedDB, igual en todas las pestañas); `endSession(destino, { signOut, keepUnsyncedWrites })` no llama
  `signOut` cuando Auth ya cerró la sesión; «Salir» espera la cola de escrituras con `flushPendingWrites()` (4 s,
  `waitForPendingWrites`) y, si no se vacía, pregunta; el cierre por cambio de día conserva la caché si la cola no se
  vació; una sesión que murió con la app cerrada (queda `ranoro_login_date` y Auth arranca sin usuario) también borra la
  caché; `isStaleSession` no expulsa a quien inició sesión hoy aunque quede guardado un día viejo; la bandera de borrado
  pendiente cuenta intentos y se suelta tras 3 arranques.
- **Segunda vuelta (coordinador):** el destino cuando Auth avisa «sin sesión» sale de `authEndedDestination` (puro, en
  `session-guard.ts`, junto con `LOGIN_PATH` y `ACCESS_DENIED_PATH`). «Salir», el cambio de día y la expulsión borran
  `ranoro_login_date` antes de cerrar la sesión, y la marca es común a todas las pestañas; si sigue ahí, la sesión la
  cerró Auth (cuenta deshabilitada, borrada o con sesiones revocadas) → `/acceso-denegado`, con la app abierta o cerrada.
  Sin la marca, otra pestaña salió → `/login`. Así el archivado con la app CERRADA (Auth recarga al usuario al arrancar y
  con `user-disabled` lo descarta sin decir el motivo) ya no termina en `/login`.
- `src/lib/auth/login-redirect.ts` (nuevo): `getSafeRedirectPath` (sacado de `login/page.tsx` y endurecido, AUTH-V04) y
  `signInErrorDestination` (`auth/user-disabled` → `/acceso-denegado`). El login y `EmulatorLoginForm` solo los llaman.

### Roles fijos y permisos (D26, AUTH-13, AUTH-15, AUTH-25, SEC-10, SHARED-21, C1V-AUTH-B01, C1V-UX-02, SHARED-V03)
- `src/lib/roles.ts` (nuevo, sin imports: lo cargan también los scripts por URL): `FIXED_ROLES`, `RULES_ROLE_NAMES`
  (texto exacto que aceptan las reglas, incluido `Tecnico` sin acento → `Técnico`), `STAFF_ROLES`, `ruleRoleOf`,
  `fixedRoleFromName` (sin acentos ni mayúsculas, para leer `appRoles`), `findRoleDoc`, `isSuperAdminRole`,
  `ROLE_DESCRIPTIONS`, `ROLE_BADGE_VARIANT`.
- `src/hooks/usePermissions.ts`: `permissionsFor(user, roles)`. Solo cuenta un `users.role` que las reglas reconocen
  (con otro texto las reglas niegan todo, así que la interfaz tampoco ofrece nada); Superadministrador tiene todo; Asesor
  y Técnico, lo de su doc de `appRoles`. Nunca truena con `role`, `name` o `permissions` ausentes o de otro tipo.
  `usePermissionsState()` añade `ready`, `failed` y `retry`.
- `src/lib/contexts/roles-context.tsx`: `loaded` con la primera lista utilizable (ignora la caché vacía), reintentos
  1/3/10/30 s tras un error y `failed` tras 3 fallos. `adminService.onRolesUpdate` pasa `fromCache` y `onError`.
- `src/components/auth/RequirePermission.tsx`: nunca niega antes de `ready` (spinner); con `failed` ofrece «Reintentar»;
  «Volver al inicio» lleva al inicio del usuario; sin ningún módulo, «Cerrar sesión»; `redirectToHome` manda al inicio
  en vez del aviso.
- `src/lib/server-auth.ts` usa `ruleRoleOf` y `STAFF_ROLES` de `roles.ts` (misma lista que las reglas).
- `src/lib/permissions.ts` (SHARED-02): se quitaron del catálogo los 4 permisos que ningún código evalúa
  (`admin:view_audit`, `reports:view`, `reports:export`, `reports:view_payroll`); `normalizePermissions` los mapea a nada.
  Los otros 30 sí se evalúan (medido con un barrido de literales en `src/`). Las páginas que el hallazgo listaba sin gate
  ya lo tienen (el tablero en este corte; servicios, vehículos y lista de precios desde cortes anteriores).

### Menú y shell (D11, D13, D28; SHARED-20, AUTH-26, AUTH-06, SHARED-05, SEC-05, SHARED-11, PIVOT-28)
- `src/lib/navigation.ts` (nuevo, sin React): catálogo único del menú en tres secciones (sin título / «Ventas y dinero»
  / «Equipo»), con permisos por ítem, `requiresFlag` (Lista de precios solo con `features.mecanica`), `pausedWithoutFlag`
  (Facturación «· en pausa» sin `features.facturacion`), `activeNavItemId` (un solo ítem activo: ruta exacta con su
  `?tab=`, con la pestaña por defecto de la página si no trae; luego ruta exacta; luego subruta de un ítem `prefix`),
  `homeHref` (inicio por rol) y `NEW_ORDER_ACTION`. Cotizaciones e Historial apuntan a `/servicios?tab=…` y se
  despliegan bajo Órdenes solo cuando Órdenes o uno de ellos está activo. Entrada `/solicitudes` (la ruta llega con el
  Corte 11).
- `src/components/layout/app-sidebar.tsx` reescrito según `docs/diseno/direcciones-2026-12-15/A-App-claro.dc.html`:
  columna blanca de 232 px (`w-sidebar`) fija en escritorio (≥ `lg`), `<Wordmark/>` que lleva al inicio, botón grafito
  «Nueva orden», ítem activo `bg-sidebar-accent` con barra de marca `shadow-[inset_3px_0_0_hsl(var(--brand))]`, tarjeta
  del usuario abajo con «Mi perfil» y «Salir». En móvil y tableta: barra superior clara de 56 px con menú en panel
  lateral (`Sheet`) y botón «+» de nueva orden; sin barra inferior. Sin campana: se borró
  `src/components/layout/NotificationBell.tsx` (D28; además nunca podía disparar). Usa `usePermissionsState()`: el
  cálculo de permisos ya no se duplica.
- `src/lib/leave-guard.ts` (nuevo) + una escucha en `src/hooks/useAutosave.ts`: con cambios sin guardar, cada enlace del
  menú, el wordmark, «Nueva orden», «Mi perfil» y «Salir» preguntan antes de salir (la navegación interna no dispara
  `beforeunload`). Pendiente que dejó el Corte 3.
- Consecuencias del shell sin barra superior en escritorio: `src/components/layout/tabbed-page-layout.tsx` y el
  encabezado del editor (`servicios/components/editor/service-editor.tsx:215`, una clase) pasan de `sticky top-14` a
  `top-14 lg:top-0`. La pestaña activa de `TabbedPageLayout` deja el rojo (D11: el rojo no va en controles) y usa
  `bg-card`.
- `src/lib/constants/app.ts`: fuera `defaultSuperAdmin` (sin importadores). `placeholderAppRoles` ya no existía.

### Inicio por rol y tablero (FIN-07, SHARED-02)
- El tablero (`/dashboard`) exige `finances:view` con `redirectToHome`: quien no lo tiene (el Técnico) va a su inicio
  sin ver «Acceso restringido» y sin abrir los listeners de ventas que le daban `permission-denied`. Inicio: tablero si
  lo ve; si no, el primero de Órdenes, Agenda, Punto de venta, Vehículos; si no, el primer ítem de su menú.
  Superadministrador y Asesor → `/dashboard`; Técnico → `/servicios?tab=activos`. El login sigue mandando a
  `/dashboard` y el tablero redirige (el login es del Corte 8).
- Opciones (CAT-28): la pestaña sale de `?tab=` en cada render; una pestaña inexistente o no permitida cae en la primera.

### Usuarios y personal (agente frontend-next, revisado aquí) (D26, AUTH-04, AUTH-11, AUTH-18, AUTH-20 a AUTH-23, AUTH-28, AUTH-V03, AUTH-V05, SEC-06, PIVOT-39)
- Editor de roles limitado: una tarjeta por rol fijo; Superadministrador de solo lectura; Asesor y Técnico editan
  permisos en un diálogo agrupado (`adminService.saveRolePermissions` solo escribe `permissions`, filtrados al catálogo;
  si falta el doc lo crea con el nombre canónico). Roles viejos aparte («Roles que ya no se asignan»), borrables solo
  sin usuarios y con confirmación. `saveRole` y `updateUserProfile` borrados.
- Formulario de usuario: sin contraseña (el acceso es con Google; al crear se usa una aleatoria), selector con los tres
  roles fijos (`z.enum(FIXED_ROLES)`), aviso si el rol guardado no lo reconocen las reglas. Guardas puras en
  `usuarios/lib/user-rules.ts`: nadie se archiva ni se quita el Superadministrador a sí mismo, y nadie archiva ni degrada
  al último Superadministrador activo (UI y handler). Solo el Superadministrador guarda y archiva.
- `usuarios/[id]` y `personal/[id]`: `getUserById` → `notFound()` → `onUserUpdate` (el listener no decide el 404).
  `syncFirebaseAuthUser` devuelve `{ ok, uid | error }` (Next oculta el mensaje de las excepciones en producción): reusa
  una cuenta de Auth huérfana solo si no existe `users/{uid}`; un registro heredado sin cuenta da un mensaje claro.
- Personal: «Nuevo» lleva a `/usuarios/nuevo` (solo Superadministrador); `personnel.service.ts` borrado; `use-staff-data`
  solo lee `users`; comisiones con su hook por mes CDMX (`subscribeDateRange` + `mxMonthRange`), carga y error con
  «Reintentar». El cálculo no cambió (AUTH-19 es del Corte 18). Pestañas de ambos módulos desde la URL.
- Corrección del QA: el selector de rol quedaba en «Seleccionar rol…» con cualquier usuario (el agente copió el
  `typeof field.value === 'number'` de los campos numéricos); ahora `value={field.value ?? ''}`.
- **Segunda vuelta:** las guardas de `user-rules.ts` también corren en el servidor (`guardOnServer` en
  `usuarios/actions.ts`, con rol y archivado leídos por el Admin SDK): `setUserArchivedAuthAction` no deshabilita ni
  revoca si es autoarchivo o el último Superadministrador activo y devuelve `{ success: false, error }` (la pantalla avisa
  y no escribe el archivado); `syncFirebaseAuthUser` al editar no acepta quitarse el Superadministrador a sí mismo ni al
  último activo. `personal/[id]` ya no truena sin `name` («?» y «Sin nombre»).

### Script de producción `scripts/sanear-usuarios-roles.ts` (agente data-migration, solo emulador)
Partes: **A** agrega `agenda:view` y `agenda:manage` al Asesor si no los trae (solo agrega); **B** cuenta usuarios por
rol exacto y archivados; **C** migra usuarios heredados (doc id ≠ uid) a `users/{uid}` cuando hay cuenta de Auth con su
correo y no existe el destino; el viejo queda archivado con marcas `migrated*`. Dry-run por defecto, `--aplicar`,
`--solo agenda|usuarios`, `--revertir <respaldo>`; respaldo e informe 0600 en `~/ranoro-informes`, precondiciones en cada
escritura, `auditLogs` de «Cambios de Claudio» en el mismo lote, idempotente, sin datos personales en consola ni informe.
Probado en el emulador `demo-ranoro-c13-script` con 7 roles y 11 usuarios sembrados a mano (duplicados, sin `name`,
`Tecnico`, correo con mayúsculas, conflictos, sin cuenta, sin correo, correo repetido): dry-run, aplicar, segunda
corrida 0/0, reversa en seco y real (vuelve campo por campo), reversa que respeta ediciones posteriores y guardas que
abortan antes de conectarse. **No se corrió contra producción.**

## Verificación

### Gates (árbol del carril B)
- `npm run typecheck` → 0 errores. `npm run typecheck:functions` → 0 errores.
- `npm test` → **49 archivos, 787 pruebas verdes** (6 archivos / 62 pruebas de emulador omitidos, como siempre).
- `npm run lint` → 0 errores (31 avisos previos en archivos ajenos); `eslint` sobre los archivos del corte: limpio
  salvo un aviso previo en `service-editor.tsx:124` (no es la línea tocada).
- `npm --prefix functions run lint` y `npm --prefix functions run build` → verdes (el corte no toca `functions/`).

### Pruebas nuevas
- `tests/unit/shell-auth.test.ts` (32): `session-guard` (caché nunca expulsa; servidor archivado/inexistente expulsa;
  `permission-denied` pasajero no; cuenta deshabilitada sí; red espera; `isStaleSession`), `roles.ts`, `permissionsFor`
  (rol ausente, de otro tipo, `Tecnico` de producción, rol no reconocido), menú (ids, permisos del catálogo, ítem activo
  en 18 URLs, flags, inicio por rol, cada ítem pide lo mismo que su página), `leave-guard` y grep-gates del shell y de la
  sesión.
- `tests/unit/usuarios-acciones.test.ts` (9, con dobles del Admin SDK; reemplaza a `usuarios-alta.test.ts`): el alta que
  reusa una cuenta de Auth huérfana con contraseña la cambia por una aleatoria, la rehabilita y revoca sus sesiones; la
  creada con Google no recibe contraseña; con usuario del taller es duplicado. Guardas del servidor: autoarchivo, último
  Superadministrador (archivar y cambiar rol), quitarse el rol a sí mismo; restaurar no pasa por la guarda.
- `tests/unit/use-auth.test.ts` (8): `useAuth` real con un React falso (un render, efectos a mano) y dobles de Firebase.
  Archivado según el servidor → `/acceso-denegado` con `signOut` y caché borrada; archivado leído de caché no expulsa;
  Auth cierra la sesión mientras se renueva el token → `/acceso-denegado` sin `signOut`; app cerrada con el día guardado
  → `/acceso-denegado`; otra pestaña salió → `/login`; nunca hubo sesión → no navega; día anterior → `/login` esperando
  la cola; «Salir» sin red y sin confirmar no sale.
- `tests/unit/require-permission.test.ts` (8): `RequirePermission` con `renderToStaticMarkup` y dobles: sin `ready` (con
  o sin el permiso) o sin sesión espera; listo con permiso muestra el contenido; sin permiso, el aviso con su inicio; con
  `redirectToHome` espera la redirección; sin módulos ofrece salir; roles caídos ofrecen reintentar.
- `tests/unit/login-redirect.test.ts` (33): `?next=` leído con `URLSearchParams` como en el login: `%09`, `%0A`, `%0D`,
  `%7F`, `%C2%85`, `%5C`, `/\`, `//`, `%2F%2F`, esquemas (`https:`, `HTTPS:`, `javascript:`, `data:`), doble codificación (`%252F`,
  `%2509`, `%255C`), `/.//`, `/%2e//`, `/a/..//`, espacio y vacío vuelven a `/dashboard`; las rutas internas pasan y
  ninguna salida cambia de origen. `signInErrorDestination`, `authEndedDestination` y un gate de que el login y el
  formulario del emulador llaman al helper.
- `tests/unit/usuarios-personal.test.ts` (13, del agente): guardas de último Superadministrador y autoarchivo,
  `permissionsToSave`, `legacyRoles`, `tabFromParam`, esquema con `z.enum`.
- `tests/unit/permissions.test.ts`: la aserción del menú de vehículos ahora lee `src/lib/navigation.ts`.
- **Mutaciones** (copia en `/tmp`, sin git; todas restauradas): 12 sobre `session-guard`, `roles`, `usePermissions`,
  `navigation`, `useAutosave`, `leave-guard`, `firebaseClient` y `useAuth`. Atrapadas 11; la que sobrevivió (`>=` en el
  desempate de `activeNavItemId`) es equivalente: el catálogo no tiene empates. Una primera versión del gate de caché
  dejaba pasar quitar el `clearIndexedDbPersistence` del logout (encontraba la otra llamada); se endureció. Las 6 del
  agente (guardas, catálogo, roles viejos, pestaña, `z.enum`) también atrapadas. Segunda ronda, sobre los arreglos de la
  revisión: 12 mutaciones (volver a poner `setPersistence`, `signOut` cuando Auth ya cerró, quitar la detección de la
  sesión muerta con la app cerrada, la pregunta al salir sin red, el `if (synced)`, el `keepUnsyncedWrites` del cambio
  de día, la regla de `lastSignInDay`, el `revokeRefreshTokens`, el `disabled: false`, la contraseña solo con proveedor
  `password` y el `waitForPendingWrites`): **12 atrapadas**. Tercera ronda (segunda vuelta del coordinador): 22
  mutaciones, entre ellas las dos que pidió el verificador (`DENIED → LOGIN` en la expulsión por veredicto y en la rama
  de «sin sesión»), `probing` o la marca apagados, el `!ready` de `RequirePermission`, su rama `failed`, la función
  vieja de `?next=` y cada chequeo nuevo, `signInErrorDestination` vacío, las llamadas del login y del emulador, y las
  dos guardas del servidor, más 4 sobre el chequeo de caracteres: **24 de 26 atrapadas**. Sobreviven dos equivalentes
  en `getSafeRedirectPath`: quitar `raw.startsWith('//')` y quitar el rechazo de `\`, porque `new URL` lee `\` como `/`
  y `//host` cambia el origen, que lo frena el chequeo de origen (los dos se dejan como defensa).

### Grep-gates (en `shell-auth.test.ts`)
- Shell (`app-sidebar`, `RequirePermission`, `AppClientLayout`, `tabbed-page-layout`) sin colores sueltos (`bg-black`,
  `bg-red-*`, `text-white`, hex, `rgba`): 0.
- `NotificationBell` y `defaultSuperAdmin` en `src/`: 0. `getItem(AUTH_USER_LOCALSTORAGE_KEY | 'authUser')`: 0.
- El menú usa `usePermissionsState` y no `normalizePermissions`, `useRoles` ni comparación exacta de rol.
- Logout: `await terminate(db); await clearIndexedDbPersistence(db);` y `signOut` seguido de `clearFirestoreCache()`.
- `setPersistence(` en `src/`: 0. La rama de sesión cerrada por Auth pasa `{ signOut: false }`; la cola se espera antes
  del `signOut` y «Salir» pregunta si no se vació.

### QA en navegador (emulador del carril `demo-ranoro-c3`, `npm run emu` + `emu:seed` + `dev:emu`)
- Superadministrador: menú completo; `/servicios?tab=historial` marca solo Historial (con Cotizaciones e Historial
  desplegados bajo Órdenes); Facturación «· en pausa»; Lista de precios oculta (flag apagado).
- Técnico (contexto aislado): menú con Órdenes, Solicitudes, Agenda, Vehículos e Inventario; el login a `/dashboard` lo
  deja en `/servicios?tab=activos` y un observador de mutaciones registró **0** apariciones de «Acceso restringido» en el
  camino (login, `/dashboard` directo con recarga completa). En `/usuarios` ve el aviso real con «Volver al inicio» →
  Órdenes.
- Asesor: inicio en el tablero; sin Usuarios ni Opciones; Personal visible (`finances:view`).
- **Archivado (criterio 1).** Primera corrida: **falló**: el Técnico terminó en `/login?next=…` sin pasar por
  `/acceso-denegado` y sin borrar la caché. Causa: «Archivar» deshabilita la cuenta de Auth; al renovar el token para
  confirmar, Auth cierra la sesión por su cuenta y el evento `null` llega antes que el error, así que la generación se
  descartaba y el layout redirigía. Arreglo: el evento `null` con sesión previa pasa por `endSession` (a
  `/acceso-denegado` si estaba confirmando el acceso). Segunda corrida: el log de Next muestra `GET /acceso-denegado` y
  luego `GET /login` (el redirect de 3.5 s de esa página, que es del Corte 8). En el navegador expulsado desapareció
  `firestore/[DEFAULT]/demo-ranoro-c3/main` de IndexedDB; en el del Superadministrador sigue.
- Archivado solo en Firestore (sin deshabilitar Auth, como lo dejaría un script): `GET /acceso-denegado` → `/login`.
- **Negación pasajera (criterio 2).** Reglas del emulador que niegan `users` durante 1.2 s (PUT a
  `emulator/v1/…:securityRules`) + un cambio al doc del Técnico, con la renovación del token demorada 3 s en el
  navegador: consola con «La escucha del perfil falló: permission-denied», 1 renovación de token, **sin recarga ni
  navegación**; después un cambio de nombre en su doc llegó al menú (la escucha se reanudó).
- Aviso de cambios sin guardar: en una orden con notas editadas, «Ventas» en el menú abre el `confirm`; al cancelar se
  queda con el texto; «Salir» con confirmación cierra sesión, va a `/login` y borra la caché.
- Encabezado pegajoso del editor en escritorio a `top: 0`; Opciones `?tab=inexistente` → Mi Taller, y un cambio de URL a
  `?tab=ticket` cambia la pestaña.
- Capturas: `docs/diseno/capturas-corte-13/` (escritorio Superadministrador en Historial y Asesor en una orden; móvil
  Superadministrador en Ventas y con el menú abierto).
- **Tras la revisión** (mismo emulador): con el código anterior, abrir una segunda pestaña del mismo navegador mandó a
  **las dos** a `/login` (reproducido). Con el arreglo: dos pestañas en `/servicios`, la segunda recargada, y la primera
  sigue consultando sin errores; «Salir» en una lleva a las dos a `/login` y la base de Firestore queda vacía (0
  documentos). Entrar por `/login` con `ranoro_login_date` de ayer ya no expulsa (queda el día de hoy). Sesión de Auth
  borrada con la app cerrada (25 documentos en caché) → al abrir `/servicios`: `/login`, sin base de Firestore y sin el
  día guardado. Sin red, un cambio de permisos queda en la cola (1 mutación) y «Salir» espera 4 s y pregunta; al
  cancelar se queda con sesión; con red la cola se manda (llegó al emulador) y «Salir» ya no pregunta. El permiso de
  prueba se devolvió en el emulador.
- **Segunda vuelta (archivado con la app cerrada, criterio 1).** Antes del arreglo: Técnico con sesión, app cerrada
  (pestaña en un estático), archivado desde el Superadministrador (Auth `disabled: true`, `isArchived: true`), al
  reabrir `/servicios` el log de Next mostró `GET /servicios` → `GET /login`; al reintentar en `/login`, «Correo o
  contraseña incorrectos» con `auth/user-disabled` en consola. Con el arreglo: `GET /servicios` → `GET /acceso-denegado`
  (sin día guardado y sin base de Firestore en IndexedDB) → `/login` por el redirect de 3.5 s; reintentar entrar →
  `GET /acceso-denegado`. Perfil sin `name` en `/personal/emu-asesor`: «?» y «Sin nombre», sin error. Emulador devuelto
  (Técnico restaurado desde la UI, nombre del Asesor repuesto).
- AA: el menú usa solo tokens medidos por `design-tokens.test.ts` (texto `#57534D` y tenue `#6B665F` sobre `#FFFFFF`,
  activo `#16161A` sobre `#F1EDE6`); áreas táctiles de 44 px en móvil (`min-h-touch`, `size-touch`).

### Revisión independiente: resultado
Verificador en Opus (`feature-dev:code-reviewer`), solo lectura, sobre todo el cambio contra el árbol principal. Nueve
hallazgos; cada uno se comprobó aquí antes de tocar código:

| # | Hallazgo | Veredicto | Qué se hizo |
|---|---|---|---|
| 1 | Alta: abrir otra pestaña saca a la primera (`setPersistence(local)` + migración de Auth a IndexedDB) | **Confirmado y peor**: salían las dos | Sin `setPersistence`; sin `signOut` cuando Auth ya cerró la sesión. QA de dos pestañas verde. |
| 2 | Selector de rol siempre vacío | Ya arreglado antes de la revisión (`value={field.value ?? ''}`) | — |
| 3 | Alta que reusa una cuenta huérfana con contraseña ajena | Confirmado en código (depende de que el registro por correo esté abierto) | Contraseña aleatoria si tiene proveedor `password`, `revokeRefreshTokens` y prueba. |
| 4 | «Salir» borra escrituras sin confirmar | Confirmado (QA: 1 mutación en cola sin red) | `flushPendingWrites()` antes del `signOut`; pregunta si no se vació; el cambio de día conserva la caché. |
| 5 | La bandera de borrado pendiente puede cerrar Firestore de otras pestañas en cada arranque | Plausible, poco probable | La bandera cuenta intentos; se suelta tras 3. |
| 6 | Sesión que murió con la app cerrada no borra la caché | Confirmado (QA) | Si Auth arranca sin usuario y queda `ranoro_login_date`, pasa por `endSession`. |
| 7 | «Solicitudes» da 404 en el carril B | Cierto en B; el plan lo pide en este menú y la ruta llega con el Corte 11 (carril C) | Nota de integración: no shipear B sin C. |
| 8 | Alta sobre una cuenta deshabilitada crea un usuario que no entra | Confirmado en código | El alta la rehabilita (`disabled: false`). |
| 9 | Sesión cerrada por Auth va a `/login` sin `?next=` | Cierto | Se deja así (decisión abajo). |

Nota del verificador también atendida: entrar directo por `/login` con un día viejo guardado expulsaba justo después de
entrar (existía antes del corte): `isStaleSession` compara también el día del último inicio de sesión.

### Segunda vuelta del coordinador
El verificador del coordinador (Opus) no halló defectos altos ni medios; dejó un criterio sin cerrar y hallazgos bajos:

| # | Pedido | Qué se hizo |
|---|---|---|
| 1 | Archivado con la app cerrada termina en `/login` (AUTH-01) | Reproducido en el emulador. `authEndedDestination`: con el día guardado → `/acceso-denegado`; el login manda `auth/user-disabled` a `/acceso-denegado` (`signInErrorDestination`). QA verde. |
| 2 | Ninguna prueba ata el destino de la expulsión ni el `ready` de `RequirePermission` | `use-auth.test.ts` y `require-permission.test.ts`; las mutaciones pedidas quedan atrapadas. |
| 3 | Redirección abierta en `?next=` (AUTH-V04) | Reproducida (`/%09/` y `/%0A/` → `https://evil.example/`). Helper en `src/lib/auth/login-redirect.ts` con 33 pruebas. |
| 4 | Guardas de último Superadministrador y autoarchivo solo en cliente | `guardOnServer` en `setUserArchivedAuthAction` y al editar el rol en `syncFirebaseAuthUser`, con pruebas. |
| 5 | `member.name.charAt(0)` truena sin nombre | `(member.name?.trim() \|\| "?")` y título «Sin nombre». |
| 6 | El acta pedía al Corte 15 que `users`/`appRoles` exijan Superadministrador para escribir | Ya está en `firestore.rules` (`users`: create/delete `isSuperAdmin()`, update del propio doc sin campos privilegiados; `appRoles`: write `isSuperAdmin()`). Corregido en «Pendientes». |

## Hallazgos del corte (estado por id)

| Id | Estado |
|---|---|
| AUTH-01, SHARED-V02 | Cerrado: archivado o sin perfil termina en `/acceso-denegado` con la app abierta, con la app cerrada y al reintentar entrar (medido en navegador, cuatro caminos). |
| AUTH-04 | Cerrado: «Nuevo» de Personal lleva a `/usuarios/nuevo`; sin `handleArchive` muerto. |
| AUTH-06, SHARED-05, SEC-05 | Cerrado: campana borrada (D28). Índices de `appointments`/`spaAppointments` que solo usaba: Corte 15. |
| AUTH-11 | Cerrado: Personal lee solo `users`; comisiones por mes CDMX con su hook. |
| AUTH-13, SEC-10 | Cerrado: tres roles fijos en `roles.ts`; UI, servidor y reglas usan el mismo texto exacto. |
| AUTH-15, SHARED-21 | Cerrado: el menú usa `usePermissionsState`. |
| AUTH-18 | Cerrado: los roles no se renombran ni se crean; solo se editan permisos de Asesor y Técnico. |
| AUTH-20, AUTH-21 | Cerrado (con el Corte 12): `personnel.service.ts` borrado, muertos de usuarios y personal fuera. |
| AUTH-22 | Cerrado: alta que reusa la cuenta huérfana sin perfil; errores como resultado; archivar solo con botón; guardas de último Superadministrador y autoarchivo también en el servidor. |
| AUTH-23 | Cerrado: `saveUser` sin `import()` dinámico; `createdAt` solo al crear. |
| AUTH-24, SHARED-22 | Cerrado: generaciones en `useAuth`. |
| AUTH-25, C1V-AUTH-B01 | Cerrado: `permissionsFor` no truena (pruebas). |
| AUTH-26, SHARED-20 | Cerrado: `activeNavItemId` con `?tab=` (prueba con 18 URLs). |
| AUTH-28 | Cerrado: sin contraseña en el formulario. El `console.log('[AUTH-AUDIT]…')` del login es del Corte 8. |
| AUTH-V03 | Parcial: script de migración listo (producción: 0 heredados medidos). La regla de lectura propia de `users` es del Corte 15. |
| AUTH-V04 | Cerrado: `getSafeRedirectPath` en `src/lib/auth/login-redirect.ts` rechaza controles, `\`, `//`, esquemas, diagonales codificadas y rutas que normalizan a `//host` (33 pruebas). |
| AUTH-V05 | Cerrado: `getUserById` → `notFound()` en usuarios y personal. |
| AUTH-V06, C1V-UX-02, SHARED-V03 | Cerrado: `ready`/`loaded`; 0 destellos medidos. |
| SHARED-02 | Cerrado: 4 permisos sin uso fuera del catálogo; el tablero gateado. |
| SHARED-11 | Cerrado: `defaultSuperAdmin` fuera (`placeholderAppRoles` ya no estaba). |
| SEC-06 | Cerrado para usuarios y personal (`error.tsx` + `not-found.tsx` alcanzable); los demás `[id]` ya los tenían. |
| CAT-28 | Cerrado: pestaña de Opciones desde la URL. |
| FIN-07 | Parcial: tablero gateado con `finances:view`. Los permisos finos de caja (`finances:manage_manual_entries`, `finances:delete_entries`) y las reglas son de los cortes 4/15. |
| PIVOT-28 | Cerrado (con el Corte 9): Lista de precios solo con `features.mecanica`; el texto de IA ya no estaba. |
| PIVOT-39 | Cerrado (con el Corte 7): colores de rol en un solo `RoleBadge` con los roles fijos; «Técnico» se conserva (renombrarlo obliga a cambiar reglas). |
| C1V-SEC-CACHE-01 | Cerrado: logout y expulsión borran la caché (medido en IndexedDB). |

## Decisiones tomadas (defaults técnicos reversibles)

- **La interfaz solo da permisos a un `users.role` que las reglas reconocen** (texto exacto). Antes normalizaba acentos y
  mayúsculas, así que un rol que las reglas niegan veía menú y botones que luego fallaban. `appRoles` sí se busca sin
  acentos (el doc de producción se llama `Tecnico`).
- **Expulsión**: solo con lectura del servidor (inexistente o archivado), con negación que persiste tras token nuevo y
  relectura del servidor, o con cuenta muerta al renovar el token. Lo demás espera y reintenta.
- **Logout = recarga completa** (`window.location.replace`): tras `terminate` la instancia de Firestore no sirve.
- **Inicio por permisos, no por nombre de rol**: tablero con `finances:view`; si no, Órdenes, Agenda, Punto de venta o
  Vehículos. El tablero redirige en vez de negar. Del login (Corte 8) solo se tocaron dos llamadas al helper.
- **Móvil**: barra superior + panel lateral; sin barra inferior (menos choques con los pies de página de cada módulo).
- **Hijos del menú** (Cotizaciones, Historial) solo se despliegan con Órdenes activo: el menú cabe en una laptop.
- **Entrada `/solicitudes`** con `services:view`, aunque la ruta llega con el Corte 11 (sin contador hasta entonces).
- **Aviso de salida** por un registro (`leave-guard.ts`) que alimenta `useAutosave`; `confirm` nativo.
- **`top-14 lg:top-0`** en los dos encabezados pegajosos que asumían la barra superior vieja (una clase en el editor,
  archivo del carril A; tras integrar el Corte 21, que lo fija solo en `xl`, el editor queda `xl:sticky xl:top-0`).
- **Catálogo**: se quitan solo los 4 permisos que nadie evalúa; el resto se queda.
- Del agente de usuarios: `syncFirebaseAuthUser` devuelve resultado en vez de lanzar; `legacyRoles` compara con
  `roleKey`; tipos locales (`SaveUserInput`, `SyncUserResult`) sin tocar `src/types/index.ts`.
- **Sesión de Auth en IndexedDB** (la de fábrica de `getAuth`), no en `localStorage`: al primer arranque tras el ship
  Auth mueve sola la sesión guardada; si en ese momento hay una pestaña vieja abierta, esa sale una vez.
- **Alta sobre cuenta huérfana**: contraseña aleatoria solo si tiene proveedor `password` (la creada con Google no la
  necesita), `revokeRefreshTokens` siempre y rehabilitación si estaba deshabilitada: el alta es la orden expresa del
  Superadministrador. Queda una ventana de hasta 1 h en la que un ID token ya emitido sigue valiendo (ver Corte 15).
- **Cola de escrituras al salir**: «Salir» espera hasta 4 s y pregunta con `confirm`; el cierre por cambio de día no
  pregunta y, si la cola no se vació, cierra sesión sin borrar la caché (la cola se manda en el siguiente acceso de esa
  persona); la expulsión no espera (las reglas negarían esas escrituras).
- **Sesión cerrada por Auth**: con el día guardado → `/acceso-denegado` (cuenta deshabilitada, borrada o revocada, con la
  app abierta o cerrada); sin él (otra pestaña salió) → `/login` sin `?next=`. Efecto aceptado: si el Superadministrador
  le cambia el correo a alguien, Auth revoca sus sesiones y esa persona verá «acceso denegado» una vez antes del login.
- **`?next=`**: solo rutas del mismo sitio; se rechazan también los controles y diagonales codificados en la ruta (una
  ruta interna legítima nunca los trae) y se devuelve la ruta normalizada por `URL`.
- **Guardas en el servidor**: leen rol y archivado de todos los `users` con `select` (son pocos). No cierran la carrera de
  dos Superadministradores que se quitan el rol a la vez: el rol lo escribe el cliente y las reglas no pueden contar.
- Del agente del script: los dos docs de un Asesor duplicado reciben los permisos; un Asesor sin arreglo de permisos no
  se toca; heredados archivados también se migran (siguen archivados); órdenes con el id viejo se cuentan pero no se
  reescriben.

## Runbook del Corte 20 y tareas del dueño

1. **Antes o junto con el ship**, desde `/Users/phrinos/Documents/Proyectos/ranoro` ya integrado:
   `node scripts/sanear-usuarios-roles.ts` (seco; leer el bloque C) → `node scripts/sanear-usuarios-roles.ts --aplicar`.
   Esperado con lo medido: A agrega `agenda:view`/`agenda:manage` al Asesor; B: 4 Superadministrador, 2 Técnico (1
   archivado); C: 0 heredados. Verificar con un segundo seco: `Plan: 0 rol(es) … · 0 usuario(s)`. Reversa:
   `--revertir ~/ranoro-informes/sanear-usuarios-roles-respaldo-<sello>.json` (seco y luego `--aplicar`).
2. Tras el ship, QA manual: entrar con el Técnico (debe caer en Órdenes, sin tablero); archivar a un usuario de prueba
   con sesión abierta en otro navegador (debe terminar en `/acceso-denegado`); abrir dos pestañas de la app en el mismo
   navegador (las dos siguen con sesión).
3. El Técnico de producción se llama `Tecnico` sin acento: funciona; al guardarlo desde `/usuarios` queda `Técnico`.

## Pendientes para otros cortes

- **Corte 15 (reglas):** lectura propia de `users/{uid}` para quien está activo (AUTH-V03), que hoy depende de
  `isActiveUser()`; sueldo y comisión a `users/{uid}/private/hr` (D26); índices de `appointments`/`spaAppointments` que
  solo usaba la campana. (Que `users` y `appRoles` exijan Superadministrador para escribir YA está en `firestore.rules`:
  `users` create/delete con `isSuperAdmin()` y update del propio doc sin `role`, sueldo, comisión, archivado, permisos ni
  funciones; `appRoles` write con `isSuperAdmin()`. No hace falta tocarlo.)
- **Corte 8 (login y acceso denegado):** `console.log('[AUTH-AUDIT]…')` en `src/app/login/page.tsx:32`; la página
  `/acceso-denegado` sigue roja y dice «cuenta de Google» (su redirect de 3.5 s a `/login` funciona con este corte);
  respetar `?next=` y no mandar a `/dashboard` por defecto si se quiere ahorrar el redirect del Técnico. **Debe
  conservar** en el login rediseñado: `getSafeRedirectPath(searchParams.get("next"))` de `@/lib/auth/login-redirect`
  para todo destino tras entrar (no reimplementarla), y en el `catch` de Google `signInErrorDestination(error)` →
  `router.replace(destino)` antes del aviso de error; lo mismo en `EmulatorLoginForm` (`signInErrorDestination(err)`).
  `login-redirect.test.ts` lo comprueba. El texto de `/acceso-denegado` debe servir también a una cuenta archivada o
  revocada (no solo «cuenta no registrada») y ofrecer volver a entrar.
- **Integración A+B+C / Corte 20:** el ítem «Solicitudes» (`/solicitudes`) da 404 hasta que entre el Corte 11 del
  carril C; no shipear B sin C.
- **Corte 15 (también):** tras revocar sesiones (archivar, alta sobre cuenta huérfana) un ID token ya emitido vale hasta
  1 h porque las reglas no miran `auth_time`; si se quiere cerrar esa ventana, compararlo en `isActiveUser()`.
- **Corte 11:** contador de solicitudes en el ítem `solicitudes` de `src/lib/navigation.ts` (la maqueta lo trae).
- **Corte 18:** `AppRoleName` con roles fantasma y `NavigationEntry` (ya sin uso) en `src/types/index.ts`; el `%` de
  comisión muestra `0.10000000149011612` en el formulario (dato del seed en float32; AUTH-19 trata la comisión).
- **Cortes 18 y 19 (hallazgos BAJOS del verificador Opus del coordinador, sin arreglar en este corte; el 18 decide y
  arregla, el 19 lo comprueba en el QA):**
  1. Falsos positivos hacia `/acceso-denegado`: `authEndedDestination` toma «sin sesión con el día guardado» como
     cuenta deshabilitada, y también pasa cuando se revoca el token sin archivar (cambio de correo desde Usuarios) o
     cuando el navegador borra la persistencia de Auth y deja `localStorage`. La página redirige sola a `/login` en
     3.5 s, pero su texto («no se encuentra registrada en nuestro directorio») es falso en esos casos.
  2. En esos mismos casos `endSession` borra la caché de Firestore sin esperar la cola de escrituras sin conexión
     (`{ signOut: false }` no pasa `keepUnsyncedWrites`): lo que estuviera en cola se pierde.
  3. Carrera del último Superadministrador: `guardOnServer` no es transaccional y el cliente escribe `role` o
     `isArchived` después, así que dos Superadministradores que se quitan el rol o se archivan a la vez pueden dejar 0.
  4. `isStaleSession` usa `metadata.lastSignInTime`, que es de la cuenta: si la misma cuenta entró hoy en otro equipo,
     la sesión de ayer de este equipo no se cierra al reabrir.
- **Cortes de módulo:** pestañas activas en rojo (`bg-red-700`) en `servicios/page.tsx:89`,
  `punto-de-venta/page.tsx:88`, `administracion/page.tsx:57`, `listadeprecios/page.tsx:212`,
  `vehiculos/components/vehicles-table.tsx:302` e `inventory-tab.tsx:268` (D11); el Técnico ve «COBRADO HOY» en la lista
  de Órdenes (`/servicios`).
- Ids nuevos propuestos (no registrados): ninguno.

## Integración con main (rebase del carril B)
- `src/app/login/page.tsx`: queda el diseño y el marcado del Corte 8 (línea A clara). `getSafeRedirectPath` tiene UNA
  sola implementación, la de `src/lib/auth/login-redirect.ts`; `src/lib/safe-redirect.ts` (del Corte 8) se borró y su
  prueba (`tests/unit/safe-redirect.test.ts`) importa el helper sin cambiar sus casos. Para cubrirlos, el helper ahora
  recorta los espacios de los extremos (`'  /agenda  '` → `/agenda`). El `catch` de Google desvía `auth/user-disabled` a
  `/acceso-denegado` antes del aviso del Corte 8. `login-redirect.test.ts` comprueba que solo hay una definición en `src/`.
- `service-editor.tsx`: el Corte 21 deja el encabezado fijo solo en `xl` (`xl:sticky`); con el shell de este corte, desde
  `lg` no hay barra superior, así que va `xl:top-0` (con `xl:top-14` quedaba un hueco de 56 px).

## Para AGENTS.md

- Roles: los tres fijos viven en `src/lib/roles.ts` (`FIXED_ROLES`, `ruleRoleOf`, `findRoleDoc`). La interfaz solo da
  permisos a un `users.role` que las reglas aceptan por texto exacto (incluido `Tecnico`); `appRoles` solo afina permisos
  de Asesor y Técnico. No crear ni renombrar roles.
- Permisos de página: `RequirePermission` espera a `usePermissionsState().ready` (nunca niega mientras cargan los
  roles); `redirectToHome` para páginas que un rol no debe ver (el tablero exige `finances:view`).
- Menú: único catálogo en `src/lib/navigation.ts` (permisos, flags, ítem activo con `?tab=`, `homeHref`). Un módulo nuevo
  se agrega ahí, con su página gateada con los mismos permisos (lo comprueba `shell-auth.test.ts`).
- Sesión: `useAuth` expulsa solo con dato definitivo (`src/lib/auth/session-guard.ts`); salir o ser expulsado pasa por
  `endSession` (borra la caché con `clearFirestoreCache()` y recarga; «Salir» antes espera la cola con
  `flushPendingWrites()`). No guardar el perfil en `localStorage` ni llamar `setPersistence` (abrir otra pestaña sacaba a
  todas).
- Encabezados pegajosos: `top-14 lg:top-0` (barra superior de 56 px solo debajo de `lg`; en escritorio el menú es una
  columna); uno fijo solo desde `xl` usa `xl:top-0`.
- Cambios sin guardar: una pantalla con edición registra `registerLeaveGuard` (ya lo hace `useAutosave`) y el menú
  pregunta antes de salir.
- Login: todo destino de `?next=` pasa por `getSafeRedirectPath` y todo error de inicio de sesión por
  `signInErrorDestination` (`src/lib/auth/login-redirect.ts`); no reimplementarlos en la página.
- Fin de sesión: `authEndedDestination` decide `/acceso-denegado` o `/login`; quien cierre la sesión a propósito borra
  antes `ranoro_login_date` (si no, se toma como cuenta deshabilitada).
- Usuarios: archivar y cambiar el rol pasan por `guardUserChange` en la pantalla y en el servidor (`usuarios/actions.ts`).
- Script `scripts/sanear-usuarios-roles.ts`: lo corre el dueño (seco, luego `--aplicar`), con reversa por respaldo.

## Estado del ship

- **Commit:** pendiente (coordinador). Archivos: ver el reporte del corte.
- **Gates:** typecheck root y functions, 787 pruebas (49 archivos), lint root y functions, build de functions: verdes.
- **Ship:** **PENDIENTE** (runbook del Corte 20). Orden: el script `sanear-usuarios-roles` antes o junto con el ship (el
  Asesor necesita `agenda:*` desde el Corte 12); las reglas nuevas de `users` (Corte 15) después de este front.
