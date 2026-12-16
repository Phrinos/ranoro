// Cancela las citas «Agendado» cuya fecha pasó hace más de N días (30 por defecto) y que no mueven dinero. Reemplaza la
// acción «Limpiar Citas Fantasma» de Opciones › Mantenimiento (D28, CAT-07), que escribía sin confirmar y sin rastro.
// Semántica de service.service › cancelService: status Cancelado, motivo, cancellationTimestamp, firma de quien cancela,
// previousStatus, la copia pública (publicServices) sincronizada y una entrada en auditLogs. Una cita con pagos o
// anticipo (Corte 21), CFDI o movimientos de caja ligados NO se toca: cancelarla mueve dinero (D31) y eso solo lo hace
// «Cancelar orden» con motivo. Las citas de valoración sin anticipo SÍ entran: si siguen «Agendado» pasado el plazo,
// nadie las atendió.
//
// DRY-RUN por defecto: solo escribe con --aplicar. Lo corre el dueño.
//   node scripts/cancelar-citas-vencidas.ts [--dias N] [--limit N]               → DRY-RUN
//   node scripts/cancelar-citas-vencidas.ts [--dias N] [--limit N] --aplicar     → cancela
//   node scripts/cancelar-citas-vencidas.ts --revertir <informe.json> [--aplicar] → regresa a «Agendado» lo que canceló
// Con FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* habla con el emulador. Idempotente: una cancelada ya no es
// «Agendado»; cada escritura es una transacción que revisa de nuevo la orden. Informe JSON solo con ids de orden y
// conteos (sin datos personales) en ~/ranoro-informes/ (o RANORO_INFORMES_DIR).
import { readFileSync } from 'node:fs';
import { FieldValue } from 'firebase-admin/firestore';
import { AUTOR, abortar, enteroPositivo, guardarInforme, iniciarFirestore, leerArgumentos, registrarAuditoria } from './lib/script-base.ts';
import { DIAS_CITA_VENCIDA, camposDeCancelacion, clasificarCitaVencida } from './lib/mantenimiento.ts';

const NOMBRE = 'cancelar-citas-vencidas';
const MOTIVO = 'Mantenimiento: cita vencida sin atender';
const { aplicar: APLICAR, valores } = leerArgumentos(NOMBRE, ['--dias', '--limit', '--revertir']);
const DIAS = valores['--dias'] ? enteroPositivo(NOMBRE, '--dias', valores['--dias']) : DIAS_CITA_VENCIDA;
const LIMIT = enteroPositivo(NOMBRE, '--limit', valores['--limit']);
const REVERTIR = valores['--revertir'] ?? null;
const { db, destino } = iniciarFirestore(NOMBRE);
console.log(`${APLICAR ? 'APLICAR' : 'DRY-RUN'} · ${REVERTIR ? 'revertir' : `cancelar citas con más de ${DIAS} días`} · ${destino}`);

const CAMPOS = ['status', 'appointmentDateTime', 'payments', 'depositAmount', 'invoiceId', 'invoiceStatus', 'invoicingAttemptKey', 'publicId'];

async function cancelar() {
  const agendadas = (await db.collection('serviceRecords').where('status', '==', 'Agendado').count().get()).data().count;
  const snap = await db.collection('serviceRecords').where('status', '==', 'Agendado').select(...CAMPOS).get();
  const ahora = new Date();
  const motivos: Record<string, number> = {};
  const elegibles: string[] = [];
  for (const d of snap.docs) {
    const orden = d.data();
    const enCaja = orden.status === 'Agendado' ? (await db.collection('cashDrawerTransactions').where('relatedId', '==', d.id).limit(1).count().get()).data().count : 0;
    const r = clasificarCitaVencida(orden, ahora, { dias: DIAS, movimientosDeCaja: enCaja });
    if (r.cancelable) elegibles.push(d.id);
    else motivos[r.motivo] = (motivos[r.motivo] ?? 0) + 1;
  }
  const lote = LIMIT ? elegibles.slice(0, LIMIT) : elegibles;
  console.log(`Agendado ANTES (count del servidor): ${agendadas} · leídas: ${snap.size}`);
  console.log(`Cancelables: ${elegibles.length}${LIMIT ? ` (se toman ${lote.length} por --limit)` : ''} · se quedan, por motivo:`, motivos);
  console.log(`Muestra de ids: ${lote.slice(0, 20).join(', ') || '(ninguna)'}`);

  const cancelados: string[] = [];
  const cambiaron: string[] = [];
  if (APLICAR) {
    for (const id of lote) {
      const ref = db.collection('serviceRecords').doc(id);
      const resultado = await db.runTransaction(async (tx) => {
        const cur = await tx.get(ref);
        if (!cur.exists) return 'cambio';
        const orden = cur.data() ?? {};
        const enCaja = (await tx.get(db.collection('cashDrawerTransactions').where('relatedId', '==', id).limit(1))).size;
        if (!clasificarCitaVencida(orden, new Date(), { dias: DIAS, movimientosDeCaja: enCaja }).cancelable) return 'cambio';
        const publicRef = db.collection('publicServices').doc(typeof orden.publicId === 'string' && orden.publicId.trim() ? orden.publicId : id);
        const publica = await tx.get(publicRef);
        tx.update(ref, { ...camposDeCancelacion(orden, MOTIVO, new Date().toISOString(), AUTOR), updatedAt: FieldValue.serverTimestamp() });
        if (publica.exists) tx.set(publicRef, { status: 'Cancelado', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        return 'ok';
      });
      (resultado === 'ok' ? cancelados : cambiaron).push(id);
    }
    if (cancelados.length > 0) {
      await registrarAuditoria(db, 'Servicio', 'Cancelar', `Canceló ${cancelados.length} citas vencidas sin dinero ni factura (scripts/cancelar-citas-vencidas.ts, más de ${DIAS} días).`);
    }
  }
  const despues = (await db.collection('serviceRecords').where('status', '==', 'Agendado').count().get()).data().count;
  console.log(`Agendado DESPUÉS (count del servidor): ${despues} · canceladas: ${cancelados.length} · cambiaron y no se tocaron: ${cambiaron.length}`);
  console.log(`Informe: ${guardarInforme(NOMBRE, { aplicado: APLICAR, destino, dias: DIAS, limit: LIMIT || null, antes: { agendado: agendadas }, despues: { agendado: despues }, motivos, elegibles: elegibles.length, cancelados, cambiaron, muestra: lote.slice(0, 20) })}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
}

async function revertir(rutaInforme: string) {
  const informe = JSON.parse(readFileSync(rutaInforme, 'utf8')) as { aplicado?: boolean; cancelados?: string[] };
  if (!informe.aplicado || !Array.isArray(informe.cancelados)) abortar(NOMBRE, 'el informe no es de una corrida con --aplicar');
  const revertidos: string[] = [];
  const intactos: string[] = [];
  for (const id of informe.cancelados) {
    const ref = db.collection('serviceRecords').doc(id);
    const ok = await db.runTransaction(async (tx) => {
      const cur = await tx.get(ref);
      const d = cur.data();
      if (!d || d.status !== 'Cancelado' || d.cancelledByUid !== AUTOR.uid || d.cancellationReason !== MOTIVO || d.previousStatus !== 'Agendado') return false;
      if (!APLICAR) return true;
      const publicRef = db.collection('publicServices').doc(typeof d.publicId === 'string' && d.publicId.trim() ? d.publicId : id);
      const publica = await tx.get(publicRef);
      tx.update(ref, {
        status: 'Agendado',
        cancellationReason: FieldValue.delete(),
        cancellationTimestamp: FieldValue.delete(),
        cancelledByUid: FieldValue.delete(),
        cancelledByName: FieldValue.delete(),
        previousStatus: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      if (publica.exists) tx.set(publicRef, { status: 'Agendado', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return true;
    });
    (ok ? revertidos : intactos).push(id);
  }
  if (APLICAR && revertidos.length > 0) {
    await registrarAuditoria(db, 'Servicio', 'Editar', `Revirtió ${revertidos.length} cancelaciones de citas vencidas (scripts/cancelar-citas-vencidas.ts --revertir).`);
  }
  console.log(`${APLICAR ? 'Revertidas' : 'Se revertirían'}: ${revertidos.length} · cambiaron después y no se tocan: ${intactos.length}`);
  console.log(`Informe: ${guardarInforme(`revertir-${NOMBRE}`, { aplicado: APLICAR, destino, informe: rutaInforme, revertidos, intactos })}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
}

if (REVERTIR) await revertir(REVERTIR);
else await cancelar();
