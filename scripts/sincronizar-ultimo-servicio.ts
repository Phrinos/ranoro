// Pone en cada vehículo `lastServiceDate` = la `deliveryDateTime` de su última orden «Entregado». Reemplaza la acción
// «Sincronizar Estados» de Opciones › Mantenimiento (D28, CAT-09), que tomaba la fecha de CUALQUIER orden (cotizaciones,
// agendadas, canceladas) y rompía el significado de «último servicio»; esta usa la misma regla que la app al entregar.
// Un vehículo sin ninguna entrega no se toca (su fecha puede venir de un alta manual): se cuenta y no se escribe.
// PRERREQUISITO: correr antes `node scripts/rellenar-fecha-entrega.ts --aplicar`. Un vehículo con alguna orden Entregado
// sin deliveryDateTime tampoco se toca (su última entrega real es desconocida y la fecha retrocedería), ni uno cuya
// fecha actual no es texto (el informe no podría guardarla para la reversa); los dos se cuentan.
//
// DRY-RUN por defecto: solo escribe con --aplicar. Lo corre el dueño.
//   node scripts/sincronizar-ultimo-servicio.ts [--limit N]                      → DRY-RUN
//   node scripts/sincronizar-ultimo-servicio.ts [--limit N] --aplicar            → escribe
//   node scripts/sincronizar-ultimo-servicio.ts --revertir <informe.json> [--aplicar]
// Con FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* habla con el emulador. Idempotente: el vehículo que ya tiene ese
// instante se salta; cada escritura lleva la precondición de que el vehículo no cambió desde que se leyó. El informe
// (ids de vehículo y fechas; sin placas ni dueños) guarda el valor anterior (texto o vacío) para la reversa.
import { readFileSync } from 'node:fs';
import { AUTOR, abortar, enteroPositivo, guardarInforme, iniciarFirestore, leerArgumentos, registrarAuditoria } from './lib/script-base.ts';
import {
  planearUltimoServicio,
  ultimaEntregaPorVehiculo,
  vehiculosConEntregaSinFecha,
  type CambioUltimoServicio,
} from './lib/mantenimiento.ts';
import { FieldValue } from 'firebase-admin/firestore';

const NOMBRE = 'sincronizar-ultimo-servicio';
const { aplicar: APLICAR, valores } = leerArgumentos(NOMBRE, ['--limit', '--revertir']);
const LIMIT = enteroPositivo(NOMBRE, '--limit', valores['--limit']);
const REVERTIR = valores['--revertir'] ?? null;
const { db, destino } = iniciarFirestore(NOMBRE);
console.log(`${APLICAR ? 'APLICAR' : 'DRY-RUN'} · ${REVERTIR ? 'revertir' : 'sincronizar'} · ${destino}`);

async function planear() {
  const ordenes = await db.collection('serviceRecords').where('status', '==', 'Entregado').select('status', 'vehicleId', 'deliveryDateTime').get();
  const vehiculos = await db.collection('vehicles').select('lastServiceDate').get();
  const entregadas = ordenes.docs.map((d) => d.data());
  const plan = planearUltimoServicio(
    vehiculos.docs.map((d) => ({ id: d.id, lastServiceDate: d.get('lastServiceDate') })),
    ultimaEntregaPorVehiculo(entregadas),
    vehiculosConEntregaSinFecha(entregadas),
  );
  return { plan, vehiculos: vehiculos.size, entregadas: ordenes.size, snaps: new Map(vehiculos.docs.map((d) => [d.id, d])) };
}

async function sincronizar() {
  const { plan, vehiculos, entregadas, snaps } = await planear();
  const lote = LIMIT ? plan.cambios.slice(0, LIMIT) : plan.cambios;
  console.log(`Vehículos: ${vehiculos} · órdenes Entregado leídas: ${entregadas}`);
  console.log(`ANTES: por corregir ${plan.cambios.length} · ya correctos ${plan.correctos} · con fecha y sin entregas (no se tocan) ${plan.sinEntregas.length}`);
  console.log(`No se tocan: con alguna entrega sin fecha ${plan.entregaSinFecha.length} (corre antes rellenar-fecha-entrega.ts) · fecha en formato que no es texto ${plan.formatoNoTexto.length}`);
  const muestras = lote.slice(0, 20).map((c) => `${c.id}: ${c.antes ?? '(sin fecha)'} → ${c.despues}`);
  console.log(`Muestras (${muestras.length} de ${lote.length}${LIMIT ? `, --limit ${LIMIT}` : ''}):\n  ${muestras.join('\n  ') || '(ninguna)'}`);

  const escritos: CambioUltimoServicio[] = [];
  const cambiaron: string[] = [];
  if (APLICAR) {
    for (const c of lote) {
      const snap = snaps.get(c.id);
      if (!snap) continue;
      try {
        await snap.ref.update({ lastServiceDate: c.despues, updatedByUid: AUTOR.uid, updatedByName: AUTOR.name }, { lastUpdateTime: snap.updateTime });
        escritos.push(c);
      } catch {
        cambiaron.push(c.id);
      }
    }
    if (escritos.length > 0) {
      await registrarAuditoria(db, 'Vehículo', 'Editar', `Sincronizó la fecha de último servicio de ${escritos.length} vehículos con su última orden Entregado (scripts/sincronizar-ultimo-servicio.ts).`);
    }
  }
  const despues = (await planear()).plan;
  console.log(`DESPUÉS (relectura): por corregir ${despues.cambios.length} · ya correctos ${despues.correctos} · escritos ${escritos.length} · cambiaron y no se tocaron ${cambiaron.length}`);
  console.log(`Informe: ${guardarInforme(NOMBRE, { aplicado: APLICAR, destino, limit: LIMIT || null, antes: { porCorregir: plan.cambios.length, correctos: plan.correctos, sinEntregas: plan.sinEntregas.length, entregaSinFecha: plan.entregaSinFecha.length, formatoNoTexto: plan.formatoNoTexto.length }, despues: { porCorregir: despues.cambios.length, correctos: despues.correctos }, escritos, cambiaron, muestras })}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
}

async function revertir(rutaInforme: string) {
  const informe = JSON.parse(readFileSync(rutaInforme, 'utf8')) as { aplicado?: boolean; escritos?: CambioUltimoServicio[] };
  if (!informe.aplicado || !Array.isArray(informe.escritos)) abortar(NOMBRE, 'el informe no es de una corrida con --aplicar');
  const revertidos: string[] = [];
  const intactos: string[] = [];
  for (const c of informe.escritos) {
    const snap = await db.collection('vehicles').doc(c.id).get();
    if (!snap.exists || snap.get('lastServiceDate') !== c.despues || snap.get('updatedByUid') !== AUTOR.uid) {
      intactos.push(c.id);
      continue;
    }
    if (APLICAR) {
      await snap.ref.update({ lastServiceDate: c.antes ?? FieldValue.delete(), updatedByUid: AUTOR.uid, updatedByName: AUTOR.name }, { lastUpdateTime: snap.updateTime! });
    }
    revertidos.push(c.id);
  }
  if (APLICAR && revertidos.length > 0) {
    await registrarAuditoria(db, 'Vehículo', 'Editar', `Revirtió la sincronización de último servicio en ${revertidos.length} vehículos (scripts/sincronizar-ultimo-servicio.ts --revertir).`);
  }
  console.log(`${APLICAR ? 'Revertidos' : 'Se revertirían'}: ${revertidos.length} · cambiaron después y no se tocan: ${intactos.length}`);
  console.log(`Informe: ${guardarInforme(`revertir-${NOMBRE}`, { aplicado: APLICAR, destino, informe: rutaInforme, revertidos, intactos })}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
}

if (REVERTIR) await revertir(REVERTIR);
else await sincronizar();
