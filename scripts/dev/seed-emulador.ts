// Siembra datos SINTÉTICOS en los emuladores de Firebase (Auth + Firestore). Nunca toca producción.
// Uso: npm run emu:seed (con `npm run emu` corriendo). Idempotente: IDs fijos, re-correrlo actualiza.
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { addDays } from 'date-fns';
import type { Vehicle, InventoryItem } from '../../src/types';
import { WORKSHOP_DEFAULTS } from '../../src/lib/workshop/config.ts';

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
const USUARIOS = [
  { uid: 'emu-superadmin', email: 'superadmin@ranoro.test', name: 'Sara Superadmin (EMU)', role: 'Superadministrador', functions: ['admin'], monthlySalary: 0, commissionRate: 0 },
  { uid: 'emu-asesor', email: 'asesor@ranoro.test', name: 'Alberto Asesor (EMU)', role: 'Asesor', functions: ['asesor'], monthlySalary: 9000, commissionRate: 0.05 },
  { uid: 'emu-tecnico', email: 'tecnico@ranoro.test', name: 'Tomás Técnico (EMU)', role: 'Técnico', functions: ['tecnico'], monthlySalary: 8000, commissionRate: 0.1 },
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
    monthlySalary: u.monthlySalary,
    commissionRate: u.commissionRate,
    createdAt: iso(-400, '09:00'),
    ...meta,
  });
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

// ── Servicios (uno por estado) ────────────────────────────────────────────────
const aceite = { id: 'emu-item-aceite', name: 'Cambio de aceite y filtro', itemName: 'Cambio de aceite y filtro', quantity: 1, sellingPrice: 1160, suppliesUsed: [{ supplyId: 'emu-inv-1', supplyName: 'Aceite sintético 5W-30 (litro)', quantity: 4, unitPrice: 95, sellingPrice: 160, isService: false }, { supplyId: 'emu-inv-2', supplyName: 'Filtro de aceite', quantity: 1, unitPrice: 60, sellingPrice: 120, isService: false }] };
const frenos = { id: 'emu-item-frenos', name: 'Cambio de balatas delanteras', itemName: 'Cambio de balatas delanteras', quantity: 1, sellingPrice: 1320, suppliesUsed: [{ supplyId: 'emu-inv-4', supplyName: 'Balatas delanteras', quantity: 1, unitPrice: 320, sellingPrice: 620, isService: false }] };
const afinacion = { id: 'emu-item-afinacion', name: 'Afinación mayor', itemName: 'Afinación mayor', quantity: 1, sellingPrice: 2090, suppliesUsed: [{ supplyId: 'emu-inv-5', supplyName: 'Bujía de iridio', quantity: 4, unitPrice: 110, sellingPrice: 210, isService: false }] };

function servicio(id: string, folio: string, v: Vehicle, status: string, subStatus: string, fechas: Record<string, string>, items: typeof aceite[], extra: Record<string, unknown> = {}) {
  const total = items.reduce((s, it) => s + it.sellingPrice * it.quantity, 0);
  const subTotal = Math.round((total / 1.16) * 100) / 100;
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
  const subTotal = total / 1.16;
  const fecha = iso(0, s.hora);
  poner('sales', s.id, {
    saleDate: fecha,
    items: s.items.map((it) => ({ itemId: it.inv, inventoryItemId: it.inv, itemName: it.nombre, quantity: it.qty, total: it.qty * it.unit, isService: false })),
    subTotal,
    tax: total - subTotal,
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
poner('cashDrawerState', 'initialBalance', { balance: 1000, date: iso(-1, '08:00'), setByUserId: AUTHOR_UID, setByUserName: AUTHOR_NAME, ...meta });

await lote.commit();

// ── Resumen ───────────────────────────────────────────────────────────────────
console.log(`Siembra lista en proyecto ${projectId} (hoy CDMX: ${hoy}).`);
console.log(`Usuarios Auth: ${USUARIOS.map((u) => u.email).join(', ')} · contraseña: ${PASSWORD}`);
for (const [coleccion, n] of Object.entries(conteos).sort()) console.log(`  ${coleccion}: ${n}`);
