import { describe, it, expect } from 'vitest';
import {
  FINAL_LOCKED_FIELDS,
  baseAfterWrite,
  clearedFields,
  hydrateServiceItems,
  hydrateServiceRecord,
  omitEmpty,
  planServiceWrite,
  protectFinalState,
  reconcileAfterSave,
  recordToPayload,
  sameValue,
  toDateValue,
  editorMoneyGuard,
  toServicePayload,
  totalCostCorrection,
  type ServicePayload,
} from '@/lib/service-record';
import { serviceAutosaveSchema, serviceFormSchema } from '@/schemas/service-form';
import { cloneFormValues } from '@/hooks/useAutosave';

const SIGNATURE = 'data:image/png;base64,AAAA';

function order(overrides: Record<string, unknown> = {}) {
  return {
    id: 'svc-1',
    publicId: 'pub-1',
    status: 'En Taller',
    serviceDate: '2026-12-10T16:00:00.000Z',
    vehicleId: 'veh-1',
    customerName: 'Cliente',
    serviceAdvisorId: 'u-1',
    serviceItems: [
      { id: 'a', name: 'Hojalatería', itemName: 'Puerta delantera izquierda', sellingPrice: 2000, suppliesUsed: [] },
      { id: 'b', name: 'Pintura', itemName: 'Cofre completo', sellingPrice: 2000, suppliesUsed: [] },
    ],
    totalCost: 4000,
    ...overrides,
  };
}

/** Lo que haría Firestore con un set merge de las escrituras del plan. */
function applyWrites(doc: Record<string, unknown>, writes: ServicePayload) {
  return { ...doc, ...writes };
}

describe('tipo y descripción de cada partida (SRV-03, PIVOT-20)', () => {
  it('ida y vuelta: cargar, editar la descripción, guardar y recargar conserva tipo y descripción', () => {
    const stored = order();
    const form = hydrateServiceRecord(stored);
    expect(form.serviceItems.map((i) => [i.name, i.itemName])).toEqual([
      ['Hojalatería', 'Puerta delantera izquierda'],
      ['Pintura', 'Cofre completo'],
    ]);

    form.serviceItems[1] = { ...form.serviceItems[1], itemName: 'Cofre y salpicadera derecha' };
    const plan = planServiceWrite({
      base: recordToPayload(stored),
      local: toServicePayload(form),
      remote: recordToPayload(stored),
      mode: 'autosave',
    });
    expect(Object.keys(plan.writes)).toEqual(['serviceItems']);

    const reloaded = hydrateServiceRecord(applyWrites(stored, plan.writes));
    expect(reloaded.serviceItems.map((i) => [i.name, i.itemName])).toEqual([
      ['Hojalatería', 'Puerta delantera izquierda'],
      ['Pintura', 'Cofre y salpicadera derecha'],
    ]);
  });

  it('guardar dos veces sin cambios no reescribe partidas ni vuelve a mezclar tipo y descripción', () => {
    const stored = order();
    const once = toServicePayload(hydrateServiceRecord(stored));
    const twice = toServicePayload(hydrateServiceRecord({ ...stored, serviceItems: once.serviceItems }));
    expect(sameValue(once.serviceItems, twice.serviceItems)).toBe(true);
    const plan = planServiceWrite({ base: recordToPayload(stored), local: once, remote: recordToPayload(stored), mode: 'explicit' });
    expect(plan.writes).toEqual({});
  });

  it('partida legacy (tipo en serviceType, descripción en name) se convierte una sola vez', () => {
    const [item] = hydrateServiceItems([{ serviceType: 'Afinación', name: 'Afinación mayor 4 cil', sellingPrice: '1,250.50' }]);
    expect(item.name).toBe('Afinación');
    expect(item.itemName).toBe('Afinación mayor 4 cil');
    expect(item.sellingPrice).toBe(1250.5);
    expect('serviceType' in item).toBe(false);
  });

  it('partida legacy con el precio en `price`: el editor lo muestra y el total lo cuenta', () => {
    const payload = recordToPayload({ serviceItems: [{ serviceType: 'Frenos', name: 'Balatas', price: 850 }] });
    expect(payload.totalCost).toBe(850);
    expect(hydrateServiceItems([{ name: 'Frenos', price: 850 }])[0].sellingPrice).toBe(850);
  });

  it('partida con solo name: la descripción toma ese texto para no bloquear la orden', () => {
    const [item] = hydrateServiceItems([{ name: 'Cambio de aceite' }]);
    expect([item.name, item.itemName]).toEqual(['Cambio de aceite', 'Cambio de aceite']);
  });

  it('la proyección no reinterpreta partidas: name sigue siendo el tipo aunque traiga serviceType', () => {
    const payload = toServicePayload({
      serviceItems: [{ name: 'Pintura', itemName: 'Puerta', serviceType: 'Hojalatería', sellingPrice: '2000' }],
    });
    const [item] = payload.serviceItems as Array<Record<string, unknown>>;
    expect([item.name, item.itemName, item.sellingPrice]).toEqual(['Pintura', 'Puerta', 2000]);
  });

  it('una partida que ya guardó el editor nuevo conserva su tipo aunque le quede un serviceType viejo', () => {
    const [item] = hydrateServiceItems([{ serviceType: 'Afinación', name: 'Frenos', itemName: 'Balatas delanteras' }]);
    expect([item.name, item.itemName]).toEqual(['Frenos', 'Balatas delanteras']);
    const [legacy] = hydrateServiceItems([{ serviceType: 'Frenos', name: '', itemName: 'Balatas delanteras' }]);
    expect(legacy.name).toBe('Frenos');
  });
});

describe('validación de partidas (SRV-14) y autoguardado mínimo (SRV-32)', () => {
  const valid = {
    status: 'Cotizacion',
    serviceDate: new Date('2026-12-10T16:00:00Z'),
    customerName: 'Cliente',
    vehicleId: 'veh-1',
    serviceItems: [{ name: 'Pintura', itemName: 'Puerta', sellingPrice: 2000 }],
  };

  it('una fila sin tipo bloquea el guardado con mensaje en esa fila', () => {
    const result = serviceFormSchema.safeParse({
      ...valid,
      serviceItems: [...valid.serviceItems, { name: '', itemName: 'Salpicadera', sellingPrice: 2000 }],
    });
    expect(result.success).toBe(false);
    const issue = result.error?.issues.find((i) => i.path.join('.') === 'serviceItems.1.name');
    expect(issue?.message).toBe('Selecciona el tipo de servicio.');
  });

  it('una fila sin descripción también bloquea, con su mensaje', () => {
    const result = serviceFormSchema.safeParse({ ...valid, serviceItems: [{ name: 'Pintura', itemName: '   ', sellingPrice: 1 }] });
    expect(result.error?.issues.find((i) => i.path.join('.') === 'serviceItems.0.itemName')?.message).toBe(
      'Escribe la descripción del trabajo.'
    );
  });

  it('las firmas en null (documentos viejos) no bloquean el guardado', () => {
    const result = serviceFormSchema.safeParse({ ...valid, customerSignatureReception: null, customerSignatureDelivery: null });
    expect(result.success).toBe(true);
  });

  it('el autoguardado espera vehículo y partidas completas', () => {
    expect(serviceAutosaveSchema.safeParse({ ...valid, vehicleId: '' }).success).toBe(false);
    expect(serviceAutosaveSchema.safeParse({ ...valid, serviceItems: [{ name: '', itemName: 'Puerta' }] }).success).toBe(false);
    expect(serviceAutosaveSchema.safeParse({ ...valid, serviceItems: [] }).success).toBe(false);
    expect(serviceAutosaveSchema.safeParse(valid).success).toBe(true);
  });

  it('el autoguardado no escribe partidas con precio negativo (QA c19A H01)', () => {
    const item = { ...valid.serviceItems[0], sellingPrice: -5 };
    expect(serviceAutosaveSchema.safeParse({ ...valid, serviceItems: [item] }).success).toBe(false);
    expect(serviceAutosaveSchema.safeParse({ ...valid, serviceItems: [{ ...item, sellingPrice: 0 }] }).success).toBe(true);
  });
});

describe('plan de escritura: lista blanca y fusión de tres vías (SRV-09)', () => {
  const stored = order({ status: 'Cotizacion' });
  const base = recordToPayload(stored);

  it('una firma que el cliente dejó desde el portal no se borra con el formulario viejo', () => {
    const remote = recordToPayload({ ...stored, customerSignatureReception: SIGNATURE });
    const local = toServicePayload({ ...hydrateServiceRecord(stored), notes: 'nota del asesor' });
    for (const mode of ['autosave', 'explicit'] as const) {
      const plan = planServiceWrite({ base, local, remote, mode });
      expect(plan.writes).toEqual({ notes: 'nota del asesor' });
      expect(plan.pulls).toContain('customerSignatureReception');
      expect(plan.conflicts).toEqual([]);
    }
  });

  it('una cita agendada desde el portal no regresa a Cotización', () => {
    const remote = recordToPayload({ ...stored, status: 'Agendado', appointmentDateTime: '2026-12-20T17:00:00.000Z' });
    const plan = planServiceWrite({ base, local: toServicePayload(hydrateServiceRecord(stored)), remote, mode: 'explicit' });
    expect(plan.writes).toEqual({});
    expect(plan.pulls).toEqual(expect.arrayContaining(['status', 'appointmentDateTime']));
  });

  it('el autoguardado deja pendiente el estado, pero guarda la firma capturada (no se pierde al salir)', () => {
    const local = toServicePayload({ ...hydrateServiceRecord(stored), status: 'En Taller', customerSignatureDelivery: SIGNATURE });
    const plan = planServiceWrite({ base, local, remote: base, mode: 'autosave' });
    expect(plan.writes).toEqual({ customerSignatureDelivery: SIGNATURE });
    expect(plan.deferred).toEqual(['status']);
  });

  it('el guardado explícito escribe el estado y la firma que capturó el usuario', () => {
    const local = toServicePayload({ ...hydrateServiceRecord(stored), status: 'En Taller', customerSignatureDelivery: SIGNATURE });
    const plan = planServiceWrite({ base, local, remote: base, mode: 'explicit' });
    expect(plan.writes).toEqual({ status: 'En Taller', customerSignatureDelivery: SIGNATURE });
  });

  it('si el usuario y el portal cambian el mismo campo distinto, ese campo es conflicto y no se escribe; lo demás sí', () => {
    const local = toServicePayload({ ...hydrateServiceRecord(stored), status: 'En Taller', notes: 'nota' });
    const remote = recordToPayload({ ...stored, status: 'Cancelado' });
    const plan = planServiceWrite({ base, local, remote, mode: 'explicit' });
    expect(plan.conflicts).toEqual(['status']);
    expect(plan.writes).toEqual({ notes: 'nota' });
  });

  it('trabajos y total van juntos: si los trabajos chocan, el total no se escribe ni se trae por separado', () => {
    // El usuario reparte distinto los mismos $4,000 (su total no cambia) y otro sube un trabajo (total 4,600).
    const form = hydrateServiceRecord(stored);
    form.serviceItems[0] = { ...form.serviceItems[0], sellingPrice: 2500 };
    form.serviceItems[1] = { ...form.serviceItems[1], sellingPrice: 1500 };
    const remote = recordToPayload({
      ...stored,
      serviceItems: [{ ...stored.serviceItems[0], sellingPrice: 2600 }, stored.serviceItems[1]],
      totalCost: 4600,
    });
    const plan = planServiceWrite({ base, local: toServicePayload(form), remote, mode: 'autosave' });
    expect(plan.conflicts.sort()).toEqual(['serviceItems', 'totalCost']);
    expect(plan.writes).toEqual({});
    expect(plan.pulls).toEqual([]);
  });

  it('un reporte de fotos viejo sin category no cuenta como cambio del usuario (no da conflicto falso)', () => {
    const legacyReports = [{ id: 'r1', date: '2025-01-01', title: 'Recepción', photos: ['https://x/1.jpg'] }];
    const legacy = order({ photoReports: legacyReports });
    const legacyBase = recordToPayload(legacy);
    const parsed = serviceFormSchema.parse({ ...hydrateServiceRecord(legacy), customerName: 'Cliente' });
    expect(parsed.photoReports?.[0]).toMatchObject({ id: 'r1', date: '2025-01-01', category: 'service' });
    const remote = recordToPayload({
      ...legacy,
      photoReports: [...legacyReports, { title: 'Servicio', photos: ['https://x/2.jpg'] }],
    });
    const plan = planServiceWrite({ base: legacyBase, local: toServicePayload(parsed), remote, mode: 'explicit' });
    expect(plan.conflicts).toEqual([]);
    expect(plan.pulls).toContain('photoReports');
  });

  it('dos personas en campos distintos: se escribe lo mío y se trae lo del otro', () => {
    const remote = recordToPayload({ ...stored, photoReports: [{ title: 'Recepción', photos: ['https://x/1.jpg'] }] });
    const form = hydrateServiceRecord(stored);
    form.serviceItems[0] = { ...form.serviceItems[0], sellingPrice: 2500 };
    const plan = planServiceWrite({ base, local: toServicePayload(form), remote, mode: 'autosave' });
    expect(Object.keys(plan.writes).sort()).toEqual(['serviceItems', 'totalCost']);
    expect(plan.writes.totalCost).toBe(4500);
    expect(plan.pulls).toEqual(['photoReports']);
  });

  it('nunca escribe pagos, folio, publicId ni createdAt, aunque el formulario los traiga distintos', () => {
    const local = toServicePayload({
      ...hydrateServiceRecord(stored),
      payments: [{ method: 'Efectivo', amount: 1 }],
      folio: 'X',
      publicId: 'otro',
      createdAt: '2020-01-01',
    });
    const plan = planServiceWrite({ base, local, remote: base, mode: 'explicit' });
    expect(plan.writes).toEqual({});
  });

  it('nunca borra una firma ni deja el estado vacío', () => {
    const withSig = recordToPayload({ ...stored, customerSignatureReception: SIGNATURE });
    const local = toServicePayload({ ...hydrateServiceRecord(stored), status: '', customerSignatureReception: null });
    const plan = planServiceWrite({ base: withSig, local, remote: withSig, mode: 'explicit' });
    expect(plan.writes).toEqual({});
  });

  it('al crear (no existe en Firestore) se escribe todo lo capturado, estado y fecha incluidos', () => {
    const local = toServicePayload(hydrateServiceRecord(order({ status: 'Cotizacion', notes: '' })));
    const plan = planServiceWrite({ base: null, local, remote: null, mode: 'autosave' });
    expect(plan.writes.status).toBe('Cotizacion');
    expect(plan.writes.serviceDate).toBe('2026-12-10T16:00:00.000Z');
    expect(plan.writes.serviceItems).toHaveLength(2);
    expect('notes' in plan.writes).toBe(false);
  });

  it('a una orden vieja sin serviceDate no se le inventa la fecha al guardar', () => {
    const legacy = order({ serviceDate: undefined, receptionDateTime: '2025-03-01T15:00:00.000Z' });
    const form = hydrateServiceRecord(legacy);
    expect(form.serviceDate.toISOString()).toBe('2025-03-01T15:00:00.000Z');
    const withoutAnyDate = hydrateServiceRecord(order({ serviceDate: undefined }));
    const plan = planServiceWrite({
      base: recordToPayload(legacy),
      local: toServicePayload({ ...withoutAnyDate, notes: 'x' }),
      remote: recordToPayload(legacy),
      mode: 'explicit',
    });
    expect(plan.writes).toEqual({ notes: 'x' });
  });
});

describe('el total que se guarda y se cobra sale de las partidas', () => {
  const planFor = (stored: Record<string, unknown>, edit: (form: Record<string, unknown>) => void = () => {}) => {
    const base = recordToPayload(stored);
    const form: Record<string, unknown> = { ...hydrateServiceRecord(stored) };
    edit(form);
    return planServiceWrite({ base, local: toServicePayload(form), remote: base, mode: 'explicit' });
  };

  it('total guardado 3000 con partidas que suman 4000: guardar sin tocar trabajos lo corrige a 4000', () => {
    const stored = order({ totalCost: 3000 });
    const plan = planFor(stored);
    expect(plan.writes).toEqual({});
    expect(totalCostCorrection(stored, plan)).toBe(4000);
  });

  it('sin total guardado y partidas que suman 850: se escribe 850 (el cobro no exige $0)', () => {
    const stored = order({
      totalCost: undefined,
      serviceItems: [{ id: 'a', name: 'Pintura', itemName: 'Retoque', price: 850, suppliesUsed: [] }],
    });
    expect(totalCostCorrection(stored, planFor(stored))).toBe(850);
  });

  it('total como texto o con centavos de más se normaliza; uno que ya cuadra no se reescribe', () => {
    expect(totalCostCorrection(order({ totalCost: '4000' }), planFor(order({ totalCost: '4000' })))).toBe(4000);
    expect(totalCostCorrection(order(), planFor(order()))).toBeUndefined();
    expect(totalCostCorrection(order({ totalCost: 4000.001 }), planFor(order({ totalCost: 4000.001 })))).toBeUndefined();
  });

  it('si el usuario cambia una descripción, el total sale de las partidas que se escriben', () => {
    const stored = order({ totalCost: 1 });
    const plan = planFor(stored, (form) => {
      const items = form.serviceItems as Record<string, unknown>[];
      items[0] = { ...items[0], itemName: 'Puerta y espejo' };
    });
    expect(plan.writes.serviceItems).toBeDefined();
    expect(totalCostCorrection(stored, plan)).toBe(4000);
  });

  it('una orden ya entregada o cancelada no se corrige: su total es lo que se cobró', () => {
    for (const status of ['Entregado', 'Cancelado']) {
      const stored = order({ status, totalCost: 3000 });
      expect(totalCostCorrection(stored, planFor(stored))).toBeUndefined();
    }
  });

  it('un sellingPrice vacío no es $0: se toma el price legacy y el total no se corrige a 0', () => {
    const stored = order({
      totalCost: 850,
      serviceItems: [{ id: 'a', name: 'Pintura', itemName: 'Retoque', sellingPrice: '', price: 850, suppliesUsed: [] }],
    });
    expect(hydrateServiceItems(stored.serviceItems)[0].sellingPrice).toBe(850);
    expect(totalCostCorrection(stored, planFor(stored, (form) => (form.notes = 'x')))).toBeUndefined();
  });

  it('con los trabajos en conflicto no se toca el total hasta que el usuario elija', () => {
    const stored = order({ totalCost: 3000 });
    const plan = { writes: {}, pulls: [], conflicts: ['serviceItems', 'totalCost'] as const, deferred: [] };
    expect(totalCostCorrection(stored, { ...plan, conflicts: [...plan.conflicts] })).toBeUndefined();
    expect(totalCostCorrection(null, planFor(stored))).toBeUndefined();
  });
});

describe('el editor no mueve dinero: entregar es cobrar, y lo cobrado no se descuadra', () => {
  const guard = (stored: Record<string, unknown>, edit: (form: Record<string, unknown>) => void) => {
    const form: Record<string, unknown> = { ...hydrateServiceRecord(stored) };
    edit(form);
    return editorMoneyGuard({ local: toServicePayload(form), base: recordToPayload(stored), payments: stored.payments });
  };
  const paid = (amount: number) => [{ method: 'Efectivo', amount }];

  it('marcar Entregado desde el selector se detiene: eso lo hace «Entregar y Cobrar»', () => {
    expect(guard(order(), (f) => (f.status = 'Entregado'))).toMatch(/Entregar y Cobrar/);
    expect(guard(order(), (f) => (f.notes = 'x'))).toBeNull();
  });

  it('una entregada descuadrada se puede editar mientras no se toquen los importes', () => {
    const delivered = order({ status: 'Entregado', payments: paid(3000) });
    expect(guard(delivered, (f) => (f.notes = 'corrección'))).toBeNull();
    expect(guard(order({ status: 'Entregado' }), (f) => (f.notes = 'sin arreglo de pagos'))).toBeNull();
  });

  it('cambiar importes de una entregada: solo si siguen cuadrando con lo cobrado', () => {
    const delivered = order({ status: 'Entregado', payments: paid(4000) });
    const raise = (f: Record<string, unknown>) => {
      const items = f.serviceItems as Record<string, unknown>[];
      items[0] = { ...items[0], sellingPrice: 2600 };
    };
    expect(guard(delivered, raise)).toMatch(/ya se cobró/);
    const swap = (f: Record<string, unknown>) => {
      const items = f.serviceItems as Record<string, unknown>[];
      items[0] = { ...items[0], sellingPrice: 2500 };
      items[1] = { ...items[1], sellingPrice: 1500 };
    };
    expect(guard(delivered, swap)).toBeNull();
    expect(guard(order({ status: 'Entregado', payments: paid(3000) }), raise)).toMatch(/ya se cobró/);
  });
});

describe('después de guardar: base y formulario', () => {
  const stored = order({ status: 'Cotizacion' });
  const base = recordToPayload(stored);

  it('la base nueva sale de lo que había en la transacción, no de una lectura posterior', () => {
    const local = toServicePayload({ ...hydrateServiceRecord(stored), notes: 'mía' });
    const plan = planServiceWrite({ base, local, remote: base, mode: 'autosave' });
    const next = baseAfterWrite({ base, remote: base, plan, synced: { ...stored, ...plan.writes } });
    expect(next.notes).toBe('mía');
    expect(next.status).toBe('Cotizacion');
    // Si el portal agenda justo después, el siguiente guardado lo trae en vez de regresarlo a Cotización.
    const remoteLater = recordToPayload({ ...stored, ...plan.writes, status: 'Agendado' });
    const second = planServiceWrite({ base: next, local: { ...local, recommendations: 'x' }, remote: remoteLater, mode: 'explicit' });
    expect(second.pulls).toContain('status');
    expect('status' in second.writes).toBe(false);
  });

  it('un campo diferido o en conflicto conserva la base anterior para que el cambio remoto se siga viendo', () => {
    const local = toServicePayload({ ...hydrateServiceRecord(stored), status: 'En Taller' });
    const remote = recordToPayload({ ...stored, status: 'Agendado' });
    const plan = planServiceWrite({ base, local, remote, mode: 'autosave' });
    expect(plan.deferred).toEqual(['status']);
    const next = baseAfterWrite({ base, remote, plan, synced: { ...stored, status: 'Agendado' } });
    expect(next.status).toBe('Cotizacion');
    const explicit = planServiceWrite({ base: next, local, remote, mode: 'explicit' });
    expect(explicit.conflicts).toEqual(['status']);
  });

  it('lo que el usuario tecleó mientras se guardaba no se reemplaza con lo del servidor', () => {
    const snapshot = hydrateServiceRecord(stored);
    const current = { ...snapshot, recommendations: 'la escribí mientras se guardaba' };
    const remote = recordToPayload({ ...stored, recommendations: 'del otro usuario', customerSignatureReception: SIGNATURE });
    const plan = planServiceWrite({ base, local: toServicePayload(snapshot), remote, mode: 'autosave' });
    const synced = { ...stored, recommendations: 'del otro usuario', customerSignatureReception: SIGNATURE };
    const result = reconcileAfterSave({ snapshot, current, synced, plan, base: baseAfterWrite({ base, remote, plan, synced }) });
    expect(result.setFields.customerSignatureReception).toBe(SIGNATURE);
    expect('recommendations' in result.setFields).toBe(false);
    expect(result.base.recommendations).toBeUndefined();
    const next = planServiceWrite({ base: result.base, local: toServicePayload(current), remote, mode: 'autosave' });
    expect(next.conflicts).toEqual(['recommendations']);
  });

  it('campos vaciados en este guardado: la copia pública debe quitarlos', () => {
    expect(clearedFields({ mileage: null, notes: 'x', recommendations: '' })).toEqual(['mileage', 'recommendations']);
  });

  it('la foto del guardado es una copia profunda: lo que se teclea después en una partida no entra', () => {
    const when = new Date('2026-12-15T10:00:00Z');
    class Ref { constructor(readonly id: string) {} }
    const ref = new Ref('x');
    const values = { serviceItems: [{ itemName: 'Cofre' }], serviceDate: when, file: ref };
    const snapshot = cloneFormValues(values);
    values.serviceItems[0].itemName = 'Cofre y salpicadera';
    expect(snapshot.serviceItems[0].itemName).toBe('Cofre');
    expect(snapshot.serviceDate).not.toBe(when);
    expect(snapshot.serviceDate.getTime()).toBe(when.getTime());
    expect(snapshot.file).toBe(ref);
  });
});

describe('proyección y comparación', () => {
  it('total = Σ partidas redondeado; insumos sin id o sin cantidad no se escriben', () => {
    const payload = toServicePayload({
      serviceItems: [
        { name: 'A', itemName: 'a', sellingPrice: 0.1, suppliesUsed: [{ supplyId: 's1', quantity: 1 }, { supplyName: 'x', quantity: 2 }] },
        { name: 'B', itemName: 'b', sellingPrice: 0.2, suppliesUsed: [{ supplyId: 's2', quantity: 0 }] },
      ],
    });
    expect(payload.totalCost).toBe(0.3);
    const items = payload.serviceItems as Array<{ suppliesUsed: unknown[] }>;
    expect(items.map((i) => i.suppliesUsed.length)).toEqual([1, 0]);
  });

  it('fechas: Date, ISO y Timestamp de Firestore valen lo mismo', () => {
    const iso = '2026-12-10T16:00:00.000Z';
    const ts = { seconds: Date.parse(iso) / 1000, nanoseconds: 0, toDate: () => new Date(iso) };
    expect(toServicePayload({ serviceDate: ts }).serviceDate).toBe(iso);
    expect(sameValue(new Date(iso), iso)).toBe(true);
    expect(hydrateServiceRecord({ serviceDate: ts }).serviceDate.toISOString()).toBe(iso);
  });

  it('el centinela serializado que guardan las órdenes viejas en createdAt no es una fecha', () => {
    expect(toDateValue({ _methodName: 'serverTimestamp' })).toBeUndefined();
  });

  it('null, undefined, "" y vacíos son equivalentes; el orden de llaves no importa', () => {
    expect(sameValue(null, undefined)).toBe(true);
    expect(sameValue('', undefined)).toBe(true);
    expect(sameValue([], undefined)).toBe(true);
    expect(sameValue({ a: 1, b: null }, { a: 1 })).toBe(true);
    expect(sameValue({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    expect(sameValue('a', 'b')).toBe(false);
  });

  it('omitEmpty quita null, undefined y "" (la copia pública no recibe null)', () => {
    expect(omitEmpty({ a: 1, b: null, c: undefined, d: '', e: 0, f: false })).toEqual({ a: 1, e: 0, f: false });
  });
});

describe('carrocería en la orden (Corte 9)', () => {
  const bodyworkOrder = (overrides: Record<string, unknown> = {}) =>
    order({
      serviceLine: 'bodywork',
      bodyworkStage: 'paint',
      serviceItems: [
        { id: 'a', name: 'Reparación y pintura', itemName: 'Cofre', sellingPrice: 2000, listPrice: 3200, panel: 'hood', treatment: 'repair_paint', promoApplied: true, suppliesUsed: [] },
      ],
      totalCost: 2000,
      ...overrides,
    });
  const items = (payload: ServicePayload) => payload.serviceItems as Array<Record<string, unknown>>;

  it('una partida de carrocería no es legacy: su descripción vacía sigue vacía y el tipo es el tratamiento', () => {
    const [byTreatment] = hydrateServiceItems([{ name: 'Reparación y pintura', itemName: '', treatment: 'repair_paint', sellingPrice: 2000 }]);
    expect([byTreatment.name, byTreatment.itemName]).toEqual(['Reparación y pintura', '']);
    const [byPanel] = hydrateServiceItems([{ name: 'Pintura especial', panel: 'roof' }]);
    expect([byPanel.name, byPanel.itemName]).toEqual(['Pintura especial', '']);
    // Un serviceType colgado no reemplaza al tratamiento.
    const [stale] = hydrateServiceItems([{ name: 'Reemplazo de pieza', itemName: '', treatment: 'replacement', serviceType: 'Hojalatería' }]);
    expect([stale.name, stale.itemName]).toEqual(['Reemplazo de pieza', '']);
    // La legacy sin tratamiento ni pieza sigue tomando el texto de `name` como descripción.
    const [legacy] = hydrateServiceItems([{ name: 'Reparación y pintura', itemName: '' }]);
    expect([legacy.name, legacy.itemName]).toEqual(['Reparación y pintura', 'Reparación y pintura']);
  });

  it('listPrice se proyecta en centavos; vacío queda en null y una partida sin él no lo recibe', () => {
    const payload = toServicePayload({
      serviceItems: [
        { name: 'A', itemName: 'a', sellingPrice: 2000, listPrice: 3200.456 },
        { name: 'B', itemName: 'b', sellingPrice: 2000, listPrice: '3,250.5' },
        { name: 'C', itemName: 'c', sellingPrice: 2000, listPrice: '' },
        { name: 'D', itemName: 'd', sellingPrice: 2000, listPrice: null },
        { name: 'E', itemName: 'e', sellingPrice: 2000 },
      ],
    });
    const [a, b, c, d, e] = items(payload);
    expect([a.listPrice, b.listPrice, c.listPrice, d.listPrice]).toEqual([3200.46, 3250.5, null, null]);
    expect('listPrice' in e).toBe(false);
    expect(payload.totalCost).toBe(10000);
  });

  it('volver a guardar sin cambios no reescribe las partidas; cambiar solo el precio de lista sí', () => {
    const stored = bodyworkOrder();
    const base = recordToPayload(stored);
    const form: Record<string, unknown> = { ...hydrateServiceRecord(stored) };
    expect(planServiceWrite({ base, local: toServicePayload(form), remote: base, mode: 'explicit' }).writes).toEqual({});

    const rows = form.serviceItems as Record<string, unknown>[];
    rows[0] = { ...rows[0], listPrice: 3500 };
    const plan = planServiceWrite({ base, local: toServicePayload(form), remote: base, mode: 'explicit' });
    expect((plan.writes.serviceItems as Array<Record<string, unknown>>)[0].listPrice).toBe(3500);
  });

  it('la etapa se guarda en una orden abierta; en una entregada o cancelada no se reescribe (FINAL_LOCKED_FIELDS)', () => {
    expect(FINAL_LOCKED_FIELDS).toContain('bodyworkStage');
    const planFor = (stored: Record<string, unknown>) => {
      const base = recordToPayload(stored);
      const form = { ...hydrateServiceRecord(stored), bodyworkStage: 'polish' };
      return protectFinalState(planServiceWrite({ base, local: toServicePayload(form), remote: base, mode: 'explicit' }), stored);
    };

    expect(planFor(bodyworkOrder()).writes.bodyworkStage).toBe('polish');
    for (const status of ['Entregado', 'Cancelado']) {
      const plan = planFor(bodyworkOrder({ status, bodyworkStage: 'delivery' }));
      expect(plan.writes.bodyworkStage).toBeUndefined();
      expect(plan.locked).toContain('bodyworkStage');
      expect(plan.pulls).toContain('bodyworkStage');
    }
  });
});
