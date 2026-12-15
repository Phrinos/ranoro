# Historial de cortes — Ranoro

Una línea por acta (≤ ~300 B): título, fecha, estado del ship y lo que deja abierto. El detalle está en el acta.

- `001-linea-base-y-emuladores.md` — Línea base verificada y emuladores por carril (15-dic-2026): commit del árbol de Antigravity, `functions/lib` fuera del repo, `npm run emu`/`emu:seed`/`dev:emu` y `scripts/dev/carril.sh`. **PENDIENTE ship; no se shipea sola** (regresiones → plan grande, cortes 4, 10, 13, 15).
- `002-fuente-unica-del-negocio-y-flags.md` — Fuente única del negocio (Durango), flags y catálogo de carrocería (15-dic-2026): `business.ts`, `src/lib/workshop/`, `bodywork.ts`, seed de `workshopConfig`. **PENDIENTE commit y ship**; el seed de producción lo corre el dueño.
- `004-caja-cortes-reportes.md` — Caja, cortes, reportes y cron (15-dic-2026): una definición del dinero sin IVA, contra-asientos, corte por método en CDMX, cron con `fixedMonthlyExpenses`. **PENDIENTE commit y ship** (Corte 20); medición de prod la corre el dueño.
- `003-editor-ordenes-integridad-datos.md` — Editor de órdenes: integridad de datos (15-dic-2026): `saveService` con mezcla de tres vías, tipo y descripción sin pisar, autosave validado, diálogos fuera del form. **PENDIENTE ship.** Abre: `createdAt` corrupto, copias públicas sobrantes, `next dev` roto (Corte 5).
- `006-ordenes-cobro-cancelacion-folio-permisos.md` — Órdenes: cobro, cancelación, folio y permisos (15-dic-2026): cobro transaccional idempotente, contra-asiento al cancelar, folio RNR del servidor, Técnico por Server Action. **PENDIENTE commit y ship** (Corte 20); medición de prod la corre el dueño.
- `007-retiro-de-flotilla-y-saneo-de-vehiculos.md` — Retiro de flotilla y saneo de vehículos (15-dic-2026): flotilla fuera (rutas, tipos, reglas, índices, 2 crons), permisos `vehicles:*`, placa normalizada, borrado bloqueado con órdenes. **PENDIENTE commit y ship** (Corte 20); scripts de roles, placas y flotilla los corre el dueño.
