import { describe, expect, it } from 'vitest';
import {
  BODY_PANELS,
  BODYWORK_STAGES,
  TREATMENTS,
  isPromoEligible,
  legacyStageFor,
  stageNumber,
  stageProgress,
} from '@/lib/bodywork';

describe('catálogo de carrocería', () => {
  it('ids únicos en piezas, tratamientos y etapas', () => {
    for (const list of [BODY_PANELS, TREATMENTS, BODYWORK_STAGES]) {
      const ids = list.map((entry) => entry.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('las etapas siguen el orden de D27', () => {
    expect(BODYWORK_STAGES.map((stage) => stage.label)).toEqual([
      'Recepción', 'Valuación', 'Desarmado', 'Enderezado', 'Preparación',
      'Pintura', 'Pulido', 'Armado', 'Lavado', 'Entrega',
    ]);
    expect(stageNumber('reception')).toBe(1);
    expect(stageNumber('delivery')).toBe(10);
    expect(stageNumber('inexistente')).toBe(0);
    expect(stageProgress('delivery')).toBe(1);
  });

  it('la promoción solo aplica a reparación y pintura (D7)', () => {
    expect(isPromoEligible('repair_paint')).toBe(true);
    expect(isPromoEligible('replacement')).toBe(false);
    expect(isPromoEligible('special_paint')).toBe(false);
    expect(isPromoEligible('structural')).toBe(false);
    expect(isPromoEligible(undefined)).toBe(false);
  });
});

describe('legacyStageFor', () => {
  it('traduce los subestados de taller y deja fuera los de cita', () => {
    expect(legacyStageFor('En Taller', 'Ingresado')).toBe('reception');
    expect(legacyStageFor('En Taller', 'En Espera de Refacciones')).toBe('disassembly');
    expect(legacyStageFor('En Taller', 'Reparando')).toBe('straightening');
    expect(legacyStageFor('En Taller', 'Completado')).toBe('delivery');
    expect(legacyStageFor('En Taller', null)).toBe('reception');
    expect(legacyStageFor('Entregado', 'Completado')).toBe('delivery');
    expect(legacyStageFor('Agendado', 'Confirmada')).toBeNull();
    expect(legacyStageFor('Cotizacion')).toBeNull();
    expect(legacyStageFor('Cancelado')).toBeNull();
  });

  it('traduce los subestados que guarda el selector de la orden (fuera de la unión de tipos)', () => {
    expect(legacyStageFor('En Taller', 'Sin sub-estado')).toBe('reception');
    expect(legacyStageFor('En Taller', 'En Diagnóstico')).toBe('appraisal');
    expect(legacyStageFor('En Taller', 'Esperando Refacciones')).toBe('disassembly');
    expect(legacyStageFor('En Taller', 'En Reparación')).toBe('straightening');
    expect(legacyStageFor('En Taller', 'Pruebas Finales')).toBe('assembly');
    expect(legacyStageFor('En Taller', 'Lavado')).toBe('wash');
    expect(legacyStageFor('En Taller', 'Listo para Entrega')).toBe('delivery');
  });

  it('un subestado desconocido cae a recepción sin leer el prototipo', () => {
    expect(legacyStageFor('En Taller', 'Otro')).toBe('reception');
    expect(legacyStageFor('En Taller', 'toString')).toBe('reception');
  });
});
