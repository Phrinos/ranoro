import { describe, expect, it } from 'vitest';
import { WORKSHOP_DEFAULTS } from '@/lib/workshop/config';
import {
  isCurrentPublicLink,
  toPublicWorkshop,
  PUBLIC_MECHANICAL_FIELDS,
  PUBLIC_SYSTEM_FIELDS,
  stalePublicFields,
  toPublicServiceData,
  toPublicServiceView,
} from '@/lib/public-service';

const SIG = 'data:image/png;base64,iVBORw0KGgo=';
const STORAGE = 'https://firebasestorage.googleapis.com/v0/b/ranoro-jm8l0.firebasestorage.app/o/';
const OLD_STORAGE = 'https://firebasestorage.googleapis.com/v0/b/ranoro-jm8l0.appspot.com/o/';

/** Una orden de carrocería con todo lo que puede traer el documento, incluido lo que NO debe salir al público. */
const bodyworkOrder = () => ({
  id: 'svc-1',
  publicId: 'pub-1',
  folio: 'RNR-00012',
  serviceLine: 'bodywork',
  status: 'En Taller',
  subStatus: 'En Reparación',
  bodyworkStage: 'paint',
  stageLog: [{ stage: 'paint', at: '2026-12-15T18:00:00.000Z', byUid: 'u1', byName: 'Técnico' }],
  promisedDeliveryDate: '2026-12-24',
  promisedBusinessDays: 7,
  promiseStartedAt: '2026-12-15T18:00:00.000Z',
  promiseLog: [{ reason: 'Falta pintura', byName: 'Asesor' }],
  customerName: 'Cliente Sintético',
  customerPhone: '6181234567',
  serviceAdvisorId: 'u2',
  serviceAdvisorName: 'Asesor',
  serviceAdvisorSignatureDataUrl: SIG,
  technicianId: 'u1',
  technicianName: 'Técnico Sintético Uno',
  customerComplaints: 'Ruido raro en la suspensión',
  vehicleId: 'veh-1',
  vehicleIdentifier: 'Nissan Versa (2019) ABC123D',
  serviceDate: '2026-12-15T17:00:00.000Z',
  receptionDateTime: '2026-12-15T18:00:00.000Z',
  appointmentDateTime: { seconds: 1765900800, nanoseconds: 0 },
  appointmentStatus: 'Confirmada',
  serviceItems: [
    {
      id: 'it-1',
      name: 'Reparación y pintura',
      itemName: 'Cofre',
      sellingPrice: 2000,
      panel: 'hood',
      treatment: 'repair_paint',
      listPrice: 3500,
      promoApplied: true,
      suppliesUsed: [{ supplyId: 'inv-1', supplyName: 'Pintura', quantity: 1, unitPrice: 800 }],
      technicianCommission: 300,
      notes: 'Nota de partida interna',
      supplyStatus: 'recibida',
    },
  ],
  totalCost: 2000,
  payments: [{ kind: 'deposit', method: 'Tarjeta', amount: 1000, folio: 'AUT-778899', requestId: 'req-1' }, { method: 'Efectivo', amount: 1000 }],
  cardCommission: 0,
  // Corte 21: el anticipo recibido sí se publica; quién lo cobró, la pintura y lo retenido no.
  appointmentKind: 'intake',
  depositAmount: 1000,
  depositPaidAt: '2026-12-10T19:00:00.000Z',
  depositByUid: 'u2',
  depositByName: 'Asesor',
  valuationDateTime: '2026-12-10T18:00:00.000Z',
  intakeProposedAt: '2026-12-12T18:00:00.000Z',
  paint: { colorCode: 'NH-731P', orderedAt: '2026-12-11T18:00:00.000Z', receivedAt: '2026-12-13T18:00:00.000Z' },
  // Valores verdaderos a propósito: con 0 o false, publicarlos por error pasaría como «sin dato».
  retainedDeposit: 1500,
  depositRefunded: true,
  recommendations: 'Lavar a mano la primera semana.',
  vehicleConditions: 'Rayón en puerta derecha',
  customerItems: 'Ninguna',
  fuelLevel: 4,
  photoReports: [
    { id: 'ph-1', category: 'before', panel: 'hood', photos: [`${STORAGE}a.jpg?alt=media`, 'data:image/png;base64,AAAA', 'https://tracker.example/p.gif'] },
    { id: 'ph-2', category: 'internal', photos: [`${STORAGE}b.jpg`] },
    { id: 'ph-3', category: 'after', panel: 'hood', photos: [] },
  ],
  customerSignatureReception: SIG,
  mileage: 85000,
  nextServiceInfo: { date: '2027-06-15', mileage: 95000 },
  safetyInspection: { luces_cuartos: { status: 'ok' }, technicianSignature: SIG },
  workshopInfo: { name: 'Taller viejo', phone: '4491425323' },
  originalQuoteItems: [{ name: 'X', price: 1 }],
  notes: 'Nota interna',
  billingData: { rfc: 'XAXX010101000' },
  createdAt: { _methodName: 'serverTimestamp' },
});

describe('toPublicServiceData: lista blanca de la copia pública (Corte 12)', () => {
  it('copia etapa, fecha compromiso, piezas, fotos y folio', () => {
    const data = toPublicServiceData(bodyworkOrder());
    expect(data).toMatchObject({
      serviceId: 'svc-1',
      folio: 'RNR-00012',
      serviceLine: 'bodywork',
      bodyworkStage: 'paint',
      promisedDeliveryDate: '2026-12-24',
      promisedBusinessDays: 7,
      totalCost: 2000,
    });
    expect(data.serviceItems).toEqual([
      { id: 'it-1', name: 'Reparación y pintura', itemName: 'Cofre', sellingPrice: 2000, panel: 'hood', treatment: 'repair_paint', listPrice: 3500, promoApplied: true },
    ]);
    expect(data.photoReports).toEqual([{ id: 'ph-1', category: 'before', panel: 'hood', photos: [`${STORAGE}a.jpg?alt=media`] }]);
    expect(data.appointmentDateTime).toBe('2025-12-16T16:00:00.000Z');
    expect(data.fuelLevel).toBe('4');
  });

  // Escrita a mano a propósito: si alguien agrega un campo a PUBLIC_ORDER_FIELDS, esta prueba debe fallar y obligar a
  // decidir si ese dato puede verlo cualquiera con el enlace.
  const BODYWORK_PUBLIC_KEYS = [
    'appointmentDateTime',
    'appointmentKind',
    'appointmentStatus',
    'bodyworkStage',
    'customerItems',
    'customerName',
    'customerSignatureReception',
    'depositAmount',
    'depositPaidAt',
    'folio',
    'fuelLevel',
    'photoReports',
    'promiseStartedAt',
    'promisedBusinessDays',
    'promisedDeliveryDate',
    'receptionDateTime',
    'recommendations',
    'serviceAdvisorName',
    'serviceAdvisorSignatureDataUrl',
    'serviceDate',
    'serviceId',
    'serviceItems',
    'serviceLine',
    'status',
    'subStatus',
    'totalCost',
    'vehicleConditions',
    'vehicleIdentifier',
  ];

  it('nada fuera de la lista blanca: ni teléfono, pagos, notas, bitácoras, workshopInfo ni datos fiscales', () => {
    const data = toPublicServiceData(bodyworkOrder());
    expect(Object.keys(data).sort()).toEqual(BODYWORK_PUBLIC_KEYS);
    expect(Object.keys((data.serviceItems as Record<string, unknown>[])[0]).sort()).toEqual(
      ['id', 'itemName', 'listPrice', 'name', 'panel', 'promoApplied', 'sellingPrice', 'treatment'],
    );
    const json = JSON.stringify(data);
    for (const leak of [
      '6181234567',
      '4491425323',
      'Nota interna',
      'Nota de partida',
      'Ruido raro',
      'Técnico Sintético',
      'veh-1',
      'XAXX010101000',
      'technicianCommission',
      'suppliesUsed',
      'Falta pintura',
      'stageLog',
      'u1',
      'u2',
    ]) {
      expect(json).not.toContain(leak);
    }
  });

  it('en carrocería no publica lo de mecánica (kilometraje, próximo servicio, revisión)', () => {
    const data = toPublicServiceData(bodyworkOrder());
    for (const f of PUBLIC_MECHANICAL_FIELDS) expect(data).not.toHaveProperty(f);
  });

  it('una orden de mecánica (o legado sin línea) sí los publica, saneados', () => {
    const { serviceLine: _line, ...legacy } = bodyworkOrder();
    const data = toPublicServiceData(legacy);
    expect(Object.keys(data).sort()).toEqual(
      [...BODYWORK_PUBLIC_KEYS.filter((k) => k !== 'serviceLine'), 'mileage', 'nextServiceInfo', 'safetyInspection'].sort(),
    );
    expect(data.mileage).toBe(85000);
    expect(data.nextServiceInfo).toEqual({ date: '2027-06-15T06:00:00.000Z', mileage: 95000 });
    expect(data.safetyInspection).toEqual({ luces_cuartos: { status: 'ok' }, technicianSignature: SIG });
  });

  it('sin null ni vacíos: un campo ausente no borra lo que la copia ya tiene', () => {
    const data = toPublicServiceData({ id: 'svc-2', status: 'Cotizacion', customerSignatureReception: null, recommendations: '  ', totalCost: undefined });
    expect(data).toEqual({ serviceId: 'svc-2', status: 'Cotizacion' });
  });

  it('una firma que no es imagen no se publica', () => {
    expect(toPublicServiceData({ id: 's', customerSignatureDelivery: 'javascript:alert(1)' })).toEqual({ serviceId: 's' });
  });
});

describe('stalePublicFields: lo que se borra de una copia vieja al reescribirla', () => {
  it('borra lo que no está en la lista blanca (también el CFDI, BILL-05) y deja lo del sistema y las firmas', () => {
    const existing = {
      serviceId: 'svc-1',
      isPublic: true,
      createdAt: 1,
      updatedAt: 2,
      invoiceId: 'inv',
      customerPhone: '6181234567',
      payments: [],
      workshopInfo: {},
      originalQuoteItems: [],
      customerSignatureReception: SIG,
      mileage: 1000,
    };
    expect(stalePublicFields(existing, { serviceLine: 'bodywork' }).sort()).toEqual(
      ['customerPhone', 'invoiceId', 'mileage', 'originalQuoteItems', 'payments', 'workshopInfo'],
    );
    expect(stalePublicFields(existing, {}).sort()).toEqual(['customerPhone', 'invoiceId', 'originalQuoteItems', 'payments', 'workshopInfo']);
    expect(stalePublicFields(null, {})).toEqual([]);
  });

  it('nunca marca como viejo un campo de sistema', () => {
    const existing = Object.fromEntries(PUBLIC_SYSTEM_FIELDS.map((f) => [f, 'x']));
    expect(stalePublicFields(existing, { serviceLine: 'bodywork' })).toEqual([]);
  });
});

describe('Corte 21: anticipo y tipo de cita en la copia pública', () => {
  it('publica el anticipo recibido y el tipo de cita, saneados; nunca los pagos ni la pintura', () => {
    const data = toPublicServiceData({ ...bodyworkOrder(), depositAmount: '1000.5', appointmentKind: 'otra' });
    expect(data.depositAmount).toBe(1000.5);
    expect(data.depositPaidAt).toBe('2026-12-10T19:00:00.000Z');
    expect(data).not.toHaveProperty('appointmentKind');
    for (const key of ['payments', 'paint', 'retainedDeposit', 'depositRefunded', 'depositByUid', 'depositByName', 'intakeProposedAt', 'valuationDateTime']) {
      expect(data).not.toHaveProperty(key);
    }
  });

  it('lo retenido o devuelto crudo no se publica nunca; depositOutcome solo sale cuando la orden está Cancelada (H10)', () => {
    const active = toPublicServiceData({ ...bodyworkOrder(), retainedDeposit: '1500', depositRefunded: 'true', depositByName: 'Asesor' });
    for (const key of ['retainedDeposit', 'depositRefunded', 'depositByName', 'depositOutcome']) {
      expect(active).not.toHaveProperty(key);
    }

    const refunded = toPublicServiceData({ ...bodyworkOrder(), status: 'Cancelado', depositRefunded: true, retainedDeposit: 0 });
    expect(refunded.depositOutcome).toBe('refunded');
    expect(refunded).not.toHaveProperty('depositRefunded');
    expect(refunded).not.toHaveProperty('retainedDeposit');

    const retained = toPublicServiceData({ ...bodyworkOrder(), status: 'Cancelado', depositRefunded: false, retainedDeposit: 1500 });
    expect(retained.depositOutcome).toBe('retained');
    expect(retained).not.toHaveProperty('retainedDeposit');

    // En la lectura pública del portal, depositOutcome también se restringe a Cancelado.
    expect(toPublicServiceView('pub-1', { ...refunded }).depositOutcome).toBe('refunded');
    expect(toPublicServiceView('pub-1', { ...retained }).depositOutcome).toBe('retained');
    expect(toPublicServiceView('pub-1', { ...bodyworkOrder(), status: 'En Taller', depositOutcome: 'retained' }).depositOutcome).toBeUndefined();
  });

  it('la fecha compromiso llega al navegador solo desde el ingreso (D8), aunque la copia vieja la traiga', () => {
    const raw = toPublicServiceData(bodyworkOrder());
    for (const status of ['Cotizacion', 'Agendado', 'Autorizado']) {
      const view = toPublicServiceView('pub-1', { ...raw, status });
      expect(view.promisedDeliveryDate).toBeUndefined();
      expect(view.promiseStartedAt).toBeUndefined();
      expect(view.promisedBusinessDays).toBeUndefined();
      expect(view.depositAmount).toBe(1000);
    }
    for (const status of ['En Taller', 'Entregado']) {
      expect(toPublicServiceView('pub-1', { ...raw, status }).promisedDeliveryDate).toBe('2026-12-24');
    }
  });
});

describe('toPublicServiceView: lo que llega al navegador', () => {
  it('una copia vieja con teléfono, pagos y workshopInfo no los manda; las fechas van en ISO', () => {
    const view = toPublicServiceView('pub-1', {
      ...bodyworkOrder(),
      serviceId: 'svc-1',
      isPublic: true,
      updatedAt: { _seconds: 1765900800, _nanoseconds: 0 },
      invoiceId: 'inv-1',
    });
    expect(view.id).toBe('pub-1');
    expect(view.serviceId).toBe('svc-1');
    const json = JSON.stringify(view);
    for (const leak of ['6181234567', 'workshopInfo', 'payments', 'invoiceId', 'updatedAt', 'isPublic', 'Nota interna', 'originalQuoteItems']) {
      expect(json).not.toContain(leak);
    }
    expect(view).not.toHaveProperty('vehicleId');
    expect(view.appointmentDateTime).toBe('2025-12-16T16:00:00.000Z');
    expect(view.mileage).toBeUndefined();
  });

  it('fotos y firmas: solo del Storage del proyecto; una firma vieja sin prefijo se publica como imagen', () => {
    const data = toPublicServiceData({
      id: 'svc-2',
      serviceLine: 'bodywork',
      photoReports: [
        { id: 'p', category: 'after', photos: [`${OLD_STORAGE}vieja.jpg`, 'https://firebasestorage.googleapis.com/v0/b/otro-proyecto.appspot.com/o/x.jpg', 'http://127.0.0.1:9199/v0/b/demo-ranoro.appspot.com/o/x.jpg', 'javascript:alert(1)'] },
      ],
      customerSignatureReception: 'iVBORw0KGgoAAAANSUhEUg==',
      customerSignatureDelivery: 'https://tracker.example/firma.png',
      serviceAdvisorSignatureDataUrl: 'hola',
    });
    expect(data.photoReports).toEqual([{ id: 'p', category: 'after', photos: [`${OLD_STORAGE}vieja.jpg`] }]);
    expect(data.customerSignatureReception).toBe('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==');
    expect(data).not.toHaveProperty('customerSignatureDelivery');
    expect(data).not.toHaveProperty('serviceAdvisorSignatureDataUrl');
  });

  it('del taller solo viaja lo que pinta la hoja: sin correo ni formato del ticket', () => {
    const workshop = toPublicWorkshop({ ...WORKSHOP_DEFAULTS, email: 'taller@example.com' });
    expect(workshop).not.toHaveProperty('email');
    expect(workshop).not.toHaveProperty('fixedFooterText');
    expect(workshop).not.toHaveProperty('logoWidth');
    expect(workshop).toMatchObject({ cityState: WORKSHOP_DEFAULTS.cityState, features: WORKSHOP_DEFAULTS.features });
  });
});

describe('isCurrentPublicLink: solo el enlace vigente de la orden', () => {
  it('con publicId, solo ese id; sin publicId (orden vieja), su propio id; sin orden, nada', () => {
    expect(isCurrentPublicLink('pub-1', { publicId: 'pub-1' })).toBe(true);
    expect(isCurrentPublicLink('svc-1', { publicId: 'pub-1' })).toBe(false);
    expect(isCurrentPublicLink('svc-1', { publicId: '  ' })).toBe(true);
    expect(isCurrentPublicLink('svc-1', {})).toBe(true);
    expect(isCurrentPublicLink('svc-1', null)).toBe(false);
  });
});
