import { describe, expect, it } from 'vitest';
import { CheckCircle, Hammer, SprayCan, Wrench } from 'lucide-react';
import { getStatusInfo } from '@/lib/utils';
import { BODYWORK_STAGES, LEGACY_SUBSTATUSES, MECHANICAL_SUBSTATUSES } from '@/lib/bodywork';

describe('getStatusInfo', () => {
  it('en carrocería, una orden en el taller muestra su etapa con un ícono de lucide', () => {
    for (const stage of BODYWORK_STAGES) {
      const info = getStatusInfo('En Taller', null, stage.id);
      expect(info.label).toBe(stage.label);
      expect(typeof info.icon).not.toBe('string');
    }
    expect(getStatusInfo('En Taller', null, 'straightening').icon).toBe(Hammer);
    expect(getStatusInfo('En Taller', null, 'paint').icon).toBe(SprayCan);
    expect(getStatusInfo('En Taller', null, 'delivery')).toMatchObject({ color: 'success', icon: CheckCircle });
  });

  it('la etapa no cambia los estados que no son «En Taller»', () => {
    expect(getStatusInfo('Entregado', null, 'paint').label).toBe('Entregado');
    expect(getStatusInfo('Cotizacion', null, 'reception').label).toBe('Cotización');
  });

  it('en mecánica, cada subestado vigente o legado tiene etiqueta propia (SRV-20, PIVOT-18)', () => {
    for (const subStatus of MECHANICAL_SUBSTATUSES) {
      expect(getStatusInfo('En Taller', subStatus).label).not.toBe('En Taller');
    }
    expect(getStatusInfo('En Taller', 'Completado').label).toBe('Listo para Entrega');
    expect(getStatusInfo('En Taller', 'Sin sub-estado')).toMatchObject({ label: 'En Taller', icon: Wrench });
    expect(getStatusInfo('En Taller', 'valor desconocido').label).toBe('En Taller');
    expect(LEGACY_SUBSTATUSES).toContain('Sin sub-estado');
  });

  it('la cita muestra si está confirmada, sin confirmar o cancelada', () => {
    expect(getStatusInfo('Agendado', 'Confirmada').label).toBe('Cita Confirmada');
    expect(getStatusInfo('Agendado', 'Sin Confirmar').label).toBe('Cita sin confirmar');
    expect(getStatusInfo('Agendado', 'Cancelada').label).toBe('Cita Cancelada');
    expect(getStatusInfo('Agendado').label).toBe('Agendado');
  });

  it('un estado retirado o desconocido no truena', () => {
    expect(getStatusInfo('Proveedor Externo').label).toBe('Desconocido');
    expect(getStatusInfo(undefined).label).toBe('Desconocido');
  });
});
