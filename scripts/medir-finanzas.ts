// Mide (SOLO LECTURA) la forma de los datos de dinero: caja, órdenes, ventas, compras, cortes y gastos fijos.
// Imprime conteos y metadatos agregados; nunca nombres, teléfonos, montos individuales ni ids de documentos.
// Uso:
//   node scripts/medir-finanzas.ts            → producción (projectId de .firebaserc, llave de .env.local)
//   con FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* → el emulador
// No escribe nada: no hay modo --aplicar.
import { readFileSync, existsSync } from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { guardaDeCarril } from './lib/script-base.ts';

function abortar(mensaje: string): never {
  console.error(`medir-finanzas: ${mensaje}`);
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
  guardaDeCarril('medir-finanzas');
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

const { db, destino } = iniciar();

type Conteo = Record<string, number>;
const sumar = (c: Conteo, k: string, n = 1) => { c[k] = (c[k] ?? 0) + n; };

function tipoDeFecha(v: unknown): string {
  if (v === undefined || v === null || v === '') return 'ausente';
  if (v instanceof Timestamp) return 'Timestamp';
  if (typeof v === 'string') return /^\d{4}-\d{2}-\d{2}T/.test(v) ? 'string-iso' : /^\d{4}-\d{2}-\d{2}$/.test(v) ? 'string-dia' : 'string-otro';
  if (typeof v === 'object' && v && 'seconds' in v) return 'objeto-seconds';
  return typeof v;
}

function mes(v: unknown): string | null {
  if (v instanceof Timestamp) return v.toDate().toISOString().slice(0, 7);
  if (typeof v === 'string' && /^\d{4}-\d{2}/.test(v)) return v.slice(0, 7);
  return null;
}

function imprimir(titulo: string, c: Conteo) {
  console.log(`  ${titulo}:`);
  for (const [k, n] of Object.entries(c).sort((a, b) => b[1] - a[1])) console.log(`    ${k}: ${n}`);
}

async function caja() {
  const snap = await db.collection('cashDrawerTransactions').select('type', 'relatedType', 'paymentMethod', 'date', 'concept', 'description', 'note', 'notes', 'origin', 'reversalOf').get();
  const tipoRel: Conteo = {}, metodo: Conteo = {}, fecha: Conteo = {}, texto: Conteo = {}, meses: Conteo = {};
  let pagoProveedor = 0, comision = 0, conOrigin = 0, reversas = 0;
  for (const d of snap.docs) {
    const t = d.data();
    sumar(tipoRel, `${t.type ?? '∅'} / ${t.relatedType ?? '∅'}`);
    sumar(metodo, String(t.paymentMethod ?? '∅'));
    sumar(fecha, tipoDeFecha(t.date));
    sumar(texto, t.concept ? 'concept' : t.description ? 'description' : t.note ? 'note' : t.notes ? 'notes' : 'sin texto');
    const m = mes(t.date); if (m) sumar(meses, m);
    if (typeof t.concept === 'string' && t.concept.startsWith('Pago a proveedor')) pagoProveedor++;
    if (typeof t.concept === 'string' && t.concept.startsWith('Comisión Terminal')) comision++;
    if (t.origin) conOrigin++;
    if (t.reversalOf) reversas++;
  }
  console.log(`cashDrawerTransactions: ${snap.size}`);
  imprimir('type / relatedType', tipoRel);
  imprimir('paymentMethod', metodo);
  imprimir('tipo de date', fecha);
  imprimir('campo de texto', texto);
  imprimir('por mes (date)', meses);
  console.log(`  concept «Pago a proveedor…»: ${pagoProveedor} · «Comisión Terminal…»: ${comision} · con origin: ${conOrigin} · con reversalOf: ${reversas}`);
}

const MSI_LARGOS = ['Tarjeta 9 MSI', 'Tarjeta 12 MSI', 'Tarjeta 18 MSI', 'Tarjeta 24 MSI'];

async function ordenes() {
  const snap = await db.collection('serviceRecords').select('status', 'deliveryDateTime', 'payments', 'paymentMethod', 'totalCost', 'updatedAt').get();
  const estado: Conteo = {}, fechaEntrega: Conteo = {}, metodo: Conteo = {}, updated: Conteo = {};
  let msiLargos = 0, pagosVsTotal = 0, entregadasConPagos = 0;
  for (const d of snap.docs) {
    const s = d.data();
    sumar(estado, String(s.status ?? '∅'));
    if (s.status !== 'Entregado') continue;
    sumar(fechaEntrega, tipoDeFecha(s.deliveryDateTime));
    sumar(updated, tipoDeFecha(s.updatedAt));
    const pagos = Array.isArray(s.payments) ? s.payments : [];
    if (pagos.length) entregadasConPagos++;
    for (const p of pagos) sumar(metodo, String(p?.method ?? '∅'));
    if (MSI_LARGOS.includes(s.paymentMethod) || pagos.some((p: { method?: string }) => MSI_LARGOS.includes(String(p?.method)))) msiLargos++;
    const suma = pagos.reduce((a: number, p: { amount?: unknown }) => a + (Number(p?.amount) || 0), 0);
    if (pagos.length && Math.abs(suma - (Number(s.totalCost) || 0)) > 0.01) pagosVsTotal++;
  }
  console.log(`serviceRecords: ${snap.size}`);
  imprimir('status', estado);
  imprimir('Entregado › tipo de deliveryDateTime', fechaEntrega);
  imprimir('Entregado › tipo de updatedAt', updated);
  imprimir('Entregado › método de cada pago', metodo);
  console.log(`  Entregado con pagos: ${entregadasConPagos} · Σpagos ≠ totalCost: ${pagosVsTotal} · con MSI de 9 a 24: ${msiLargos}`);
}

async function ventas() {
  const snap = await db.collection('sales').select('status', 'saleDate', 'payments', 'paymentMethod', 'items', 'totalCost', 'cardCommission').get();
  const estado: Conteo = {}, fecha: Conteo = {}, metodo: Conteo = {}, formato: Conteo = {};
  let msiLargos = 0, conTotalCost = 0, conCardCommission = 0;
  for (const d of snap.docs) {
    const s = d.data();
    sumar(estado, String(s.status ?? '∅'));
    sumar(fecha, tipoDeFecha(s.saleDate));
    const pagos = Array.isArray(s.payments) ? s.payments : [];
    for (const p of pagos) sumar(metodo, String(p?.method ?? '∅'));
    if (!pagos.length) sumar(metodo, `sin payments (paymentMethod=${s.paymentMethod ?? '∅'})`);
    if (MSI_LARGOS.includes(s.paymentMethod) || pagos.some((p: { method?: string }) => MSI_LARGOS.includes(String(p?.method)))) msiLargos++;
    const item0 = Array.isArray(s.items) ? s.items[0] : undefined;
    sumar(formato, item0 ? ('unitPrice' in item0 ? 'items con unitPrice' : 'items sin unitPrice') : 'sin items');
    if (Number(s.totalCost) > 0) conTotalCost++;
    if (Number(s.cardCommission) > 0) conCardCommission++;
  }
  console.log(`sales: ${snap.size}`);
  imprimir('status', estado);
  imprimir('tipo de saleDate', fecha);
  imprimir('método de cada pago', metodo);
  imprimir('formato de items', formato);
  console.log(`  con totalCost > 0: ${conTotalCost} · con cardCommission > 0: ${conCardCommission} · con MSI de 9 a 24: ${msiLargos}`);
}

async function compras() {
  const snap = await db.collection('purchases').select('invoiceDate', 'paymentMethod', 'taxes', 'subtotal', 'status').get();
  const fecha: Conteo = {}, metodo: Conteo = {}, estado: Conteo = {};
  let conTaxes = 0;
  for (const d of snap.docs) {
    const p = d.data();
    sumar(fecha, tipoDeFecha(p.invoiceDate));
    sumar(metodo, String(p.paymentMethod ?? '∅'));
    sumar(estado, String(p.status ?? '∅'));
    if (Number(p.taxes) > 0) conTaxes++;
  }
  console.log(`purchases: ${snap.size}`);
  imprimir('tipo de invoiceDate', fecha);
  imprimir('paymentMethod', metodo);
  imprimir('status', estado);
  console.log(`  con taxes > 0: ${conTaxes}`);
}

async function cortesYGastos() {
  const cortes = await db.collection('dailyCuts').select('date', 'closedAt', 'closedBy').get();
  const formatoId: Conteo = {}, cerradoEn: Conteo = {};
  let idDistintoDeDate = 0;
  for (const d of cortes.docs) {
    sumar(formatoId, /^\d{4}-\d{2}-\d{2}$/.test(d.id) ? 'yyyy-MM-dd' : 'otro');
    sumar(cerradoEn, tipoDeFecha(d.data().closedAt));
    if (d.data().date !== d.id) idDistintoDeDate++;
  }
  console.log(`dailyCuts: ${cortes.size} · id ≠ date: ${idDistintoDeDate}`);
  imprimir('formato del id', formatoId);
  imprimir('tipo de closedAt', cerradoEn);

  const viejos = await db.collection('fixedExpenses').select().get();
  console.log(`fixedExpenses (colección muerta): ${viejos.size}`);
  const gastos = await db.collection('fixedMonthlyExpenses').select('category', 'frequency', 'isActive', 'active').get();
  const cat: Conteo = {}, freq: Conteo = {}, activo: Conteo = {};
  for (const d of gastos.docs) {
    const g = d.data();
    sumar(cat, String(g.category ?? '∅'));
    sumar(freq, String(g.frequency ?? '∅'));
    sumar(activo, g.isActive === false || g.active === false ? 'inactivo' : 'activo');
  }
  console.log(`fixedMonthlyExpenses: ${gastos.size}`);
  imprimir('category', cat);
  imprimir('frequency', freq);
  imprimir('estado', activo);

  // Sueldo (D26): la fuente es users/{uid}/private/hr; el campo viejo del doc de usuario se mide para el runbook
  // (scripts/migrar-sueldos-hr.ts lo copia antes del ship y lo borra después).
  const usuarios = await db.collection('users').select('isArchived', 'monthlySalary', 'commissionRate', 'hireDate').get();
  const hrSnaps = usuarios.empty ? [] : await db.getAll(...usuarios.docs.map((d) => d.ref.collection('private').doc('hr')));
  let conSueldo = 0, conSueldoArchivados = 0, conHireDate = 0, conCamposViejos = 0;
  let conHr = 0, hrActivosConSueldo = 0, hrArchivadosConSueldo = 0, viejoSinHr = 0, viejoDistintoDeHr = 0;
  usuarios.docs.forEach((d, i) => {
    const u = d.data();
    const sueldo = Number(u.monthlySalary) > 0;
    if (sueldo && !u.isArchived) conSueldo++;
    if (sueldo && u.isArchived) conSueldoArchivados++;
    if (u.hireDate) conHireDate++;
    const viejo = u.monthlySalary !== undefined || u.commissionRate !== undefined;
    if (viejo) conCamposViejos++;
    const hr = hrSnaps[i]?.exists ? hrSnaps[i].data() : undefined;
    if (hr) {
      conHr++;
      if (Number(hr.monthlySalary) > 0) {
        if (u.isArchived) hrArchivadosConSueldo++;
        else hrActivosConSueldo++;
      }
    }
    if (viejo && !hr) viejoSinHr++;
    if (viejo && hr && ((u.monthlySalary ?? null) !== (hr.monthlySalary ?? null) || (u.commissionRate ?? null) !== (hr.commissionRate ?? null))) viejoDistintoDeHr++;
  });
  console.log(`users: ${usuarios.size} · con hireDate: ${conHireDate}`);
  console.log(`  campo viejo (users.monthlySalary/commissionRate): con alguno ${conCamposViejos} · activos con sueldo ${conSueldo} · archivados con sueldo ${conSueldoArchivados}`);
  console.log(`  private/hr: docs ${conHr} · activos con sueldo ${hrActivosConSueldo} · archivados con sueldo ${hrArchivadosConSueldo}`);
  console.log(`  campo viejo sin hr: ${viejoSinHr} · campo viejo distinto del hr: ${viejoDistintoDeHr}`);
}

console.log(`medir-finanzas → ${destino}\n`);
await caja();
await ordenes();
await ventas();
await compras();
await cortesYGastos();
