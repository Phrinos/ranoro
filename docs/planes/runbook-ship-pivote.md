# Runbook del ship del pivote Durango (plan `2026-12-15-durango-carroceria`)

**Escrito:** 16-dic-2026, Corte 20 (acta 020). **Lo corre el dueño.** Ninguna sesión de IA shipea, despliega ni corre
`--aplicar` contra producción.

**Qué sube:** los cortes 1 a 21 del plan (actas 001–021), en `main` y sin push: el remoto `Prueba-Git/main` sigue en el
ship del 17-sep-2026 (`f0f2d7e91`). Es front (App Hosting), dos Cloud Functions, reglas de Firestore y Storage, índices
con TTL y datos que preparan los scripts del dueño. El estado del gate está en §0.

**Reglas para todo el runbook**
- **Nunca `npm run ship` crudo.** Mete al commit todo lo que haya en el árbol (`git add -A`) y despliega reglas, índices
  y functions de un jalón, sin el orden de abajo ni las preguntas de borrado.
- **Los scripts se corren desde la raíz del árbol principal**, nunca desde un carril. La llave de producción sale de
  `.env.local` (`FIREBASE_SERVICE_ACCOUNT_KEY`); el `projectId` sale de `.firebaserc`.
  - `medir-finanzas`, `medir-ordenes-cobro`, `medir-integridad-ordenes`, `rellenar-fecha-entrega` y
    `seed-workshop-config` **no tienen guarda de carril**: desde un carril irían a producción sin avisar.
  - `seed-workshop-config` y `medir-integridad-ordenes` usan las credenciales de `gcloud auth application-default` si
    no hay llave.
- Todo script que escribe corre en **simulacro** por defecto. Se revisa el simulacro, después se corre con `--aplicar`
  y al final otro simulacro, que debe dar 0 pendientes.
- Todos aceptan `--revertir <archivo>`. Los de las actas 007, 009 y 012–015 imprimen la línea de reversa completa.
  `rellenar-fecha-entrega`, `marcar-credito-pos`, `cancelar-citas-vencidas`, `sincronizar-ultimo-servicio` y
  `seed-workshop-config` solo imprimen la ruta del informe o del respaldo: hay que anotarla.
- Informes y respaldos van fuera del repo, a `~/ranoro-informes/` o a `RANORO_INFORMES_DIR`.
  - Unos se escriben con permisos 0600 y otros no. `rellenar-fecha-entrega`, `cancelar-citas-vencidas` y
    `sincronizar-ultimo-servicio` usan los permisos por defecto.
  - `seed-workshop-config` escribe en `informes/` dentro del repo (ignorada por git), y su respaldo lleva el contacto
    interno.
  - Varios respaldos llevan datos personales o fiscales: no se comparten ni se suben.
- Autor de todo lo que escriben los scripts: `claudio` / «Cambios de Claudio».

## 0. Gate GO / NO-GO

Resultado del `ship-check` del Corte 20: ver «Gate GO / NO-GO» del acta 020, que guarda las cifras. Se resume así:

- **NO-GO hasta la revisión del abogado (D17).** Sin ella no se publica el aviso de privacidad ni los términos con la
  regla del anticipo (§1.1).
- Lo técnico (typecheck, lint, tests y build de functions) quedó verde al cierre del Corte 20, y el diff no lleva
  secretos.
- Pasa a GO cuando el abogado aprueba los textos de §1.1 (o el dueño acepta publicarlos tal cual, por escrito) y los
  pasos de §1 quedan hechos.

## 1. Días previos (producción sigue con el código viejo)

### 1.1 Revisión legal (D17) — bloquea el ship
Archivos que revisa el abogado (o el dueño con él):
- `src/app/(site)/legal/privacidad/page.tsx`: aviso de privacidad (responsable, domicilio y correo de D17), con los
  datos de «Cotiza con fotos».
- `src/app/(site)/legal/terminos/page.tsx`: términos del sitio.
- `src/lib/constants/legal-text.ts`: textos legales de la hoja de servicio y del portal (firma de recepción y entrega).

Puntos que pidieron los cortes:
- La regla del anticipo (D30–D31): 50 %; se devuelve completo si aún no se pidió la pintura y se retiene si ya se pidió.
  Sale de `DEPOSIT_TERMS`.
- Los 7 días hábiles cuentan desde el ingreso del vehículo (D8).
- La garantía de 6 meses (D9) cuenta «a partir de la entrega». Está redactada dos veces, en `terminos/page.tsx` y en
  `WARRANTY_CONDITIONS` de `legal-text.ts`: decidir una redacción.
- Medios electrónicos: enlace propio por orden, firma y confirmación de citas en el portal.
- Jurisdicción en Durango y la lista de datos fiscales.
- Plazo de conservación de las solicitudes descartadas y de sus fotos (ARCO; acta 011).

### 1.2 Respaldos, llaves y ficha
1. **Export completo de Firestore**, a un bucket de respaldos del mismo proyecto:
   `gcloud firestore export gs://<bucket-de-respaldos>/ranoro-<AAAA-MM-DD> --project=ranoro-jm8l0`.
2. **Rotar la llave local `functions/serviceAccountKey.json`**: se subió con los deploys de functions anteriores al
   15-dic. Desde el Corte 1, `firebase.json` › functions › `ignore` la excluye. Crear la llave nueva y borrar la vieja
   en IAM. Si es la misma cuenta de `FIREBASE_SERVICE_ACCOUNT_KEY` de `.env.local`, actualizar `.env.local` antes de
   correr los scripts.
3. **Google Business Profile** con la dirección de Durango. Hay que confirmar la ortografía «Catalino» (D2) o «Catarino»
   (la de Google). Si la ficha «Ranoro» que ya existe es del taller, pasar su URL a una sesión para `sameAs` y `hasMap`
   (acta 008).
4. Dar el visto bueno a las imágenes del sitio (`public/images/sitio/*-v2.webp` y las 4 de oficio `*-v1.webp`, acta 022).

### 1.3 IAM de Storage (C1V-STO-IAM-01) — hacerlo ANTES de desplegar `storage.rules`
`storage.rules` consulta Firestore. Sin este rol, tras el ship **nadie sube fotos** (órdenes, logo, «Cotiza con fotos»).
El CLI lo pide solo en una terminal interactiva: con `--non-interactive`, sin TTY o desde un agente de IA se lo salta en
silencio. Darlo antes no cambia nada mientras las reglas vivas no consulten Firestore.
```bash
PN=$(gcloud projects describe ranoro-jm8l0 --format='value(projectNumber)')
gcloud projects add-iam-policy-binding ranoro-jm8l0 \
  --member="serviceAccount:service-${PN}@gcp-sa-firebasestorage.iam.gserviceaccount.com" \
  --role="roles/firebaserules.firestoreServiceAgent" --condition=None
# Verificación: debe imprimir esa cuenta de servicio
gcloud projects get-iam-policy ranoro-jm8l0 --flatten="bindings[].members" \
  --filter="bindings.role=roles/firebaserules.firestoreServiceAgent" --format="value(bindings.members)"
```

### 1.4 Mediciones base (solo lectura; guardar la salida para comparar después)
```bash
node scripts/medir-finanzas.ts
node scripts/medir-ordenes-cobro.ts
node scripts/medir-integridad-ordenes.ts
node scripts/medir-pos.ts
node scripts/medir-vehiculos.ts
node scripts/medir-portal-agenda.ts
```
- En `medir-ordenes-cobro`, revisar «Entregado sin pagos» y «estado abierto con movimientos de caja»: cobrar o cancelar
  esas órdenes después del ship duplicaría o no revertiría caja. Lo que haya que corregir va con un script en simulacro.
- En `medir-finanzas`, revisar las órdenes entregadas sin `deliveryDateTime`, los MSI de 9 a 24 y «Entregado con pagos».

### 1.5 Datos que van ANTES del ship (simulacro → revisar → `--aplicar` → simulacro en 0)
1. **Copia de sueldos a `private/hr`** (acta 015). Sin esta copia, la nómina y Personal salen en «—» tras el ship.
   ```bash
   node scripts/migrar-sueldos-hr.ts
   node scripts/migrar-sueldos-hr.ts --aplicar
   node scripts/medir-finanzas.ts   # debe decir «campo viejo sin hr: 0»
   ```
   Un caso «hr distinto» se pisa solo con `--aplicar --forzar --ids <uid>` y con el OK del dueño. Los «inválidos» se
   corrigen a mano en Personal.
2. **Roles y usuarios** (acta 013): `agenda:view` y `agenda:manage` al Asesor, y los usuarios heredados copiados a
   `users/{uid}`.
   ```bash
   node scripts/sanear-usuarios-roles.ts            # leer el bloque C
   node scripts/sanear-usuarios-roles.ts --aplicar
   node scripts/sanear-usuarios-roles.ts            # debe dar «Plan: 0 rol(es) … · 0 usuario(s)»
   ```
3. **Permisos de flotilla a vehículos, en modo aditivo** (acta 007, D15). Conserva los `fleet:*` porque el front viejo
   aún los pide. `--rol <id>` sirve para ensayar con un solo rol.
   - Antes, decidir si el Técnico conserva Vehículos (acta 007).
   - Con el código nuevo, sin `vehicles:view` deja de ver `/vehiculos`. Si debe verlo, darle `vehicles:view` en
     Usuarios › Roles después del ship.
   - No destruye datos: se puede decidir más tarde.
   ```bash
   node scripts/migrar-roles-fleet.ts
   node scripts/migrar-roles-fleet.ts --aplicar
   ```
4. **Placas normalizadas** (acta 007):
   ```bash
   node scripts/normalizar-placas.ts
   node scripts/normalizar-placas.ts --aplicar --limit 2
   node scripts/normalizar-placas.ts --aplicar
   ```
   La placa «AA » queda «AA»: corregirla a mano.
5. **Fecha de entrega, solo el simulacro** (acta 004): `node scripts/rellenar-fecha-entrega.ts`. Revisar las muestras
   y las órdenes sin fecha posible (no inventa ninguna). El `--aplicar` va después del ship (§3.4), para cubrir también lo que el
   código viejo entregue hasta esa noche.

### 1.6 Árbol listo (en la raíz del árbol principal, la misma noche)
```bash
git status --short                       # sin cambios ajenos (otra sesión, basura)
git log --oneline Prueba-Git/main..main  # los commits del plan, del Corte 1 al 20
npm ci && npm --prefix functions ci
npm run typecheck && npm run typecheck:functions && npm test && npm run lint \
  && npm --prefix functions run lint && npm --prefix functions run build
```
Si `git status` muestra algo que no es del plan, resolverlo antes de seguir. El `git push` sube solo lo commiteado,
pero no debe ir nada a medias.

## 2. Ventana nocturna (en este orden)

1. **Índices** (antes que el código; los nuevos se suman):
   ```bash
   firebase deploy --project ranoro-jm8l0 --only firestore:indexes
   ```
   - Crea `serviceRecords(vehicleId, status, serviceDate desc)`, `quoteRequests(status, createdAt desc)` y la política
     TTL de `rateLimits.expireAt`.
   - Va a ofrecer borrar 8 índices que ya no están en el repo: 4 de flotilla, `spaAppointments`,
     `serviceRecords(status, serviceDate asc)`, `appointments(status, updatedAt)` y
     `cashDrawerTransactions(type, date)`. **Decir NO**: el de `drivers` lo usa el cron de flotilla, que sigue vivo
     hasta el paso 4. Se borran después (§4.3).
   - Esperar a que los nuevos estén `READY`:
     `gcloud firestore indexes composite list --project=ranoro-jm8l0 --format="table(name,state)"`. Sin el de
     `quoteRequests`, el buzón `/solicitudes` falla.
2. **Código:** `git push Prueba-Git main` y esperar al 100 % del rollout de App Hosting (backend `studio`, nodejs24;
   consola › App Hosting, o el skill `apphosting-rollout-verify`). Abrir `https://ranoro.mx` y `/login` y comprobar que
   ya sale el sitio nuevo.
3. **Datos del taller** (acta 002), justo tras el 100 %:
   ```bash
   node --env-file=.env.local scripts/seed-workshop-config.ts
   node --env-file=.env.local scripts/seed-workshop-config.ts --aplicar
   node --env-file=.env.local scripts/seed-workshop-config.ts   # 0 pendientes
   ```
   Deja `workshopConfig/main` con Durango y los flags apagados (`features.mecanica` y `features.facturacion` en `false`,
   `serviceLine` carrocería), y muda el contacto interno a `settings/workshopContact`. Reversa:
   `--revertir informes/<respaldo>.json --aplicar`.
4. **Functions:**
   ```bash
   npm --prefix functions run clean     # que no viaje un stats-cron.js viejo en functions/lib
   npm run deploy:functions
   firebase functions:list --project ranoro-jm8l0
   ```
   - **Decir SÍ** a borrar `generateDailyRentalCharges` **y** `generateDailyVehicleStats` (flotilla retirada; el plan solo
     nombraba la primera).
   - `functions:list` debe mostrar solo `generateDashboardStats` y `forceGenerateDashboardStats`, en nodejs24 (hoy
     corren en nodejs20).
5. **Reglas de Firestore y Storage**, en una terminal interactiva, tecleado por el dueño (no desde un agente de IA ni
   con `--non-interactive`):
   ```bash
   firebase deploy --project ranoro-jm8l0 --only firestore:rules,storage
   ```
   - Si pregunta «Cloud Storage for Firebase needs an IAM Role to use cross-service rules. Grant the new role?», decir
     **SÍ**. Ya se dio en §1.3; repetir allí la verificación si hay duda.
   - Las reglas vivas de Storage se leen del release `firebase.storage/ranoro-jm8l0.firebasestorage.app` (consola ›
     Storage › Reglas). El MCP de Firebase lee el bucket legado y engaña.
   - Van después del código: son más estrictas y el front viejo no las cumpliría.
6. **Humo inmediato:**
   - entrar con Google en Chrome de escritorio y en Safari de iPhone, con la consola abierta (CSP);
   - subir una foto a una orden como Técnico;
   - abrir `/solicitudes` como Asesor;
   - en el tablero, «Recalcular gráficas» (`forceGenerateDashboardStats`): regenera `system/dashboard_stats` con la
     utilidad sin IVA.

## 3. Después del ship (misma noche o al día siguiente; cada uno en simulacro primero)

1. **Facturación** (acta 014). Primero el front, ya hecho en §2.2:
   ```bash
   node scripts/sanear-facturacion.ts
   node scripts/sanear-facturacion.ts --aplicar
   node scripts/sanear-facturacion.ts   # 0 en todo
   ```
   - Quita los `mock_inv_*` y crea `cfdiInvoices` de los CFDI reales del código viejo.
   - Borra de `settings/billing` el usuario, la contraseña y la llave de prueba de Facturapi. Esa parte no tiene reversa.
   - Si el simulacro dice que había contraseña guardada, **rotar la contraseña de la cuenta de Facturapi**.
2. **Copias públicas** (actas 012 y 021, D34). Primero borrar, después limpiar; los dos modos no se combinan:
   ```bash
   node scripts/limpiar-copias-publicas.ts --borrar-sin-acceso              # simulacro: «sin acceso: ~431»
   node scripts/limpiar-copias-publicas.ts --borrar-sin-acceso --aplicar --limit 5
   node scripts/limpiar-copias-publicas.ts --borrar-sin-acceso --aplicar
   node scripts/limpiar-copias-publicas.ts --borrar-sin-acceso              # «Se borrarían: 0»
   node scripts/limpiar-copias-publicas.ts                                  # limpiar las vigentes
   node scripts/limpiar-copias-publicas.ts --aplicar
   node scripts/medir-portal-agenda.ts                                      # comparar con §1.4
   ```
   - El último simulacro debe decir «Se borrarían: 0». Si avisa «sin respaldo posible, se quedan: N», esas N copias no
     se borran por diseño.
   - **Guardar el respaldo JSON del borrado**: 43 de esas copias llevan la firma del cliente y el respaldo es su único
     registro. Reversa: `--revertir <respaldo.json> --aplicar`.
3. **Catálogo de carrocería** (acta 009):
   ```bash
   node scripts/seed-carroceria.ts
   node scripts/seed-carroceria.ts --aplicar
   node scripts/seed-carroceria.ts   # 0 pendientes
   ```
4. **Fechas y mantenimiento** (actas 004 y 018), en este orden:
   ```bash
   node scripts/rellenar-fecha-entrega.ts --aplicar          # tras revisar el simulacro de §1.5
   node scripts/rellenar-fecha-entrega.ts                    # escribe 0
   node scripts/sincronizar-ultimo-servicio.ts
   node scripts/sincronizar-ultimo-servicio.ts --aplicar
   node scripts/cancelar-citas-vencidas.ts                   # --dias 30 por defecto
   node scripts/cancelar-citas-vencidas.ts --aplicar
   ```
   Después, otra vez «Recalcular gráficas» en el tablero: las estadísticas filtran por `deliveryDateTime`, y las órdenes
   que acaba de fechar no entran hasta el cron de las 00:05.
5. **Vehículos y permisos** (acta 007):
   ```bash
   node scripts/normalizar-placas.ts --aplicar               # otra vez: atrapa lo del front viejo
   node scripts/migrar-roles-fleet.ts --quitar-retirados
   node scripts/migrar-roles-fleet.ts --aplicar --quitar-retirados
   node scripts/medir-vehiculos.ts
   ```
6. **Punto de venta** (acta 010): `node scripts/medir-pos.ts` para comparar con §1.4.
   - `scripts/marcar-credito-pos.ts` solo si aparece crédito viejo; hoy hay 0.
   - En la app, con conteo físico: ajustar los 11 productos con stock negativo (Inventario › Ajustar stock) y fusionar
     las 4 categorías repetidas.
   - En Usuarios › Roles, dar `pos:delete_sale` al Asesor (D25: cancela las ventas del día con motivo; hoy solo lo
     tiene el Superadministrador).
   - Cancelar una de las 37 ventas viejas con renglones sin `inventoryItemId` avisa que no se restauró stock: ese stock
     se ajusta a mano.
7. **Opciones:** revisar Opciones › Ticket, porque el formato que vivía en el navegador del admin no se migra. En Mi
   Taller, capturar el teléfono y el WhatsApp cuando existan (D3; hasta entonces no hay botón).
8. **IP de «Cotiza con fotos»** (acta 011). Mandar una solicitud real desde `/cotiza` con un navegador normal, sin
   `curl`, proxy ni extensiones. En los logs de App Hosting buscar `[cotiza] solicitud recibida` y leer `xffEntradas`:
   - **2**: correcto (cliente y balanceador).
   - **3**: todos los clientes comparten cupo. Es urgente: subir `TRUSTED_PROXY_HOPS` de `src/lib/client-ip.ts` a 2 y
     shipear.
   - **1**: un atacante cambia de cupo en cada envío y solo lo frena el tope global. Bajar `TRUSTED_PROXY_HOPS` a 0 y
     shipear.
   - En los dos casos hay que ajustar las dos pruebas que fijan la constante: `tests/unit/billing-policy.test.ts` y
     `tests/unit/quote-requests.test.ts`. El cambio también mueve el cupo de `/facturar`.
   - Cualquier otro valor: no tocar a ciegas; revisar la documentación del balanceador.
   Después, abrir la solicitud en `/solicitudes` como Asesor.
9. **QA manual:**
   - el Técnico cae en Órdenes, sin tablero ni dinero del día;
   - archivar a un usuario de prueba con su sesión abierta en otro navegador lo lleva a `/acceso-denegado`;
   - dos pestañas de la app en el mismo navegador siguen con sesión;
   - abrir dos o tres órdenes viejas con fotos (una foto de otro host la bloquea la CSP);
   - HSTS por https;
   - el Asesor no ve botones de borrar;
   - el portal de una orden entregada dice «Total · Anticipo recibido · Saldo al entregar»;
   - Opciones › Ticket › Imprimir en la térmica real del taller (80 mm). El ticket deja 2.3 mm de texto por lado:
     revisar que no se corte en una térmica de 72 mm imprimibles.
10. **Sesiones:** avisar al personal que todas las sesiones abiertas se cierran una vez (cambia el formato de la fecha
    de login, C1V-UX-01). La primera carga mueve la sesión a IndexedDB.
11. **Search Console:** verificar `https://ranoro.mx` y enviar `https://ranoro.mx/sitemap.xml`.

## 4. Diferido

1. **48 h después del ship: borrar los sueldos viejos de `users`** (acta 015). Después de este paso, el front viejo
   ya no tiene de dónde leer los sueldos (§5).
   ```bash
   node scripts/migrar-sueldos-hr.ts --borrar-originales
   node scripts/migrar-sueldos-hr.ts --borrar-originales --aplicar
   ```
   Con eso, `firestore.rules` ya no necesita proteger `monthlySalary` y `commissionRate` en `users`, y los tipos pueden
   soltarlos (acta 015; va al backlog, §7).
2. **Flotilla, solo por orden expresa del dueño** (acta 007, D15): con el cron ya borrado y 48 h sin cargos. El
   simulacro ya escribe el export completo, con datos personales, en `~/ranoro-informes/`.
   ```bash
   node scripts/medir-vehiculos.ts
   node scripts/exportar-y-borrar-flotilla.ts
   node scripts/exportar-y-borrar-flotilla.ts --aplicar [--incluir-campos-vehiculo]
   ```
   Reversa: `--restaurar <export.json> --aplicar`. Nunca borra docs de `vehicles`, caja ni `auditLogs`.
3. **Índices viejos:** con la flotilla exportada (o decidido conservarla sin cron), repetir
   `firebase deploy --project ranoro-jm8l0 --only firestore:indexes` y decir **SÍ** a los 8 borrados de §2.1.
4. **Antes de encender `features.facturacion`** (D16, acta 014), todo esto:
   - las reglas del repo ya desplegadas (§2.5): la regla vieja de `publicServices` deja listar las copias a cualquiera;
   - el domicilio fiscal y el CP de Durango del emisor, en el SAT y en Facturapi;
   - facturas de prueba con `sk_test_` de $500.00 y $104.00: el total del CFDI cuadra con el ticket y
     `invoices.list({ external_id })` devuelve `idempotency_key`;
   - el contador revisa la clave 78181501, las ventas de mostrador `isService`, «Tarjeta» como 04, el anticipo en un solo
     CFDI PUE a la entrega y la política de 48 h / $250;
   - el dueño revisa los textos del portal de facturación (D35: la orden se factura solo desde su enlace).

## 5. Rollback
Volver solo el front NO basta: el front viejo no cumple las reglas nuevas. Su guardado de órdenes escribe en
`publicServices` llaves que la regla nueva ya no admite, así que no podría crear órdenes. Se regresa todo junto:

1. **Front:** la revisión anterior de App Hosting (consola › Rollouts).
2. **Reglas, en el mismo paso:** `firestore.rules` y `storage.rules` del commit anterior (`f0f2d7e91`), desplegadas desde
   una copia de ese commit con `firebase deploy --project ranoro-jm8l0 --only firestore:rules,storage`.
3. **Functions:** las borradas no vuelven solas; se recrean con un deploy de `functions/` del commit anterior.
4. **Datos que el front viejo necesita:**
   - `migrar-roles-fleet --revertir <respaldo> --aplicar` si ya se corrió `--quitar-retirados` (el front viejo pide
     `fleet:edit` y `fleet:delete`);
   - `limpiar-copias-publicas --revertir <respaldo> --aplicar` si ya se borraron copias (el portal viejo las abría);
   - los sueldos: si ya se corrió `--borrar-originales` (§4.1), revertirlo con su respaldo, porque el front viejo los lee
     de `users`.
5. **Lo demás:** cada script tiene su `--revertir`, salvo la parte 3 de `sanear-facturacion` (secretos, sin respaldo por
   diseño). El export de §1.2 es la red de último recurso.

## 6. Decisiones abiertas del dueño (no bloquean el ship)
**Dinero**
- **Total menor que el anticipo** (acta 021): hoy la orden no se entrega. Se recomienda devolver el excedente con un
  movimiento de caja propio.
- **Cancelar una orden ya entregada con la pintura pedida** retiene el anticipo (D31 literal). Se recomienda anular la
  venta completa.
- **`En Taller` con solo el anticipo** arranca los 7 días sin pintura ni piezas. Se recomienda exigir los materiales
  listos, salvo «Registrar ingreso hoy» con motivo.
- **Comisión de terminal al cancelar** (acta 006): `cancelService` la revierte. Si el banco no la devuelve, se excluye
  `origin: 'card_fee'` de la reversa (una línea y su prueba).
- **Órdenes cobradas con «Crédito»** no crean cuenta por cobrar (actas 010 y 018). Se recomienda quitar «Crédito» de los
  métodos de pago de órdenes.
- **H29:** las comisiones del personal se calculan sobre el total con IVA. La propuesta es sobre el ingreso sin IVA o
  sobre la utilidad.
- **H16:** el Resumen muestra lo devengado y no lo cobrado; solo se cambió el rótulo.
- **H19:** el corte no tiene fondo de caja ni efectivo esperado.
- **H36:** el precio de la promo se queda al cambiar el tratamiento a reemplazo.

**Portal, copy y marca**
- **H10:** el portal de una orden cancelada no dice si el anticipo se devolvió o se retuvo (`depositOutcome` en la lista
  blanca).
- **Saldo de una orden entregada:** hoy dice «Saldo al entregar»; «Pagado al entregar» sería falso si el saldo se paga
  a crédito.
- **H35 (resuelto, acta 022):** sitio, admin, login, `/facturar`, OG e íconos ya usan el emblema oficial `RanoroLogo` (`825×211`, `#D12027`).
- **R6:** confirmar que el correo de contacto de `/facturar` (`BUSINESS`) es el correcto.
- **Robots:** los bots de entrenamiento de IA siguen permitidos (status quo).

**Flujo y permisos**
- **H04:** el autoguardado crea la cotización en silencio en `/servicios/nuevo` y consume un folio.
- **H05:** el `stageLog` omite las etapas intermedias.
- **H39:** el asesor no se entera del rechazo de la fecha de ingreso.
- **H45:** la bitácora del cambio de rol no dice el rol anterior ni el nuevo.
- **Fotos:** el Técnico puede borrar reportes de fotos (`photoReports` está en `TECHNICIAN_FIELDS`).
- **Vehículos para el Técnico:** decidir si conserva `vehicles:view` (ver §1.5.3) y validar la ampliación del mapa D15
  (acta 007).
- **Cliente congelado:** si la orden congela el nombre y el teléfono del cliente del día del servicio. Hoy guardar una
  orden vieja los reescribe con el dueño actual del vehículo (acta 003).
- **`archivedAt`:** si hace falta un campo que feche los archivados.

**Sitio y «Cotiza con fotos»**
- **App Check con reCAPTCHA Enterprise** en `submitQuoteRequest`: necesita una llave y tiene costo. Unas 17 IP llenan
  hoy el tope diario.
- **Aviso por correo** de las solicitudes nuevas.

**Datos de producción**
- Fusionar los 39 grupos de vehículos duplicados y las marcas RAM/Ram.
- `createdAt` está corrupto en las 796 órdenes y `updatedAt` en 131: ningún `orderBy('createdAt')` de órdenes sirve.

## 7. Pendientes técnicos tras el plan (backlog; ids propuestos, sin reservar)
- **Ya propuestos por los cortes 18 y 19.** Los `C18-*` vienen del acta 018. Los `C19-*` vienen del reporte del Corte
  19 en la bitácora del plan; los temas, del acta 019 («Pendientes técnicos para el Corte 20»).
  - `C18-STOCK-DUP`: el alta de insumo desde la compra suma dos veces el stock inicial.
  - `C18-VENCE-MIN`: falta el mensaje de fecha mínima de vencimiento en la compra de la orden.
  - `C18-HOOKS-4`: 4 reglas de `react-hooks` con 47 avisos.
  - `C18-ANY-55`: 55 `as any`.
  - `C19-SIDEBAR-FOCO`: H12 y H44 en `app-sidebar.tsx`.
  - `C19-SALE-CANCEL-TIPO`: a `SaleReceipt` le faltan `cancellationReason` y `cancellationTimestamp`.
  - `C19-COTIZA-REQID`: idempotencia de `submitQuoteRequest`.
  - `C19-ETAPA-TRAS-COBRO`: la etapa del formulario no se refresca tras «Entregar y cobrar».
  - `C19-VEHICULOS-PALETA`: unas 37 clases de paleta cruda en `vehicles-table.tsx`.
- **Dinero:** el movimiento de caja del saldo (`__pay_<i>`) no guarda el folio.
- **Reglas y seguridad:**
  - SHARED-10: regla `userId == auth.uid`;
  - tras el borrado de originales (§4.1), quitar `monthlySalary` y `commissionRate` de los campos inmutables de `users`
    en `firestore.rules`, y `monthlySalary?` y `commissionRate?` de los tipos;
  - `apis.google.com` falta en `connect-src` de la CSP (H43, ping muestreado);
  - un usuario archivado conserva hasta 1 h su token ya emitido (las reglas no miran `auth_time`).
- **Órdenes y portal:**
  - H23: el editor no recibe en vivo lo que guarda el Técnico;
  - H22: queda un `auditLog` aunque se descarte lo que mandó el Técnico;
  - `/s/no-existe` responde 200 por el streaming;
  - la pestaña vieja del portal no se refresca cuando falla una acción.
- **Facturación:** falta un caso de prueba de un enlace sin copia pública que falle si se quita `if (!copy.exists)` en
  `findOrderByLink` (acta 014).
- **Scripts y arnés:**
  - guarda de carril en `medir-finanzas`, `medir-ordenes-cobro`, `medir-integridad-ordenes`, `rellenar-fecha-entrega` y
    `seed-workshop-config`;
  - `partTypes` en el seed del emulador (CAT-17 y CAT-31).
