# Historial de cortes — Ranoro

Una línea por acta (≤ ~300 B): título, fecha, estado del ship y lo que deja abierto. El detalle está en el acta.

- `001-linea-base-y-emuladores.md` — Línea base verificada y emuladores por carril (15-dic-2026): commit del árbol de Antigravity, `functions/lib` fuera del repo, `npm run emu`/`emu:seed`/`dev:emu` y `scripts/dev/carril.sh`. **PENDIENTE ship; no se shipea sola** (regresiones → plan grande, cortes 4, 10, 13, 15).
- `002-fuente-unica-del-negocio-y-flags.md` — Fuente única del negocio (Durango), flags y catálogo de carrocería (15-dic-2026): `business.ts`, `src/lib/workshop/`, `bodywork.ts`, seed de `workshopConfig`. **PENDIENTE commit y ship**; el seed de producción lo corre el dueño.
- `004-caja-cortes-reportes.md` — Caja, cortes, reportes y cron (15-dic-2026): una definición del dinero sin IVA, contra-asientos, corte por método en CDMX, cron con `fixedMonthlyExpenses`. **PENDIENTE commit y ship** (Corte 20); medición de prod la corre el dueño.
