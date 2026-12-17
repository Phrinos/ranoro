// Siembra datos SINTÉTICOS en los emuladores de Firebase (Auth + Firestore). Nunca toca producción.
// Uso: npm run emu:seed (con `npm run emu` corriendo). Idempotente: IDs fijos, re-correrlo actualiza.
// Carrocería (Corte 21): una orden en cada fase del camino previo al ingreso, con su copia pública armada por
// toPublicServiceData y la caja con los ids fijos de service.service.ts; y una copia pública sin acceso por cada
// categoría de D34, para ensayar scripts/limpiar-copias-publicas.ts --borrar-sin-acceso antes que en producción.
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { addDays } from 'date-fns';
import type { Vehicle, InventoryItem } from '../../src/types';
import type { SupplyStatus } from '../../src/lib/bodywork-flow';
import { WORKSHOP_DEFAULTS } from '../../src/lib/workshop/config.ts';
import { getBodyPanel, getTreatment } from '../../src/lib/bodywork.ts';
import type { BodyPanelId, BodyworkStageId, TreatmentId } from '../../src/lib/bodywork';
import { PROMO } from '../../src/lib/constants/business.ts';
import { IVA_RATE, round2 } from '../../src/lib/money.ts';
import { hrDocPath } from '../../src/lib/hr.ts';
import type * as BodyworkFlow from '../../src/lib/bodywork-flow';
import type * as BodyworkOrder from '../../src/lib/bodywork-order';
import type * as BusinessDays from '../../src/lib/business-days';
import type * as FinanceMetrics from '../../src/lib/finance-metrics';
import type * as PricingCatalog from '../../src/lib/pricing/catalog';
import type * as PublicService from '../../src/lib/public-service';

const TZ = 'America/Mexico_City';
const PASSWORD = 'ranoro-emu-123';
const AUTHOR_UID = 'claudio';
const AUTHOR_NAME = 'Cambios de Claudio';

function abortar(mensaje: string): never {
  console.error(`seed-emulador: ${mensaje}`);
  process.exit(1);
}

const projectId = process.env.GCLOUD_PROJECT ?? '';
if (!process.env.FIRESTORE_EMULATOR_HOST) abortar('falta FIRESTORE_EMULATOR_HOST; levanta los emuladores (npm run emu) y usa npm run emu:seed.');
if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) abortar('falta FIREBASE_AUTH_EMULATOR_HOST; levanta los emuladores (npm run emu) y usa npm run emu:seed.');
if (!projectId.startsWith('demo-')) abortar(`GCLOUD_PROJECT debe empezar con "demo-" (valor actual: "${projectId}"). Se aborta para no tocar producción.`);

// Node no resuelve los imports sin extensión de src/lib (los resuelve el bundler de Next): el gancho prueba `<ruta>.ts`
// para que la siembra use las funciones puras de la app (anticipo, promesa, etapas, copia pública, contra-asiento) y no
// copias que se desfasen.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]sx?$/.test(specifier) && context.parentURL?.startsWith('file:')) {
      const url = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(url))) return nextResolve(url.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const deLib = (ruta: string) => new URL(`../../src/lib/${ruta}`, import.meta.url).href;
const { depositAmountFor, depositCancellation } = (await import(deLib('bodywork-flow.ts'))) as typeof BodyworkFlow;
const { appendStageLog, bodyworkWriteExtras, deliveryStageExtras } = (await import(deLib('bodywork-order.ts'))) as typeof BodyworkOrder;
const { isBusinessDayMX } = (await import(deLib('business-days.ts'))) as typeof BusinessDays;
const { classifyCashTx, commissionRate, paymentsCommission } = (await import(deLib('finance-metrics.ts'))) as typeof FinanceMetrics;
const { DEFAULT_PART_TYPES } = (await import(deLib('pricing/catalog.ts'))) as typeof PricingCatalog;
const { toPublicServiceData } = (await import(deLib('public-service.ts'))) as typeof PublicService;

initializeApp({ projectId });
const auth = getAuth();
const db = getFirestore();

// ── Fechas relativas a hoy en CDMX ────────────────────────────────────────────
const hoy = formatInTimeZone(new Date(), TZ, 'yyyy-MM-dd');
function dia(offset: number): string {
  return formatInTimeZone(addDays(fromZonedTime(`${hoy}T12:00:00`, TZ), offset), TZ, 'yyyy-MM-dd');
}
function iso(offset: number, hora: string): string {
  return fromZonedTime(`${dia(offset)}T${hora}:00`, TZ).toISOString();
}

const meta = { createdByUid: AUTHOR_UID, createdByName: AUTHOR_NAME, updatedByUid: AUTHOR_UID, updatedByName: AUTHOR_NAME };
const conteos: Record<string, number> = {};
const lote = db.batch();
function poner(coleccion: string, id: string, data: Record<string, unknown>) {
  lote.set(db.collection(coleccion).doc(id), data);
  conteos[coleccion] = (conteos[coleccion] ?? 0) + 1;
}

// ── Usuarios ──────────────────────────────────────────────────────────────────
// Sueldo y comisión (porcentaje 0–100) van en users/{uid}/private/hr (D26), nunca en el doc de usuario.
const USUARIOS = [
  { uid: 'emu-superadmin', email: 'superadmin@ranoro.test', name: 'Sara Superadmin (EMU)', role: 'Superadministrador', functions: ['admin'], monthlySalary: 0, commissionRate: 0 },
  { uid: 'emu-asesor', email: 'asesor@ranoro.test', name: 'Alberto Asesor (EMU)', role: 'Asesor', functions: ['asesor'], monthlySalary: 9000, commissionRate: 5 },
  { uid: 'emu-tecnico', email: 'tecnico@ranoro.test', name: 'Tomás Técnico (EMU)', role: 'Técnico', functions: ['tecnico'], monthlySalary: 8000, commissionRate: 10 },
];
const asesor = USUARIOS[1];
const tecnico = USUARIOS[2];

for (const u of USUARIOS) {
  const base = { email: u.email, password: PASSWORD, emailVerified: true, displayName: u.name, disabled: false };
  let existente = null;
  try {
    existente = await auth.getUser(u.uid);
  } catch (e) {
    if ((e as { code?: string }).code !== 'auth/user-not-found') throw e;
  }
  if (existente) await auth.updateUser(u.uid, base);
  else await auth.createUser({ uid: u.uid, ...base });

  const yaGoogle = (await auth.getUser(u.uid)).providerData.some((p) => p.providerId === 'google.com');
  if (!yaGoogle) {
    await auth.updateUser(u.uid, {
      providerToLink: { providerId: 'google.com', uid: `google-${u.uid}`, email: u.email, displayName: u.name },
    });
  }

  // El doc se llama como el uid de Auth (firestore.rules lee users/{request.auth.uid}); isArchived explícito.
  poner('users', u.uid, {
    name: u.name,
    email: u.email,
    role: u.role,
    isArchived: false,
    phone: '4490000000',
    functions: u.functions,
    hireDate: dia(-400),
    createdAt: iso(-400, '09:00'),
    ...meta,
  });
  lote.set(db.doc(hrDocPath(u.uid)), {
    monthlySalary: u.monthlySalary,
    commissionRate: u.commissionRate,
    updatedAt: FieldValue.serverTimestamp(),
    updatedByUid: AUTHOR_UID,
    updatedByName: AUTHOR_NAME,
  });
  conteos['users/{uid}/private/hr'] = (conteos['users/{uid}/private/hr'] ?? 0) + 1;
}

// ── Roles (ids de src/lib/permissions.ts) ──────────────────────────────────────
const permisosTodos = [...readFileSync(new URL('../../src/lib/permissions.ts', import.meta.url), 'utf8').matchAll(/\{ id: '([a-z_]+:[a-z_]+)'/g)].map((m) => m[1]);
if (permisosTodos.length < 30) abortar(`no pude leer los permisos de src/lib/permissions.ts (leí ${permisosTodos.length}).`);
poner('appRoles', 'superadmin_role', { name: 'Superadministrador', permissions: permisosTodos, ...meta });
poner('appRoles', 'asesor_role', {
  name: 'Asesor',
  // D25: el Asesor cancela las ventas del día (pos:delete_sale); las de otros días piden además finances:delete_entries.
  permissions: ['inventory:view', 'services:view', 'services:create', 'services:edit', 'pos:view_sales', 'pos:create_sale', 'pos:delete_sale', 'purchases:view', 'finances:view', 'agenda:view', 'agenda:manage', 'vehicles:view', 'vehicles:manage'],
  ...meta,
});
poner('appRoles', 'tech_role', { name: 'Técnico', permissions: ['services:view', 'services:edit', 'inventory:view', 'vehicles:view', 'agenda:view'], ...meta });

// ── Config del taller ─────────────────────────────────────────────────────────
poner('workshopConfig', 'main', { ...WORKSHOP_DEFAULTS, name: 'RANORO (EMULADOR)', ...meta });
poner('settings', 'workshopContact', {
  contactPersonName: 'Contacto Sintético (EMU)',
  contactPersonPhone: '6180000000',
  contactPersonRole: 'Jefe de taller',
  ...meta,
});

// ── Vehículos ─────────────────────────────────────────────────────────────────
const MODELOS: Array<[string, string, number, string]> = [
  ['Nissan', 'Versa', 2019, 'Gris'],
  ['Volkswagen', 'Jetta', 2017, 'Blanco'],
  ['Chevrolet', 'Aveo', 2015, 'Rojo'],
  ['Toyota', 'Corolla', 2021, 'Negro'],
  ['Ford', 'Ranger', 2018, 'Azul'],
  ['Honda', 'Civic', 2020, 'Plata'],
];
const vehiculos: Array<Vehicle & { ownerEmail?: string }> = MODELOS.map(([make, model, year, color], i) => ({
  id: `emu-veh-${i + 1}`,
  name: `${make} ${model} ${year}`,
  ownerName: `Cliente Sintético ${i + 1}`,
  ownerPhone: '4490000000',
  licensePlate: `EMU-00${i + 1}`,
  make,
  model,
  year,
  color,
  currentMileage: 40000 + i * 13500,
  notes: 'Dato sintético de emulador.',
}));
for (const v of vehiculos) poner('vehicles', v.id, { ...v, createdAt: iso(-90, '10:00'), ...meta });
const ident = (v: Vehicle) => `${v.make} ${v.model} ${v.year} - ${v.licensePlate}`;

// ── Inventario ────────────────────────────────────────────────────────────────
const ARTICULOS: Array<[string, string, string, number, number, number, boolean]> = [
  ['Aceite sintético 5W-30 (litro)', 'Aceites', 'EMU-ACE-1', 95, 160, 40, false],
  ['Filtro de aceite', 'Filtros', 'EMU-FIL-1', 60, 120, 15, false],
  ['Filtro de aire', 'Filtros', 'EMU-FIL-2', 85, 170, 10, false],
  ['Balatas delanteras', 'Frenos', 'EMU-FRE-1', 320, 620, 6, false],
  ['Bujía de iridio', 'Encendido', 'EMU-ENC-1', 110, 210, 24, false],
  ['Anticongelante (litro)', 'Fluidos', 'EMU-FLU-1', 45, 95, 3, false],
  ['Batería 12V', 'Eléctrico', 'EMU-ELE-1', 1250, 1890, 4, false],
  ['Mano de obra: cambio de aceite', 'Servicios', 'EMU-SRV-1', 0, 250, 0, true],
  ['Mano de obra: afinación', 'Servicios', 'EMU-SRV-2', 0, 900, 0, true],
  ['Mano de obra: frenos', 'Servicios', 'EMU-SRV-3', 0, 700, 0, true],
];
const inventario = ARTICULOS.map(([name, category, sku, costPrice, salePrice, stock, isService], i) => ({
  id: `emu-inv-${i + 1}`,
  name,
  category,
  sku,
  supplier: 'Proveedor Sintético',
  supplierId: isService ? '' : 'emu-sup-1',
  supplierName: isService ? '' : 'Proveedor Sintético',
  costPrice,
  salePrice,
  stock,
  lowStockThreshold: isService ? 0 : 5,
  isService,
  unitType: isService ? 'servicio' : 'pieza',
}));
for (const it of inventario) {
  const { id, ...resto } = it satisfies InventoryItem;
  poner('inventoryItems', id, { ...resto, isArchived: false, createdAt: iso(-60, '10:00'), ...meta });
}
for (const [i, nombre] of [...new Set(ARTICULOS.map((a) => a[1]))].entries()) {
  poner('inventoryCategories', `emu-cat-${i + 1}`, { name: nombre, type: nombre === 'Servicios' ? 'service' : 'product', ...meta });
}
poner('suppliers', 'emu-sup-1', { name: 'Proveedor Sintético', contactPerson: 'Contacto (EMU)', phone: '6180000002', rfc: 'XAXX010101000', debtAmount: 300, ...meta });
// Compra a crédito de ayer, con su cuenta por pagar (vence en 15 días) y la deuda del proveedor.
poner('purchases', 'emu-pur-1', {
  supplierId: 'emu-sup-1', supplierName: 'Proveedor Sintético', invoiceId: 'EMU-F-0001', invoiceDate: iso(-1, '10:30'), dueDate: dia(14),
  items: [{ inventoryItemId: 'emu-inv-2', itemName: 'Filtro de aceite', quantity: 5, purchasePrice: 60, sellingPrice: null, subtotal: 300 }],
  taxes: 41.38, invoiceTotal: 300, paymentMethod: 'Crédito', status: 'Completado', paymentStatus: 'Pendiente',
  payableAccountId: 'emu-pur-1', cashTransactionId: null, note: 'Compra sintética a crédito',
  createdBy: { userId: AUTHOR_UID, userName: AUTHOR_NAME }, ...meta,
});
poner('payableAccounts', 'emu-pur-1', {
  supplierId: 'emu-sup-1', supplierName: 'Proveedor Sintético', invoiceId: 'EMU-F-0001', invoiceDate: iso(-1, '10:30'), dueDate: dia(14),
  totalAmount: 300, paidAmount: 0, payments: [], status: 'Pendiente', purchaseId: 'emu-pur-1', ...meta,
});

// ── Lista de precios de mecánica (CAT-16, CAT-17, CAT-31; visible con features.mecanica=true) ─────────────────
for (const [i, pt] of DEFAULT_PART_TYPES.entries()) {
  poner('partTypesCatalog', `emu-part-${i + 1}`, { name: pt.name, unit: pt.unit, order: i, ...meta });
}
poner('oilsCatalog', 'main', {
  oils: [
    { id: 'emu-oil-1', name: 'Sintético 5W-30', brand: 'Mobil 1', viscosity: '5W-30', costPerLiter: 95, pricePerLiter: 160 },
    { id: 'emu-oil-2', name: 'Semisintético 10W-30', brand: 'Castrol', viscosity: '10W-30', costPerLiter: 70, pricePerLiter: 120 },
  ],
  ...meta,
});
poner('pricingGroups', 'emu-pg-1', {
  name: 'Sedán 4 cil. (EMU)',
  vehicles: [{ make: 'NISSAN', model: 'VERSA', yearFrom: 2015, yearTo: 2022, engine: '1.6L' }],
  oilCapacityLiters: 4.3,
  defaultOilId: 'emu-oil-1',
  parts: [
    { id: 'emu-vp-1', typeName: 'Filtro de Aceite', typeId: 'emu-part-4', brand: 'Fram', partNumber: 'PH6607', cost: 60, price: 120, unit: 'pieza' },
    { id: 'emu-vp-2', typeName: 'Bujía Iridio', typeId: 'emu-part-3', brand: 'NGK', partNumber: 'LZKAR6AP-11', cost: 110, price: 210, unit: 'pieza' },
  ],
  services: [
    {
      id: 'emu-st-1',
      name: 'Cambio de aceite sintético',
      laborCost: 120,
      laborPrice: 250,
      components: [
        { type: 'oil', oilId: 'emu-oil-1', oilName: 'Sintético 5W-30', useOilCapacity: true },
        { type: 'part', partId: 'emu-vp-1', partName: 'Filtro de Aceite', quantity: 1 },
      ],
    },
  ],
  createdAt: iso(-60, '10:00'),
  updatedAt: iso(-60, '10:00'),
  ...meta,
});

// ── Servicios (uno por estado) ────────────────────────────────────────────────
const aceite = { id: 'emu-item-aceite', name: 'Cambio de aceite y filtro', itemName: 'Cambio de aceite y filtro', quantity: 1, sellingPrice: 1160, suppliesUsed: [{ supplyId: 'emu-inv-1', supplyName: 'Aceite sintético 5W-30 (litro)', quantity: 4, unitPrice: 95, sellingPrice: 160, isService: false }, { supplyId: 'emu-inv-2', supplyName: 'Filtro de aceite', quantity: 1, unitPrice: 60, sellingPrice: 120, isService: false }] };
const frenos = { id: 'emu-item-frenos', name: 'Cambio de balatas delanteras', itemName: 'Cambio de balatas delanteras', quantity: 1, sellingPrice: 1320, suppliesUsed: [{ supplyId: 'emu-inv-4', supplyName: 'Balatas delanteras', quantity: 1, unitPrice: 320, sellingPrice: 620, isService: false }] };
const afinacion = { id: 'emu-item-afinacion', name: 'Afinación mayor', itemName: 'Afinación mayor', quantity: 1, sellingPrice: 2090, suppliesUsed: [{ supplyId: 'emu-inv-5', supplyName: 'Bujía de iridio', quantity: 4, unitPrice: 110, sellingPrice: 210, isService: false }] };

function servicio(id: string, folio: string, v: Vehicle, status: string, subStatus: string, fechas: Record<string, string>, items: typeof aceite[], extra: Record<string, unknown> = {}) {
  const total = items.reduce((s, it) => s + it.sellingPrice * it.quantity, 0);
  const subTotal = round2(total / (1 + IVA_RATE));
  const costo = items.reduce((s, it) => s + it.suppliesUsed.reduce((c, su) => c + su.unitPrice * su.quantity, 0), 0);
  const datos = {
    folio,
    status,
    subStatus,
    customerName: v.ownerName,
    customerPhone: '4490000000',
    vehicleId: v.id,
    vehicleIdentifier: ident(v),
    vehicle: { id: v.id, make: v.make, model: v.model, year: v.year, licensePlate: v.licensePlate },
    serviceAdvisorId: asesor.uid,
    serviceAdvisorName: asesor.name,
    technicianId: tecnico.uid,
    technicianName: tecnico.name,
    serviceItems: items,
    subTotal,
    taxAmount: Math.round((total - subTotal) * 100) / 100,
    totalAmount: total,
    totalCost: total,
    serviceProfit: total - costo,
    payments: [],
    mileage: v.currentMileage ?? 0,
    notes: 'Servicio sintético de emulador.',
    isPublic: true,
    publicId: id,
    ...fechas,
    ...meta,
    ...extra,
  };
  poner('serviceRecords', id, datos);
  poner('publicServices', id, {
    serviceId: id,
    folio,
    status,
    subStatus,
    customerName: v.ownerName,
    serviceAdvisorName: asesor.name,
    vehicleId: v.id,
    vehicleIdentifier: ident(v),
    receptionDateTime: fechas.receptionDateTime ?? null,
    deliveryDateTime: fechas.deliveryDateTime ?? null,
    appointmentDateTime: fechas.appointmentDateTime ?? null,
    serviceItems: items.map((it) => ({ name: it.name, itemName: it.itemName, sellingPrice: it.sellingPrice })),
    totalCost: total,
    isPublic: true,
  });
  return total;
}

servicio('emu-svc-cotizacion', 'EMU-0001', vehiculos[0], 'Cotizacion', 'Sin Confirmar', { serviceDate: iso(-2, '11:00'), createdAt: iso(-2, '11:00'), quoteDate: iso(-2, '11:00') }, [frenos]);
servicio('emu-svc-agendado', 'EMU-0002', vehiculos[1], 'Agendado', 'Confirmada', { serviceDate: iso(0, '08:00'), createdAt: iso(-1, '16:00'), appointmentDateTime: iso(1, '10:00'), appointmentStatus: 'Confirmada' }, [afinacion]);
servicio('emu-svc-en-taller', 'EMU-0003', vehiculos[2], 'En Taller', 'Reparando', { serviceDate: iso(0, '09:00'), createdAt: iso(0, '09:00'), receptionDateTime: iso(0, '09:00') }, [frenos, aceite]);
const totalEntregado = servicio('emu-svc-entregado', 'EMU-0004', vehiculos[3], 'Entregado', 'Completado', { serviceDate: iso(0, '08:30'), createdAt: iso(0, '08:30'), receptionDateTime: iso(0, '08:30'), deliveryDateTime: iso(0, '11:00') }, [aceite], {
  payments: [{ id: 'emu-pay-svc-1', date: iso(0, '11:00'), method: 'Efectivo', amount: 1160, folio: 'EMU-P-0001' }],
  paymentMethod: 'Efectivo',
  cardCommission: 0,
});
servicio('emu-svc-cancelado', 'EMU-0005', vehiculos[4], 'Cancelado', 'Cancelada', { serviceDate: iso(-1, '12:00'), createdAt: iso(-1, '12:00'), receptionDateTime: iso(-1, '12:00') }, [afinacion], { cancellationReason: 'Cliente pospuso el servicio (sintético)' });

poner('appointments', 'emu-apt-1', {
  vehicleId: vehiculos[1].id,
  licensePlate: vehiculos[1].licensePlate,
  vehicleIdentifier: ident(vehiculos[1]),
  ownerName: vehiculos[1].ownerName,
  ownerPhone: '4490000000',
  technicianId: tecnico.uid,
  technicianName: tecnico.name,
  serviceAdvisorId: asesor.uid,
  serviceAdvisorName: asesor.name,
  appointmentDateTime: iso(1, '10:00'),
  durationMinutes: 90,
  status: 'Confirmada',
  notes: 'Cita sintética de emulador.',
  serviceTypeLabels: ['Afinación'],
  relatedServiceId: 'emu-svc-agendado',
  createdAt: iso(-1, '16:00'),
  ...meta,
});

// ── Ventas POS + caja del día ─────────────────────────────────────────────────
const COMISION_TARJETA = 0.0406;
const VENTAS = [
  { id: 'emu-sale-1', hora: '09:40', items: [{ inv: 'emu-inv-1', nombre: 'Aceite sintético 5W-30 (litro)', qty: 2, unit: 160 }], metodo: 'Efectivo' },
  { id: 'emu-sale-2', hora: '12:15', items: [{ inv: 'emu-inv-7', nombre: 'Batería 12V', qty: 1, unit: 1890 }], metodo: 'Tarjeta' },
  { id: 'emu-sale-3', hora: '13:05', items: [{ inv: 'emu-inv-3', nombre: 'Filtro de aire', qty: 1, unit: 170 }, { inv: 'emu-inv-6', nombre: 'Anticongelante (litro)', qty: 2, unit: 95 }], metodo: 'Transferencia' },
];
for (const [i, s] of VENTAS.entries()) {
  const total = s.items.reduce((a, it) => a + it.qty * it.unit, 0);
  const subTotal = round2(total / (1 + IVA_RATE));
  const fecha = iso(0, s.hora);
  poner('sales', s.id, {
    saleDate: fecha,
    items: s.items.map((it) => ({ itemId: it.inv, inventoryItemId: it.inv, itemName: it.nombre, quantity: it.qty, total: it.qty * it.unit, isService: false })),
    subTotal,
    tax: round2(total - subTotal),
    totalAmount: total,
    payments: [{ method: s.metodo, amount: total, folio: `EMU-V-000${i + 1}` }],
    customerName: 'Cliente Mostrador',
    registeredById: asesor.uid,
    registeredByName: asesor.name,
    status: 'Completado',
    ...meta,
  });
  poner('cashDrawerTransactions', `emu-cash-sale-${i + 1}`, {
    date: fecha, type: 'Entrada', amount: total, concept: `Venta POS #${s.id.slice(-6)}`,
    userId: asesor.uid, userName: asesor.name, relatedType: 'Venta', relatedId: s.id, paymentMethod: s.metodo, ...meta,
  });
  if (s.metodo === 'Tarjeta') {
    poner('cashDrawerTransactions', `emu-cash-sale-${i + 1}-comision`, {
      date: fecha, type: 'Salida', amount: Math.round(total * COMISION_TARJETA * 100) / 100,
      concept: `Comisión Terminal (Tarjeta) - Venta POS #${s.id.slice(-6)}`,
      userId: asesor.uid, userName: asesor.name, relatedType: 'Venta', relatedId: s.id, paymentMethod: 'Tarjeta', ...meta,
    });
  }
}
// Venta a crédito de hoy (D19), con costo congelado: queda como saldo del cliente y no entra a caja hasta que abone.
poner('sales', 'emu-sale-4', {
  saleDate: iso(0, '15:20'),
  items: [{ itemId: 'emu-inv-4', inventoryItemId: 'emu-inv-4', itemName: 'Balatas delanteras', quantity: 1, unitPrice: 620, totalPrice: 620, total: 620, unitCost: 320, isService: false }],
  subTotal: 534.48, tax: 85.52, totalAmount: 620, totalCost: 320, costBasis: 'frozen',
  payments: [{ method: 'Crédito', amount: 620, date: iso(0, '15:20') }], cardCommission: 0, cashReceived: 0, changeGiven: 0,
  customerName: 'Cliente Crédito (EMU)', customerPhone: '526180000001',
  creditAmount: 620, creditPaid: 0, creditPayments: [], creditStatus: 'Pendiente',
  stockDiscounted: { 'emu-inv-4': 1 },
  registeredById: asesor.uid, registeredByName: asesor.name, status: 'Completado', ...meta,
});
poner('cashDrawerTransactions', 'emu-cash-svc-entregado', {
  date: iso(0, '11:00'), type: 'Entrada', amount: totalEntregado, concept: 'Pago de servicio #EMU-0004',
  userId: asesor.uid, userName: asesor.name, relatedType: 'Servicio', relatedId: 'emu-svc-entregado', paymentMethod: 'Efectivo', ...meta,
});
poner('cashDrawerTransactions', 'emu-cash-gasto-1', {
  date: iso(0, '14:00'), type: 'Salida', amount: 150, concept: 'Compra de limpiadores (sintético)',
  userId: asesor.uid, userName: asesor.name, relatedType: 'Gasto', paymentMethod: 'Efectivo', ...meta,
});
// Orden entregada hoy cobrada mitad Efectivo, mitad Tarjeta: los 3 movimientos de caja que escribe completeService.
const mitadMixto = Math.round(((aceite.sellingPrice * aceite.quantity) / 2) * 100) / 100;
servicio('emu-svc-entregado-mixto', 'EMU-0006', vehiculos[5], 'Entregado', 'Completado', { serviceDate: iso(0, '09:15'), createdAt: iso(0, '09:15'), receptionDateTime: iso(0, '09:15'), deliveryDateTime: iso(0, '12:30') }, [aceite], {
  payments: [
    { id: 'emu-pay-svc-mixto-1', date: iso(0, '12:30'), method: 'Efectivo', amount: mitadMixto, folio: 'EMU-P-0002' },
    { id: 'emu-pay-svc-mixto-2', date: iso(0, '12:30'), method: 'Tarjeta', amount: mitadMixto, folio: 'EMU-P-0003' },
  ],
  paymentMethod: 'Efectivo',
  cardCommission: Math.round(mitadMixto * COMISION_TARJETA * 100) / 100,
});
poner('cashDrawerTransactions', 'emu-cash-svc-mixto-efectivo', {
  date: iso(0, '12:30'), type: 'Entrada', amount: mitadMixto, concept: 'Pago de servicio #EMU-0006',
  userId: asesor.uid, userName: asesor.name, relatedType: 'Servicio', relatedId: 'emu-svc-entregado-mixto', paymentMethod: 'Efectivo', ...meta,
});
poner('cashDrawerTransactions', 'emu-cash-svc-mixto-tarjeta', {
  date: iso(0, '12:30'), type: 'Entrada', amount: mitadMixto, concept: 'Pago de servicio #EMU-0006',
  userId: asesor.uid, userName: asesor.name, relatedType: 'Servicio', relatedId: 'emu-svc-entregado-mixto', paymentMethod: 'Tarjeta', ...meta,
});
poner('cashDrawerTransactions', 'emu-cash-svc-mixto-comision', {
  date: iso(0, '12:30'), type: 'Salida', amount: Math.round(mitadMixto * COMISION_TARJETA * 100) / 100,
  concept: 'Comisión Terminal (Tarjeta) - Servicio #EMU-0006',
  userId: asesor.uid, userName: asesor.name, relatedType: 'Servicio', relatedId: 'emu-svc-entregado-mixto', paymentMethod: 'Tarjeta', ...meta,
});

// ── Carrocería: una orden en cada fase antes y después del ingreso (Corte 21: D8, D30–D32) ──────────────────────
// Cotización → valoración → Autorizado (anticipo) → pintura y piezas → ingreso propuesto → confirmado → En Taller
// (promesa desde el ingreso) → Entregado; y las dos cancelaciones de D31. Caja con los ids fijos de service.service.ts:
// `<orden>__deposit` y `__deposit_fee` al cobrar el anticipo, `__pay_<i>` y `__fee_<i>` al entregar, `<id>__rev` al
// devolverlo.
const diasHabiles = { closures: WORKSHOP_DEFAULTS.closedDates };
/** El primer día hábil del taller desde `offset` (hacia adelante o hacia atrás): las citas y los ingresos no caen en domingo ni festivo. */
function habil(offset: number, paso: 1 | -1 = 1): number {
  let o = offset;
  while (!isBusinessDayMX(dia(o), diasHabiles)) o += paso;
  return o;
}
const actorAsesor = { id: asesor.uid, name: asesor.name };
const actorTecnico = { id: tecnico.uid, name: tecnico.name };

const MODELOS_CR: Array<[string, string, number, string]> = [
  ['Mazda', '3', 2020, 'Rojo'],
  ['Kia', 'Rio', 2021, 'Blanco'],
  ['Nissan', 'Sentra', 2019, 'Gris'],
  ['Volkswagen', 'Vento', 2018, 'Plata'],
  ['Chevrolet', 'Onix', 2022, 'Azul'],
  ['Toyota', 'Yaris', 2020, 'Negro'],
  ['Hyundai', 'Accent', 2019, 'Blanco'],
  ['Honda', 'City', 2021, 'Gris'],
  ['Ford', 'Figo', 2018, 'Rojo'],
  ['Suzuki', 'Swift', 2022, 'Amarillo'],
];
const vehiculosCr: Vehicle[] = MODELOS_CR.map(([make, model, year, color], i) => {
  const n = vehiculos.length + i + 1;
  return {
    id: `emu-veh-${n}`,
    name: `${make} ${model} ${year}`,
    ownerName: `Cliente Sintético ${n}`,
    ownerPhone: '6180000000',
    licensePlate: `EMU-${String(n).padStart(3, '0')}`,
    make,
    model,
    year,
    color,
    notes: 'Dato sintético de emulador (carrocería).',
  };
});
for (const v of vehiculosCr) poner('vehicles', v.id, { ...v, createdAt: iso(-30, '10:00'), ...meta });

interface Pieza {
  panel: BodyPanelId;
  treatment: TreatmentId;
  /** Sin precio: la promoción por pieza (D7), con su precio de lista. */
  precio?: number;
  supplyStatus?: SupplyStatus;
}
const LISTA_SIN_PROMO = 3200;
function partidas(ordenId: string, piezas: Pieza[]) {
  return piezas.map((p, i) => {
    const promo = p.precio === undefined;
    return {
      id: `${ordenId}-p${i + 1}`,
      name: getTreatment(p.treatment)?.label ?? p.treatment,
      itemName: getBodyPanel(p.panel)?.label ?? p.panel,
      sellingPrice: p.precio ?? PROMO.pricePerPanelMXN,
      suppliesUsed: [],
      panel: p.panel,
      treatment: p.treatment,
      promoApplied: promo,
      listPrice: promo ? LISTA_SIN_PROMO : null,
      ...(p.supplyStatus ? { supplyStatus: p.supplyStatus } : {}),
    };
  });
}

type Metodo = 'Efectivo' | 'Tarjeta' | 'Transferencia';
interface PagoCr { method: Metodo; amount: number; date: string; kind?: 'deposit'; requestId?: string; folio?: string }
const conFolio = (method: Metodo, folio: string) => (method === 'Efectivo' ? {} : { folio });

function caja(id: string, data: Record<string, unknown>) {
  poner('cashDrawerTransactions', id, { ...data, createdAt: Timestamp.fromDate(new Date(String(data.date))), ...meta });
  return { ...data, id };
}
const baseCaja = (ordenId: string, date: string) => ({
  date, userId: asesor.uid, userName: asesor.name, relatedType: 'Servicio', relatedId: ordenId, source: 'taller',
});
/**
 * El contra-asiento de buildReversalData (src/lib/finance-reversal.ts), con su id `<id>__rev`. Node no carga ese
 * módulo (su clase de error usa propiedades de parámetro, que el type stripping no admite): aquí se arma igual.
 */
function contraAsiento(original: Record<string, unknown> & { id: string }, motivo: string, cuando: string) {
  const c = classifyCashTx(original);
  caja(`${original.id}__rev`, {
    type: c.direction === 'in' ? 'Salida' : 'Entrada',
    amount: c.amount,
    paymentMethod: original.paymentMethod,
    concept: `Reversa: ${String(original.concept)}`,
    notes: motivo,
    reason: motivo,
    reversalOf: original.id,
    origin: c.origin,
    relatedType: original.relatedType,
    relatedId: original.relatedId,
    date: cuando,
    userId: asesor.uid,
    userName: asesor.name,
    source: 'taller',
  });
}

interface FaseCr {
  id: string;
  folio: string;
  vehiculo: Vehicle;
  status: string;
  piezas: Pieza[];
  creada: string;
  /** D30: el 50 % del total, cobrado ese instante. */
  anticipo?: { method: Metodo; fecha: string };
  /** Cobro final al entregar (total − anticipo). */
  saldo?: { method: Metodo; fecha: string };
  /** Como cancelService (D31): sin pintura pedida, el anticipo se devuelve con contra-asiento; con ella, se retiene. */
  cancelacion?: { cuando: string; motivo: string };
  extra?: Record<string, unknown>;
}

function ordenCarroceria(f: FaseCr) {
  const items = partidas(f.id, f.piezas);
  const total = round2(items.reduce((s, it) => s + it.sellingPrice, 0));
  const pagos: PagoCr[] = [];
  const movimientos: Array<Record<string, unknown> & { id: string }> = [];
  if (f.anticipo) {
    const { method, fecha } = f.anticipo;
    const amount = depositAmountFor(total);
    const folio = `EMU-A-${f.folio.slice(-4)}`;
    pagos.push({ kind: 'deposit', method, amount, date: fecha, requestId: `emu-req-${f.id}`, ...conFolio(method, folio) });
    movimientos.push(caja(`${f.id}__deposit`, {
      ...baseCaja(f.id, fecha), type: 'Entrada', amount, concept: `Anticipo de la orden #${f.folio}`,
      paymentMethod: method, folio: method === 'Efectivo' ? null : folio, origin: 'service',
    }));
    const fee = round2(amount * commissionRate(method));
    if (fee > 0) {
      movimientos.push(caja(`${f.id}__deposit_fee`, {
        ...baseCaja(f.id, fecha), type: 'Salida', amount: fee, concept: `Comisión Terminal (${method}) - Anticipo orden #${f.folio}`,
        paymentMethod: method, origin: 'card_fee',
      }));
    }
  }
  if (f.saldo) {
    const { method, fecha } = f.saldo;
    const amount = round2(total - pagos.reduce((s, p) => s + p.amount, 0));
    pagos.push({ method, amount, date: fecha, ...conFolio(method, `EMU-P-${f.folio.slice(-4)}`) });
    // El índice `i` cuenta solo los pagos que no son anticipo (balancePaymentsOf).
    movimientos.push(caja(`${f.id}__pay_0`, {
      ...baseCaja(f.id, fecha), type: 'Entrada', amount, concept: `Pago de servicio #${f.folio}`, paymentMethod: method, origin: 'service',
    }));
    const fee = round2(amount * commissionRate(method));
    if (fee > 0) {
      movimientos.push(caja(`${f.id}__fee_0`, {
        ...baseCaja(f.id, fecha), type: 'Salida', amount: fee, concept: `Comisión Terminal (${method}) - Servicio #${f.folio}`,
        paymentMethod: method, origin: 'card_fee',
      }));
    }
  }
  const deposito = pagos.find((p) => p.kind === 'deposit');
  const datos: Record<string, unknown> = {
    folio: f.folio,
    serviceLine: 'bodywork',
    status: f.status,
    customerName: f.vehiculo.ownerName,
    customerPhone: '6180000000',
    vehicleId: f.vehiculo.id,
    vehicleIdentifier: ident(f.vehiculo),
    vehicle: { id: f.vehiculo.id, make: f.vehiculo.make, model: f.vehiculo.model, year: f.vehiculo.year, licensePlate: f.vehiculo.licensePlate },
    serviceAdvisorId: asesor.uid,
    serviceAdvisorName: asesor.name,
    technicianId: tecnico.uid,
    technicianName: tecnico.name,
    serviceItems: items,
    totalCost: total,
    payments: pagos,
    ...(deposito ? { depositAmount: deposito.amount, depositPaidAt: deposito.date, depositByUid: asesor.uid, depositByName: asesor.name } : {}),
    ...(f.saldo ? { cardCommission: paymentsCommission(pagos) } : {}),
    notes: 'Orden sintética de carrocería (emulador).',
    isPublic: true,
    publicId: `emu-pub-${f.id.slice('emu-'.length)}`,
    serviceDate: f.creada,
    createdAt: f.creada,
    ...meta,
    ...f.extra,
  };
  if (f.cancelacion) {
    const { cuando, motivo } = f.cancelacion;
    const anticipo = depositCancellation(datos);
    Object.assign(datos, {
      previousStatus: datos.status,
      status: 'Cancelado',
      cancellationReason: motivo,
      cancellationTimestamp: cuando,
      cancelledByUid: asesor.uid,
      cancelledByName: asesor.name,
      ...(anticipo.retained > 0 ? { retainedDeposit: anticipo.retained } : {}),
      ...(anticipo.refund ? { depositRefunded: true } : {}),
    });
    if (anticipo.refund) {
      for (const original of movimientos.filter((m) => m.id === `${f.id}__deposit` || m.id === `${f.id}__deposit_fee`)) {
        contraAsiento(original, motivo, cuando);
      }
    }
  }
  poner('serviceRecords', f.id, datos);
  poner('publicServices', String(datos.publicId), { ...toPublicServiceData({ ...datos, id: f.id }), isPublic: true });
}

const pintura = (orderedAt: string | null, receivedAt: string | null) => ({ colorCode: 'Rojo 41V (sintético)', orderedAt, receivedAt });
const citaValoracion = (cuando: string) => ({ valuationDateTime: cuando });
const ingreso = (propuesto: string, cita: string, appointmentStatus: 'Sin Confirmar' | 'Confirmada') => ({
  appointmentKind: 'intake', appointmentDateTime: cita, appointmentStatus, intakeProposedAt: propuesto,
});
/** Lo que escribe el guardado del editor al pasar a «En Taller» (etapa Recepción y promesa de 7 días hábiles desde ahí). */
const alIngresar = (remote: Record<string, unknown>, cuando: string): Record<string, unknown> => ({
  receptionDateTime: cuando,
  ...bodyworkWriteExtras({ remote, writes: { status: 'En Taller' }, actor: actorAsesor, now: new Date(cuando), options: diasHabiles }),
});
function avanzarEtapas(log: unknown, pasos: Array<[BodyworkStageId, string]>) {
  return pasos.reduce((acc, [etapa, cuando]) => appendStageLog(acc, etapa, actorTecnico, new Date(cuando)), log);
}

const [vA, vB, vC, vD, vE, vF, vG, vH, vI, vJ] = vehiculosCr;

ordenCarroceria({
  id: 'emu-cr-cotizacion', folio: 'EMU-0101', vehiculo: vA, status: 'Cotizacion', creada: iso(-1, '12:00'),
  piezas: [{ panel: 'front_bumper', treatment: 'repair_paint' }, { panel: 'hood', treatment: 'repair_paint' }],
  extra: { quoteDate: iso(-1, '12:00') },
});

const diaValoracion = habil(1);
ordenCarroceria({
  id: 'emu-cr-valoracion', folio: 'EMU-0102', vehiculo: vB, status: 'Agendado', creada: iso(-2, '16:00'),
  piezas: [{ panel: 'front_door_left', treatment: 'repair_paint' }, { panel: 'front_fender_left', treatment: 'repair_paint' }],
  extra: { appointmentKind: 'valuation', appointmentDateTime: iso(diaValoracion, '12:00'), appointmentStatus: 'Sin Confirmar' },
});

ordenCarroceria({
  id: 'emu-cr-autorizado', folio: 'EMU-0103', vehiculo: vC, status: 'Autorizado', creada: iso(-5, '11:00'),
  piezas: [{ panel: 'rear_door_right', treatment: 'repair_paint' }, { panel: 'mirror_right', treatment: 'replacement', precio: 1800, supplyStatus: 'pendiente' }],
  anticipo: { method: 'Efectivo', fecha: iso(-3, '10:40') },
  extra: { ...citaValoracion(iso(-3, '10:00')), paint: pintura(null, null) },
});

ordenCarroceria({
  id: 'emu-cr-materiales', folio: 'EMU-0104', vehiculo: vD, status: 'Autorizado', creada: iso(-8, '11:00'),
  piezas: [
    { panel: 'rear_bumper', treatment: 'repair_paint' },
    { panel: 'trunk_lid', treatment: 'repair_paint' },
    { panel: 'quarter_panel_left', treatment: 'replacement', precio: 5200, supplyStatus: 'recibida' },
  ],
  anticipo: { method: 'Tarjeta', fecha: iso(-6, '10:30') },
  extra: { ...citaValoracion(iso(-6, '10:00')), paint: pintura(iso(-6, '12:00'), iso(-1, '11:00')) },
});

const diaIngresoPropuesto = habil(2);
ordenCarroceria({
  id: 'emu-cr-ingreso-propuesto', folio: 'EMU-0105', vehiculo: vE, status: 'Agendado', creada: iso(-9, '11:00'),
  piezas: [{ panel: 'hood', treatment: 'special_paint', precio: 3900 }, { panel: 'front_bumper', treatment: 'replacement', precio: 4500, supplyStatus: 'recibida' }],
  anticipo: { method: 'Transferencia', fecha: iso(-7, '10:30') },
  extra: { ...citaValoracion(iso(-7, '10:00')), paint: pintura(iso(-7, '12:00'), iso(-2, '11:00')), ...ingreso(iso(0, '09:30'), iso(diaIngresoPropuesto, '13:00'), 'Sin Confirmar') },
});

const diaIngresoConfirmado = habil(1);
ordenCarroceria({
  id: 'emu-cr-ingreso-confirmado', folio: 'EMU-0106', vehiculo: vF, status: 'Agendado', creada: iso(-10, '11:00'),
  piezas: [{ panel: 'roof', treatment: 'repair_paint' }, { panel: 'rocker_left', treatment: 'repair_paint' }],
  anticipo: { method: 'Efectivo', fecha: iso(-8, '10:30') },
  extra: { ...citaValoracion(iso(-8, '10:00')), paint: pintura(iso(-8, '12:00'), iso(-3, '11:00')), ...ingreso(iso(-1, '12:00'), iso(diaIngresoConfirmado, '14:00'), 'Confirmada') },
});

const diaIngresoG = habil(-2, -1);
const previoG = {
  serviceLine: 'bodywork',
  status: 'Agendado',
  ...citaValoracion(iso(-11, '10:00')),
  paint: pintura(iso(-11, '12:00'), iso(diaIngresoG - 2, '11:00')),
  ...ingreso(iso(diaIngresoG - 2, '12:00'), iso(diaIngresoG, '09:00'), 'Confirmada'),
};
const ingresoG = alIngresar(previoG, iso(diaIngresoG, '09:00'));
ordenCarroceria({
  id: 'emu-cr-en-taller', folio: 'EMU-0107', vehiculo: vG, status: 'En Taller', creada: iso(-13, '11:00'),
  piezas: [
    { panel: 'front_fender_right', treatment: 'repair_paint' },
    { panel: 'front_door_right', treatment: 'repair_paint' },
    { panel: 'mirror_left', treatment: 'replacement', precio: 1500, supplyStatus: 'recibida' },
  ],
  anticipo: { method: 'Efectivo', fecha: iso(-11, '10:30') },
  extra: {
    ...previoG,
    ...ingresoG,
    status: 'En Taller',
    bodyworkStage: 'straightening',
    stageLog: avanzarEtapas(ingresoG.stageLog, [['appraisal', iso(diaIngresoG, '10:00')], ['disassembly', iso(diaIngresoG, '15:00')], ['straightening', iso(diaIngresoG + 1, '09:30')]]),
  },
});

const diaIngresoH = habil(-7, -1);
const previoH = {
  serviceLine: 'bodywork',
  status: 'Agendado',
  ...citaValoracion(iso(-15, '10:00')),
  paint: pintura(iso(-15, '12:00'), iso(diaIngresoH - 2, '11:00')),
  ...ingreso(iso(diaIngresoH - 2, '12:00'), iso(diaIngresoH, '09:00'), 'Confirmada'),
};
const ingresoH = alIngresar(previoH, iso(diaIngresoH, '09:00'));
const entregaH = iso(0, '13:00');
const etapasH = avanzarEtapas(ingresoH.stageLog, [
  ['appraisal', iso(diaIngresoH, '10:00')],
  ['disassembly', iso(diaIngresoH + 1, '09:00')],
  ['straightening', iso(diaIngresoH + 1, '15:00')],
  ['preparation', iso(diaIngresoH + 2, '10:00')],
  ['paint', iso(diaIngresoH + 3, '10:00')],
  ['polish', iso(diaIngresoH + 4, '10:00')],
  ['assembly', iso(diaIngresoH + 5, '10:00')],
  ['wash', iso(-1, '17:00')],
]);
ordenCarroceria({
  id: 'emu-cr-entregado', folio: 'EMU-0108', vehiculo: vH, status: 'Entregado', creada: iso(-17, '11:00'),
  piezas: [{ panel: 'rear_bumper', treatment: 'repair_paint' }, { panel: 'quarter_panel_right', treatment: 'repair_paint' }],
  anticipo: { method: 'Efectivo', fecha: iso(-15, '10:30') },
  saldo: { method: 'Tarjeta', fecha: entregaH },
  extra: {
    ...previoH,
    ...ingresoH,
    ...deliveryStageExtras({ serviceLine: 'bodywork', bodyworkStage: 'wash', stageLog: etapasH }, actorAsesor, new Date(entregaH)),
    status: 'Entregado',
    deliveryDateTime: entregaH,
    deliveredByUid: asesor.uid,
    deliveredByName: asesor.name,
    stockDiscounted: {},
  },
});

ordenCarroceria({
  id: 'emu-cr-cancelado-retenido', folio: 'EMU-0109', vehiculo: vI, status: 'Autorizado', creada: iso(-12, '11:00'),
  piezas: [{ panel: 'hood', treatment: 'repair_paint' }, { panel: 'front_bumper', treatment: 'repair_paint' }],
  anticipo: { method: 'Efectivo', fecha: iso(-10, '10:30') },
  cancelacion: { cuando: iso(-1, '17:00'), motivo: 'El cliente se retiró con la pintura ya pedida (sintético)' },
  extra: { ...citaValoracion(iso(-10, '10:00')), paint: pintura(iso(-8, '12:00'), null) },
});

ordenCarroceria({
  id: 'emu-cr-cancelado-devuelto', folio: 'EMU-0110', vehiculo: vJ, status: 'Autorizado', creada: iso(-5, '11:00'),
  piezas: [{ panel: 'trunk_lid', treatment: 'repair_paint' }],
  anticipo: { method: 'Efectivo', fecha: iso(-4, '11:00') },
  cancelacion: { cuando: iso(0, '10:00'), motivo: 'El cliente se retiró antes de pedir la pintura (sintético)' },
  extra: { paint: pintura(null, null) },
});

// ── Copias públicas que ya no abren el portal: una por categoría de D34 ───────
// Las borra `node scripts/limpiar-copias-publicas.ts --borrar-sin-acceso --aplicar`. Llevan un teléfono sintético
// fuera de la lista blanca, como las copias viejas de producción.
const copiaVieja = (extra: Record<string, unknown>) => ({ status: 'Entregado', customerName: 'Cliente Sintético Viejo', customerPhone: '6180000000', isPublic: true, ...extra });
poner('publicServices', 'emu-pub-sin-orden', copiaVieja({ folio: 'EMU-0901' }));
poner('publicServices', 'emu-pub-duplicada', copiaVieja({ serviceId: 'emu-cr-en-taller', folio: 'EMU-0107', status: 'Agendado' }));
poner('publicServices', 'emu-cr-en-taller', copiaVieja({ serviceId: 'emu-cr-en-taller', folio: 'EMU-0107', status: 'Cotizacion' }));
poner('publicServices', 'emu-pub-huerfana', copiaVieja({ serviceId: 'emu-cr-borrada', folio: 'EMU-0902' }));

await lote.commit();

// ── Resumen ───────────────────────────────────────────────────────────────────
console.log(`Siembra lista en proyecto ${projectId} (hoy CDMX: ${hoy}).`);
console.log(`Usuarios Auth: ${USUARIOS.map((u) => u.email).join(', ')} · contraseña: ${PASSWORD}`);
for (const [coleccion, n] of Object.entries(conteos).sort()) console.log(`  ${coleccion}: ${n}`);
console.log('Carrocería (portal /s/<enlace>): emu-pub-cr-cotizacion, -valoracion, -autorizado, -materiales, -ingreso-propuesto, -ingreso-confirmado, -en-taller, -entregado, -cancelado-retenido, -cancelado-devuelto.');
