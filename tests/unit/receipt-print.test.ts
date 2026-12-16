import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { receiptHeightMm, receiptPrintCss, RECEIPT_WIDTH_MM } from '@/lib/print/receipt';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('ticket de 80 mm impreso desde el navegador', () => {
  it('el alto de la hoja sale del ticket medido, con un mínimo y avance al final', () => {
    expect(receiptHeightMm(302 * 2)).toBe(Math.ceil((302 * 2 * 25.4) / 96) + 4);
    expect(receiptHeightMm(0)).toBe(40);
    expect(receiptHeightMm(Number.NaN)).toBe(40);
  });

  it('la hoja es de 80 mm con alto fijo válido y vuelve visible el ticket que globals.css oculta', () => {
    const css = receiptPrintCss(700);
    expect(css).toContain(`@page { size: ${RECEIPT_WIDTH_MM}mm ${receiptHeightMm(700)}mm; margin: 0; }`);
    expect(css).not.toMatch(/size:\s*80mm\s+auto/);
    expect(css).toContain('html body * { visibility: visible !important; }');
    // La regla que obliga al `visibility` de arriba: si un día se quita de globals.css, esta prueba avisa.
    expect(read('src/app/globals.css')).toMatch(/@media print[\s\S]*body \*[\s\S]*visibility: hidden !important/);
  });

  it('Opciones › Ticket imprime con printReceiptIframe y sin el `80mm auto` inválido', () => {
    const src = read('src/app/(app)/opciones/components/config-ticket-content.tsx');
    expect(src).toContain('print: printReceiptIframe');
    expect(src).not.toMatch(/80mm auto/);
  });
});
