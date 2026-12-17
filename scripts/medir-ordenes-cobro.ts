// Mide (SOLO LECTURA) lo que toca el Corte 6 en las órdenes: estados retirados, folios, total legacy, cobros y CFDI de
// las entregadas, y movimientos de caja duplicados o sin contra-asiento. Imprime conteos agregados; nunca ids, folios,
// nombres, teléfonos ni montos de un documento.
// Desde el Corte 21 (D30, D31) el anticipo de carrocería entra a caja antes de entregar, con ids fijos
// `<orden>__deposit` y `<orden>__deposit_fee`: en una orden abierta, o cancelada con el anticipo retenido, eso es lo
// esperado y se cuenta aparte; cualquier otro movimiento sigue siendo anomalía.
// Uso:
//   node scripts/medir-ordenes-cobro.ts            → producción (projectId de .firebaserc, llave de .env.local)
//   con FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* → el emulador
// No escribe nada: no hay modo --aplicar.
import { readFileSync, existsSync } from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { guardaDeCarril } from './lib/script-base.ts';

const TOLERANCIA = 0.01;
const FINALES = new Set(['Entregado', 'Cancelado']);
const EDITABLES = new Set(['Cotizacion', 'Agendado', 'Autorizado', 'En Taller']);

function abortar(mensaje: string): never {
  console.error(`medir-ordenes-cobro: ${mensaje}`);
  process.exit(1);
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
  guardaDeCarril('medir-ordenes-cobro');
  const projectId = proyectoDeFirebaserc();
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY && existsSync('.env.local')) process.loadEnvFile('.env.local');
  if (process.env.FIRESTORE_EMULATOR_HOST) abortar('.env.local define FIRESTORE_EMULATOR_HOST: destino ambiguo, no sigo');
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) abortar('falta FIREBASE_SERVICE_ACCOUNT_KEY (en el entorno o en .env.local)');
  const sa = JSON.parse(raw) as { project_id?: string };
  if (sa.project_id !== projectId) abortar(`la llave es de "${sa.project_id}" y .firebaserc dice "${projectId}"`);
  initializeApp({ credential: cert(sa as Parameters<typeof cert>[0]), projectId });
  return { db: getFirestore(), destino: `producción (${projectId}), solo lectura` };
}

type Conteo = Record<string, number>;
const sumar = (c: Conteo, k: string, n = 1) => {
  c[k] = (c[k] ?? 0) + n;
};
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};
const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function imprimir(titulo: string, c: Conteo) {
  console.log(`  ${titulo}:`);
  const filas = Object.entries(c).sort((a, b) => b[1] - a[1]);
  if (filas.length === 0) console.log('    (ninguna)');
  for (const [k, n] of filas) console.log(`    ${k}: ${n}`);
}

/** Formato del folio sin imprimirlo: el consecutivo del Corte 6, el aleatorio de Mantenimiento u otro. */
function formatoDeFolio(folio: unknown): string {
  const f = texto(folio);
  if (!f) return 'sin folio';
  if (/^RNR-\d{5,}$/.test(f)) return 'RNR consecutivo (RNR-00001)';
  if (/^RNR-[A-Za-z0-9_-]{8}$/.test(f)) return 'RNR aleatorio de 8 (Mantenimiento)';
  if (/^RNR-/.test(f)) return 'RNR con otro largo';
  return 'otro formato';
}

const { db, destino } = iniciar();
console.log(`Medición de órdenes y cobro (Corte 6) — ${destino}. Cero escrituras.`);

interface Orden {
  status: string;
  total: number;
  folio: string;
  /** D31: canceló con la pintura ya pedida y el taller retuvo el anticipo. */
  anticipoRetenido: boolean;
}

/** Los movimientos del anticipo de la orden (ids fijos de registerServiceDeposit en service.service.ts). */
const esDeAnticipo = (movimientoId: string, ordenId: string): boolean =>
  movimientoId === `${ordenId}__deposit` || movimientoId === `${ordenId}__deposit_fee`;

async function ordenes(): Promise<Map<string, Orden>> {
  const snap = await db
    .collection('serviceRecords')
    .select('status', 'folio', 'folioPending', 'total', 'totalCost', 'payments', 'invoiceId', 'invoiceStatus', 'deliveryDateTime', 'retainedDeposit')
    .get();
  const porEstado: Conteo = {}, folios: Conteo = {}, sinFolio: Conteo = {}, legacyTotal: Conteo = {};
  const entregadas: Conteo = {}, cfdi: Conteo = {};
  const vistos = new Map<string, number>();
  let folioPendiente = 0;
  const mapa = new Map<string, Orden>();

  for (const d of snap.docs) {
    const o = d.data();
    const status = texto(o.status) || '∅';
    const total = num(o.totalCost);
    mapa.set(d.id, { status, total, folio: texto(o.folio), anticipoRetenido: num(o.retainedDeposit) > 0 });
    sumar(porEstado, EDITABLES.has(status) || FINALES.has(status) ? status : `${status} (retirado o desconocido)`);

    sumar(folios, formatoDeFolio(o.folio));
    const f = texto(o.folio);
    if (f) vistos.set(f, (vistos.get(f) ?? 0) + 1);
    else sumar(sinFolio, FINALES.has(status) ? `${status}: se queda con los últimos 6 del id` : `${status}: se numera al abrirla (staff)`);
    if (o.folioPending === true) folioPendiente++;

    if (o.total !== undefined && o.total !== null && Math.abs(num(o.total) - total) > TOLERANCIA) {
      sumar(legacyTotal, status);
    }

    const invoiced = texto(o.invoiceId) !== '' && !['canceled', 'cancelled'].includes(texto(o.invoiceStatus));
    if (invoiced) sumar(cfdi, status);

    if (status === 'Entregado') {
      const pagos = Array.isArray(o.payments) ? (o.payments as Array<Record<string, unknown>>) : [];
      const pagado = pagos.reduce((s, p) => s + num(p?.amount), 0);
      if (pagos.length === 0) sumar(entregadas, 'sin pagos (cancelarla devolvería stock que quizá nunca se descontó)');
      else if (Math.abs(pagado - total) > TOLERANCIA) sumar(entregadas, pagado > total ? 'pagos > total' : 'pagos < total');
      else sumar(entregadas, 'pagos = total');
      if (pagos.some((p) => texto(p?.method) === 'Crédito')) sumar(entregadas, 'con algún pago a Crédito');
      if (!texto(o.deliveryDateTime) && !(o.deliveryDateTime && typeof o.deliveryDateTime === 'object')) sumar(entregadas, 'sin deliveryDateTime');
    }
  }

  const repetidos = [...vistos.values()].filter((n) => n > 1);
  const counter = await db.doc('system/serviceFolioCounter').get();

  console.log(`\nserviceRecords: ${snap.size}`);
  imprimir('por estado', porEstado);
  imprimir('formato de folio', folios);
  imprimir('sin folio, por estado', sinFolio);
  console.log(`  folios repetidos: ${repetidos.length} folios en ${repetidos.reduce((s, n) => s + n, 0)} órdenes`);
  console.log(`  con folioPending (folio sin asignar tras crear): ${folioPendiente}`);
  console.log(`  contador system/serviceFolioCounter: ${counter.exists ? `existe (último ${num(counter.get('last'))})` : 'no existe (arranca en RNR-00001)'}`);
  imprimir('campo legacy `total` distinto de totalCost (SRV-25), por estado', legacyTotal);
  imprimir('Entregado: pagos frente al total', entregadas);
  imprimir('con CFDI vigente (no se cancelan sin cancelar el CFDI), por estado', cfdi);
  return mapa;
}

async function caja(mapa: Map<string, Orden>) {
  const snap = await db
    .collection('cashDrawerTransactions')
    .select('type', 'relatedType', 'relatedId', 'amount', 'origin', 'reversalOf', 'concept')
    .get();
  const porOrden = new Map<string, { entradas: number; nEntradas: number; ids: string[] }>();
  const reversadas = new Set<string>();
  for (const d of snap.docs) {
    const t = d.data();
    if (texto(t.reversalOf)) {
      reversadas.add(texto(t.reversalOf));
      continue;
    }
    const relatedId = texto(t.relatedId);
    if (!relatedId || !mapa.has(relatedId)) continue;
    const fila = porOrden.get(relatedId) ?? { entradas: 0, nEntradas: 0, ids: [] };
    fila.ids.push(d.id);
    if (t.type === 'Entrada') {
      fila.entradas += num(t.amount);
      fila.nEntradas++;
    }
    porOrden.set(relatedId, fila);
  }

  const resultado: Conteo = {};
  const esperado: Conteo = {};
  for (const [id, fila] of porOrden) {
    const orden = mapa.get(id)!;
    const anticipo = fila.ids.filter((x) => esDeAnticipo(x, id));
    const otros = fila.ids.filter((x) => !esDeAnticipo(x, id));
    const vivos = fila.ids.filter((x) => !reversadas.has(x));
    const vivosNoEsperados = orden.anticipoRetenido ? vivos.filter((x) => !esDeAnticipo(x, id)) : vivos;
    if (orden.status === 'Entregado' && fila.entradas > orden.total + TOLERANCIA) sumar(resultado, 'Entregado: entradas de caja > total (cobro duplicado probable, FIN-V01)');
    if (orden.status === 'Entregado' && fila.nEntradas > 1 && fila.entradas > orden.total + TOLERANCIA) sumar(resultado, '  …de ellas con más de una entrada');
    if (orden.status === 'Cancelado' && vivosNoEsperados.length > 0) sumar(resultado, 'Cancelado con movimientos de caja sin contra-asiento');
    if (orden.status === 'Cancelado' && orden.anticipoRetenido && vivos.some((x) => esDeAnticipo(x, id))) sumar(esperado, 'Cancelado con el anticipo retenido en caja (D31)');
    if (!FINALES.has(orden.status) && otros.length > 0) sumar(resultado, `${orden.status}: con movimientos de caja (cobro antes de entregar; cobrarla duplicaría entradas)`);
    if (!FINALES.has(orden.status) && anticipo.length > 0) sumar(esperado, `${orden.status}: con el anticipo en caja (D30)`);
  }
  let canceladas = 0;
  for (const o of mapa.values()) if (o.status === 'Cancelado') canceladas++;

  console.log(`\ncashDrawerTransactions ligados a órdenes: ${[...porOrden.values()].reduce((s, f) => s + f.ids.length, 0)} en ${porOrden.size} órdenes`);
  imprimir('anomalías por orden', resultado);
  imprimir('esperado desde el Corte 21 (no es anomalía)', esperado);
  console.log(`  órdenes Canceladas en total: ${canceladas} (las que se cancelaron con el código viejo ya no tienen caja: se borró)`);
}

const mapa = await ordenes();
await caja(mapa);
console.log('\nNada se escribió en Firestore.');
