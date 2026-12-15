// Corte 17: el tablero y Caja solo usan tokens del sistema de diseño (D11). Misma expresión que el grep-gate de
// design-tokens.test.ts; vive aparte para no editar la lista de ese archivo desde dos carriles a la vez.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');

const COLOR_LITERAL =
  /#[0-9a-fA-F]{3,8}\b|rgba?\(|\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|decoration|shadow|divide|placeholder|caret|accent)-(?:white|black|(?:red|green|blue|gray|zinc|neutral|slate|stone|orange|amber|yellow|lime|emerald|teal|cyan|sky|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b|\bdark:/;

function filesUnder(dir: string): string[] {
  if (statSync(dir).isFile()) return [dir];
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    return statSync(full).isDirectory() ? filesUnder(full) : /\.(tsx?|css)$/.test(entry) ? [full] : [];
  });
}

describe('tablero y Caja sin colores sueltos ni variantes dark:', () => {
  for (const dir of ['src/app/(app)/dashboard', 'src/app/(app)/administracion', 'src/components/finance']) {
    it(`${dir} solo usa tokens`, () => {
      const offenders = filesUnder(path.join(ROOT, dir)).flatMap((file) =>
        readFileSync(file, 'utf8')
          .split('\n')
          .map((line, index) => ({ line, index }))
          .filter(({ line }) => COLOR_LITERAL.test(line))
          .map(({ line, index }) => `${path.relative(ROOT, file)}:${index + 1}: ${line.trim()}`),
      );
      expect(offenders).toEqual([]);
    });
  }
});
