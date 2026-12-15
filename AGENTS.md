# Ranoro — instrucciones del proyecto

Sistema de gestión para un **taller mecánico en Aguascalientes, México** (Ranoro). Next.js 16 (App Router) + Firebase. Este archivo es la capa de **dominio**; las convenciones generales (idioma, estilo, árbol-siempre-verde, patrones Firestore/Next, secretos) viven en las convenciones globales y NO se repiten aquí. Historia de cortes: `docs/historial/INDEX.md` (abre solo el acta que necesites).

## Stack y deploy
- **Frontend:** Next.js 16 App Router (`src/app`), TypeScript strict, shadcn/ui + Radix, Tailwind, React Hook Form + Zod, framer-motion. Paquete npm se llama `ranoro`.
- **Backend:** Firebase. Firestore (rules en `firestore.rules`, indexes en `firestore.indexes.json`), Storage (`storage.rules`), Cloud Functions de cron en `functions/` (codebase `backend`, Node 24). `functions/lib/` NO se versiona: lo compila el `predeploy` de `firebase.json` (acta 001).
- **Hosting del Next:** **Firebase App Hosting** (`apphosting.yaml`, `maxInstances: 2`; la revisa el Corte 14 del plan durango-carroceria). App Hosting **reconstruye y despliega el front automáticamente con cada `git push` a `main`**. Proyecto Firebase: `ranoro-jm8l0` (`.firebaserc`).
- **OJO — sin `hosting` en `firebase.json`:** el bloque legacy (rewrite `** → nextServer`, una function que no existe) se quitó; `functions/src/index.ts` exporta crons y la callable `forceGenerateDashboardStats`, y el front lo sirve App Hosting. `firebase.json` › functions › `ignore` excluye llaves y `.env*` del paquete de deploy (`functions/` guarda una llave local ignorada por git). **Nunca** agregues `hosting` a un deploy.

### `npm run ship` (deploy completo)
**Estado (15-dic-2026):** la línea base del acta 001 NO se shipea sola (trae regresiones que arreglan los cortes 4, 10, 13 y 15 de `docs/planes/2026-12-15-durango-carroceria.md`); el ship va con el runbook de su Corte 20.
`npm run typecheck` + `npm run typecheck:functions` → `git add -A` → commit (asunto de `ship-msg`, si hay cambios) → `git push` (dispara App Hosting para el front) → `firebase deploy --project ranoro-jm8l0 --only functions,firestore:rules,firestore:indexes,storage` (lo que App Hosting NO cubre). Auxiliares: `deploy:rules`, `deploy:functions` (también con `--project`), `typecheck:functions`.
- El predeploy de functions corre `lint` + `build` (tsc). CI de GitHub (`.github/workflows/ci.yml`, push/PR a `main`): typecheck root y functions, lint root y functions, build de functions y `npm test` (vitest, `tests/**/*.test.ts`).
- `.env`, `.env.local`, `firebase-admin-key.json` están gitignored (no se pushean). Env de producción se inyecta por App Hosting / functions config, no por archivos.

### Emuladores y carriles (desarrollo; nunca producción)
- `npm run emu` (auth, firestore, storage; projectId `demo-ranoro`) → `npm run emu:seed` (`scripts/dev/seed-emulador.ts`, datos sintéticos; `superadmin|asesor|tecnico@ranoro.test`, contraseña `ranoro-emu-123`) → `npm run dev:emu` (Next con `NEXT_PUBLIC_USE_EMULATORS=1`; formulario de login solo-emulador). Puertos por `NEXT_PUBLIC_EMU_*` (`src/lib/emulators.ts`); en ese modo el Admin SDK ignora la llave de `.env.local` y exige projectId `demo-*` y `FIREBASE_AUTH_EMULATOR_HOST`.
- Gancho de carril: `scripts/dev/carril.sh crear|sincronizar|quitar` genera `firebase.carril.json`, `.env.development.local` y `.env.production.local` con puertos +10·N y projectId `demo-ranoro-cN` (`CARRIL_IDX` 1–4). `next.config.mjs` lleva `agentRules: false` y `experimental.agentUpgrade: false`: sin ellos `next dev` reescribe este archivo en cada arranque (acta 001).

## Arquitectura de datos
- **Capa de servicios:** `src/lib/services/*.service.ts` centraliza TODO el acceso a Firestore (no llamar `collection()`/`doc()` suelto desde componentes). Uno por dominio: `service.service.ts` (órdenes), `sale.service.ts` (POS), `inventory.service.ts`, `rental.service.ts` (flotilla), `cash.service.ts` (caja), `admin.service.ts` (usuarios/roles/auditoría), `agenda.service.ts`, `purchase.service.ts`, `personnel.service.ts`, `dashboard.service.ts`, `export.service.ts`. Barrel en `src/lib/services/index.ts`.
- **Tipos centrales:** `src/types/index.ts` (Vehicle, ServiceRecord, ServiceItem, Payment, SaleReceipt, Driver, InventoryItem, Appointment, AuditLog, User, AppRole…). Enums centralizados aquí (PaymentMethod, ServiceSubStatus, AppointmentStatus…). No dupliques uniones: si necesitas extender una, hazlo en este archivo.
- **Firebase clients:** `src/lib/firebaseClient.ts` (cliente), `src/lib/firebaseAdmin.ts` (admin SDK, solo server). Config en `src/lib/firebase.config.ts`.
- **Limpieza pre-write:** usar el helper de saneado (undefined→null, Date→ISO) antes de `setDoc`/`addDoc`/`updateDoc`.
- **Dinero:** `src/lib/money.ts` (`formatMXN`, IVA 16%), `src/lib/money-helpers.ts` (comisión de tarjeta, profit efectivo). Todo MXN, redondeo a 2 decimales.

## Auth, roles y permisos
- `src/hooks/useAuth.ts`: Firebase Auth + `onSnapshot` a `users/{uid}`. Auto-logout a medianoche; expulsa si el usuario está archivado. Se comparte por `AuthProvider` (`src/lib/contexts/auth-context.tsx`); gate de página con `src/components/auth/RequirePermission.tsx`.
- Roles en `appRoles` (Firestore), contexto en `src/lib/contexts/roles-context.tsx`, gate en `src/hooks/usePermissions.ts` y `src/lib/permissions.ts`. Permisos granulares por módulo (inventario, pos, servicios, flotilla, finanzas, admin…). **Gatea en UI y en el submit handler.**
- Server Actions: validar con `src/lib/server-auth.ts` (`requireActionAuth`, minRole). Nunca exponer secretos (Facturapi `sk_live_`) al cliente — viven en `settings/billing` (solo Superadmin) en Firestore.

## Reglas de negocio mexicanas (no obvias)
- **IVA fijo 16%** (`src/lib/money.ts`), no configurable.
- **Comisiones de tarjeta** netas (afectan profit) en `src/lib/money-helpers.ts`: contado 4.06%, y MSI escalonado (3/6/9/12/18/24 meses).
- **Facturación CFDI 4.0 vía Facturapi** (`src/lib/server/facturapi.ts`, server-only; `src/app/api/invoices/[id]/download`): credenciales en `settings/billing`. RFC/régimen validados con `src/lib/sat-catalogs.ts`. Portal público `/facturar` timbra sin login (server action). **Idempotente:** si ya hay `invoiceId`, no re-timbra (evita CFDI duplicado).
- **Flotilla:** la Cloud Function `generateDailyRentalCharges` corre **diario 15:00 hora CDMX** (`America/Mexico_City`) y genera `dailyRentalCharges` por conductor con vehículo asignado (`vehicle.dailyRentalCost`).
- **Zona horaria:** reportes/cortes siempre en `America/Mexico_City` con `date-fns-tz` (no UTC).

## Colecciones Firestore clave
`users`, `appRoles`, `vehicles`, `serviceRecords`, `publicServices` (copias desnormalizadas para el portal público sin login), `sales`, `inventoryItems`, `suppliers`, `purchases`, `serviceTypes`, `pricingGroups`, `drivers` + colecciones de flotilla (`dailyRentalCharges`, `rentalPayments`, `manualDebts`, `vehicleExpenses`, `fleetMonthlyBalances`), caja (`cashDrawerState`, `cashDrawerTransactions`, `dailyCuts`, `monthlyBalances`), `appointments`, `workshopConfig` (config pública del taller), `settings` (secretos: `billing`, `whatsapp-agent` — solo Superadmin), `auditLogs` (inmutable; reemplaza a Sentry), `systemStats`/`system` (agregados, solo Functions). Lista completa y permisos en `firestore.rules`.

## Integraciones externas
- **Facturapi** (CFDI), **Firebase Admin** (server actions/functions).

## Módulos (rutas bajo `src/app/(app)`)
`dashboard` (KPIs), `servicios` (órdenes: activos/historial/cotizaciones/[id]/nuevo), `punto-de-venta` (POS), `vehiculos`, `personal`, `usuarios` (roles/permisos), `facturacion`, `listadeprecios` (precios por grupo de vehículo), `flotilla` (conductores/vehículos de renta), `administracion` (finanzas/cortes), `agenda`, `opciones`, `ticket`. Rutas `[id]` son client con `useParams` + getDoc→onSnapshot.

## Sitio público y SEO
- `src/app/(public)`: `/` (landing, = `/landing`), `/facturar`, `/s/[id]` (servicio compartido). Metadata global + JSON-LD AutoRepair en `src/app/layout.tsx`. SEO técnico (robots, sitemap, llms.txt, OG) — ver trabajo en curso. Dominio público: `https://ranoro.mx`.
- `/login`, `/acceso-denegado` no deben indexarse.

## IA y WhatsApp — retirados (17-sep-2026)

Por decisión del dueño este repo **no usa Gemini/IA ni tiene módulo de WhatsApp** (bot, bandeja, envíos, recordatorios). No reintroducirlos sin pedido explícito. Los datos históricos `whatsapp-*` siguen en Firestore, cerrados por deny-by-default; el contacto público son enlaces `wa.me`. `settings/whatsapp-agent` sigue **excluido** del wildcard de `settings` en `firestore.rules`: guarda credenciales del bridge en producción; no quitar esa exclusión. Acta (sesión multi-repo): `../tigrefeliz/docs/historial/004-gemini-estandar-y-retiro-ia-multi-repo.md`.
