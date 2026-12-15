// Da saldo de crédito (D19, Corte 10) a las ventas del POS cobradas «a crédito» antes del Corte 10. Antes, el método
// 'Crédito' solo quedaba en `payments`: no había saldo, ni abonos, ni pestaña de crédito. La pestaña lista las ventas por
// `creditStatus`, así que sin este relleno las ventas viejas no aparecen. Escribe lo mismo que registerSale en una venta
// nueva a crédito: creditAmount = Σ pagos 'Crédito' (espejo de saleCreditAmount en src/lib/pos/sale-math.ts), creditPaid
// 0, creditPayments [] y creditStatus 'Pendiente' ('Cancelado' si la venta está cancelada). No crea movimientos de caja
// ni toca pagos, totales ni stock. El sistema viejo no registraba cobros posteriores: si una venta ya se cobró fuera del
// sistema, quedará como pendiente; por eso --desde permite marcar solo las recientes y el informe cuenta las de cada mes.
//
// DRY-RUN por defecto: solo escribe con --aplicar. Lo corre el dueño.
//   node scripts/marcar-credito-pos.ts                               → DRY-RUN contra producción (.firebaserc)
//   node scripts/marcar-credito-pos.ts --desde 2026-06-01            → solo ventas de ese día (CDMX) en adelante
//   node scripts/marcar-credito-pos.ts --aplicar [--limit N] [--desde yyyy-MM-dd]
//   node scripts/marcar-credito-pos.ts --revertir <informe.json> [--aplicar]
//                                                                    → quita lo que escribió esa corrida
//   Con FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* habla con el emulador.
// Idempotente: una venta que ya tiene creditAmount se salta, y cada escritura lleva la precondición de que la venta no
// cambió desde que se leyó. Cada venta escrita lleva la marca `creditBackfill` (monto, estado, fecha, autor claudio), con
// la que la reversa sabe qué es suyo. Informe JSON (ids de venta, montos y mes; sin nombres ni teléfonos) en
// ~/ranoro-informes/ (o RANORO_INFORMES_DIR), fuera del repo.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp, type DocumentData, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';

const NOMBRE = 'marcar-credito-pos';
const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const AUTOR = { uid: 'claudio', name: 'Cambios de Claudio' } as const;
const TZ = 'America/Mexico_City';
const CAMPOS = ['status', 'payments', 'creditAmount', 'creditStatus', 'creditBackfill', 'saleDate'];

function abortar(mensaje: string): never {
  console.error(`${NOMBRE}: ${mensaje}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const APLICAR = args.includes('--aplicar');
const CON_VALOR = ['--limit', '--revertir', '--desde'];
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
const DESDE = valorDe('--desde');
if (DESDE !== null && !/^\d{4}-\d{2}-\d{2}$/.test(DESDE)) abortar('--desde va en formato yyyy-MM-dd (día de CDMX)');
if (REVERTIR && (DESDE || LIMIT_TXT)) abortar('--revertir no se combina con --desde ni --limit');
const conocidas = new Set(['--aplicar', ...CON_VALOR]);
for (const [i, a] of args.entries()) {
  if (a.startsWith('--') && !conocidas.has(a)) abortar(`bandera desconocida: ${a}`);
  if (!a.startsWith('--') && !CON_VALOR.includes(args[i - 1] ?? '')) abortar(`argumento suelto: ${a}`);
}

function proyectoDeFirebaserc(): string {
  const rc = JSON.parse(readFileSync(join(RAIZ, '.firebaserc'), 'utf8')) as { projects?: { default?: string } };
  const id = rc.projects?.default;
  if (!id) abortar('.firebaserc sin projects.default');
  return id;
}

// Un carril (scripts/dev/carril.sh) declara el emulador en estos archivos: sin FIRESTORE_EMULATOR_HOST exportado, el
// script cargaría .env.local e iría a PRODUCCIÓN creyendo hablar con el emulador.
function guardaDeCarril() {
  const declaran = ['.env.development.local', '.env.production.local'].filter((f) => {
    const ruta = join(RAIZ, f);
    return existsSync(ruta) && /^\s*(export\s+)?FIRESTORE_EMULATOR_HOST\s*=\s*\S/m.test(readFileSync(ruta, 'utf8'));
  });
  if (declaran.length === 0) return;
  if (process.env.RANORO_CARRIL_A_PRODUCCION === '1') {
    console.warn(`AVISO: este árbol es un carril (${declaran.join(', ')}), pero RANORO_CARRIL_A_PRODUCCION=1 pide PRODUCCIÓN.`);
    return;
  }
  abortar(`este árbol es un carril configurado para el emulador (${declaran.join(', ')}). Exporta FIRESTORE_EMULATOR_HOST y GCLOUD_PROJECT=demo-*, o corre el script desde el árbol principal. Para ir a producción desde este carril a propósito: RANORO_CARRIL_A_PRODUCCION=1.`);
}

function iniciar(): { db: Firestore; destino: string } {
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const projectId = process.env.GCLOUD_PROJECT ?? '';
    if (!projectId.startsWith('demo-')) abortar(`con emulador, GCLOUD_PROJECT debe ser demo-* (llegó "${projectId}")`);
    initializeApp({ projectId });
    return { db: getFirestore(), destino: `emulador ${process.env.FIRESTORE_EMULATOR_HOST} (${projectId})` };
  }
  guardaDeCarril();
  const projectId = proyectoDeFirebaserc();
  const envLocal = join(RAIZ, '.env.local');
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY && existsSync(envLocal)) process.loadEnvFile(envLocal);
  if (process.env.FIRESTORE_EMULATOR_HOST) abortar('.env.local define FIRESTORE_EMULATOR_HOST: destino ambiguo, no sigo');
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) abortar('falta FIREBASE_SERVICE_ACCOUNT_KEY (en el entorno o en .env.local)');
  const sa = JSON.parse(raw) as { project_id?: string };
  if (sa.project_id !== projectId) abortar(`la llave es de "${sa.project_id}" y .firebaserc dice "${projectId}"`);
  initializeApp({ credential: cert(sa as Parameters<typeof cert>[0]), projectId });
  return { db: getFirestore(), destino: `PRODUCCIÓN (${projectId})` };
}

const dirInformes = resolve(process.env.RANORO_INFORMES_DIR || join(homedir(), 'ranoro-informes'));
if (dirInformes === RAIZ || dirInformes.startsWith(RAIZ + sep)) abortar(`los informes no van dentro del repo (${dirInformes})`);
const { db, destino } = iniciar();
const sello = new Date().toISOString().replace(/[:.]/g, '-');

function guardarInforme(nombre: string, datos: unknown): string {
  mkdirSync(dirInformes, { recursive: true, mode: 0o700 });
  const ruta = join(dirInformes, `${nombre}-${sello}.json`);
  writeFileSync(ruta, JSON.stringify(datos, null, 2), { mode: 0o600 });
  return ruta;
}

type Conteo = Record<string, number>;
const sumar = (c: Conteo, k: string) => { c[k] = (c[k] ?? 0) + 1; };
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const diaMx = (v: unknown): string | null => {
  const d = v instanceof Timestamp ? v.toDate() : typeof v === 'string' && v ? new Date(v) : null;
  if (!d || !Number.isFinite(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
};

interface Pendiente {
  id: string;
  dia: string | null;
  creditAmount: number;
  creditStatus: 'Pendiente' | 'Cancelado';
}

function montoCredito(data: DocumentData): number {
  const pagos = Array.isArray(data.payments) ? (data.payments as Array<{ method?: unknown; amount?: unknown }>) : [];
  return r2(pagos.filter((p) => p?.method === 'Crédito').reduce((s, p) => s + num(p?.amount), 0));
}

const sinSaldo = (data: DocumentData) => data.creditAmount === undefined || data.creditAmount === null;

async function ventas(): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  return (await db.collection('sales').select(...CAMPOS).get()).docs;
}

function clasificar(docs: QueryDocumentSnapshot<DocumentData>[]) {
  const pendientes: Pendiente[] = [];
  const anteriores: Pendiente[] = [];
  const sinFecha: string[] = [];
  for (const d of docs) {
    const data = d.data();
    if (!sinSaldo(data)) continue;
    const creditAmount = montoCredito(data);
    if (!(creditAmount > 0)) continue;
    const p: Pendiente = { id: d.id, dia: diaMx(data.saleDate), creditAmount, creditStatus: data.status === 'Cancelado' ? 'Cancelado' : 'Pendiente' };
    if (DESDE) {
      if (!p.dia) {
        sinFecha.push(d.id);
        continue;
      }
      if (p.dia < DESDE) {
        anteriores.push(p);
        continue;
      }
    }
    pendientes.push(p);
  }
  return { pendientes, anteriores, sinFecha };
}

async function marcar() {
  const total = (await db.collection('sales').count().get()).data().count;
  const docs = await ventas();
  const porId = new Map(docs.map((d) => [d.id, d]));
  const { pendientes, anteriores, sinFecha } = clasificar(docs);
  console.log(`Ventas (count del servidor): ${total} · leídas: ${docs.length}`);
  console.log(`A crédito sin saldo, ANTES: ${pendientes.length + anteriores.length + sinFecha.length}${DESDE ? ` (desde ${DESDE}: ${pendientes.length} · anteriores, no se tocan: ${anteriores.length} · sin fecha legible, no se tocan: ${sinFecha.length})` : ''}`);

  const porMes: Conteo = {};
  const porEstado: Conteo = {};
  let monto = 0;
  for (const p of pendientes) {
    sumar(porMes, p.dia ? p.dia.slice(0, 7) : 'sin fecha');
    sumar(porEstado, p.creditStatus);
    if (p.creditStatus === 'Pendiente') monto = r2(monto + p.creditAmount);
  }
  console.log('  mes de la venta (CDMX):', porMes);
  console.log('  estado que quedará:', porEstado, `· saldo pendiente que aparecerá: ${monto}`);

  const lote = LIMIT ? pendientes.slice(0, LIMIT) : pendientes;
  const muestras = lote.slice(0, 20).map((p) => `${p.id} (${p.dia ?? 'sin fecha'}): sin saldo → creditAmount ${p.creditAmount}, ${p.creditStatus}`);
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
            creditAmount: p.creditAmount,
            creditPaid: 0,
            creditPayments: [],
            creditStatus: p.creditStatus,
            creditBackfill: { amount: p.creditAmount, status: p.creditStatus, at: FieldValue.serverTimestamp(), byUid: AUTOR.uid, byName: AUTOR.name },
            updatedByUid: AUTOR.uid,
            updatedByName: AUTOR.name,
          },
          { lastUpdateTime: snap.updateTime },
        );
        escritos.push(p);
      } catch (e) {
        // La venta cambió desde la lectura (p. ej. la cancelaron en este momento): no se pisa; la próxima corrida la ve.
        cambiaron.push(p.id);
        console.warn(`  ${p.id}: no se escribió (${e instanceof Error ? e.message.split('\n')[0] : String(e)})`);
      }
    }
    if (escritos.length > 0) {
      await db.collection('auditLogs').add({
        actionType: 'Editar',
        description: `Dio saldo de crédito a ${escritos.length} ventas POS a crédito anteriores al Corte 10 (scripts/marcar-credito-pos.ts${DESDE ? ` --desde ${DESDE}` : ''}).`,
        entityType: 'Venta',
        userId: AUTOR.uid,
        userName: AUTOR.name,
        userEmail: '',
        createdAt: new Date().toISOString(),
      });
    }
  }

  const despues = clasificar(await ventas());
  const despuesTotal = despues.pendientes.length + despues.anteriores.length + despues.sinFecha.length;
  console.log(`A crédito sin saldo, DESPUÉS (relectura): ${despuesTotal} · escritas: ${escritos.length} · cambiaron y no se tocaron: ${cambiaron.length}`);
  const ruta = guardarInforme(NOMBRE, {
    aplicado: APLICAR,
    destino,
    desde: DESDE,
    limit: LIMIT || null,
    antes: { total, sinSaldo: pendientes.length + anteriores.length + sinFecha.length, enAlcance: pendientes.length, anteriores: anteriores.length, sinFecha: sinFecha.length },
    despues: { sinSaldo: despuesTotal },
    porMes,
    porEstado,
    saldoPendiente: monto,
    escritos,
    cambiaron,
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
    const snap = await db.collection('sales').doc(p.id).get();
    const marca = snap.get('creditBackfill') as { byUid?: unknown; amount?: unknown } | undefined;
    const abonos = snap.get('creditPayments') as unknown[] | undefined;
    // Solo lo que sigue siendo de esta corrida: con abonos registrados después, quitar el saldo dejaría caja sin venta.
    if (!snap.exists || marca?.byUid !== AUTOR.uid || marca.amount !== p.creditAmount || (Array.isArray(abonos) && abonos.length > 0)) {
      intactos.push(p.id);
      continue;
    }
    if (APLICAR) {
      await snap.ref.update(
        {
          creditAmount: FieldValue.delete(),
          creditPaid: FieldValue.delete(),
          creditPayments: FieldValue.delete(),
          creditStatus: FieldValue.delete(),
          creditBackfill: FieldValue.delete(),
          updatedByUid: AUTOR.uid,
          updatedByName: AUTOR.name,
        },
        { lastUpdateTime: snap.updateTime! },
      );
    }
    revertidos.push(p.id);
  }
  if (APLICAR && revertidos.length > 0) {
    await db.collection('auditLogs').add({
      actionType: 'Editar',
      description: `Revirtió el saldo de crédito de ${revertidos.length} ventas POS (scripts/marcar-credito-pos.ts --revertir).`,
      entityType: 'Venta',
      userId: AUTOR.uid,
      userName: AUTOR.name,
      userEmail: '',
      createdAt: new Date().toISOString(),
    });
  }
  console.log(`${APLICAR ? 'Revertidas' : 'Se revertirían'}: ${revertidos.length} · con abonos o cambiadas después, no se tocan: ${intactos.length}`);
  const ruta = guardarInforme(`revertir-${NOMBRE}`, { aplicado: APLICAR, destino, informe: rutaInforme, revertidos, intactos });
  console.log(`Informe: ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
}

console.log(`${APLICAR ? 'APLICAR' : 'DRY-RUN'} · ${REVERTIR ? 'revertir' : 'marcar'} · ${destino}`);
if (REVERTIR) await revertir(REVERTIR);
else await marcar();
