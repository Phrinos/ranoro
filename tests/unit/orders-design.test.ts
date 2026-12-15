// Corte 16: las pantallas de órdenes y el portal /s/[id] solo usan los tokens de la línea A clara (D11, D12). Mismo
// patrón que el test de colores sueltos del sistema de diseño, en archivo propio para no pisar su lista.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');

const COLOR_LITERAL =
  /#[0-9a-fA-F]{3,8}\b|rgba?\(|\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|decoration|shadow|divide|placeholder|caret|accent)-(?:white|black|(?:red|green|blue|gray|zinc|neutral|slate|stone|orange|amber|yellow|lime|emerald|teal|cyan|sky|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/;
const DARK_VARIANT = /(?:^|[\s"'`{(])dark:/;

// Excepciones con su razón: la tinta de las firmas se guarda en negro, y la hoja impresa va en blanco y negro (D11).
const ALLOWED: ReadonlyArray<{ file: string; pattern: RegExp }> = [
  { file: 'src/app/(public)/s/[id]/public-service-portal.tsx', pattern: /penColor="#000"/ },
  { file: 'src/components/shared/ServiceSheetContent.tsx', pattern: /^\s*"printable-content print:/ },
];

const SCOPE = [
  'src/app/(app)/servicios',
  'src/app/(public)/s',
  'src/components/orders',
  'src/components/shared/ServiceSheetContent.tsx',
  'src/components/shared/AppointmentScheduler.tsx',
  'src/components/shared/PaymentDetailsDialog.tsx',
  'src/components/shared/PaymentSection.tsx',
];

function filesUnder(target: string): string[] {
  if (statSync(target).isFile()) return [target];
  return readdirSync(target).flatMap((entry) => {
    const full = path.join(target, entry);
    return statSync(full).isDirectory() ? filesUnder(full) : /\.tsx?$/.test(entry) ? [full] : [];
  });
}

function offenders(target: string, rule: RegExp): string[] {
  return filesUnder(path.join(ROOT, target)).flatMap((file) => {
    const rel = path.relative(ROOT, file);
    return readFileSync(file, 'utf8')
      .split('\n')
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => rule.test(line))
      .filter(({ line }) => !ALLOWED.some((a) => a.file === rel && a.pattern.test(line)))
      .map(({ line, index }) => `${rel}:${index + 1}: ${line.trim()}`);
  });
}

describe('pantallas de órdenes y portal: solo tokens de la línea A', () => {
  for (const target of SCOPE) {
    it(`${target} no usa colores sueltos`, () => {
      expect(offenders(target, COLOR_LITERAL)).toEqual([]);
    });
    it(`${target} no usa la variante dark: (la app no tiene modo oscuro)`, () => {
      expect(offenders(target, DARK_VARIANT)).toEqual([]);
    });
  }

  it('las excepciones siguen existiendo (si se quitan, se quita la excepción)', () => {
    for (const { file, pattern } of ALLOWED) {
      const text = readFileSync(path.join(ROOT, file), 'utf8');
      expect(text.split('\n').some((line) => pattern.test(line)), `${file} ya no tiene ${pattern}`).toBe(true);
    }
  });
});
