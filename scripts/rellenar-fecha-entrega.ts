// Rellena `deliveryDateTime` en las órdenes «Entregado» que no lo tienen. Caja, Movimientos, Resumen, el corte y el
// cron del tablero consultan las órdenes por ese campo (acta 004): sin él, esa venta no aparece en ningún reporte.
// La fecha sale de src/lib/service-delivery-date.ts, la misma regla que aplica la app al guardar: completedAt, closedAt,
// el último pago, serviceDate, receptionDateTime y createdAt, en ese orden. Si la orden no trae ninguna, no se inventa:
// se reporta y no se toca. Solo se rellena el campo que FALTA (ausente, null o vacío); un valor presente que no se puede
// leer se reporta como ilegible y tampoco se toca.
//
// DRY-RUN por defecto: solo escribe con --aplicar. Lo corre el dueño.
//   node scripts/rellenar-fecha-entrega.ts                          → DRY-RUN contra producción (.firebaserc)
//   node scripts/rellenar-fecha-entrega.ts --limit 20               → DRY-RUN acotado
//   node scripts/rellenar-fecha-entrega.ts --aplicar [--limit N]    → escribe
//   node scripts/rellenar-fecha-entrega.ts --revertir <informe.json> [--aplicar]
//                                                                   → quita lo que escribió esa corrida
//   Con FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* habla con el emulador.
// Idempotente: una orden que ya tiene fecha válida se salta, y cada escritura lleva la precondición de que la orden no
// cambió desde que se leyó. Cada orden escrita lleva la marca `deliveryDateBackfill` (fuente, fecha, autor claudio), con
// la que la reversa sabe qué es suyo. Informe JSON (ids de orden, fechas y fuente; sin datos personales) en
// ~/ranoro-informes/ (o RANORO_INFORMES_DIR), fuera del repo.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { cert, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type DocumentData, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import type * as DeliveryDate from '../src/lib/service-delivery-date';
import { guardaDeCarril } from './lib/script-base.ts';

// node no resuelve el alias '@/' ni imports sin extensión: el módulo compartido se carga por URL (no tiene imports).
const { hasDeliveryDate, inferDeliveryDate, isMissingDeliveryDate } = (await import(
  new URL('../src/lib/service-delivery-date.ts', import.meta.url).href
)) as typeof DeliveryDate;

const AUTOR = { uid: 'claudio', name: 'Cambios de Claudio' } as const;
const CAMPOS = ['status', 'deliveryDateTime', 'completedAt', 'closedAt', 'payments', 'serviceDate', 'receptionDateTime', 'createdAt', 'deliveryDateBackfill'];

function abortar(mensaje: string): never {
  console.error(`rellenar-fecha-entrega: ${mensaje}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const APLICAR = args.includes('--aplicar');
const valorDe = (flag: string): string | null => {
  const i = args.indexOf(flag);
  if (i < 0) return null;
  const v = args[i + 1];
  if (!v || v.startsWith('--')) abortar(`${flag} necesita un valor`);
  return v;
};
const LIMIT_TXT = valorDe('--limit');
const LIMIT = LIMIT_TXT === null ? 0 : Number(LIMIT_TXT);
if (LIMIT_TXT !== null && (!Number.isInteger(LIMIT) || LIMIT <= 0)) abortar('--limit debe ser un entero mayor que 0');
const REVERTIR = valorDe('--revertir');
const conocidas = new Set(['--aplicar', '--limit', '--revertir']);
for (const [i, a] of args.entries()) {
  if (a.startsWith('--') && !conocidas.has(a)) abortar(`bandera desconocida: ${a}`);
  if (!a.startsWith('--') && !['--limit', '--revertir'].includes(args[i - 1] ?? '')) abortar(`argumento suelto: ${a}`);
}

function proyectoDeFirebaserc(): string {
  const rc = JSON.parse(readFileSync('.firebaserc', 'utf8')) as { projects?: { default?: string } };
  const id = rc.projects?.default;
  if (!id) abortar('.firebaserc sin projects.default');
  return id;
}

function iniciar(): { db: Firestore; destino: string } {
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const projectId = process.env.GCLOUD_PROJECT ?? '';
    if (!projectId.startsWith('demo-')) abortar(`con emulador, GCLOUD_PROJECT debe ser demo-* (llegó "${projectId}")`);
    initializeApp({ projectId });
    return { db: getFirestore(), destino: `emulador ${process.env.FIRESTORE_EMULATOR_HOST} (${projectId})` };
  }
  guardaDeCarril('rellenar-fecha-entrega');
  const projectId = proyectoDeFirebaserc();
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY && existsSync('.env.local')) process.loadEnvFile('.env.local');
  if (process.env.FIRESTORE_EMULATOR_HOST) abortar('.env.local define FIRESTORE_EMULATOR_HOST: destino ambiguo, no sigo');
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) abortar('falta FIREBASE_SERVICE_ACCOUNT_KEY (en el entorno o en .env.local)');
  const sa = JSON.parse(raw) as { project_id?: string };
  if (sa.project_id !== projectId) abortar(`la llave es de "${sa.project_id}" y .firebaserc dice "${projectId}"`);
  initializeApp({ credential: cert(sa as Parameters<typeof cert>[0]), projectId });
  return { db: getFirestore(), destino: `PRODUCCIÓN (${projectId})` };
}

const { db, destino } = iniciar();
const sello = new Date().toISOString().replace(/[:.]/g, '-');
const dirInformes = process.env.RANORO_INFORMES_DIR || join(homedir(), 'ranoro-informes');

function guardarInforme(nombre: string, datos: unknown): string {
  mkdirSync(dirInformes, { recursive: true });
  const ruta = join(dirInformes, `${nombre}-${sello}.json`);
  writeFileSync(ruta, JSON.stringify(datos, null, 2));
  return ruta;
}

type Conteo = Record<string, number>;
const sumar = (c: Conteo, k: string) => { c[k] = (c[k] ?? 0) + 1; };

function estadoDeFecha(v: unknown): string {
  if (v === undefined) return 'ausente';
  if (v === null) return 'null';
  return 'vacía';
}

interface Pendiente {
  id: string;
  antes: string;
  deliveryDateTime: string;
  source: string;
}

async function entregadas(): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const snap = await db.collection('serviceRecords').where('status', '==', 'Entregado').select(...CAMPOS).get();
  return snap.docs;
}

function clasificar(docs: QueryDocumentSnapshot<DocumentData>[]) {
  const pendientes: Pendiente[] = [];
  const sinCandidata: string[] = [];
  // Presentes pero ilegibles: no se pisan (pueden ser una fecha real en otro formato); se reportan para revisarlas.
  const ilegibles: string[] = [];
  for (const d of docs) {
    const data = d.data();
    if (hasDeliveryDate(data)) continue;
    if (!isMissingDeliveryDate(data.deliveryDateTime)) {
      ilegibles.push(d.id);
      continue;
    }
    const inferida = inferDeliveryDate(data);
    if (!inferida) {
      sinCandidata.push(d.id);
      continue;
    }
    pendientes.push({ id: d.id, antes: estadoDeFecha(data.deliveryDateTime), deliveryDateTime: inferida.date.toISOString(), source: inferida.source });
  }
  return { pendientes, sinCandidata, ilegibles };
}

async function rellenar() {
  const total = (await db.collection('serviceRecords').where('status', '==', 'Entregado').count().get()).data().count;
  const docs = await entregadas();
  const porId = new Map(docs.map((d) => [d.id, d]));
  const { pendientes, sinCandidata, ilegibles } = clasificar(docs);
  console.log(`Entregado (count del servidor): ${total} · leídas: ${docs.length}`);
  console.log(`Sin fecha de entrega, ANTES: ${pendientes.length + sinCandidata.length} (con fecha candidata: ${pendientes.length} · sin ninguna fecha: ${sinCandidata.length}) · con valor ilegible (no se toca): ${ilegibles.length}`);

  const porFuente: Conteo = {};
  const porMes: Conteo = {};
  const porAntes: Conteo = {};
  for (const p of pendientes) {
    sumar(porFuente, p.source);
    sumar(porMes, p.deliveryDateTime.slice(0, 7));
    sumar(porAntes, p.antes);
  }
  console.log('  fuente de la fecha:', porFuente);
  console.log('  estado previo del campo:', porAntes);
  console.log('  mes de la fecha que se pondrá (UTC):', porMes);

  const lote = LIMIT ? pendientes.slice(0, LIMIT) : pendientes;
  const muestras = lote.slice(0, 20).map((p) => `${p.id}: ${p.antes} → ${p.deliveryDateTime} [${p.source}]`);
  console.log(`Muestras (${muestras.length} de ${lote.length}${LIMIT ? `, --limit ${LIMIT}` : ''}):\n  ${muestras.join('\n  ') || '(ninguna)'}`);

  const escritos: Pendiente[] = [];
  const cambiaron: string[] = [];
  if (APLICAR) {
    for (const p of lote) {
      const snap = porId.get(p.id);
      if (!snap) continue;
      try {
        await snap.ref.update(
          {
            deliveryDateTime: p.deliveryDateTime,
            deliveryDateBackfill: { source: p.source, value: p.deliveryDateTime, at: FieldValue.serverTimestamp(), byUid: AUTOR.uid, byName: AUTOR.name },
            updatedByUid: AUTOR.uid,
            updatedByName: AUTOR.name,
          },
          { lastUpdateTime: snap.updateTime },
        );
        escritos.push(p);
      } catch (e) {
        // La orden cambió desde la lectura (p. ej. la cobraron en este momento): no se pisa; la próxima corrida la ve.
        cambiaron.push(p.id);
        console.warn(`  ${p.id}: no se escribió (${e instanceof Error ? e.message.split('\n')[0] : String(e)})`);
      }
    }
    if (escritos.length > 0) {
      await db.collection('auditLogs').add({
        actionType: 'Editar',
        description: `Rellenó la fecha de entrega de ${escritos.length} órdenes Entregado que no la tenían (scripts/rellenar-fecha-entrega.ts).`,
        entityType: 'Servicio',
        userId: AUTOR.uid,
        userName: AUTOR.name,
        userEmail: '',
        createdAt: new Date().toISOString(),
      });
    }
  }

  const despues = clasificar(await entregadas());
  const despuesTotal = despues.pendientes.length + despues.sinCandidata.length;
  console.log(`Sin fecha de entrega, DESPUÉS (relectura): ${despuesTotal} · ilegibles: ${despues.ilegibles.length} · escritas: ${escritos.length} · cambiaron y no se tocaron: ${cambiaron.length}`);
  const ruta = guardarInforme('rellenar-fecha-entrega', {
    aplicado: APLICAR,
    destino,
    limit: LIMIT || null,
    antes: { total, sinFecha: pendientes.length + sinCandidata.length, conCandidata: pendientes.length, sinCandidata: sinCandidata.length, ilegibles: ilegibles.length },
    despues: { sinFecha: despuesTotal, ilegibles: despues.ilegibles.length },
    porFuente,
    porMes,
    escritos,
    cambiaron,
    sinCandidata,
    ilegibles,
    pendientes: APLICAR ? [] : lote,
  });
  console.log(`Informe: ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
}

async function revertir(rutaInforme: string) {
  const informe = JSON.parse(readFileSync(rutaInforme, 'utf8')) as { aplicado?: boolean; escritos?: Pendiente[] };
  if (!informe.aplicado || !Array.isArray(informe.escritos)) abortar('el informe no es de una corrida con --aplicar');
  const revertidos: string[] = [];
  const intactos: string[] = [];
  for (const p of informe.escritos) {
    const snap = await db.collection('serviceRecords').doc(p.id).get();
    const marca = snap.get('deliveryDateBackfill') as { byUid?: unknown; value?: unknown } | undefined;
    // Solo lo que sigue siendo de esta corrida: si alguien cobró o cambió la fecha después, se respeta.
    if (!snap.exists || marca?.byUid !== AUTOR.uid || marca.value !== p.deliveryDateTime || snap.get('deliveryDateTime') !== p.deliveryDateTime) {
      intactos.push(p.id);
      continue;
    }
    if (APLICAR) {
      await snap.ref.update(
        { deliveryDateTime: FieldValue.delete(), deliveryDateBackfill: FieldValue.delete(), updatedByUid: AUTOR.uid, updatedByName: AUTOR.name },
        { lastUpdateTime: snap.updateTime! },
      );
    }
    revertidos.push(p.id);
  }
  if (APLICAR && revertidos.length > 0) {
    await db.collection('auditLogs').add({
      actionType: 'Editar',
      description: `Revirtió el relleno de fecha de entrega en ${revertidos.length} órdenes (scripts/rellenar-fecha-entrega.ts --revertir).`,
      entityType: 'Servicio',
      userId: AUTOR.uid,
      userName: AUTOR.name,
      userEmail: '',
      createdAt: new Date().toISOString(),
    });
  }
  console.log(`${APLICAR ? 'Revertidas' : 'Se revertirían'}: ${revertidos.length} · cambiaron después y no se tocan: ${intactos.length}`);
  const ruta = guardarInforme('revertir-fecha-entrega', { aplicado: APLICAR, destino, informe: rutaInforme, revertidos, intactos });
  console.log(`Informe: ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
}

console.log(`${APLICAR ? 'APLICAR' : 'DRY-RUN'} · ${REVERTIR ? 'revertir' : 'rellenar'} · ${destino}`);
if (REVERTIR) await revertir(REVERTIR);
else await rellenar();
