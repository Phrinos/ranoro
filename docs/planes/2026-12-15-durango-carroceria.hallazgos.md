# Hallazgos de la auditoría forense — registro para el plan durango-carroceria

Generado el 2026-12-15 desde el workflow `wf_07779df4-b85` (8 buscadores, 3 mapas, un verificador Opus por área).
Foto del código del 15-dic-2026 a las 02:44 (árbol de Antigravity sin commitear): **las líneas pueden haberse movido**;
busca por el símbolo, no por el número.

- **369 confirmados** (aquí), **25 refutados** (fuera de este registro) y **75 hallazgos V** (los
  encontró el verificador; nadie más los revisó: reproducir antes de arreglar y, si no se reproduce, informarlo).
- Severidad: la del verificador cuando difiere de la del buscador. Las áreas de código van de más a menos grave; los
  mapas (FLOT, PIVOT, WEB) van en el orden de ejecución que propuso su autor.
- «Nota del verificador (el arreglo propuesto NO basta)» = el verificador confirmó el defecto pero rechazó o completó el
  arreglo: manda su nota.
- Cada corte del plan lista en «Cubre» los ids que le tocan. Un id que no aparece en ningún corte se reporta en el acta
  del corte de su área.

## SRV — Órdenes de servicio (42)

### SRV-03 · alto · datos
- **Dónde:** `src/app/(app)/servicios/[id]/page.tsx:86`
- **Qué:** normalizeForForm pisa `itemName` (descripción del trabajo) con `name` (tipo de servicio) en cada guardado y en cada carga: la descripción que escribe el usuario nunca se persiste cuando hay tipo seleccionado.
- **Arreglo propuesto:** No remapear items en normalizeForForm para docs nuevos: `name` = tipo, `itemName` = descripción tal cual. Si hace falta compatibilidad con legacy (name=descripción, serviceType=tipo), aplicarla sólo cuando `item.serviceType` exista (`item.serviceType ? {name: item.serviceType, itemName: item.itemName \|\| item.name} : item`). Quitar la llamada a normalizeForForm en las rutas de guardado (sólo hidratación).
- **Nota del verificador (el arreglo propuesto NO basta):** La rama condicional propuesta (`item.serviceType ? {...} : item`) deja sin itemName a los items que solo traen `name`, una forma que el código actual sí contempla con `item.name \|\| item.itemName`; como el schema exige itemName (service-form.ts:18), esos items fallarían la validación. Mejor `name: item.name` e `itemName: item.itemName ?? item.name`, sin serviceType. Las descripciones ya pisadas no se recuperan solas: hay que medir con un script en dry-run cuántos items tienen itemName igual a name.

### SRV-04 · alto · dinero
- **Dónde:** `src/lib/services/service.service.ts:282`
- **Qué:** completeService no es idempotente ni valida el estado previo, y el diálogo de cobro no bloquea doble envío: un doble clic descuenta stock y registra caja/comisiones dos veces.
- **Arreglo propuesto:** Hacer completeService una transacción (runTransaction) que lea serviceRecords/{id} y aborte si status ya es 'Entregado' o 'Cancelado'; calcular stock/ingresos desde el doc leído. En el diálogo, `await onConfirm(...)`, deshabilitar el botón con estado local `isSubmitting` y cerrar sólo al terminar.
- **Nota del verificador:** Correcto: runTransaction que lea el doc y aborte si está Entregado o Cancelado, más `await onConfirm` con un estado local de envío. El llamador con batch externo (services-provider.tsx:101) hay que migrarlo o borrarlo; hoy es código muerto (SRV-27).

### SRV-05 · alto · dinero
- **Dónde:** `src/app/(app)/servicios/components/cards/status-controls-card.tsx:22`
- **Qué:** El selector de estado permite poner 'Entregado' o 'Cancelado' a mano: se guarda el estado final sin completeService/cancelService (sin stock, sin caja, sin deliveryDateTime, sin motivo), y el autosave lo persiste sin pasar por la validación Zod.
- **Arreglo propuesto:** Quitar 'Entregado' y 'Cancelado' de STATUS_OPTIONS (sólo se alcanzan con completeService/cancelService) y retirar o soportar 'Proveedor Externo' en onActiveServicesUpdate. Hacer que handleQuietSave valide con serviceFormSchema.safeParse y que saveService rechace cambios de status a Entregado/Cancelado.
- **Nota del verificador:** Hay que seguir mostrando la etiqueta cuando el doc ya está en un estado final; si no, el Select de un servicio entregado queda vacío. Para que saveService rechace el cambio hay que comparar contra el doc leído, porque un guardado legítimo de un servicio ya entregado (superadmin) también lleva status 'Entregado'.

### SRV-09 · alto · datos
- **Dónde:** `src/lib/services/service.service.ts:237`
- **Qué:** saveService reescribe el doc y la copia pública desde el estado del formulario (con autosave cada 30 s): si el cliente firmó/confirmó/canceló desde el portal mientras el asesor tenía el editor abierto, el guardado pisa la copia pública con null y puede resucitar el estado anterior.
- **Arreglo propuesto:** En saveService/updateService construir la copia pública a partir del doc fusionado leído de Firestore (como hace updateService) y no escribir campos que el formulario no editó; excluir de la escritura los campos gestionados por el portal (customerSignature*, appointmentStatus) salvo cambio explícito; en el editor, escuchar el doc con onSnapshot y avisar/mergear cambios remotos.
- **Nota del verificador:** Escribir solo dirtyFields, o actualizar con lista blanca, y nunca status, payments ni firmas desde el autosave. Agregar control optimista (updatedAt o version en transacción). buildPublicData no debe escribir null para campos ausentes.

### SRV-10 · alto · bug
- **Dónde:** `src/app/(app)/servicios/components/dialogs/service-purchase-dialog.tsx:435`
- **Qué:** ServicePurchaseDialog (y el ItemDialog de 'crear insumo') se renderizan dentro de <form id="service-form">; sus <form> en Portal propagan el submit por el árbol de React al form del servicio, que se guarda y navega a la lista.
- **Arreglo propuesto:** En el onSubmit interno llamar `e.stopPropagation()` (envolver: `onSubmit={(e)=>{e.stopPropagation(); form.handleSubmit(handleSubmit)(e)}}`), o renderizar los diálogos fuera del <form id=service-form> (hermanos, no hijos), igual que SignatureDialog.
- **Nota del verificador:** stopPropagation en ServicePurchaseDialog y también en ItemDialog, o sacar ambos diálogos del form del servicio.

### SRV-14 · alto · datos
- **Dónde:** `src/app/(app)/servicios/[id]/page.tsx:321`
- **Qué:** Al guardar se descartan en silencio los trabajos sin tipo de servicio aunque tengan descripción y precio; el esquema Zod sólo exige itemName, no name.
- **Arreglo propuesto:** Hacer `name` obligatorio en serviceItemSchema (mensaje 'Selecciona el tipo') o filtrar por `itemName`/precio; nunca eliminar silenciosamente filas con datos.
- **Nota del verificador:** Además de no descartar filas, recalcular totalCost desde las partidas guardadas.

### SRV-35 · alto · datos
- **Dónde:** `src/app/(public)/s/[id]/page.tsx:264`
- **Qué:** El branding del ticket y de la hoja pública sale de localStorage ('workshopTicketInfo') del navegador del staff; el cliente (otro dispositivo) siempre ve defaultTicketSettings hardcodeado de Aguascalientes, y el enlace público usa window.location.origin.
- **Arreglo propuesto:** Leer la configuración pública del taller desde Firestore (`workshopConfig`, ya existe y es pública) en TicketPreviewModal, ServiceSheetContent y el portal; centralizar el origin público en una constante (https://ranoro.mx).
- **Nota del verificador:** Leer workshopConfig, cargado con los datos de Durango, y quitar el código fijo.

### SRV-V04 · alto · flujo-roto
- **Dónde:** `src/app/(public)/s/actions.ts:117`
- **Qué:** Las citas que agenda el cliente desde el portal no llegan a la Agenda.
- **Arreglo propuesto:** Que la acción también cree un doc en appointments, o que la Agenda lea los serviceRecords en estado Agendado.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### SRV-07 · medio · bug
- **Dónde:** `src/app/(app)/servicios/[id]/page.tsx:123`
- **Qué:** La ruta estática /servicios/nuevo re-exporta el page de [id], pero useParams() no trae `id` ahí: `isEditMode` es siempre true, así que el flujo 'crear' (título, toast, diálogo de compartir) nunca se ejecuta.
- **Arreglo propuesto:** Derivar el modo de la ruta: `const isEditMode = typeof serviceId === 'string' && serviceId !== 'nuevo'` (o usar usePathname()). Mejor, crear un componente <ServiceEditorPage mode='new'\|'edit'> y que nuevo/page.tsx lo monte con mode='new'.
- **Nota del verificador:** `typeof serviceId === 'string' && serviceId !== 'nuevo'` es correcto. Al reactivarse el diálogo de compartir, este genera otro publicId con Math.random si el objeto no lo trae (page.tsx:267-270); conviene resolver antes SRV-V01.

### SRV-08 · medio · ruta-rota
- **Dónde:** `src/app/(app)/servicios/page.tsx:43`
- **Qué:** Todo `router.push('/servicios?tab=…')` y el enlace de la agenda `/servicios/nuevo?vehicleId=…&appointmentId=…` se ignoran: la página usa useState('activos') y nadie lee searchParams.
- **Arreglo propuesto:** Leer `useSearchParams()` en servicios/page.tsx para inicializar/sincronizar la pestaña; en el editor, leer vehicleId/appointmentId del query al crear el borrador y vincular la cita.
- **Nota del verificador:** Correcto. En Next 16, useSearchParams en una página cliente necesita un límite de Suspense; sin él falla el prerender del build. Validar el tab contra la lista de pestañas existentes.

### SRV-11 · medio · ux
- **Dónde:** `src/app/(app)/servicios/[id]/page.tsx:419`
- **Qué:** El botón 'Eliminar'/'Cancelar' de StatusControlsCard llama directo a handleConfirmDelete: la cotización se borra sin confirmación ni permiso, y cancelar un servicio es imposible salvo para un superadmin que ya haya tecleado el motivo en el otro diálogo; los textos dicen 'eliminar permanentemente' pero se cancela.
- **Arreglo propuesto:** Un único flujo: botón → ConfirmDialog con motivo obligatorio → cancelService (y borrar sólo cotizaciones, gateado por services:delete y con try/catch + toast). Corregir los textos para decir 'Cancelar servicio'.
- **Nota del verificador:** Alinear el gate de la UI con las reglas: `allow delete: if isSuperAdmin()`, así que services:delete por sí solo no basta.

### SRV-12 · medio · bug
- **Dónde:** `src/app/(app)/servicios/components/editor/service-editor.tsx:327`
- **Qué:** `onNewInventoryItemCreated` es un stub que devuelve `{}`: 'Crear insumo' desde un trabajo muestra 'Insumo Creado y Añadido' pero no crea nada y el insumo agregado queda sin supplyId y se descarta al guardar.
- **Arreglo propuesto:** Implementar el callback con inventoryService.saveItem (o la capa que corresponda) devolviendo el InventoryItem creado, o quitar el botón de crear insumo en este contexto.

### SRV-13 · medio · bug
- **Dónde:** `src/app/(app)/servicios/components/editor/service-editor.tsx:150`
- **Qué:** La firma de entrega capturada en el editor se guarda en `deliverySignatureDataUrl`, pero toda la app (pestaña, portal, hoja pública, copia pública) lee `customerSignatureDelivery`: la firma capturada nunca se muestra ni se publica.
- **Arreglo propuesto:** Mapear delivery → 'customerSignatureDelivery' y migrar docs que tengan `deliverySignatureDataUrl`. Añadir el campo al schema Zod para que no dependa del passthrough.
- **Nota del verificador:** La migración de los docs que tienen deliverySignatureDataUrl requiere un script de producción en dry-run.

### SRV-15 · medio · datos
- **Dónde:** `src/lib/services/service.service.ts:108`
- **Qué:** buildPublicData no copia safetyInspection, photoReports, vehicleConditions, fuelLevel, customerItems, vehicle, payments ni invoice*; el portal /s/[id] (y la hoja pública) leen justo esos campos, así que el cliente nunca ve inspección, fotos ni ingreso del vehículo.
- **Arreglo propuesto:** Ampliar buildPublicData con los campos públicos seguros (photoReports, vehicleConditions, fuelLevel, customerItems, safetyInspection resumida, invoiceId/Url, payments si se desea) o dejar de ofrecerlos en el portal; evitar copiar PII innecesaria.

### SRV-16 · medio · datos
- **Dónde:** `src/lib/services/service.service.ts:225`
- **Qué:** El folio nunca se asigna: saveService no escribe `folio`, y la UI muestra tres 'folios' distintos del mismo servicio (últimos 6 del id, id completo, últimos 8 del publicId).
- **Arreglo propuesto:** Asignar un folio secuencial/legible en servidor al crear (contador en system/ o RNR-xxxx con verificación) y usarlo en lista, ticket, portal, búsqueda y /facturar. Eliminar la rama muerta o usarla de verdad.
- **Nota del verificador:** system/* tiene `allow write: false`, así que el contador debe vivir en el servidor (Admin SDK, en transacción).

### SRV-17 · medio · seguridad
- **Dónde:** `src/app/(app)/servicios/[id]/page.tsx:303`
- **Qué:** El módulo de servicios no gatea por permiso: rutas, guardar, cancelar, cobrar y tipos de servicio sólo requieren sesión; firestore.rules deja al Técnico escribir status/payments en cualquier servicio.
- **Arreglo propuesto:** Envolver las rutas con RequirePermission (como agenda) y verificar services:create/edit/delete en cada submit handler; en firestore.rules restringir al Técnico a una lista blanca de campos (technicianId, subStatus, photoReports, safetyInspection, notes) y prohibir status/payments/deliveryDateTime.

### SRV-18 · medio · rendimiento
- **Dónde:** `src/app/(app)/servicios/[id]/page.tsx:210`
- **Qué:** Abrir un servicio descarga TODAS las colecciones (vehículos, usuarios con firmas, inventario, y toda serviceRecords con firmas/fotos) antes de pedir el documento; el provider del layout ya suscribe vehículos/usuarios/tipos, así que se leen dos veces.
- **Arreglo propuesto:** getDoc del servicio primero y render; cargar vehículo/historial del vehículo con onServicesForVehicleUpdate/query where vehicleId; reutilizar los datos del ServicesProvider; añadir `let cancelled=false` + cleanup.

### SRV-19 · medio · bug
- **Dónde:** `src/components/shared/ServiceSheetContent.tsx:619`
- **Qué:** El botón 'Cancelar Cita' del portal usa un handler interno que no refresca la página (el handler de la page queda muerto) y el texto promete 'puedes volver a agendar' cuando la acción deja el servicio en estado terminal Cancelado.
- **Arreglo propuesto:** Usar la prop onCancelAppointment de la page (que ya recarga) y eliminar el handler interno; en cancelAppointmentAction volver el servicio a 'Cotizacion' (limpiando appointment*) en lugar de 'Cancelado', o corregir el texto.
- **Nota del verificador:** Volver a Cotizacion es coherente con la nueva precondición, que solo permite agendar desde Cotizacion o Agendado.

### SRV-20 · medio · bug
- **Dónde:** `src/app/(app)/servicios/components/cards/status-controls-card.tsx:31`
- **Qué:** Los sub-estados que ofrece el editor no existen en el tipo ServiceSubStatus ni en getStatusInfo/portal: los badges nunca reflejan el sub-estado elegido.
- **Arreglo propuesto:** Unificar un único enum de sub-estados (y aprovechar el pivot: Desmontaje, Enderezado, Preparación, Pintura, Pulido, Listo para entrega) en types/index.ts y usarlo en el selector, getStatusInfo, portal y lista; mostrar appointmentStatus en la tarjeta.
- **Nota del verificador:** Los valores legacy del subestado hay que mapearlos al cambiar el enum.

### SRV-32 · medio · datos
- **Dónde:** `src/hooks/useAutosave.ts:51`
- **Qué:** El autosave guarda sin validar: un formulario a medio llenar crea documentos reales (cotización sin vehículo/cliente) y su copia en publicServices apenas el usuario escribe algo.
- **Arreglo propuesto:** Sólo autosalvar si el doc ya existe o el formulario pasa safeParse del schema mínimo (vehicleId + cliente); para borradores nuevos exigir un primer 'Guardar' explícito.

### SRV-33 · medio · ruta-rota
- **Dónde:** `src/app/(app)/servicios/components/editor/service-editor.tsx:335`
- **Qué:** El resumen de pago del editor monta PaymentSection con `onOpenValidateDialog={() => {}}`, por lo que el botón 'Validar' de tarjetas se muestra sin hacer nada; además permite capturar `payments` en una orden no entregada sin movimientos de caja.
- **Arreglo propuesto:** No pasar el prop (no muestra el botón) o implementar la validación; ocultar la captura de pagos hasta el cobro (dejarla sólo en PaymentDetailsDialog).
- **Nota del verificador:** Ocultar la captura de pagos elimina los anticipos. Si se necesitan, conviene registrarlos en caja cuando se capturan.

### SRV-V01 · medio · datos
- **Dónde:** `src/lib/services/service.service.ts:230`
- **Qué:** Un servicio nuevo recibe un publicId distinto en cada guardado. Cada autosave crea otra copia pública con datos personales, y las anteriores quedan huérfanas.
- **Arreglo propuesto:** Generar el publicId al crear el borrador y limpiar los huérfanos con un script en dry-run.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### SRV-V02 · medio · permisos
- **Dónde:** `src/lib/services/service.service.ts:244`
- **Qué:** El Técnico no puede guardar desde el editor, porque el mismo batch escribe publicServices y eso solo lo permiten las reglas a staff.
- **Arreglo propuesto:** Una Server Action con lista blanca de campos para el técnico.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### SRV-V03 · medio · dinero
- **Dónde:** `src/app/(app)/servicios/[id]/page.tsx:508`
- **Qué:** El Superadministrador puede editar un servicio ya Entregado sin que se ajusten stock ni caja.
- **Arreglo propuesto:** Bloquear partidas y pagos en servicios entregados, o guardar un snapshot de lo descontado.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### SRV-21 · bajo · ux
- **Dónde:** `src/app/(app)/servicios/components/PhotoReportTab.tsx:49`
- **Qué:** PhotoReportTab muestra todos los photoReports sin filtrar por `category`: la pestaña 'Recepción' y la de 'Inspección' enseñan (y editan) los mismos reportes.
- **Arreglo propuesto:** Filtrar `fields` por `watch(...category) === category` (conservando el índice real) y borrar de Storage al eliminar fotos/reportes.
- **Nota del verificador:** Los reportes sin category hay que tratarlos como 'service'.

### SRV-22 · bajo · dinero
- **Dónde:** `src/app/(app)/servicios/components/lists/history-list.tsx:104`
- **Qué:** El historial agrupa por fecha de recepción (serviceDate) por defecto y HistorySummary suma pagos, mientras DailyEarnings suma totalCost: los ingresos del periodo no cuadran entre vistas ni con el día real de cobro.
- **Arreglo propuesto:** Default dateField='deliveryDateTime' para ingresos, y una sola función de ingresos (suma de payments) reutilizada en DailyEarnings, HistorySummary y exportación.

### SRV-23 · bajo · bug
- **Dónde:** `src/app/(app)/servicios/components/lists/history-list.tsx:150`
- **Qué:** El filtro rápido 'Sin Cobrar' excluye todo servicio con total > 0, por lo que sólo muestra servicios de $0.
- **Arreglo propuesto:** Usar sólo `!hasPay` (y status==='Entregado') como criterio de 'sin cobrar'.
- **Nota del verificador:** Decidir cómo cuenta el pago a Crédito.

### SRV-24 · bajo · bug
- **Dónde:** `src/app/(app)/servicios/components/SafetyChecklist.tsx:152`
- **Qué:** El bloque 'Firma del Técnico' del checklist muestra firma y nombre del ASESOR.
- **Arreglo propuesto:** Leer technicianName y technicianSignatureDataUrl.

### SRV-25 · bajo · dinero
- **Dónde:** `src/lib/services/service.service.ts:35`
- **Qué:** pickTotal da prioridad al campo legacy `total` sobre `totalCost`, así que un doc migrado conserva el total viejo aunque se editen los trabajos; tampoco se redondea a 2 decimales.
- **Arreglo propuesto:** Priorizar `totalCost` calculado desde serviceItems (suma redondeada con Math.round(x*100)/100) y descartar `total` legacy tras migrarlo.
- **Nota del verificador:** Antes de cambiarlo, medir en dry-run cuántos docs tienen `total` distinto de totalCost.

### SRV-26 · bajo · patron
- **Dónde:** `src/app/(app)/servicios/[id]/page.tsx:589`
- **Qué:** Los subárboles [id] (/servicios/[id] y /s/[id]) no tienen error.tsx ni not-found.tsx; el 404 y los errores se resuelven con estado local, y el portal público muestra el error crudo.
- **Arreglo propuesto:** Agregar error.tsx (con reset()) y not-found.tsx en servicios/[id] y (public)/s/[id], y usar notFound() cuando getDoc no exista.

### SRV-27 · bajo · codigo-muerto
- **Dónde:** `src/lib/services/service.service.ts:378`
- **Qué:** Código muerto comprobado por grep (sin importadores ni referencias por string): saveMigratedServices, onServicesUpdate, onScheduledServicesUpdate, deleteService (sólo vía provider sin llamadores), y toda la cadena de 'Cobrar' desde listas.
- **Arreglo propuesto:** Eliminar los símbolos muertos; si se quiere 'Cobrar' en la lista, conectar el botón y reutilizar un único flujo de completar (ver SRV-04).
- **Nota del verificador:** service.service.ts se está editando en otra sesión: coordinar antes de borrar.

### SRV-28 · bajo · redundancia
- **Dónde:** `src/app/(app)/servicios/activos/page.tsx:1`
- **Qué:** activos/, cotizaciones/ e historial/ duplican las pestañas de /servicios; /servicios/activos no está enlazada en ningún sitio y las otras dos sólo desde el sidebar.
- **Arreglo propuesto:** Dejar una sola vista con tabs (y rutas redirect o searchParams) y borrar las páginas duplicadas.
- **Nota del verificador:** Primero SRV-08.

### SRV-29 · bajo · fuga
- **Dónde:** `src/lib/services/service.service.ts:147`
- **Qué:** Los listeners onServicesUpdate/onActiveServicesUpdate/onHistoricalServicesUpdate/onScheduledServicesUpdate no tienen callback de error: ante permission-denied transitorio o índice faltante el spinner de ActiveServicesList no se apaga.
- **Arreglo propuesto:** Pasar un callback de error que registre y devuelva el último estado/[] (como ya hace onServicesForVehicleUpdate) y haga setIsLoading(false).
- **Nota del verificador:** Que el callback de error solo registre y apague el loading, sin poner un estado de error irreversible.

### SRV-30 · bajo · bug
- **Dónde:** `src/app/(app)/servicios/components/lists/active-services-list.tsx:70`
- **Qué:** Manejo de zona horaria incorrecto: toZonedTime(...).toISOString() sólo es correcto si el navegador ya está en America/Mexico_City; HistoryList usa la zona del navegador; los límites del día se recalculan en cada render y no se refrescan tras medianoche.
- **Arreglo propuesto:** Calcular límites con fromZonedTime(startOfDay(toZonedTime(now,TZ)),TZ) en un helper compartido, memoizar por día y re-suscribir al cambiar la fecha.

### SRV-31 · bajo · datos
- **Dónde:** `src/lib/services/service.service.ts:232`
- **Qué:** createdAt se reescribe con serverTimestamp() en cada autosave de un borrador, porque el formulario no conserva el createdAt devuelto.
- **Arreglo propuesto:** Usar `createdAt` sólo en el primer set (isNew) o leerlo del doc existente; excluirlo del merge en actualizaciones.

### SRV-34 · bajo · bug
- **Dónde:** `src/lib/services/service.service.ts:324`
- **Qué:** completeService/saveService/cancelService hacen batch.update sobre vehicles/{id} y publicServices/{id}: si el doc no existe (vehículo borrado, servicio legacy sin copia pública) todo el batch falla, incluido el cobro y el stock.
- **Arreglo propuesto:** Usar set(..., {merge:true}) para las copias denormalizadas (o verificar existencia dentro de la transacción).
- **Nota del verificador (el arreglo propuesto NO basta):** Hacer set merge sobre vehicles crearía un vehículo fantasma con solo lastServiceDate. Hay que verificar que exista u omitir esa escritura.

### SRV-36 · bajo · ux
- **Dónde:** `src/app/(app)/servicios/components/lists/history-list.tsx:128`
- **Qué:** La búsqueda del historial sólo opera sobre el rango de fechas cargado (la consulta Firestore siempre está acotada), aunque el campo promete buscar por nombre/folio/vehículo.
- **Arreglo propuesto:** Aviso junto al buscador o búsqueda por placa/cliente vía consulta propia (índice) cuando hay término.
- **Nota del verificador:** El aviso ya existe; lo que sigue útil es la búsqueda por consulta propia.

### SRV-37 · bajo · patron
- **Dónde:** `src/app/(app)/servicios/components/dialogs/service-purchase-dialog.tsx:117`
- **Qué:** El diálogo escribe en inventoryItems directo con addDoc/collection desde el componente (fuera de la capa de servicios) y sin cleanObjectForFirestore.
- **Arreglo propuesto:** Mover a inventoryService.saveItem (que ya sanea y mapea campos) y reutilizarlo también para SRV-12.

### SRV-38 · bajo · bug
- **Dónde:** `src/app/(app)/servicios/components/SafetyChecklist.tsx:157`
- **Qué:** Las fotos de la inspección se agregan con setValue sin shouldDirty: no activan el autosave ni el aviso de cambios sin guardar.
- **Arreglo propuesto:** Pasar `{ shouldDirty: true }`.

### SRV-39 · bajo · patron
- **Dónde:** `src/app/(public)/s/[id]/page.tsx:19`
- **Qué:** El portal público importa componentes de (app) (TicketPreviewModal → html2canvas, WhatsAppSendModal, iconify) y hace getPublicServiceData (Server Action con escritura de 'auto-repair') seguido de un getDoc redundante en cada visita.
- **Arreglo propuesto:** Hacer la reparación una sola vez al escribir (buildPublicData ya la cubre) o devolver los datos desde la acción y no releer; extraer el ticket compartible a un módulo ligero (dynamic import) para /s.

### SRV-40 · bajo · redundancia
- **Dónde:** `src/app/(app)/ticket/components/WhatsAppSendModal.tsx:22`
- **Qué:** normalizePhone y formatPhoneDisplay están duplicados idénticos en WhatsAppSendModal y TicketPreviewModal; el modal compone enlaces api.whatsapp.com/send (no es el bot retirado, pero conviene unificar con wa.me).
- **Arreglo propuesto:** Extraer un helper en src/lib (phone.ts) y usar wa.me en un solo lugar.

### SRV-41 · bajo · ux
- **Dónde:** `src/app/(app)/servicios/components/cards/service-list-card.tsx:234`
- **Qué:** La tarjeta marca 'Por cobrar' a todo lo que no esté Entregado/Cancelado, incluyendo Cotizaciones y Agendados.
- **Arreglo propuesto:** Mostrar 'Por cobrar' sólo para status 'En Taller' (y sin pagos).


## POS — Punto de venta, inventario y compras (32)

### POS-01 · alto · bug
- **Dónde:** `src/lib/services/purchase.service.ts:84`
- **Qué:** Registrar una compra a Crédito siempre falla desde la UI: el servicio exige dueDate pero el diálogo no tiene campo de vencimiento. El error se traga y el diálogo se cierra descartando el carrito.
- **Arreglo propuesto:** Agregar un campo dueDate (DatePicker, obligatorio cuando paymentMethod==='Crédito') en el diálogo y en service-purchase-dialog; en handleSavePurchase/handleUpdatePurchase relanzar el error (o devolver boolean) para que el diálogo solo haga reset/cierre si guardó, y mostrar e.message en el toast.
- **Nota del verificador:** El arreglo es correcto. Para completarlo: handleUpdatePurchase (purchases-tab.tsx:132-141) también atrapa el error sin relanzarlo, así que el diálogo se resetea y se cierra aunque la edición falle. dueDate se guarda como Timestamp (purchase.service.ts:127) e invoiceDate como ISO; conviene unificarlos al tocar esto.

### POS-04 · alto · bug
- **Dónde:** `src/lib/services/sale.service.ts:156`
- **Qué:** No existe forma de cancelar o eliminar una venta: cancelSale/deleteSale/updateSale no tienen ningún llamador y sales-tab solo tiene botón de ver ticket. El permiso 'pos:delete_sale' ('Cancelar Ventas (Restaura Stock)') no se usa en ninguna parte.
- **Arreglo propuesto:** Agregar acción 'Cancelar venta' en sales-tab gateada con pos:delete_sale que pida motivo y llame cancelSale. Al reactivar el servicio: hacerlo en runTransaction (hoy status se lee y luego se escribe en batch: doble cancelación concurrente restaura el stock dos veces), registrar inventoryMovements de regreso y contra-asientos en caja (en vez de batch.delete de cashDrawerTransactions, que borra rastro contable), y quitar el filtro 'Pendiente'. Si no se va a usar, eliminar el código muerto.
- **Nota del verificador:** Va en la dirección correcta, con matices. El SDK web no admite consultas dentro de runTransaction, y cancelSale busca cashDrawerTransactions por relatedId con una query. Hay que guardar los ids de esos movimientos en la venta, o hacer la query antes y releer cada documento con transaction.get. Desde el árbol de hoy, registerSale asienta en caja todos los métodos menos Crédito (sale.service.ts:116-117), así que la reversa debe cubrirlos todos. También hay que mandar el 'Eliminar' de Administración a esta misma reversa.

### POS-05 · alto · bug
- **Dónde:** `src/app/(app)/punto-de-venta/components/sales-tab.tsx:70`
- **Qué:** Los presets del selector de rango (Hoy, Ayer, Últimos 7 días, Esta semana, Este mes, Mes pasado) normalizan 'to' a las 00:00 del último día, y el filtro usa isWithinInterval con ese extremo: se excluyen todas las ventas/compras del último día; 'Hoy' y 'Ayer' devuelven lista vacía.
- **Arreglo propuesto:** Hacer inclusivo el final: en sales-tab/purchases-tab usar endOfDay(dateRange.to ?? dateRange.from) como end (o que selectRange entregue endOfDay(to) y el Calendar también). Cambio en el componente compartido o en los dos filtros.
- **Nota del verificador:** El arreglo es correcto. Conviene hacerlo en selectRange con endOfDay(to), así cubre a todos los consumidores; repetir endOfDay en los que ya lo aplican no cambia nada.

### POS-07 · alto · dinero
- **Dónde:** `src/lib/services/purchase.service.ts:318`
- **Qué:** updatePurchase permite cambiar artículos, importes, proveedor y método de pago sin ajustar inventario, salida de caja, cuenta por pagar ni deuda del proveedor: los libros se desincronizan.
- **Arreglo propuesto:** Limitar la edición a metadatos no financieros (folio, nota, fecha) y deshabilitar items/total/método/proveedor; o implementar edición como reversa + re-registro en una sola transacción/batch (restar stock viejo, sumar nuevo, ajustar caja, payable y debtAmount).
- **Nota del verificador:** El arreglo es correcto, y la opción de restringir a metadatos es la preferible. La reversa no puede devolver el costPrice/salePrice que la compra sobrescribió (inventory.service.ts:153-154), porque no se guarda el valor anterior.

### POS-V01 · alto · integridad-datos
- **Dónde:** `src/app/(app)/administracion/components/detalles-reporte-content.tsx:414`
- **Qué:** En Administración › Detalles, 'Eliminar' borra ventas y compras con un deleteDoc directo: no revierte stock, caja, cuenta por pagar ni la deuda del proveedor.
- **Arreglo propuesto:** Para Venta y Compra, llamar a la reversa del servicio (deletePurchase o una cancelación de venta) o quitar la opción para esos tipos; gatear con purchases:delete y pos:delete_sale.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### POS-V02 · alto · pivote-negocio
- **Dónde:** `src/lib/constants/app.ts:41`
- **Qué:** La configuración del ticket vive solo en localStorage y el respaldo por defecto es el domicilio y el teléfono de Aguascalientes: cualquier equipo sin configurar imprime el domicilio viejo en los tickets del POS.
- **Arreglo propuesto:** Cambiar el respaldo a Catalino Herrera 205, Col. J. Guadalupe Rodríguez, Durango, Dgo. (con el teléfono nuevo) y guardar la configuración del ticket en Firestore (workshopConfig), una sola por taller.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### POS-03 · medio · bug
- **Dónde:** `src/app/(app)/punto-de-venta/components/purchases-tab.tsx:101`
- **Qué:** El KPI 'Crédito pendiente' y el badge 'Pendiente/Pagado' comparan contra status 'pending' y campo amount, pero el servicio escribe status 'Pendiente'/'Pagado' y totalAmount: siempre muestra $0 y 'Pagado'. La deuda con proveedores (debtAmount) no se muestra en ningún lado.
- **Arreglo propuesto:** Alinear el contrato: usar status 'Pendiente'\|'Pagado Parcialmente'\|'Pagado' y totalAmount-paidAmount en KPI y badge; corregir el tipo PosPayableAccount; mostrar debtAmount en la pestaña Proveedores.
- **Nota del verificador:** El arreglo es correcto. Ojo: en el árbol, use-pos-data.ts:211 escucha payableAccounts con limit(300) y sin orderBy, así que el KPI sumaría un subconjunto arbitrario.

### POS-06 · medio · bug
- **Dónde:** `src/app/(app)/punto-de-venta/components/register-purchase-dialog.tsx:69`
- **Qué:** Editar una compra le cambia la fecha a hoy, y registrar una compra ignora el campo 'Fecha' que el usuario captura.
- **Arreglo propuesto:** Inicializar purchaseDate desde initialValues.invoiceDate (parseDate) y en registerPurchase usar data.purchaseDate para invoiceDate (y para date de la salida de caja si se decide así).
- **Nota del verificador:** El arreglo es correcto. El DatePicker entrega las 00:00 locales: hay que combinar la fecha elegida con la hora actual, o conservar la hora original al editar, para no desordenar el día ni el corte.

### POS-09 · medio · ruta-rota
- **Dónde:** `src/app/(app)/punto-de-venta/components/suppliers-tab.tsx:94`
- **Qué:** Click en una fila/tarjeta de proveedor navega a /punto-de-venta/proveedores/[id], ruta que no existe (404).
- **Arreglo propuesto:** Crear la ruta proveedores/[id] (getDoc→onSnapshot, error.tsx y not-found.tsx según el patrón) con historial de compras y deuda, o quitar el onClick de navegación y dejar solo el botón de editar.
- **Nota del verificador:** El arreglo es correcto. Lo mínimo es quitar la navegación.

### POS-10 · medio · ux
- **Dónde:** `src/app/(app)/punto-de-venta/nueva-venta/components/pos-form.tsx:75`
- **Qué:** Si los pagos no cuadran o falta el folio, handleSubmit bloquea el envío en silencio: PosForm solo pinta errors.items.root. Además el panel anuncia 'Cambio' cuando el pago excede el total, pero el schema rechaza cualquier diferencia > $0.01.
- **Arreglo propuesto:** Mostrar errors.payments (root y por índice) y pasar un segundo argumento a handleSubmit que dispare toast; decidir el modelo de cambio: o permitir pago en efectivo mayor al total registrando solo el neto en caja, o cambiar el texto 'Cambio' por 'Excede'.
- **Nota del verificador:** El arreglo es correcto. Si se permite pagar de más en efectivo, a caja debe ir solo el neto (total menos cambio), no lo recibido.

### POS-11 · medio · bug
- **Dónde:** `src/app/(app)/punto-de-venta/nueva-venta/page.tsx:244`
- **Qué:** La venta no valida existencias: se puede vender un producto sin stock o más cantidad que la disponible y el stock queda negativo; los KPI de Stock Bajo/Sin Stock ignoran los negativos.
- **Arreglo propuesto:** En la UI bloquear/advertir cuando quantity > stock para productos (no servicios); en el servicio validar stock dentro de una transacción o al menos clamp; tratar stock <= 0 como 'Sin stock' en KPIs y filtros.
- **Nota del verificador:** El arreglo es correcto. En una transacción del SDK web hay que hacer transaction.get por ítem, porque no admite queries. Es mejor bloquear o advertir que hacer clamp a 0, que esconde faltantes. isLow e isOut de inventory-tab.tsx:182-183 también deben tratar stock <= 0.

### POS-12 · medio · seguridad
- **Dónde:** `src/app/(app)/punto-de-venta/page.tsx:84`
- **Qué:** Todo el módulo POS carece de gates de permisos en UI y handlers: solo el sidebar oculta enlaces. Cualquier usuario con rol Asesor (isStaff) puede entrar por URL, ver costos y márgenes, borrar compras (revierte stock y caja), borrar ítems, crear/editar proveedores y categorías sin los permisos granulares.
- **Arreglo propuesto:** Usar usePermissions en page.tsx para filtrar tabs y en cada botón/handler (inventory:create/edit/delete, inventory:manage_categories, purchases:create/delete, pos:create_sale, pos:view_sales); ocultar columnas de costo sin inventory:view_costs; validar de nuevo en los handlers. Reflejarlo en firestore.rules donde se pueda.
- **Nota del verificador:** Va en la dirección correcta. La corrección del árbol trae dos problemas nuevos. (1) RequirePermission solo espera a que cargue la autenticación, no los roles: roles-context.tsx:26 arranca en [] y no tiene estado de carga, así que un rol que no es Superadmin ve un destello de 'Acceso restringido'. (2) Con el arreglo de POS-17, un rol sin isStaff pero con inventory:view entra y ve costos. Sin verificar: un rol sin isStaff que tenga pos:create_sale pasa el gate, pero firestore.rules:141 le niega crear la venta.

### POS-13 · medio · ux
- **Dónde:** `src/app/(app)/punto-de-venta/components/dialogs/item-dialog.tsx:414`
- **Qué:** El botón 'Eliminar ítem' borra el documento al instante, sin confirmación y sin revisar referencias; para roles no Superadmin falla con un toast genérico por la regla de Firestore.
- **Arreglo propuesto:** Agregar AlertDialog de confirmación (como en categorías/compras), gatear con inventory:delete/Superadmin, y considerar archivado (isActive=false) en lugar de borrado físico.
- **Nota del verificador:** El arreglo es correcto, y el archivado es lo preferible: las ventas guardan el id y money-helpers cuenta costo 0 para ítems borrados.

### POS-14 · medio · datos
- **Dónde:** `src/app/(app)/punto-de-venta/components/inventory-tab.tsx:68`
- **Qué:** Editar cualquier campo de un ítem sobrescribe 'stock' con el valor que tenía el formulario al abrirse, pisando ventas/compras ocurridas mientras tanto; además los ajustes manuales de stock no dejan movimiento.
- **Arreglo propuesto:** En edición enviar solo los campos modificados y tratar el stock como ajuste: calcular delta contra el valor actual dentro de runTransaction o usar increment(delta) y registrar un inventoryMovements tipo 'adjustment' con usuario.
- **Nota del verificador:** El arreglo es correcto, siempre que el delta se calcule contra un valor leído en el momento (transaction.get) y no contra el del formulario.

### POS-15 · medio · datos
- **Dónde:** `src/app/(app)/punto-de-venta/components/categories-tab.tsx:36`
- **Qué:** Los ítems guardan la categoría por nombre; renombrar o borrar una categoría deja a los ítems con un nombre huérfano que ya no aparece en filtros ni en el selector del diálogo.
- **Arreglo propuesto:** Guardar categoryId además del nombre, o al renombrar actualizar en batch los ítems con la categoría vieja; bloquear el borrado de categorías con ítems asignados.
- **Nota del verificador:** El arreglo es correcto. Pasar a categoryId exige migrar los ítems existentes (script con dry-run), y un batch admite como máximo 500 escrituras.

### POS-20 · medio · datos
- **Dónde:** `src/lib/services/sale.service.ts:70`
- **Qué:** La venta no congela el costo ni la comisión de tarjeta por artículo; la utilidad se recalcula con el costo ACTUAL del inventario, de modo que cada compra cambia retroactivamente la ganancia histórica y ítems borrados cuentan costo 0.
- **Arreglo propuesto:** Guardar unitCost (costPrice vigente) y cardCommission en cada línea/venta dentro de registerSale y calcular utilidad desde esos snapshots.
- **Nota del verificador:** El arreglo es correcto. Además de unitCost, hay que escribir totalCost en la venta: el cron ya lo prefiere.

### POS-22 · medio · ux
- **Dónde:** `src/app/(app)/punto-de-venta/components/purchases-tab.tsx:69`
- **Qué:** 'Ver detalle' y el clic en la fila de una compra no hacen nada visible: selectedPurchase se asigna pero nunca se renderiza ningún detalle.
- **Arreglo propuesto:** Implementar el diálogo/panel de detalle (artículos, costos, método, pago, estado) o eliminar el estado y la opción de menú.
- **Nota del verificador:** El arreglo es correcto.

### POS-V03 · medio · bug-ui
- **Dónde:** `src/app/(app)/punto-de-venta/page.tsx:32`
- **Qué:** La pestaña activa no sigue a ?tab cuando se navega dentro de la misma ruta: estando en el POS, los enlaces del menú lateral a Ventas, Compras o Proveedores cambian la URL pero no el contenido.
- **Arreglo propuesto:** Derivar activeTab de searchParams, validado contra TABS (resuelve también POS-31), y que handleTabChange solo haga router.replace.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### POS-V04 · medio · dinero
- **Dónde:** `src/lib/services/sale.service.ts:89`
- **Qué:** Una venta del POS cobrada con 'Crédito' queda 'Completado' y sin cuenta por cobrar: nadie da seguimiento a lo que debe el cliente.
- **Arreglo propuesto:** Quitar 'Crédito' del POS, o crear la cuenta por cobrar con su vista y su cobro y excluirla de los ingresos hasta que se cobre.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### POS-16 · bajo · datos
- **Dónde:** `src/app/(app)/punto-de-venta/components/dialogs/item-dialog.tsx:238`
- **Qué:** Elegir 'Sin proveedor' guarda supplierId literal 'none' y no limpia supplierName previo.
- **Arreglo propuesto:** Mapear 'none' a '' y vaciar supplierName cuando no hay proveedor.
- **Nota del verificador:** El arreglo es correcto.

### POS-18 · bajo · rendimiento
- **Dónde:** `src/app/(app)/punto-de-venta/hooks/use-pos-data.ts:161`
- **Qué:** usePosData abre 6 listeners sobre colecciones completas (incluye TODAS las ventas y compras históricas, sin límite) y se usa también en nueva-venta, que solo necesita ítems/categorías/proveedores.
- **Arreglo propuesto:** Separar el hook: listeners de ítems/categorías/proveedores para nueva-venta; para ventas y compras consultar por rango de fecha (where saleDate>=… con índice) o limit y paginación; payables solo cuando se necesiten.
- **Nota del verificador:** El arreglo es correcto. El limit(300) que ya entró trunca sin avisar: los filtros por fecha solo ven las últimas 300, totalSpent de proveedores (suppliers-tab.tsx:35) suma solo esas, y payables va sin orderBy. Hay que pasar a consultas por rango con paginación.

### POS-19 · bajo · dinero
- **Dónde:** `src/lib/services/sale.service.ts:65`
- **Qué:** subTotal e IVA se guardan sin redondear a 2 decimales (regla del proyecto), y la lógica está duplicada en nueva-venta para el ticket.
- **Arreglo propuesto:** Redondear con la utilidad de money.ts (subTotal = round2(total/1.16), tax = round2(total - subTotal)) y un único helper compartido que también use el ticket.
- **Nota del verificador:** El arreglo es correcto. Hay que crear round2 en money.ts o reutilizar asMoney, y usar IVA_RATE en lugar de los literales.

### POS-24 · bajo · codigo-muerto
- **Dónde:** `src/lib/services/inventory.service.ts:90`
- **Qué:** inventory.service.ts exporta decenas de funciones sin ningún llamador (comprobado con grep en src/): inventario, categorías, proveedores, gastos fijos, papeleo/multas y catálogos de vehículos; el archivo mezcla además dominios de vehículos, precios y aceites. En purchase.service y sale.service también hay funciones y variables sin uso.
- **Arreglo propuesto:** Eliminar lo muerto; mover lo vivo de vehículos/precios/aceites a servicios propios; y para ítems, categorías y proveedores o bien usar estas funciones desde los componentes (POS-27) o bien borrarlas.
- **Nota del verificador (el arreglo propuesto NO basta):** Tal como está, el arreglo rompe el build: no se puede borrar onSuppliersUpdatePromise. A la lista le faltan getOilsCatalog, isCard e isTransfer (purchase.service.ts:57-58, solo los usa isImmediatePayment, que está muerta), el import de saleService en sales-tab.tsx:15 y el console.log de InventorySearchDialog.tsx:75.

### POS-25 · bajo · codigo-muerto
- **Dónde:** `src/app/(app)/punto-de-venta/nueva-venta/page.tsx:304`
- **Qué:** El flujo de 'validar folio' es código muerto: PosForm nunca invoca onOpenValidateDialog ni usa validatedFolios; el AlertDialog, su estado y los handlers jamás se abren. PosForm recibe además 5 props que ignora y registerSale un argumento sin usar.
- **Arreglo propuesto:** Eliminar el diálogo de validación, las props y parámetros sin uso, el campo whatsappNumber del form/schema y los helpers sin consumidores, o implementar de verdad la reconfirmación de folio.
- **Nota del verificador:** El arreglo es correcto.

### POS-26 · bajo · patron
- **Dónde:** `src/app/(app)/punto-de-venta/components/inventory-tab.tsx:74`
- **Qué:** Los componentes del POS usan collection()/doc()/addDoc/updateDoc/deleteDoc de Firestore directamente (incluida la creación de ítems desde el diálogo de compras) en lugar de la capa de servicios, sin limpiar undefined y sin auditoría.
- **Arreglo propuesto:** Centralizar en un inventory/supplier service (usando cleanObjectForFirestore y logAudit) y que los tabs y el diálogo de compra lo consuman.
- **Nota del verificador:** El arreglo es correcto.

### POS-27 · bajo · redundancia
- **Dónde:** `src/app/(app)/punto-de-venta/nueva-venta/page.tsx:70`
- **Qué:** Lógica duplicada: dos selectores de ítems (ItemSearchDialog propio en nueva-venta vs components/shared/InventorySearchDialog), PAYMENT_METHODS redefinido, el recibo de la venta reconstruido a mano, parseAnyDate copiado, y el total efectivo de compra calculado distinto en cada pestaña.
- **Arreglo propuesto:** Unificar: un solo selector de ítems, un array de métodos de pago, que registerSale devuelva el recibo, un helper effectivePurchaseTotal compartido, y usar parseDate de forms.ts.
- **Nota del verificador:** El arreglo es correcto. Al unificar el selector, en compras hay que pasar includeServices={false}: InventorySearchDialog incluye servicios por defecto (:53) y register-purchase-dialog.tsx:376-381 no lo desactiva, así que hoy se puede comprar un servicio y sumarle stock.

### POS-28 · bajo · seguridad
- **Dónde:** `src/lib/services/purchase.service.ts:74`
- **Qué:** La identidad del autor de compras y ventas se toma de localStorage (JSON sin validar), con fallback a 'system'/'Sistema' (etiqueta reservada a crons) y no del usuario autenticado.
- **Arreglo propuesto:** Recibir currentUser como parámetro desde useAuth/AuthContext (como ya hace deletePurchase) y estampar auth.currentUser.uid; no usar 'system' para acciones de usuario; envolver el parse en try.
- **Nota del verificador:** El arreglo es correcto.

### POS-29 · bajo · datos
- **Dónde:** `src/lib/services/inventory.service.ts:141`
- **Qué:** updateInventoryStock hace un getDoc por artículo antes de escribir (N+1 lecturas) y, si el ítem no existe, solo avisa por consola: la venta/compra se registra igual y se crea inventoryMovements de un ítem inexistente. inventoryMovements además es solo-escritura y solo cubre ventas.
- **Arreglo propuesto:** Quitar el getDoc previo (batch.update falla atómicamente si el doc no existe) o leerlos en lote dentro de una transacción; abortar la operación si falta un ítem; completar o eliminar inventoryMovements (registrar compras, cancelaciones y ajustes y añadir una vista).
- **Nota del verificador (el arreglo propuesto NO basta):** Tal como está, el arreglo es peligroso. updateInventoryStock también se usa para revertir: en deletePurchase (purchase.service.ts:224) y en cancelSale/deleteSale (sale.service.ts:173, :202). Si se quita el getDoc o se aborta cuando falta un ítem, ya no se podrá borrar ni cancelar ninguna compra o venta que tenga un ítem borrado. Hay que distinguir: abortar al registrar, y al revertir omitir el ítem dejándolo registrado.

### POS-30 · bajo · ux
- **Dónde:** `src/app/(app)/punto-de-venta/components/dialogs/item-dialog.tsx:354`
- **Qué:** El campo Stock/Alerta usa <input type=number> sin step, así que valores fraccionarios (litros, kg que sí permiten las compras con step 0.001) fallan la validación nativa al editar; además el texto del diálogo dice que los servicios no llevan precio de costo pero el formulario lo pide.
- **Arreglo propuesto:** Agregar step="any" (o 0.001) a stock y umbral; corregir el texto del servicio.
- **Nota del verificador:** El arreglo es correcto.

### POS-31 · bajo · ux
- **Dónde:** `src/app/(app)/punto-de-venta/page.tsx:31`
- **Qué:** El parámetro ?tab se castea sin validar: un valor desconocido (o enlace viejo) deja la página sin ninguna pestaña activa ni contenido.
- **Arreglo propuesto:** Validar contra TABS.map(t => t.value) y caer a 'inventario'.
- **Nota del verificador:** El arreglo es correcto. Si activeTab se deriva de searchParams, también se resuelve POS-V03.

### POS-V05 · bajo · bug
- **Dónde:** `src/lib/services/purchase.service.ts:122`
- **Qué:** registerPurchase descarta la nota capturada al dar de alta la compra; updatePurchase sí la guarda.
- **Arreglo propuesto:** Agregar `note: data.note ?? ''` al purchaseDoc.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### POS-V06 · bajo · dinero
- **Dónde:** `src/app/(app)/punto-de-venta/components/register-purchase-dialog.tsx:218`
- **Qué:** Si se deja vacío 'P. Venta' en una compra, el precio de venta del artículo queda en $0 y el POS lo ofrece a $0.
- **Arreglo propuesto:** Convertir '' en undefined en el onChange y no sobrescribir salePrice con 0 ni con vacío (o pedir confirmación).
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.


## FIN — Caja, cortes y reportes (35)

### FIN-01 · critico · datos
- **Dónde:** `src/app/(app)/administracion/components/detalles-reporte-content.tsx:414`
- **Qué:** El botón 'Eliminar' de Movimientos hace deleteDoc directo sobre serviceRecords/sales/purchases/cashDrawerTransactions, saltándose la capa de servicios. No restaura stock, no borra la copia pública, no limpia caja/cuentas por pagar, no deja auditoría y no tiene gate de permiso.
- **Arreglo propuesto:** Despachar por tipo a serviceService.deleteService / saleService.deleteSale / purchaseService.deletePurchase (con audit) y para Entrada/Salida solo permitir borrar movimientos manuales (relatedType==='Manual'). Gatear con el permiso finances:delete_entries en UI y en el handler.
- **Nota del verificador (el arreglo propuesto NO basta):** Correcto para Venta (deleteSale) y Compra (deletePurchase), que ya auditan. Para 'Servicio', con el deleteService de HEAD no arregla nada: mejor cancelService, que conserva el registro. Entrada/Salida: limitar a relatedType 'Manual' y registrar logAudit. El gate de UI no basta, porque las reglas dejan a cualquier Asesor borrar caja y compras por SDK: hay que restringir delete en firestore.rules. Ojo: purchases-tab.tsx:121 usa deletePurchase y dejaría de funcionar para el Asesor (decisión de negocio).

### FIN-02 · alto · dinero
- **Dónde:** `src/app/(app)/administracion/components/resumen-mensual-tab.tsx:62`
- **Qué:** El Resumen mensual cuenta doble los ingresos y egresos: suma servicios y ventas completos y además TODAS las transacciones de caja tipo Entrada/in y Salida/out, que ya incluyen el efectivo de esos mismos servicios/ventas y las compras en efectivo.
- **Arreglo propuesto:** Filtrar manualIncome/manualExpenses a relatedType==='Manual' (y las comisiones de terminal como línea aparte 'Comisiones de tarjeta'); no sumar Entrada de Servicio/Venta ni Salida de Compra. Mejor calcular los ingresos desde payments (efectivo+tarjeta+transferencia) y no mezclar con el libro de caja.
- **Nota del verificador:** Correcto en lo esencial. Filtrar con `relatedType === 'Manual'` descartaría movimientos manuales antiguos sin relatedType (no medible sin la base); la exclusión Servicio/Venta/Compra que aplicó el árbol es más robusta. Las comisiones (Salida Servicio/Venta) siguen rotuladas como 'Salidas Manuales': necesitan línea propia.

### FIN-03 · alto · dinero
- **Dónde:** `src/app/(app)/administracion/components/detalles-reporte-content.tsx:551`
- **Qué:** Los KPI de la pestaña Movimientos (Ingresos, Egresos, Neto) suman a la vez filas de Servicio/Venta y filas de caja Entrada/Salida de esos mismos cobros, duplicando.
- **Arreglo propuesto:** Mostrar las filas de caja con relatedType Servicio/Venta/Compra solo como detalle (o excluirlas de los totales); totalizar únicamente filas independientes (Servicio, Venta, Compra, caja Manual + comisiones).
- **Nota del verificador:** Correcto: excluir de los totales (no de la tabla) las filas de caja con relatedType Servicio/Venta/Compra; las comisiones sí son egreso independiente. Hay que aplicarlo junto con el cambio de escritores del árbol; si no, Movimientos muestra al doble los cobros de todos los métodos (nuevo-por-la-corrección de FIN-08).

### FIN-06 · alto · datos
- **Dónde:** `functions/src/dashboard.ts:31`
- **Qué:** El cron del dashboard lee la colección fixedExpenses, que nadie escribe; la UI de Gastos Fijos escribe en fixedMonthlyExpenses. La gráfica 'Gastos Fijos' y 'Utilidad Neta' solo incluyen nómina. Además suma amount sin frecuencia ni isActive.
- **Arreglo propuesto:** Leer fixedMonthlyExpenses, filtrar isActive!==false y normalizar por frecuencia (quincenal x2, semanal x52/12) con un helper compartido; luego unificar nombre de colección y quitar la regla de fixedExpenses.
- **Nota del verificador:** Correcto. La versión del árbol suma una cuarta copia de la regla de equivalente mensual (semanal ×4.33) dentro de functions (ver FIN-26). Quitar la regla muerta de /fixedExpenses.

### FIN-07 · alto · seguridad
- **Dónde:** `src/app/(app)/administracion/page.tsx:24`
- **Qué:** Ninguna pantalla financiera (administracion, dashboard) ni sus acciones (corte, movimiento manual, borrar, gastos fijos) verifica permisos en UI ni en el submit; los permisos finances:manage_manual_entries y finances:delete_entries existen pero no se usan en ningún componente. El único control es ocultar el link del sidebar.
- **Arreglo propuesto:** usePermissions() en AdminPageInner (redirigir a /acceso-denegado sin finances:view) y gatear cada acción: ManualCashDialog (manage_manual_entries), borrar (delete_entries), cerrar corte y gastos fijos; repetir la comprobación en el handler.
- **Nota del verificador (el arreglo propuesto NO basta):** Gatear UI y handler es necesario pero no suficiente: el handler corre en el cliente y el SDK se lo salta. Hay que llevar las acciones de riesgo a reglas (delete de caja y compras, update/delete de dailyCuts solo Superadmin) o a Server Actions con requireActionAuth y el permiso granular. Falta también el gate del dashboard financiero.

### FIN-V01 · alto · dinero
- **Dónde:** `src/components/shared/PaymentDetailsDialog.tsx:104`
- **Qué:** Un doble clic en 'Confirmar y Completar' entrega el servicio dos veces: duplica Entradas y comisiones de caja y descuenta el stock dos veces.
- **Arreglo propuesto:** Hacer processSubmit async con `await onConfirm` (tiparlo como Promise<void>). completeService dentro de runTransaction que lea el servicio y aborte si status === 'Entregado', y usar IDs deterministas para los movimientos de caja (p. ej. `${serviceId}_pago_${i}`).
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### FIN-04 · medio · dinero
- **Dónde:** `src/lib/services/service.service.ts:401`
- **Qué:** cancelService (y deleteService) de un servicio ya 'Entregado' no revierte los movimientos de cashDrawerTransactions que creó completeService, a diferencia de cancelSale/deleteSale que sí los borran.
- **Arreglo propuesto:** En cancelService/deleteService consultar cashDrawerTransactions where('relatedId','==',serviceId) y borrarlas en el mismo batch (patrón de sale.service.cancelSale), o registrar una contra-salida de reembolso con autoría.
- **Nota del verificador:** Borrar los movimientos, que es lo que hizo el árbol, reescribe días cuyo corte ya pudo cerrarse: el dailyCuts guardado deja de cuadrar con el libro. Es mejor un contra-asiento (Salida 'Cancelación/Reembolso' con fecha de hoy, autor y relatedId) más logAudit.

### FIN-08 · medio · dinero
- **Dónde:** `src/app/(app)/administracion/components/corte-diario-tab.tsx:94`
- **Qué:** El corte diario mezcla conceptos: el libro de caja solo registra efectivo entrante pero sí registra las comisiones de tarjeta/MSI como Salidas, así que 'Egresos' y 'Neto del día' restan comisiones que nunca salieron del cajón, sin que existan los ingresos por tarjeta/transferencia que las originan.
- **Arreglo propuesto:** Definir el corte: o es 'efectivo en cajón' (excluir comisiones y mostrar método tarjeta/transfer aparte desde payments de servicios/ventas) o es 'ventas por método' (registrar también ingresos de tarjeta/transferencia en el corte leyendo payments, y mostrar comisiones como egreso contable separado).
- **Nota del verificador:** La opción que tomó el árbol arregla el corte, pero sin FIN-03 duplica en Movimientos los cobros con tarjeta y transferencia (nuevo-por-la-corrección). Además, los días anteriores al cambio solo tienen efectivo, así que el historial deja de ser comparable.

### FIN-09 · medio · bug
- **Dónde:** `src/app/(app)/administracion/hooks/use-admin-data.ts:93`
- **Qué:** isLoading es un contador de eventos (loadCount < 8) sin callback de error en ninguno de los 8 onSnapshot: un permission-denied deja el spinner eterno y, a la inversa, varios snapshots de un mismo listener pueden poner isLoading=false antes de que carguen los demás (pestañas calculando con arrays vacíos).
- **Arreglo propuesto:** Rastrear por colección (Set de claves cargadas) con isLoading = faltan claves; añadir callback de error que registre y marque la clave como resuelta con aviso en UI; deshabilitar 'Cerrar Corte' hasta que cashDrawerTransactions haya cargado.
- **Nota del verificador:** La versión del árbol marca la fuente como cargada cuando hay error y solo hace console.warn. La página pinta $0 sin aviso y deja 'Cerrar Corte' habilitado; como el corte no se reabre (DUPLICATE_CUT), un permission-denied transitorio puede dejar un corte en ceros para siempre (nuevo-por-la-corrección). Además, el árbol activó persistentLocalCache en firebaseClient.ts y el primer snapshot puede venir de una caché parcial. Hay que deshabilitar el cierre hasta tener snapshot de servidor (`!snap.metadata.fromCache`) y sin errores.

### FIN-10 · medio · rendimiento
- **Dónde:** `src/app/(app)/administracion/hooks/use-admin-data.ts:99`
- **Qué:** useAdminData abre 8 listeners en vivo (3000 serviceRecords, 3000 sales, 3000 cashDrawerTransactions, 3000 purchases, TODA la colección users incluyendo firmas, TODO inventoryItems, dailyCuts completo) para cualquier pestaña; /administracion/cortes lo invoca entero solo para leer dailyCuts. Además el tope de 3000 trunca silenciosamente los cálculos.
- **Arreglo propuesto:** Separar hooks por pestaña (useCashData, useDailyCuts, useMonthData con query por rango de fechas) y cargarlos solo cuando la pestaña está activa; proyectar solo name/isArchived/monthlySalary de users; consultas por rango (where date >= inicio de mes) en vez de limit global.
- **Nota del verificador:** Correcto. El limit(120) del árbol introduce otro truncado silencioso en el historial de 12 meses (FIN-V02): usar consultas por rango de mes.

### FIN-11 · medio · bug
- **Dónde:** `src/app/(app)/administracion/components/corte-diario-tab.tsx:75`
- **Qué:** Los cortes y reportes usan la zona horaria del navegador (startOfDay/endOfDay/parseISO/format de date-fns), no America/Mexico_City como exige el proyecto; la fecha del documento dailyCuts (id) sale del día local del dispositivo.
- **Arreglo propuesto:** Calcular día/mes con toZonedTime/fromZonedTime/formatInTimeZone('America/Mexico_City') en un helper único (p. ej. src/lib/date-mx.ts) y usarlo en corte, resumen, movimientos y cortes/page.
- **Nota del verificador:** Correcto: un helper único con formatInTimeZone/fromZonedTime. El ID del corte (yyyy-MM-dd) debe calcularse en la zona de CDMX.

### FIN-12 · medio · bug
- **Dónde:** `functions/src/dashboard.ts:57`
- **Qué:** El cron agrupa meses con format() del servidor (UTC) en lugar de America/Mexico_City: entregas/ventas de las últimas 6 h del último día de cada mes (18:00–24:00 CDMX) caen en el mes siguiente.
- **Arreglo propuesto:** Usar formatInTimeZone(date, TZ, 'yyyy-MM') (date-fns-tz ya es dependencia de functions) y calcular el día del mes también en TZ.
- **Nota del verificador:** Es lo que aplicó el árbol. Revisé los bordes de subMonths con formatInTimeZone y no generan claves de mes duplicadas.

### FIN-13 · medio · ux
- **Dónde:** `src/app/(app)/administracion/components/corte-diario-tab.tsx:253`
- **Qué:** La columna 'Concepto' del corte muestra '—' para casi todos los movimientos: lee t.note \|\| t.description pero todos los escritores guardan el texto en 'concept' (y 'notes' en el diálogo manual). Movimientos usa description con fallback genérico 'Entrada de caja'/'Salida de caja'.
- **Arreglo propuesto:** Usar t.concept ?? t.note ?? t.description en ambas vistas (y en la búsqueda); idealmente normalizar el campo en el tipo CashDrawerTransaction (declarar concept).
- **Nota del verificador:** Correcto. Falta aplicarlo en detalles-reporte-content (descripción y búsqueda) y declarar concept/notes en el tipo CashDrawerTransaction.

### FIN-14 · medio · bug
- **Dónde:** `src/app/(app)/administracion/components/gastos-fijos-tab.tsx:78`
- **Qué:** El formulario de gasto fijo se cierra aunque el guardado falle: handleSave captura el error (toast) y resuelve la promesa, y el submit hace .then(() => onOpenChange(false)).
- **Arreglo propuesto:** Que handleSave relance el error (o devuelva boolean) y cerrar el diálogo solo en éxito; sanear con cleanObjectForFirestore y mover a un servicio.
- **Nota del verificador:** Correcto. Además, ocultar o deshabilitar la pestaña de escritura a quien no sea Superadmin.

### FIN-16 · medio · dinero
- **Dónde:** `src/app/(app)/administracion/components/dialogs/daily-cut-dialog.tsx:49`
- **Qué:** Cierre de corte sin controles: acepta fechas futuras o sin transacciones, es solo idempotente por ID, no hay reapertura ni recálculo, y cualquier movimiento posterior queda fuera del corte ya 'cerrado'. Autoría tomada de localStorage y reglas permiten que cualquier staff sobrescriba/borre cortes.
- **Arreglo propuesto:** Reglas: dailyCuts create-only para staff (update/delete solo Superadmin con audit) y closedBy == request.auth.uid; tomar el usuario de useAuthContext, bloquear fechas futuras, advertir/mostrar diferencia si hay movimientos posteriores al closedAt y ofrecer 'reabrir' auditado para Superadmin.
- **Nota del verificador:** Correcto. Agregar logAudit a la reapertura y exigir datos de servidor completos antes de cerrar (ver FIN-09).

### FIN-17 · medio · dinero
- **Dónde:** `src/lib/money-helpers.ts:95`
- **Qué:** La utilidad de ventas POS del dashboard ignora la comisión de tarjeta (solo el formato legacy la resta), mientras la de servicios sí la descuenta; el cron del dashboard tampoco la descuenta. Hay tres definiciones distintas de ingreso/utilidad entre dashboard KPI, cron y Resumen/Movimientos.
- **Arreglo propuesto:** Calcular comisión sobre sale.payments en calculateSaleProfit; centralizar en un solo módulo (src/lib/finance-metrics.ts) la definición de ingreso, costo, comisión y utilidad usada por UI y copiada en functions.
- **Nota del verificador:** Lo del árbol es parcial: copia las tasas a functions/src/dashboard.ts, con lo que money-helpers deja de ser la única fuente, y Movimientos y Resumen siguen sin comisión.

### FIN-21 · medio · rendimiento
- **Dónde:** `src/app/(app)/dashboard/page.tsx:56`
- **Qué:** El dashboard suscribe en vivo TODOS los vehículos, TODO el inventario y los conductores (flotilla) y su estado isLoading solo se apaga cuando llega el listener de vehículos, que no tiene manejo de error.
- **Arreglo propuesto:** Eliminar drivers/vehicles junto con la flotilla; apagar isLoading con los listeners de datos reales (con callback de error) y calcular stock bajo con un doc agregado o query acotada.
- **Nota del verificador:** Correcto, y llega solo al retirar la flotilla.

### FIN-22 · medio · seguridad
- **Dónde:** `firestore.rules:50`
- **Qué:** Datos financieros y sueldos legibles por cualquier usuario logueado, incluido el rol Técnico; además un Asesor puede borrar cashDrawerTransactions y purchases.
- **Arreglo propuesto:** Restringir read de cashDrawerTransactions/dailyCuts/fixedMonthlyExpenses/monthlyBalances a isStaff (o permiso finanzas), separar el sueldo en un subdoc/colección solo-Superadmin y limitar delete de caja/compras a Superadmin.
- **Nota del verificador:** Separar el sueldo obliga a migrar a sus lectores: use-admin-data, el cron (que lee users) y /personal. Restringir el delete de purchases a Superadmin rompe deletePurchase del POS para el Asesor: es decisión de negocio.

### FIN-V02 · medio · bug
- **Dónde:** `src/app/(app)/administracion/hooks/use-admin-data.ts:147`
- **Qué:** [Árbol sin commit] dailyCuts con limit(120) deja vacíos los meses viejos del historial de cortes y muestra 'Sin corte' en días ya cerrados.
- **Arreglo propuesto:** En cortes/page, consultar dailyCuts por rango del mes (date >= 'yyyy-MM-01' y < mes siguiente). En el corte, getDoc(dailyCuts/{fecha}) para saber si existe.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### FIN-V03 · medio · flujo-faltante
- **Dónde:** `src/lib/services/sale.service.ts:156`
- **Qué:** No existe forma de cancelar una venta POS: cancelSale/deleteSale no tienen llamadores y 'pos:delete_sale' no se evalúa; el único camino es el borrado crudo de Movimientos.
- **Arreglo propuesto:** Botón 'Cancelar venta' en sales-tab, gateado por pos:delete_sale, que llame a saleService.cancelSale (ya restaura stock, borra la caja por relatedId y audita). En Movimientos, despachar las filas Venta a cancelSale.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### FIN-V04 · medio · datos
- **Dónde:** `src/app/(app)/punto-de-venta/components/purchases-tab.tsx:101`
- **Qué:** Cuentas por pagar: Compras lee status 'pending' y amount, pero el servicio escribe 'Pendiente' y totalAmount, así que 'Crédito pendiente' marca $0; tampoco existe flujo para abonar una cuenta por pagar.
- **Arreglo propuesto:** Leer 'Pendiente'/'Pagado Parcialmente' y totalAmount − paidAmount (o mapear en use-pos-data). Agregar el flujo de abono con registerPayableAccountPayment y una Salida de caja con relatedType propio (p. ej. 'PagoProveedor'), para no mezclarla con los movimientos manuales.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### FIN-15 · bajo · bug
- **Dónde:** `src/app/(app)/administracion/components/corte-diario-tab.tsx:158`
- **Qué:** El botón 'Ayer' no va a ayer: ejecuta goDay(-1), es decir un día antes de la fecha seleccionada.
- **Arreglo propuesto:** onClick={() => { const d = new Date(); d.setDate(d.getDate() - 1); setSelectedDate(d); }} (calculado en TZ de CDMX).
- **Nota del verificador:** Correcto. Calcular 'ayer' en la zona de CDMX (FIN-11).

### FIN-18 · bajo · ruta-rota
- **Dónde:** `src/app/(app)/dashboard/page.tsx:275`
- **Qué:** El enlace 'Surtir' del dashboard apunta a /inventario?tab=reportes, ruta que no existe.
- **Arreglo propuesto:** Cambiar a /punto-de-venta?tab=inventario (o la pestaña de reportes que exista).
- **Nota del verificador:** /punto-de-venta?tab=inventario.

### FIN-19 · bajo · ux
- **Dónde:** `src/app/(app)/dashboard/page.tsx:181`
- **Qué:** El botón 'Actualizar' (forceGenerateDashboardStats) se muestra a todos los roles pero la función exige Superadministrador: los demás reciben un error genérico. También el dashboard no tiene gate propio de permisos.
- **Arreglo propuesto:** Mostrar el botón solo si currentUser.role==='Superadministrador' (o ampliar la función a un permiso finances:view validado contra appRoles) y explicar en la UI que las gráficas se recalculan a las 00:05.
- **Nota del verificador:** Correcto.

### FIN-20 · bajo · ux
- **Dónde:** `src/app/(app)/dashboard/page.tsx:102`
- **Qué:** 'Servicios Activos' (subtítulo 'Agendados y en taller') incluye además los servicios entregados hoy; el número no coincide con lo que dice el texto.
- **Arreglo propuesto:** Quitar completedServicesToday del conteo o renombrar la tarjeta ('Servicios del día').
- **Nota del verificador:** Correcto.

### FIN-23 · bajo · patron
- **Dónde:** `src/app/(app)/administracion/components/dialogs/manual-cash-dialog.tsx:100`
- **Qué:** Las escrituras de caja desde componentes (movimiento manual, corte, gastos fijos, borrado) llaman collection()/doc() directo en lugar de cash.service, y el movimiento manual guarda montos sin redondear a 2 decimales, con autor 'Sistema' si falta localStorage.
- **Arreglo propuesto:** Crear cashService.addManualTransaction(user, data) con Math.round(x*100)/100, cleanObjectForFirestore y logAudit, usar useAuthContext para el usuario y mover ahí cierre de corte y gastos fijos.
- **Nota del verificador:** Centralizar en un servicio con logAudit y tomar el usuario de AuthContext. El redondeo es solo defensivo.

### FIN-24 · bajo · codigo-muerto
- **Dónde:** `src/lib/services/cash.service.ts:35`
- **Qué:** De cash.service solo se usa addCashTransaction, y únicamente desde rental.service (flotilla). deleteCashTransaction, onCashTransactionsUpdate, onFleetCashEntriesUpdate, get/setInitialBalance y get/setMonthlyBalances no tienen consumidores; sale.service importa cashService sin usarlo; hay imports sin usar y tipos huérfanos.
- **Arreglo propuesto:** Tras retirar flotilla, eliminar cash.service completo (o dejarlo con addManualTransaction de FIN-23), quitar el import de sale.service, los tipos y las reglas cashDrawerState/monthlyBalances/ownerWithdrawals si no hay datos que conservar.
- **Nota del verificador:** En el árbol ya no queda ningún consumidor: borrar cash.service, sus imports en rental y sale, el export de services/index.ts:7 y los tipos. Cambiar setInitialBalance a setDoc en código muerto, como hizo el árbol, no aporta nada.

### FIN-25 · bajo · codigo-muerto
- **Dónde:** `src/lib/services/inventory.service.ts:419`
- **Qué:** onFixedExpensesUpdate/saveFixedExpense/deleteFixedExpense no tienen usos y escriben en una tercera colección distinta (monthlyFixedExpenses) que las reglas niegan por deny-by-default; el tipo MonthlyFixedExpense solo lo importa una gráfica que no lo usa.
- **Arreglo propuesto:** Borrar las tres funciones y el tipo, y dejar un único servicio de gastos fijos sobre fixedMonthlyExpenses (ver FIN-06).
- **Nota del verificador:** Borrar las funciones y el tipo.

### FIN-26 · bajo · redundancia
- **Dónde:** `src/app/(app)/administracion/components/resumen-mensual-tab.tsx:77`
- **Qué:** Lógica duplicada: cálculo de equivalente mensual de gasto fijo (con fallbacks as any a amount/monto/monthlyAmount/cost) copiado 3 veces; parseDate/parseAnyDate x4 (corte, resumen, detalles, forms); generateMonthOptions x2; y la nómina se aplica completa a cualquier mes seleccionado, incluso previos a la contratación.
- **Arreglo propuesto:** Extraer monthlyEquivalent(expense) y parseAnyDate/monthOptions a src/lib; congelar nómina y gastos por mes (doc monthlyBalances/{yyyy-MM}) al cerrar el mes.
- **Nota del verificador:** Correcto.

### FIN-27 · bajo · bug
- **Dónde:** `src/lib/services/export.service.ts:21`
- **Qué:** El exportador CSV no neutraliza fórmulas (=,+,-,@) y no escapa comillas en nombres dentro de arreglos; el nombre del archivo usa fecha UTC.
- **Arreglo propuesto:** Prefijar con ' los valores que empiecen con = + - @; escapar comillas también en itemDescriptions; usar formatInTimeZone para el nombre.
- **Nota del verificador:** La versión del árbol antepone ' también a números negativos (ganancia_real o costo negativos) y Excel los toma como texto: conviene neutralizar solo strings no numéricos. El nombre del archivo sigue en UTC.

### FIN-28 · bajo · codigo-muerto
- **Dónde:** `functions/lib/inventory.js:1`
- **Qué:** functions/lib está trackeado (aparece como modificado en git) y contiene artefactos huérfanos sin fuente: lib/inventory.js (onStockExit, onPurchaseCreated, onPurchaseUpdated, adjustStock) y lib/migration.js (runDataUnification, https.onRequest sin autenticación). index.js/dashboard.js/stats-cron.js sí están sincronizados con src.
- **Arreglo propuesto:** git rm functions/lib (añadir lib/ a functions/.gitignore) y comprobar con firebase functions:list que no sigan desplegadas runDataUnification/onStockExit/adjustStock.
- **Nota del verificador:** Usar `git rm -r --cached functions/lib` e ignorar lib/, sin borrar el build local. Confirmar las funciones desplegadas con `firebase functions:list` (solo lectura, con OK del usuario).

### FIN-29 · bajo · codigo-muerto
- **Dónde:** `src/app/(app)/dashboard/components/DashboardCharts.tsx:11`
- **Qué:** Imports sin uso (useMemo, ServiceRecord, SaleReceipt, InventoryItem, MonthlyFixedExpense, Personnel, format, subMonths, isValid, getDaysInMonth, es, formatNumber, parseDate) y descripción 'en el período seleccionado' sin selector de período.
- **Arreglo propuesto:** Eliminar imports y cambiar texto a 'últimos 3 meses'. Mismo saneo en cortes/page.tsx (CardHeader, CardTitle, Badge, ChevronLeft, TrendingUp/Down, SpinIcon, useRouter y router, isValid sin uso), daily-cut-dialog (CashDrawerTransaction, onSaved no-op) y dashboard.service.ts (fallbackQ sin uso, imports a mitad de archivo).
- **Nota del verificador:** Correcto.

### FIN-30 · bajo · dinero
- **Dónde:** `src/lib/money-helpers.ts:9`
- **Qué:** Las tasas MSI de 9/12/18/24 meses son inalcanzables: PaymentMethod y PAYMENT_METHODS solo ofrecen hasta 'Tarjeta 6 MSI', ninguna UI genera 'Tarjeta 9/12/18/24 MSI'. Las tasas 4.06% y MSI 3/6 verificadas coinciden con (tasa × 1.16).
- **Arreglo propuesto:** O añadir los plazos 9/12/18/24 a PaymentMethod/PAYMENT_METHODS y a los selectores de pago, o borrar las constantes muertas; redondear por pago en un solo helper compartido.
- **Nota del verificador:** Es decisión de negocio. Si se agregan, hay que tocar MSI_OPTIONS y los tres arreglos locales. El árbol además duplicó las tasas en functions.

### FIN-31 · bajo · patron
- **Dónde:** `functions/src/stats-cron.ts:103`
- **Qué:** generateDailyVehicleStats atrapa cualquier error y termina como éxito, sin reintento ni alerta; calcula días con Date local del servidor.
- **Arreglo propuesto:** Relanzar el error tras loguearlo (throw err) para que Scheduler lo reporte/reintente.
- **Nota del verificador:** Relanzar marca el fallo. Para que reintente hay que fijar retryConfig en onSchedule, que por defecto no reintenta.

### FIN-32 · bajo · ux
- **Dónde:** `src/app/(app)/administracion/page.tsx:57`
- **Qué:** El subtítulo promete 'reportes y facturación' pero la página no tiene pestaña de facturación (vive en /facturacion).
- **Arreglo propuesto:** Cambiar el texto a 'corte de caja, movimientos, resumen y gastos fijos'.
- **Nota del verificador:** Correcto.


## BILL — Facturación CFDI (26)

### BILL-01 · medio · dinero
- **Dónde:** `src/app/(public)/facturar/actions.ts:56`
- **Qué:** El portal público timbra CFDI de cotizaciones, citas agendadas y órdenes aún en taller: la única exclusión de estado es 'Cancelado'. No se exige status 'Entregado' (servicios) ni 'Completado' (ventas), ni que el ticket esté pagado.
- **Arreglo propuesto:** En validateInvoicingWindow y en findTicketAction exigir un allowlist: serviceRecords con status === 'Entregado' y sales con status === 'Completado'. Para servicios, exigir también que los pagos cubran el total. Devolver el motivo ya en la búsqueda.
- **Nota del verificador:** La allowlist basta: 'Entregado' para serviceRecords y 'Completado' para sales, validada dentro de la transacción de createInvoiceAction y no solo en findTicketAction. Exigir pagos = total es redundante para 'Entregado', porque service-form.ts:61-72 ya lo impone. Además cuenta 'Crédito' como pagado (ver BILL-09).

### BILL-02 · medio · bug
- **Dónde:** `src/lib/server/facturapi.ts:36`
- **Qué:** Si settings/billing no existe o no tiene key, createSatInvoice devuelve éxito simulado ('mock'). createInvoiceAction lo persiste como factura real y bloquea el re-timbrado futuro. El cliente ve '¡Factura Generada!' con un PDF dummy de w3.org.
- **Arreglo propuesto:** Quitar el modo mock en producción: sin key válida, devolver error 'Facturación no configurada' sin escribir nada. Si se quiere sandbox, usar la test key real de Facturapi (que sí timbra en ambiente de pruebas) y nunca persistir ids falsos. Limpiar los mock_inv_* ya guardados.
- **Nota del verificador:** Correcto. Completar con: - Quitar también la rama mock de route.ts:38-48 y el texto de facturapi-config-tab.tsx:136. - Tratar igual una key de pruebas (ver BILL-V01). - Limpiar los mock_inv_* con un script dry-run/--aplicar y conteo antes y después.

### BILL-03 · medio · rendimiento
- **Dónde:** `src/app/(public)/facturar/actions.ts:17`
- **Qué:** El rate limit de findTicketAction crea un bucket por cada folio distinto antes de revisar el límite global. Los buckets nunca se eliminan, así que una persona anónima agota la memoria de la única instancia. Además el bucket '__global__' (20/min) permite bloquear el portal para todos con 20 peticiones por minuto.
- **Arreglo propuesto:** Evaluar primero el límite global/por IP (x-forwarded-for vía headers()) y solo después crear buckets. Poner un tope de tamaño al Map con barrido de expirados. Subir el global o limitar por IP en lugar de global. Para un límite sólido entre reinicios, usar un contador en Firestore o Cloud Armor.
- **Nota del verificador:** Si se limita por IP, tomar la IP que agrega el front de Google (la entrada confiable de la derecha en X-Forwarded-For), no la primera, que el cliente falsifica. Mejor quitar el bucket global que subirlo, porque él mismo es el vector de DoS. Acotar el Map con barrido de expirados.

### BILL-04 · medio · datos
- **Dónde:** `src/lib/services/service.service.ts:401`
- **Qué:** Una orden o venta con CFDI timbrado se puede cancelar, editar o borrar sin tocar el CFDI. No hay flujo de cancelación de CFDI en el repo: no hay UI y la función cancelInvoice ya no existe. Ninguna ruta revisa invoiceId.
- **Arreglo propuesto:** Bloquear o advertir en cancelService/cancelSale/saveService/updateService cuando haya invoiceId. Agregar una acción de superadmin 'Cancelar CFDI' (facturapi.invoices.cancel con motivo 02/01), con estado en el doc y auditLog. Registrar invoiceStatus 'canceled'.
- **Nota del verificador (el arreglo propuesto NO basta):** El motivo propuesto no corresponde: - Para una orden o venta que no se realizó va el motivo 03, 'No se llevó a cabo la operación'. El 01 exige UUID sustituto y el 02 es por errores. - Falta manejar el estado asíncrono de la cancelación (InvoiceCancellationStatus 'pending'\|'accepted'\|'rejected'\|…, node_modules/facturapi/dist/index.d.ts:2722), que depende de la aceptación del receptor. - El bloqueo debe ir también en firestore.rules, porque los servicios escriben con el SDK cliente. - Si la operación sí ocurrió y hubo devolución, corresponde nota de crédito (egreso), no cancelación.

### BILL-06 · medio · ux
- **Dónde:** `src/app/(public)/facturar/page.tsx:173`
- **Qué:** El botón 'Descargar Factura (PDF/XML)' abre invoiceUrl, que es la página de verificación del SAT, no un archivo. El único endpoint de descarga (/api/invoices/[id]/download) exige sesión de staff y no se llama sendByEmail en ningún lado, así que el cliente no tiene cómo obtener su PDF/XML desde el sistema.
- **Arreglo propuesto:** Llamar facturapi.invoices.sendByEmail(invoice.id) tras timbrar, o exponer un endpoint público de descarga con token efímero (por folio+total revalidados) que haga streaming de PDF/XML. Rotular el botón correctamente.
- **Nota del verificador:** Llamar sendByEmail como mejor esfuerzo DESPUÉS de persistir invoiceId: si falla no es un fallo de timbrado ni debe liberar el lock. Un endpoint público por folio y total heredaría el rate limit débil de BILL-03; es preferible el correo o un token efímero.

### BILL-09 · medio · dinero
- **Dónde:** `src/lib/server/facturapi.ts:51`
- **Qué:** La forma y el método de pago del CFDI se infieren mal. 'Crédito' (venta a crédito, por cobrar) se mapea a tarjeta de crédito '04'. Solo se mira payments[0], y el método es PUE fijo aunque el ticket no esté pagado o tenga pagos mixtos.
- **Arreglo propuesto:** Mapear 'Crédito' a payment_method 'PPD' y forma '99'. Con varios pagos usar '99' o la forma del mayor importe y documentarlo. Si 'Tarjeta' puede ser débito, preguntarlo en el cobro o aclararlo en el aviso.
- **Nota del verificador (el arreglo propuesto NO basta):** '99' (Por definir) solo es válido con PPD; con PUE y pagos mixtos va la forma del mayor importe. Pasar 'Crédito' a PPD obliga a emitir complementos de pago (REP), que el sistema no genera. Lo viable es bloquear la autofactura de tickets con 'Crédito' hasta que se liquiden, o mandarlos a factura manual.

### BILL-10 · medio · bug
- **Dónde:** `src/app/(public)/facturar/components/billing-form.tsx:24`
- **Qué:** normalizeText descompone en NFD y elimina U+0300-036F, lo que convierte la Ñ en N tanto en el RFC como en la razón social. Los RFC y nombres con Ñ ('MUÑOZ', 'PEÑA') llegan corruptos y el SAT/Facturapi los rechaza.
- **Arreglo propuesto:** Proteger la Ñ: reemplazar 'Ñ' por un marcador antes de normalizar y restaurarlo después, o usar una regex que quite solo acentos de vocales (/[̀-̂̄-ͯ]/ tras NFD, sin tocar el U+0303 de la Ñ). Aplicar lo mismo en el servidor.
- **Nota del verificador (el arreglo propuesto NO basta):** Solo funciona la variante del marcador. La variante de regex que respeta U+0303 deja 'N'+U+0303 descompuesto. Medido: alt('PEÑA') tiene length 5, no es igual a 'PEÑA', y detectarTipoPersona('PEÑA800101AB1') da false. Hay que agregar `.normalize('NFC')` al final. El servidor no normaliza: validar ahí también.

### BILL-11 · medio · bug
- **Dónde:** `src/lib/sat-catalogs.ts:40`
- **Qué:** regimesMoral no incluye 626 (RESICO), que el catálogo c_RegimenFiscal del SAT admite también para personas morales. La lista de personas físicas tampoco trae 622, que el SAT admite para personas físicas y morales (esa parte no se pudo confirmar en línea). El esquema Zod y el select usan estas listas como autoridad.
- **Arreglo propuesto:** Agregar '626' a regimesMoral (y revisar 622 en regimesFisica) contra el catálogo oficial c_RegimenFiscal del Anexo 20. Idealmente generar las listas de una sola tabla con columnas fisica/moral.
- **Nota del verificador:** Correcto. Generar ambas listas desde una sola tabla física/moral copiada del c_RegimenFiscal vigente, revisando también 630, 622 y 629.

### BILL-13 · medio · bug
- **Dónde:** `src/app/(public)/facturar/actions.ts:184`
- **Qué:** Ventana de doble timbrado y de CFDI huérfano. Si falla el update de Firestore después de que Facturapi ya timbró, el catch responde error al cliente y el lock queda 60 s. El invoiceId no se guardó, y al reintentar se emite un segundo CFDI.
- **Arreglo propuesto:** Guardar un estado 'invoicing' con el invoiceId apenas responda Facturapi (reintentar el update con backoff). Antes de timbrar, buscar en Facturapi por external_id o folio del ticket (invoices.list con q) o enviar el id del ticket como identificador para evitar duplicados. Alargar el lock hasta resolver.
- **Nota del verificador:** Hay que precisar el mecanismo: - Usar `idempotency_key`, que es única por organización y ambiente; una repetición responde 409 idempotency_key_in_use. - Enviar `external_id` = id del ticket para recuperar la factura tras el 409. `external_id` solo no evita duplicados: 'Facturapi no valida que este campo sea único' (d.ts:3115). - La clave debe cambiar en una re-emisión legítima tras cancelar.

### BILL-V01 · medio · dinero
- **Dónde:** `src/lib/server/facturapi.ts:177`
- **Qué:** Una key de pruebas (sk_test_) guardada en el campo liveSecretKey timbra CFDI de prueba que se guardan como reales. El código nunca revisa invoice.livemode.
- **Arreglo propuesto:** Al guardar, exigir el prefijo sk_live_ en producción o guardar el ambiente de forma explícita. En createSatInvoice, si invoice.livemode === false fuera de un entorno de pruebas, no persistir la factura como válida ni bloquear el re-timbrado.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### BILL-05 · bajo · seguridad
- **Dónde:** `src/app/(public)/facturar/actions.ts:201`
- **Qué:** invoiceUrl (verification_url de Facturapi, el enlace del QR del SAT) se copia a publicServices, que es de lectura pública (incluso listable). También se devuelve a quien conozca folio y total. Ese enlace del SAT lleva los RFC de emisor y receptor y el monto.
- **Arreglo propuesto:** No sincronizar invoiceUrl/invoiceId a publicServices; dejar solo un booleano invoiced. En findTicketAction no devolver invoiceUrl. Entregar el CFDI por correo o mediante un endpoint de descarga firmado y con límite.
- **Nota del verificador:** Correcto. Coordinar con page.tsx:85, que detecta una factura existente por `invoiceUrl \|\| invoiceId`, y con BILL-06 para que el cliente conserve cómo descargar.

### BILL-07 · bajo · seguridad
- **Dónde:** `src/app/(app)/facturacion/page.tsx:27`
- **Qué:** El permiso billing:manage solo se usa para ocultar el link del sidebar. La página /facturacion, getInvoicedTicketsAction y la descarga /api/invoices/[id]/download se autorizan por rol (Superadministrador o Asesor) y no por permiso. Cualquier Asesor sin billing:manage ve todos los datos fiscales (RFC, nombre, correo, CP) y descarga PDF/XML.
- **Arreglo propuesto:** Validar el permiso billing:manage en servidor (leer permissions del usuario/rol en verifyActor o un requirePermission) en getInvoicedTicketsAction y en la ruta de descarga. En la UI, gatear la página con usePermissions y mostrar la pestaña Configuración solo al superadmin.
- **Nota del verificador (el arreglo propuesto NO basta):** Insuficiente: un chequeo de permiso en la acción y en la ruta no impide leer billingData con el SDK cliente. Hay que sacar billingData a una colección restringida (o subcolección con rules por permiso) o ajustar firestore.rules. Si se valida el permiso en servidor, debe resolver los permisos del rol con la misma normalización de labels y legacy que usePermissions.

### BILL-08 · bajo · dinero
- **Dónde:** `src/lib/server/facturapi.ts:94`
- **Qué:** El total del CFDI nunca se concilia con el total del ticket. El precio unitario de ventas se deriva de total/cantidad redondeado a centavos, porque los ítems de venta se guardan sin unitPrice. Los conceptos con precio 0 se omiten sin avisar.
- **Arreglo propuesto:** Tras armar rawItems, calcular sum(unitPriceWithTax*quantity) y compararlo con el total autoritativo del ticket (tolerancia 0.01). Si no cuadra, abortar y liberar el lock, o enviar quantity 1 con el importe de la línea cuando total/cantidad no sea exacto. Tomar el total desde ticket.totalAmount/totalCost.
- **Nota del verificador:** Correcto. La comparación debe usar el mismo redondeo por línea que aplica Facturapi con tax_included. La variante de quantity 1 con el importe de la línea es la más robusta.

### BILL-12 · bajo · ux
- **Dónde:** `src/app/(public)/facturar/components/billing-form.tsx:13`
- **Qué:** El catálogo de Uso de CFDI es una lista fija de 8 opciones, sin la serie D (D01–D10) ni CN01/P01, y no se filtra por el régimen elegido. Hay combinaciones régimen/uso que el SAT rechaza (p. ej. un asalariado 605 solo puede usar D01-D10, S01 o CN01, y 616 solo S01). El error aparece al timbrar, después del formulario y del diálogo de confirmación.
- **Arreglo propuesto:** Definir en sat-catalogs.ts la matriz uso→regímenes permitidos (c_UsoCFDI) y filtrar el select según taxSystem. Validarla también en el servidor (superRefine compartido).
- **Nota del verificador:** Correcto. Basta la matriz para los usos ofrecidos (G01, G03, I0x, S01, y CP01 si se quiere); no hace falta añadir la serie D.

### BILL-14 · bajo · patron
- **Dónde:** `src/lib/server/facturapi.ts:8`
- **Qué:** Hay dos esquemas Zod del receptor que han divergido. El del servidor (satCustomerSchema) no valida formato de RFC, régimen vs. tipo de persona, uso de CFDI ni que el CP sean dígitos. createInvoiceAction persiste el objeto crudo del cliente en billingData, no el parseado. Un ZodError sale al cliente como JSON.
- **Arreglo propuesto:** Un solo esquema compartido (mover billing-schema.ts a un módulo sin 'use client' e importarlo en servidor y cliente) con regex de CP \d{5}, detectarTipoPersona, regímenes y matriz de uso. En createInvoiceAction hacer safeParse, responder con el primer mensaje legible y persistir solo los datos parseados.
- **Nota del verificador:** Correcto. No hace falta mover billing-schema.ts. Hacer el safeParse antes de tomar el lock (ver BILL-V02) y persistir solo lo parseado.

### BILL-15 · bajo · rendimiento
- **Dónde:** `src/lib/server/facturapi.ts:139`
- **Qué:** Se crea un cliente nuevo en Facturapi con customers.create en cada timbrado, aunque la API acepta el objeto cliente dentro de invoices.create. Si invoices.create falla, queda un cliente huérfano.
- **Arreglo propuesto:** Pasar customer: { legal_name, tax_id, tax_system, email, address: { zip } } directamente a invoices.create, o buscar por tax_id y reutilizar.
- **Nota del verificador:** Preferir el objeto en línea. Reutilizar por tax_id obliga a actualizar CP, régimen y nombre, o se timbra con datos viejos.

### BILL-16 · bajo · seguridad
- **Dónde:** `src/app/(app)/facturacion/actions.ts:32`
- **Qué:** La contraseña del dashboard de Facturapi se guarda en texto plano en Firestore (settings/billing.facturapiPass) 'para no olvidarla', junto a la secret key. No la usa ningún código de la app.
- **Arreglo propuesto:** Eliminar facturapiPass (campo, UI, flag hasPass) y borrar el valor ya guardado. Usar un gestor de contraseñas. Si se quiere guardar la key, usar Secret Manager.
- **Nota del verificador:** Correcto. Borrar el valor ya guardado requiere un script único con Admin SDK (dry-run/--aplicar).

### BILL-17 · bajo · rendimiento
- **Dónde:** `src/app/(app)/facturacion/actions.ts:47`
- **Qué:** getInvoicedTicketsAction lee sin límite todas las ventas y servicios con invoiceId y ordena en memoria del servidor. Cada visita al panel lee todo el historial de facturas y devuelve billingData completo.
- **Arreglo propuesto:** Paginar con orderBy('invoicedAt','desc').limit(N) y select() de los campos necesarios, o mantener una colección/doc índice 'invoices' escrita al timbrar.
- **Nota del verificador:** Usar `orderBy('invoicedAt','desc').limit(N)` sin el `!=`, porque orderBy ya excluye los documentos sin el campo. Combinar `!=` en invoiceId con orderBy en otro campo exige índice compuesto. Añadir `.select(...)`.

### BILL-18 · bajo · codigo-muerto
- **Dónde:** `src/lib/services/billing.service.ts:52`
- **Qué:** billingService.findTicket (lectura de Firestore desde el cliente con folio+total) no tiene ningún importador: solo se reexporta por el barrel y knip lo marca. Hay más restos muertos en el área.
- **Arreglo propuesto:** Borrar billing.service.ts y su export del barrel. Corregir el comentario de invoices-list-tab y AGENTS.md. Eliminar el override satProductKey o definirlo en el catálogo. Unificar testSecretKey/liveSecretKey en un solo campo con indicador de ambiente.
- **Nota del verificador:** Correcto. Actualizar AGENTS.md:17 y :31 en el mismo paso.

### BILL-19 · bajo · redundancia
- **Dónde:** `src/lib/money.ts:8`
- **Qué:** IVA_RATE vive en money.ts, pero nadie lo importa. Cuatro módulos redefinen 0.16 o 1.16 por su cuenta, y toNumber tiene un ternario con ramas idénticas.
- **Arreglo propuesto:** Importar IVA_RATE de '@/lib/money' en todos los usos y agregar helpers splitIva(total) con redondeo a 2 decimales. Simplificar toNumber a Number(v).
- **Nota del verificador:** Correcto; incluir las dos copias adicionales.

### BILL-21 · bajo · dinero
- **Dónde:** `src/lib/money-helpers.ts:25`
- **Qué:** La ganancia (calcEffectiveProfit y calculateSaleProfit) se calcula sobre totales con IVA incluido y no descuenta el IVA trasladado. Es una decisión de negocio por confirmar, pero hoy los KPIs cuentan el 16 % como ganancia.
- **Arreglo propuesto:** Decidir con el dueño/contador. Si la ganancia debe ser neta de IVA, usar subtotal = total/1.16 en ambos cálculos y documentarlo. Si se mantiene bruta, rotularla como 'ganancia bruta con IVA'.
- **Nota del verificador:** Lo decide el dueño o el contador. La comisión sí se calcula correctamente sobre el bruto.

### BILL-22 · bajo · codigo-muerto
- **Dónde:** `src/lib/money-helpers.ts:4`
- **Qué:** Import muerto de inventoryService en un módulo de funciones puras. Mete el cliente Firebase y toda la capa de inventario en cualquier bundle que importe los cálculos de comisión.
- **Arreglo propuesto:** Eliminar el import.
- **Nota del verificador:** Correcto.

### BILL-23 · bajo · ux
- **Dónde:** `src/app/(public)/facturar/actions.ts:222`
- **Qué:** La ventana de 48 h / mes en curso / 20:00 de fin de mes solo se valida al enviar. findTicketAction muestra 'Ticket Validado' y el formulario completo aunque el ticket ya no sea facturable.
- **Arreglo propuesto:** Reusar validateInvoicingWindow en findTicketAction (cuando no hay invoiceId) y devolver el error antes de mostrar el formulario.
- **Nota del verificador:** Correcto. Saltar la validación de ventana cuando ya hay invoiceId.

### BILL-24 · bajo · seguridad
- **Dónde:** `src/app/(public)/facturar/actions.ts:399`
- **Qué:** Los catch públicos devuelven error.message crudo (Firestore, Facturapi, ZodError) a usuarios anónimos.
- **Arreglo propuesto:** Distinguir errores de negocio (Error propio con código) y devolver un mensaje genérico para el resto, dejando el detalle en el log.
- **Nota del verificador:** Conservar los mensajes de Facturapi y los de negocio; generalizar solo los de infraestructura.

### BILL-25 · bajo · ux
- **Dónde:** `src/app/(public)/facturar/page.tsx:189`
- **Qué:** El correo de aclaraciones de la pantalla de éxito está hardcodeado a un dominio ajeno a Ranoro (casadenobles.com) y no sale de la configuración del taller. Las políticas (48 h, 20:00, 250 MXN) están duplicadas en page.tsx y ServiceSheetContent.tsx.
- **Arreglo propuesto:** Leer el contacto de workshopConfig y centralizar las políticas (constantes MAX_HOURS_TO_INVOICE, costo de cancelación) en un módulo compartido.
- **Nota del verificador:** Correcto. De paso, por la mudanza: facturapi.ts:168-175 no envía address, así que el lugar de expedición del CFDI sale de la organización configurada en Facturapi. Hay que actualizarla en su dashboard con el CP de Durango; no es código.

### BILL-V02 · bajo · bug
- **Dónde:** `src/app/(public)/facturar/actions.ts:169`
- **Qué:** El lock de timbrado solo se libera si falla Facturapi. Una llamada con customerData sin address deja el ticket bloqueado 60 s; repetida, lo bloquea hasta que vence la ventana de 48 h.
- **Arreglo propuesto:** Hacer safeParse de customerData antes de tomar el lock, y usar try/finally para borrar invoicingLockAt ante cualquier fallo anterior a persistir invoiceId.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.


## CAT — Catálogos, vehículos y opciones (40)

### CAT-01 · alto · datos
- **Dónde:** `src/app/(app)/vehiculos/components/vehicle-audit-manager.tsx:221`
- **Qué:** La pestaña Auditoría borra un vehículo con un solo clic: sin confirmación, sin fusión y sin tocar los servicios ligados. La vista de duplicados recomienda 'elimina los duplicados', pero las órdenes de servicio del registro borrado quedan apuntando a un vehicleId inexistente.
- **Arreglo propuesto:** Envolver el borrado en ConfirmDialog (igual que vehicles-table). Ofrecer 'fusionar' (reasignar vehicleId de las serviceRecords al registro conservado y luego borrar), o al menos bloquear el borrado si existen serviceRecords con ese vehicleId. Gatear también onEdit con vehicles:manage.
- **Nota del verificador (el arreglo propuesto NO basta):** Un ConfirmDialog solo evita el clic accidental; no arregla la orfandad. El bloqueo o la fusión debe vivir en el servicio (deleteVehicle) y lo deben usar las 3 rutas de borrado: auditoría, tabla (page.tsx:75) y detalle ([id]/page.tsx:99). La fusión también debe reescribir publicServices.vehicleId (buildPublicData copia vehicleId) y recalcular lastServiceDate, en lotes de menos de 500. Las reglas dejan borrar a cualquier isStaff (CAT-35).

### CAT-02 · alto · datos
- **Dónde:** `src/app/(app)/opciones/components/config-mantenimiento-content.tsx:376`
- **Qué:** 'Normalizar Folios' reescribe con un folio aleatorio nuevo cualquier serviceRecord cuyo folio tenga más de 10 caracteres y no empiece con 'RNR-'. El folio es la llave pública de /facturar y va impreso en el ticket. Además solo actualiza serviceRecords, no publicServices.
- **Arreglo propuesto:** Solo asignar folio cuando falte (!s.folio), nunca sobrescribir uno existente. Si se renormaliza, escribir también publicServices/{publicId} en el mismo batch y dejar el folio anterior en un campo legacyFolio. Pedir confirmación con conteo previo (dry-run).
- **Nota del verificador (el arreglo propuesto NO basta):** 'Asignar solo cuando falte' con generateTicketId() sigue cambiando el identificador visible de cada servicio creado por la app. Si se conserva la herramienta, debe usar folio = d.id, o mejor retirarla. Además: legacyFolio, sincronizar publicServices y dry-run con conteo.

### CAT-10 · alto · datos
- **Dónde:** `src/app/(app)/opciones/components/config-taller-content.tsx:98`
- **Qué:** Dos configuraciones del negocio en paralelo y ambas rotas para el pivot: 'Mi Taller' escribe workshopConfig/main en Firestore pero NADIE lo lee; 'Ticket' guarda en localStorage del navegador, que es lo que usan tickets, POS y hoja pública. La dirección/teléfono de Durango no se puede fijar de forma central.
- **Arreglo propuesto:** Una sola fuente en Firestore (workshopConfig/main con los campos de ticket y de perfil), servida por un provider/hook con cache; TicketContent, POS, ServiceSheetContent y /s/[id] leen de ahí (para la página pública, copiar el bloque público a publicServices o leer workshopConfig, que ya es read:true). Eliminar el tab duplicado y la clave localStorage.
- **Nota del verificador:** Debe incluir googleMapsUrl, porque la hoja pública usa un enlace fijo (V02), y separar la PII del doc público (CAT-12).

### CAT-V01 · alto · datos
- **Dónde:** `src/lib/services/service.service.ts:330`
- **Qué:** Borrar un vehículo que tiene servicios bloquea el cobro y la edición de esos servicios: completeService y saveService (Entregado) hacen batch.update sobre vehicles/{vehicleId}; si el doc ya no existe, el update falla y aborta todo el batch.
- **Arreglo propuesto:** Bloquear deleteVehicle si existen serviceRecords con ese vehicleId (o reasignarlos antes, incluyendo publicServices.vehicleId) y hacer que completeService/saveService omitan el update del vehículo cuando no existe.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### CAT-03 · medio · bug
- **Dónde:** `src/app/(app)/vehiculos/page.tsx:58`
- **Qué:** Si el guardado de un vehículo falla, handleSaveVehicle se traga el error (toast) y retorna normal. VehicleDialog entonces ejecuta setOpen(false) y descarta lo que el usuario capturó. Pasa igual en vehiculos/[id]/page.tsx.
- **Arreglo propuesto:** En vehiculos/page.tsx y [id]/page.tsx re-lanzar el error tras el toast (o no atrapar), de modo que el catch de VehicleDialog mantenga el diálogo abierto. Unificar el contrato de onSave (que lance en error) en los tres consumidores.
- **Nota del verificador:** Relanzar tras el toast produce un toast doble (página + VehicleDialog:87-91). Es más limpio quitar el try/catch de las páginas y dejar que VehicleDialog maneje el error.

### CAT-08 · medio · datos
- **Dónde:** `src/app/(app)/opciones/components/config-mantenimiento-content.tsx:246`
- **Qué:** 'Corregir Fechas de Entrega' inventa una fecha de entrega con new Date() (hoy) cuando no hay ninguna otra pista, y no sincroniza publicServices ni vehicles.lastServiceDate.
- **Arreglo propuesto:** Si no hay candidato real, omitir el doc y reportarlo en el resultado ('N sin fecha recuperable') en lugar de inventar. Actualizar también publicServices.

### CAT-09 · medio · datos
- **Dónde:** `src/app/(app)/opciones/components/config-mantenimiento-content.tsx:295`
- **Qué:** 'Sincronizar Estados' recalcula lastServiceDate con la fecha más reciente de CUALQUIER serviceRecord (cotizaciones, agendados futuros, cancelados), mientras service.service solo la fija al entregar. Rompe la semántica de 'último servicio'.
- **Arreglo propuesto:** Filtrar a status === 'Entregado' y usar deliveryDateTime como fecha, igual que service.service/pickLatestDeliveredService. Reutilizar un único helper compartido.
- **Nota del verificador:** pickLatestDeliveredService ya existe en src/lib/vehicles/serviceRecordHelpers.

### CAT-12 · medio · seguridad
- **Dónde:** `firestore.rules:257`
- **Qué:** workshopConfig es de lectura pública (sin login) pero el formulario 'Contacto Adicional' guarda ahí nombre, teléfono y puesto de una persona. PII legible por cualquiera con el projectId; además ningún código público lee ese doc.
- **Arreglo propuesto:** Separar el bloque público (nombre comercial, dirección, logo, teléfono del negocio) del privado (persona de contacto) en docs distintos, con read:true solo para el público; o limitar la lectura a isSignedIn() hasta que exista un consumidor público real.
- **Nota del verificador:** Coordinar con CAT-10: si /s/[id] pasa a leer workshopConfig, el bloque público debe quedar en un doc aparte con read:true.

### CAT-13 · medio · bug
- **Dónde:** `src/app/(app)/opciones/components/config-taller-content.tsx:151`
- **Qué:** El logo transparente se vuelve negro y se sube un JPEG con extensión .png: optimizeImage siempre devuelve image/jpeg. La UI recomienda 'formato apaisado .png transparente'.
- **Arreglo propuesto:** Dar a optimizeImage un parámetro de formato (image/png o webp con transparencia) y usar la extensión correspondiente al tipo real; o rellenar con blanco antes de convertir a JPEG.

### CAT-15 · medio · codigo-muerto
- **Dónde:** `src/app/(app)/listadeprecios/page.tsx:144`
- **Qué:** Todo el módulo Lista de Precios (pricingGroups, oilsCatalog, partTypesCatalog) ya no tiene consumidor: su único fin eran cotizaciones 'vía IA', retirada en sep-2026, y la pantalla sigue diciendo 'IA activa'. Ninguna pantalla de servicios, POS o cron lee estos datos.
- **Arreglo propuesto:** Quitar el letrero y la dependencia IA de inmediato. Decidir con el pivot: reemplazar por una lista de precios por pieza (hojalatería/pintura, promo $2,000 MXN por pieza reparada y pintada) que SÍ alimente la captura de servicios, y borrar pricingGroups/oilsCatalog/partTypesCatalog/vehicleGroups (colecciones, servicio, tipos y reglas).

### CAT-19 · medio · seguridad
- **Dónde:** `src/app/(app)/vehiculos/[id]/page.tsx:188`
- **Qué:** El detalle de vehículo gatea editar y borrar con permisos de FLOTILLA (fleet:edit / fleet:delete) mientras el listado usa vehicles:manage / vehicles:delete. Es inconsistente hoy y se rompe al eliminar la flotilla (los permisos fleet:* desaparecen y los botones se ocultan hasta para el Superadmin).
- **Arreglo propuesto:** Usar vehicles:manage para editar y vehicles:delete para eliminar, y repetir el chequeo dentro de handleSaveEditedVehicle/handleDeleteVehicle.

### CAT-21 · medio · datos
- **Dónde:** `src/lib/services/inventory.service.ts:348`
- **Qué:** Crear un vehículo no valida placa duplicada ni normaliza la placa (guiones, espacios); la UI depende de una pestaña de auditoría para limpiar los duplicados a mano.
- **Arreglo propuesto:** Antes de addDoc, consultar where('licensePlate','==',normalizada) y avisar/bloquear; guardar siempre la placa normalizada (sin separadores, mayúsculas) y usar la misma función en tabla, auditoría y cron.
- **Nota del verificador:** Requiere migrar las placas existentes: un where('licensePlate','==',normalizada) no encuentra las placas legadas con guion.

### CAT-37 · medio · seguridad
- **Dónde:** `src/app/(app)/opciones/components/config-mantenimiento-content.tsx:216`
- **Qué:** La suite de mantenimiento se anuncia como solo Superadmin pero cualquier rol con admin:settings puede ejecutar escrituras masivas sin confirmación ni auditoría; ninguna de las 7 acciones deja registro en auditLogs.
- **Arreglo propuesto:** Exigir role === 'Superadministrador' dentro del componente, confirmar con ConfirmDialog y registrar adminService.logAudit con el conteo afectado.

### CAT-V02 · medio · datos
- **Dónde:** `src/components/shared/ServiceSheetContent.tsx:498`
- **Qué:** El campo 'URL de Google Maps' de Opciones > Mi Taller no llega a ningún lado. La hoja pública del servicio siempre usa un enlace de Maps fijo, que tras la mudanza llevará al cliente a la ubicación vieja.
- **Arreglo propuesto:** Incluir googleMapsUrl en la configuración única que proponga CAT-10, leerla en ServiceSheetContent y quitar el enlace fijo.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### CAT-V03 · medio · bug
- **Dónde:** `src/lib/services/service.service.ts:207`
- **Qué:** El listener del historial del vehículo borra la lista ante cualquier error (callback([])). Un permission-denied transitorio deja /vehiculos/[id] mostrando 'no tiene servicios' y el kilometraje mal hasta recargar, contra la convención del repo.
- **Arreglo propuesto:** En el callback de error solo loguear (no llamar callback([])) y, opcionalmente, reintentar el listener o mostrar un aviso no destructivo.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### CAT-04 · bajo · datos
- **Dónde:** `src/app/(app)/vehiculos/components/vehicle-catalog-manager.tsx:44`
- **Qué:** El gestor de catálogo aplana los modelos a strings y reescribe el arreglo completo en cada alta, renombre o baja. VehicleForm declara que vehicleData.models puede contener objetos { name, generations }, que se pierden al primer cambio de esa marca.
- **Arreglo propuesto:** Preservar la forma original: usar arrayUnion/arrayRemove sobre el elemento exacto, o leer el doc fresco en una transacción y modificar solo el elemento afectado. Migrar a un solo formato (strings) con script de una vez y documentarlo.
- **Nota del verificador:** arrayRemove exige igualdad profunda del elemento; el renombre requiere transacción. La migración a strings debe hacerse con dry-run.

### CAT-05 · bajo · datos
- **Dónde:** `src/app/(app)/vehiculos/components/vehicle-catalog-manager.tsx:88`
- **Qué:** Alta de marca sin normalizar y con duplicado sensible a mayúsculas, a diferencia de la capa de servicios (createNewMake hace toUpperCase). Puede haber 'Toyota' y 'TOYOTA' como dos docs de vehicleData y el Select de VehicleForm muestra ambas.
- **Arreglo propuesto:** Mover la lógica a inventoryService (createNewMake/deleteMake ya existen y hoy no se usan), normalizar a mayúsculas y comparar en mayúsculas para detectar duplicados. Quitar los imports directos de firebase/firestore del componente.
- **Nota del verificador:** createNewMake también usa merge:false (borra los modelos si el doc ya existe): hay que verificar existencia en una transacción. Los vehicles.make existentes en mayúsculas mixtas necesitan migración o comparación sin distinguir mayúsculas.

### CAT-06 · bajo · bug
- **Dónde:** `src/app/(app)/opciones/components/config-mantenimiento-content.tsx:286`
- **Qué:** 'Auditar Vehículos Huérfanos' marca TODOS los vehículos como sin dueño: lee v.ownerId, campo que no existe en el tipo Vehicle ni se escribe en ningún lado.
- **Arreglo propuesto:** Evaluar ownerName/ownerPhone (los campos reales) y renombrar la acción como auditoría de vehículos, sin la palabra flotilla.

### CAT-07 · bajo · datos
- **Dónde:** `src/app/(app)/opciones/components/config-mantenimiento-content.tsx:259`
- **Qué:** 'Limpiar Citas Fantasma' cancela serviceRecords con un update directo que se salta serviceService.cancelService: no actualiza publicServices, no pone cancellationTimestamp y no deja rastro en auditLogs. Corre sin confirmación ni vista previa.
- **Arreglo propuesto:** Llamar serviceService.cancelService por cada doc (o replicar el batch incluyendo publicServices y cancellationTimestamp), registrar logAudit con actor, y mostrar primero el conteo con botón de confirmar.

### CAT-11 · bajo · bug
- **Dónde:** `src/app/(app)/opciones/components/config-taller-content.tsx:54`
- **Qué:** Al guardar 'Mi Taller' se descartan los strings vacíos, pero la escritura usa merge:true, así que un campo borrado en el formulario nunca se borra en Firestore.
- **Arreglo propuesto:** Escribir '' o deleteField() para los campos vaciados (o no usar merge). Reutilizar cleanObjectForFirestore de @/lib/forms en vez de la copia local.

### CAT-16 · bajo · dinero
- **Dónde:** `src/app/(app)/listadeprecios/lib/pricing-calc.ts:26`
- **Qué:** calcServicePrice omite en silencio los componentes cuyo insumo o aceite ya no existe, por lo que el precio total mostrado baja sin avisar. El catálogo global permite borrar un aceite sin revisar si algún trabajo lo usa.
- **Arreglo propuesto:** Devolver una advertencia (línea con 'faltante') y marcar el trabajo como inválido en la UI; bloquear removeOil si hay componentes que lo referencian. Redondear totales a 2 decimales con el helper de money.ts.

### CAT-17 · bajo · bug
- **Dónde:** `src/app/(app)/listadeprecios/components/group-detail.tsx:343`
- **Qué:** La opción 'Otro (escribir)' del tipo de insumo es inutilizable: el input solo se muestra mientras typeName === '__custom__', pero la primera letra tecleada reemplaza typeName y el input desaparece.
- **Arreglo propuesto:** Guardar un flag aparte (isCustomType) y un estado customTypeName, o usar un Input con datalist del catálogo; no reutilizar typeName como centinela.

### CAT-18 · bajo · seguridad
- **Dónde:** `src/app/(app)/listadeprecios/page.tsx:16`
- **Qué:** Lista de precios, catálogo de marcas/modelos y pestaña Auditoría no tienen gate de permisos en la UI ni en los handlers de guardado/borrado (no hay RequirePermission ni usePermissions); solo se oculta el enlace del sidebar. El gate de /vehiculos lo hace únicamente la tabla.
- **Arreglo propuesto:** Envolver cada página en RequirePermission (inventory:view / vehicles:view / admin:settings), ocultar acciones de escritura con el permiso :edit/:manage/:delete y re-verificar el permiso al inicio de cada handler de guardado.

### CAT-20 · bajo · patron
- **Dónde:** `src/app/(app)/vehiculos/[id]/page.tsx:68`
- **Qué:** La ruta [id] no cumple el patrón del proyecto: no existe error.tsx ni not-found.tsx en vehiculos/[id]; el 404 es un bloque inline y el fetch asíncrono no usa flag cancelled.
- **Arreglo propuesto:** Agregar error.tsx (con reset()) y not-found.tsx custom en vehiculos/[id], llamar notFound() cuando getDoc no exista, y proteger setVehicle/setServices con let cancelled = false.
- **Nota del verificador:** notFound() solo si getDoc confirma !exists; ante error, conservar el loader o reintentar.

### CAT-22 · bajo · datos
- **Dónde:** `src/app/(app)/vehiculos/components/vehicles-table.tsx:197`
- **Qué:** Los KPI de la tabla usan systemStats/vehicles (cron diario a las 12:00) en lugar de los vehículos que la página ya tiene completos en memoria, así que quedan viejos y no cuadran con la lista filtrada al hacer clic en la tarjeta.
- **Arreglo propuesto:** Calcular los KPI siempre desde vehicles (ya cargado) y eliminar systemStats/vehicles y generateDailyVehicleStats, o bien dejar de cargar la colección completa y usar solo stats + paginación server-side. No mezclar ambos.

### CAT-23 · bajo · codigo-muerto
- **Dónde:** `src/lib/services/inventory.service.ts:270`
- **Qué:** Funciones y colecciones sin ningún llamador en el repo: getVehicleCount, getVehicleDocRef, savePaperwork, deletePaperwork, saveFineCheck, onFixedExpensesUpdate/saveFixedExpense/deleteFixedExpense, onVehicleDataUpdate, onVehicleMakeDataUpdate, todo el catálogo maestro (onMasterVehicleDataUpdate, createMasterMake, renameMasterMake, deleteMasterMake y masterCatalogData/MASTER_CATALOG_COLLECTION), onVehicleGroupsUpdate/saveVehicleGroup/deleteVehicleGroup (colección vehicleGroups), createNewMake, deleteMake, getOilsCatalog.
- **Arreglo propuesto:** Borrar las funciones, exports y constantes listadas (y las reglas masterCatalogData/vehicleGroups cuando se confirme que la colección está vacía en producción); mover el CRUD real del catálogo vehicleData al servicio y borrar el resto.
- **Nota del verificador:** Antes de borrar las reglas de masterCatalogData/vehicleGroups hay que medir esas colecciones en producción (no medido).

### CAT-24 · bajo · redundancia
- **Dónde:** `src/app/(app)/vehiculos/components/vehicles-table.tsx:84`
- **Qué:** La búsqueda remota es redundante: la página ya tiene toda la colección vehicles en memoria, así que searchVehicles (solo prefijo de placa, hasta 50 lecturas por búsqueda) nunca aporta resultados nuevos; además el estado isSearching se escribe y nunca se lee. El placeholder promete buscar por nombre/modelo, pero lo hace el filtro local.
- **Arreglo propuesto:** Eliminar searchVehicles, remoteResults, isSearching y mergedVehicles; filtrar solo localmente (o, si se abandona la carga completa, usar query server-side con índice y cancelación).

### CAT-25 · bajo · codigo-muerto
- **Dónde:** `src/app/(app)/vehiculos/[id]/page.tsx:108`
- **Qué:** Código muerto menor en las pantallas de vehículos y opciones.
- **Arreglo propuesto:** Eliminar las variables, imports, la prop onSave y el condicional defensivo; mostrar la fecha de último servicio en el detalle si se pretendía.

### CAT-26 · bajo · patron
- **Dónde:** `src/app/(app)/vehiculos/components/vehicle-form.tsx:43`
- **Qué:** Acceso directo a Firestore desde componentes (collection/doc/getDocs/setDoc/updateDoc/deleteDoc) en lugar de la capa de servicios, más helpers duplicados: deleteCollectionDoc('vehicles', id) en la lista vs deleteVehicle en el detalle.
- **Arreglo propuesto:** Crear funciones en servicios (catálogo de marcas, workshopConfig, tareas de mantenimiento) y eliminar deleteCollectionDoc; usar deleteVehicle en ambos sitios.

### CAT-27 · bajo · rendimiento
- **Dónde:** `src/app/(app)/vehiculos/components/vehicle-form.tsx:38`
- **Qué:** Cada apertura del diálogo de vehículo descarga toda la colección vehicleData con getDocs, sin flag cancelled y sin caché; los efectos de la lista de precios también usan listeners sin callback de error.
- **Arreglo propuesto:** Cargar el catálogo una vez (provider o getDocs con caché en memoria) con flag cancelled; añadir callback de error a los onSnapshot (loguear y conservar datos previos) y marcar el estado de carga también en error.

### CAT-28 · bajo · bug
- **Dónde:** `src/app/(app)/opciones/page.tsx:27`
- **Qué:** La pestaña activa de Opciones se inicializa una sola vez desde ?tab= y no se sincroniza con la URL: el enlace del sidebar 'Mantenimiento' (/opciones?tab=mantenimiento) no cambia de pestaña si ya estás en /opciones. Si ?tab apunta a una pestaña no permitida, el contenido queda vacío.
- **Arreglo propuesto:** Derivar activeTab de searchParams (con fallback a la primera pestaña disponible) en vez de useState, o añadir un useEffect que lo sincronice.

### CAT-29 · bajo · bug
- **Dónde:** `src/app/(app)/opciones/components/config-ticket-content.tsx:160`
- **Qué:** El botón Imprimir de la vista previa abre una ventana con una hoja de estilos de ejemplo inexistente, así que el ticket se imprime sin estilos Tailwind.
- **Arreglo propuesto:** Copiar los <link>/<style> del documento actual a la ventana de impresión o imprimir con @media print sobre la misma página; eliminar la ruta de ejemplo.

### CAT-30 · bajo · ux
- **Dónde:** `src/app/(app)/opciones/components/config-ticket-content.tsx:208`
- **Qué:** Guardado doble y confuso del ticket: onChange en el form dispara handleSubmit con autoguardado (toast 'Configuración guardada' tras cada pausa) y además hay un botón 'Guardar Cambios'. El guardado debounced no se vacía al desmontar.
- **Arreglo propuesto:** Elegir un solo modelo (guardar explícito en Firestore con botón y estado dirty, ver CAT-10) y quitar el autoguardado por onChange.

### CAT-31 · bajo · bug
- **Dónde:** `src/app/(app)/listadeprecios/components/global-prices-tab.tsx:38`
- **Qué:** Edición de aceites frágil: un snapshot entrante sobrescribe el borrador sin guardar, cambiar de pestaña desmonta y pierde el borrador, y saveOilsCatalog reemplaza el arreglo completo (setDoc merge:false), así que dos usuarios se pisan.
- **Arreglo propuesto:** Si el módulo se conserva tras el pivot: guardar por documento (una colección) en vez de un arreglo único y no pisar el borrador sucio con snapshots.

### CAT-32 · bajo · bug
- **Dónde:** `src/app/(app)/listadeprecios/components/global-prices-tab.tsx:64`
- **Qué:** 'Cargar Defaults' asigna order = partTypes.length (valor del cierre, siempre el mismo) a todos los tipos y no tiene estado de carga, por lo que un doble clic crea duplicados.
- **Arreglo propuesto:** order: partTypes.length + i, deshabilitar el botón mientras corre y escribir todo en un writeBatch.

### CAT-33 · bajo · ux
- **Dónde:** `src/app/(app)/listadeprecios/page.tsx:126`
- **Qué:** Volver desde el detalle de un grupo descarta cambios sin guardar sin avisar: el estado local de GroupDetail se destruye al hacer setOpenGroup(null).
- **Arreglo propuesto:** Detectar dirty y pedir confirmación, o autoguardar por sección.

### CAT-34 · bajo · ux
- **Dónde:** `src/app/(app)/vehiculos/[id]/page.tsx:221`
- **Qué:** El indicador de color usa el texto capturado en español como color CSS ('Blanco', 'Rojo Cereza') y el botón 'Directorio de Vehículos' usa router.back(), que saca al usuario de la app si entró por enlace directo.
- **Arreglo propuesto:** Mapear colores comunes en español a hex (o capturar un código de color/pintura) y usar router.push('/vehiculos') (o Link).

### CAT-35 · bajo · seguridad
- **Dónde:** `firestore.rules:82`
- **Qué:** Las reglas permiten borrar vehicles y editar catálogos a cualquier isStaff; el permiso granular vehicles:delete solo existe en la UI. El propio comentario de las reglas dice que borrar datos sensibles es solo de Super, y serviceRecords sí lo respeta.
- **Arreglo propuesto:** Separar create/update (isStaff) de delete (isSuperAdmin o un chequeo de permiso en users/{uid}) para vehicles, y revisar vehicleData/pricingGroups de la misma forma.

### CAT-36 · bajo · rendimiento
- **Dónde:** `src/app/(app)/opciones/components/config-mantenimiento-content.tsx:344`
- **Qué:** Las herramientas de mantenimiento leen colecciones completas desde el navegador (sales, cashDrawerTransactions, serviceRecords, vehicles, inventoryItems) aunque solo necesitan un rango, y 'Limpiar Stock Negativos' escribe stock:0 con un valor leído antes (no atómico) sin registrar movimiento.
- **Arreglo propuesto:** Usar where('saleDate','>=',iso) y where('date','>=',iso) (con índice), mostrar vista previa antes de escribir y aplicar la corrección con increment o una transacción más un registro de movimiento/auditoría.

### CAT-V04 · bajo · pivot-flotilla
- **Dónde:** `src/app/(app)/vehiculos/components/vehicle-form.tsx:79`
- **Qué:** El directorio de vehículos sigue acoplado a flotilla más allá de CAT-19: switch 'Flotilla', campos de renta en schema y defaults, permiso fleet:view para ver vehículos y la sección 'Integridad Flotilla' en Mantenimiento. Al eliminar flotilla todo eso debe salir.
- **Arreglo propuesto:** Quitarlos en el mismo corte que borra flotilla y medir en producción cuántos vehicles tienen isFleetVehicle/assignedDriverId antes de decidir su limpieza.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.


## AUTH — Auth, roles, permisos y navegación (31)

### AUTH-01 · medio · bug
- **Dónde:** `src/hooks/useAuth.ts:90`
- **Qué:** Con las reglas actuales del working tree (read de users = isActiveUser) un Google no registrado o archivado NO llega a /acceso-denegado: getDoc(users/uid) lanza permission-denied, el catch solo apaga isLoading y AppClientLayout lo manda a /login en silencio, sin signOut. Las dos ramas de expulsión (isArchived y !exists) del onSnapshot quedan inalcanzables.
- **Arreglo propuesto:** En los catch/error callbacks de useAuth, tratar `permission-denied` como no autorizado: handleLogout() y `window.location.href='/acceso-denegado'`. Quitar el fallback por email (getDocs where email==), que con las reglas actuales también se niega. Alternativa: dejar que el doc propio sea legible (`request.auth.uid == userId`) y decidir expulsión en cliente.
- **Nota del verificador (el arreglo propuesto NO basta):** La alternativa propuesta es la buena: `allow read: if isActiveUser() \|\| request.auth.uid == userId` en users/{userId}. Así el cliente recibe un snapshot definitivo (no existe o archivado) y las ramas que ya existen funcionan sin depender de errores. El arreglo principal (handleLogout + redirect ante cualquier permission-denied en el catch o en el error callback) contradice la convención del repo: un permission-denied transitorio al refrescar el token se loguea y se conservan los datos. Expulsaría a usuarios válidos. Si se usa, que sea solo en el getDoc inicial y después de reintentar con getIdToken(true). Antes de quitar el fallback por email hay que migrar los docs legacy (AUTH-V03).

### AUTH-04 · medio · ruta-rota
- **Dónde:** `src/app/(app)/personal/components/staff-list-tab.tsx:71`
- **Qué:** El botón 'Nuevo' navega a /personal/nuevo, que la ruta dinámica [id] interpreta como un id y muestra 'Miembro del equipo no encontrado'. El módulo Personal es solo lectura: no hay alta/edición y archivar (handleArchive) no está conectado a ningún botón.
- **Arreglo propuesto:** Redirigir 'Nuevo' a /usuarios/nuevo (único alta real, crea Auth + doc) o construir el formulario; eliminar handleArchive/archivePersonnel si el archivado se hace solo en /usuarios.
- **Nota del verificador:** /personal también admite finances:view (personal/page.tsx:100), pero /usuarios/nuevo exige admin:manage_users_roles (usuarios/[id]/page.tsx:169). Hay que mostrar el botón solo con ese permiso; si no, un usuario de finanzas verá 'Acceso restringido'. Con la pivote, quitar el botón también sirve.

### AUTH-05 · medio · ruta-rota
- **Dónde:** `src/app/(app)/agenda/components/AppointmentCard.tsx:86`
- **Qué:** El botón 'Iniciar' de una cita manda a /servicios/nuevo?vehicleId=...&appointmentId=..., pero /servicios/nuevo (re-export de [id]/page) nunca lee esos parámetros. Tampoco se escribe relatedServiceId ni la cita pasa a Completada, así que la cita queda Pendiente/Confirmada para siempre.
- **Arreglo propuesto:** Leer vehicleId/appointmentId en el editor de servicios (prefill), y al guardar la orden escribir relatedServiceId + status 'Completada' en la cita vía agendaService.updateAppointment.
- **Nota del verificador:** Ojo al implementarlo: /servicios/nuevo es un segmento estático, así que useParams() no trae id. En servicios/[id]/page.tsx:122-124, `serviceId` queda undefined e `isEditMode = serviceId !== "nuevo"` da TRUE, y se usan las ramas de edición (:310, :328-333, :391, :519-523). Está fuera de mi alcance y no lo verifiqué a fondo, pero conviene arreglarlo antes del prefill. Pasar la cita a 'Completada' al crear la orden es una decisión de negocio; puede bastar con relatedServiceId.

### AUTH-06 · medio · bug
- **Dónde:** `src/components/layout/NotificationBell.tsx:123`
- **Qué:** La campana de notificaciones nunca puede disparar: escucha status 'cancelled'/'reschedule-requested' (nadie los escribe; AppointmentStatus es 'Cancelada', etc.), filtra updatedAt contra un Timestamp cuando agenda.service guarda ISO string, copy de clínica ('Paciente', 'canceló su cita') y escucha 'spaAppointments', colección que ya no tiene regla (deny por defecto) ni existe en el negocio. Las cancelaciones reales de clientes se escriben en serviceRecords/appointmentStatus, que la campana no mira.
- **Arreglo propuesto:** Reconstruir la campana sobre lo real (serviceRecords con appointmentStatus 'Cancelada' / citas Cancelada con updatedAt ISO string) o eliminarla; borrar spaAppointments y su índice en firestore.indexes.json; añadir error callback; no sonar en la carga inicial (prevUnreadRef parte de 0).
- **Nota del verificador:** El arreglo aplicado a las 02:41 no toca la causa: sigue filtrando por estados y un tipo que nadie escribe. Hay que reconstruirla sobre status 'Cancelada' en appointments (comparando updatedAt contra un string ISO) y sobre serviceRecords.appointmentStatus=='Cancelada' (cuyo updatedAt es Timestamp: dos tipos distintos), o eliminarla. prevUnreadRef empieza en 0, así que sonaría al cargar si hubiera notificaciones no leídas.

### AUTH-07 · medio · bug
- **Dónde:** `src/app/(app)/agenda/page.tsx:340`
- **Qué:** Cada ronda renderiza como máximo 5 citas (Array.from({length:5}) indexando morningAppts[i]/afternoonAppts[i]); la sexta cita de una ronda no se muestra en ningún lado aunque cuenta en 'Citas Hoy' y en el % de ocupación. Las canceladas ocupan hueco en esos 5.
- **Arreglo propuesto:** Renderizar `Math.max(5, list.length)` huecos o la lista completa más huecos vacíos; excluir canceladas de los huecos o mostrarlas aparte; validar capacidad por ronda al crear.
- **Nota del verificador:** El cupo por ronda también tiene que contar las citas 'Agendado' del portal (serviceRecords), que hoy la Agenda ni ve (AUTH-V01).

### AUTH-09 · medio · bug
- **Dónde:** `src/app/(app)/agenda/components/AppointmentDialog.tsx:227`
- **Qué:** Tres defectos de guardado: (a) al crear, elegir 'Ninguna cotización vinculada' (value 'none') igualmente vincula prevQuotes[0]; (b) al editar no se puede desvincular cotización ni vaciar notas/categoría/teléfono porque los undefined se filtran y updateDoc no borra campos; (c) editar una cita 'temporal' reinicia tempMake/tempModel y reescribe vehicleIdentifier como 'Automóvil – PLACA', perdiendo marca/modelo/año.
- **Arreglo propuesto:** En edición precargar make/model/year desde el vehicleIdentifier o guardarlos como campos; usar deleteField()/null para campos vaciados; no autovincular cuando el usuario eligió 'none' explícitamente.

### AUTH-10 · medio · rendimiento
- **Dónde:** `src/lib/services/agenda.service.ts:35`
- **Qué:** La agenda abre un onSnapshot sobre TODAS las citas de la historia (sin rango) y el diálogo de búsqueda descarga la colección completa de vehículos en cada búsqueda por placa (debounce 600 ms sobre cada cambio). onAppointmentsInRange existe pero nadie lo usa. Además el error del listener hace callback([]) y vacía la agenda.
- **Arreglo propuesto:** Suscribir con onAppointmentsInRange a la ventana visible (mes ±1); buscar vehículos por placa con query where licensePlate >= / == en vez de traer todo; en el error conservar datos previos.
- **Nota del verificador:** Al acotar por rango, pendingCount (:178-180) deja de contar todas las pendientes futuras: necesita su propia query (status=='Pendiente' y appointmentDateTime>=ahora). Además, la suscripción tiene que seguir el mes visible (onActiveStartDateChange de react-calendar). Buscar por placa con where >= solo encuentra prefijos y hoy se busca con includes: cambia el comportamiento.

### AUTH-11 · medio · rendimiento
- **Dónde:** `src/app/(app)/personal/hooks/use-staff-data.ts:34`
- **Qué:** useStaffData abre listeners en vivo sobre toda la colección users y toda serviceRecords (orderBy createdAt) para cada visita a /personal y a /personal/[id], solo para listar gente y calcular comisiones de un mes. isLoading cuenta cada snapshot (no cada listener) y no hay error callbacks.
- **Arreglo propuesto:** Comisiones: query acotada al mes (deliveryDateTime >= inicio, status=='Entregado'); contar loaded por listener con flags; añadir error callbacks; /personal/[id] no necesita serviceRecords.

### AUTH-13 · medio · seguridad
- **Dónde:** `src/lib/server-auth.ts:7`
- **Qué:** El modelo de roles personalizados es ilusorio: reglas Firestore y server-auth solo reconocen los nombres Superadministrador/Asesor/Técnico, mientras /usuarios permite crear roles con permisos finos y los datos semilla definen Recepcionista y Cajero. Un usuario con rol 'Supervisor de Taller' o 'Recepcionista' ve botones y menús (por permisos UI) pero toda escritura es rechazada.
- **Arreglo propuesto:** Decidir: (a) limitar roles a los 3 del sistema y quitar el CRUD libre de roles, o (b) que reglas/server-auth lean appRoles/{rol}.permissions (un get extra) y exijan el permiso por colección. Documentar en permissions.ts.
- **Nota del verificador:** Con la pivote, la opción (a) es la simple: 3 roles fijos y el catálogo de permisos documentado como solo de UI. La (b) suma un get() por evaluación (users + appRoles) y obliga a reescribir casi todas las reglas.

### AUTH-18 · medio · datos
- **Dónde:** `src/app/(app)/usuarios/components/roles-content.tsx:79`
- **Qué:** Los usuarios referencian el rol por NOMBRE (users.role, reglas, usePermissions), pero el editor permite renombrar, duplicar o borrar roles sin tocar a los usuarios: renombrar 'Asesor' deja a todos sus usuarios sin permisos de UI; borrar un rol deja usuarios huérfanos; se puede editar/borrar Superadministrador. Además openEdit carga permisos crudos (no normalizados), por lo que un rol con permisos legacy/labels (los que normalizePermissions repara) se ve con casillas vacías y al guardar los pierde.
- **Arreglo propuesto:** Bloquear renombrar/borrar roles del sistema y roles con usuarios asignados, validar unicidad, y al abrir editar pasar role.permissions por normalizePermissions.

### AUTH-19 · medio · dinero
- **Dónde:** `src/app/(app)/personal/components/comisiones-content.tsx:87`
- **Qué:** El cálculo de nómina por mes excluye a empleados archivados (allUsers ya viene filtrado a activos desde useStaffData), así que al archivar a alguien desaparece su comisión/sueldo de meses pasados; las comisiones se calculan sin redondear a 2 decimales.
- **Arreglo propuesto:** Pasar también archivedStaff y filtrar por quien tuvo servicios/sueldo en el mes seleccionado; redondear con round2 (money-helpers) cada comisión.
- **Nota del verificador (el arreglo propuesto NO basta):** `round2` no existe en money-helpers.ts: solo hay un `Math.round(x*100)/100` inline en :52, así que habría que crear el helper. Incluir a los archivados exige una fecha de baja, y no hay campo archivedAt ni terminationDate en types/index.ts. Sin ella, el filtro `servicesCount>0 \|\| baseSalary>0` (:127) mostraría el sueldo base de un archivado en los meses posteriores a su baja.

### AUTH-V01 · medio · bug
- **Dónde:** `src/app/(app)/agenda/page.tsx:49`
- **Qué:** Las citas que el cliente agenda desde el portal /s/[id] no aparecen en la Agenda ni cuentan para el cupo: hay dos sistemas de citas paralelos.
- **Arreglo propuesto:** Unificar en un solo modelo: o el portal crea y actualiza un doc en appointments, o la Agenda fusiona las serviceRecords 'Agendado' por appointmentDateTime. Después, borrar el listener que sobre.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### AUTH-V02 · medio · seguridad
- **Dónde:** `firestore.rules:63`
- **Qué:** Cualquier usuario activo, incluido un Técnico, puede leer sueldo, % de comisión, teléfono, email y firma de todo el personal, y la app descarga la colección completa en flujos de cualquier rol.
- **Arreglo propuesto:** Mover los datos de RR. HH. (sueldo, comisión, firma) a users/{id}/private/hr o a una colección aparte legible solo por Superadmin y finanzas, y dejar en users solo nombre, rol y estado.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### AUTH-V03 · medio · bug
- **Dónde:** `src/app/(app)/usuarios/actions.ts:37`
- **Qué:** Usuarios legacy (doc id ≠ uid de Auth): con las reglas del working tree no pueden entrar, y en /usuarios no se pueden editar porque syncFirebaseAuthUser no tolera auth/user-not-found.
- **Arreglo propuesto:** Medirlo en prod y migrar cada doc legacy a users/{uid} ANTES de shipear las reglas. En syncFirebaseAuthUser, manejar user-not-found o bloquear la edición con un mensaje claro.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### AUTH-08 · bajo · bug
- **Dónde:** `src/app/(app)/agenda/page.tsx:174`
- **Qué:** 'Citas Hoy' usa la fecha UTC (toISOString().slice(0,10)). En Durango (UTC-6) a partir de las 18:00 'hoy' pasa a ser mañana y cuenta las citas de mañana como de hoy.
- **Arreglo propuesto:** Comparar con `format(new Date(a.appointmentDateTime), 'yyyy-MM-dd')` vs `format(new Date(),'yyyy-MM-dd')` o formatInTimeZone(...,'America/Mexico_City') (el repo ya usa date-fns-tz).

### AUTH-14 · bajo · codigo-muerto
- **Dónde:** `src/lib/permissions.ts:49`
- **Qué:** Permisos definidos y mostrados en el editor de roles que ningún código evalúa, así que activarlos o no no cambia nada: agenda:view, agenda:manage, reports:view, reports:export, reports:view_payroll, inventory:manage_categories, suppliers:view, suppliers:manage, finances:manage_manual_entries, finances:delete_entries, admin:view_audit, services:view_profits, pos:delete_sale, purchases:create, purchases:delete, fleet:manage_drivers, fleet:delete_rentals.
- **Arreglo propuesto:** Conectar agenda:view/agenda:manage a la página y botones de agenda y borrar del catálogo los permisos sin uso; depurar LEGACY_ID_MAP en usePermissions.ts.
- **Nota del verificador:** Antes de gatear con agenda:manage hay que agregarlo al rol Asesor en appRoles, o los asesores pierden la agenda. Añadir inventory:delete y fleet:create a la limpieza.

### AUTH-15 · bajo · redundancia
- **Dónde:** `src/components/layout/app-sidebar.tsx:185`
- **Qué:** El sidebar recalcula los permisos a mano con coincidencia exacta del nombre de rol, mientras usePermissions (ya reactivo vía AuthContext) normaliza acentos/mayúsculas. Un rol guardado como 'Tecnico' oculta menús en el sidebar pero deja pasar las páginas. Además usuarios/page.tsx y usuarios/[id]/page.tsx leen localStorage en vez de useAuthContext.
- **Arreglo propuesto:** Usar `usePermissions()` en AppTopNavInner, y `useAuthContext().currentUser` en usuarios/*; borrar imports muertos del sidebar (useRef, useEffect, Button, SheetTrigger, X, AUTH_USER_LOCALSTORAGE_KEY).

### AUTH-16 · bajo · seguridad
- **Dónde:** `src/hooks/useAuth.ts:112`
- **Qué:** Todo el documento del usuario (email, teléfono, sueldo mensual, % de comisión y signatureDataUrl completo) se guarda en localStorage ('authUser'); el cache también se usa como currentUser antes de verificar.
- **Arreglo propuesto:** Cachear solo {id, name, role} o nada (el onSnapshot ya es rápido); migrar los lectores a useAuthContext.
- **Nota del verificador:** El orden importa: primero migrar esos lectores a useAuthContext y después recortar lo que se guarda en caché. Al revés, se rompen los que dependen de campos del usuario.

### AUTH-20 · bajo · codigo-muerto
- **Dónde:** `src/lib/services/personnel.service.ts:24`
- **Qué:** Funciones sin ningún importador/uso en todo el repo: personnelService.onPersonnelUpdate, onPersonnelUpdatePromise, savePersonnel (además crearía docs users con ID aleatorio sin cuenta Auth), onAreasUpdate/saveArea/deleteArea (colección workAreas sin UI), onDriversUpdatePromise, getDriverById y archivePersonnel (solo llamado por el handler muerto handleArchive). También adminService.updateUserProfile y onAuditLogsUpdate (sin visor de auditoría), agendaService.onAppointmentsInRange/onLegacyAgendaUpdate/getAppointmentById, constants/app.ts placeholderAppRoles y defaultSuperAdmin, y el import no usado `inventoryService` en personnel.service.ts.
- **Arreglo propuesto:** Eliminar las funciones listadas (conservar las de conductores solo hasta borrar flotilla) y los exports de constants.

### AUTH-21 · bajo · codigo-muerto
- **Dónde:** `src/app/(app)/agenda/page.tsx:22`
- **Qué:** Código muerto en UI: STATUS_DOT (agenda/page.tsx) sin uso; prop `personnel` del diálogo y `hasQuote` de la tarjeta sin uso; imports Badge/ParseISO no usados; en roles-content `permissions`/`hasPermission` declarados y nunca usados (suscribe usePermissions por nada) y `(p as any).restricted` sin ninguna propiedad restricted; Timestamp/parseDate sin uso en admin.service.ts y Timestamp/serverTimestamp en agenda.service.ts; ChevronDown/ChevronUp en staff-list-tab; ROLE_COLORS duplicado en tres archivos con roles 'Administrador'/'Recepcionista' que no existen en las reglas.
- **Arreglo propuesto:** Borrar lo muerto y extraer ROLE_COLORS a un módulo común basado en los roles reales.

### AUTH-22 · bajo · seguridad
- **Dónde:** `src/app/(app)/usuarios/[id]/page.tsx:77`
- **Qué:** Alta de usuario no atómica y archivado inconsistente: syncFirebaseAuthUser crea la cuenta Auth y luego saveUser escribe el doc; si el segundo paso falla, el reintento choca con email-already-exists y deja Auth huérfana. El switch 'Usuario archivado' del formulario solo guarda isArchived en Firestore (no deshabilita Auth ni revoca tokens, a diferencia de handleArchive). No hay guardia contra archivarse a sí mismo ni al último Superadministrador. La rama `role === 'Admin'` de assignableRoles es inalcanzable (el rol no existe y la server action exige superadmin).
- **Arreglo propuesto:** Hacer saveUser idempotente (reusar el uid si el email ya existe en Auth), llamar setUserArchivedAuthAction también desde el submit del formulario, impedir auto-archivo/auto-degradación y quitar la rama 'Admin'.
- **Nota del verificador:** Antes de 'reusar el uid si el email ya existe' hay que comprobar que no exista ya un users/{uid}. Si no, dar de alta con el correo de un empleado existente sobrescribiría su doc con setDoc merge.

### AUTH-23 · bajo · patron
- **Dónde:** `src/lib/services/admin.service.ts:124`
- **Qué:** import() dinámico de firebase/firestore dentro de saveUser (viola el patrón de imports estáticos) y saveUser no escribe createdAt cuando el usuario tiene id (todos los creados desde el formulario, que siempre traen uid de Auth); el doc además guarda un campo `id` redundante.
- **Arreglo propuesto:** Import estático de setDoc; en creación (_isNew) añadir createdAt: serverTimestamp(); omitir `id` del payload.
- **Nota del verificador:** La parte del import ya está hecha. Queda añadir createdAt cuando _isNew y quitar `id` del payload.

### AUTH-24 · bajo · bug
- **Dónde:** `src/hooks/useAuth.ts:100`
- **Qué:** El efecto async de onAuthStateChanged crea el onSnapshot después de dos await sin flag `cancelled`: si el layout se desmonta (p. ej. navegar a /login) mientras esperan getDoc/getDocs, el listener se crea después del cleanup y queda vivo; con dos eventos de auth seguidos se pisa unsubscribeDocRef y el primer listener se filtra. Si el listener falla, queda el usuario cacheado de localStorage en pantalla.
- **Arreglo propuesto:** `let cancelled=false` en el efecto, comprobarlo tras cada await y antes de asignar unsubscribeDocRef; en el error callback con permission-denied hacer logout.
- **Nota del verificador (el arreglo propuesto NO basta):** El flag cancelled y la comprobación antes de asignar el ref son correctos. En cambio, 'hacer logout con permission-denied en el error callback' contradice la convención del repo (permission-denied transitorio al refrescar el token). Conviene resolverlo como en AUTH-01, permitiendo leer el doc propio.

### AUTH-25 · bajo · bug
- **Dónde:** `src/hooks/usePermissions.ts:66`
- **Qué:** usePermissions asume currentUser.role siempre string: un doc de usuario sin campo role (el propio server-auth contempla `data.role \|\| ''`) lanza TypeError en `.normalize` y, al llamarse el hook desde muchos componentes y no existir ningún error.tsx en src/app, tira toda la vista.
- **Arreglo propuesto:** `(currentUser.role ?? '')` y agregar src/app/(app)/error.tsx con reset().
- **Nota del verificador:** Proteger también r.name: `(r.name ?? '')`. El error.tsx que pide el arreglo ya existe.

### AUTH-26 · bajo · ux
- **Dónde:** `src/components/layout/app-sidebar.tsx:119`
- **Qué:** El estado activo del menú no funciona con rutas que llevan query string: '/punto-de-venta?tab=...', '/administracion?tab=...', '/flotilla?action=...', '/opciones?tab=mantenimiento' nunca se marcan activas (pathname no contiene '?'), y '/servicios' (startsWith) marca 'Mis Servicios' activo en nuevo/cotizaciones/historial.
- **Arreglo propuesto:** Comparar solo el path sin query y usar igualdad exacta para rutas raíz, resolviendo tab con useSearchParams.

### AUTH-27 · bajo · ux
- **Dónde:** `src/app/(app)/agenda/page.tsx:94`
- **Qué:** Eliminar o cancelar una cita es de un clic sin confirmación (ConfirmDialog existe en el repo); 'Nueva Cita', Confirmar y Cancelar no están gateados por permiso en UI (solo Editar/Eliminar lo están, con permisos de servicios), así que un Técnico los ve y recibe un toast genérico porque las reglas rechazan la escritura (appointments: isStaff).
- **Arreglo propuesto:** ConfirmDialog para cancelar/eliminar y gatear los botones con el permiso de agenda (agenda:manage) o rol staff.
- **Nota del verificador:** Si se gatea con agenda:manage, hay que asignarlo antes al Asesor (ver AUTH-14).

### AUTH-28 · bajo · ux
- **Dónde:** `src/app/(app)/usuarios/components/user-form.tsx:66`
- **Qué:** El formulario pide Contraseña (obligatoria al crear) aunque el login es solo Google (login/page.tsx); el campo es engañoso. Al crear sin contraseña la action usa una aleatoria. Además hay un console.log de depuración '[AUTH-AUDIT]' en el login.
- **Arreglo propuesto:** Quitar el campo password del formulario y de syncFirebaseAuthUser (generar siempre aleatoria) y borrar el console.log.

### AUTH-V04 · bajo · seguridad
- **Dónde:** `src/app/login/page.tsx:17`
- **Qué:** Queda un open redirect en /login: `?next=/%09/evil.example` pasa getSafeRedirectPath y Next lo resuelve como URL externa.
- **Arreglo propuesto:** `const u = new URL(raw, location.origin); return u.origin === location.origin ? u.pathname + u.search + u.hash : '/dashboard'`, o rechazar /[\u0000-\u001F\\]/.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### AUTH-V05 · bajo · patron
- **Dónde:** `src/app/(app)/usuarios/[id]/page.tsx:53`
- **Qué:** Los not-found.tsx recién creados para usuarios/[id] y personal/[id] no se pueden alcanzar porque nadie llama notFound(), y las rutas siguen sin getDoc primero.
- **Arreglo propuesto:** getDoc del doc, llamar a notFound() si no existe, y usar onSnapshot del doc solo para el vivo.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### AUTH-V06 · bajo · ux
- **Dónde:** `src/components/auth/RequirePermission.tsx:36`
- **Qué:** En cada carga completa, un usuario que no es Superadmin ve primero 'Acceso restringido' y el menú vacío, hasta que llega el primer snapshot de appRoles.
- **Arreglo propuesto:** Exponer rolesLoaded en RolesProvider y hacer que RequirePermission y AppTopNav esperen a que sea true.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### AUTH-V07 · bajo · codigo-muerto
- **Dónde:** `src/types/index.ts:590`
- **Qué:** El tipo WorkshopAppointment no tiene uso: es un modelo de citas viejo, con slotIndex 0-3 y source 'whatsapp', que compite con Appointment.
- **Arreglo propuesto:** Eliminar el tipo.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.


## SEC — Seguridad: reglas, storage, server actions (25)

### SEC-01 · alto · dinero
- **Dónde:** `src/lib/server/facturapi.ts:36`
- **Qué:** Si falta settings/billing o la llave de Facturapi, el timbrado cae en modo MOCK incluso en producción: devuelve success con un invoiceId falso y createInvoiceAction lo guarda como factura real del ticket. El cliente recibe 'factura generada' con un PDF de prueba de w3.org, y el ticket queda marcado como facturado (invoiceId presente), por lo que la idempotencia impide timbrar de verdad después. No se emite CFDI y nadie se entera.
- **Arreglo propuesto:** Permitir el mock solo si NODE_ENV !== 'production' o con un flag explícito en settings/billing (mockMode === true). Sin llave en producción devolver { success: false, error: 'Facturación no configurada' } y NO persistir nada. En actions.ts rechazar y no guardar cualquier invoiceId que empiece con 'mock_inv_' fuera de desarrollo.
- **Nota del verificador:** El arreglo es correcto en lo esencial. Falta: (1) cerrar también la rama mock de download/route.ts:38-47; (2) no aceptar testSecretKey como respaldo en producción, porque da el mismo falso éxito; (3) antes del ship, medir cuántos invoiceId empiezan con 'mock_inv_' en sales, serviceRecords y publicServices y limpiarlos con un script con dry-run; si no, esos tickets quedan bloqueados por la idempotencia.

### SEC-04 · alto · datos
- **Dónde:** `functions/src/dashboard.ts:31`
- **Qué:** El cron del dashboard lee los gastos fijos de la colección 'fixedExpenses', pero la UI (Administración > Gastos Fijos) escribe y lee 'fixedMonthlyExpenses'. Nadie escribe en 'fixedExpenses', así que los gastos fijos reales (renta, servicios, etc.) nunca entran al cálculo de gastosFijos/utilidadNeta del dashboard: solo se suman sueldos. Además el cron ignora isActive y frequency (quincenal x2, semanal x4.33) que sí maneja la UI.
- **Arreglo propuesto:** Cambiar el cron a db.collection('fixedMonthlyExpenses') y calcular el equivalente mensual igual que gastos-fijos-tab (omitir isActive === false, multiplicar por 2 la quincenal y por 4.33 la semanal). Eliminar la regla y referencias a 'fixedExpenses'. Recompilar functions/lib.
- **Nota del verificador:** Correcto, y ya aplicado en el árbol sin commit. Antes de quitar la regla de 'fixedExpenses', medir si esa colección tiene documentos en prod. Ojo: un gasto fijo con categoría 'Nómina' se suma además de users.monthlySalary (igual que en resumen-mensual-tab.tsx:81-97), así que la nómina puede contarse doble.

### SEC-V01 · alto · dinero
- **Dónde:** `src/app/(public)/facturar/actions.ts:56`
- **Qué:** /facturar timbra tickets que no están pagados: el servidor solo rechaza 'Cancelado'. Una cotización, una cita o un servicio En Taller recibe una CFDI con método PUE (pagada en una exhibición). El botón 'Generar Factura' solo aparece con status Entregado, pero esa restricción está solo en el cliente.
- **Arreglo propuesto:** Dentro de la transacción de createInvoiceAction (actions.ts:125-153), exigir status 'Entregado' en serviceRecords y 'Completado' en sales, y lo mismo en findTicketAction. Probar con una cotización y con un servicio En Taller.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### SEC-02 · medio · dinero
- **Dónde:** `src/app/(public)/facturar/actions.ts:187`
- **Qué:** Tras timbrar con éxito en el SAT, si el update de persistencia falla (Firestore caído o error transitorio), el catch devuelve error al cliente sin guardar el invoiceId y el lock (invoicingLockAt) solo dura 60 s. El cliente reintenta, no hay invoiceId guardado y se timbra una segunda CFDI real del mismo ticket. El diseño dice evitar duplicados pero esta ventana existe.
- **Arreglo propuesto:** Separar la persistencia del invoiceId en su propio try con reintentos y, si falla, registrar el invoiceId en un doc de recuperación (p. ej. systemStats/pendingInvoices) y devolver success con el invoiceId al cliente; no soltar el lock si ya hubo timbrado. Alternativa: guardar un 'invoicingAttemptId' antes de timbrar y consultar Facturapi por él antes de re-timbrar.
- **Nota del verificador (el arreglo propuesto NO basta):** La primera opción no cierra la ventana. El lock vence a los 60 s, así que 'no soltarlo' no impide el reintento, y el documento de recuperación puede fallar por la misma causa que el update. Solo sirve la alternativa: guardar el intento (con un id propio) ANTES de timbrar y, si hay un intento sin invoiceId, buscar ese identificador en Facturapi antes de volver a timbrar. Eso cubre también el timeout de Facturapi. Además, la llamada a Facturapi debe tener un timeout menor que LOCK_TTL_MS.

### SEC-03 · medio · seguridad
- **Dónde:** `src/app/(public)/facturar/actions.ts:231`
- **Qué:** El rate-limit de /facturar tiene dos defectos: (1) el bucket '__global__' de 20/min lo agota cualquier atacante y deja sin servicio de facturación a todos los clientes legítimos; (2) cada folio distinto crea una entrada en searchBuckets que nunca se elimina, y se crea antes de comprobar el límite global, por lo que el Map crece sin tope con folios aleatorios.
- **Arreglo propuesto:** Limitar por IP (headers x-forwarded-for vía next/headers) en vez de bucket global, purgar buckets vencidos en cada llamada (o con un tope de tamaño del Map) y contar el global antes de insertar la clave por folio.
- **Nota del verificador (el arreglo propuesto NO basta):** Si se limita por IP con x-forwarded-for, hay que tomar la IP que agrega el balanceador de Google (el último salto), no la primera, que la escribe el cliente. Si no, el atacante rota IPs falsas y, ya sin el contador global, no queda ningún límite. Con 2 instancias un contador en memoria no es global: usar Firestore o aceptarlo de forma explícita. Purgar los buckets vencidos y no insertar la clave del folio cuando el global ya está agotado sí es correcto.

### SEC-06 · medio · patron
- **Dónde:** `src/app/(app)/servicios/[id]/page.tsx:1`
- **Qué:** No existe ningún error.tsx ni global-error.tsx en src/app (el glob solo encuentra src/app/not-found.tsx), y ninguna de las rutas [id] tiene su not-found.tsx propio. Un throw en render de cualquiera de las 7 páginas [id] (servicios, vehiculos, personal, usuarios, flotilla x2 y la pública /s/[id]) deja la pantalla de error genérica de Next sin reset().
- **Arreglo propuesto:** Añadir src/app/error.tsx y src/app/global-error.tsx (con reset()) y un error.tsx + not-found.tsx por subárbol [id] que se conserve tras el pivot (servicios, vehiculos, personal, usuarios, s). Los de flotilla desaparecen con el módulo.
- **Nota del verificador (el arreglo propuesto NO basta):** Los error.tsx sí resuelven el reset(). Los not-found.tsx nuevos nunca se muestran: ninguna página [id] llama a notFound(); cada una pinta su propio 'no encontrado' (servicios/[id]/page.tsx:233 setNotFound(true) y :589-595; personal/[id]/page.tsx:51). Falta llamar a notFound() en la decisión del getDoc, no dentro del listener. (public)/s/[id] sigue sin error.tsx ni not-found.tsx y cae al global-error. Los de flotilla se van con el módulo.

### SEC-07 · medio · rendimiento
- **Dónde:** `src/app/(app)/servicios/[id]/page.tsx:217`
- **Qué:** Abrir cualquier orden (nueva o existente) descarga la colección COMPLETA serviceRecords, más vehicles, users, inventoryItems, serviceTypes, categories y suppliers con getDocs, sin límite ni paginación. serviceRecords es la colección que más crece; cada apertura de una orden cuesta N lecturas facturables y memoria cliente.
- **Arreglo propuesto:** No cargar el histórico completo: usar onServicesForVehicleUpdate(vehicleId) con límite al elegir vehículo (o query con limit) y getDoc para la orden; cargar vehículos por búsqueda (searchVehicles) en vez de la colección completa.
- **Nota del verificador (el arreglo propuesto NO basta):** No hace falta una consulta por vehículo: basta con quitar serviceService.onServicesUpdatePromise() del allSettled y el prop serviceHistory de ServiceEditor y VehicleInfoCard. Las cargas completas de vehicles, users e inventoryItems son un refactor aparte (búsqueda paginada y getDoc).

### SEC-08 · medio · datos
- **Dónde:** `src/lib/services/service.service.ts:372`
- **Qué:** deleteService borra publicServices/{id} usando el id de la orden, pero el doc público se crea con id = publicId (nanoid de 10 caracteres distinto del id RNR-...). Resultado: la orden se elimina y su copia pública (nombre, teléfono, firmas, pagos del cliente) queda huérfana y sigue legible por cualquiera con el enlace /s/{publicId}.
- **Arreglo propuesto:** Leer la orden antes y borrar doc(db,'publicServices', service.publicId \|\| id) (como ya hace handleDeleteQuote en servicios/[id]/page.tsx:410); idealmente un solo helper que resuelva el id público.
- **Nota del verificador:** Correcto, y ya aplicado en el árbol sin commit. No limpia las copias públicas huérfanas que ya existan en prod (publicServices cuyo serviceId ya no existe): hace falta un script medido con dry-run. Borrar la caja de un servicio entregado modifica cortes ya cerrados: es una decisión de negocio.

### SEC-09 · medio · seguridad
- **Dónde:** `src/app/(app)/administracion/components/detalles-reporte-content.tsx:414`
- **Qué:** El menú 'Eliminar' del reporte de movimientos hace deleteDoc directo sobre serviceRecords, sales, purchases y cashDrawerTransactions sin gate de permisos en UI, sin revertir inventario ni caja ni payableAccounts, sin borrar publicServices y sin audit log. Las reglas bloquean el borrado de serviceRecords/sales a no-superadmin, pero purchases y cashDrawerTransactions los puede borrar cualquier Asesor, y el superadmin deja datos incoherentes.
- **Arreglo propuesto:** Quitar el borrado crudo del reporte y reutilizar los servicios que ya revierten efectos (saleService.cancelSale/delete, purchaseService.deletePurchase, cashService.deleteCashTransaction, serviceService.cancelService), gatear con usePermissions y submit handler, y registrar logAudit.
- **Nota del verificador:** Los servicios citados existen: saleService.cancelSale/deleteSale, purchaseService.deletePurchase, cashService.deleteCashTransaction y serviceService.cancelService. cashService.deleteCashTransaction no escribe auditoría: agregarla. En ventas y servicios conviene cancelar en vez de borrar. Hay que cerrar también la regla (ver SEC-V04).

### SEC-10 · medio · seguridad
- **Dónde:** `firestore.rules:41`
- **Qué:** Desajuste entre roles de UI y reglas/servidor: la UI otorga permisos por nombre de rol de la colección appRoles (normalizando acentos/mayúsculas), y el código define 12 roles (Administrador, Supervisor, Recepcionista, Cajero, Admin...), pero firestore.rules y server-auth.ts solo reconocen Superadministrador, Asesor y Técnico/Tecnico. Un usuario con rol 'Cajero' o 'Recepcionista' ve botones de crear venta/servicio y recibe permission-denied al guardar; un 'Administrador' no pasa requireActionAuth 'staff'. No hay forma de que la regla y la UI coincidan.
- **Arreglo propuesto:** Restringir la asignación de roles en usuarios/[id] a los tres roles que las reglas entienden (o mapear cada appRole a una clase de reglas con un campo roleClass en users), y borrar los roles fantasma de types/AppRoleName y de placeholderAppRoles. Mantener un único catálogo compartido entre rules, server-auth.ts y permissions.ts.
- **Nota del verificador:** Si se agrega roleClass a users, hay que sumarlo a los campos inmutables del auto-update (firestore.rules:67-78); si no, cada usuario podría auto-promoverse. Borrar placeholderAppRoles y AppRoleName como código muerto. Tras el pivote, lo más simple es limitar el editor de roles a los 3 nombres que entienden las reglas.

### SEC-11 · medio · seguridad
- **Dónde:** `firestore.rules:63`
- **Qué:** Cualquier usuario activo (incluido Técnico) puede leer TODOS los documentos de users, que contienen monthlySalary, commissionRate y signatureDataUrl de cada empleado (las propias reglas de update de users lo asumen: monthlySalary/commissionRate son campos protegidos). Además useAuth guarda el doc completo del usuario en localStorage.
- **Arreglo propuesto:** Dividir: users/{uid} legible solo por el propio usuario y staff; para datos que otros necesitan (nombre, rol) usar un doc público reducido (users_public o un campo denormalizado) sin salario/firma. Dejar en localStorage solo los campos de UI (id, name, role).
- **Nota del verificador:** Va en la dirección correcta: las reglas no filtran por campo, así que hay que separar en dos colecciones. El alcance es grande: migrar todos los lectores de users en el cliente (onUsersUpdatePromise en servicios/[id], getUser de denormalizeService, use-admin-data y los selectores de asesor y técnico). La firma del asesor la lee getPublicServiceData con Admin SDK (s/actions.ts:68-70), así que puede quedar en la parte privada.

### SEC-V02 · medio · dinero
- **Dónde:** `src/lib/server/facturapi.ts:59`
- **Qué:** mapPaymentFormToSat timbra los pagos 'Crédito' (fiado, cuenta por cobrar) como forma 04, tarjeta de crédito, con método PUE. Con pagos mixtos usa solo el primer pago.
- **Arreglo propuesto:** Mapear Crédito a PPD con forma '99', o no permitir facturar hasta que se pague. Con pagos mixtos, usar la forma del pago de mayor monto.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### SEC-V03 · medio · seguridad
- **Dónde:** `firestore.rules:122`
- **Qué:** La regla de serviceRecords para Técnico solo prohíbe que el estado NUEVO sea Entregado o Cancelado; no impide sacar un servicio de esos estados. Un Técnico puede reabrir un servicio entregado y cobrado: el ingreso desaparece de los reportes y, si después se vuelve a entregar, se descuenta stock otra vez y se duplican las entradas de caja.
- **Arreglo propuesto:** Para Técnico, negar el update cuando resource.data.status está en ['Entregado','Cancelado'], y agregar deliveryDateTime, serviceDate, publicId y serviceAdvisorId a la lista de campos inmutables. Probar en el emulador.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### SEC-V04 · medio · seguridad
- **Dónde:** `firestore.rules:271`
- **Qué:** Caja y finanzas sin protección de borrado: cualquier Asesor puede borrar o reescribir cortes de caja cerrados, movimientos de caja, saldos mensuales, compras y cuentas por pagar. La app trata el corte como inmutable, pero las reglas no, y el propio comentario de las reglas dice lo contrario.
- **Arreglo propuesto:** Separar create, update y delete en esas colecciones: delete solo para Superadministrador, y dailyCuts sin update una vez creado (o solo Superadmin). Probar con el emulador antes de desplegar.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### SEC-05 · bajo · bug
- **Dónde:** `src/components/layout/NotificationBell.tsx:123`
- **Qué:** La campana de notificaciones del sidebar nunca puede mostrar nada útil: filtra status in ['cancelled','reschedule-requested'] y updatedAt >= Timestamp, pero 'appointments' guarda status en español ('Pendiente','Confirmada','Cancelada'...) y updatedAt como string ISO (agenda.service). Además escucha 'spaAppointments', colección sin regla en firestore.rules (deny por defecto) que hace fallar el segundo listener con permission-denied sin callback de error. Textos heredados de otra app (patientName, 'Paciente', 'canceló su cita').
- **Arreglo propuesto:** Eliminar NotificationBell (y su montaje en app-sidebar.tsx:243) o reescribirla sobre appointments/serviceRecords con los estados reales ('Cancelada') y comparación de updatedAt como ISO string; quitar spaAppointments, patientName y 'Paciente'; añadir callback de error en onSnapshot. Si se elimina, borrar también los índices appointments y spaAppointments.
- **Nota del verificador:** Eliminarla es lo más simple tras el pivote; la otra opción es reescribirla con 'Cancelada' y comparar updatedAt como string ISO. La edición paralela de 02:41 deja el bug vivo. Si se elimina, el índice appointments(status, updatedAt) queda sin consulta.

### SEC-12 · bajo · codigo-muerto
- **Dónde:** `src/app/api/contracts/lease/route.ts:57`
- **Qué:** El endpoint POST /api/contracts/lease (contrato de arrendamiento de flotilla en PDF) no tiene ningún llamador en el repo, es 100% flotilla, tiene 'Aguascalientes, Aguascalientes' hardcodeado como place por defecto y devuelve al cliente String(err.message) en el cuerpo del 500. @react-pdf/renderer solo se importa aquí y en LeasePdf.tsx.
- **Arreglo propuesto:** Borrar src/app/api/contracts/lease/, src/lib/contracts/ completo y la dependencia @react-pdf/renderer del package.json al retirar la flotilla.
- **Nota del verificador:** Correcto. Hay que borrar todo src/lib/contracts (también types.ts y format.ts) y la dependencia @react-pdf/renderer.

### SEC-13 · bajo · codigo-muerto
- **Dónde:** `src/lib/services/inventory.service.ts:427`
- **Qué:** saveFixedExpense, deleteFixedExpense y onFixedExpensesUpdate están muertos (ningún importador) y apuntan a colecciones inexistentes en reglas: escriben en 'monthlyFixedExpenses', que no tiene match en firestore.rules (deny por defecto), mientras la UI usa 'fixedMonthlyExpenses'. Si alguien los reutilizara fallarían con permission-denied y fragmentan la fuente de verdad.
- **Arreglo propuesto:** Eliminar las tres funciones y sus entradas en el export de inventoryService; mover el acceso de gastos-fijos-tab.tsx y use-admin-data.ts a un servicio único (admin/finance service) sobre 'fixedMonthlyExpenses'.
- **Nota del verificador:** Correcto: borrarlas y concentrar en un solo servicio el acceso de gastos-fijos-tab y use-admin-data. Corregir el nombre de la colección, como hizo la sesión paralela, no las saca de código muerto.

### SEC-14 · bajo · codigo-muerto
- **Dónde:** `firestore.rules:145`
- **Qué:** Reglas de colecciones que el código no usa: 'inventory' (cero referencias; el app usa inventoryItems), 'workAreas' (solo funciones onAreasUpdate/saveArea/deleteArea de personnel.service sin importadores), 'masterCatalogData' (solo funciones onMasterVehicleDataUpdate/createMasterMake/renameMasterMake/deleteMasterMake de inventory.service sin importadores) y 'fixedExpenses' (solo la lee el cron, ver SEC-04). Superficie de ataque y mantenimiento innecesaria.
- **Arreglo propuesto:** Quitar los match de inventory, workAreas y masterCatalogData (y fixedExpenses tras SEC-04), borrar las funciones muertas de ambos servicios (incluidas createNewMake/deleteMake/onVehicleDataUpdate/onVehicleMakeDataUpdate/onVehicleGroupsUpdate si siguen sin importadores) y MASTER_CATALOG_COLLECTION.
- **Nota del verificador:** Correcto. Quitar una regla no borra datos: medir si esas colecciones tienen documentos en prod antes de decidir. No verifiqué createNewMake, deleteMake, onVehicleDataUpdate, onVehicleMakeDataUpdate ni onVehicleGroupsUpdate: hacer grep de cada uno antes de borrarlo.

### SEC-15 · bajo · rendimiento
- **Dónde:** `firestore.indexes.json:19`
- **Qué:** Índices declarados sin consulta que los use: cashDrawerTransactions(type, date) no coincide con ninguna query (todas las lecturas de caja usan solo orderBy('date') o where relatedId); appointments y spaAppointments (status, updatedAt) solo los consumía NotificationBell (rota, ver SEC-05); y manualDebts, dailyRentalCharges, rentalPayments y drivers (isArchived, assignedVehicleId) son de flotilla, que se elimina. Cada índice compuesto encarece escrituras y almacenamiento.
- **Arreglo propuesto:** Eliminar de firestore.indexes.json: cashDrawerTransactions(type,date), appointments(status,updatedAt), spaAppointments, manualDebts, dailyRentalCharges, rentalPayments y drivers(isArchived,assignedVehicleId). Conservar serviceRecords(status,serviceDate) y (vehicleId,serviceDate), que sí sirven a onActiveServicesUpdate/onServicesForVehicleUpdate y al index-merge de getQuotesForVehicle.
- **Nota del verificador (el arreglo propuesto NO basta):** Falta el orden: el índice de drivers no se puede quitar mientras exista generateDailyRentalCharges (el cron fallaría con FAILED_PRECONDITION), ni appointments(status, updatedAt) mientras viva la campana. Además, quitar entradas del JSON no borra los índices desplegados: el deploy pregunta o necesita --force. Conviene verificar con firestore:indexes contra el proyecto, que aquí no se pudo correr.

### SEC-16 · bajo · codigo-muerto
- **Dónde:** `src/lib/server-auth.ts:62`
- **Qué:** La rama de autorización por x-api-key de servicio interno (opts.apiKey, AuthedActor.isService, timingSafeEqualStr) existía para el bot de WhatsApp retirado: ningún llamador pasa apiKey y nada lee isService/uid 'service'.
- **Arreglo propuesto:** Quitar el parámetro apiKey, el tipo isService y timingSafeEqualStr de server-auth.ts, dejando solo el flujo Bearer ID token.
- **Nota del verificador:** Correcto. Si además se borra la ruta de lease (SEC-12), authGuard queda con un solo llamador.

### SEC-17 · bajo · codigo-muerto
- **Dónde:** `src/lib/services/billing.service.ts:17`
- **Qué:** billingService.findTicket (búsqueda de ticket por folio+total desde el cliente) no tiene consumidores: la búsqueda real vive en la server action findTicketAction. Sigue exportado por el barrel services/index.ts.
- **Arreglo propuesto:** Eliminar billing.service.ts y su línea en services/index.ts; actualizar el comentario obsoleto de invoices-list-tab.tsx.
- **Nota del verificador:** Ya aplicado en el árbol. Falta actualizar el comentario de invoices-list-tab.tsx:4.

### SEC-18 · bajo · fuga
- **Dónde:** `src/app/(app)/facturacion/actions.ts:30`
- **Qué:** saveBillingConfigAction guarda en texto plano en settings/billing el usuario y la CONTRASEÑA de Facturapi (facturapiUser/facturapiPass), pero ningún código los usa: el SDK de Facturapi se instancia solo con liveSecretKey/testSecretKey. Se almacena y se pide al superadmin un secreto sin función. Además testSecretKey, que getFacturapiClient lee como respaldo, no se puede configurar desde la UI.
- **Arreglo propuesto:** Quitar facturapiUser/facturapiPass del formulario, de getBillingConfigAction y de saveBillingConfigAction; borrar esos campos del doc existente. Agregar un campo explícito para la llave de pruebas o eliminar testSecretKey del fallback.
- **Nota del verificador:** Correcto. Borrar esos campos del doc existente requiere un script con dry-run (Admin SDK, autor 'claudio'). Quitar testSecretKey del respaldo cierra también una variante de SEC-01.

### SEC-19 · bajo · patron
- **Dónde:** `src/lib/services/admin.service.ts:124`
- **Qué:** Violaciones del patrón del proyecto: import() dinámico de firebase/firestore dentro de saveUser (regla: imports estáticos siempre), y accesos directos a Firestore desde componentes (collection()/doc()/addDoc/deleteDoc en gastos-fijos-tab.tsx, deleteDoc en detalles-reporte-content.tsx) en lugar de la capa de servicios.
- **Arreglo propuesto:** Importar setDoc estáticamente en admin.service.ts y crear financeService con onFixedExpensesUpdate/saveFixedExpense/deleteFixedExpense sobre 'fixedMonthlyExpenses' que consuman gastos-fijos-tab y use-admin-data.
- **Nota del verificador:** La parte del import dinámico ya está aplicada en el árbol. Falta mover los accesos de los componentes a la capa de servicios.

### SEC-20 · bajo · bug
- **Dónde:** `src/app/(app)/administracion/hooks/use-admin-data.ts:93`
- **Qué:** isLoading = loadCount < 8 pero done() se invoca en CADA emisión de snapshot de cada listener, no una vez por listener: si una colección emite dos veces (cache y servidor, o un cambio en vivo) antes de que otra termine su primera carga, loadCount llega a 8 antes de tiempo y la UI muestra totales parciales como si fueran finales. Y ningún onSnapshot tiene callback de error: si uno falla por permisos, isLoading no se resuelve nunca o queda con listas vacías sin aviso.
- **Arreglo propuesto:** Rastrear un Set de listeners ya cargados (marcar cada uno una sola vez) y pasar un callback de error que lo marque como cargado y muestre un aviso.
- **Nota del verificador:** Ya aplicado en el árbol: corrige tanto la carga prematura como la que nunca termina. Queda sin aviso visible para el usuario (solo console.warn), y los totales se pintan con la colección que falló en cero.

### SEC-23 · bajo · codigo-muerto
- **Dónde:** `firebase.json:29`
- **Qué:** El bloque hosting es legacy muerto: su rewrite apunta a la function 'nextServer' (us-central1, codebase backend) que no existe (functions/src/index.ts solo exporta crons y callable de dashboard) y sirve el directorio 'public' del Next. Un firebase deploy sin --only publicaría una página rota/estáticos sueltos y falla el rewrite.
- **Arreglo propuesto:** Eliminar el bloque hosting de firebase.json; el front lo sirve únicamente App Hosting (apphosting.yaml).
- **Nota del verificador:** Ya aplicado en el árbol, sin commit.


## SHARED — Compartido: tipos, hooks, utilidades, dependencias (36)

### SHARED-01 · alto · ux
- **Dónde:** `src/app/(app)/AppClientLayout.tsx:52`
- **Qué:** El <Toaster /> solo se monta dentro del layout autenticado (app). Las páginas públicas (/s/[id], /facturar) y /login llaman toast() pero nunca se renderiza ningún toast: el cliente no ve errores de timbrado, firma, cita ni de login.
- **Arreglo propuesto:** Montar <Toaster /> una sola vez en src/app/layout.tsx (root) y quitarlo de AppClientLayout, o añadirlo a los layouts (public) y login.
- **Nota del verificador:** Correcto si se monta en src/app/layout.tsx (como client component se puede renderizar desde el layout servidor) Y se quita de AppClientLayout. Con los dos montados, cada toast sale dos veces, porque ambos se suscriben a memoryState.

### SHARED-V05 · alto · seguridad
- **Dónde:** `src/lib/services/admin.service.ts:60`
- **Qué:** El salario mensual, la comisión y la firma de todo el personal llegan al navegador de cualquier usuario activo, técnicos incluidos. Las reglas permiten a cualquier activo leer toda la colección users, y ServicesProvider la descarga completa en cada visita a /servicios, ruta que no tiene gate de página. Este es el mecanismo real detrás del escenario de nómina de SHARED-10. Toca firestore.rules, que es de otra área.
- **Arreglo propuesto:** Mover salario y comisión a una subcolección o colección privada legible solo por superadmin y por el propio usuario, o dejar users legible por otros solo con campos públicos. ServicesProvider debería pedir solo la lista mínima de técnicos y asesores (id, nombre, rol).
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### SHARED-02 · medio · seguridad
- **Dónde:** `src/lib/permissions.ts:41`
- **Qué:** Más de la mitad del catálogo de permisos se puede asignar en la UI de roles pero NINGÚN código los evalúa (ni UI ni submit). Ejemplos: services:view_profits, pos:delete_sale, agenda:view/manage, vehicles:view (solo nav), purchases:create/delete, suppliers:*, finances:manage_manual_entries, finances:delete_entries, admin:view_audit, reports:*, inventory:create/edit/delete/manage_categories. Además páginas sin RequirePermission (dashboard, servicios/*, vehiculos/*, listadeprecios, flotilla/*) son accesibles por URL a cualquier rol autenticado aunque el menú las oculte.
- **Arreglo propuesto:** Definir qué permisos sobreviven al pivote; gatear en UI y en el handler (RequirePermission en dashboard/servicios/vehiculos/listadeprecios; usePermissions().has('services:view_profits') para ocultar ganancia) y borrar del catálogo los permisos sin uso (reports:*, admin:view_audit, etc.).
- **Nota del verificador:** Ojo al gatear /dashboard: es el destino por defecto del login (login/page.tsx:15-20) y el botón de RequirePermission lleva a /dashboard, así que un rol sin services:view entraría en bucle. Primero hay que definir una página de inicio por rol y resolver el estado de carga de roles (SHARED-V03). Si no, cada RequirePermission nuevo muestra 'Acceso restringido' unos instantes.

### SHARED-04 · medio · bug
- **Dónde:** `src/lib/utils.ts:73`
- **Qué:** capitalizeWords usa `\b\w`: \w no cubre letras acentuadas ni ñ, así que \b se dispara después de cada acento y capitaliza la letra siguiente a mitad de palabra ('maría'→'MaríA', 'pérez'→'PéRez', 'peña'→'PeñA'). Se aplica en onChange de nombres de cliente, color, tipo de servicio, asesor y razón social.
- **Arreglo propuesto:** Usar regex Unicode: str.toLowerCase().replace(/(^\|[\s\-'])(\p{L})/gu, (_, p, c) => p + c.toUpperCase()).
- **Nota del verificador (el arreglo propuesto NO basta):** La regex propuesta solo capitaliza después de espacio, guion o apóstrofo. Medido: 'automotriz xyz s.a. de c.v.'→'Automotriz Xyz S.a. De C.v.' (hoy sale 'S.A. De C.V.') y '(peña)' queda sin capitalizar: rompe razones sociales. Alternativa medida: `str.toLowerCase().replace(/(?<![\p{L}\p{N}])\p{L}/gu, c => c.toUpperCase())` da 'José Pérez', 'S.A. De C.V.', '(Peña)' y "O'Higgins". Conviene aplicarla en blur o submit, no en cada tecla, y no a nombres de servicio (convierte 'ABS' en 'Abs').

### SHARED-05 · medio · codigo-muerto
- **Dónde:** `src/components/layout/NotificationBell.tsx:120`
- **Qué:** La campana de notificaciones nunca puede mostrar nada: escucha 'appointments' y 'spaAppointments' (colección de otro proyecto) con status 'cancelled'/'reschedule-requested' y campo patientName; las citas de Ranoro usan status 'Cancelada'/'Pendiente' y ownerName, y nadie escribe esos estados. Además onSnapshot sin callback de error (permission-denied o falta de índice compuesto status+updatedAt queda sin manejo), reproduce 3 beeps y mantiene 2 listeners por sesión.
- **Arreglo propuesto:** Reescribir sobre las citas reales (appointments con status 'Cancelada' y updatedAt consistente) con callback de error y cleanup, o eliminar el componente y su entrada en app-sidebar.tsx:243.
- **Nota del verificador (el arreglo propuesto NO basta):** Reescribirlo sobre 'appointments' con 'Cancelada' tampoco avisaría de lo que hace el cliente: la cancelación pública queda en serviceRecords (appointmentStatus 'Cancelada', updatedAt serverTimestamp), y appointments solo lo escribe staff (firestore.rules:319-322). Hay que escuchar serviceRecords por appointmentStatus+updatedAt (índice nuevo), o que la server action escriba una notificación. Si no, eliminar el componente y su uso en app-sidebar.tsx:242.

### SHARED-32 · medio · codigo-muerto
- **Dónde:** `src/components/shared/ServiceSheetContent.tsx:22`
- **Qué:** Imports sin uso en el archivo más grande de components: Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter, Separator, UploadCloud y X. Además `branding` se lee de localStorage 'workshopTicketInfo' (clave que escribe solo el panel admin), por lo que un cliente en /s/[id] siempre usa los defaults (dirección/teléfono/Google Maps de Aguascalientes).
- **Arreglo propuesto:** Borrar imports muertos; obtener branding de workshopConfig (pública) vía servicio y no de localStorage.
- **Nota del verificador:** workshopConfig (lectura pública, firestore.rules:287-289) ya guarda name, phone, addressLine1 y logoUrl (config-taller-content.tsx:84-103), pero nadie más lo lee: usar ese documento. El resto de la configuración del ticket está en SHARED-V04.

### SHARED-V01 · medio · bug
- **Dónde:** `src/components/shared/ServiceSheetContent.tsx:703`
- **Qué:** En /s/[id], 'Cancelar Cita' no usa el handler de la página: ServiceSheetContent recibe onCancelAppointment pero le pasa a StatusCard su propio handler interno. Ese handler solo muestra un toast y no recarga. La cita se cancela en el servidor, pero la pantalla sigue en 'Agendado' y, sin Toaster (SHARED-01), el cliente no ve ningún aviso. Si reintenta, la acción falla (s/actions.ts:182-185) también en silencio.
- **Arreglo propuesto:** Pasar `onCancelAppointment={onCancelAppointment}` a StatusCard y borrar el handler interno y el import de cancelAppointmentAction (:51).
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### SHARED-V02 · medio · bug
- **Dónde:** `src/hooks/useAuth.ts:90`
- **Qué:** Con las reglas actuales, useAuth nunca expulsa a un usuario archivado o sin perfil: el getDoc de users/{uid} se rechaza antes de llegar a esas ramas. El catch solo escribe en consola: no cierra la sesión de Firebase Auth ni manda a /acceso-denegado, y el fallback por email también se rechaza. Si hay un perfil del mismo día en localStorage, el usuario ve la app 'logueada' con todo vacío; si no, rebota a /login sin explicación. Contradice el 'expulsa si el usuario está archivado' del AGENTS.md.
- **Arreglo propuesto:** En el catch, tratar permission-denied como perfil inválido: handleLogout() y luego /acceso-denegado. Quitar el fallback por email o resolverlo en el servidor.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### SHARED-V03 · medio · bug
- **Dónde:** `src/lib/contexts/roles-context.tsx:26`
- **Qué:** RolesProvider no tiene estado de carga ni se recupera de errores. Los roles arrancan en [] y RequirePermission solo espera a la auth, así que un usuario que no es superadmin ve 'Acceso restringido' hasta que llega el snapshot de appRoles. Y si ese listener falla una vez (Firestore lo cancela tras un error, por ejemplo un permission-denied pasajero al renovar el token), los roles quedan vacíos toda la sesión: menú vacío y páginas bloqueadas hasta recargar.
- **Arreglo propuesto:** Exponer isLoading en RolesContext (true hasta el primer snapshot) y mostrar un loader en RequirePermission mientras tanto. Ante un error, volver a suscribirse con reintentos espaciados.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### SHARED-V04 · medio · dato-incorrecto
- **Dónde:** `src/lib/constants/app.ts:40`
- **Qué:** La configuración del ticket y del taller que ven los clientes y los demás equipos sale de un localStorage que solo existe en el navegador del admin. Cualquier otro equipo (caja, otro asesor) y todos los clientes usan los valores fijos de Aguascalientes. Tras la mudanza a Durango, los tickets impresos y la hoja pública saldrán con la dirección y el teléfono viejos aunque el admin los actualice. Se traslapa con SHARED-32, que solo cubría la hoja pública.
- **Arreglo propuesto:** Guardar la configuración del ticket en Firestore (workshopConfig, que es de lectura pública) y leerla desde un servicio en el ticket, el POS y /s/[id]. Actualizar los valores por defecto a Durango.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### SHARED-07 · bajo · codigo-muerto
- **Dónde:** `src/lib/contracts/LeasePdf.tsx:33`
- **Qué:** Cadena huérfana de contrato de arrendamiento (flotilla): src/lib/contracts/{LeasePdf.tsx,lease-text-es.ts,format.ts,types.ts} y el endpoint POST /api/contracts/lease no tienen ningún llamador (ni fetch a '/api/contracts', ni página /contratos). Arrastra la dependencia @react-pdf/renderer y datos fijos de Aguascalientes/otra razón social.
- **Arreglo propuesto:** Eliminar src/lib/contracts/**, src/app/api/contracts/lease/route.ts y la dependencia @react-pdf/renderer al borrar flotilla.
- **Nota del verificador:** Antes de borrar el endpoint, revisar en los logs de App Hosting que nadie lo llame.

### SHARED-08 · bajo · rendimiento
- **Dónde:** `src/components/shared/InventorySearchDialog.tsx:61`
- **Qué:** El diálogo abre un onSnapshot sobre TODA la colección inventoryItems cada vez que se abre (3 llamadores) y accede a Firestore directo desde el componente (viola la capa de servicios). Filtra/ordena en cliente, deja console.log en producción y las props `inventoryItems` e `includeServices` no las usa/pasa ningún llamador.
- **Arreglo propuesto:** Mover la consulta a inventory.service (cache compartida/ query paginado por prefijo) o recibir los items del contexto de la página; eliminar console.log y props muertas.
- **Nota del verificador:** Lo más simple es usar los inventoryItems que los llamadores ya tienen, quitar el listener y conservar la normalización de toInventoryItem (stock→quantity, costPrice→unitPrice). Visto de paso y sin verificar el efecto: hoy los diálogos de compra también muestran servicios (includeServices=true por defecto).

### SHARED-09 · bajo · dinero
- **Dónde:** `src/components/shared/ServiceSheetContent.tsx:769`
- **Qué:** El IVA 16% está hardcodeado en 5 sitios en vez de usar IVA_RATE de money.ts, y ninguno redondea a 2 decimales: sale.service persiste subTotal/tax con decimales flotantes en Firestore y la hoja pública calcula subtotal distinto al ticket/CFDI por redondeo.
- **Arreglo propuesto:** Agregar en money.ts splitIva(total) con round2 (subtotal = round(total/1.16), tax = total - subtotal) y usarlo en servicio, venta, ticket, hoja pública y facturapi.
- **Nota del verificador:** Sirve para que todo sea consistente, pero no hará que el CFDI cuadre al centavo: facturapi.ts:151-165 manda cada concepto con tax_included y Facturapi desglosa por partida, así que su subtotal puede diferir 1 centavo de round(total/1.16) por diseño.

### SHARED-10 · bajo · seguridad
- **Dónde:** `src/hooks/useAuth.ts:112`
- **Qué:** El documento completo del usuario (monthlySalary, commissionRate, phone, signatureDataUrl en base64) se persiste en localStorage en claro, y al menos 10 sitios leen de ahí el autor (id/nombre) que luego escriben en cortes de caja, compras, servicios y rental.service. Un usuario (o XSS) puede editar localStorage y falsificar userName/userId de auditoría; además duplica useAuthContext que ya existe.
- **Arreglo propuesto:** Usar useAuthContext() en los componentes y pasar el actor a los servicios; cachear en localStorage solo {id, role} (o nada); el autor sensible debe resolverse con el uid de Auth/Admin SDK.
- **Nota del verificador:** useAuthContext() funciona, porque todo (app) se renderiza solo cuando hay currentUser. Pero para que el autor no se pueda falsificar hace falta además la regla `request.resource.data.userId == request.auth.uid` o una server action; sin eso el fix solo reduce la PII guardada en el navegador.

### SHARED-11 · bajo · codigo-muerto
- **Dónde:** `src/lib/constants/app.ts:62`
- **Qué:** placeholderAppRoles y defaultSuperAdmin ya no tienen importadores (opciones/page.tsx fue refactorizada). Además definen roles 'Recepcionista' y 'Cajero' que firestore.rules no reconoce (solo Superadministrador, Asesor, Técnico), señal falsa de qué roles funcionan.
- **Arreglo propuesto:** Borrar ambos exports; si se quieren roles semilla, alinearlos con las reglas.
- **Nota del verificador:** El problema de fondo está en otra parte: la pantalla de roles deja crear cualquier rol, pero las reglas y server-auth solo aceptan esos 4 nombres, así que un rol nuevo no puede escribir nada.

### SHARED-12 · bajo · codigo-muerto
- **Dónde:** `src/lib/utils.ts:32`
- **Qué:** Exports de utils.ts sin ningún importador: calculateDriverDebt (flotilla; además hace driver.assignedVehicleId antes de verificar `!driver`), capitalizeSentences, getMonthName (bug latente: setMonth sobre hoy desborda en día 29-31), CURRENCY_FORMATTER (duplica formatMXN), getToday y el re-export IVA_RATE.
- **Arreglo propuesto:** Eliminar los 5 exports y los imports de tipos Driver/RentalPayment/ManualDebtEntry/Vehicle y date-fns que arrastran.
- **Nota del verificador:** También está muerto el re-export de `toNumber` (utils.ts:8, 0 importadores). Hay que quitar a la vez los imports que solo usan esas funciones: los tipos Driver, RentalPayment, Vehicle y ManualDebtEntry; parseISO, isAfter, startOfDay y differenceInCalendarDays; formatFns y es.

### SHARED-13 · bajo · redundancia
- **Dónde:** `src/lib/money-helpers.ts:4`
- **Qué:** Import sin uso de inventoryService: money-helpers (puro, importado también por sale.service y service.service) arrastra inventory.service.ts completo y crea dependencia circular potencial services↔money-helpers.
- **Arreglo propuesto:** Borrar el import.
- **Nota del verificador:** Correcto: borrar el import.

### SHARED-14 · bajo · tipos
- **Dónde:** `src/types/index.ts:501`
- **Qué:** Tipos exportados sin ningún uso: EngineData, FinancialSummary, Infraction, WorkshopAppointment (copia legacy de agenda con timeSlot 08:30/13:30); VehicleGroup/GroupItemOption solo los usa el CRUD legacy de vehicleGroups en inventory.service.ts:497-505. Más tipos de flotilla (Driver, RentalPayment, DailyRentalCharge, ManualDebtEntry, VehicleExpense, Fine, FineCheck, Paperwork, campos de Vehicle).
- **Arreglo propuesto:** Borrar los 4 tipos muertos; quitar VehicleGroup si no hay datos vivos; retirar los tipos de flotilla junto con el módulo.
- **Nota del verificador:** Borrar también el CRUD de vehicleGroups en inventory.service.ts (~506-529), que tampoco tiene llamadores.

### SHARED-16 · bajo · tipos
- **Dónde:** `src/types/index.ts:97`
- **Qué:** ServiceRecord.safetyInspection está tipado como SafetyInspection[] ({id,name,value}) pero el dato real es un objeto indexado por clave (luces_*, fugas_*, inspectionNotes, technicianSignature) con campo `notes`, mientras SafetyCheckValue declara `note`. Los consumidores lo fuerzan con `as any` y con `[service.safetyInspection]`.
- **Arreglo propuesto:** Tipar safetyInspection como Record<string, SafetyCheckValue> & {inspectionNotes?, technicianSignature?} y unificar note/notes (o borrar el checklist mecánico en el pivote).
- **Nota del verificador:** Correcto. Con el pivote a hojalatería y pintura conviene decidir si el checklist mecánico sobrevive.

### SHARED-17 · bajo · codigo-muerto
- **Dónde:** `src/components/shared/ServiceSheetContent.tsx:678`
- **Qué:** La pestaña 'Cotización Original' nunca se alimenta: originalQuoteItems no se escribe en ningún lugar del repo (src, functions/src, scripts), solo se lee. Además OriginalQuoteContent suma `item.price` mientras las partidas usan sellingPrice.
- **Arreglo propuesto:** Eliminar la pestaña y OriginalQuoteContent (o escribir el campo al convertir cotización→orden y leer sellingPrice).
- **Nota del verificador:** Eliminar la pestaña y OriginalQuoteContent.

### SHARED-18 · bajo · bug
- **Dónde:** `src/components/ui/badge.tsx:58`
- **Qué:** Badge devuelve null cuando children es falsy, incluido el número 0: los contadores en cero desaparecen en vez de mostrar '0'.
- **Arreglo propuesto:** Cambiar a `if (children === null \|\| children === undefined \|\| children === false \|\| children === '') return null`.
- **Nota del verificador:** Correcto.

### SHARED-19 · bajo · codigo-muerto
- **Dónde:** `src/components/ui/date-picker-with-range.tsx:31`
- **Qué:** El estado `month` (y su useEffect y setMonth en selectRange) nunca se pasa al <Calendar>: los presets 'Mes pasado', 'Este mes', etc. no navegan el calendario, que se queda en el mes actual.
- **Arreglo propuesto:** Pasar activeStartDate={month} y onActiveStartDateChange={({activeStartDate}) => activeStartDate && setMonth(activeStartDate)}, o borrar el estado.
- **Nota del verificador:** Mejor borrar el estado. Si se controla con activeStartDate, hay que manejar onActiveStartDateChange o se rompe la navegación manual.

### SHARED-20 · bajo · ux
- **Dónde:** `src/components/layout/app-sidebar.tsx:120`
- **Qué:** El resaltado de ítem activo compara pathname con rutas que contienen '?tab=': nunca coinciden, así que Punto de Venta (todas sus entradas), Administración y Opciones/Mantenimiento no se marcan; en cambio '/servicios' hace startsWith y queda activo en /servicios/cotizaciones e /historial a la vez.
- **Arreglo propuesto:** Normalizar path sin query, comparar query tab con useSearchParams y usar coincidencia exacta para rutas hermanas.
- **Nota del verificador:** Correcto.

### SHARED-21 · bajo · redundancia
- **Dónde:** `src/components/layout/app-sidebar.tsx:185`
- **Qué:** El sidebar recalcula permisos a mano con comparación exacta de rol, duplicando usePermissions (que ya normaliza acentos/mayúsculas): un rol 'Tecnico' sin tilde ve el menú vacío aunque el resto de la app sí lo reconozca. También handleLogout hace onLogout() + router.push('/login') mientras el layout redirige a /login?next=<ruta>.
- **Arreglo propuesto:** Usar usePermissions() en AppTopNavInner y eliminar el useMemo duplicado; dejar que el layout haga la redirección.
- **Nota del verificador:** AppTopNav vive dentro de AuthProvider y RolesProvider (AppClientLayout.tsx:45-48), así que usePermissions() funciona ahí.

### SHARED-22 · bajo · fuga
- **Dónde:** `src/hooks/useAuth.ts:88`
- **Qué:** El listener de users/{uid} se registra tras `await getDoc/getDocs` sin bandera cancelled: si el efecto se limpia (o llega otro evento de auth) durante el await, onSnapshot se crea igual y sobrescribe unsubscribeDocRef, dejando un listener huérfano. Incumple la regla del proyecto de efectos async con `cancelled`.
- **Arreglo propuesto:** Variable local `cancelled` por ejecución del callback; tras cada await hacer `if (cancelled) return;` y marcar cancelled=true en cleanup.
- **Nota del verificador (el arreglo propuesto NO basta):** Un flag de desmontaje no alcanza: con dos eventos de auth seguidos, la primera invocación reanuda después de su await y pisa el ref. Hace falta además un contador de generación (`const gen = ++genRef.current` y `if (unmounted \|\| gen !== genRef.current) return` tras cada await).

### SHARED-23 · bajo · ux
- **Dónde:** `src/components/shared/AppointmentScheduler.tsx:42`
- **Qué:** `today = new Date()` incluye la hora actual, así que `date < today` deshabilita también el día de hoy (los tiles son a las 00:00). NewCalendar no recibe `locale`, por lo que react-calendar usa el idioma del navegador (inglés en equipos en inglés) en una pantalla pública en español. Horarios hardcodeados 8:30/13:30 y sábado 8:30; prop-spread hack `{...({} as any)}`.
- **Arreglo propuesto:** startOfDay(new Date()) y locale='es-MX'; mover horarios a workshopConfig (se reemplazan con el pivote a Durango).
- **Nota del verificador:** Confirmar con el dueño si quiere permitir citas el mismo día (puede ser a propósito). Si se permite, ocultar los horarios ya pasados.

### SHARED-24 · bajo · codigo-muerto
- **Dónde:** `src/components/shared/unified-preview-dialog.tsx:15`
- **Qué:** Props sin uso real: rentalPayment y cashEntry nunca se pasan; service solo lo pasa flotilla/vehiculos/[id]/page.tsx (con un <div className="hidden" /> como contenido y título sin 'ticket') y el componente importa RentalPayment de flotilla.
- **Arreglo propuesto:** Dejar solo `sale` (o un boolean isTicket) y quitar las otras props e imports.
- **Nota del verificador:** Correcto. El uso en flotilla desaparece con el módulo.

### SHARED-25 · bajo · ux
- **Dónde:** `src/components/ui/toast.tsx:56`
- **Qué:** El icono del toast se decide por una prop `icon` que Toaster nunca pasa ni ningún llamador usa, así que todos los toasts (incluidos success y destructive) muestran el icono 'Info'.
- **Arreglo propuesto:** Derivar el icono de `variant` (success→CheckCircle2, destructive→AlertTriangle, default→Info) y quitar la prop icon.
- **Nota del verificador:** Correcto: derivar el ícono de `variant`.

### SHARED-26 · bajo · codigo-muerto
- **Dónde:** `src/app/globals.css:57`
- **Qué:** CSS global con bloques sin uso: animaciones accordion (no hay componente Accordion), --font-headline, variables --chart-* y --sidebar-* + sus colores del tema (no hay sidebar shadcn; Badge conserva clases group-data-sidebar), utilidades animate-scroll, animate-fade-in-up, text-shadow, print-format-letter, print-format-receipt, y dos juegos duplicados de reglas de impresión (@utility printable-content/no-print y @media print abajo, con `visibility` contradictoria). Los @utility react-calendar__* solo se generan si el nombre aparece en el código fuente (solo agenda/page.tsx).
- **Arreglo propuesto:** Dejar un solo bloque de impresión, borrar keyframes/utilidades/variables no referenciadas tras el rediseño del sitio público.
- **Nota del verificador:** Correcto.

### SHARED-27 · bajo · patron
- **Dónde:** `src/components/theme/ThemeProvider.tsx:8`
- **Qué:** El módulo reemplaza console.error globalmente al cargarse (nunca se restaura, oculta ese mensaje en toda la app). next-themes se usa con defaultTheme light/enableSystem=false y sin `attribute="class"` (el CSS usa .dark): no hay ningún toggle, así que todo el tema oscuro (.dark y decenas de dark:) es inalcanzable; useTheme se re-exporta sin importadores.
- **Arreglo propuesto:** Quitar el parche de console.error y, si no habrá modo oscuro, eliminar next-themes, ThemeProvider y el bloque .dark.
- **Nota del verificador:** Correcto.

### SHARED-28 · bajo · bug
- **Dónde:** `src/hooks/useTableManager.ts:121`
- **Qué:** Heurística frágil: cualquier clave de orden que contenga 'at' se trata como fecha ('status', 'category', 'licensePlate', 'rating'…), lo que devuelve comparaciones inconsistentes (parseDate→null). Hoy las listas ordenan por folio/totalCost/serviceDate/deliveryDateTime, así que es latente. Además currentPage no se recorta cuando initialData se reduce (snapshot en vivo), dejando una página vacía.
- **Arreglo propuesto:** Aceptar una lista explícita de claves de fecha (dateSortKeys) y clamp de currentPage a totalPages en un efecto.
- **Nota del verificador:** Correcto.

### SHARED-29 · bajo · patron
- **Dónde:** `src/components/ui/input.tsx:39`
- **Qué:** Input aplica `className` al <div> contenedor y no al <input>; los llamadores que pasan alto/padding/tipografía (h-11, pl-10, text-right…) afectan al wrapper y el control interno conserva su tamaño por la prop `size`.
- **Arreglo propuesto:** Separar className (input) y containerClassName (wrapper), migrando los usos que dependen del comportamiento actual.
- **Nota del verificador:** Antes, migrar los usos que pasan clases de layout (w-*, flex-1, max-w-*) y que hoy dependen de caer en el contenedor.

### SHARED-30 · bajo · redundancia
- **Dónde:** `src/components/shared/PaymentDetailsDialog.tsx:28`
- **Qué:** Helpers de dinero duplicados con distintas semánticas: toNumber local en PaymentDetailsDialog (quita caracteres no numéricos), otro en PaymentSection (parseFloat) y el oficial en money.ts; `currency` Intl local duplica formatMXN/formatCurrency; contracts/format.ts y utils.CURRENCY_FORMATTER son otras dos copias.
- **Arreglo propuesto:** Importar toNumber/formatCurrency de @/lib/money y eliminar las copias.
- **Nota del verificador (el arreglo propuesto NO basta):** Unificar sí, pero no cambiando todo a money.toNumber: devuelve 0 para '1,200.50' o '$1,200', donde PaymentDetailsDialog hoy da el monto. Antes medir en Firestore que totalCost, totalAmount y amount sean numéricos, o dejar en money.ts la versión tolerante.

### SHARED-31 · bajo · rendimiento
- **Dónde:** `src/components/shared/ServiceSheetContent.tsx:486`
- **Qué:** Los íconos de WhatsApp/Google Maps/Facebook/Instagram usan <Icon icon="logos:..."> de @iconify/react, que descarga los datos del ícono desde api.iconify.design en cada visita (dependencia de tercero en la página pública /s/[id], falla offline y filtra visita). next.config.mjs permite imágenes de picsum.photos que ningún código usa.
- **Arreglo propuesto:** Usar SVG locales o lucide/react-icons (o addCollection offline) y quitar el remotePattern de picsum.
- **Nota del verificador:** Lo mínimo: importar de '@iconify/react/offline' y registrar los íconos que se usan, o pasar a lucide. Lo de picsum ya está quitado.

### SHARED-33 · bajo · ux
- **Dónde:** `src/components/shared/documents-tab.tsx:74`
- **Qué:** Los 'contratos' imprimibles son plantillas incompletas: imprimen la leyenda '(Pendiente de insertar cláusulas completas del contrato oficial.)' y fijan 'En la ciudad de Aguascalientes, Ags.'. El de personal (que sobrevive) es un contrato de trabajo sin cláusulas.
- **Arreglo propuesto:** Quitar las plantillas de conductor/propietario con flotilla; completar o retirar el contrato laboral y tomar la ciudad de workshopConfig.
- **Nota del verificador:** Correcto.

### SHARED-34 · bajo · patron
- **Dónde:** `eslint.config.js:80`
- **Qué:** Configuración residual: el override apunta a 'src/functions/**' que no existe; los hooks de React 19 (eslint-plugin-react-hooks v7) solo activan 2 reglas y no-explicit-any está off; existen functions/.eslintrc.json y functions/eslint.config.js simultáneamente y un functions/functions/package-lock.json suelto.
- **Arreglo propuesto:** Borrar el glob muerto, habilitar las reglas recomendadas del plugin v7, dejar una sola config en functions y borrar el lock suelto.
- **Nota del verificador:** De paso, sin verificar (no se permite correr eslint): el override de :72-90 pone sourceType 'script' a eslint.config.js y next.config.mjs, que son ESM en un package "type":"module", así que `npm run lint` debería dar error de parseo.


## FLOT — Mapa de retiro de flotilla (50)

### FLOT-01 · bajo · archivo
- **Dónde:** `src/app/(app)/flotilla/**:1`
- **Qué:** Directorio completo, 19 archivos (3,840 líneas) + 2 .DS_Store. Es una rama cerrada: el único importador externo es dashboard/page.tsx:19 (ver FLOT-02). Archivos: page.tsx(249), conductores/[id]/page.tsx(323), vehiculos/[id]/page.tsx(302), hooks/use-fleet-data.ts(312), components/{driver-statement(322), drivers-balance-table(313), drivers-list(166), expenses-table(309), fleet-kpis(85), vehicles-list(125)}.tsx, components/dialogs/{charge(125), daily-charge(92), edit-driver(121), edit-vehicle(174), expense(106), payment(172), withdrawal(108)}-dialog.tsx, components/receipt/{payment-receipt(210), receipt-modal(226)}.tsx. Todo lo que importan de fuera (ui/*, ConfirmDialog, withSuspense, TabbedPageLayout, WhatsAppSendModal, html2canvas) lo usan también otros módulos: no se borra nada compartido. Nota: receipt-modal.tsx:18 importa WhatsAppSendModal, que se queda porque lo usa ticket/TicketPreviewModal.tsx:34. use-fleet-data.ts:149 contiene `vehicles.filter((v) => v.isFleetVehicle)`; no hay ningún otro consumidor de isFleetVehicle fuera de vehiculos/ (FLOT-12).
- **Arreglo propuesto:** borrar archivo (rm -r del directorio) SOLO después de FLOT-02; tsc verde antes y después
- **Nota del verificador:** El rm -r va después de FLOT-02 y en el mismo paso que FLOT-V01 y FLOT-V03. Después del borrado, tsc queda en rojo con TS2307 por `.next/types/app/(app)/flotilla/*` y `.next/types/validator.ts` (tsconfig los incluye) hasta correr `npx next typegen` o borrar `.next/types` (FLOT-V06). Hay que coordinar con la sesión que sigue arreglando la flotilla.

### FLOT-02 · alto · bloque
- **Dónde:** `src/app/(app)/dashboard/page.tsx:19`
- **Qué:** Único importador externo de flotilla/: `import { PaymentDialog, type PaymentFormValues } from '../flotilla/components/dialogs/payment-dialog';`. Quitar: L7 tipos Driver, Vehicle, PaymentMethod; L8 icono Truck (solo L178); L12 personnelService y rentalService; L19 import; L48 `drivers`; L49 `vehicles`; L54 `isTransactionDialogOpen`; L64 `personnelService.onDriversUpdate(setDrivers)`; L121-133 `handleSaveTransaction`; L177-180 botón 'Pago Flotilla'; L301-306 `<PaymentDialog .../>` (el fragmento <> L149/L307 queda sobrando). ACOPLE OCULTO: L65-68 `inventoryService.onVehiclesUpdate((vehicles)=>{ setVehicles(vehicles); setIsLoading(false); })` es la ÚNICA llamada que pone isLoading=false. Al quitar `vehicles` hay que mover `setIsLoading(false)` a otro callback (p. ej. onDashboardStatsUpdate L62) o el dashboard queda en skeleton para siempre; tsc no lo detecta. Los KPIs de ingresos (L79-105) solo suman ventas y servicios: no incluyen flotilla.
- **Arreglo propuesto:** quitar bloque; reubicar setIsLoading(false); primer paso del orden
- **Nota del verificador:** Si se mueve a onDashboardStatsUpdate: su callback de error (dashboard.service.ts:27-29) no llama al callback, así que un permission-denied deja el skeleton para siempre. Conviene liberar también en error, o usar un set de fuentes cargadas como use-admin-data.ts:91-100. De paso se elimina el listener sobre toda la colección vehicles.

### FLOT-03 · bajo · archivo
- **Dónde:** `src/lib/services/rental.service.ts:1`
- **Qué:** 394 líneas. Exporta rentalService (onDailyChargesUpdate, saveDailyCharge, deleteDailyCharge, onRentalPaymentsUpdate, addRentalPayment, deleteRentalPayment, onOwnerWithdrawalsUpdate, addOwnerWithdrawal, onVehicleExpensesUpdate, addVehicleExpense, generateManualDailyCharges, getMonthlyDriverBalance, onMonthlyBalancesUpdate, closeMonth) y la interfaz FleetMonthlyBalance (L278). Consumidores: solo flotilla/** y dashboard/page.tsx:127 (ambos eliminados). Escribe: dailyRentalCharges, rentalPayments, ownerWithdrawals, vehicleExpenses, fleetMonthlyBalances, cashDrawerTransactions (relatedType 'Flotilla' L194, 'RetiroSocio' L233, 'GastoVehiculo' L269) y auditLogs (entityType 'Flotilla' L115). Su borrado deja sin importadores a inventoryService/adminService/cashService dentro de este archivo (no afecta a los demás).
- **Arreglo propuesto:** borrar archivo
- **Nota del verificador:** Borrarlo en el mismo paso que FLOT-03b.

### FLOT-03b · bajo · bloque
- **Dónde:** `src/lib/services/index.ts:12`
- **Qué:** `export * from './rental.service';` del barrel. Debe quitarse en el MISMO paso que el borrado de rental.service.ts o tsc falla (TS2307).
- **Arreglo propuesto:** quitar bloque (línea 12)
- **Nota del verificador:** La línea es la 11, no la 12.

### FLOT-04 · bajo · funcion
- **Dónde:** `src/lib/services/personnel.service.ts:85`
- **Qué:** Quitar la sección '// --- Drivers ---' y '// --- Manual Debts ---' (L85-172): onDriversUpdate, onDriversUpdatePromise (sin callers: grep solo la define), getDriverById (sin callers), saveDriver, assignVehicleToDriver (L117-142, escribe vehicles.assignedDriverId/assignedDriverName y drivers.*), onManualDebtsUpdate, saveManualDebt, deleteManualDebt, y sus 8 entradas en el export L183-190. Imports que quedan muertos: L7 getDoc, L11 writeBatch, L13 where, L15 orderBy, y en L18 los tipos Driver, Vehicle, ManualDebtEntry. De paso L21 `inventoryService` ya es un import sin uso (pre-existente). Se QUEDA: onPersonnelUpdate*, savePersonnel, archivePersonnel (usado en personal/components/staff-list-tab.tsx:47), onAreasUpdate, saveArea, deleteArea.
- **Arreglo propuesto:** quitar bloque + limpiar imports; hacerlo antes de FLOT-07 (borrar tipos)
- **Nota del verificador:** El 'Se QUEDA' es inexacto: onPersonnelUpdate, onPersonnelUpdatePromise, savePersonnel, onAreasUpdate, saveArea y deleteArea tienen 0 llamadores hoy (`rg -n personnelService src` da solo staff-list-tab.tsx:47 y dashboard:64). Tras el retiro solo archivePersonnel sigue vivo (FLOT-V07).

### FLOT-05 · bajo · funcion
- **Dónde:** `src/lib/services/cash.service.ts:51`
- **Qué:** onFleetCashEntriesUpdate (L51-66, export L108) filtra `t.relatedType === 'Flotilla' && t.type === 'Entrada'`; ya hoy no tiene llamadores (grep: solo definición y export). Borrarla. CONSECUENCIA: rental.service.ts es el único que llama cashService.* (L188, L226, L265); sale.service.ts:24 solo tiene `import { cashService }` sin uso. Al retirar flotilla, cash.service.ts completo (addCashTransaction, deleteCashTransaction, onCashTransactionsUpdate, getInitialBalance, setInitialBalance, getMonthlyBalances, setMonthlyBalances) queda sin ningún consumidor; el resto de caja escribe directo a Firestore (sale.service, service.service, purchase.service, manual-cash-dialog.tsx:100). Ver decisión sobre borrar el archivo entero.
- **Arreglo propuesto:** quitar bloque (mínimo) / borrar archivo si se aprueba la decisión; quitar sale.service.ts:24 y barrel L7 si se borra
- **Nota del verificador:** Si se borra el archivo completo, también mueren los tipos InitialCashBalance (types:558) y MonthlyBalances (types:579), y cashDrawerState y monthlyBalances quedan sin acceso desde el cliente: sus matches en firestore.rules:256 y :266 sobrarían. En el barrel cash.service está ahora en L6.

### FLOT-06 · alto · regla
- **Dónde:** `src/app/(app)/administracion/hooks/use-admin-data.ts:57`
- **Qué:** `const FLOTILLA_TYPES = new Set(["Flotilla", "GastoVehiculo", "RetiroSocio", "OwnerWithdrawal"]);` y su uso L158-162 `allCashTxs.filter((t) => !FLOTILLA_TYPES.has(t.relatedType ?? t.type ?? ''))`. Respuesta a '¿los abonos de renta entran a cortes?': NO. Los abonos en Efectivo se escriben a cashDrawerTransactions (rental.service.ts:188-197, type 'Entrada') y este filtro los saca antes de corte-diario, resumen-mensual y detalles-reporte; no entran a dailyCuts. Los abonos con tarjeta/transferencia no tocan caja. OJO: los movimientos históricos seguirán en la colección. Sin el filtro, corte-diario-tab.tsx:32-38 los contaría como ingreso ('Flotilla' no es débito ni contiene compra/gasto) y 'GastoVehiculo' como egreso. NO BORRAR el filtro: renombrarlo (LEGACY_FLEET_TX_TYPES) y comentar el porqué (invariante oculta), o migrar los docs en una fase aparte. Stats de servidor (functions/src/dashboard.ts, stats-cron.ts) no referencian flotilla ni cashDrawerTransactions.
- **Arreglo propuesto:** ajustar (renombrar y conservar); NO quitar
- **Nota del verificador:** Conservarlo renombrado es lo correcto. Ningún código escribe hoy 'OwnerWithdrawal'; ese valor solo puede venir de datos históricos.

### FLOT-07 · bajo · tipo
- **Dónde:** `src/types/index.ts:282`
- **Qué:** Eliminar: OwnerWithdrawal (L282-288), VehicleExpense (L290-298), DailyRentalCharge (L300-306), RentalPayment (L308-320), ManualDebtEntry (L322-329), Driver (L357-374). Importadores restantes a limpiar antes: utils.ts:5, personnel.service.ts:18, unified-preview-dialog.tsx:7, dashboard/page.tsx:7, documents-tab.tsx (no importa tipos, ver FLOT-21), flotilla/** (borrado). Sin otros usos (grep de los 6 nombres en src/ solo da estos archivos). `PaymentMethod` y `CashDrawerTransaction` (L162, con índice [k:string]:any) se quedan.
- **Arreglo propuesto:** quitar tipos al final de la cadena de limpieza (después de FLOT-02/03/04/10/11)
- **Nota del verificador:** Las líneas son de HEAD; en el árbol actual van +16.

### FLOT-08 · bajo · tipo
- **Dónde:** `src/types/index.ts:376`
- **Qué:** Vehicle (L376-406): quitar campos solo-flotilla: ownerLicence (L380) y ownerAddress (L381) (solo los lee/escribe flotilla/edit-vehicle-dialog.tsx:27-28,62-63,153,157), isFleetVehicle (L391), purchasePrice (L392; los otros purchasePrice del repo son de InventoryItem/compras), dailyRentalCost (L393), gpsCost (L394), insuranceCost (L395), adminCost (L396), assignedDriverId (L398), fineChecks (L400), paperwork (L401), documents (L402; ningún código lo lee o escribe), assignedDriverName (L405). SE QUEDAN (usados por clientes): ownerName, ownerPhone, currentMileage (vehiculos/[id]/page.tsx:116-118, servicios/cards/vehicle-info-card.tsx:37,54, PaymentDetailsDialog.tsx:156), engineSerialNumber, engine, notes, chatMetaLink (vehicle-info-card.tsx:60), lastServiceDate, color, vin. Los documentos existentes conservan esos campos en Firestore (updateDoc hace merge; ver FLOT-12/FLOT-39).
- **Arreglo propuesto:** ajustar tipo (quitar 12 campos)
- **Nota del verificador:** Son 13 campos, no 12. inventory.service.ts:299 consulta 'isFleetVehicle' como string (FLOT-V01) y tsc no lo detecta.

### FLOT-09 · bajo · tipo
- **Dónde:** `src/types/index.ts:331`
- **Qué:** Fine (L331-337), Paperwork (L339-345), FineCheck (L347-355): su único uso real es Vehicle.fineChecks/paperwork y inventory.service.ts. El único otro importador, flotilla/vehiculos/[id]/page.tsx:14, importa FineCheck sin usarlo. Son multas y trámites de unidades de renta; no hay UI en vehiculos/ que los muestre.
- **Arreglo propuesto:** quitar tipos

### FLOT-09b · bajo · funcion
- **Dónde:** `src/lib/services/inventory.service.ts:371`
- **Qué:** savePaperwork (L371-388), deletePaperwork (L390-398), saveFineCheck (L400-417) y sus exports L641-643: sin ningún llamador en el repo (grep solo da definiciones/export). Con ellos mueren el import de tipos Paperwork, FineCheck (L24) y `import { nanoid } from 'nanoid'` (L26; sus únicos usos son L385 y L414; el paquete nanoid se queda porque lo usa utils.ts:3). Se queda saveVehicle/addVehicle/getVehicleById/deleteVehicle.
- **Arreglo propuesto:** quitar bloque y limpiar imports

### FLOT-10 · bajo · funcion
- **Dónde:** `src/lib/utils.ts:32`
- **Qué:** calculateDriverDebt (L32-68): sin llamadores (grep: solo la definición). Al borrarla quedan muertos en L5 los tipos Driver, RentalPayment, Vehicle, ManualDebtEntry (PaymentMethod y ServiceSubStatus se quedan: L77, L111) y en L6 parseISO, isAfter, startOfDay, differenceInCalendarDays (sin otro uso en el archivo; formatFns y es se quedan si siguen usados abajo).
- **Arreglo propuesto:** quitar bloque y limpiar imports

### FLOT-11 · bajo · tipo
- **Dónde:** `src/components/shared/unified-preview-dialog.tsx:17`
- **Qué:** Prop `rentalPayment?: RentalPayment` (L7 import, L17, L29) y su uso en L33 `\|\| rentalPayment !== undefined`. Nadie la pasa (grep `rentalPayment=` = 0; los 3 usos de UnifiedPreviewDialog son sales-tab, nueva-venta y la página de flotilla que se borra). Hay que quitarla en el mismo paso que borrar RentalPayment de types.
- **Arreglo propuesto:** quitar prop, import y la condición L33
- **Nota del verificador:** Es correcto, pero quedan más props muertas. `service` solo lo pasa la página de flotilla y `cashEntry` tiene 0 llamadores (FLOT-V03).

### FLOT-12 · bajo · bloque
- **Dónde:** `src/schemas/vehicle-form-schema.ts:29`
- **Qué:** Quitar del schema isFleetVehicle (L29), purchasePrice (L30), dailyRentalCost (L31), gpsCost (L32), insuranceCost (L33), adminCost (L34), assignedDriverId (L37). SE QUEDA currentMileage (L35, notes L36). Espejo obligatorio en vehiculos/components/vehicle-dialog.tsx buildDefaults L43-45, L50 (isFleetVehicle, purchasePrice, dailyRentalCost, assignedDriverId) y L46-48 (gps/insurance/admin), y en vehicle-form.tsx L79-94 (el <FormField name='isFleetVehicle'> con Switch 'Flotilla' en el CardHeader) + import Switch L17 (ui/switch sigue usado por 4 archivos más) y el flex del CardHeader L77. Consumidores de VehicleFormValues que no cambian: servicios/[id]/page.tsx:462-471 (addVehicle recibe Partial<Vehicle>), vehiculos/[id]/page.tsx:84-88, vehiculos/page.tsx:60. Seguridad de datos: saveVehicle usa updateDoc (inventory.service.ts:343) y el schema de zod descarta claves desconocidas, así que editar un vehículo viejo NO borra sus campos de flotilla (quedan inertes en el doc).
- **Arreglo propuesto:** quitar campos en schema, defaults del dialog y switch del form (mismo paso, tsc verde)

### FLOT-13 · alto · permiso
- **Dónde:** `src/app/(app)/vehiculos/[id]/page.tsx:188`
- **Qué:** CRÍTICO: el detalle de vehículo de CLIENTE gatea con permisos de flotilla: L188 `userPermissions.has('fleet:edit')` (botón editar) y L193 `userPermissions.has('fleet:delete')` (botón borrar). Los permisos son strings: tsc NO avisa. Al quitar fleet:* de ALL_PERMISSIONS, el Superadministrador (usePermissions.ts:100 = ALL_PERMISSIONS) pierde ambos botones; los demás roles también. Cambiar a 'vehicles:manage' (L188) y 'vehicles:delete' (L193), que ya usa vehicles-table.tsx:303,440,445,529,534 y vehicle-audit-manager.tsx:221. Hacerlo ANTES o EN EL MISMO PASO que FLOT-14.
- **Arreglo propuesto:** ajustar permiso (fleet:edit→vehicles:manage, fleet:delete→vehicles:delete)
- **Nota del verificador:** Los handlers L84 (handleSaveEditedVehicle) y L96 (handleDeleteVehicle) no validan permiso, y AGENTS.md pide gatear en la UI y en el submit. Conviene añadirlo en el mismo cambio.

### FLOT-14 · medio · permiso
- **Dónde:** `src/lib/permissions.ts:76`
- **Qué:** Quitar el grupo 'Logística y Flotilla' (L76-88): fleet:view, fleet:create, fleet:edit, fleet:delete, fleet:manage_drivers, fleet:manage_rentals, fleet:delete_rentals. roles-content.tsx:28-33 agrupa por prefijo de id, así que el grupo 'fleet' desaparece solo de la UI de roles. Antes de quitar, grep `fleet:` en src debe dar 0 usos fuera de flotilla/, sidebar y vehiculos/[id] (verificado hoy: solo esos).
- **Arreglo propuesto:** quitar bloque de permisos
- **Nota del verificador (el arreglo propuesto NO basta):** Antes de quitar el grupo hay que resolver también agenda/page.tsx:421 (FLOT-V02). usePermissions y app.ts van por FLOT-15 y FLOT-16.

### FLOT-15 · medio · permiso
- **Dónde:** `src/hooks/usePermissions.ts:32`
- **Qué:** LEGACY_ID_MAP: L32 'fleet:manage'→[fleet:view,fleet:create,fleet:edit,vehicles:view,vehicles:manage], L33 'rentals:view', L34 'rentals:manage', L36 'vehicles:manage'→[fleet:*...]. Hoy esas salidas fleet:* se añaden SIN validar contra VALID_IDS (L62-65). Cambiar: 'fleet:manage'→['vehicles:view','vehicles:manage'], quitar rentals:*; y añadir mapeos fleet:view→['vehicles:view'], fleet:create y fleet:edit→['vehicles:manage'], fleet:delete→['vehicles:delete'], fleet:manage_drivers/manage_rentals/delete_rentals→[] para que los roles guardados con fleet:* no pierdan el acceso al directorio de vehículos (hoy sidebar L72 les da acceso con solo fleet:view). Nota: L36 'vehicles:manage' y L29 'services:create' son código muerto porque son IDs válidos y se resuelven antes (L51); aun así limpiar L36. Como fleet:* dejará de estar en VALID_IDS, el paso 3 'stale ID→legacy' (L61-66) es el que aplica.
- **Arreglo propuesto:** ajustar mapa legacy (decisión de mapeo en decisions_needed)
- **Nota del verificador (el arreglo propuesto NO basta):** fleet:create→['vehicles:manage'] es una escalada. `rg "'fleet:create'" src` no encuentra ningún gate: fleet:create no protege nada, y vehicles:manage habilita 'Nuevo Vehículo' y la edición de vehículos de clientes (vehicles-table.tsx:303, 440, 529). Propongo fleet:create→[], fleet:view→['vehicles:view'], fleet:edit→['vehicles:manage'], fleet:delete→['vehicles:delete'] (los dos últimos conservan lo que hoy protegen en vehiculos/[id]:188/193, ampliado a la tabla) y [] para manage_drivers, manage_rentals, delete_rentals y rentals:*. La parte de 'limpiar L36' ya la hizo otra sesión. Estas claves fleet:* del mapa chocan con el gate (1) de FLOT-41.

### FLOT-16 · bajo · permiso
- **Dónde:** `src/lib/constants/app.ts:62`
- **Qué:** placeholderAppRoles (L62-106) contiene fleet:view/create/edit (Asesor L75) y fleet:view/create (Recepcionista L94). Grep: NO tiene ningún importador en src/ (solo la definición), es código muerto. Borrarlo entero deja sin uso L4 `import type { AppRole }` y L5 `import { ALL_PERMISSIONS }`. Si se prefiere conservarlo, sustituir fleet:* por vehicles:view/vehicles:manage.
- **Arreglo propuesto:** quitar bloque (código muerto) y limpiar imports L4-5

### FLOT-17 · medio · bloque
- **Dónde:** `src/components/layout/app-sidebar.tsx:86`
- **Qué:** Quitar el grupo NAV_GROUPS 'Flotilla' (L86-94: 'Ver Flotilla', 'Registrar Abono', 'Registrar Cargo', 'Registrar Salida'; notar que /flotilla?action=salida ni siquiera era manejado por la página). Quitar de L16 los iconos HandCoins, TrendingDown, Gauge (solo L90-92). Truck (L13) SE QUEDA (L66, L83). L72: quitar 'fleet:view' de ['vehicles:view','vehicles:manage','fleet:view']. L305 `g.label !== "Flotilla"`. L347 bottomNavLabels quita "Flotilla" (queda con 3 botones; revisar el ancho del bottom-nav). L355 quita "Flotilla": Truck del mapa groupIcons. Al ser strings, tsc no avisa de dejar alguna referencia.
- **Arreglo propuesto:** quitar bloque / ajustar permisos de L72
- **Nota del verificador:** Las líneas actuales van -1 desde la L101.

### FLOT-19 · bajo · ruta
- **Dónde:** `src/app/api/contracts/lease/route.ts:1`
- **Qué:** POST generador de PDF de contrato de arrendamiento (`import { pdf } from '@react-pdf/renderer'` L4, place por defecto 'Aguascalientes, Aguascalientes' L57, authGuard minRole 'staff' L69). Sin llamadores en el repo: grep de 'contracts/lease' solo da el propio archivo; documents-tab.tsx imprime con react-to-print, no con esta API. Es el único archivo bajo src/app/api/contracts/ (api/invoices se queda).
- **Arreglo propuesto:** borrar archivo (y el directorio api/contracts)

### FLOT-20 · bajo · archivo
- **Dónde:** `src/lib/contracts/:1`
- **Qué:** 4 archivos solo-arrendamiento: LeasePdf.tsx(278), lease-text-es.ts(58; HEADER_RIGHT 'AGS Arrendamiento de Vehículos V1.0'), types.ts(35; LeaseContractInput), format.ts(17; toDate/formatDateLong/formatMXN, solo importado por LeasePdf.tsx:6). Su único importador es la ruta FLOT-19. No hay otros imports de '@/lib/contracts' (grep).
- **Arreglo propuesto:** borrar archivo (directorio completo)

### FLOT-21 · bajo · bloque
- **Dónde:** `src/components/shared/documents-tab.tsx:19`
- **Qué:** NO se borra: lo usa personal/[id]/page.tsx:133 con context='staff' (contrato de trabajo). Recortar: interface VehicleData (L19-28), DriverContract (L47-86; texto 'En la ciudad de Aguascalientes' L55, placeholder '(Pendiente de insertar cláusulas)' L74), OwnerContract (L88-116, 'CONTRATO DE ADMINISTRACIÓN DE FLOTILLA CON PROPIETARIO'), los contextos 'vehicle'\|'driver' (L40, CONTRACT_OPTIONS L154-160), los case 'driver'/'owner' (L180-181), la prop `vehicle` (L41) y el comentario L5-6. Queda un componente solo de contrato de personal. PersonnelContract (L118-149) conserva 'Aguascalientes, Ags.' (L126): corregir a Durango en el corte de mudanza. react-to-print (L9) y date-fns se quedan.
- **Arreglo propuesto:** quitar bloque (y simplificar props)
- **Nota del verificador:** PersonnelContract también imprime el placeholder '(Pendiente de insertar cláusulas completas…)' (L137) y 'Aguascalientes, Ags.' (L126). Es el contrato de trabajo real: hay que corregirlo en el corte de mudanza.

### FLOT-22 · bajo · bloque
- **Dónde:** `src/app/(app)/personal/[id]/page.tsx:133`
- **Qué:** `<DocumentsTab context="staff" person={{...}} />`: si FLOT-21 elimina la prop `context`, quitarla aquí (L134) en el mismo paso, o tsc falla.
- **Arreglo propuesto:** ajustar uso

### FLOT-23 · bajo · dependencia
- **Dónde:** `package.json:41`
- **Qué:** `"@react-pdf/renderer": "^4.9.2"`: sus únicos importadores son src/lib/contracts/LeasePdf.tsx:4 y src/app/api/contracts/lease/route.ts:4,7 (grep exhaustivo del repo). next.config.mjs no lo lista en serverExternalPackages. Tras FLOT-19/20 queda sin uso. Arrastra yoga/fontkit/pdfkit en el lock. Quitar también de package-lock.json (npm uninstall).
- **Arreglo propuesto:** quitar dependencia (@react-pdf/renderer) y regenerar lock

### FLOT-24 · bajo · dependencia
- **Dónde:** `package.json:51`
- **Qué:** NO QUITAR (probado por grep): html2canvas (sales-tab.tsx:17, punto-de-venta/nueva-venta/page.tsx:22, ticket/TicketPreviewModal.tsx:31; el de flotilla receipt-modal.tsx:12 es solo uno más), react-signature-canvas (servicios/components/dialogs/signature-dialog.tsx:14, (public)/s/[id]/page.tsx:16), react-to-print (documents-tab.tsx:9, vivo por el contrato de personal), date-fns-tz (dashboard/page.tsx:18, hooks/useAuth.ts, (public)/facturar/actions.ts, active-services-list.tsx), react-image-crop y react-calendar (no son de flotilla). Los primitivos UI (separator, scroll-area, tabs, table, badge, switch) los usan otros módulos: no se borra ningún componente ui/*.
- **Arreglo propuesto:** conservar
- **Nota del verificador:** El paquete que se conserva se llama ahora html2canvas-pro.

### FLOT-25 · medio · funcion
- **Dónde:** `functions/src/index.ts:14`
- **Qué:** Borrar `export const generateDailyRentalCharges = onSchedule({schedule:'0 15 * * *', timeZone:TZ}, ...)` (L14-102): lee drivers (where isArchived==false y assignedVehicleId != null, L35-39), vehicles.dailyRentalCost y crea dailyRentalCharges/{driverId_dateKey} con Admin SDK (que ignora las rules, así que sigue escribiendo aunque las reglas se cierren). Deja inútiles L2 onSchedule, L4 Timestamp, L5 logger, L6-7 date-fns/date-fns-tz, L11 `db` y L12 `TZ`. MANTENER en el archivo: `initializeApp()` (L9, con su import L3) y `export * from './dashboard'; export * from './stats-cron';` EN ESE ORDEN: stats-cron.ts:5 hace `const db = getFirestore()` a nivel de módulo y falla (no default app) si el export * va antes de initializeApp() (functions/lib/index.js:46 vs :123-124 confirma el orden de emisión). Archivo resultante ≈ 6 líneas. La función se borra en la nube con el deploy (ver ordering).
- **Arreglo propuesto:** borrar función y limpiar imports; conservar initializeApp antes de los export *
- **Nota del verificador:** Con db fuera, getFirestore (L4) también sobra. Borrar la función del código no la borra en la nube: el deploy pide confirmación y, en modo no interactivo, aborta salvo con --force. Si se contesta que no, el cron sigue creando dailyRentalCharges cada día con Admin SDK. Hay que confirmar la eliminación o correr `firebase functions:delete generateDailyRentalCharges --project ranoro-jm8l0`, y comprobar con `firebase functions:list` (desde aquí no se midió).

### FLOT-26 · bajo · archivo
- **Dónde:** `functions/lib/index.js:39`
- **Qué:** functions/lib SÍ está trackeado (git status: ' M functions/lib/index.js'); lib/index.js:39,50 exporta generateDailyRentalCharges y requiere date-fns-tz (L45). Se regenera con `tsc` (predeploy de firebase.json ya corre lint y build). Regenerar también index.js.map. lib/migration.js y lib/inventory.js no tienen fuente en functions/src (huérfanos de antes, no son de flotilla): decidir aparte.
- **Arreglo propuesto:** regenerar con npm --prefix functions run build; no editar a mano
- **Nota del verificador (el arreglo propuesto NO basta):** El build no regenera index.js.map: functions/tsconfig.json no tiene sourceMap y lib/index.js no tiene sourceMappingURL. El .map es del 20-abr y apunta a '../index.ts'; es un huérfano y hay que borrarlo con git rm junto con la decisión sobre inventory.js y migration.js. La otra sesión ya está recompilando lib (02:37 y 02:44).

### FLOT-28 · medio · regla
- **Dónde:** `firestore.rules:189`
- **Qué:** Borrar el bloque '// ─── Flotilla' L189-223: match /drivers, /rentalPayments, /dailyRentalCharges, /manualDebts, /ownerWithdrawals, /vehicleExpenses, /fleetMonthlyBalances (todos read: isSignedIn, write: isStaff). Quedan cubiertos por el `match /{document=**}` deny-by-default de L300-302 (la UI ya no los lee; datos intactos, solo legibles con Admin SDK/consola). ownerWithdrawals es de FLOTILLA, no de caja general: solo lo escribe rental.service.addOwnerWithdrawal (L217-239, también genera la salida 'RetiroSocio' en caja), solo lo lee use-fleet-data.ts:132 y no hay otro uso fuera de flotilla (grep). Los matches de cashDrawerState, cashDrawerTransactions, monthlyBalances y dailyCuts se quedan.
- **Arreglo propuesto:** quitar regla (7 colecciones, L189-223)
- **Nota del verificador:** Actualizar también los comentarios de firestore.rules:32 y :40, que nombran la flotilla (FLOT-V04).

### FLOT-29 · bajo · indice
- **Dónde:** `firestore.indexes.json:27`
- **Qué:** Quitar 4 índices compuestos: manualDebts(driverId asc,date asc) L27-34; dailyRentalCharges(driverId asc,date desc) L35-42; rentalPayments(driverId asc,paymentDate asc) L43-50; drivers(isArchived asc,assignedVehicleId asc) L67-74 (este último era para la Cloud Function). Cuidar el JSON: al quitar el último elemento (drivers), la coma de L66 `},` del bloque spaAppointments debe quedar sin coma. Se quedan los de serviceRecords, cashDrawerTransactions(type,date), appointments, spaAppointments. `firebase deploy --only firestore:indexes` NO borra en la nube los índices ausentes del archivo si el usuario responde que no al prompt; no afecta los datos.
- **Arreglo propuesto:** quitar índices (4); validar JSON
- **Nota del verificador:** La coma que hay que ajustar es la del bloque appointments, ya no la de spaAppointments.

### FLOT-30 · bajo · regla
- **Dónde:** `storage.rules:1`
- **Qué:** Sin cambios: solo hay rutas service-photos/{id}/** y workshop-logos/** y deny-by-default; flotilla nunca subió archivos (Vehicle.documents y Driver.documents no tienen escritor ni lector; grep de firebase/storage solo da config-taller, config-ticket y PhotoUploader).
- **Arreglo propuesto:** conservar (sin cambios)

### FLOT-31 · medio · texto
- **Dónde:** `src/app/(app)/opciones/components/config-mantenimiento-content.tsx:277`
- **Qué:** La tarjeta 'Integridad Flotilla' (comentario L277, mensajes L291-292, label L437 `{ label: 'Flotilla', count: 2 }`, CategoryCard L483-512 con actionId fleet_audit y fleet_sync) NO es del módulo: opera sobre TODOS los vehículos de clientes (executeAuditVehicles L279-293, executeSyncVehicleStates L295-323 sincroniza lastServiceDate). Renombrar a 'Integridad de Vehículos' y los textos 'flotilla'; no borrar la lógica. BUG demostrado: L286 `if (!v.ownerId) orphans++;` — ningún código de src/ escribe `ownerId` en vehicles (único match del grep es esta línea; el modelo usa ownerName), así que la auditoría reporta TODOS los vehículos como 'sin dueño asignado'. Cambiar a `!v.ownerName`. Los iconos Truck (L10) y Car (L8,L493) pueden cambiarse o dejarse.
- **Arreglo propuesto:** ajustar texto y corregir ownerId→ownerName
- **Nota del verificador:** !v.ownerName es el campo correcto (el schema L26 lo exige). Que el aviso salga para todos los vehículos supone que no hay documentos importados por fuera con ownerId; eso no se midió.

### FLOT-32 · bajo · ruta
- **Dónde:** `src/app/robots.ts:7`
- **Qué:** PRIVATE_PATHS contiene '/flotilla' (L7). La ruta deja de existir: quitarla (en el rediseño del SEO, también revisar '/contratos' si se añade).
- **Arreglo propuesto:** quitar bloque (entrada del array)

### FLOT-33 · bajo · texto
- **Dónde:** `src/app/layout.tsx:166`
- **Qué:** Menciones públicas de 'flotillas' que NO son el módulo de renta sino un servicio B2B de mantenimiento a empresas: layout.tsx:166 JSON-LD Offer 'Servicio a Flotillas', (public)/landing/ServicesSection.tsx:44-48 ('Servicio a Flotillas'), login/page.tsx:69 alt 'Taller Mecánico y Flotilla' y L70 'administración de flotillas corporativas', public/llms.txt:19 'Servicio a flotillas y empresas'. Con el giro a enderezado y pintura estas ofertas ya no aplican; se resuelven en el rediseño del sitio público, no en el retiro del módulo.
- **Arreglo propuesto:** ajustar texto (decidir en el rediseño público)

### FLOT-34 · medio · archivo
- **Dónde:** `scripts/fix-roles-permissions.ts:1`
- **Qué:** Script one-off (único archivo de scripts/, lo cubre tsconfig include **/*.ts). Contiene fleet:* en L28-32 y L47. PELIGROSO si se corriera: su VALID_PERMISSIONS (L42-50) no incluye vehicles:view/manage/delete, agenda:*, reports:*, suppliers:view ni inventory:view_costs... y borraría esos permisos de todos los roles ('Unknown permissions (will be removed)', L95-97); además su projectId por defecto es 'ranoro-5b4f3' (L13) mientras .firebaserc usa ranoro-jm8l0. Hoy está obsoleto y sin uso. Borrar; la migración de fleet:* se hará con un script nuevo (FLOT-37) con autor 'Cambios de Claudio'.
- **Arreglo propuesto:** borrar archivo

### FLOT-35 · bajo · texto
- **Dónde:** `AGENTS.md:17`
- **Qué:** Actualizar el contrato del proyecto: L17 lista 'rental.service.ts (flotilla)' en la capa de servicios; L25 'permisos… flotilla'; L32 bullet 'Flotilla: la Cloud Function generateDailyRentalCharges…' (borrar); L36 lista de colecciones clave (drivers, dailyRentalCharges, rentalPayments, manualDebts, vehicleExpenses, fleetMonthlyBalances…: pasar a 'colecciones históricas conservadas, sin UI, bloqueadas por deny-by-default'); L42 módulo `flotilla` (conductores/vehículos de renta). Añadir la invariante del filtro LEGACY de caja (FLOT-06) y que ownerWithdrawals/Flotilla en cashDrawerTransactions son históricos.
- **Arreglo propuesto:** ajustar texto
- **Nota del verificador:** La L36 tampoco lista ownerWithdrawals.

### FLOT-36 · bajo · dato
- **Dónde:** `firestore (colecciones)`
- **Qué:** Datos que se CONSERVAN sin tocar: drivers, rentalPayments, dailyRentalCharges, manualDebts, ownerWithdrawals, vehicleExpenses, fleetMonthlyBalances; en cashDrawerTransactions los docs con relatedType 'Flotilla' (Entrada), 'RetiroSocio' y 'GastoVehiculo' (Salida) (se quedan filtrados, ver FLOT-06); en vehicles los campos isFleetVehicle, dailyRentalCost, gpsCost, insuranceCost, adminCost, purchasePrice, assignedDriverId/Name, ownerLicence/Address, fineChecks, paperwork; en auditLogs las entradas con entityType 'Flotilla' (inmutables). Con rules deny-by-default la UI ya no los lee; solo Admin SDK/consola. No existe ningún script de exportación en el repo.
- **Arreglo propuesto:** conservar (sin migración); exportación opcional por Admin SDK antes del deploy de reglas

### FLOT-37 · medio · dato
- **Dónde:** `firestore appRoles + src/app/(app)/usuarios/components/roles-content.tsx:63`
- **Qué:** Roles guardados con fleet:* (appRoles.permissions). Efecto con el código nuevo: normalizePermissions (usePermissions.ts:47-70) ignora en silencio los IDs desconocidos, salvo los del LEGACY_ID_MAP (FLOT-15); sin mapeo, un rol con solo fleet:view pierde el directorio de vehículos. FUGA DE ESTADO: roles-content.tsx:63 `setSelectedPerms(new Set(role.permissions))` carga los IDs crudos y L81 los guarda tal cual: los fleet:* ya sin UI quedarían invisibles y persistirían para siempre al editar el rol. Acción código: en openEdit usar normalizePermissions(role.permissions) o filtrar con ALL_PERMISSIONS. Acción datos: un script nuevo (Admin SDK, autor 'Cambios de Claudio', idempotente) que para cada appRole sustituya fleet:view→vehicles:view, fleet:create y fleet:edit→vehicles:manage, fleet:delete→vehicles:delete, y elimine fleet:manage_drivers/manage_rentals/delete_rentals y los legacy rentals:*, fleet:manage; correrlo ANTES del ship (es seguro con el front viejo y con el nuevo). Superadmin no necesita migración (usa ALL_PERMISSIONS).
- **Arreglo propuesto:** ajustar tipo/permiso: filtrar en roles-content + migrar appRoles (fuera de este repo de solo lectura)
- **Nota del verificador (el arreglo propuesto NO basta):** Es falso que sea 'seguro con el front viejo'. Si se sustituye fleet:* antes del ship, el front actual sigue pidiendo fleet:edit y fleet:delete en vehiculos/[id]:188/193 (en HEAD 'vehicles:manage' es un ID válido y no se reexpande a fleet:*), así que oculta editar y borrar en el detalle y deja sin flotilla a quien no es superadmin. La migración tiene que ser aditiva (añadir vehicles:* sin quitar fleet:*) o correr después del ship, con el mapa de FLOT-15 cubriendo el intervalo. En openEdit hay que usar normalizePermissions, no filtrar con ALL_PERMISSIONS (perdería los IDs legacy), y normalizar también la vista de L139-147 (FLOT-V05).

### FLOT-38 · bajo · texto
- **Dónde:** `src/lib/sat-catalogs.ts:14`
- **Qué:** `"606": "606 - Arrendamiento"` es un régimen fiscal del SAT para validar RFC en facturación; no tiene relación con el módulo de renta. NO tocar.
- **Arreglo propuesto:** conservar

### FLOT-39 · bajo · dato
- **Dónde:** `firestore vehicles (isFleetVehicle=true)`
- **Qué:** Los vehículos de flotilla viven en la MISMA colección que los de clientes (vehicles) y no tienen flag de archivado en el tipo. Tras quitar la UI quedarán en el directorio de vehículos (vehicles-table.tsx), en selectores de servicio y de agenda (inventoryService.onVehiclesUpdate*) mezclados con vehículos de clientes, con su ownerName. Corte limpio sin perder datos: dejarlos tal cual (inertes) o, si el dueño lo decide, un script que los marque/archive o los borre. No se puede resolver solo con código de la app.
- **Arreglo propuesto:** ajustar tipo: decisión (conservar inertes vs archivar/borrar con script)

### FLOT-40 · bajo · bloque
- **Dónde:** `src/app/(app)/administracion/components/dialogs/manual-cash-dialog.tsx:110`
- **Qué:** Comentarios que mencionan flotilla: manual-cash-dialog.tsx:110 '// No relatedType → no se confunde con flotilla ni compras' (además el código usa relatedType: 'Manual' en L111, el comentario ya está desactualizado) y movimientos-tab.tsx:8 'Data is already filtered (no flotilla)'. Reescribir sin la palabra flotilla o referirse a 'movimientos históricos de flotilla'.
- **Arreglo propuesto:** ajustar texto

### FLOT-41 · bajo · regla
- **Dónde:** `grep-gates (verificación final)`
- **Qué:** Gates de cierre de cada checkpoint con Grep sobre src/, functions/src, firestore.*, scripts: (1) `fleet:\|rentals:` = 0; (2) `rentalService\|personnelService.(onDrivers\|saveDriver\|getDriverById\|assignVehicleToDriver\|onManualDebts\|saveManualDebt\|deleteManualDebt)` = 0; (3) `RentalPayment\|DailyRentalCharge\|ManualDebtEntry\|VehicleExpense\|OwnerWithdrawal\|FleetMonthlyBalance\|\bDriver\b\|FineCheck\|Paperwork` = 0 fuera de comentarios; (4) `isFleetVehicle\|dailyRentalCost\|assignedDriver\|gpsCost\|insuranceCost\|adminCost` = 0 en src/; (5) `flotilla` solo en el filtro legacy (FLOT-06), AGENTS.md histórico y textos públicos aprobados; (6) `@react-pdf` = 0. Los puntos 1 y 4 son los que tsc NO detecta (strings).
- **Arreglo propuesto:** ajustar tipo (criterio de salida)
- **Nota del verificador (el arreglo propuesto NO basta):** Los gates están incompletos y uno se contradice. (a) El gate (1) choca con FLOT-15, que añade claves 'fleet:*' al LEGACY_ID_MAP: hay que excluir usePermissions.ts. (b) Faltan gates para los nombres de colección como string (drivers, rentalPayments, dailyRentalCharges, manualDebts, ownerWithdrawals, vehicleExpenses, fleetMonthlyBalances), para onFleet(Vehicles\|CashEntries)Update, para generateDailyRentalCharges (incluido functions/lib), para 'contracts/lease' y para '@react-pdf' en package.json y package-lock.json. (c) El gate (5) debe revisar firestore.rules:32,40. (d) Tras borrar las rutas, correr `npx next typegen` (o borrar .next/types) antes de tsc.

### FLOT-V00 · medio · concurrencia
- **Dónde:** `(árbol de trabajo)`
- **Qué:** Otra sesión edita en este momento los archivos del mapa, incluido el módulo flotilla que se va a borrar: cambian líneas y aparecen referencias nuevas.
- **Arreglo propuesto:** Congelar las ediciones en flotilla/ y en estos archivos antes de aplicar el mapa, y volver a medir las líneas en el momento de aplicarlo.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### FLOT-V01 · bajo · codigo-muerto
- **Dónde:** `src/lib/services/inventory.service.ts:297`
- **Qué:** inventoryService.onFleetVehiclesUpdate (L297-306, export L646) es solo de flotilla y el mapa no lo incluye.
- **Arreglo propuesto:** Quitar la función y el export en el mismo paso que FLOT-01. tsc no lo marca tras FLOT-08 porque el campo va como string.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### FLOT-V02 · medio · permiso
- **Dónde:** `src/app/(app)/agenda/page.tsx:421`
- **Qué:** El gate de /agenda incluye 'fleet:view'; el mapa no lo cubre.
- **Arreglo propuesto:** Sustituir 'fleet:view' por 'agenda:view' antes de FLOT-14 o junto con él.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### FLOT-V03 · bajo · codigo-muerto
- **Dónde:** `src/components/shared/unified-preview-dialog.tsx:16`
- **Qué:** Las props `service` y `cashEntry` quedan muertas tras el retiro; solo sobrevive `sale`.
- **Arreglo propuesto:** Reducir las props a `sale` en el mismo paso que FLOT-11.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### FLOT-V04 · bajo · texto
- **Dónde:** `firestore.rules:32`
- **Qué:** Los comentarios de roles en firestore.rules siguen nombrando la flotilla.
- **Arreglo propuesto:** Reescribirlos al aplicar FLOT-28.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### FLOT-V05 · bajo · permiso
- **Dónde:** `src/app/(app)/usuarios/components/roles-content.tsx:139`
- **Qué:** Las tarjetas de rol muestran los permisos guardados tal cual: tras FLOT-14 los fleet:* aparecerán como IDs sueltos.
- **Arreglo propuesto:** Mostrar normalizePermissions(role.permissions), en el mismo cambio que FLOT-37.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### FLOT-V06 · medio · orden-compilacion
- **Dónde:** `tsconfig.json`
- **Qué:** Al borrar las rutas de flotilla, los tipos generados en .next/types dejan tsc en rojo y bloquean el `ship`.
- **Arreglo propuesto:** Tras FLOT-01, correr `npx next typegen` o borrar .next/types antes de tsc.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### FLOT-V07 · bajo · de-paso-codigo-muerto
- **Dónde:** `src/lib/services/personnel.service.ts:24`
- **Qué:** De paso, fuera del área FLOT: casi todo personnelService ya es código muerto; solo archivePersonnel tiene llamador.
- **Arreglo propuesto:** Decidirlo en el corte de código muerto.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### FLOT-V08 · medio · de-paso-no-verificado
- **Dónde:** `functions/serviceAccountKey.json`
- **Qué:** De paso, sin verificar: una llave de cuenta de servicio dentro del código de functions y artefactos huérfanos en el repo.
- **Arreglo propuesto:** Comprobar con `firebase functions:list --project ranoro-jm8l0`, sacar la llave de functions/ (o añadir `ignore` en firebase.json) y retirar los artefactos huérfanos.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.


## PIVOT — Mapa del pivote a enderezado y pintura (61)

### PIVOT-01 · bajo · decision
- **Dónde:** `src/lib/constants/business.ts (nuevo)`
- **Qué:** Fuente única propuesta. No existe hoy. Constante tipada BUSINESS: razón/nombre comercial, dirección {street:'Catalino Herrera 205', colonia:'J. Guadalupe Rodríguez', city:'Durango', state:'Dgo.', postalCode: POR DECIDIR (no inventar)}, teléfono y WhatsApp (formato E.164 sin '+', p. ej. '52' + 10 dígitos), email, horarios, geo (POR DECIDIR), URLs sociales, siteUrl 'https://ranoro.mx', garantía única. Más PROMO { pricePerPanelMXN: 2000, maxBusinessDays: 7 } y helper toWaMe(phone, text?) que normaliza y antepone 52. Reemplaza las ~30 copias dispersas listadas en PIVOT-02 a PIVOT-14.
- **Arreglo propuesto:** Crear el archivo sin tocar nada más (compila solo). Luego migrar cada consumidor en pasos separados.
- **Nota del verificador:** Correcto como fuente única, con dos límites medidos. Primero, functions/ tiene package.json propio y no importa de src, así que un cron no podrá usar BUSINESS (que lea workshopConfig). Segundo, public/llms.txt es estático. CP y geo siguen sin decidir: no inventarlos. toWaMe debe cubrir los cuatro comportamientos que hoy existen (ver PIVOT-14 y PIVOT-40).

### PIVOT-02 · medio · dato
- **Dónde:** `src/lib/constants/app.ts:40`
- **Qué:** defaultTicketSettings (40-56): name:"RANORO", phone:"4491425323", addressLine1:"Av. de la Convencion de 1914 No. 1421", addressLine2:"Jardines de la Concepcion, C.P. 20267", cityState:"Aguascalientes, Ags.", logoUrl:"/ranoro-logo.png", fixedFooterText con "© 2025 Ranoro® Sistema de Administracion de Talleres ... Arturo Valdelamar +524493930914". placeholderAppRoles (62-106) incluyen permisos fleet:*.
- **Arreglo propuesto:** Derivar defaultTicketSettings de BUSINESS. Decidir si el pie con el nombre y teléfono del desarrollador se conserva en tickets de clientes. Quitar fleet:* de placeholderAppRoles (ver PIVOT-30).
- **Nota del verificador (el arreglo propuesto NO basta):** Derivar defaultTicketSettings de BUSINESS está bien. Pero no basta con quitar fleet:* de placeholderAppRoles: hay que borrar completos placeholderAppRoles y defaultSuperAdmin, porque nadie los importa. El pie del desarrollador ya lo cambió otra sesión: no volver a ponerlo.

### PIVOT-03 · medio · dato
- **Dónde:** `src/app/layout.tsx:18`
- **Qué:** Metadata global (18-81): title/description/keywords/OG/twitter con 'Aguascalientes', 'Mecánica, Hojalatería y Pintura', 'frenos, suspensión, mecánica rápida'. JSON-LD AutoRepair (93-171): telephone "+524491425323", streetAddress "Av. de la Convención de 1914 Sur #1421, Jardines de la Concepción I", addressLocality/Region "Aguascalientes", postalCode "20267", geo 21.8741344/-102.302198, areaServed City Aguascalientes, horarios L-V 08:30-17:30 y Sáb 08:30-13:30, sameAs facebook.com/ranoromecanica e instagram.com/ranoromecanica. hasOfferCatalog (Afinación, Cambio de Aceite $799, Diagnóstico, Frenos ABS/EBD, Suspensión, Hojalatería y Pintura, Reparación de Plásticos, Servicio a Flotillas).
- **Arreglo propuesto:** Reescribir metadata y JSON-LD desde BUSINESS/PROMO: AutoBodyShop o AutoRepair con dirección Durango, areaServed Durango, hasOfferCatalog solo con enderezado y pintura y la oferta $2,000 por pieza. Quitar flotillas y servicios mecánicos mientras la mecánica esté apagada. Geo y CP quedan POR DECIDIR.
- **Nota del verificador:** Correcto. Un dato para el rediseño: (public)/page.tsx es 'use client' y un componente cliente no puede exportar metadata. Hoy todo el SEO de '/' sale de este layout raíz. Si la home necesita metadata propia, tiene que ser server component.

### PIVOT-04 · medio · archivo
- **Dónde:** `public/llms.txt:1`
- **Qué:** 35 líneas: título y descripción 'Taller Mecánico en Aguascalientes', teléfono, dirección CP 20267, horarios, servicios (Pack Aceite Plus $799/$999, flotillas), garantía '60 días o 1000 km', enlace wa.me.
- **Arreglo propuesto:** Reescribir con el negocio nuevo (idealmente generado o revisado contra BUSINESS). Es texto estático, no puede importar la constante: validar a mano o con un script de chequeo.
- **Nota del verificador:** Correcto. Quitar también 'Más de 7 años' si corresponde a la sede anterior; lo decide el dueño.

### PIVOT-05 · bajo · texto
- **Dónde:** `src/app/manifest.ts:5`
- **Qué:** Líneas 5-8: "Ranoro — Taller Mecánico en Aguascalientes". Íconos icon-192.png/icon-512.png.
- **Arreglo propuesto:** Usar BUSINESS.name y descripción de carrocería. Revisar que los íconos sigan válidos con la marca.

### PIVOT-06 · bajo · regla
- **Dónde:** `src/app/robots.ts:1`
- **Qué:** robots.ts y sitemap.ts usan base https://ranoro.mx. PRIVATE_PATHS incluye /flotilla (ruta que desaparece) y NO incluye /contratos. next.config.mjs redirige /landing a / y pone X-Robots-Tag en /s/:path*.
- **Arreglo propuesto:** Tomar la base de BUSINESS.siteUrl. Quitar /flotilla de PRIVATE_PATHS al borrar el módulo. Revisar sitemap contra las rutas públicas nuevas del rediseño.
- **Nota del verificador:** Correcto. Quitar '/flotilla' en el mismo paso en que se borra la ruta. Revisar con el skill de SEO el conflicto entre Disallow '/s/' y el noindex.

### PIVOT-07 · bajo · texto
- **Dónde:** `src/app/not-found.tsx:23`
- **Qué:** Enlace wa.me/524491425323 con texto 'agendar una cita'. Usa ranoro-logo-negro.png.
- **Arreglo propuesto:** Usar toWaMe(BUSINESS.whatsapp).

### PIVOT-08 · bajo · texto
- **Dónde:** `src/app/login/page.tsx:69`
- **Qué:** Líneas 69, 77, 79, 140: alt 'Taller Mecánico y Flotilla', 'Sistemas Ranoro', 'administración de flotillas corporativas', '© Ranoro Systems. V 2.1.0'. Usa /ranoro1.jpg, que muestra una llave de mecánico sobre overol rojo con '@ranoromx' y 'ranoro.mx' dentro de la imagen.
- **Arreglo propuesto:** Cambiar textos (sin flotillas) y reemplazar la imagen por una de carrocería/pintura. La imagen trae el handle @ranoromx incrustado, distinto del handle de landing y JSON-LD.

### PIVOT-09 · medio · ruta
- **Dónde:** `src/app/(public)/page.tsx:1`
- **Qué:** La landing se compone de src/app/(public)/landing/{Header,HeroSection,PromotionsSection,ServicesSection,WhyRanoroSection,TestimonialsSection,LocationSection,ContactModal,Footer,FinalCta}.tsx. No existe landing/page.tsx; el redirect /landing a / está en next.config.mjs. Datos de negocio en ellos: HeroSection (wa.me línea 11, h1 'Taller Mecánico en Aguascalientes' línea 47, 'Abiertos hoy' fijo línea 41, garantía '60 días o 1000 km'); PromotionsSection (Pack Aceite Plus $799/$999, Afinación Mayor $1,999, upgrades Bujía/Sintético Raloy/Mobil, wa.me con texto 'Vengo de su sitio web' distinto de los demás); ServicesSection (8 servicios mecánicos incl. 'Servicio a Flotillas'); WhyRanoroSection ('60 dias o 1000km de garantía', 'Te mantenemos informado por WhatsApp con fotos y videos'); TestimonialsSection (12 testimonios de afinación/suspensión/frenos/eléctrico, '+200 reseñas' con enlace share.google/oBweULXW1ADrwdoY8, stats 4.7 / 7+ años / 11k+ servicios); LocationSection (dirección línea 37, 'Ranoro Aguascalientes' línea 23, iframe de Google Maps con !2d-102.3021980247293!3d21.8741344584067 línea 71, wa.me línea 58); ContactModal (dirección línea 37, wa.me línea 15, gmapsUrl línea 14); Footer (ranoromecanica líneas 30/33, wa.me 36, dirección 41, teléfono 43, 'Mecánica General', 'Desarrollado con ♥ por Arturo Valdelamar' 87-91); FinalCta (wa.me línea 54).
- **Arreglo propuesto:** El sitio se rediseña desde cero: no migrar componente por componente, reemplazar el conjunto. Todo dato de contacto sale de BUSINESS. Los testimonios, reseñas y estadísticas son de la sede de Aguascalientes y de mecánica: no reutilizarlos en Durango sin decisión del dueño (ver decisions_needed). Borrar los 9 archivos viejos en el mismo paso en que page.tsx deje de importarlos.
- **Nota del verificador (el arreglo propuesto NO basta):** Borrar 9 archivos deja huérfanos ContactModal.tsx (que conserva la dirección y el wa.me viejos) y AnimatedDiv.tsx. Hay que borrar los 11, o reutilizar AnimatedDiv a propósito, y corregir el comentario de page.tsx:2-3.

### PIVOT-10 · bajo · asset
- **Dónde:** `public/`
- **Qué:** og.jpg (llave sobre overol rojo), home.jpg (mecánico con llave y auto en elevador), login.jpg (usada por legal/layout.tsx; llave de mecánico sobre overol rojo, comprobada visualmente) y ranoro1.jpg (login; llave + '@ranoromx' + 'ranoro.mx' incrustados) muestran mecánica. ranoro2.jpg: grep sin referencias en src salvo la caché obsoleta .firebase/hosting.cHVibGlj.cache, es asset muerto. ranoro-logo-negro.png (JSON-LD y not-found), ranoro-logo.png (defaults) e icon-192/512 (manifest) siguen válidos si la marca no cambia.
- **Arreglo propuesto:** Necesita nuevas imágenes de carrocería y pintura (OG, hero, login) del dueño o de un banco propio. Borrar ranoro2.jpg. Verificar con grep que home.jpg/og.jpg no queden referenciadas tras el rediseño antes de borrarlas.
- **Nota del verificador:** Antes de borrar ranoro2.jpg, revisar workshopConfig/main.logoUrl y el localStorage 'workshopTicketInfo' de los equipos, que también guardan logoUrl. Cambiar el alt de legal/layout.tsx:37.

### PIVOT-11 · medio · texto
- **Dónde:** `src/app/legal/privacidad/page.tsx:15`
- **Qué:** Responsable: "Arturo Federico Ángel Mojica Valdelamar ... con domicilio en Sara Pérez de Madero 212, Fracc. Francisco I. Madero, C.P. 34159, Durango, Dgo.". Marco SaaS ('Sistema para Administración Inteligente de Talleres', 'América Latina', suscripciones). Menciona Conekta, pero grep de 'conekta' en src, functions/src y package.json no devuelve nada: afirmación falsa. Email privacidad@ranoro.com. Última actualización 11 jul 2025.
- **Arreglo propuesto:** Reescribir como aviso de privacidad del taller de Durango (datos de clientes y vehículos, fotos de vehículos, firma digital, facturación), quitar Conekta y el marco SaaS. Responsable, domicilio y email son decisión del dueño. Actualizar fecha.

### PIVOT-12 · medio · texto
- **Dónde:** `src/app/legal/terminos/page.tsx:115`
- **Qué:** Marco SaaS. Línea 115: jurisdicción 'Ciudad de Durango'. Email contacto@ranoro.com. Anexo A (125-176): 'Ranoro ... no es parte de este contrato', garantía '90 días naturales o 1,000 kilómetros' (línea 142), almacenaje $300/día, jurisdicción PROFECO. legal/layout.tsx:50: '© 2025 Ranoro: Sistema de Administracion Inteligente de Talleres'.
- **Arreglo propuesto:** Reescribir términos para servicio de carrocería: cobertura de garantía de pintura (no kilometraje), promo $2,000 por pieza con sus exclusiones, plazo de 7 días hábiles y qué lo suspende, almacenaje. Texto legal requiere revisión del dueño o de un abogado.
- **Nota del verificador:** Correcto como reescritura completa; incluir quitar Conekta y las suscripciones. De paso: legal/layout.tsx:28 'Regresar al sitio' lleva a /login, no a /.

### PIVOT-13 · medio · texto
- **Dónde:** `src/lib/constants/legal-text.ts`
- **Qué:** Usado solo en ServiceSheetContent.tsx:57. INGRESO_CONDICIONES_TEXT ('El tiempo estimado de entrega puede variar debido a la disponibilidad de refacciones...') y GARANTIA_CONDICIONES_TEXT ('garantía sobre la mano de obra es de 30 días o 1,000 km'). Resultado: tres garantías distintas: landing y llms.txt 60 días, terminos Anexo A 90 días, ticket y portal 30 días.
- **Arreglo propuesto:** Definir UNA garantía en BUSINESS y leerla desde ahí en landing, términos, ticket y portal. Reescribir los textos de ingreso para incluir la promesa de 7 días hábiles.
- **Nota del verificador:** Correcto. Incluir el texto de AutoSignatureModal (s/[id]/page.tsx:155-156) y decidir si el ticket imprime la garantía.

### PIVOT-14 · medio · funcion
- **Dónde:** `src/components/shared/ServiceSheetContent.tsx:478`
- **Qué:** Portal público. WhatsApp: href={`https://wa.me/${(workshopInfo.phone \|\| "").replace(/\D/g, "")}`} en 478 y 507; con el default '4491425323' (10 dígitos sin 52) produce wa.me/4491425323, enlace inválido. Línea 498: workshopInfo.googleMapsUrl \|\| "https://share.google/7ow83ayhfb2iIOKUX". 516 y 524: facebook.com/ranoromx e instagram.com/ranoromx (la landing usa ranoromecanica). 557: 'nuestros mecánicos'. 769: IVA 0.16 fijo. 879-882: política de facturación '48 horas' y '$250.00 MXN'. La normalización de teléfono está duplicada en WhatsAppSendModal.normalizePhone, vehicle-info-card.tsx:59-62, vehiculos/[id]/page.tsx:141-147 y este archivo.
- **Arreglo propuesto:** Usar toWaMe() único y BUSINESS para redes y mapa. Cambiar 'mecánicos' por 'equipo'. Importar IVA de src/lib/money.ts. Consolidar los cuatro normalizadores de teléfono en toWaMe.
- **Nota del verificador:** Correcto. El IVA fijo también está copiado en nueva-venta/page.tsx:205, TicketContent.tsx:24 y 68, lib/server/facturapi.ts:6, sale.service.ts:65 y config-ticket-content.tsx:94-95 (demo). La fuente es src/lib/money.ts:8. El texto de '48 horas' y '$250' también está en facturar/page.tsx:225 y 376, facturar/actions.ts:71 y facturar/layout.tsx:6.

### PIVOT-15 · medio · bloque
- **Dónde:** `src/app/(app)/opciones/components/config-taller-content.tsx`
- **Qué:** Escribe workshopConfig/main (name, phone, addressLine1, googleMapsUrl, logoUrl, contactPerson*), defaults name 'RANORO' y logoUrl '/ranoro-logo.png'. Grep en src y functions/src: ninguna otra parte lee workshopConfig, es escritura sola. firestore.rules:257-260 permite lectura pública y escritura solo superadmin. Placeholders '(555) 000-0000' en config-taller/*.
- **Arreglo propuesto:** Convertirla en la fuente editable real: ampliar el esquema (addressLine2, cityState, postalCode, whatsapp, email, redes, horarios, promo vigente, garantía, features) y sembrar desde BUSINESS. Crear un helper getWorkshopConfig (servidor, para /s/[id] y SEO dinámico) y useWorkshopConfig (cliente). Mantener la regla de lectura pública: ya está.
- **Nota del verificador:** La dirección es correcta. Antes de convertirla en la fuente real: quitar el limpiador local (o mandar deleteField() para los vacíos), usar el helper compartido de src/lib/forms.ts y, en servidor, leer con el Admin SDK.

### PIVOT-16 · medio · bloque
- **Dónde:** `src/app/(app)/opciones/components/config-ticket-content.tsx`
- **Qué:** Guarda identidad y layout del ticket en localStorage clave 'workshopTicketInfo' (por navegador). Consumidores de esa clave: TicketPreviewModal.tsx:109, ServiceSheetContent.tsx:604, (public)/s/[id]/page.tsx:264 (navegador del cliente: siempre vacío), nueva-venta/page.tsx:176, sales-tab.tsx:59 y recibos de flotilla. TicketContent hace {...defaultTicketSettings, ...previewWorkshopInfo}. Tiene un handlePrint con <link href="/path/to/your/tailwind.css"> aparentemente muerto.
- **Arreglo propuesto:** Mover identidad a workshopConfig (PIVOT-15); dejar en localStorage solo el layout de impresión (fuentes, líneas en blanco) si se quiere por equipo. Quitar la lectura de localStorage en /s/[id]/page.tsx:264. Borrar handlePrint si grep confirma que nada lo llama.
- **Nota del verificador (el arreglo propuesto NO basta):** Quitar solo s/[id]/page.tsx:264 no basta. El portal lee localStorage también en ServiceSheetContent.tsx:604 y en TicketPreviewModal.tsx:109, que el portal abre con isPublicView. handlePrint hay que repararlo (react-to-print, o copiar las hojas de estilo del documento), no borrarlo: el grep confirma que sí se llama.

### PIVOT-17 · alto · funcion
- **Dónde:** `src/lib/services/service.service.ts:108`
- **Qué:** buildPublicData (108-142) copia folio, status, subStatus, customerName/Phone, advisor, vehicleId/Identifier, receptionDateTime, deliveryDateTime, appointment*, serviceItems (name, itemName, sellingPrice), totalCost, recommendations, firmas, nextServiceInfo, mileage y workshopInfo: svc.workshopInfo (campo que nadie escribe: muerto). NO copia photoReports, safetyInspection, originalQuoteItems, vehicleConditions, fuelLevel ni customerItems. ServiceSheetContent es consumido solo por /s/[id], por lo que esas pestañas y secciones nunca pueden renderizar.
- **Arreglo propuesto:** Extender buildPublicData con: photoReports filtrados (solo categorías públicas y URLs), promisedDeliveryDate, promisedBusinessDays, bodyworkStage, panels por ítem (panel, tratamiento, precio de lista y promo). Quitar workshopInfo muerto. Como el tipo ServiceRecord tiene [k:string]:any compila sin cambios de tipo, pero conviene tipar los campos nuevos en src/types/index.ts.
- **Nota del verificador:** Correcto. Añadir serviceDate. Al publicar fuelLevel aparece el desajuste de PIVOT-21: el formulario guarda '0'-'8' y el portal espera 'Vacío'…'Lleno'. Corregir las dos cosas juntas. completeService (322-327) no copia nextServiceInfo al doc público y sí escribe payments en él.

### PIVOT-18 · medio · tipo
- **Dónde:** `src/types/index.ts:40`
- **Qué:** ServiceSubStatus: "Sin Confirmar" \| "Confirmada" \| "Ingresado" \| "En Espera de Refacciones" \| "Reparando" \| "Completado" \| "Cancelada". Hay TRES listas divergentes: este tipo, src/lib/utils.ts:77-109 getStatusInfo (Ingresado/En Espera de Refacciones/Reparando/Completado) y status-controls-card.tsx:31-38 SUB_STATUS_OPTIONS = 'En Diagnóstico','Esperando Refacciones','En Reparación','Pruebas Finales','Lavado','Listo para Entrega'. Lo que escribe el editor no coincide con lo que interpretan getStatusInfo ni el badgeVariant de ServiceSheetContent (el portal muestra badge crudo en secondary); service-list-card.tsx:208 muestra el chip crudo.
- **Arreglo propuesto:** Definir BODYWORK_STAGES como const tipada única (propuesta: Recepción, Valuación, Desarmado, Enderezado, Preparación, Pintura, Pulido, Armado, Lavado, Listo para entrega) y derivar de ella el tipo, las opciones del editor, getStatusInfo y los badges. Mantener el union de status intacto. Los registros viejos con subStatus mecánico deben seguir mostrándose (mapa de compatibilidad o fallback legible).
- **Nota del verificador:** Correcto. Incluir 'Sin sub-estado' en el mapa de compatibilidad.

### PIVOT-19 · medio · regla
- **Dónde:** `src/app/(app)/servicios/[id]/components/status-controls-card.tsx:22`
- **Qué:** STATUS_OPTIONS (22-29) incluye 'Proveedor Externo'. Ese status existe solo en el enum de zod y en esta lista; no está en onActiveServicesUpdate (filtra ['Agendado','En Taller','Cotizacion']) ni en historial ni en getStatusInfo (default 'Desconocido'), así que un registro con ese status desaparece de las listas.
- **Arreglo propuesto:** Eliminar 'Proveedor Externo' (mecánica/maquila) o tratarlo en listas y getStatusInfo. Decisión pequeña: ver decisions_needed.
- **Nota del verificador:** Antes de quitarlo del enum, contar en producción (solo lectura) cuántos serviceRecords tienen ese status y reasignarlos. Si no, quedan invisibles.

### PIVOT-20 · critico · funcion
- **Dónde:** `src/app/(app)/servicios/[id]/page.tsx:85`
- **Qué:** BUG de alta confianza. normalizeForForm (85-96): `name: item.serviceType \|\| item.name, itemName: item.name \|\| item.itemName`. En la forma actual `name` es el TIPO (el Select de ServiceItemCard escribe serviceItems.i.name) e `itemName` es la DESCRIPCIÓN. normalizeForForm corre al cargar y en cada guardado (líneas 324 y 372: manual y autosave de 30 s), así que itemName se sobrescribe con el tipo y se pierde la descripción. Además .filter(item => (item.name\|\|"").trim() !== "") en 321 y 370 descarta en silencio ítems sin tipo. ServiceItemCard.tsx:115 observa serviceItems.i.serviceType, que nunca se escribe: la tarjeta colapsada siempre dice 'Tipo no asig.'. El 'Desglose' del portal muestra solo item.name (el tipo).
- **Arreglo propuesto:** Corregir ANTES de cotizar por pieza: normalizeForForm no debe invertir name/itemName; no filtrar ítems en silencio (validar con mensaje); ServiceItemCard debe observar serviceItems.i.name. Hacerlo en un paso propio y probar guardar, recargar y autosave.
- **Nota del verificador:** Correcto y prioritario. Agregar: recalcular totalCost con los ítems que sí se guardan; que el autosave no guarde ítems incompletos; y al cambiar normalizeForForm, cubrir los registros viejos, que su propio diseño supone con name = descripción y serviceType = tipo.

### PIVOT-21 · alto · decision
- **Dónde:** `src/app/(app)/servicios/[id]/components/service-editor.tsx:238`
- **Qué:** Pestañas jobs / reception-delivery / inspection ('Servicio Mecánico', 238-244 y 380-388). TabInspection = SafetyChecklist (26 puntos mecánicos) + PhotoReportTab category='service'. TabReceptionDelivery = PhotoReportTab category='reception' + fuelLevel + vehicleConditions + customerItems + firmas. Línea 150: delivery: "deliverySignatureDataUrl" mientras tab-reception-delivery.tsx y el portal leen customerSignatureDelivery: BUG de campo distinto. ReceptionDetails.fuelLevelMap usa claves 'Vacío','1/8',...,'Lleno' pero el formulario usa <Input type="range" min=0 max=8> que guarda '0'-'8': la barra siempre marca 0% (probable, no probado en ejecución).
- **Arreglo propuesto:** Reemplazar la pestaña mecánica por 'Carrocería y pintura' (piezas, antes/después, etapa) y apagar SafetyChecklist/GuidedInspectionWizard tras un flag, no borrarlos (la mecánica vuelve). Arreglar el nombre del campo de firma de entrega y el mapa de combustible.
- **Nota del verificador:** Correcto: en la línea 150 usar customerSignatureDelivery. Corregir el mapa de combustible en el mismo paso en que se publique fuelLevel.

### PIVOT-22 · bajo · tipo
- **Dónde:** `src/lib/forms/service-form.ts (src/lib/forms.ts / service-form)`
- **Qué:** serviceItemSchema es passthrough y serviceFormSchema no tiene serviceType de nivel superior ni campos de carrocería. photoReportSchema tiene category: 'reception'\|'service'. ServiceRecord y ServiceItem tienen [k:string]:any (campos extra no rompen el build). Vehicle.color existe; no hay código de pintura.
- **Arreglo propuesto:** Añadir al esquema (opcionales, para compatibilidad): serviceLine, ítems con panel/tratamiento/promoApplied/listPrice, promisedDeliveryDate, promisedBusinessDays, promiseStartedAt, bodyworkStage, stageLog[]. Añadir categorías de foto 'before'\|'after' y panel por foto. Opcional: Vehicle.paintCode/colorName.

### PIVOT-23 · bajo · decision
- **Dónde:** `src/lib/body-panels.ts (nuevo)`
- **Qué:** Cotización por pieza no existe. serviceTypes ({name, estimatedHours, description}, escribible solo por superadmin, CRUD en service-types-content.tsx) es el único catálogo y se pensó para trabajos mecánicos.
- **Arreglo propuesto:** Crear BODY_PANELS const (cofre, puerta delantera/trasera izq/der, salpicadera, defensa delantera/trasera, toldo, cajuela, costado, espejo, etc.). El ítem de servicio guarda panel + tratamiento (enderezado, pintura, enderezado y pintura, pulido) y la promo $2,000 se aplica por pieza (PROMO.pricePerPanelMXN), con precio de lista editable. Decidir si $2,000 incluye IVA: hoy los precios incluyen 16% y TicketContent calcula subtotal = total/1.16 y Facturapi usa tax_included:true.
- **Nota del verificador:** Correcto. La pieza tiene que ir en la descripción del ítem, que hoy se sobrescribe (PIVOT-20): arreglar eso primero. Facturapi usa item.name como descripción del concepto (facturapi.ts:123).

### PIVOT-24 · bajo · funcion
- **Dónde:** `src/lib/business-days.ts (nuevo)`
- **Qué:** No existe lógica de días hábiles ni festivos: grep de businessDays\|holiday\|festivo\|promisedDate\|deliveryDeadline en src/ y functions/src sin resultados. date-fns ^4.4.0 y date-fns-tz ^3.2.0 instalados; node_modules/date-fns/addBusinessDays.d.ts existe. Zona horaria America/Mexico_City (Durango es hora Central, no requiere cambio). El taller opera sábado 8:30-13:30 (AppointmentScheduler.tsx:27-34).
- **Arreglo propuesto:** Helper puro (functions/ no puede importar de src): addBusinessDays con lista de festivos oficiales LFT art. 74 (1 ene, primer lunes de feb, tercer lunes de mar, 1 may, 16 sep, tercer lunes de nov, 25 dic, y 1 oct cada 6 años, siguiente 2030) más cierres propios del taller en workshopConfig. Decidir si el sábado cuenta. Con pruebas unitarias de casos frontera (puente, fin de año). Persistir promisedDeliveryDate al pasar a En Taller y mostrar contador en lista y portal.
- **Nota del verificador:** Correcto. La lista de festivos es contenido legal y no se puede verificar desde el repo. El horario de sábado 8:30-13:30 sale del JSON-LD (layout.tsx:139-140); el agendador solo ofrece 8:30.

### PIVOT-25 · medio · bloque
- **Dónde:** `src/app/(app)/servicios/[id]/components/PhotoReportTab.tsx`
- **Qué:** La captura de fotos existe: PhotoReportTab/PhotoUploader suben a Storage service-photos/{serviceId}/{Date.now()}_{safeName}.jpg y guardan URLs en serviceRecords.photoReports[].photos[]. PhotoUploader default 3 fotos (PhotoReportTab pasa 10), usa capture="environment" (fuerza cámara, bloquea galería) y optimizeImage(file,1280). storage.rules: lectura pública, escritura autenticada, <10 MB, image/*. PhotoReportContent en ServiceSheetContent:1170 usa report.id y report.description, pero el formulario escribe title y no hay id. El PhotoReportModal en servicios/[id]/page.tsx:641 se renderiza con isPhotoModalOpen y setIsPhotoModalOpen nunca se llama (código muerto).
- **Arreglo propuesto:** Añadir etiqueta antes/después y pieza por foto; quitar capture="environment" o permitir galería; subir el tope por reporte. Corregir PhotoReportContent (title/id). Sincronizar a publicServices solo fotos 'before/after' (las URLs ya son públicas por regla de Storage). Borrar PhotoReportModal si grep confirma que no hay otro uso.
- **Nota del verificador:** Correcto. Al añadir antes/después, filtrar fields por category. Si se renombra el rol Técnico, storage.rules:20 tiene que cambiar o esas cuentas no podrán subir fotos.

### PIVOT-26 · bajo · bloque
- **Dónde:** `src/components/shared/ServiceSheetContent.tsx:310`
- **Qué:** StatusCard (310-325) con variantes por subStatus mecánico; nextServiceInfo (354-429); ReceptionDetails (960-1006); SafetyChecklistDisplay (1014-1168, checklist mecánico); OriginalQuoteContent. No hay aviso de promo ni fecha compromiso.
- **Arreglo propuesto:** En /s/[id]: tarjeta de etapa con la lista BODYWORK_STAGES (línea de progreso), fecha compromiso con aviso 'Entrega en 7 días hábiles o menos', galería antes/después y desglose por pieza. Ocultar nextServiceInfo y SafetyChecklistDisplay con el flag de mecánica.

### PIVOT-27 · bajo · bloque
- **Dónde:** `src/components/shared/mileage-service-card.tsx`
- **Qué:** Tarjeta 'Próximo Servicio' (+6m/+12m/+5k/+10k), reutilizada como NextServiceInfoCard en PaymentDetailsDialog.tsx:144 (isCompletionFlow). TicketContent.tsx:225-242 'PRÓXIMO SERVICIO'. ServiceSheetContent 'Próximo Servicio'.
- **Arreglo propuesto:** Apagar por flag (serviceLine) en los cuatro sitios; no borrar mientras la mecánica deba volver. Comprobar que PaymentDetailsDialog no exija el campo al completar.
- **Nota del verificador (el arreglo propuesto NO basta):** Son cinco sitios, no cuatro: falta vehiculos/[id]/page.tsx.

### PIVOT-28 · bajo · texto
- **Dónde:** `src/app/(app)/listadeprecios/page.tsx:144`
- **Qué:** Líneas 144 y 148: 'cotizaciones automáticas vía IA' y badge 'IA activa · N grupo(s)': texto sobrante de la IA retirada (17-sep-2026), contradice la regla del proyecto. PricingGroup, aceites y refacciones solo los consumen listadeprecios e inventory.service. app-sidebar.tsx:73 'Lista de Precios'.
- **Arreglo propuesto:** Quitar el texto de IA ya. Ocultar el ítem del menú con el flag de mecánica o sustituirlo por una tabla de precio por pieza (PIVOT-23).

### PIVOT-29 · bajo · regla
- **Dónde:** `src/components/shared/AppointmentScheduler.tsx:27`
- **Qué:** Horarios: L-V 8:30 y 13:30, sábado 8:30, domingo bloqueado. agenda/*: TIME_SLOTS ["08:30","13:30"], 'Ronda 8:30/13:30', ocupación validApptsCount * 10. WorkshopAppointment.timeSlot: '08:30' \| '13:30' y source?: 'platform' \| 'whatsapp'. scheduleAppointmentAction (s/actions.ts) crea appointmentStatus 'Sin Confirmar'.
- **Arreglo propuesto:** Mover horarios y capacidad a BUSINESS/workshopConfig; la capacidad de carrocería se mide en piezas o vehículos en taller, no en citas de 10 por ronda. 'whatsapp' como source es dato histórico: no se reintroduce el bot.
- **Nota del verificador:** WorkshopAppointment no es dato histórico en el código, es un tipo sin usos: borrarlo.

### PIVOT-30 · medio · archivo
- **Dónde:** `src/app/(app)/flotilla/`
- **Qué:** Módulo flotilla a eliminar por completo. Superficie conocida: rutas bajo src/app/(app)/flotilla/*; src/lib/services/rental.service.ts; personnel.service.ts (drivers, assignVehicleToDriver); src/lib/utils.ts:32 calculateDriverDebt; cash.service.ts:60 filtra relatedType==='Flotilla'; administracion/hooks/use-admin-data.ts:56-57 FLOTILLA_TYPES; dashboard/page.tsx:19,48,64,123,179,305 (PaymentDialog de flotilla, 'Pago Flotilla', conductores); opciones/components/config-mantenimiento-content.tsx:277-292,437,483-504 (integridad y sync de flota); vehiculos/components/vehicle-form.tsx:81-84 (switch 'Flotilla'), vehicle-dialog.tsx, schemas/vehicle-form-schema.ts:29-37; app-sidebar.tsx:87-93 (grupo Flotilla), 305 y 347-356 (labels de bottom-nav), línea 72 permisos ['vehicles:view','vehicles:manage','fleet:view']; src/lib/permissions.ts:77-88 (grupo fleet); usePermissions.ts:32-36 (mapa fleet:*, rentals:*); placeholderAppRoles con fleet:*; types: Driver, RentalPayment, DailyRentalCharge, ManualDebtEntry, VehicleExpense, OwnerWithdrawal, Fine, FineCheck, Paperwork y campos de Vehicle (isFleetVehicle, dailyRentalCost, assignedDriverId...); payment-receipt.tsx:28 (teléfono fijo); documents-tab.tsx DriverContract/OwnerContract; /api/contracts/lease (route.ts, lease-text-es.ts, types.ts, LeasePdf.tsx; grep de '/api/contracts' sin llamadores: muerto).
- **Arreglo propuesto:** Borrar por capas, de hoja a raíz, con tsc verde en cada paso: (1) UI y rutas; (2) servicios y hooks; (3) types y permisos; (4) functions. Requiere un grep final de 'fleet\|flotilla\|rental\|driver\|conductor' para barrer restos. Antes de borrar datos, decidir si se archiva la información financiera histórica (ver decisions_needed).
- **Nota del verificador (el arreglo propuesto NO basta):** El plan tal como está rompe cosas: (1) Cambiar vehiculos/[id]/page.tsx:188 y 193 a vehicles:manage y vehicles:delete antes de quitar el grupo fleet. Si no, Editar y Eliminar desaparecen para todos, Superadmin incluido, y tsc no lo detecta. (2) No barrer FLOTILLA_TYPES de use-admin-data.ts:56-57 y 175: ese filtro saca de los cortes del taller las transacciones históricas de flotilla. (3) 'Integridad Flotilla' y 'Sincronizar Estados de Flotilla' (config-mantenimiento-content.tsx:279-323) recorren todos los vehicles y sincronizan lastServiceDate: son herramientas del taller con mal nombre. Renombrarlas, no borrarlas. (4) Quitar chatMetaLink obliga a tocar vehicle-info-card.tsx:60. (5) Incluir format.ts y @react-pdf/renderer.

### PIVOT-31 · medio · funcion
- **Dónde:** `functions/src/index.ts`
- **Qué:** Solo exporta el cron generateDailyRentalCharges (diario 15:00 America/Mexico_City, genera dailyRentalCharges por conductor con vehicle.dailyRentalCost). firebase.json y firestore.indexes.json tienen índices de dailyRentalCharges, rentalPayments, manualDebts, drivers (y spaAppointments, sin relación con el negocio).
- **Arreglo propuesto:** Desactivar el cron en el MISMO ship en que se borra el código: al borrar la función, firebase deploy la elimina de producción. Quitar los índices de flotilla de firestore.indexes.json (y revisar spaAppointments). Recompilar functions/lib y verificar typecheck:functions.
- **Nota del verificador (el arreglo propuesto NO basta):** Es falso que firebase deploy borre la función al quitarla del código, tal como corre el ship (sin --force). Lo medí en firebase-tools 15.34.0, lib/deploy/functions/prompts.js:53-85: pregunta con default: false; si se contesta que no, el deploy sigue y el cron se queda vivo. En modo no interactivo, aborta. Con los índices pasa lo mismo (lib/firestore/api.js:84-104). Hay que contestar Yes o correr firebase functions:delete generateDailyRentalCharges --project ranoro-jm8l0. Recompilar functions/lib.

### PIVOT-32 · bajo · funcion
- **Dónde:** `functions/src/dashboard.ts:143`
- **Qué:** `const type = s.serviceType \|\| 'Servicio General';`. serviceFormSchema no tiene serviceType de nivel superior (el tipo está en serviceItems[].name), así que la gráfica por tipo probablemente colapsa siempre en 'Servicio General' (inferencia, no probado contra datos reales). functions/lib/dashboard.js es el compilado y está en el árbol con cambios.
- **Arreglo propuesto:** Agrupar por tipo/pieza de los ítems (o por serviceLine) y recompilar lib. Verificar contra un documento real de producción antes de darlo por bug.
- **Nota del verificador:** Correcto. Recompilar functions/lib/dashboard.js, que ya cambió en el árbol (mtime 02:44:09).

### PIVOT-33 · bajo · texto
- **Dónde:** `src/components/shared/documents-tab.tsx:55`
- **Qué:** Líneas 55, 96, 126: 'En la ciudad de Aguascalientes, Ags.' en DriverContract, OwnerContract y PersonnelContract; los tres incluyen '(Pendiente de insertar cláusulas completas del contrato oficial.)'. PersonnelContract (usado en personal/[id]) sobrevive a la eliminación de flotilla. lease-text-es.ts:56 'tribunales ... Aguascalientes' y route.ts:57 place default 'Aguascalientes, Aguascalientes' son de flotilla.
- **Arreglo propuesto:** Cambiar PersonnelContract a Durango con BUSINESS.city y completar o retirar el marcador 'Pendiente de insertar cláusulas'. Borrar DriverContract/OwnerContract y el lease con flotilla.

### PIVOT-35 · medio · funcion
- **Dónde:** `src/lib/server/facturapi.ts`
- **Qué:** createSatInvoice: payment_method 'PUE'; productos 78181500/E48 para servicios y 01010101/H87 para ventas; en customer.address solo el zip del cliente; NO envía lugar de expedición ni domicilio del emisor. getFacturapiClient lee settings/billing (liveSecretKey/testSecretKey) y cae a 'mock' si falta. Por tanto el CP de expedición y el domicilio del emisor NO están en el repo: viven en la organización de Facturapi (panel externo). No pude confirmar desde el repo cómo Facturapi toma el lugar de expedición (el d.ts del SDK solo lo menciona en una opción de visualización): no verificado.
- **Arreglo propuesto:** Acción fuera del código: actualizar en el panel de Facturapi el domicilio y el CP de expedición (sucursal) a Durango, y verificar con una factura de prueba en sandbox; si el domicilio fiscal ante el SAT cambia, tramitar el aviso de cambio. Revisar si 78181500 (mantenimiento de vehículos) es la clave correcta para enderezado/pintura y 01010101/H87 para ventas. Agregar, si se quiere, un campo de verificación en settings/billing.
- **Nota del verificador:** Correcto: es una acción fuera del código, con prueba en sandbox. El riesgo del modo mock y test va aparte, en missed.

### PIVOT-36 · bajo · funcion
- **Dónde:** `src/app/(public)/facturar/actions.ts`
- **Qué:** validateInvoicingWindow: 48 h, mismo mes, fin de mes 20:00 CDMX; idempotencia por invoiceId (no re-timbra). layout.tsx:6 descripción 'servicio en Ranoro'. ServiceSheetContent 879-882 repite '48 horas' y '$250.00 MXN'. Los servicios pasan por tax_included:true con IVA 16% (src/lib/money.ts).
- **Arreglo propuesto:** No requiere cambio por el pivot salvo copy. Centralizar la política 48 h en una constante para que portal y action no diverjan. Dead code: billing.service.ts (findTicket) tiene como única referencia a billingService su propia definición y un comentario en invoices-list-tab.tsx:4; borrar tras repetir el grep. src/ai/flows/billing-flow.ts figura como borrado en git y src/ai/** está vacío: confirmar que no quedan imports.
- **Nota del verificador:** Centralizar la política en una constante que lean actions.ts:71, layout.tsx:6, page.tsx:225 y 376 y ServiceSheetContent.tsx:879 y 882. Quitar el comentario de invoices-list-tab.tsx:4 y la mención a billing.service.ts en AGENTS.md (17 y 31).

### PIVOT-37 · bajo · dato
- **Dónde:** `firestore.rules:257`
- **Qué:** workshopConfig: lectura pública y escritura superadmin (257-260). settings/whatsapp-agent sigue excluido del comodín de settings (guarda credenciales del bridge). serviceTypes: escritura solo superadmin. publicServices: copia desnormalizada sin login.
- **Arreglo propuesto:** No quitar la exclusión de whatsapp-agent. Si se añaden campos a workshopConfig o publicServices, no hace falta cambio de reglas (la regla es por documento). Quitar bloques de colecciones de flotilla solo cuando la data esté archivada o descartada.

### PIVOT-38 · bajo · dato
- **Dónde:** `scripts/seed-pivot-carroceria.ts (nuevo)`
- **Qué:** Datos mínimos de producción para arrancar: (a) workshopConfig/main con identidad de Durango y flags {serviceLine:'carroceria', features:{mecanica:false}}; (b) serviceTypes nuevos: 'Enderezado y pintura', 'Pintura', 'Enderezado', 'Pulido', 'Valuación'; (c) lista de piezas y precio de promo. Los serviceRecords existentes sin serviceLine se tratan como mecánica (legado). Hay un script con projectId fijo 'ranoro-5b4f3' (scripts/fix-roles-permissions.ts:13), distinto del proyecto real ranoro-jm8l0: no usarlo de plantilla.
- **Arreglo propuesto:** Script con --dry-run por defecto e imprimiendo el diff; solo escribe con --apply. Autoría 'Cambios de Claudio' / 'claudio' en createdByName/UpdatedByUid, userEmail ''. Idempotente (set con merge, ids deterministas). Leer el projectId de .firebaserc, no hardcodearlo. El dueño lo ejecuta contra producción: no correrlo desde el agente.
- **Nota del verificador:** Correcto: dry-run por defecto, --apply, autoría claudio / 'Cambios de Claudio' y projectId leído de .firebaserc. Borrar fix-roles-permissions.ts; no basta con no usarlo de plantilla.

### PIVOT-39 · medio · permiso
- **Dónde:** `src/lib/permissions.ts:77`
- **Qué:** Grupo de permisos fleet (77-88); usePermissions.ts:32-36 mapea fleet:* y rentals:*; placeholderAppRoles (constants/app.ts:62-106) incluye fleet:*; roles reales en Firestore (appRoles) conservan esos permisos. Rol 'Técnico' y colores de rol en personal/* y usuarios/*.
- **Arreglo propuesto:** Quitar el grupo fleet de código; los appRoles de Firestore tendrán permisos huérfanos inofensivos pero hay que limpiarlos con el script (dry-run) o ignorarlos. Revisar el nombre del rol 'Técnico' (¿pintor, hojalatero?) según decida el dueño.
- **Nota del verificador (el arreglo propuesto NO basta):** Quitar el grupo fleet rompe vehiculos/[id]/page.tsx:188 y 193 para todos, Superadmin incluido. Quitar la entrada heredada 'fleet:manage' deja sin vehicles:view ni vehicles:manage a los roles viejos: mejor mapearla solo a vehicles:*. Renombrar 'Técnico' obliga a cambiar firestore.rules:45 y 50, storage.rules:20, src/lib/server-auth.ts:8 (VALID_ROLES) y types:12. Si no, el rol renombrado pierde lectura, subida de fotos y Server Actions.

### PIVOT-40 · bajo · texto
- **Dónde:** `src/app/(app)/ticket/components/WhatsAppSendModal.tsx:78`
- **Qué:** Mensaje prellenado (78-93): 'Aquí te envío el ticket de tu servicio para tu *${vehicleName}*...' con api.whatsapp.com/send. Otros prellenados: sales-tab.tsx:119, nueva-venta/page.tsx:297, vehicle-info-card.tsx:59-62 (wa.me/52${digits}), vehiculos/[id]/page.tsx:141-147. Son enlaces wa.me manuales, permitidos por la regla del proyecto; no son el bot retirado.
- **Arreglo propuesto:** Solo texto: sustituir por plantillas de carrocería (aviso de etapa, fecha compromiso) usando toWaMe. No reintroducir envíos automáticos.
- **Nota del verificador:** Correcto. vehicle-info-card.tsx:60 depende de chatMetaLink, un campo de flotilla: al quitarlo del tipo hay que cambiar esa línea.

### PIVOT-41 · bajo · dependencia
- **Dónde:** `package.json`
- **Qué:** date-fns ^4.4.0 y date-fns-tz ^3.2.0 presentes; addBusinessDays disponible. No se requiere dependencia nueva para días hábiles. functions/ tiene su propio package.json y no comparte src.
- **Arreglo propuesto:** No añadir librerías. Si un cron necesita festivos, duplicar la lista en functions/src o leerla de workshopConfig.

### PIVOT-V01 · alto · permisos / riesgo del fix
- **Dónde:** `src/app/(app)/vehiculos/[id]/page.tsx:188`
- **Qué:** Los botones Editar y Eliminar del detalle de vehículo dependen de fleet:edit y fleet:delete. Si se quita el grupo fleet como proponen PIVOT-30 y PIVOT-39, desaparecen para todos, Superadmin incluido, y tsc no lo detecta.
- **Arreglo propuesto:** Cambiar 188 y 193 a vehicles:manage y vehicles:delete antes de quitar el grupo fleet. Mapear el permiso heredado 'fleet:manage' solo a vehicles:*.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V02 · medio · portal / dato incorrecto
- **Dónde:** `src/components/shared/ServiceSheetContent.tsx:102`
- **Qué:** El encabezado del portal muestra la fecha de hoy en vez de la del servicio, porque buildPublicData no publica serviceDate.
- **Arreglo propuesto:** Publicar serviceDate en buildPublicData, junto con lo que propone PIVOT-17.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V03 · medio · script destructivo obsoleto
- **Dónde:** `scripts/fix-roles-permissions.ts:32`
- **Qué:** El script reescribe appRoles sin dry-run con un mapa viejo. Si se corre contra producción, convierte vehicles:manage en permisos fleet:* y borra 10 permisos vigentes de todos los roles salvo Superadmin.
- **Arreglo propuesto:** Borrar el script. Si hace falta una migración, rehacerla con dry-run, --aplicar y la lista tomada de permissions.ts.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V04 · medio · fotos
- **Dónde:** `src/app/(app)/servicios/components/PhotoReportTab.tsx:49`
- **Qué:** PhotoReportTab no filtra por category. Recepción y la pestaña de servicio muestran y editan el mismo arreglo de fotos, y la galería antes/después que planea PIVOT-25 heredaría el problema.
- **Arreglo propuesto:** Filtrar fields por category y conservar el índice original para remove.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V05 · medio · config del taller
- **Dónde:** `src/app/(app)/opciones/components/config-taller-content.tsx:54`
- **Qué:** En la configuración del taller no se puede borrar un campo. El limpiador local descarta los valores vacíos y la escritura usa merge, así que el valor viejo se queda, por ejemplo el de Aguascalientes.
- **Arreglo propuesto:** Mandar deleteField() para los campos vacíos, o escribir sin merge el documento completo validado.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V06 · medio · roles / riesgo del fix
- **Dónde:** `firestore.rules:45`
- **Qué:** El nombre del rol 'Técnico' está fijo en reglas y código del servidor. Si se renombra, como sugiere PIVOT-39, ese rol pierde acceso.
- **Arreglo propuesto:** Cambiar los cuatro sitios en el mismo ship que renombra el rol.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V07 · bajo · mantenimiento
- **Dónde:** `src/app/(app)/opciones/components/config-mantenimiento-content.tsx:286`
- **Qué:** 'Integridad Flotilla' revisa un campo ownerId que nada escribe, así que reporta todos los vehículos como sin dueño. Además estas herramientas cubren a todos los vehículos del taller, no solo a la flotilla.
- **Arreglo propuesto:** Renombrarlas como herramientas de vehículos, validar con ownerName u ownerPhone, y no borrarlas junto con la flotilla.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V08 · bajo · flotilla omitida
- **Dónde:** `src/lib/services/inventory.service.ts:297`
- **Qué:** Hay restos de flotilla que el mapa no lista: onFleetVehiclesUpdate, la exportación de rental.service, la prop rentalPayment y un listener de caja que nadie usa.
- **Arreglo propuesto:** Borrarlos en la capa 'servicios y hooks' del PIVOT-30.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V09 · bajo · dependencia muerta
- **Dónde:** `src/lib/contracts/format.ts:1`
- **Qué:** Al borrar el contrato de arrendamiento quedan huérfanos format.ts y la dependencia @react-pdf/renderer, que el mapa no lista.
- **Arreglo propuesto:** Borrar la carpeta src/lib/contracts y src/app/api/contracts, y quitar la dependencia del package.json.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V10 · bajo · mecánica / próximo servicio
- **Dónde:** `src/app/(app)/vehiculos/[id]/page.tsx:296`
- **Qué:** Hay un quinto sitio de 'Próximo Servicio' que PIVOT-27 no cuenta.
- **Arreglo propuesto:** Apagarlo con el mismo flag de mecánica.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V11 · bajo · redundancia IVA
- **Dónde:** `src/app/(app)/punto-de-venta/nueva-venta/page.tsx:205`
- **Qué:** El IVA de 16% está escrito a mano en 6 sitios además del que cita el mapa.
- **Arreglo propuesto:** Importar IVA_RATE de src/lib/money.ts.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V12 · bajo · redundancia de copy
- **Dónde:** `src/app/(public)/facturar/page.tsx:225`
- **Qué:** La política de 48 horas y $250 se repite en más sitios de los que lista el mapa.
- **Arreglo propuesto:** Una sola constante de política de facturación.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V13 · bajo · sitio público
- **Dónde:** `src/app/(public)/landing/ContactModal.tsx:37`
- **Qué:** El borrado de la landing omite ContactModal.tsx y AnimatedDiv.tsx, y quedan otros restos en el sitio público.
- **Arreglo propuesto:** Borrar los 11 archivos de landing/ y corregir esos textos.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V14 · bajo · código muerto
- **Dónde:** `src/types/index.ts:590`
- **Qué:** Hay tipos y constantes sin ningún uso.
- **Arreglo propuesto:** Borrarlos.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V15 · bajo · artefactos huérfanos
- **Dónde:** `functions/lib/inventory.js:1`
- **Qué:** En functions/lib hay dos archivos compilados versionados que no corresponden a ningún fuente y que no se cargan.
- **Arreglo propuesto:** Borrarlos al recompilar lib.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V16 · bajo · documentación
- **Dónde:** `AGENTS.md:3`
- **Qué:** AGENTS.md describe el negocio anterior y archivos que ya no existen. Hay que actualizarlo con el pivote.
- **Arreglo propuesto:** Hacer una actualización quirúrgica al cerrar el corte del pivote.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V17 · bajo · WhatsApp / flotilla
- **Dónde:** `src/app/(app)/servicios/components/cards/vehicle-info-card.tsx:60`
- **Qué:** El enlace de WhatsApp del cliente usa un campo de flotilla y siempre antepone 52.
- **Arreglo propuesto:** Usar toWaMe y dejar de depender de chatMetaLink.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V18 · medio · incidental (no es del pivote)
- **Dónde:** `src/app/(app)/servicios/[id]/page.tsx:124`
- **Qué:** En /servicios/nuevo la página se cree en modo edición. Muestra 'Editar Cotización #', el botón de borrar de Superadmin, el aviso 'Cambios Guardados Exitosamente', registra en auditoría 'Editar/Actualizó' en lugar de una creación y nunca abre el diálogo de compartir.
- **Arreglo propuesto:** isEditMode = !!serviceId && serviceId !== 'nuevo', y quitar el import redirect que no se usa en nuevo/page.tsx.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V19 · medio · incidental (depende de la configuración)
- **Dónde:** `src/lib/server/facturapi.ts:74`
- **Qué:** Si settings/billing no tiene clave, /facturar responde con éxito una factura falsa y guarda el invoiceId. La idempotencia bloquea después el CFDI real. Si falta la clave live, timbra con la clave de prueba.
- **Arreglo propuesto:** En producción, fallar si no hay clave live en lugar de simular.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V20 · bajo · incidental
- **Dónde:** `src/lib/services/service.service.ts:326`
- **Qué:** completeService escribe los pagos en el documento público, que se lee sin login, y no copia nextServiceInfo.
- **Arreglo propuesto:** No publicar payments y sí publicar nextServiceInfo si la mecánica sigue encendida.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### PIVOT-V21 · bajo · incidental
- **Dónde:** `src/app/(app)/servicios/components/cards/service-list-card.tsx:203`
- **Qué:** El ícono de estado en la lista siempre sale como el genérico.
- **Arreglo propuesto:** Renderizar el componente de lucide directamente.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.


## WEB — Mapa del sitio público (66)

### WEB-01 · bajo · ruta
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/page.tsx:5`
- **Qué:** La home `/` es `"use client"` entera y solo compone 9 secciones de `./landing/*`. Al ser client no puede exportar `metadata` y hereda todo del layout raíz. Comentario de línea 3 "landing/page.tsx sirve /landing" es falso: ese archivo no existe (Glob de `(public)/**` solo lista componentes en `landing/`).
- **Arreglo propuesto:** Reemplazar por server component en el nuevo grupo `(site)`, con `export const metadata` propio. Borrar este archivo en el mismo paso en que se crea la home nueva (hay conflicto de ruta `/`).
- **Nota del verificador:** Es correcto borrarlo en el mismo paso: `(site)/page.tsx` y `(public)/page.tsx` resolverían los dos a `/`.

### WEB-02 · bajo · ruta
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/next.config.mjs:6`
- **Qué:** `{ source: "/landing", destination: "/", permanent: true }` es lo único que atiende `/landing`. No hay `landing/page.tsx`.
- **Arreglo propuesto:** CONSERVAR el redirect permanente. Corregir AGENTS.md (línea 45, "`/` (landing, = `/landing`)") para decir que `/landing` redirige a `/`.

### WEB-03 · alto · bloque
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(app)/AppClientLayout.tsx:62`
- **Qué:** BUG DEMOSTRADO: `<Toaster />` solo se monta aquí (grep de `Toaster` en `src` da únicamente AppClientLayout.tsx:10,62 y la definición). `useToast` se usa en `(public)/facturar/page.tsx:51` (toast de error "Error al Facturar" en línea 132, "Ticket Encontrado" en 90), `(public)/s/[id]/page.tsx:117,230` (firma, cita, errores) y `login/page.tsx:18,41`. En esas rutas no hay Toaster: el usuario no ve nada. En `/facturar`, si falla el timbrado, `setIsSubmitting(false)` y el cliente se queda sin mensaje.
- **Arreglo propuesto:** Montar `<Toaster />` en el layout del grupo `(site)` (para `/facturar`) y en el del portal (`/s/[id]`, `/login`). O reemplazar los toasts de `/facturar` por `Alert` inline (ya existe `error` state para búsqueda).
- **Nota del verificador:** Un solo <Toaster/> en el layout raíz cubre todas las rutas públicas, también /login y /legal, que están fuera de (public). Si se monta ahí, hay que quitarlo de AppClientLayout para no duplicar toasts. En /facturar conviene además un Alert dentro del diálogo. Hay que corregir que AppointmentScheduler cierre el diálogo cuando falla.

### WEB-04 · medio · bloque
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/layout.tsx:17`
- **Qué:** Metadata global de Aguascalientes aplicada a TODAS las rutas: title "Ranoro Taller en Aguascalientes \| Mecánica, Hojalatería y Pintura" (línea 22), description (26), keywords "taller mecánico Aguascalientes", "frenos", "suspensión", "mecánica rápida" (28-35), openGraph.title/alt (64,72), twitter (78). `alternates.canonical: "/"` global (línea 40) hace que cualquier página sin canonical propio se declare duplicada de la home (los hijos `/facturar` y `/legal/*` sí lo sobrescriben, pero `/login` y `/s/*` no).
- **Arreglo propuesto:** Dejar en el layout raíz solo `metadataBase`, `applicationName`, robots por defecto y viewport. Mover title/description/OG/keywords de negocio a las páginas del grupo `(site)`. Quitar `canonical: "/"` global y `alternates.languages` redundantes (es-MX, es y x-default apuntando a la misma URL).
- **Nota del verificador:** Cuando se quite el OG del layout raíz, cada página del sitio tiene que declarar un openGraph completo (con url), porque el del hijo reemplaza el objeto entero.

### WEB-05 · medio · bloque
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/layout.tsx:93`
- **Qué:** El JSON-LD `@graph` (WebSite + AutoRepair) se renderiza en el `<body>` del layout raíz (líneas 177-180), por lo que sale en `/login`, `/acceso-denegado`, `/s/[id]` (página con PII) y `/facturar`. Datos de Aguascalientes: `telephone` "+524491425323" (111), address "Av. de la Convención de 1914 Sur #1421…" (116-121, postalCode 20267), `geo` 21.8741344/-102.302198 (123-127), `areaServed` Aguascalientes (128), horarios L-V 08:30-17:30 y Sáb 08:30-13:30 (129-142), `priceRange "$$"`, `hasOfferCatalog` con 8 servicios de mecánica y "Servicio a Flotillas" (147-168), Cambio de Aceite price 799 (155-159).
- **Arreglo propuesto:** Eliminar del layout raíz. Reemplazar por un componente servidor `<BusinessJsonLd/>` en `(site)` alimentado por `business.ts`: AutoBodyShop con dirección de Durango, Offer de $2,000 MXN por pieza y entrega en 7 días hábiles, sin flotillas ni mecánica, sin geo ni horario hasta confirmar. No inventar C.P., teléfono ni horario.
- **Nota del verificador:** AutoBodyShop es un tipo válido de schema.org (subtipo de AutomotiveBusiness). El Offer de $2,000 depende de WEB-D1.

### WEB-06 · bajo · bloque
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/layout.tsx:6`
- **Qué:** Fuente Inter cargada en el layout raíz y aplicada a `<body>` (línea 175) para app y sitio. `globals.css:60` define `--font-headline: 'Inter Tight', sans-serif`, pero Inter Tight no se carga en ningún lado y `font-headline` no se usa (grep sin resultados fuera de la definición). Además `<html suppressHydrationWarning>` (174) solo se justifica por next-themes, que únicamente se monta en el panel.
- **Arreglo propuesto:** Cada layout de grupo carga su propia fuente con `next/font` y variable CSS (el sitio puede usar una display font de marca; el panel conserva Inter). Eliminar `--font-headline`. Mantener `suppressHydrationWarning` solo si el panel lo necesita.
- **Nota del verificador:** `rg setTheme src` → 0, y ThemeProvider no pasa attribute="class" (next-themes usa data-theme por defecto), mientras que globals.css:3 define dark como `.dark *`. Por eso ninguna variante `dark:` se activa nunca: 57 en src, incluidas las de /facturar y legal. Además ThemeProvider.tsx:8-15 parchea console.error de forma global. Al separar los layouts, conviene evaluar retirar next-themes.

### WEB-07 · bajo · archivo
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/globals.css:1`
- **Qué:** Un solo CSS (Tailwind v4 CSS-first, no hay `tailwind.config.*`; `postcss.config.mjs` + `@tailwindcss/postcss`) compartido por panel y sitio. Mezcla: tokens shadcn (`--primary: 3 70% 37%` = #a2231d, `--background: 0 0% 96%`), tokens sidebar solo del panel (44-51, 257-265, 300-307), utilidades de impresión del panel (119-169, 333-336, 370-390), estilos de `react-calendar` (185-217) y utilidades de landing (`animate-marquee-left/right`, 110-117, keyframes 325-332). La landing y el panel comparten paleta roja #a2231d, por lo que cualquier cambio de token afecta a ambos.
- **Arreglo propuesto:** Mantener `globals.css` para Tailwind, tokens base del panel y utilidades de impresión. Crear `(site)/site.css` con tokens propios (`--site-*`) y animaciones del sitio. Al borrar el landing, eliminar `animate-marquee-left/right` y sus keyframes `marquee-left/right`.

### WEB-08 · bajo · bloque
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/globals.css:98`
- **Qué:** Utilidades CSS sin usos: `text-shadow` (98), `animate-fade-in-up` (102) con keyframes `fadeInUp` (317), `animate-scroll` (106) con keyframes `scroll` (321). Grep en `src` de `animate-scroll\|animate-fade-in-up\|text-shadow` solo encuentra las definiciones (y `text-shadow: none` dentro de `print-format-receipt`, que es CSS propio, no la utilidad). Además `WhyRanoroSection.tsx:33` usa `bg-grid-slate-100/[0.04]`, utilidad que no existe en Tailwind v4 ni en este CSS (no produce estilos).
- **Arreglo propuesto:** Borrar las tres utilidades y sus keyframes. La referencia `bg-grid-slate-100` desaparece con el landing.

### WEB-09 · bajo · dependencia
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/package.json:50`
- **Qué:** `framer-motion ^15.0.2` solo lo importan 5 archivos, todos del landing: `landing/AnimatedDiv.tsx`, `Header.tsx`, `FinalCta.tsx`, `ServicesSection.tsx`, `WhyRanoroSection.tsx` (grep `from 'framer-motion'` en `src`). Las demás secciones lo usan por `AnimatedDiv`. Tras borrar el landing queda sin uso.
- **Arreglo propuesto:** Después de borrar `(public)/landing/*`, verificar con grep que no hay importadores y quitar `framer-motion` de `package.json` (el usuario regenera el lock). No quitarlo antes: rompe el build.
- **Nota del verificador:** AGENTS.md:6 lista framer-motion en el stack: hay que actualizarlo en el mismo corte.

### WEB-10 · medio · dependencia
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/landing/WhyRanoroSection.tsx:4`
- **Qué:** `@iconify/react` con strings `prefix:name` (twemoji, logos, solar, lucide, simple-icons) y sin `addCollection`/`addIcon`/`addAPIProvider` en ningún archivo del repo (grep). Sin bundle offline, la librería descarga cada SVG desde la API pública de Iconify en tiempo de ejecución: dependencia de terceros en el camino crítico, parpadeo de iconos, filtración de IP del visitante a un tercero y fallo total sin red. Solo el landing ya instancia decenas (5 por tarjeta de testimonio x 24 tarjetas = 120 `Icon`). Usos fuera del landing: `login/page.tsx:10,115`, `components/shared/ServiceSheetContent.tsx:46,486,503,512,521,529`, y 4 archivos del panel.
- **Arreglo propuesto:** En el sitio nuevo usar `lucide-react` y SVG inline para marcas. Para `login` y `ServiceSheetContent` (que se conservan) migrar a lucide/SVG inline y dejar `@iconify/react` solo si el panel lo sigue usando; si no, retirar la dependencia.
- **Nota del verificador:** En ServiceSheetContent.tsx:497-530, los enlaces de Maps, WhatsApp, Facebook e Instagram son solo un icono y no tienen aria-label: si la API falla, quedan vacíos (ver WEB-V07).

### WEB-11 · medio · bloque
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/landing/AnimatedDiv.tsx:36`
- **Qué:** Rendimiento/LCP: `AnimatedDiv` y `StaggerContainer/StaggerItem` renderizan `initial={{opacity:0,y:50}}` / `variants.hidden`. En `HeroSection.tsx:32-57` el h1, el párrafo y los CTA van envueltos en StaggerItem, así que el texto del hero sale del SSR con `opacity:0` y no aparece hasta que carga y se hidrata framer-motion. El `Header` (`Header.tsx:27`) también inicia con `initial={{ y: -100 }}`. `viewport margin -10%` con `once` retrasa secciones. La imagen del hero sí usa `next/image` con `priority` y `sizes="100vw"` (HeroSection.tsx:17-25), pero el contenido LCP textual queda bloqueado por JS.
- **Arreglo propuesto:** El hero nuevo debe pintar texto e imagen en SSR sin estado inicial oculto. Animaciones de entrada solo con CSS y `prefers-reduced-motion`.

### WEB-12 · medio · texto
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/legal/privacidad/page.tsx:15`
- **Qué:** Los textos legales no describen un taller. Describen el SaaS "Ranoro: Sistema para Administración Inteligente de Talleres" (TyC `terminos/page.tsx:12-16,24`) con suscripciones, pagos Conekta (71-72 y privacidad 39,53), "usuarios en Latinoamérica" y licencia de software. El responsable es una persona física con otro domicilio: "Sara Pérez de Madero 212, Fracc. Francisco I. Madero, C.P. 34159, Durango, Dgo." (privacidad:15), distinto del nuevo "Catalino Herrera 205, Col. J. Guadalupe Rodríguez". Contactos `privacidad@ranoro.com` (80) y `contacto@ranoro.com` (terminos:120) en dominio `.com`, mientras el sitio es `ranoro.mx`. Conekta no aparece en el código del repo. El Anexo A de TyC promete garantía "90 días naturales o 1,000 km" (terminos:142) mientras el landing y llms.txt dicen "60 días o 1000 km". Última actualización "11 de julio de 2025" en ambos. Sin cookies reales: dice que puede usar Google Analytics, y el sitio no tiene analytics.
- **Arreglo propuesto:** Reescribir ambos documentos para un taller de enderezado y pintura: aviso de privacidad del responsable real (razón social, domicilio de Durango, correo vigente, finalidades: cotización, órdenes, facturación, fotos del vehículo, contacto por WhatsApp), TyC del servicio (garantía, plazos, abandono, cotización, anticipos). Decisión de negocio WEB-D4: razón social, RFC, correo, garantía vigente, política de almacenaje. No copiar cifras del Anexo A sin confirmar.
- **Nota del verificador:** La reescritura debe incluir src/lib/constants/legal-text.ts (GARANTIA e INGRESO), que se muestra y se firma en el portal.

### WEB-13 · bajo · archivo
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/legal/layout.tsx:27`
- **Qué:** Layout propio fuera del route group. Botón "Regresar al sitio" apunta a `/login` (línea 28), no al sitio. Footer: "© 2025 Ranoro: Sistema de Administracion Inteligente de Talleres" (49-50), año fijo. Usa `/login.jpg` como banner (36) con alt "Mecánico trabajando en un vehículo". Usa `prose` (typography) pero `@tailwindcss/typography` no está en `package.json`: la clase no produce estilos.
- **Arreglo propuesto:** Mover `legal/` a `(site)/legal/` con el header y footer del sitio nuevo. Estilar el contenido con clases propias (no `prose`) o instalar typography conscientemente.

### WEB-14 · bajo · asset
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/public/og.jpg`
- **Qué:** Imagen OG (1200x630 según metadata) con una llave sobre un overol rojo "RANORO" tapado parcialmente por la llave (se lee "RA_ORO") y un icono de Facebook/Instagram en la esquina. Es genérica de mecánica. Referenciada en `layout.tsx:69,81,109`. No hay OG por página.
- **Arreglo propuesto:** Reemplazar por una imagen nueva de enderezado y pintura con la promoción, y generar OG por página con `opengraph-image` o archivos estáticos. Actualizar `layout.tsx` (se mueve al grupo del sitio).

### WEB-15 · bajo · asset
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/public/home.jpg`
- **Qué:** Hero de la landing (`HeroSection.tsx:18`). Imagen 1536x1024 de un mecánico sonriente con overol "RANORO" y un auto rojo en elevador con el capó abierto: mecánica, no carrocería, y apariencia de imagen generada/stock. Único uso en el repo.
- **Arreglo propuesto:** Borrar al reemplazar el hero. Sustituir por foto real del taller de Durango o de piezas reparadas/pintadas. No inventar fotos: pedir material al dueño (WEB-D5).

### WEB-16 · bajo · asset
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/public/ranoro2.jpg`
- **Qué:** Logo cuadrado (2048x2048, RANORO blanco sobre rectángulo rojo, fondo gris). Cero referencias: grep de `ranoro2` en `src`, `functions`, configs y `.firebase` solo aparece en `.firebase/hosting.cHVibGlj.cache`, caché de un deploy antiguo de hosting.
- **Arreglo propuesto:** Borrar el archivo (o conservar como fuente de marca fuera de `public/`). El resto de assets: `ranoro1.jpg` solo lo usa `login/page.tsx:68`; `login.jpg` solo `legal/layout.tsx:36`; `ranoro-logo.png` en 10 sitios; `ranoro-logo-negro.png` en `layout.tsx:110` y `not-found.tsx:8`; `icon-192/512.png` en `manifest.ts`.

### WEB-17 · medio · dato
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/landing/TestimonialsSection.tsx:12`
- **Qué:** 12 testimonios con nombre de pila inventable ("Carlos M.", "Laura R."…) en un array literal, sin fuente verificable en el repo, presentados como "Casos de Éxito" y "lo dicen nuestros clientes" (línea 93). Cifras hardcodeadas: "4.7" estrellas (115), "7+" años (127), "11k+" servicios (132), "Ver +200 reseñas en Google" (108) con enlace `share.google/oBweULXW1ADrwdoY8` (106) que corresponde a la ficha de Aguascalientes. Footer repite "Más de 7 años" (Footer.tsx:27) y llms.txt "Más de 7 años de experiencia" (línea 3). Testimonios sobre mecánica (afinación, frenos, suspensión, eléctrico). Para un negocio que se muda y cambia de giro, publicar esto como si fueran del taller de Durango es riesgo de publicidad engañosa (PROFECO).
- **Arreglo propuesto:** No migrar nada de esto. Presentar solo reseñas reales con permiso y enlace verificable (WEB-D6). Sin `AggregateRating` en JSON-LD.

### WEB-18 · bajo · bloque
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/landing/TestimonialsSection.tsx:53`
- **Qué:** Accesibilidad: `MarqueeRow` duplica los testimonios (`[...items, ...items]`, línea 62) y los anima en CSS infinito (`animate-marquee-left/right`) sin pausa ni `prefers-reduced-motion` (grep de `reduced-motion` en `src` sin resultados): incumple WCAG 2.2.2 (Pause, Stop, Hide) y 2.3.3. Las copias duplicadas no llevan `aria-hidden`, así que un lector de pantalla lee 24 tarjetas con contenido repetido. Los `blockquote` envuelven la comilla con `"` dentro del JSX.
- **Arreglo propuesto:** No replicar el marquee. Si se muestran reseñas, usar una lista estática o carrusel con controles.

### WEB-19 · bajo · texto
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/landing/HeroSection.tsx:39`
- **Qué:** Insignia "Abiertos hoy" con punto verde pulsante, fija en el JSX: se muestra siempre, también domingo y fuera de horario (el horario real es L-V 8:30-17:30, Sáb hasta 13:30). Claim falso verificable. Además `hover:shadow-[0_0_20px_rgba(var(--primary),0.4)]` (línea 59) es inválido porque `--primary` es una tripleta HSL ("3 70% 37%") y `rgba(3 70% 37%,0.4)` no resuelve: el efecto nunca se aplica.
- **Arreglo propuesto:** No replicar. Si se quiere estado abierto/cerrado, calcularlo en servidor con zona `America/Mexico_City` y el horario de `business.ts`.

### WEB-20 · medio · texto
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/landing/PromotionsSection.tsx:17`
- **Qué:** Promociones de mecánica que dejan de existir: "Pack Aceite Plus" $799 sedán / $999 SUV (53,58) con regalo de filtro de aire (65) y "Afinación Mayor" desde $1,999 con 6 pasos y upgrades (111-148), más CTA a WhatsApp "Vengo de su sitio web" (14). El título "Promociones {mes año}" usa `format(new Date(), 'MMMM yyyy')` en un client component (línea 17): el servidor (UTC) y el navegador (zona local) pueden dar mes distinto cerca de fin de mes y producir hydration mismatch. El texto promocional con fecha en la UI se vuelve obsoleto sin deploy.
- **Arreglo propuesto:** Descartar. La promo nueva ($2,000 MXN por pieza reparada y pintada, entrega en 7 días hábiles o menos) debe venir de `business.ts` con condiciones (WEB-D1). Si necesita mes/vigencia, calcularlo con `date-fns-tz` en servidor.

### WEB-21 · bajo · texto
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/landing/ServicesSection.tsx:8`
- **Qué:** 8 servicios, 6 de mecánica (Afinación, Aceite, Diagnóstico computarizado, Frenos ABS/EBD, Suspensión y Dirección, Servicio a Flotillas línea 44-48) y solo 2 de carrocería (Hojalatería y Pintura, Reparación de Plásticos). Iconos twemoji incoherentes ("articulated-lorry" para suspensión, "stop-sign" para frenos). Los mismos servicios están copiados en `layout.tsx:151-166`, `llms.txt:12-19`, `Footer.tsx:53-55` ("Mecánica General", "Diagnóstico Avanzado") y `WhyRanoroSection.tsx` ("Carrocería profesional", "igualado de color por computadora").
- **Arreglo propuesto:** Descartar. Servicios nuevos solo de enderezado y pintura, vía `business.ts`. La mecánica queda apagada con un flag, sin borrar código del panel.

### WEB-22 · medio · dato
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/lib/constants/app.ts:40`
- **Qué:** Datos del negocio SIN fuente única; copias hardcodeadas con Aguascalientes en 12 sitios: `layout.tsx:111-128,144-145`, `manifest.ts:5,8`, `public/llms.txt:1,3,6-9,34`, `landing/ContactModal.tsx:14,15,37,41`, `landing/Footer.tsx:30-43`, `landing/HeroSection.tsx:11,47`, `landing/LocationSection.tsx:23,26,37,49-50,58,70-71`, `landing/FinalCta.tsx:54`, `landing/PromotionsSection.tsx:14`, `not-found.tsx:23`, y `lib/constants/app.ts:40-45` (`defaultTicketSettings`: name "RANORO", phone "4491425323", addressLine1 "Av. de la Convencion de 1914 No. 1421", cityState "Aguascalientes, Ags.", footer "© 2025 … Diseñado y Desarrollado por Arturo Valdelamar +524493930914", línea 56). El teléfono 524491425323 aparece en 11 archivos y la URL de WhatsApp tiene 5 textos prellenados distintos ("Hola, quisiera agendar una cita." / "…en Ranoro." / "Vengo de su sitio web" / sin texto). Otros duplicados: `lib/contracts/*` y `components/shared/documents-tab.tsx` (contratos de flotilla, que se borran con el módulo) y `api/contracts/lease/route.ts:57`.
- **Arreglo propuesto:** Crear `src/lib/site/business.ts` (módulo servidor-seguro, sin Firestore) como única fuente y migrar todas las copias del sitio. `defaultTicketSettings` debe derivar de ahí o de `workshopConfig`. No inventar teléfono ni C.P. de Durango: pedirlos (WEB-D3).
- **Nota del verificador (el arreglo propuesto NO basta):** documents-tab.tsx sobrevive al borrado de flotilla y hay que actualizarlo, no borrarlo. business.ts debe exponer el teléfono en E.164, y la hoja pública debe construir wa.me desde ahí (WEB-V01). Faltan en la lista billing-form.tsx:113 (placeholder de C.P. "20000") y HeroSection.tsx:19 (alt con Aguascalientes).

### WEB-23 · medio · dato
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/landing/LocationSection.tsx:70`
- **Qué:** Mapa embebido de Google de la dirección de Aguascalientes (`iframe src=…!2d-102.3021980…!3d21.8741344…`, línea 71), enlace de Google Maps de la ficha vieja (`ContactModal.tsx:14`, place "Servicio Profesional Ranoro Taller") y fallback `https://share.google/7ow83ayhfb2iIOKUX` en `ServiceSheetContent.tsx:498`. Todos apuntan a Aguascalientes. El `iframe` no lleva `sandbox` y el título dice Aguascalientes.
- **Arreglo propuesto:** Sustituir por la URL de Google Maps de Catalino Herrera 205, Durango (la debe aportar el dueño, WEB-D3). Preferible mapa estático + enlace para no cargar un tercero en el primer paint.

### WEB-24 · bajo · dato
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/components/shared/ServiceSheetContent.tsx:516`
- **Qué:** Redes sociales inconsistentes: landing y JSON-LD usan `facebook.com/ranoromecanica` e `instagram.com/ranoromecanica` (`Footer.tsx:30,33`, `layout.tsx:144-145`), pero la hoja de servicio pública usa `facebook.com/ranoromx` e `instagram.com/ranoromx` (`ServiceSheetContent.tsx:516,524`). Las imágenes `ranoro1.jpg` también anuncian `@ranoromx` y `ranoro.mx`. Dos identidades distintas.
- **Arreglo propuesto:** Decidir cuál es la oficial (WEB-D7) y alimentar sitio, JSON-LD, hoja de servicio y `sameAs` desde `business.ts`.

### WEB-26 · alto · bloque
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/components/shared/ServiceSheetContent.tsx:601`
- **Qué:** BUG de branding en el portal público: `const [branding, setBranding] = useState<any>(defaultTicketSettings)` (601) y solo se sobreescribe con `localStorage.getItem('workshopTicketInfo')` (604). Esa clave la escribe el panel en el navegador del staff (`config-ticket-content.tsx:27`); el teléfono del cliente nunca la tiene. En `/s/[id]`, `workshopInfo` (`s/[id]/page.tsx:264`) tampoco existe, así que el cliente siempre ve los defaults del código: Aguascalientes, "RANORO", teléfono 4491425323 y pie "© 2025 … Arturo Valdelamar" en el ticket (`TicketContent.tsx:33`, `TicketPreviewModal.tsx:105,114`). El botón WhatsApp "Contactar Asesor" usa ese `phone` (ServiceSheetContent:478). `service.service.ts:138` copia `workshopInfo: svc.workshopInfo` al doc público pero la hoja no lo lee. Tras la mudanza, todo cliente verá la dirección vieja.
- **Arreglo propuesto:** Que `/s/[id]` resuelva el branding en servidor (Admin SDK: `workshopConfig/main` o `business.ts`) y lo pase como prop; y cambiar `defaultTicketSettings` a datos de Durango. Probar con almacenamiento local vacío.
- **Nota del verificador (el arreglo propuesto NO basta):** Falta normalizar el teléfono: con el default "4491425323", la hoja genera https://wa.me/4491425323 sin el 52 en las líneas 478 y 507 (WEB-V01). Hay que quitar la lectura de localStorage del portal; si no, un navegador de staff sobrescribe el branding del servidor. También hay que retirar el campo muerto workshopInfo de buildPublicData.

### WEB-27 · bajo · funcion
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/components/shared/AppointmentScheduler.tsx:28`
- **Qué:** El selector de citas del portal tiene horarios fijos (8:30 AM a 1:30 PM L-V y sábados, líneas 28-34; domingo bloqueado, línea 80), que corresponden al horario de Aguascalientes. Es otro duplicado de horario fuera de una fuente única. El portal `/s/[id]` permite agendar, confirmar y cancelar citas.
- **Arreglo propuesto:** Alimentar desde `business.ts` (horario de Durango confirmado) o desactivar el agendado por portal hasta confirmarlo (WEB-D3). Dado el pivote a pintura con entrega en 7 días, evaluar si el concepto de cita por horas sigue aplicando.

### WEB-28 · bajo · archivo
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/s/[id]/page.tsx:19`
- **Qué:** Acoplamiento cruzado: la página pública importa `TicketPreviewModal` desde el panel (`@/app/(app)/ticket/components`, línea 19), y `components/shared/ServiceSheetContent.tsx:51` importa `cancelAppointmentAction` desde `@/app/(public)/s/actions`. Mover rutas de grupo rompe ambos imports. La página es client y hace `getPublicServiceData` (server action que además escribe/parchea el doc público en una lectura: `s/actions.ts` ~80 `publicRef.set(patch, {merge:true})`) antes de `getDoc` cliente. Sin `error.tsx` ni `not-found.tsx` en `s/[id]`. El `loading.tsx` de `(public)` es un spinner a pantalla completa para todas las rutas públicas.
- **Arreglo propuesto:** Al mover o aislar, actualizar ambos imports en el mismo paso y correr `tsc`. Añadir `error.tsx` y `not-found.tsx` custom al subárbol `[id]` (regla global). Esperar a que la sesión paralela termine de endurecer `s/actions.ts` (ya tiene `SAFE_PUBLIC_ID`, límites de firma). Mover `TicketPreviewModal` a `components/shared/` si se quiere desacoplar.
- **Nota del verificador:** ServiceSheetContent ignora el prop onCancelAppointment (WEB-V03): hay que corregirlo cuando se aísle el portal.

### WEB-29 · medio · archivo
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/facturar/page.tsx:417`
- **Qué:** Portal /facturar: todo client (`withSuspense(PageInner, null)`), 420 líneas, `as any` sobre resultados (85-86,144,153,265). Contenido que depende del negocio: correo de aclaraciones `contador@casadenobles.com` (línea 189; dominio de otra razón social, mismo grupo que `lib/contracts/lease-text-es.ts:1` "Grupo Casa de Nobles Valdelamar S.A. de C.V."), costo administrativo de $250.00 MXN por re-emisión (376) y política de 48 horas y último día del mes antes de las 20:00 (225-226), esta última ya validada en servidor (`actions.ts:14,55-90`) y además solo permite tickets del mes en curso (`actions.ts:80-82`), lo cual la UI no dice. `<Image className="dark:invert">` en el logo (160,202) sin tema oscuro en esta ruta. Sin metadata `robots` propio (aparece en sitemap con prioridad 0.6). Otra sesión está modificando `actions.ts` sin commit.
- **Arreglo propuesto:** CONSERVAR el portal funcional. En el rediseño: separar en server component con la página y una isla cliente para el formulario; confirmar correo, costo y política con el dueño (WEB-D8); mostrar también la regla de mes en curso; quitar `dark:invert`. No tocar `actions.ts` hasta que cierre la otra sesión.

### WEB-30 · medio · funcion
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/lib/server/facturapi.ts:180`
- **Qué:** En el éxito del timbrado la UI dice "Tu factura ha sido timbrada exitosamente y enviada al SAT" y muestra el botón "Descargar Factura (PDF/XML)" hacia `invoiceUrl` (`facturar/page.tsx:170,173-179`). `invoiceUrl` es `invoice.verification_url` (`facturapi.ts:180`, enlace de verificación) y no se llama nunca a `sendByEmail`/`downloadPdf` desde el flujo público (grep: `downloadPdf/downloadXml` solo en `api/invoices/[id]/download/route.ts`, que exige `authGuard(minRole:'staff')`). El cliente no tiene ruta pública autenticada para PDF/XML. No demostrado en runtime si Facturapi envía correo automático al cliente.
- **Arreglo propuesto:** Verificar con una factura de prueba en sandbox si el cliente recibe PDF/XML por correo. Si no, llamar `facturapi.invoices.sendByEmail` tras timbrar o exponer descarga por token firmado de un solo uso. Ajustar el texto del botón. Es parte del portal que se conserva.
- **Nota del verificador:** Hay que cubrir también el camino mock o de prueba (WEB-V05).

### WEB-31 · bajo · archivo
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/robots.ts:5`
- **Qué:** `PRIVATE_PATHS` incluye `/flotilla` (línea 7), módulo que se elimina. Las dos reglas (`userAgent '*'` y los 15 bots de IA) son idénticas (`allow '/'` + mismo `disallow`), así que la segunda no aporta nada: el comentario promete tratamiento distinto de IA pero no lo hay. `/s/` no se bloquea (correcto: se protege con noindex). No hay `host`. `/ticket` está listado pero esa ruta no tiene `page.tsx`.
- **Arreglo propuesto:** Quitar `/flotilla`. Colapsar a una regla o definir de verdad una política para bots de IA. Mantener `sitemap` apuntando a `ranoro.mx`. Revisar cada ruta listada tras eliminar flotilla.

### WEB-32 · bajo · archivo
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/sitemap.ts:6`
- **Qué:** Sitemap con solo 4 URLs (`/`, `/facturar`, `/legal/terminos`, `/legal/privacidad`). `lastModified: new Date()` se evalúa en cada petición (6), por lo que todas las URLs aparecen modificadas "ahora" siempre: señal falsa que los buscadores terminan ignorando. `BASE` hardcodeado. `/facturar` es un portal transaccional que aporta poco indexado.
- **Arreglo propuesto:** Generar el sitemap desde la lista de páginas de `business.ts` con fechas reales por página (constante o fecha de build). Incluir las páginas nuevas del sitio; considerar quitar `/facturar` del sitemap.

### WEB-33 · bajo · archivo
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/manifest.ts:5`
- **Qué:** Manifest con name "Ranoro — Taller Mecánico en Aguascalientes" y description de mecánica (5-8). `start_url '/'` convierte el sitio público en la app instalable, aunque la app real es `/dashboard`. `theme_color '#a2231d'` (13) no coincide con `viewport.themeColor` de `layout.tsx` (#ffffff / #0b0b0b). Iconos solo `purpose:'any'` (sin maskable). No hay apple-touch-icon ni service worker, así que no es instalable de verdad.
- **Arreglo propuesto:** Reescribir nombre/description para Durango y enderezado y pintura, alinear theme_color con la marca nueva, añadir icono maskable. Decidir si el manifest debe existir para el sitio o solo para el panel (WEB-D9).

### WEB-34 · medio · asset
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/public/llms.txt:1`
- **Qué:** `public/llms.txt` es estático: título "Taller Mecánico en Aguascalientes", dirección y teléfono de Aguascalientes (6-7), horarios (8), 8 servicios de mecánica incluidos "Servicio a flotillas y empresas" (12-19), promoción de aceite (13), garantía "60 días o 1000 km" (3,23), páginas (28-31) y enlace de agendado (34). Sin cifra de servicios en el resto de archivos que coincida con el sitio nuevo.
- **Arreglo propuesto:** Reemplazar por una ruta `src/app/llms.txt/route.ts` generada desde `business.ts` (misma fuente que el JSON-LD). Contenido: enderezado y pintura, Durango, promo, SLA, páginas nuevas. Garantía solo si el dueño la confirma.
- **Nota del verificador:** public/llms.txt debe borrarse en el mismo paso en que se crea app/llms.txt/route.ts, porque sirven la misma ruta.

### WEB-35 · bajo · archivo
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/login/page.tsx:68`
- **Qué:** Login es client con Iconify (`Icon logos:google-icon`, líneas 10 y 115), `console.log("[AUTH-AUDIT] Login Page component mounted")` (21), imagen `ranoro1.jpg` con alt "Taller Mecánico y Flotilla" (68-69) y texto "Gestión inteligente de talleres, puntos de venta y administración de flotillas corporativas" (79), "Ranoro Systems. V 2.1.0" hardcodeado (131). Usa `useSearchParams` con `Suspense` (correcto). El valor `next` se pasa directo a `router.push(nextUrl)` (36) sin validar que sea ruta relativa interna: open redirect a cualquier URL si alguien comparte `/login?next=https://…`.
- **Arreglo propuesto:** Mantener la ruta. Quitar mención de flotillas, el `console.log`, la versión fija y la imagen de `ranoro1.jpg` (o reemplazarla). Validar `next` (debe empezar por `/` y no por `//`). Moverla al grupo portal sin chrome del sitio. Imagen de login con alt coherente.
- **Nota del verificador:** La validación de next ya está hecha: no hay que duplicarla. El Toaster falta en /login (WEB-03).

### WEB-36 · bajo · archivo
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/not-found.tsx:22`
- **Qué:** 404 global con logo negro y botón de WhatsApp a `wa.me/524491425323?text=Hola%2C%20quisiera%20agendar%20una%20cita.` (23) hardcodeado. Es client-free, usa `next/image` con `priority` y `<main>`: buen punto de partida. Dependiente de un root layout (si se usan varios root layouts requiere `global-not-found`, ver brief).
- **Arreglo propuesto:** Conservar, pasar el enlace por `business.ts`. Alinear estilo con el sitio nuevo.

### WEB-37 · bajo · archivo
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/layout.tsx:12`
- **Qué:** Layout del grupo con fondo `bg-slate-50`, brillo decorativo `bg-linear-to-b from-slate-200/50` y `min-h-screen flex flex-col` aplicado también a `/facturar` y `/s/[id]`, que ya traen su propio contenedor. Comentario en línea 9 admite el solapamiento. El grupo `(public)` mezcla sitio de marketing y portales transaccionales.
- **Arreglo propuesto:** Dividir en `(site)` (marketing + legal + facturar) y `(portal)` (`/s`, `/login`, `/acceso-denegado`) con layouts independientes, cada uno con su fuente y sus tokens.

### WEB-38 · bajo · archivo
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/landing/Footer.tsx:84`
- **Qué:** Footer con "© {new Date().getFullYear()} Servicio Profesional Ranoro Taller" (84), crédito "Desarrollado con ♥ por Arturo Valdelamar" con enlace externo `valdelamar.com.mx` (88-90), "Acceso Administrativo" a `/login` en el footer público (77), "Más de 7 años" (27) y enlaces de ancla `#services`, `#why-ranoro`, `#testimonials`, `#location` que dejan de existir.
- **Arreglo propuesto:** Footer nuevo con razón social, dirección de Durango, WhatsApp, enlaces a páginas nuevas y legales, y enlace discreto a ingreso solo si el dueño lo quiere. Decidir si se mantiene el crédito de desarrollo (WEB-D10).

### WEB-39 · bajo · archivo
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/landing/FinalCta.tsx:19`
- **Qué:** CTA flotante `fixed bottom-6` con `useScroll` (se muestra tras 150 px, línea 25), comentario de "BUG ANTERIOR/FIX" (9-17) que narra historia, copy "Agendas hoy, manejas mejor mañana." y botón WhatsApp. `<motion.section>` como elemento fijo: puede tapar contenido y el pie en móvil; `pointer-events-none` en el contenedor y `auto` en el botón.
- **Arreglo propuesto:** Rehacer como CTA flotante de CSS puro (sticky) con safe-area, y oculto en `/facturar` y `/s`. Tomar el texto de `business.ts`.

### WEB-40 · bajo · archivo
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/landing/ContactModal.tsx:17`
- **Qué:** Modal de contacto client con `Dialog` para mostrar dirección y teléfono, y 2 botones (WhatsApp, Google Maps). Es información estática que no necesita modal ni JS (`ContactModal` se monta una vez en `Header`, y el botón móvil `Contáctanos` dentro del Sheet abre el Dialog desde `SheetClose`, lo que cierra el Sheet y abre el modal).
- **Arreglo propuesto:** Eliminar. Sustituir por una sección de contacto y ubicación estática y un `<a href="https://wa.me/…">` directo.

### WEB-42 · bajo · asset
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/storage.rules:8`
- **Qué:** Solo hay dos rutas públicas en Storage: `service-photos/{serviceId}/{fileName}` (fotos de servicios de clientes, lectura pública para el portal) y `workshop-logos/`. No existe una ruta de galería de marketing. Las fotos de `service-photos` contienen vehículos y placas de clientes reales y no deberían reutilizarse en la galería sin consentimiento.
- **Arreglo propuesto:** Para la galería antes/después: archivos versionados en `public/gallery/` optimizados, o una ruta nueva `site-gallery/` con lectura pública y escritura staff, con permiso explícito del cliente. Requiere cambio de `storage.rules` y deploy de reglas (decisión WEB-D5).
- **Nota del verificador:** De paso y sin verificar: service-photos con read:true permite leer cualquier foto si se conoce el serviceId (formato RNR-nanoid, utils.ts:19-20).

### WEB-43 · bajo · funcion
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/landing/Header.tsx:19`
- **Qué:** Header client con `useScroll` + `useMotionValueEvent` que cambia entre barra translúcida y píldora blanca al pasar 50 px (re-render por scroll), navegación por anclas (`#services`, `#why-ranoro`, `#testimonials`) más `/facturar` y botón "Ingresar" a `/login` en la barra pública (74). Sheet móvil con `ContactModal` anidado. Sin `<nav aria-label>`, sin skip-link y el logo sin texto en el `Link` raíz salvo el alt del `Image`.
- **Arreglo propuesto:** Header nuevo servidor + una isla cliente solo para el menú móvil (`Sheet`). Navegación por rutas reales (no anclas). Añadir skip-link y `aria-label`. Decidir si "Ingresar" debe estar en la barra pública (WEB-D10).

### WEB-44 · — · decision
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/lib/site/business.ts`
- **Qué:** Archivo nuevo a crear: fuente única de datos del negocio para el sitio. Debe contener nombre, URL canónica, teléfono E.164, función `waLink(texto)`, dirección estructurada de Durango (calle y número "Catalino Herrera 205", colonia "J. Guadalupe Rodríguez", ciudad "Durango", estado "Durango", país MX; C.P. pendiente), horario y redes (pendientes), promoción (precio 2000, moneda MXN, unidad "por pieza reparada y pintada", SLA "7 días hábiles o menos", condiciones pendientes) y flags de servicios (`bodyPaint: true`, `mechanics: false`). Lo consumen metadata, JSON-LD, sitemap, manifest, robots, `llms.txt` y componentes.
- **Arreglo propuesto:** Crear el archivo. Marcar con `null` los datos no disponibles en el repo (C.P., teléfono de Durango, horario, redes, geo) y hacer que los consumidores omitan los campos nulos en lugar de inventarlos.
- **Nota del verificador:** defaultTicketSettings también alimenta los tickets impresos del POS (TicketContent.tsx:33): si se deriva de business.ts, cambia lo impreso, que es lo que se busca.

### WEB-45 · bajo · decision
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/AGENTS.md:45`
- **Qué:** AGENTS.md describe el sitio como `/` (landing, = `/landing`) y "SEO técnico … ver trabajo en curso". Quedará obsoleto con el rediseño: rutas, route groups, fuente única `business.ts`, giro y ubicación (el encabezado dice "taller mecánico en Aguascalientes").
- **Arreglo propuesto:** Actualizar la sección "Sitio público y SEO" y la descripción del negocio quirúrgicamente (el archivo debe mantenerse bajo 24,000 bytes). Registrar el acta del corte en `docs/historial/`.

### WEB-46 · bajo · archivo
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/knip_output.txt:81`
- **Qué:** Archivos de basura en la raíz del repo: `knip_output.txt` y `ts_errors.txt` (referencian `src/ai/flows/billing-flow.ts`, que ya no existe) y el directorio `.firebase/` con `hosting.cHVibGlj.cache` (caché del hosting legacy muerto, lista `ranoro2.jpg`, `ranoro1.jpg`, `favicon.ico`). `.gitignore` no cubre `.firebase/` ni estos `.txt`. Si están trackeados se pushean con cada ship.
- **Arreglo propuesto:** Verificar con `git ls-files` si están trackeados; si lo están, borrarlos y añadir `.firebase/` al `.gitignore`. Fuera del alcance del sitio pero parte de la limpieza de basura.
- **Nota del verificador:** Además de añadirlos a .gitignore, hay que sacarlos del índice; eso solo a petición del usuario.

### WEB-47 · bajo · permiso
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/s/layout.tsx:5`
- **Qué:** Protección correcta de PII a conservar: `robots: { index:false, follow:false, nocache:true }` en `(public)/s/layout.tsx:5-7` más `X-Robots-Tag: noindex, nofollow, noarchive` en `next.config.mjs:14-16`. Al mover `/s` a otro grupo ambas deben sobrevivir, porque el header depende del path `/s/:path*` y no del grupo.
- **Arreglo propuesto:** Conservar ambas capas. Añadir un chequeo manual tras el cambio de que `/s/xxx` responde con el header. `/login` y `/acceso-denegado` conservan su `robots` en sus layouts.

### WEB-48 · bajo · asset
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/public/ranoro-logo.png`
- **Qué:** Logo principal (usado en `layout.tsx`? no; usado en Header, Footer, ContactModal, facturar, legal, login, `app-sidebar.tsx:220,286`, `defaultTicketSettings.logoUrl`, `config-taller-content.tsx:76`, `payment-receipt.tsx:29`) y `ranoro-logo-negro.png` (JSON-LD `logo`, `not-found.tsx`). `icon-192.png`/`icon-512.png` solo en `manifest.ts`; `src/app/favicon.ico` se sirve automáticamente. Los pesos en bytes no pude medirlos (solo lectura sin shell); `git log` de `78f2a9061` ya registra "imágenes a JPG (−4MB)", así que los JPG ya fueron optimizados en parte.
- **Arreglo propuesto:** Medir pesos reales antes de optimizar (`ls -l public`). Convertir `home`/OG nuevos a AVIF/WebP. Los logos se mantienen: generar variantes SVG si existe la fuente vectorial. Mover los que solo usa el panel a una ruta no pública si procede.
- **Nota del verificador:** El problema del logo es la resolución, no el peso: la salida es un SVG o un PNG ≥ 2x.

### WEB-49 · bajo · decision
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro/src/app/(public)/loading.tsx:1`
- **Qué:** Un `loading.tsx` genérico de spinner a pantalla completa ("Cargando...") cubre todo `(public)`: cualquier navegación entre páginas del sitio muestra un spinner en blanco en lugar del esqueleto de la página, y envuelve también el redirect de `/landing`.
- **Arreglo propuesto:** Eliminar en el sitio (páginas estáticas no lo necesitan) y dejar `loading.tsx` solo donde haya datos asíncronos (`/facturar` ya trae su propio estado de carga).

### WEB-D1 · — · decision
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro`
- **Qué:** DECISIÓN DE NEGOCIO: condiciones de la promoción de $2,000 MXN por pieza reparada y pintada. Falta definir qué cuenta como pieza (puerta, cofre, salpicadera, defensa…), si el precio incluye IVA, si hay tope de daño o tamaño, vigencia, restricciones de color/pintura (perlada, tricapa), si aplica a todos los vehículos, y qué significa y desde cuándo corre "7 días hábiles o menos" (¿desde la recepción, desde la aprobación, desde la llegada de la pieza?), con excepciones. Son datos que no están en el repo.
- **Arreglo propuesto:** Pedir al dueño antes de escribir el copy y el JSON-LD `Offer`. Sin esto la promo no se publica.

### WEB-D2 · — · decision
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro`
- **Qué:** DECISIÓN DE ARQUITECTURA: fuente única como módulo TypeScript estático (`business.ts`, recomendado: SEO en build, cero lecturas, versionado en git) frente a `workshopConfig/main` en Firestore (editable desde Opciones, pero requiere lectura Admin en servidor con `revalidate`, y hoy sus campos son solo name, phone, addressLine1, googleMapsUrl, logoUrl, contactPerson*: no cubre horario, redes, promo ni dirección estructurada).
- **Arreglo propuesto:** Confirmar con el usuario. Si se quiere editar desde el panel, ampliar el esquema de `config-taller-content.tsx` y usar `business.ts` como fallback.
- **Nota del verificador:** workshopConfig tiene lectura pública (firestore.rules:287-290) e incluye contactPerson* (WEB-V06).

### WEB-D3 · — · decision
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro`
- **Qué:** DATOS FALTANTES de Durango que NO están en el repo y no se deben inventar: código postal de Catalino Herrera 205, teléfono/WhatsApp de la nueva sede (el 449 es de Aguascalientes), horario de atención, coordenadas y URL de Google Maps/ficha, si el dominio ranoro.mx sigue siendo el canónico y si el WhatsApp se conserva.
- **Arreglo propuesto:** Pedir al dueño; mientras tanto el sitio omite o marca como pendiente cada dato nulo.

### WEB-D4 · — · decision
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro`
- **Qué:** DECISIÓN LEGAL: quién es el responsable (persona física Arturo Federico Ángel Mojica Valdelamar con otro domicilio, o la razón social del taller), correo de privacidad vigente, garantía real (60 días/1000 km en landing vs 90 días/1000 km en TyC), política de almacenaje ($300/día en el Anexo A), y si Conekta y las suscripciones SaaS siguen siendo relevantes (en el repo no hay Conekta).
- **Arreglo propuesto:** Obtener respuestas y reescribir `legal/*`. Revisión por abogado recomendada antes de publicar.
- **Nota del verificador (el arreglo propuesto NO basta):** Falta la tercera cifra (30 días) y su archivo, src/lib/constants/legal-text.ts. La decisión debe fijar UNA garantía para el sitio, los TyC y el documento que se firma.

### WEB-D5 · — · decision
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro`
- **Qué:** MATERIAL VISUAL: no hay fotos reales del taller de Durango ni de trabajos de enderezado y pintura en el repo (las existentes son de mecánica o generadas). Galería antes/después requiere fotos con consentimiento del cliente y, si se suben desde el panel, una ruta pública nueva en Storage.
- **Arreglo propuesto:** Pedir fotos del taller, equipo y 3 a 6 casos antes/después con permiso. Definir si viven en `public/` o en Storage (cambio de reglas).

### WEB-D6 · — · decision
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro`
- **Qué:** PRUEBA SOCIAL: los testimonios y cifras actuales (4.7, 7+ años, 11k+ servicios, +200 reseñas) son de Aguascalientes y de mecánica. Para Durango, decidir si se muestran solo reseñas reales con permiso, si la antigüedad del negocio ("años de experiencia") se conserva y bajo qué redacción verificable.
- **Arreglo propuesto:** Aprobación del dueño por cada claim. Si no hay prueba, omitir.

### WEB-D7 · — · decision
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro`
- **Qué:** REDES: dos identidades distintas en el repo (`ranoromecanica` en landing/JSON-LD y `ranoromx` en la hoja de servicio y en las imágenes). Falta saber cuál es la vigente y si las cuentas se reorientan a pintura.
- **Arreglo propuesto:** Confirmar handles oficiales y alimentar `business.ts`.

### WEB-D8 · — · decision
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro`
- **Qué:** FACTURACIÓN: correo de aclaraciones `contador@casadenobles.com` (de otra razón social del grupo), costo de $250 MXN por re-emisión y política de 48 h son decisiones del negocio que el portal publica. Confirmar que siguen vigentes tras la mudanza y el cambio de giro.
- **Arreglo propuesto:** Confirmar o actualizar en `/facturar` y en `business.ts`.
- **Nota del verificador (el arreglo propuesto NO basta):** Hay que incluir ServiceSheetContent.tsx:877-883 en la fuente única.

### WEB-D9 · — · decision
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro`
- **Qué:** MANIFEST/PWA: decidir si el manifest pertenece al sitio público (hoy sí, con `start_url '/'`) o al panel (`/dashboard`) y si se quiere app instalable real (requiere service worker).
- **Arreglo propuesto:** Decidir. Recomendación: manifest solo con branding si no habrá PWA; no prometer instalación.
- **Nota del verificador:** La premisa de que "requiere service worker" es dudosa para Chrome actual; no se puede medir aquí.

### WEB-D10 · — · decision
- **Dónde:** `/Users/phrinos/Documents/Proyectos/ranoro`
- **Qué:** CHROME DEL SITIO: ¿el botón "Ingresar" (staff) y el crédito "Desarrollado por Arturo Valdelamar" siguen en el sitio público? ¿Se conserva el enlace de agendado por portal (`/s/[id]`) para clientes o la cotización será solo por WhatsApp con fotos?
- **Arreglo propuesto:** Decisión del dueño; afecta header, footer y la reducción de superficie del portal.

### WEB-V01 · alto · correctness
- **Dónde:** `src/components/shared/ServiceSheetContent.tsx:478`
- **Qué:** En el portal /s/[id], el botón "Contactar Asesor" y el icono de WhatsApp generan https://wa.me/4491425323, sin la lada 52. WhatsApp lo interpreta como número internacional (+44…) y el enlace no llega al taller. Le pasa a todo cliente, porque ningún navegador de cliente tiene la clave en localStorage.
- **Arreglo propuesto:** Construir wa.me desde un teléfono en E.164 (business.ts o un normalizePhone compartido) y no desde el texto libre del ticket.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### WEB-V02 · alto · legal
- **Dónde:** `src/lib/constants/legal-text.ts:15`
- **Qué:** Hay tres garantías distintas publicadas. El texto que el cliente firma al recibir su vehículo dice 30 días o 1,000 km; el sitio y llms.txt prometen 60 días o 1000 km; los TyC (Anexo A) dicen 90 días o 1,000 km.
- **Arreglo propuesto:** Una sola decisión de garantía (WEB-D4) y una sola constante que consuman el sitio, los TyC y el documento que se firma.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### WEB-V03 · medio · correctness
- **Dónde:** `src/components/shared/ServiceSheetContent.tsx:703`
- **Qué:** Cancelar la cita en el portal no actualiza la vista. ServiceSheetContent ignora el prop onCancelAppointment de la página (el que recarga) y usa un handler interno que no recarga. La tarjeta sigue en "CITA PENDIENTE DE CONFIRMACIÓN" con los botones Confirmar y Cancelar, y como no hay Toaster no aparece ningún mensaje.
- **Arreglo propuesto:** Pasar a StatusCard el onCancelAppointment del padre y borrar el handler interno.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### WEB-V04 · bajo · seo
- **Dónde:** `src/app/layout.tsx:59`
- **Qué:** /facturar, /legal/*, /s/*, /login y /acceso-denegado heredan el openGraph y el twitter de la home: og:url "https://ranoro.mx/" y el título de Aguascalientes. Al compartirlos en Facebook, la tarjeta apunta a la home.
- **Arreglo propuesto:** Que el layout raíz no lleve openGraph de negocio y que cada página del sitio declare el suyo completo.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### WEB-V05 · bajo · correctness
- **Dónde:** `src/lib/server/facturapi.ts:74`
- **Qué:** Riesgo latente: si settings/billing no existe o no tiene llave, el timbrado devuelve un éxito falso (mock_inv_… con un PDF de w3.org) que se guarda en el ticket real. La UI dice "timbrada y enviada al SAT", y la idempotencia impide después timbrarlo de verdad. Con solo testSecretKey, emite en modo prueba con el mismo mensaje.
- **Arreglo propuesto:** En producción, fallar cerrado (sin mock) salvo con una bandera explícita de desarrollo, y avisar en la UI cuando la factura salga en modo prueba.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### WEB-V06 · bajo · security
- **Dónde:** `firestore.rules:288`
- **Qué:** workshopConfig se puede leer sin autenticación, pero no lo consume ninguna superficie pública, y su esquema incluye datos de una persona de contacto (contactPersonName, contactPersonPhone y contactPersonRole).
- **Arreglo propuesto:** `allow read: if isActiveUser()`, o separar los campos públicos en otro documento si el rediseño los lee (WEB-D2).
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### WEB-V07 · bajo · a11y
- **Dónde:** `src/components/shared/ServiceSheetContent.tsx:497`
- **Qué:** En el pie de la hoja pública, los enlaces a Maps, WhatsApp, Facebook e Instagram son solo un icono de Iconify, sin texto ni aria-label. No tienen nombre accesible, y si la API de Iconify falla quedan invisibles.
- **Arreglo propuesto:** aria-label en cada enlace y SVG en línea, o lucide en lugar de Iconify.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### WEB-V08 · bajo · redundancy
- **Dónde:** `src/app/(public)/s/[id]/page.tsx:60`
- **Qué:** Helpers del portal duplicados: pickFirstText y extractPlate están definidos igual en la página y en ServiceSheetContent, y la extracción de placa se repite por tercera vez dentro de AutoSignatureModal.
- **Arreglo propuesto:** Un helper compartido en src/lib.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.

### WEB-V09 · bajo · data
- **Dónde:** `src/components/shared/documents-tab.tsx:126`
- **Qué:** El "CONTRATO INDIVIDUAL DE TRABAJO" de personal dice "En la ciudad de Aguascalientes, Ags." y vive en documents-tab.tsx, que el mapa clasificó como solo de flotilla. Si se borra junto con flotilla, se rompe personal/[id].
- **Arreglo propuesto:** Al eliminar flotilla, conservar documents-tab.tsx (o mover el contrato de trabajo a personal) y tomar la ciudad de business.ts.
- **Ojo:** Hallazgo V: lo encontró el verificador y nadie más lo revisó. Reproducir antes de arreglar.


## C1V — Verificación Opus del Corte 1 (15-dic-2026, sobre la línea base commiteada)

Tres verificadores Opus (aislamiento, commit, base heredada), workflow `wf_d1306ce7-6ef`. Sin bloqueantes de contenido.

### C1V-SEC-KEY-01 · alto · secretos · RESUELTO EN PARTE
- **Dónde:** `functions/serviceAccountKey.json` y `firebase.json` › functions
- **Qué:** llave de cuenta de servicio de producción (19-sep-2025) dentro de `functions/`, ignorada por git pero no por el empaquetado de functions (firebase-tools no lee `.gitignore` ahí): subía con cada deploy de functions.
- **Arreglo propuesto:** hecho en el commit del Corte 1: `ignore` en `firebase.json` (llaves, `.env*`, `*.pem`), con el empaquetado simulado. Falta: el dueño rota la llave (runbook del ship).

### C1V-DEV-PORT-01 · menor · entorno · RESUELTO
- **Dónde:** `package.json` › `dev` (`-p 3000`)
- **Qué:** en un carril, `npm run dev` no toma el puerto del carril: choca en :3000 y en el árbol principal apunta a producción.
- **Arreglo propuesto:** en carriles solo `npm run dev:emu` (regla 5 del plan; acta 001 corregida).

### C1V-AUTH-B01 · menor (alto para el usuario afectado) · robustez → Corte 13
- **Dónde:** `src/hooks/usePermissions.ts:66` y `:70`
- **Qué:** `currentUser.role.normalize(...)` y `r.name.normalize(...)` lanzan TypeError si falta `role` o `name` como string; HEAD comparaba con `===`. El layout cae al error boundary para ese usuario.
- **Arreglo propuesto:** guardas de tipo antes de normalizar; medir en dry-run cuántos `users` sin `role` string y `appRoles` sin `name` hay.

### C1V-SEC-CACHE-01 · menor · privacidad → Corte 13
- **Dónde:** `src/lib/firebaseClient.ts:31-42`, `src/hooks/useAuth.ts:30-38`
- **Qué:** la base cambió a `persistentLocalCache` (IndexedDB multi-pestaña); el logout no la limpia, así que en una PC compartida otra sesión puede recibir snapshots `fromCache` de datos solo-staff antes del `permission-denied`.
- **Arreglo propuesto:** en logout, `terminate(db)` + `clearIndexedDbPersistence(db)` antes de recargar; o volver a caché en memoria.

### C1V-UX-02 · menor · conocido → Corte 13
- **Dónde:** `src/components/auth/RequirePermission.tsx:25`, `src/lib/contexts/roles-context.tsx:26`
- **Qué:** «Acceso restringido» un instante mientras cargan los roles.
- **Arreglo propuesto:** `rolesLoaded` (ya en el alcance del Corte 13).

### C1V-SEC-RL-01 · menor · abuso → Corte 14
- **Dónde:** `src/app/(public)/facturar/actions.ts:17-31` y `:231`
- **Qué:** rate limit en memoria por instancia (con `maxInstances: 2` se duplica y se pierde al reiniciar); el bucket por folio se crea antes de revisar el global y nunca se purga; un cliente puede agotar el global de 20/min.
- **Arreglo propuesto:** límite compartido (Firestore con TTL o contador por ventana), revisar el global antes de crear buckets y purgar.

### C1V-DEP-NODE24-01 · no concluyente · deploy → Corte 14 y runbook
- **Dónde:** `package.json` › `engines` (Node ≥ 24), `apphosting.yaml`
- **Qué:** si el backend de App Hosting no corre Node 24, el build del push falla y sigue sirviendo el rollout anterior.
- **Arreglo propuesto:** confirmar el runtime del backend y la documentación vigente antes del ship.

### C1V-RULES-TEC-01 · menor · reglas → Corte 15
- **Dónde:** `firestore.rules:18-22` y `:39-42`, `src/types/index.ts:11-16`, `src/app/(app)/usuarios/[id]/page.tsx:69`
- **Qué:** finanzas, ventas, compras y caja pasan a `isStaff` (Superadministrador, Asesor): pierden lectura el Técnico y los roles que el código aún contempla ('Admin', 'Recepcionista', 'Cajero'). Ampliación de AUTH-V03: el usuario legacy pierde todas las lecturas y las subidas a Storage, no solo `users`.
- **Arreglo propuesto:** con los 3 roles fijos (D26), migrar los roles fuera de lista y los usuarios legacy (scripts del Corte 13) y probar en la suite de reglas.

### C1V-STO-IAM-01 · no concluyente · deploy → Corte 15 y runbook
- **Dónde:** `storage.rules:8-14`
- **Qué:** las reglas cruzadas (`firestore.exists/get`) necesitan que el agente de Storage tenga `roles/firebaserules.firestoreServiceAgent`; firebase-tools solo lo concede tras un prompt interactivo. Sin él, después del ship se niegan todas las subidas.
- **Arreglo propuesto:** `deploy:rules` en terminal interactiva aceptando el permiso, o verificar el rol con `gcloud projects get-iam-policy` antes.

### C1V-UX-01 · menor · una sola vez → runbook
- **Dónde:** `src/hooks/useAuth.ts:11-14` y `:155-156`
- **Qué:** `LOGIN_DATE_KEY` cambia de formato: tras el deploy, toda sesión abierta se cierra una vez.
- **Arreglo propuesto:** ninguno; avisar en el runbook.

### C1V-LOCK-META-01 · menor · paquete → Corte 18
- **Dónde:** `package-lock.json` y `functions/package-lock.json` (`packages[""]`)
- **Qué:** la metadata raíz de los locks sigue con name «studio» y engines viejos.
- **Arreglo propuesto:** `npm install --package-lock-only` en raíz y functions.
