import { describe, it, expect } from 'vitest';
import { MAX_STAGE_LOG, appendStageLog, bodyworkWriteExtras, deliveryStageExtras } from '@/lib/bodywork-order';

const ACTOR = { id: 'u-asesor', name: 'Asesor' };
// Viernes 18 de diciembre de 2026, 12:00 en CDMX.
const FRIDAY_NOON = new Date('2026-12-18T18:00:00.000Z');
const PROMISE_FIELDS = ['promiseStartedAt', 'promisedDeliveryDate', 'promisedBusinessDays'];

const bodywork = (extra: Record<string, unknown> = {}) => ({ serviceLine: 'bodywork', status: 'Cotizacion', ...extra });

describe('bodyworkWriteExtras: etapa de la orden', () => {
  it('al pasar a En Taller sin etapa arranca en Recepción, con su entrada en stageLog', () => {
    const extras = bodyworkWriteExtras({
      remote: bodywork({ status: 'Agendado', promisedDeliveryDate: '2026-12-28' }),
      writes: { status: 'En Taller' },
      actor: ACTOR,
      now: FRIDAY_NOON,
    });
    expect(extras).toEqual({
      bodyworkStage: 'reception',
      stageLog: [{ stage: 'reception', at: FRIDAY_NOON.toISOString(), byUid: 'u-asesor', byName: 'Asesor' }],
    });
  });

  it('si la orden ya tiene etapa, pasar a En Taller no la regresa a Recepción', () => {
    const remote = bodywork({ status: 'Agendado', bodyworkStage: 'appraisal', promisedDeliveryDate: '2026-12-28' });
    expect(bodyworkWriteExtras({ remote, writes: { status: 'En Taller' }, actor: ACTOR, now: FRIDAY_NOON })).toEqual({});
  });

  it('stageLog solo crece cuando la etapa cambia, y conserva lo anterior', () => {
    const previous = [{ stage: 'reception', at: '2026-12-15T18:00:00.000Z', byUid: 'u-1', byName: 'Uno' }];
    const remote = bodywork({ status: 'En Taller', bodyworkStage: 'reception', stageLog: previous, promisedDeliveryDate: '2026-12-28' });

    const same = bodyworkWriteExtras({ remote, writes: { bodyworkStage: 'reception', notes: 'x' }, actor: ACTOR, now: FRIDAY_NOON });
    expect(same).toEqual({});

    const moved = bodyworkWriteExtras({ remote, writes: { bodyworkStage: 'paint' }, actor: ACTOR, now: FRIDAY_NOON });
    expect(moved.stageLog).toEqual([...previous, { stage: 'paint', at: FRIDAY_NOON.toISOString(), byUid: 'u-asesor', byName: 'Asesor' }]);
    expect(moved.bodyworkStage).toBeUndefined();
  });

  it('una etapa que no existe en el catálogo no entra a la bitácora', () => {
    const remote = bodywork({ status: 'En Taller', bodyworkStage: 'reception', promisedDeliveryDate: '2026-12-28' });
    expect(bodyworkWriteExtras({ remote, writes: { bodyworkStage: 'inventada' }, actor: ACTOR, now: FRIDAY_NOON })).toEqual({});
  });

  it('sin actor la entrada queda sin firma (null), no se inventa una', () => {
    const extras = bodyworkWriteExtras({ remote: bodywork({ status: 'En Taller' }), writes: { bodyworkStage: 'wash' }, actor: null, now: FRIDAY_NOON });
    expect(extras.stageLog).toEqual([{ stage: 'wash', at: FRIDAY_NOON.toISOString(), byUid: null, byName: null }]);
  });

  it('la bitácora no crece sin límite: se quedan las últimas entradas', () => {
    const long = Array.from({ length: MAX_STAGE_LOG }, (_, i) => ({ stage: 'paint', at: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}.000Z`, byUid: null, byName: null }));
    const log = appendStageLog(long, 'polish', ACTOR, FRIDAY_NOON);
    expect(log).toHaveLength(MAX_STAGE_LOG);
    expect(log.at(-1)?.stage).toBe('polish');
  });

  it('una orden de mecánica, o de antes del pivote, no recibe nada', () => {
    for (const line of [{ serviceLine: 'mechanical' }, {}]) {
      const extras = bodyworkWriteExtras({
        remote: { ...line, status: 'Cotizacion' },
        writes: { status: 'En Taller', bodyworkStage: 'paint' },
        actor: ACTOR,
        now: FRIDAY_NOON,
      });
      expect(extras).toEqual({});
    }
  });
});

describe('bodyworkWriteExtras: fecha compromiso (D8, desde el ingreso)', () => {
  const deposit = { payments: [{ kind: 'deposit', method: 'Efectivo', amount: 2000 }], depositAmount: 2000 };

  it('se fija al ingresar (Autorizado → En Taller): 7 días hábiles sin domingos, festivos ni cierres', () => {
    const remote = bodywork({ status: 'Autorizado', ...deposit });
    const plain = bodyworkWriteExtras({ remote, writes: { status: 'En Taller' }, actor: ACTOR, now: FRIDAY_NOON });
    expect(plain).toMatchObject({
      bodyworkStage: 'reception',
      promiseStartedAt: FRIDAY_NOON.toISOString(),
      // sáb 19 (1), lun 21 (2) … jue 24 (5), vie 25 festivo, sáb 26 (6), lun 28 (7).
      promisedDeliveryDate: '2026-12-28',
      promisedBusinessDays: 7,
    });

    const closed = bodyworkWriteExtras({
      remote,
      writes: { status: 'En Taller' },
      actor: ACTOR,
      now: FRIDAY_NOON,
      options: { closures: ['2026-12-24'] },
    });
    expect(closed.promisedDeliveryDate).toBe('2026-12-29');
  });

  it('desde la cita de ingreso (Agendado → En Taller) también se fija en el día del ingreso', () => {
    const remote = bodywork({ status: 'Agendado', appointmentKind: 'intake', appointmentDateTime: '2027-01-12T19:00:00.000Z', ...deposit });
    const extras = bodyworkWriteExtras({ remote, writes: { status: 'En Taller' }, actor: ACTOR, now: FRIDAY_NOON });
    expect(extras.promisedDeliveryDate).toBe('2026-12-28');
  });

  it('agendar la valoración no fija promesa y marca la cita como de valoración', () => {
    const extras = bodyworkWriteExtras({ remote: bodywork(), writes: { status: 'Agendado' }, actor: ACTOR, now: FRIDAY_NOON });
    expect(extras).toEqual({ appointmentKind: 'valuation' });
    const created = bodyworkWriteExtras({ remote: null, writes: { serviceLine: 'bodywork', status: 'Agendado' }, actor: ACTOR, now: FRIDAY_NOON });
    expect(created).toEqual({ appointmentKind: 'valuation' });
  });

  it('reagendar (ya en Agendado) no fija promesa ni vuelve a marcar el tipo', () => {
    const remote = bodywork({ status: 'Agendado', appointmentKind: 'valuation' });
    const extras = bodyworkWriteExtras({ remote, writes: { status: 'Agendado' }, actor: ACTOR, now: FRIDAY_NOON });
    expect(extras).toEqual({});
  });

  it('la promesa no cambia al volver a guardar', () => {
    const later = new Date('2027-01-08T18:00:00.000Z');
    const remote = bodywork({
      status: 'En Taller',
      ...deposit,
      promiseStartedAt: FRIDAY_NOON.toISOString(),
      promisedDeliveryDate: '2026-12-28',
      promisedBusinessDays: 7,
    });
    for (const writes of [{ status: 'En Taller' }, { notes: 'otra nota' }, {}]) {
      const extras = bodyworkWriteExtras({ remote, writes, actor: ACTOR, now: later, options: { closures: ['2027-01-09'] } });
      for (const field of PROMISE_FIELDS) expect(extras).not.toHaveProperty(field);
    }
  });

  it('guardar sin cambiar el estado no fija promesa, aunque la orden ya esté En Taller y no tenga', () => {
    const remote = bodywork({ status: 'En Taller', ...deposit });
    const extras = bodyworkWriteExtras({ remote, writes: { notes: 'x' }, actor: ACTOR, now: FRIDAY_NOON });
    for (const field of PROMISE_FIELDS) expect(extras).not.toHaveProperty(field);
  });

  it('regresar a Cotización no fija promesa', () => {
    const extras = bodyworkWriteExtras({ remote: bodywork({ status: 'Agendado' }), writes: { status: 'Cotizacion' }, actor: ACTOR, now: FRIDAY_NOON });
    expect(extras).toEqual({});
  });
});

describe('deliveryStageExtras: al entregar', () => {
  it('una orden de carrocería queda en Entrega, con su entrada en la bitácora', () => {
    const previous = [{ stage: 'wash', at: '2026-12-17T18:00:00.000Z', byUid: 'u-1', byName: 'Uno' }];
    const extras = deliveryStageExtras(bodywork({ status: 'En Taller', bodyworkStage: 'wash', stageLog: previous }), ACTOR, FRIDAY_NOON);
    expect(extras).toEqual({
      bodyworkStage: 'delivery',
      stageLog: [...previous, { stage: 'delivery', at: FRIDAY_NOON.toISOString(), byUid: 'u-asesor', byName: 'Asesor' }],
    });
  });

  it('si ya estaba en Entrega no duplica la entrada; una de mecánica no recibe nada', () => {
    expect(deliveryStageExtras(bodywork({ bodyworkStage: 'delivery' }), ACTOR, FRIDAY_NOON)).toEqual({});
    expect(deliveryStageExtras({ serviceLine: 'mechanical', status: 'En Taller' }, ACTOR, FRIDAY_NOON)).toEqual({});
    expect(deliveryStageExtras({ status: 'En Taller' }, ACTOR, FRIDAY_NOON)).toEqual({});
  });
});
