// Mide (SOLO LECTURA) el estado del punto de venta, compras e inventario para el Corte 10 del plan durango-carroceria:
// ventas a crédito viejas sin saldo (las marca scripts/marcar-credito-pos.ts), ventas sin costo congelado, compras a
// crédito sin vencimiento, cuentas por pagar por estado (incluye el esquema viejo 'pending'/'amount'), deuda de
// proveedores contra lo pendiente, stock negativo, proveedor 'none', categorías huérfanas o repetidas, movimientos de
// caja de ventas y compras sin `origin`, y qué roles tienen `pos:delete_sale` (D25: el Asesor cancela las del día) e
// `inventory:edit` (ajustar stock). También lo que el corte deja como pendiente: renglones de venta sin `inventoryItemId`
// (al cancelar caen al `itemId` y avisan de stock no restaurado), documentos sin `name` (los listados ordenan por nombre
// y Firestore los omite) y cuántas cuentas por pagar o ventas a crédito abiertas hay frente al tope de 500 de la pantalla.
// Imprime conteos y sumas agregadas; nunca nombres de clientes, teléfonos ni ids de documentos.
// Uso:
//   node scripts/medir-pos.ts            → producción (projectId de .firebaserc, llave de .env.local)
//   con FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* → el emulador
// No escribe nada en Firestore: no hay modo --aplicar. Deja un informe JSON (solo agregados) en ~/ranoro-informes/
// (o RANORO_INFORMES_DIR), fuera del repo.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { FieldPath, getFirestore, Timestamp, type CollectionReference, type DocumentData, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';

const NOMBRE = 'medir-pos';
const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGINA = 1000;
const TZ = 'America/Mexico_City';

function abortar(mensaje: string): never {
  console.error(`${NOMBRE}: ${mensaje}`);
  process.exit(1);
}

if (process.argv.length > 2) abortar(`no acepta argumentos (llegó ${process.argv.slice(2).join(' ')}): es solo lectura`);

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
  return { db: getFirestore(), destino: `producción (${projectId}), solo lectura` };
}

const dirInformes = resolve(process.env.RANORO_INFORMES_DIR || join(homedir(), 'ranoro-informes'));
if (dirInformes === RAIZ || dirInformes.startsWith(RAIZ + sep)) abortar(`los informes no van dentro del repo (${dirInformes})`);

const { db, destino } = iniciar();
console.log(`${NOMBRE} · ${destino}`);

type Conteo = Record<string, number>;
const sumar = (c: Conteo, k: string, n = 1) => { c[k] = Math.round(((c[k] ?? 0) + n) * 100) / 100; };
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

async function leerTodos(col: CollectionReference, campos: string[]): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const out: QueryDocumentSnapshot<DocumentData>[] = [];
  let ultimo: QueryDocumentSnapshot<DocumentData> | undefined;
  for (;;) {
    let q = col.orderBy(FieldPath.documentId()).select(...campos).limit(PAGINA);
    if (ultimo) q = q.startAfter(ultimo);
    const snap = await q.get();
    out.push(...snap.docs);
    if (snap.size < PAGINA) return out;
    ultimo = snap.docs[snap.docs.length - 1];
  }
}

const tipoDeFecha = (v: unknown) =>
  v === undefined ? 'ausente' : v === null || v === '' ? 'vacía' : v instanceof Timestamp ? 'Timestamp' : typeof v === 'string' ? (/^\d{4}-\d{2}-\d{2}$/.test(v) ? 'yyyy-MM-dd' : 'ISO/texto') : typeof v;
const mesMx = (v: unknown): string => {
  const d = v instanceof Timestamp ? v.toDate() : typeof v === 'string' ? new Date(v) : null;
  if (!d || !Number.isFinite(d.getTime())) return 'sin fecha';
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit' }).format(d);
};

function imprimir(titulo: string, c: Conteo) {
  const filas = Object.entries(c).sort((a, b) => b[1] - a[1]);
  console.log(`  ${titulo}:${filas.length ? '' : ' (ninguno)'}`);
  for (const [k, n] of filas) console.log(`    ${k}: ${n}`);
}

const informe: Record<string, unknown> = { destino, medido: new Date().toISOString() };
const TOPE_LISTADO = 500;
const itemIdsSueltos = new Set<string>();
const sinNombre = (v: unknown) => typeof v !== 'string' || v.trim() === '';

async function ventas() {
  const col = db.collection('sales');
  const total = (await col.count().get()).data().count;
  const docs = await leerTodos(col, ['status', 'payments', 'totalAmount', 'totalCost', 'costBasis', 'creditAmount', 'creditStatus', 'creditPayments', 'saleDate', 'invoiceId', 'items']);
  const porEstado: Conteo = {};
  const credito = { viejasSinSaldo: 0, viejasSinSaldoMonto: 0, viejasCanceladas: 0, nuevas: 0, nuevasPendiente: 0 };
  const viejasPorMes: Conteo = {};
  let sinCosto = 0, congeladas = 0, facturadasCredito = 0, creditoAbiertas = 0, conRenglonSuelto = 0;
  for (const d of docs) {
    const s = d.data();
    sumar(porEstado, String(s.status ?? 'sin estado'));
    if (s.creditStatus === 'Pendiente' || s.creditStatus === 'Pagado Parcialmente') creditoAbiertas++;
    if (s.status !== 'Cancelado' && Array.isArray(s.items)) {
      const sueltos = (s.items as Array<Record<string, unknown>>).filter((it) => it && it.isService !== true && !it.inventoryItemId);
      if (sueltos.length) conRenglonSuelto++;
      for (const it of sueltos) if (typeof it.itemId === 'string' && it.itemId) itemIdsSueltos.add(it.itemId);
    }
    if (s.costBasis === 'frozen') congeladas++;
    else if (!(num(s.totalCost) > 0)) sinCosto++;
    const pagosCredito = Array.isArray(s.payments) ? s.payments.filter((p: { method?: unknown }) => p?.method === 'Crédito') : [];
    const montoCredito = r2(pagosCredito.reduce((a: number, p: { amount?: unknown }) => a + num(p?.amount), 0));
    if (s.creditAmount !== undefined && s.creditAmount !== null) {
      credito.nuevas++;
      if (s.creditStatus === 'Pendiente' || s.creditStatus === 'Pagado Parcialmente') {
        const abonado = Array.isArray(s.creditPayments) ? s.creditPayments.reduce((a: number, p: { amount?: unknown }) => a + num(p?.amount), 0) : 0;
        credito.nuevasPendiente = r2(credito.nuevasPendiente + num(s.creditAmount) - abonado);
      }
    } else if (montoCredito > 0) {
      if (s.status === 'Cancelado') credito.viejasCanceladas++;
      else {
        credito.viejasSinSaldo++;
        credito.viejasSinSaldoMonto = r2(credito.viejasSinSaldoMonto + montoCredito);
        sumar(viejasPorMes, mesMx(s.saleDate));
      }
    }
    if (montoCredito > 0 && s.invoiceId) facturadasCredito++;
  }
  console.log(`\nVENTAS (count del servidor ${total}, leídas ${docs.length})`);
  imprimir('por estado', porEstado);
  console.log(`  costo congelado (costBasis frozen): ${congeladas} · sin costo congelado (se costean con el inventario de hoy): ${sinCosto}`);
  console.log(`  crédito VIEJO sin saldo (no canceladas): ${credito.viejasSinSaldo} por ${credito.viejasSinSaldoMonto} · viejas canceladas: ${credito.viejasCanceladas}`);
  imprimir('crédito viejo sin saldo por mes (CDMX)', viejasPorMes);
  console.log(`  crédito NUEVO (Corte 10): ${credito.nuevas} · pendiente abierto: ${credito.nuevasPendiente}`);
  console.log(`  ventas con crédito y CFDI timbrado (D19 ya no lo permite): ${facturadasCredito}`);
  console.log(`  ventas a crédito abiertas: ${creditoAbiertas} (la pestaña Crédito lee hasta ${TOPE_LISTADO})`);
  console.log(`  ventas no canceladas con un renglón de producto sin inventoryItemId: ${conRenglonSuelto}`);
  informe.ventas = { total, leidas: docs.length, porEstado, congeladas, sinCosto, credito, viejasPorMes, facturadasCredito, creditoAbiertas, conRenglonSuelto };
}

async function compras() {
  const col = db.collection('purchases');
  const total = (await col.count().get()).data().count;
  const docs = await leerTodos(col, ['status', 'paymentMethod', 'dueDate', 'note', 'taxes', 'invoiceTotal', 'payableAccountId']);
  const porMetodo: Conteo = {};
  const porEstado: Conteo = {};
  const vencimiento: Conteo = {};
  let creditoSinVencimiento = 0, conNota = 0, conIva = 0, creditoSinCuenta = 0;
  for (const d of docs) {
    const p = d.data();
    const metodo = String(p.paymentMethod ?? 'sin método');
    sumar(porMetodo, metodo);
    sumar(porEstado, String(p.status ?? 'sin estado'));
    if (/^cr[eé]dito$/i.test(metodo)) {
      sumar(vencimiento, tipoDeFecha(p.dueDate));
      if (!p.dueDate) creditoSinVencimiento++;
      if (!p.payableAccountId) creditoSinCuenta++;
    }
    if (typeof p.note === 'string' && p.note.trim()) conNota++;
    if (num(p.taxes) > 0) conIva++;
  }
  console.log(`\nCOMPRAS (count del servidor ${total}, leídas ${docs.length})`);
  imprimir('por método', porMetodo);
  imprimir('por estado', porEstado);
  imprimir('vencimiento de las de crédito (tipo)', vencimiento);
  console.log(`  a crédito sin vencimiento: ${creditoSinVencimiento} · a crédito sin cuenta por pagar: ${creditoSinCuenta} · con nota: ${conNota} · con IVA capturado: ${conIva}`);
  informe.compras = { total, leidas: docs.length, porMetodo, porEstado, vencimiento, creditoSinVencimiento, creditoSinCuenta, conNota, conIva };
}

async function cuentasYProveedores() {
  const cuentas = await leerTodos(db.collection('payableAccounts'), ['status', 'totalAmount', 'amount', 'paidAmount', 'supplierId', 'dueDate']);
  const porEstado: Conteo = {};
  const pendientePorEstado: Conteo = {};
  const pendientePorProveedor = new Map<string, number>();
  let esquemaViejo = 0, vencidas = 0, abiertas = 0;
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
  for (const d of cuentas) {
    const c = d.data();
    const estado = String(c.status ?? 'sin estado');
    sumar(porEstado, estado);
    if (c.totalAmount === undefined && c.amount !== undefined) esquemaViejo++;
    const pendiente = Math.max(0, r2(num(c.totalAmount ?? c.amount) - num(c.paidAmount)));
    if (estado === 'Cancelado' || estado === 'Pagado' || estado === 'paid') continue;
    abiertas++;
    sumar(pendientePorEstado, estado, pendiente);
    if (c.supplierId) pendientePorProveedor.set(String(c.supplierId), r2((pendientePorProveedor.get(String(c.supplierId)) ?? 0) + pendiente));
    const due = c.dueDate instanceof Timestamp ? new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(c.dueDate.toDate()) : typeof c.dueDate === 'string' ? c.dueDate.slice(0, 10) : '';
    if (pendiente > 0 && due && due < hoy) vencidas++;
  }
  const proveedores = await leerTodos(db.collection('suppliers'), ['debtAmount', 'name']);
  let conDeuda = 0, deudaTotal = 0, descuadrados = 0, proveedoresSinNombre = 0;
  for (const d of proveedores) {
    if (sinNombre(d.get('name'))) proveedoresSinNombre++;
    const deuda = r2(num(d.get('debtAmount')));
    if (deuda > 0) {
      conDeuda++;
      deudaTotal = r2(deudaTotal + deuda);
    }
    if (Math.abs(deuda - (pendientePorProveedor.get(d.id) ?? 0)) > 0.01) descuadrados++;
  }
  console.log(`\nCUENTAS POR PAGAR (${cuentas.length})`);
  imprimir('por estado (valor guardado)', porEstado);
  imprimir('pendiente abierto por estado', pendientePorEstado);
  console.log(`  con el esquema viejo (amount sin totalAmount): ${esquemaViejo} · vencidas con saldo: ${vencidas} · abiertas: ${abiertas} (la pestaña Compras lee hasta ${TOPE_LISTADO})`);
  console.log(`PROVEEDORES (${proveedores.length}): con deuda ${conDeuda} · deuda total ${deudaTotal} · deuda distinta de su pendiente abierto: ${descuadrados} · sin nombre: ${proveedoresSinNombre}`);
  informe.cuentasPorPagar = { total: cuentas.length, porEstado, pendientePorEstado, esquemaViejo, vencidas, abiertas };
  informe.proveedores = { total: proveedores.length, conDeuda, deudaTotal, descuadrados, sinNombre: proveedoresSinNombre };
}

async function inventario() {
  const items = await leerTodos(db.collection('inventoryItems'), ['stock', 'quantity', 'isService', 'isArchived', 'supplierId', 'category', 'salePrice', 'sellingPrice', 'name']);
  const categorias = await leerTodos(db.collection('inventoryCategories'), ['name']);
  const categoriasSinNombre = categorias.filter((c) => sinNombre(c.get('name'))).length;
  const articulosSinNombre = items.filter((i) => sinNombre(i.get('name'))).length;
  const idsInventario = new Set(items.map((i) => i.id));
  const itemIdsSinArticulo = [...itemIdsSueltos].filter((id) => !idsInventario.has(id)).length;
  const nombres: Conteo = {};
  for (const c of categorias) sumar(nombres, String(c.get('name') ?? '').trim().toLowerCase());
  const existentes = new Set(Object.keys(nombres));
  let negativos = 0, enCero = 0, archivados = 0, proveedorNone = 0, huerfanos = 0, sinPrecio = 0, servicios = 0;
  for (const d of items) {
    const i = d.data();
    if (i.isArchived === true) archivados++;
    if (i.isService === true) {
      servicios++;
      continue;
    }
    const stock = num(i.stock ?? i.quantity);
    if (stock < 0) negativos++;
    else if (stock === 0) enCero++;
    if (i.supplierId === 'none') proveedorNone++;
    if (i.category && !existentes.has(String(i.category).trim().toLowerCase())) huerfanos++;
    if (!(num(i.salePrice ?? i.sellingPrice) > 0)) sinPrecio++;
  }
  const repetidas = Object.values(nombres).filter((n) => n > 1).length;
  console.log(`\nINVENTARIO (${items.length} artículos, ${servicios} servicios)`);
  console.log(`  productos con stock negativo: ${negativos} · en cero: ${enCero} · archivados: ${archivados} · supplierId 'none': ${proveedorNone} · categoría sin documento: ${huerfanos} · sin precio de venta: ${sinPrecio}`);
  console.log(`  categorías: ${categorias.length} · nombres repetidos: ${repetidas} · categorías sin nombre: ${categoriasSinNombre} · artículos sin nombre: ${articulosSinNombre}`);
  console.log(`  itemId de renglones sin inventoryItemId: ${itemIdsSueltos.size} distintos · sin artículo con ese id (cancelar avisaría de stock no restaurado): ${itemIdsSinArticulo}`);
  informe.inventario = { articulos: items.length, servicios, negativos, enCero, archivados, proveedorNone, huerfanos, sinPrecio, categorias: categorias.length, repetidas, categoriasSinNombre, articulosSinNombre, itemIdsSueltos: itemIdsSueltos.size, itemIdsSinArticulo };
}

async function caja() {
  const col = db.collection('cashDrawerTransactions');
  const out: Record<string, { total: number; sinOrigin: number }> = {};
  for (const tipo of ['Venta', 'Compra', 'PagoProveedor']) {
    const total = (await col.where('relatedType', '==', tipo).count().get()).data().count;
    const docs = await col.where('relatedType', '==', tipo).select('origin').get();
    out[tipo] = { total, sinOrigin: docs.docs.filter((d) => !d.get('origin')).length };
  }
  console.log('\nCAJA ligada al POS (relatedType → total / sin origin)');
  for (const [k, v] of Object.entries(out)) console.log(`  ${k}: ${v.total} / ${v.sinOrigin}`);
  informe.caja = out;
}

async function roles() {
  const docs = await db.collection('appRoles').get();
  const conCancelar: string[] = [];
  const conPasados: string[] = [];
  const conAjustar: string[] = [];
  for (const d of docs.docs) {
    const perms = Array.isArray(d.get('permissions')) ? (d.get('permissions') as unknown[]) : [];
    const nombre = String(d.get('name') ?? d.id);
    if (perms.includes('pos:delete_sale')) conCancelar.push(nombre);
    if (perms.includes('pos:delete_sale') && perms.includes('finances:delete_entries')) conPasados.push(nombre);
    if (perms.includes('inventory:edit')) conAjustar.push(nombre);
  }
  console.log(`\nROLES (${docs.size}) · con pos:delete_sale (cancelan las del día): ${conCancelar.join(', ') || '(ninguno)'} · además finances:delete_entries (cancelan de otros días): ${conPasados.join(', ') || '(ninguno)'}`);
  console.log(`  con inventory:edit (ajustan stock): ${conAjustar.join(', ') || '(ninguno)'}`);
  console.log('  (el Superadministrador las tiene todas aunque su documento no las liste)');
  informe.roles = { total: docs.size, conCancelar, conPasados, conAjustar };
}

await ventas();
await compras();
await cuentasYProveedores();
await inventario();
await caja();
await roles();

mkdirSync(dirInformes, { recursive: true, mode: 0o700 });
const ruta = join(dirInformes, `${NOMBRE}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(ruta, JSON.stringify(informe, null, 2), { mode: 0o600 });
console.log(`\nInforme (solo agregados): ${ruta}`);
