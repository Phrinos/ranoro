# 019 · QA CON NAVEGADOR REAL — HALLAZGOS Y ARREGLOS (15 y 16-dic-2026)

Acta hermana de [`019-qa-con-navegador-real.md`](019-qa-con-navegador-real.md). Abajo va **verbatim** el informe del workflow `qa-flujo` (corrida `c19A`, emulador `demo-ranoro-c2`), después el registro completo de los 53 arreglos (`fixes/index.tsv` de la corrida) y al final la revisión que hizo la sesión principal de las cuatro observaciones del humo. Los parches de cada arreglo viven fuera del repo, en `~/.claude/qa-runs/2026-12-15-durango-carroceria-A/c19A/fixes/<ID>.patch`, y se revierten uno por uno con `qa-fix.sh revert`.

> **Nota de la sesión principal:** el veredicto «NO listo» del informe se apoyaba en las cuatro observaciones del humo; las cuatro se revisaron después (sección final) y ninguna queda abierta como defecto bloqueante. Las tres decisiones de dinero siguen esperando al dueño.

---

## Informe del workflow: QA — toda la plataforma Ranoro Durango (enderezado y pintura): los 11 recorridos del Corte 19 del plan docs/planes/2026-12-15-durango-carroceria.md — c19A

Corrida del 15 al 16 de diciembre de 2026 en el **emulador** del carril A (`demo-ranoro-c2`, dev en http://localhost:3002). No se tocó producción (`ranoro-jm8l0`) y no se timbró nada. Son 6 recorridos (R1 a R6) que cubren los 11 puntos del Corte 19. Ninguno se cayó y ninguno quedó bloqueado.

Cifras: **49 hallazgos confirmados** (3 de severidad alta), 1 descartado y **51 arreglos aplicados** en el árbol de trabajo (46 del QA y 5 de la sesión principal). Quedan **10 propuestas que esperan tu OK** y 5 pendientes que pasan al Corte 20.

---

### Veredicto: **NO listo para publicar todavía**

Lo grave está arreglado. El autoguardado ya no acepta precios negativos (P03-1), el carrito de Nueva venta se ve en móvil (F01-1) y el doble toque ya no salta etapas (F01-2). Los cobros, anticipos, cancelaciones y caja cuadraron en todos los recorridos, sin duplicados.

Faltan tres cosas antes del ship:
1. **La prueba de humo final dejó cuatro observaciones sin verificar que tocan órdenes entregadas.** El portal sigue diciendo «Saldo $2,750» en una orden ya entregada y pagada. La etapa se queda en «9. Lavado» después de entregar (en R1 quedaba en Entrega). Una recarga del editor del Técnico terminó una vez en la lista de órdenes. Un doble clic muy rápido en /cotiza creó 2 solicitudes. Hay que revisarlas.
2. Faltan decisiones tuyas sobre dinero: comisiones con o sin IVA (H29), fondo de caja (H19) y anticipo devuelto o retenido en el portal (H10).
3. El plan dice que esta línea base no se publica sola: el ship va con el runbook del **Corte 20**.

---

### Arreglos aplicados

Todos están en el árbol de trabajo y **no hay commit**. Para revertir uno solo, corre desde la raíz del repo (`/Users/phrinos/carriles/ranoro/2026-12-15-durango-carroceria-A`):

`~/.claude/skills/qa-flujos/scripts/qa-fix.sh revert "/Users/phrinos/.claude/qa-runs/2026-12-15-durango-carroceria-A/c19A" <ID>`

Si un arreglo posterior tocó los mismos archivos, el script lo avisa: hay que revertir antes el posterior. Por ejemplo, F03-5 se revierte antes que F03-1, y F01-27 antes que F01-12.

Las rutas de capturas son relativas a la carpeta de la corrida. La columna «Verif.» dice si se comprobó en el navegador:
- **sí**: se comprobó en el navegador.
- **código**: solo se revisó el código y el typecheck.
- **test**: se comprobó con una prueba automática.

| ID | Hallazgo | Sev. | Archivos | Verif. | Antes → después |
|---|---|---|---|---|---|
| **P03-1** | H01: el autoguardado guardaba piezas con precio negativo (total −$5) | **alta** | `src/schemas/service-form.ts`, `tests/unit/service-record.test.ts` | test + mutación | La orden RNR-00003 se creó con −$5 → el esquema del autoguardado ahora exige precio ≥ 0, igual que el guardado normal |
| **F01-1** | H02: en móvil, el carrito de Nueva venta quedaba de 20 px | **alta** | `punto-de-venta/nueva-venta/components/pos-form.tsx` | sí | Carrito de 21 px y «Agregar» tapado → `shots/despues/H02@393.png`: carrito de 361 px y «Agregar» se puede tocar |
| **F01-2** | H03: un doble toque en «Pasar a <etapa>» saltaba dos etapas | **alta** | `servicios/components/tabs/tab-bodywork.tsx` | sí | De Pulido brincaba a Lavado → `shots/despues/H03-dblclick@393.png`: avanza una etapa y pide «Guarda para registrar…» |
| F01-3 | H08 y H22: «Failed to fetch» en inglés, «Guardando…» que no se cerraba y un aviso de éxito contradictorio para el Técnico | baja/media | `servicios/[id]/page.tsx` | sí | `shots/despues/H08-sin-red@393.png`: «Sin conexión · Tus cambios siguen aquí…» |
| F01-4 | H22: el Técnico veía «Editar/Cambiar vehículo» y «Asesor de servicio» | media | `servicios/[id]/page.tsx`, `editor/service-editor.tsx`, `cards/vehicle-info-card.tsx` | sí | `shots/despues/H22-botones@393.png` |
| F01-5 | H14: la cotización hecha desde una solicitud no mostraba cliente ni vehículo | media | `cards/vehicle-info-card.tsx` | sí | `shots/despues/H14-editor-con-cliente@393.png`: «De la solicitud: Nissan Versa · …» y «Ver solicitud» |
| F01-26 | H14: teléfono con formato en ese resumen | media | `cards/vehicle-info-card.tsx` | código | Mismo formato que en Crédito |
| F01-6 | H11: «Sin citas» y «Agregar cita» con contraste de 2.4:1 | media | Agenda (página, tarjeta y diálogo), Vehículos (tabla y detalle), POS (inventario, kpis) | sí | `shots/despues/H11-H27-H31-agenda@1440.png`: ≈6.8:1 |
| F01-7 | H12: botones Cerrar de 16×16, pestañas y chips de 26 a 36 px en móvil | media | `ui/dialog.tsx`, `ui/sheet.tsx`, `ui/tabs.tsx` y 7 pantallas | sí | `shots/despues/H12-dialog-cerrar@393.png`: Cerrar de 44×44 y pestañas de 40 px |
| F01-8 | H15: «Registrar abono» fuera de la pantalla en móvil | media | `punto-de-venta/components/credit-tab.tsx` | sí | `shots/despues/H15@393.png` |
| F01-9 | H18: en Caja, la columna Monto quedaba fuera de la pantalla en móvil | media | `administracion/components/detalles-reporte-content.tsx`, `corte-diario-tab.tsx` | sí | `shots/despues/H18-movimientos@393.png`, `H18-corte@393.png` |
| F01-10 | H20, H24 y H28: pestaña activa en rojo en Punto de venta e Inventario desbordado (411 px) | media | POS (página, inventario, categoría), `vehicles-table.tsx`, `listadeprecios/page.tsx` | sí | `shots/despues/H24@393.png`: 393 px y pestaña blanca |
| F01-11 | H28: las pestañas de Vehículos se encimaban | media | `vehiculos/page.tsx` | sí | `shots/despues/H28@393.png`, `H28-H31-vehiculos@1440.png` |
| F01-12 | H26 y H34: placa roja de 80 px encimada y «Chat» #25D366 (1.98:1) | media | `vehiculos/[id]/page.tsx` | sí | `shots/despues/H26-H34@1440.png` |
| F01-27 | H26: ajuste de F01-12 (la placa se partía en dos líneas) | media | `vehiculos/[id]/page.tsx` | sí | `shots/despues/H26@393.png` |
| F01-13 | H27: h1 fuera de norma en 8 pantallas | media | Agenda, Vehículos, Nueva venta, Facturación, Lista de precios, `tabbed-page-layout.tsx`, `page-header.tsx`, `solicitudes/[id]` | sí | h1 de 36 px en mayúsculas, igual que Caja |
| F07-1 | H27: el h1 de /facturar | media | `(public)/facturar/page.tsx` | sí | `shots/despues/F07-1@1440.png` |
| F01-14 | H31: la lupa quedaba fuera del campo en 11 buscadores | media | 11 archivos (Personal, Usuarios, POS, Caja, Vehículos, Agenda, Lista de precios, InventorySearchDialog) | sí | Lupa dentro del campo con sangría de 34 px |
| F01-15 | H30 y H24: indicadores, insignias y avisos de POS, Agenda y Lista de precios en colores pastel crudos | media | `pos-kpis.tsx`, `sales-tab.tsx`, `credit-tab.tsx`, `purchases-tab.tsx`, `agenda/page.tsx`, `listadeprecios/page.tsx` | sí | `shots/despues/H24@393.png`, `H33-pos-ventas-sale4@393.png` |
| F01-24 | H30: indicadores de Vehículos | media | `vehicles-table.tsx` | sí | `shots/despues/H28-H31-vehiculos@1440.png` |
| F06-1 | H30 (resto): paleta cruda en tarjeta y diálogo de cita, auditoría, catálogo y detalle de vehículo | media | 5 archivos de Agenda y Vehículos | sí | `shots/despues/F06-1-*.png`; prueba de tokens 117/117 |
| F01-16 | H32: el «$» y los íconos quedaban fuera del campo; campos compactos desalineados | media | 13 archivos (cobro, caja manual, carrito, artículo, compra, Mi taller, cita…) | sí (el carrito) / código (el cobro de órdenes) | `shots/despues/H32-pos-cantidad@1440.png`. **El cobro de órdenes no se abrió en vivo** |
| F01-17 | H50: burbuja de validación del navegador en lugar del mensaje del formulario | baja | `user-form.tsx`, `supplier-dialog.tsx`, `config-taller-content.tsx` | código | — |
| F01-18 | H33: Usuarios desbordaba a 398 px y en POS › Ventas el cliente salía palabra por palabra | media | `users-list-tab.tsx`, `sales-tab.tsx` | sí (Ventas) | `shots/despues/H33-pos-ventas-sale4@393.png`; /usuarios no se volvió a medir a 393 |
| F01-19 | H34: WhatsApp con tres estilos y verde sin contraste | media | `TicketPreviewModal.tsx`, `WhatsAppSendModal.tsx`, `sales-tab.tsx`, `nueva-venta/page.tsx` | sí (Chat) / código | Una sola forma: botón outline con el ícono en verde |
| F08-1 | Sangría de F01-19 (solo formato) | — | `WhatsAppSendModal.tsx` | código | — |
| F01-20 | H38 y H52: «Copiar como imagen» en morado y emojis usados como íconos | baja | `TicketPreviewModal.tsx`, `service-purchase-dialog.tsx` | código | — |
| F01-21 | H51: letra monoespaciada en placas, folios y montos | baja | 13 archivos de POS, Agenda y Vehículos | sí | `shots/despues/H28-H31-vehiculos@1440.png` |
| F01-22 | H48: tipo oración (parte 1, 15 archivos) | baja | Vehículos, POS, Opciones, Personal, editor de órdenes… | sí | Capturas en `shots/despues/` |
| F01-23 | H48: tipo oración (parte 2) | baja | 7 archivos | sí / código | `shots/despues/H26-H34@1440.png` |
| F01-25 | H48: tipo oración en las pestañas de Vehículos | baja | `vehiculos/page.tsx`, `vehicles-table.tsx` | código | — |
| F02-1 | H06: la lista de órdenes mostraba la fecha de la cita, no la de ingreso o entrega | media | `cards/service-list-card.tsx` | sí | `shots/verificacion/H06-historial-fecha-cita@1440.png` → `shots/despues/F02-1@1440.png` |
| F02-2 | H13: el portal mostraba «Placas VERSA» | media | `shared/ServiceSheetContent.tsx` | sí | `shots/verificacion/H13-portal-versa@393.png` → `shots/despues/F02-2@393.png` |
| F02-3 | H25: «Nuevo tipo» le salía al Técnico y al Asesor y luego fallaba | media | `service-types-content.tsx`, `servicios/page.tsx` | sí | `shots/verificacion/H25@393.png` → `shots/despues/F02-3@393.png` |
| F02-4 | H46: el tablero mencionaba «mecánica» con la mecánica apagada | baja | `dashboard/components/DashboardCharts.tsx` | sí | `shots/despues/F02-4@1440.png` |
| F02-5 | H49: la 404 decía «Servicio» y el menú dice «Órdenes» | baja | `servicios/[id]/not-found.tsx`, `[id]/error.tsx`, `servicios/error.tsx` | sí | `shots/despues/F02-5@1440.png` |
| F03-1 | H07: «Quitar pieza» borraba la partida sin confirmar | media | `BodyworkItemCard.tsx` | sí | `shots/verificacion/H07-…@1440.png` → `shots/despues/F03-1@1440.png` |
| F03-5 | H07: ajuste (una partida recién añadida se quita sin diálogo) | media | `BodyworkItemCard.tsx` | sí | — |
| F03-2 | H37: el rojo de error se quedaba después de corregir | baja | `BodyworkItemCard.tsx` | sí | `shots/despues/F03-2@1440.png` |
| F03-3 | H40: confirmar otra vez desde una pestaña vieja duplicaba la bitácora | baja | `(public)/s/actions.ts` | sí | `shots/despues/F03-3@393.png` |
| F03-4 | H41: rechazar dos veces daba un mensaje falso | baja | `(public)/s/actions.ts` | sí | `shots/despues/F03-4@393.png` |
| F05-1 | H41 (secundario): la pestaña vieja del portal no se actualizaba tras un error | baja | `s/[id]/public-service-portal.tsx` | sí | `shots/despues/F05-1@393.png` |
| F04-1 | H09: la orden cancelada no decía motivo, quién ni cuándo | media | `cards/pre-intake-card.tsx` | sí | `shots/despues/F04-1@1440.png` |
| F04-2 | H17: el ticket de una venta cancelada no decía CANCELADA | media | `ticket/components/TicketContent.tsx` | sí | `shots/verificacion/H17-ticket-cancelada@393.png` → `shots/despues/F04-2@1440.png` |
| F06-2 | H17: el ticket cancelado ya no se copia ni se comparte | media | `sales-tab.tsx` | sí | `shots/despues/F06-2-ticket-cancelada@1440.png` |
| F04-3 | H42: «Revisa los campos marcados.» se quedaba en /cotiza | baja | `(site)/_components/quote-form.tsx` | sí | `shots/despues/F04-3@393.png` |
| F04-4 | H47: el layout público usaba slate | baja | `(public)/layout.tsx` | sí | `shots/despues/F04-4@393.png`, `F04-4-portal@393.png` |
| **P04-1** | H21: el Técnico veía «Cobrado hoy» | media | `src/lib/service-permissions.ts`, `daily-earnings.tsx`, `active-services-list.tsx`, `tests/unit/service-orders.test.ts` | sí (Técnico a 393) + test | Solo lo ve quien tiene `finances:view` y es personal |
| **P05-1** | H16: el Resumen decía «Total cobrado» e incluía crédito no cobrado | media | `administracion/components/resumen-mensual-tab.tsx` | código | Ahora dice «Total de ingresos (con IVA)» con una nota sobre el crédito. **Las cifras no cambian** |
| P01-1 | Opciones › Ticket: «Imprimir» sacaba una hoja carta en blanco | media | `config-ticket-content.tsx`, `src/lib/print/receipt.ts`, `tests/unit/receipt-print.test.ts` | test 3/3 | Imprime una hoja de 80 mm con el ticket visible |
| P02-1 | Pie del ticket por defecto: «Administracion» sin acento | baja | `src/lib/workshop/config.ts` | código | Solo cambia el valor por defecto, no el guardado |

**Sobre los P (sesión principal):** P03-1, P04-1 y P05-1 resuelven tres hallazgos que el QA había marcado como «requiere OK» (H01, H21 y H16). Los aplicó la sesión principal **después** del gate del QA. Por eso volví a correr typecheck, lint y sus pruebas en este informe (ver Gates). P05-1 tomó el camino «renombrar» de H16. **Si prefieres que el total sea lo realmente cobrado, hay que decidirlo (ver H16 abajo).**

---

### Requieren tu OK

Son propuestas que no se aplicaron porque tocan dinero, el esquema de datos, la marca o archivos que este corte no puede editar.

**Dinero y criterios de negocio**
- **H29: las comisiones del personal se calculan sobre el total con IVA** (media). Propuesta: calcularlas sobre el ingreso sin IVA (total / 1.16) o sobre la utilidad, y renombrar la columna. Hoy se paga comisión sobre el 16 % del SAT. Archivo: `src/app/(app)/personal/lib/commission-rows.ts`.
- **H16 (criterio): «Total de ingresos» frente a «Total cobrado».** Ya se renombró (P05-1). Falta decidir si el Resumen debe mostrar lo **devengado** (ventas a crédito completas el día de la venta, como hoy) o lo **cobrado** (los abonos el día del abono). Si quieres lo cobrado, hay que cambiar `src/lib/finance-reports.ts`.
- **H19: el Corte de caja no tiene fondo de caja ni «efectivo esperado»** (baja). Propuesta: capturar un fondo al abrir caja, mostrar «efectivo esperado = fondo + entradas − salidas» y pedir el efectivo contado al cerrar el corte. Es un campo nuevo y una decisión de operación.
- **H10: el portal de una orden cancelada no dice si el anticipo se devolvió o se retuvo** (media). Propuesta: un campo nuevo en la copia pública (`depositOutcome: devuelto | retenido`) para que el cliente vea «Anticipo de $X devuelto» o «retenido: la pintura ya se había pedido». Toca la lista blanca del portal.
- **H36: al cambiar el tratamiento, el precio de la promo ($2,000) se queda como precio fantasma y la promo no regresa** (baja). Propuesta: al salir de un tratamiento con promo, dejar el precio vacío para obligar a capturarlo, y al entrar a uno elegible, aplicar la promo sola.

**Flujo de órdenes**
- **H04: en «Nueva orden», el autoguardado crea la cotización en silencio** y la pantalla sigue diciendo «Nueva orden» (media). Propuesta: que el autoguardado empiece solo después del primer «Guardar». Así no quedan cotizaciones a medias. Ya pasó en la corrida: RNR-00003 y RNR-00006 las creó el autoguardado.
- **H05: la bitácora de etapas se salta las intermedias** si se avanza más de una antes de que guarde (baja). Propuesta: que «Pasar a <etapa>» guarde de inmediato.
- **H39: cuando el cliente rechaza la fecha de ingreso, el editor no se lo avisa al asesor** (baja). Propuesta: guardar la fecha del rechazo en la orden y mostrar «El cliente rechazó la fecha del …; propón otra». Es un campo nuevo.
- **H45: la bitácora del cambio de rol no dice de qué rol a qué rol** (baja). Propuesta: escribir «Cambió el rol de X a Y», mejor desde el servidor. Toca permisos y bitácora.

**Marca y menú**
- **H35: el portal, el ticket y Opciones muestran el logo PNG rojo anterior** en lugar del wordmark de la línea A (media). Hay dos caminos. (a) Reemplazar `public/ranoro-logo.png` y, si hace falta, el `logoUrl` de producción. (b) Mostrar el wordmark cuando no haya un logo propio. Es una decisión de marca.
- **H44: al abrir el menú móvil, el foco cae en «Salir»** (baja, accesibilidad). El arreglo va en `app-sidebar.tsx`, que este corte no puede editar: pasa al **Corte 20**.

---

### No resueltos

- **H23: el editor abierto del Asesor no recibe en vivo la etapa ni las fotos que guarda el Técnico.** Si el Asesor tiene la orden abierta, sigue viendo la etapa vieja. El acta 016 limitó esto a propósito: refrescar el formulario sin pisar lo que el Asesor no ha guardado exige tocar la mezcla de tres vías. Lo decide la sesión principal. Mientras tanto, la solución es recargar la página.
- **H22 (parcial): queda un registro «Actualizó el servicio» en la bitácora** aunque el servidor haya descartado todo lo que mandó el Técnico. Distinguirlo exige cambiar el contrato del guardado. Lo visible (botones y avisos) sí se arregló.
- **H12 (resto): el enlace del logo del menú mide 132×16.** Es pequeño para tocarlo. Va en `app-sidebar.tsx`: pasa al **Corte 20** (agregar `min-h-touch`).
- **H30 (resto): `vehicles-table.tsx` todavía tiene unas 37 clases de paleta cruda.** Son el color del último servicio, los selects blancos, los chips slate, el botón de duplicados y las filas moradas. Se arregla con el mismo mapeo de F06-1 (`fixes/F06-tools/palette.py`).
- **El tipo `SaleReceipt` no declara `cancellationReason` ni `cancellationTimestamp`**, aunque el servicio sí los escribe. `src/types/index.ts` no se edita en este corte: pasa al **Corte 20**.

**Observaciones de la prueba de humo final, sin verificar.** Revísalas antes del ship:
- **R1: el portal muestra «Saldo $2,750» en una orden ya entregada y pagada** (RNR-00008). Si se confirma, el cliente ve una deuda que no tiene.
- **R1: la etapa se queda en «9. Lavado» después de entregar.** En el recorrido original (RNR-00001) quedaba en «Entrega». Puede ser una regresión: hay que revisar si F01-2 influye.
- **R5: una recarga en el editor del Técnico terminó una vez en `/servicios?tab=activos`.** No se investigó.
- **R5: la pestaña «Recepción y entrega» le muestra «Eliminar reporte 1» al Técnico.** No se probó si el borrado pasa.
- **R3: dos clics por script con 30 ms entre ellos crearon 2 solicitudes en /cotiza.** Con un doble clic real no pasó. El envío no parece tener candado: conviene agregarlo.
- **R3: los h1 del sitio se leen pegados** («Cotizacon fotos.», «Enderezadoy pintura.») porque los saltos de línea son `span` sin espacio. Un lector de pantalla los lee mal.
- **R6: /facturar muestra como contacto el correo de `src/lib/constants/business.ts`.** Confirma que es el correcto para Durango.
- **R6: el Tablero no se cotejó con Caja el 16-dic.** El Tablero marcaba $0.00 del día. En la corrida original (15-dic) sí cuadraba fila por fila.
- **R1: el selector «Marca» del alta de vehículo salió vacío en el emulador.** Además, el portal abre solo el diálogo de firma en órdenes En Taller o Entregadas.

---

### Coherencia visual

**La norma detectada (línea A, D11).** La app interna es clara: fondo #F6F4F0, tarjetas blancas planas con borde, una sola familia (Archivo) y títulos de pantalla `type-display` en mayúsculas. El botón principal es grafito #16161A. Los colores salen solo de los tokens (success, warning, info, destructive y violet). El rojo de marca #C8102E se usa solo en el wordmark, la barra del menú activo, las etapas completadas, la promesa y la palabra «promo». En móvil no hay scroll horizontal y todo lo que se toca mide 40 px o más. El sitio público es oscuro con Archivo condensada; /cotiza clara es a propósito, y el portal /s/ y /facturar siguen la línea clara.

**Lo que se corrigió (28 arreglos visuales):**
- **Títulos:** h1 con la norma en 9 pantallas (F01-13, F07-1).
- **Rojo de marca:** quitado de pestañas, chips, filtros y placas (F01-10, F01-12).
- **Paleta cruda cambiada por tokens:** en POS, Agenda, Vehículos, Lista de precios y el layout público (F01-6, F01-15, F01-24, F06-1, F04-4). Ya no hay fondo negro en la app (el banner de Auditoría).
- **Campos:** lupas y «$» dentro del campo (F01-14, F01-16).
- **Familia tipográfica:** la monoespaciada fuera de la app; queda solo en el ticket térmico (F01-21).
- **Tamaños táctiles:** Cerrar de 44 px y pestañas y chips de 40 px (F01-7).
- **Desbordes en móvil:** Nueva venta, Crédito, Caja, Inventario, Usuarios y Ventas (F01-1, F01-8, F01-9, F01-10, F01-18).
- **Una sola forma para WhatsApp**, que ahora pasa el contraste AA (F01-12, F01-19).
- **Tipo oración** en unas 40 cadenas (F01-22, F01-23, F01-25).

**Lo que queda.** Viene de `coherencia.json`, medido sobre 181 vistas **antes** de los arreglos, así que parte ya está resuelto:
- **h2, h3 y h4 sin escala única:** 8 tamaños y 4 pesos en h2, y 7 tamaños en h3. La norma pide sección `text-2xl font-bold`, CardTitle `text-xl font-bold` y cuerpo `text-sm`.
- **Botones con 16 alturas y 5 radios distintos.** La norma pide h-control de 40 px (h-touch de 44 en móvil) y radio de 8 px.
- **Paleta cruda que queda:** `vehicles-table.tsx` (unas 37 clases) y cualquier archivo de `src/app/(app)` que no tocaron los recorridos.
- **El logo PNG anterior en el portal y el ticket** (H35, requiere tu OK) y **el logo del menú** (Corte 20).
- **«5 familias tipográficas»:** tres son intencionales (Archivo, Archivo wide para títulos y Archivo condensada en el sitio), y la monoespaciada queda solo en el ticket, robots.txt y llms.txt.
- **Siete sondas móviles se midieron a 396–439 px en vez de 393.** En 2 de ellas (Inventario y Usuarios) eso era el propio desborde, que ya se arregló. Hay que repetirlas.
- **44 pantallas no se midieron** para coherencia (tope de lotes): ver «Fuera de alcance».

**Propuesta de barrido (una sesión aparte):**
1. Pasar `fixes/F06-tools/palette.py` por todo `src/app/(app)` y `src/components`.
2. Extender el grep-gate de `tests/unit/design-tokens.test.ts` a esas carpetas para que la paleta cruda no vuelva.
3. Normalizar h2, h3 y CardTitle a la escala y los botones a `h-control`/`h-touch`.
4. Volver a medir las 44 pantallas pendientes con style-probe a 393 y 1440.

---

### Qué se probó y funcionó

**R1 · Asesor, escritorio: orden de carrocería de punta a punta**
- **Totales y folio:** 3 piezas (2 con promo de $2,000 y un espejo de $1,500) dan $5,500 = base $4,741.38 + IVA $758.62. Las cifras coinciden en el editor, el ticket y el portal. El folio RNR-00001 lo asigna el servidor y es el mismo en todas partes.
- **Fotos:** antes y después por pieza, guardadas en Storage y en la orden.
- **Anticipo:** doble clic deja **un solo** anticipo de $2,750 (50 % fijo) y un solo movimiento de caja.
- **Bloqueos antes del ingreso:** «Proponer ingreso» queda bloqueado y dice qué falta.
- **Pintura pedida:** marcarla pide confirmación y avisa que el anticipo ya no se devuelve.
- **Calendario de ingreso:** sin domingos ni el 25-dic.
- **Portal:** «Confirmar ingreso» con doble clic deja una sola confirmación.
- **Promesa D8:** al pasar a En Taller el 15-dic, la promesa es el **23-dic** (7 días hábiles) y no cambia al volver a guardar, recargar ni entregar.
- **Cobro:** un pago incompleto se rechaza. El pago mixto con doble clic y 2 Enter deja un solo cobro, más la comisión de tarjeta de $71.05 (4.06 %).
- **Ticket de 80 mm:** sale completo.
- **Caja:** la orden suma **una sola vez**.
- **Otras pruebas:** dos pestañas no se pisan, sin red no se pierde lo capturado y la 404 es la propia.

**R2 · Asesor y público: antes del ingreso, cancelaciones y caja**
- **Agendar valoración desde el portal:** con doble clic queda una sola cita. El servidor rechaza fechas inválidas (domingo, 25-dic, pasadas) con mensajes en español.
- **Cancelación sin pintura pedida:** devuelve el anticipo con **un solo contra-asiento** y conserva el original.
- **Cancelación con pintura pedida:** **retiene** el anticipo ($2,000) sin contra-asiento, y aparece en Caja como «Anticipo retenido».
- **Motivo obligatorio:** sin motivo no se puede cancelar.
- **Rechazar y confirmar en el portal:** idempotentes.
- **Promesa:** el 23-dic en las órdenes que ingresaron ese día.
- **Portal de las 10 fases:** sin teléfono, correo ni costos en el HTML ni en el payload.
- **Copias públicas viejas del seed:** dan not-found, **sin fuga del teléfono**.
- **Cuadre de caja:** Corte, Movimientos y Resumen tomados seguidos cuadran al centavo (ingresos $12,122.30, egresos $3,713.78, neto $8,408.52).

**R3 · Público y Asesor, móvil: Cotiza con fotos, buzón y sitio**
- **Validaciones en español:** teclado de teléfono y de correo, y tope de 6 fotos con aviso.
- **Archivos inválidos:** se rechazan; las fotos se comprimen a WebP.
- **Sin red:** no se pierde nada.
- **Envío con doble clic real:** una sola solicitud.
- **Trampa para bots:** no guarda nada.
- **Conversión a cotización:** con doble clic, y aun desde dos pestañas, se crea **una sola** orden con las fotos repartidas.
- **Acceso:** las reglas impiden regresar una solicitud convertida, y el Técnico y el público no ven las solicitudes ni sus fotos.
- **Sitio público** (9 páginas):
  - Accesibilidad: skip-link, el menú cierra con Esc, un h1 por página y sin scroll horizontal.
  - Contenido: sin wa.me, con la dirección y el horario de Durango, y sin flotilla.
  - Movimiento reducido: respetado.

**R4 · Asesor, móvil: POS, crédito y caja**
- **Venta a crédito con doble clic:** una sola venta, el stock baja una vez y no entra dinero a caja.
- **Abonos:** se rechazan los inválidos. Doble clic y Enter repetido escriben una sola vez, y $123.456 se redondea a $123.46.
- **Venta de contado mixta:** comisión de $2.84.
- **Cancelaciones:** con motivo; generan contra-asientos sin borrar los originales y el stock regresa exacto. Cancelar dos veces desde dos pestañas solo cuenta una.
- **Stock insuficiente:** se bloquea.
- **Sin red:** la venta se registra una sola vez al volver la red.
- **Caja:** cuadra exacto con la base, también por método de pago.

**R5 · Técnico, móvil: piso sin dinero**
- **Menú:** solo Órdenes, Cotizaciones, Historial, Agenda, Vehículos e Inventario.
- **Orden:** ve piezas, fotos y promesa, pero no cobrar, anticipo, cancelar ni utilidad.
- **Etapas:** el doble clic en Guardar deja una sola entrada en la bitácora.
- **Fotos:** se guardan por pieza.
- **Dinero intacto:** al final todo seguía igual que al inicio.
- **El servidor protege los campos:** forzando la acción a mano, ignora el total, el estado, los precios y el vehículo.
- **Reglas:** niegan caja, ventas, facturación, personal y bitácora.
- **Rutas prohibidas:** 13 muestran «Acceso restringido» sin cerrar la sesión.
- **Su perfil:** solo ve su propio sueldo.

**R6 · Superadmin, escritorio y móvil: facturación en pausa, sin flotilla, usuarios y administración**
- **Facturación en pausa:** /facturar muestra la pausa, sin formulario y con noindex, y no hay «Timbrar» en ningún lado.
- **Flotilla fuera:** /flotilla* da 404 y en 26 pantallas no aparece «flotilla», «renta» ni «conductor».
- **robots y sitemap:** correctos.
- **Usuarios:**
  - Solo los 3 roles fijos.
  - Un correo repetido se rechaza.
  - El alta con doble clic crea una sola cuenta.
  - Al archivar se desactiva el acceso.
  - El Superadmin no puede archivarse a sí mismo.
- **Opciones:** no se modificaron (mecánica y facturación siguen apagadas).
- **Tablero:** «Ingresos del día» = suma de las filas de Caja ($11,510).
- **Fecha compromiso de una orden entregada:** correcta.

---

### Descartados en verificación

- **H43: «La CSP bloquea el ping de gapi (2 errores de consola por carga)».** No se reprodujo en 15 cargas. Es un ping muestreado al ~1 %, sin efecto en la app, y solo aparece en 5 de 427 registros de consola. El hueco de CSP sí existe (`apis.google.com` está en `script-src` pero no en `connect-src`); queda como nota menor para el Corte 20.

No hubo críticos que se conservaran por un panel de refutadores incompleto (`panelIncompleto` vacío) ni hallazgos sin verificar.

---

### Datos de prueba creados

Todo está en el **emulador** `demo-ranoro-c2` y nada en producción. La lista completa está en `data/creados.jsonl` (40 renglones).

- **Órdenes:**
  - RNR-00001 (`FWpehbn1Wjfl1tfKJQUv`), entregada.
  - RNR-00003 (`zfiQTeYdVX4jGwKuWP1A`) y RNR-00006 (`x61mirycbIIuy8yitHyK`): creadas por el autoguardado; RNR-00003 con precio −$5 (evidencia de H01).
  - RNR-00002 (`Z9iEXx2xNkADuKlsV6It`), RNR-00004 (`9hJXx0rA7Lsl2df9hK5n`) y RNR-00009 (`cAG43cIOD554RVZHhqCr`): convertidas desde solicitudes.
  - RNR-00005 (`VbZZqyUndvPlvsGUpCRe`): texto largo con emojis.
  - RNR-00007 (`fnHDp59YzHZ6G6P0Gqox`): portal.
  - RNR-00008: humo.
- **Movimientos de caja** de esas órdenes: anticipos, pagos y comisiones (`__deposit`, `__pay_*`, `__fee_*`).
- **Ventas POS:** RNR-TR9RPFUY, RNR-YBF94HX8, RNR-7RLJF9AR, RNR-FJM828ZT, RNR-HKNFZCNC y RNR-8VSREWHF (varias ya canceladas con contra-asiento).
- **Solicitudes de cotización:** `co0xUQOoY9sQ3fnznSVS`, `7wbfAYtDvHdJWidBitFv`, `lm1Qd6Mc6Ap2zWS87p4Q`, `1E5E4HknNcruWiYvbenJ` (la duplicada) y una más del humo.
- **Usuarios:** QA-PRUEBA R6 Usuario Ñúñez (`LRWYhpUTCXaLq5c8bVBcyOGRMXrx`, archivado), QA-PRUEBA V3 Rol Bitácora (`Q6fkPYpJ7pnpmgp27mdrGUHoY2WE`) y QA-PRUEBA H6 Usuario (archivado).
- **Fotos en Storage:** `service-photos/FWpehbn1Wjfl1tfKJQUv/*`, `service-photos/emu-cr-en-taller/qa-r5-foto*` (1 huérfana) y `quote-requests/<id>/*.webp`.
- **Órdenes del seed modificadas:** las emu-cr-* (cotización, valoración, autorizado, materiales e ingresos). Varias ya están canceladas o En Taller, así que **una segunda corrida necesita volver a sembrar**.

**Cómo limpiarlos (con tu OK).** Como es el emulador, lo más limpio es volver a sembrarlo (`npm run emu:seed` en el carril). Si prefieres conservarlo, haz borrado lógico desde la app:
- Órdenes: cancelar con motivo «QA-PRUEBA».
- Ventas: cancelar.
- Solicitudes: descartar.
- Usuario V3: archivar.

Nunca se borra la bitácora.

---

### Gates

- **Typecheck:** verde. `npm run typecheck` y `npm run typecheck:functions` dan 0, también después de P03-1, P04-1 y P05-1; los volví a correr para este informe.
- **Lint:** verde. ESLint pasó sin errores ni advertencias sobre los 78 archivos de los arreglos del QA, y lo repetí sobre los 7 archivos de P03 a P05.
- **Pruebas:** `receipt-print`, `service-record` y `service-orders` pasan 70 de 70, y `design-tokens` 117 de 117.
- **Humo:** los 6 recorridos pasan el camino feliz. Hay que revisar las observaciones listadas en «No resueltos», sobre todo el saldo en el portal tras entregar y la etapa tras entregar.

> **Aviso:** los 51 arreglos están en el árbol de trabajo del carril A, **sin commit**, y se publican con el próximo `npm run ship`, **junto con lo que otras sesiones tengan a medias** en el mismo árbol. Según el plan, este ship va con el runbook del Corte 20, no por separado.

---

### Fuera de alcance o no medido

- **Lo mide la sesión principal:** Lighthouse, LCP, CLS, JSON-LD y la medición física del ticket de 80 mm y de la hoja carta. Aquí solo se revisó la vista previa en pantalla.
- **Facturación:** no hubo timbrado real ni pruebas con Facturapi (facturación en pausa, D16).
- **Producción:** no se accedió a `ranoro-jm8l0` ni se corrieron los scripts del dueño (limpiar-copias-publicas, sanear-usuarios-roles, copia de sueldos a `private/hr`, seed de producción).
- **Opciones del taller:** no se cambió `workshopConfig.features` ni `closedDates`, y no se pulsó «Cerrar corte del día».
- **Roles y recorridos extra:** no hay roles personalizados (los roles son fijos). No se hizo un recorrido completo del Técnico en escritorio ni del Asesor en órdenes en móvil.
- **Crons y Cloud Functions:** no corren en el emulador.
- **Sesión:** no se forzó la sesión vencida ni el auto-logout de medianoche.
- **Reglas de Firestore y Storage a fondo:** las cubre la suite `tests/emulator`.
- **R3 no probó:** el aviso de cuota diaria de /cotiza (por la regla de 2 envíos válidos). La exigencia de rol en `convertQuoteRequestAction` se comprobó leyendo el código, no llamándola como Técnico.
- **R2 no repitió en la prueba de humo:** el anticipo y la cancelación sin pintura, porque las órdenes del seed ya estaban usadas. Ya se habían probado en el recorrido original.
- **Coherencia visual sin medir (tope de lotes), 44 pantallas:**
  - /flotilla* (ya revisadas por R6 como 404), /una-ruta-que-no-existe, /login, /acceso-denegado y /dashboard.
  - /administracion (corte, movimientos, resumen, gastos) y /administracion/cortes.
  - /servicios (activos, cotizaciones, historial y sus rutas), /servicios/<id>, /servicios/nuevo y /vehiculos/<id>.
  - /solicitudes y /solicitudes/<id>.
  - /punto-de-venta (ventas, crédito, compras, proveedores, inventario) y /nueva-venta.
  - /personal (directorio, comisiones y <id>), /agenda, /vehiculos y /listadeprecios.
  - /facturacion, /usuarios y /usuarios/<id>, /opciones (ticket, taller) y /sistema-de-diseno.

  Muchas se vieron en los recorridos, pero no pasaron por la medición de estilos en lote.


---

## Registro completo de arreglos (53)

| ID | Archivos | Qué cambió |
|---|---|---|
| P01-1 | `src/app/(app)/opciones/components/config-ticket-content.tsx`, `src/lib/print/receipt.ts`, `tests/unit/receipt-print.test.ts` | Opciones › Ticket: «Imprimir» sacaba una hoja carta en blanco (globals.css oculta en print todo fuera de .printable-content y @page 80mm auto es inválido). Ahora imprime con printReceiptIframe: hoja de 80 mm con el alto medido del ticket y el ticket visible; test receipt-print |
| P02-1 | `src/lib/workshop/config.ts` | Pie del ticket por defecto (D28): «Administracion» → «Administración». Solo el default; el valor guardado en Opciones no cambia |
| F01-1 | `src/app/(app)/punto-de-venta/nueva-venta/components/pos-form.tsx` | Nueva venta: en móvil las columnas se apilan (carrito a todo el ancho, Cliente y Cobro debajo); la fila del artículo pone el nombre arriba y oculta el precio unitario en <sm |
| F03-1 | `src/app/(app)/servicios/components/BodyworkItemCard.tsx` | Quitar una pieza capturada pide confirmación (ConfirmDialog destructivo «Quitar pieza»); una partida en blanco se quita directo |
| F03-2 | `src/app/(app)/servicios/components/BodyworkItemCard.tsx` | Pieza y tratamiento revalidan la partida cuando ya tiene errores, para que el rojo se quite al corregir |
| F03-3 | `src/app/(public)/s/actions.ts` | Confirmar una cita ya confirmada desde el portal es idempotente: éxito sin reescribir la orden ni otra entrada en la bitácora |
| F01-2 | `src/app/(app)/servicios/components/tabs/tab-bodywork.tsx` | Carrocería: «Pasar a <etapa>» calcula la siguiente desde la etapa guardada y, con un cambio sin guardar, se sustituye por «Guarda para registrar <etapa>»: un doble toque ya no brinca dos etapas |
| F03-4 | `src/app/(public)/s/actions.ts` | Rechazar otra vez una fecha de ingreso ya rechazada (orden Autorizado con anticipo) da un aviso correcto en vez de «el vehículo ya está en el taller» |
| F01-3 | `src/app/(app)/servicios/[id]/page.tsx` | Editor de orden: sin red el aviso dice «Sin conexión, tus cambios siguen aquí…» en lugar de «Failed to fetch»; el toast «Guardando cambios…» se cierra al terminar; con campos bloqueados (Técnico) no sale «Cambios guardados» contradictorio ni se sale de la orden |
| F01-4 | `src/app/(app)/servicios/[id]/page.tsx`, `src/app/(app)/servicios/components/editor/service-editor.tsx`, `src/app/(app)/servicios/components/cards/vehicle-info-card.tsx` | Editor de orden (Técnico): sin «Editar vehículo» ni «Cambiar vehículo» y el combo «Asesor de servicio» deshabilitado, porque el servidor y las reglas los rechazan |
| F01-5 | `src/app/(app)/servicios/components/cards/vehicle-info-card.tsx` | Cotización desde una solicitud: sin vehículo ligado, la tarjeta muestra «De la solicitud: vehículo · cliente · teléfono» y el enlace «Ver solicitud»; al elegir un vehículo sin dueño se conserva el cliente |
| F03-5 | `src/app/(app)/servicios/components/BodyworkItemCard.tsx` | Ajuste de F03-1: la partida nueva trae tratamiento y promo de fábrica, así que «en blanco» = sin pieza, sin descripción y sin materiales |
| F01-6 | `src/app/(app)/agenda/page.tsx`, `src/app/(app)/agenda/components/AppointmentCard.tsx`, `src/app/(app)/agenda/components/AppointmentDialog.tsx`, `src/app/(app)/vehiculos/components/vehicles-table.tsx`, `src/app/(app)/vehiculos/[id]/page.tsx`, `src/app/(app)/punto-de-venta/components/inventory-tab.tsx`, `src/app/(app)/punto-de-venta/components/pos-kpis.tsx` | Contraste AA: «Sin citas», «Agregar cita» y demás textos text-slate-400 de Agenda, Vehículos y su detalle pasan a text-muted-foreground; Agenda usa tokens (border-border, bg-muted) en vez de la paleta slate |
| F02-1 | `src/app/(app)/servicios/components/cards/service-list-card.tsx` | La tarjeta de la lista elige la fecha según el estado: Entregado → entrega, En Taller → ingreso, Agendado/Autorizado → cita, Cotización → creación; respaldo anterior al final |
| F02-2 | `src/components/shared/ServiceSheetContent.tsx` | extractPlate exige letra y dígito: el modelo o color al final del identificador ya no se pinta como placa (portal y hoja de servicio) |
| F02-3 | `src/app/(app)/servicios/components/service-types-content.tsx`, `src/app/(app)/servicios/page.tsx` | Tipos de servicio: «Nuevo tipo» y «Acciones» solo para Superadministrador (canEdit desde page.tsx); los demás ven aviso de solo lectura; permission-denied se rotula «No tienes permiso para este cambio» |
| F02-4 | `src/app/(app)/dashboard/components/DashboardCharts.tsx` | Tablero: la descripción de «Ingresos por línea» solo nombra mecánica si features.mecanica está encendida o el periodo trae cobros de esa línea |
| F02-5 | `src/app/(app)/servicios/[id]/not-found.tsx`, `src/app/(app)/servicios/[id]/error.tsx`, `src/app/(app)/servicios/error.tsx` | 404 y errores de órdenes con el vocabulario del menú: «Orden no encontrada», «Error al cargar las órdenes», «Volver a Órdenes» |
| F01-7 | `src/components/ui/dialog.tsx`, `src/components/ui/sheet.tsx`, `src/components/ui/tabs.tsx`, `src/app/(app)/punto-de-venta/components/sales-tab.tsx`, `src/app/(app)/punto-de-venta/components/credit-tab.tsx`, `src/app/(app)/punto-de-venta/nueva-venta/components/pos-form.tsx`, `src/app/(app)/vehiculos/components/vehicles-table.tsx`, `src/app/(app)/agenda/components/AppointmentCard.tsx`, `src/app/(app)/servicios/components/tabs/tab-bodywork.tsx`, `src/app/(public)/facturar/page.tsx` | Objetivos táctiles: Cerrar de Dialog y Sheet a 44 px (40 desde sm), pestañas de Tabs con min-h 40 en móvil, y chips/acciones de POS Ventas y Crédito, Nueva venta, Vehículos, Agenda, Quitar foto y el correo de /facturar a 40-44 px en móvil |
| F01-8 | `src/app/(app)/punto-de-venta/components/credit-tab.tsx` | POS › Crédito en móvil: la lista de clientes pasa a tarjetas desplegables (nombre, teléfono, pendiente) y «Registrar abono» queda a todo el ancho; la tabla se queda desde sm |
| F04-1 | `src/app/(app)/servicios/components/cards/pre-intake-card.tsx` | La orden cancelada muestra en «Antes del ingreso» cuándo, quién y el motivo de la cancelación (solo lectura) |
| F04-2 | `src/app/(app)/ticket/components/TicketContent.tsx` | El ticket de una venta u orden cancelada lleva el recuadro *** VENTA CANCELADA *** con fecha, motivo y «Sin validez como comprobante» |
| F04-3 | `src/app/(site)/_components/quote-form.tsx` | /cotiza quita el aviso «Revisa los campos marcados.» cuando ya no queda ningún error (la llave photos se borra, no se deja en undefined) |
| F04-4 | `src/app/(public)/layout.tsx` | El layout público usa bg-background en lugar de slate-50 y sin el brillo slate ni la selección roja |
| F01-9 | `src/app/(app)/administracion/components/detalles-reporte-content.tsx`, `src/app/(app)/administracion/components/corte-diario-tab.tsx` | Caja en móvil: Movimientos oculta Fecha/Tipo (<sm) y Costo/Utilidad (<md) y los pone como línea bajo la descripción; el Corte oculta Método/Fuente (<md) bajo el concepto. El monto queda a la vista sin desplazar |
| F01-10 | `src/app/(app)/punto-de-venta/page.tsx`, `src/app/(app)/punto-de-venta/components/inventory-tab.tsx`, `src/app/(app)/punto-de-venta/components/dialogs/category-dialog.tsx`, `src/app/(app)/vehiculos/components/vehicles-table.tsx`, `src/app/(app)/listadeprecios/page.tsx` | D11: Punto de venta con encabezado type-display y pestañas de la norma de Órdenes (activa bg-card, sin rojo; la activa se desplaza a la vista en móvil y ya no se encogen); filtros de Inventario sin desborde y activos en grafito; categoría, chips de Vehículos y pestañas de Lista de precios sin bg-red-700 |
| F01-11 | `src/app/(app)/vehiculos/page.tsx` | Vehículos: las pestañas usan la norma de Órdenes sin min-w ni shrink-0 (que twMerge quitaba): cada una mide su texto y la tira se desplaza por dentro sin encimarse |
| F01-12 | `src/app/(app)/vehiculos/[id]/page.tsx` | Detalle de vehículo: placa h1 con type-display en foreground (sin rojo ni 80 px) y con espacio para no encimarse con editar/borrar en móvil; ícono de fondo neutro; borrar con text-destructive y hover destructive-soft; «Chat» como Button outline con ícono text-success (el enlace wa.me no cambia) |
| F01-13 | `src/app/(app)/agenda/page.tsx`, `src/app/(app)/vehiculos/page.tsx`, `src/app/(app)/punto-de-venta/nueva-venta/page.tsx`, `src/app/(app)/facturacion/page.tsx`, `src/components/layout/tabbed-page-layout.tsx`, `src/app/(app)/listadeprecios/page.tsx`, `src/components/page-header.tsx`, `src/app/(app)/solicitudes/[id]/page.tsx` | h1 con la norma type-display (text-3xl, md:text-4xl, foreground) en Agenda, Vehículos, Nueva venta, Facturación, Lista de precios, Opciones (TabbedPageLayout), Solicitudes (PageHeader) y el detalle de solicitud; sin la barra border-l de POS/Lista de precios/Facturación; PageHeader deja la descripción en text-muted-foreground (estaba en primary-foreground/80, casi blanca) |
| F01-14 | `src/app/(app)/personal/components/staff-list-tab.tsx`, `src/app/(app)/usuarios/components/users-list-tab.tsx`, `src/app/(app)/punto-de-venta/components/sales-tab.tsx`, `src/app/(app)/punto-de-venta/components/suppliers-tab.tsx`, `src/app/(app)/punto-de-venta/components/purchases-tab.tsx`, `src/app/(app)/punto-de-venta/components/inventory-tab.tsx`, `src/app/(app)/administracion/components/detalles-reporte-content.tsx`, `src/app/(app)/vehiculos/components/vehicles-table.tsx`, `src/app/(app)/agenda/page.tsx`, `src/app/(app)/listadeprecios/components/vehicles-list-tab.tsx`, `src/components/shared/InventorySearchDialog.tsx` | Buscadores: la lupa va como leftIcon del Input (dentro del campo, sangría de 34 px) en Personal, Usuarios, POS (Ventas, Compras, Proveedores, Inventario), Caja › Movimientos, Vehículos, Agenda, Lista de precios y el diálogo de inventario; sin pl/h/bg/rounded en containerClassName; buscadores a todo el ancho en móvil; aria-label en los que no tenían |
| F01-15 | `src/app/(app)/punto-de-venta/components/pos-kpis.tsx`, `src/app/(app)/punto-de-venta/components/sales-tab.tsx`, `src/app/(app)/punto-de-venta/components/credit-tab.tsx`, `src/app/(app)/punto-de-venta/components/purchases-tab.tsx`, `src/app/(app)/agenda/page.tsx`, `src/app/(app)/listadeprecios/page.tsx` | Paleta cruda → tokens: indicadores del POS (Inventario, Ventas, Crédito, Compras) como tarjetas blancas con type-eyebrow y type-figure en foreground (warning/destructive solo cuando hay que actuar); insignias de venta con Badge success/waiting/blue/lightRed; chips de método con *-soft; avisos de POS, Agenda y Lista de precios con border-warning/30 bg-warning-soft text-warning |
| F01-16 | `src/components/shared/PaymentSection.tsx`, `src/app/(app)/administracion/components/dialogs/manual-cash-dialog.tsx`, `src/app/(app)/punto-de-venta/nueva-venta/components/pos-form.tsx`, `src/app/(app)/punto-de-venta/components/dialogs/item-dialog.tsx`, `src/app/(app)/punto-de-venta/components/register-purchase-dialog.tsx`, `src/app/(app)/opciones/components/config-taller/info-general-card.tsx`, `src/app/(app)/opciones/components/config-taller/contacto-adicional-card.tsx`, `src/app/(app)/agenda/components/AppointmentDialog.tsx`, `src/app/(app)/ticket/components/WhatsAppSendModal.tsx`, `src/app/(app)/vehiculos/components/vehicle-catalog-manager.tsx`, `src/app/(app)/listadeprecios/components/group-detail.tsx`, `src/app/(app)/listadeprecios/components/global-prices-tab.tsx`, `src/app/(app)/servicios/components/cards/mileage-service-card.tsx` | Formularios: el «$» y los íconos van como leftIcon dentro del campo (cobro de órdenes, caja manual, precio de artículo, Mi taller, contacto adicional, placa de la cita, teléfono del ticket); alto, sangría, alineación y tamaño pasan a className y containerClassName solo da ancho (carrito del POS, compras, catálogo, lista de precios, kilometraje); sin bg-white/bg-slate-50/border-slate-200/rounded-xl. Solo clases |
| F01-17 | `src/app/(app)/usuarios/components/user-form.tsx`, `src/app/(app)/punto-de-venta/components/dialogs/supplier-dialog.tsx`, `src/app/(app)/opciones/components/config-taller-content.tsx` | noValidate en el alta/edición de usuario, el diálogo de proveedor y Mi taller: el error del correo sale con FormMessage bajo el campo (zod ya lo valida en español) y no con la burbuja del navegador |
| F01-18 | `src/app/(app)/usuarios/components/users-list-tab.tsx`, `src/app/(app)/punto-de-venta/components/sales-tab.tsx` | Tarjetas móviles: en Usuarios el correo va bajo el nombre (truncate) y a la derecha solo el estado, sin desbordar a 398 px; en POS › Ventas el folio, cliente y fecha ocupan la columna flexible, el monto queda a la derecha y las insignias van en su propia fila |
| F01-19 | `src/app/(app)/ticket/components/TicketPreviewModal.tsx`, `src/app/(app)/ticket/components/WhatsAppSendModal.tsx`, `src/app/(app)/punto-de-venta/components/sales-tab.tsx`, `src/app/(app)/punto-de-venta/nueva-venta/page.tsx` | La acción de WhatsApp/compartir tiene una sola forma: Button outline con el ícono en text-success («Enviar Ticket», «Enviar» del envío a otro número, compartir de Ventas y de Nueva venta; «Chat» va en F01-12). Sin #25D366 con texto blanco (1.98:1) ni bg-green-50/bg-blue-50. Los enlaces y envíos no cambian |
| F01-20 | `src/app/(app)/ticket/components/TicketPreviewModal.tsx`, `src/app/(app)/servicios/components/dialogs/service-purchase-dialog.tsx` | Ticket de servicio: «Copiar como Imagen» como outline del sistema (sin morado), palomitas en text-success y el emoji del coche cambia por el ícono Car de lucide; los avisos de compra pierden el emoji ✅ y quedan en tipo oración |
| F01-21 | `src/app/(app)/punto-de-venta/components/suppliers-tab.tsx`, `src/app/(app)/punto-de-venta/components/inventory-tab.tsx`, `src/app/(app)/punto-de-venta/components/credit-tab.tsx`, `src/app/(app)/punto-de-venta/components/sales-tab.tsx`, `src/app/(app)/punto-de-venta/components/purchases-tab.tsx`, `src/app/(app)/punto-de-venta/components/dialogs/payable-payment-dialog.tsx`, `src/app/(app)/ticket/components/WhatsAppSendModal.tsx`, `src/app/(app)/agenda/components/AppointmentDialog.tsx`, `src/app/(app)/agenda/components/AppointmentCard.tsx`, `src/app/(app)/vehiculos/components/vehicles-table.tsx`, `src/app/(app)/vehiculos/components/vehicle-audit-manager.tsx`, `src/app/(app)/vehiculos/components/vehicle-catalog-manager.tsx`, `src/app/(app)/vehiculos/[id]/page.tsx` | Una sola familia en la app: font-mono pasa a tabular-nums en folios, RFC, SKU, teléfonos y montos, y a type-figure en las placas destacadas (POS, Agenda, Vehículos y su detalle, envío del ticket); no se toca el ticket térmico ni la guía |
| F01-22 | `src/app/(app)/vehiculos/page.tsx`, `src/app/(app)/punto-de-venta/nueva-venta/page.tsx`, `src/app/(app)/opciones/page.tsx`, `src/app/(app)/personal/components/comisiones-content.tsx`, `src/app/(app)/punto-de-venta/nueva-venta/components/pos-form.tsx`, `src/app/(app)/punto-de-venta/components/categories-tab.tsx`, `src/app/(app)/vehiculos/components/vehicles-table.tsx`, `src/app/(app)/vehiculos/components/vehicle-dialog.tsx`, `src/app/(app)/servicios/components/dialogs/vehicle-selector-dialog.tsx`, `src/app/(app)/listadeprecios/page.tsx`, `src/app/(app)/opciones/components/config-taller-content.tsx`, `src/app/(app)/opciones/components/config-ticket-content.tsx`, `src/components/shared/PaymentSection.tsx`, `src/components/shared/PaymentDetailsDialog.tsx`, `src/app/(app)/servicios/components/editor/service-editor.tsx` | Tipo oración en títulos, etiquetas y botones (1/2): Directorio de vehículos, Nueva venta, Finalizar venta, Opciones y configuración, Comisiones y rendimiento, Ingreso generado, Total a pagar, Nueva categoría, Nuevo/Editar vehículo, Todas las marcas, Seleccionar vehículo, Precios globales, Guardar cambios, Métodos de pago, Completar y cobrar, Recepción y entrega, Asesor de servicio, Técnico asignado |
| F01-23 | `src/app/(app)/punto-de-venta/components/inventory-tab.tsx`, `src/app/(app)/punto-de-venta/components/suppliers-tab.tsx`, `src/app/(app)/punto-de-venta/components/sales-tab.tsx`, `src/app/(app)/opciones/components/config-taller/info-general-card.tsx`, `src/app/(app)/opciones/components/config-taller/contacto-adicional-card.tsx`, `src/app/(app)/vehiculos/[id]/page.tsx`, `src/app/(app)/servicios/components/cards/vehicle-info-card.tsx` | Tipo oración (2/2): Agregar ítem, Nuevo proveedor, Nueva venta (Ventas), Perfil del taller, Identidad visual, Actualizar logo, Contacto adicional, Directorio de vehículos (detalle), Seleccionar vehículo |
| F01-24 | `src/app/(app)/vehiculos/components/vehicles-table.tsx` | Vehículos: los 4 indicadores-filtro pasan a la norma del Tablero (tarjeta blanca, type-eyebrow, type-figure en foreground; destructive/warning solo con conteo > 0; el filtro activo con borde foreground), sin fondos slate/emerald/red/amber ni hover:scale |
| F01-25 | `src/app/(app)/vehiculos/page.tsx`, `src/app/(app)/vehiculos/components/vehicles-table.tsx` | Tipo oración en Vehículos: pestañas «Auditoría de datos» y «Catálogo de marcas y modelos» y el filtro «Todos los modelos» |
| F01-26 | `src/app/(app)/servicios/components/cards/vehicle-info-card.tsx` | Cotización desde solicitud: el teléfono del resumen sale con formato (formatPhoneDisplay) |
| F01-27 | `src/app/(app)/vehiculos/[id]/page.tsx` | Detalle de vehículo (ajuste de F01-12): la placa en móvil a text-3xl y sin break-all, para que no se parta (EMU-01/4) junto a los botones |
| F08-1 | `src/app/(app)/ticket/components/WhatsAppSendModal.tsx` | Sangría del className del botón Enviar alineada con sus props hermanas en WhatsAppSendModal (solo formato) |
| F07-1 | `src/app/(public)/facturar/page.tsx` | El h1 de /facturar usa type-display (text-2xl sm:text-3xl), igual que sus hermanas del grupo (public) /s/[id]/not-found y error; /facturar es de la línea clara del portal, no del sitio oscuro (site). |
| F05-1 | `src/app/(public)/s/[id]/public-service-portal.tsx` | Portal /s/[id]: cuando una acción del cliente (confirmar, rechazar, agendar, firmar) es rechazada por el servidor, la página también se relee con router.refresh(), así la pestaña vieja deja de mostrar la fase y los botones que ya no aplican junto al aviso de error. |
| F06-1 | `src/app/(app)/agenda/components/AppointmentCard.tsx`, `src/app/(app)/agenda/components/AppointmentDialog.tsx`, `src/app/(app)/vehiculos/components/vehicle-audit-manager.tsx`, `src/app/(app)/vehiculos/components/vehicle-catalog-manager.tsx`, `src/app/(app)/vehiculos/[id]/page.tsx` | Paleta cruda → tokens en Agenda (tarjeta y diálogo de cita), auditoría y catálogo de vehículos y detalle de vehículo: slate/gray → muted/border/foreground, emerald → success, amber → warning, red → destructive, blue/sky → info, purple → violet, bg-white → bg-card; botones con bg-slate-800 pasan a la variante default grafito; el banner oscuro de Auditoría pasa a tarjeta clara (D11) con cifras en color solo si hay conteo > 0 |
| F06-2 | `src/app/(app)/punto-de-venta/components/sales-tab.tsx` | Ticket de una venta cancelada: se ocultan «Copiar imagen» y «Compartir» y se muestra «Venta cancelada: el ticket no se copia ni se comparte»; los handlers también se niegan si la venta está cancelada |
| P03-1 | `src/schemas/service-form.ts`, `tests/unit/service-record.test.ts` | H01 (alta): el autoguardado valida sellingPrice ≥ 0 con la misma regla del guardado explícito; ya no escribe partidas con precio negativo. Test + mutación |
| P04-1 | `src/lib/service-permissions.ts`, `src/app/(app)/servicios/components/shared/daily-earnings.tsx`, `src/app/(app)/servicios/components/lists/active-services-list.tsx`, `tests/unit/service-orders.test.ts` | H21: «Cobrado hoy» de Órdenes solo con viewRevenue (finances:view y rol de personal); el Técnico ya no ve el dinero del día. Verificado como Técnico @393; test en service-orders |
| P05-1 | `src/app/(app)/administracion/components/resumen-mensual-tab.tsx` | H16: el Resumen llamaba «Total cobrado» a un total devengado que incluye ventas a crédito sin cobrar. Ahora «Total de ingresos (con IVA)» con nota del crédito pendiente; las cifras no cambian |
| P06-2 | `src/app/(site)/_components/quote-form.tsx` | Cotiza: candado síncrono (ref) en el envío: dos clics seguidos ya no crean dos solicitudes |
| P06-1 | `src/components/shared/ServiceSheetContent.tsx` | Portal: en una orden entregada el renglón dice «Saldo al entregar» (no «Saldo», que se leía como deuda pendiente) |

---

## Revisión de la sesión principal tras el informe (16-dic-2026, madrugada)

Las cuatro observaciones del humo se revisaron con los emuladores re-sembrados y `dev:emu` en el 3002 (orden `emu-cr-en-taller`, como Superadmin):

1. **«Saldo $2,750» en el portal de una orden entregada (R1, RNR-00008): confirmado y arreglado (P06-1).** El cobro (`completeService`) exige que los pagos sumen el total menos el anticipo, así que una orden entregada no debe nada; pero la hoja pública rotulaba ese renglón «Saldo» al estar entregada (`ServiceSheetContent.tsx`, desde el Corte 16) y se leía como deuda. Ahora dice «Saldo al entregar», el mismo texto ya aprobado que se muestra antes de entregar. No se escribió «Saldo cobrado al entregar», como dice la app (`pre-intake-card.tsx`), porque el saldo también se puede liquidar con «Crédito» y eso sería falso. Si el dueño quiere otra redacción, como «Pagado al entregar», es copy público y lo decide él. Se verificó en el portal: «Total $5,500 · Anticipo recibido $2,750 · Saldo al entregar $2,750».
2. **La etapa se queda en «9. Lavado» tras entregar (R1): no es regresión de F01-2 y el dato queda bien.** Se entregó `emu-cr-en-taller` desde «4. Enderezado». Detrás del diálogo del ticket, el editor siguió mostrando «4/10 · Enderezado», porque el formulario no recarga `bodyworkStage` del registro que devuelve el cobro. Al recargar mostró «10/10 · Entrega», que es lo guardado. La prueba de emulador `completeService deja la etapa en Entrega con su entrada en la bitácora` (`tests/emulator/service-promise.test.ts`) pasa. F01-2 solo cambia el botón «Pasar a». Severidad baja: el desfase solo se ve detrás del diálogo del ticket, que al cerrarse lleva a la lista. Queda anotado para el Corte 20; no se tocó el formulario, por el riesgo de pisar la mezcla de tres vías.
3. **Una recarga del editor del Técnico terminó una vez en la lista (R5): no se reprodujo.** Pasó una sola vez, en una corrida que cruzó la medianoche de CDMX, cuando `useAuth` cierra la sesión. Queda como observación.
4. **Doble envío en /cotiza (R3): candado síncrono agregado (P06-2), sin reproducir el duplicado.** `onSubmit` solo se protegía con `state === 'sending'`, que no cambia hasta el siguiente render. Se agregó un `useRef` (`inFlight`). Medido en el emulador contando `quoteRequests` por REST: con el arreglo, dos clics a 30 ms crean 1 solicitud y dos clics síncronos también crean 1. **Sin el arreglo (revertido con `qa-fix.sh`), dos clics síncronos también crearon 1** (la prueba con `requestSubmit()` no envió nada en ninguno de los dos casos, así que no cuenta): en esta corrida el duplicado que vio R3 no se reprodujo, así que P06-2 queda como candado defensivo. Lo definitivo sería la idempotencia en el servidor (un `requestId` en `submitQuoteRequest`), que se propone para el Corte 20.

Además se revisaron las demás observaciones del humo de «No resueltos»:

5. **«El Tablero marcaba $0.00 del 16-dic» (R6): no es defecto.** El seed fecha sus movimientos con relación al día en que corre; esa corrida se sembró el 15-dic y, pasada la medianoche, el 16-dic aún no tenía filas. Se volvió a sembrar el 16-dic: el Tablero dio «Ingresos del día · con IVA» **$9,510.00**, y las filas de ingreso del 16-dic en Caja › Movimientos suman lo mismo: 620 + 360 + 4,000 + 1,160 + 1,890 + 1,160 + 320 = **$9,510**. El total de Movimientos ($11,510) es de todo diciembre, que es su rango por defecto. El «Ingresos $6,890» del Corte son las entradas de caja, una definición distinta a propósito (actas 004 y 017).
6. **«Eliminar reporte 1» visible para el Técnico (R5): está dentro del contrato.** `TECHNICIAN_FIELDS` (`src/lib/service-permissions.ts`) incluye `photoReports`, así que el Técnico puede administrar los reportes de fotos. Si el dueño no quiere que el Técnico los borre, es una regla de permisos que decide él.
7. **«Los h1 del sitio se leen pegados» (R3): no es defecto.** Los titulares usan `<br />`. `textContent` los junta, pero el nombre accesible los separa: el árbol de accesibilidad de Playwright da `heading "Cotiza con fotos." [level=1]`, y Lighthouse marca accesibilidad 100 en las 9 páginas.

Con esto el registro queda en **53 arreglos** (46 del workflow y 7 de la sesión principal: P01-1 a P06-2), todos `aplicado` en `qa-fix.sh list`.
