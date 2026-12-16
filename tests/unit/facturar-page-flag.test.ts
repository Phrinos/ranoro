// D16: con `features.facturacion` apagado, /facturar no monta el portal y avisa de la pausa; encendido, monta el portal.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

const h = vi.hoisted(() => ({ flag: true }));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/workshop/server', () => ({ getWorkshopConfig: async () => ({ features: { facturacion: h.flag, mecanica: false } }) }));
vi.mock('@/app/(public)/facturar/components/facturar-portal', () => ({ FacturarPortal: function FacturarPortal() { return null; } }));

import FacturarPage from '@/app/(public)/facturar/page';
import { INVOICE_MESSAGES } from '@/lib/billing/policy';

function flatten(node: ReactNode, out: { types: string[]; text: string[] } = { types: [], text: [] }) {
  if (node === null || node === undefined || typeof node === 'boolean') return out;
  if (typeof node === 'string' || typeof node === 'number') {
    out.text.push(String(node));
    return out;
  }
  if (Array.isArray(node)) {
    node.forEach((n) => flatten(n, out));
    return out;
  }
  const el = node as { type: unknown; props?: { children?: ReactNode } };
  out.types.push(typeof el.type === 'function' ? (el.type as { name: string }).name : String(el.type));
  flatten(el.props?.children, out);
  return out;
}

describe('/facturar respeta el flag features.facturacion', () => {
  beforeEach(() => {
    h.flag = true;
  });

  it('apagado: muestra el aviso de pausa y no monta el portal', async () => {
    h.flag = false;
    const tree = flatten(await FacturarPage({ searchParams: Promise.resolve({}) }));
    expect(tree.types).not.toContain('FacturarPortal');
    expect(tree.text).toContain(INVOICE_MESSAGES.paused);
  });

  it('encendido: monta el portal y no el aviso', async () => {
    const tree = flatten(await FacturarPage({ searchParams: Promise.resolve({}) }));
    expect(tree.types).toContain('FacturarPortal');
    expect(tree.text).not.toContain(INVOICE_MESSAGES.paused);
  });
});
