// src/lib/csv.ts
// Construcción pura del CSV (sin React ni Firebase) para poder probarla.
import { formatMx } from '@/lib/date-mx';

export interface CsvHeader {
  key: string;
  label: string;
}

const NUMERIC = /^-(\d+(\.\d*)?|\.\d+)$/;
const FORMULA_START = /^[=+\-@\t\r]/;

/** Neutraliza inyección de fórmulas (solo texto que no sea un número) y escapa comillas. */
export function sanitizeCsvCell(raw: string): string {
  const neutralized = FORMULA_START.test(raw) && !NUMERIC.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function getNestedValue(obj: unknown, path: string): string {
  const value = path.split('.').reduce<unknown>((acc, part) => {
    if (acc === null || acc === undefined || typeof acc !== 'object') return '';
    const next = (acc as Record<string, unknown>)[part];
    return next !== undefined ? next : '';
  }, obj);

  if (value instanceof Date) return sanitizeCsvCell(formatMx(value, 'dd/MM/yyyy HH:mm'));

  if (typeof value === 'object' && value !== null) {
    if (Array.isArray(value)) {
      const text = value
        .map((item) => {
          const o = item as { name?: unknown; supplyName?: unknown } | null;
          if (o?.name) return String(o.name);
          if (o?.supplyName) return String(o.supplyName);
          return JSON.stringify(item);
        })
        .join('; ');
      return sanitizeCsvCell(text);
    }
    return sanitizeCsvCell(JSON.stringify(value));
  }

  return sanitizeCsvCell(String(value ?? ''));
}

export function buildCsv(data: readonly unknown[], headers: readonly CsvHeader[]): string {
  const rows = [headers.map((h) => sanitizeCsvCell(h.label)).join(',')];
  for (const item of data) rows.push(headers.map((h) => getNestedValue(item, h.key)).join(','));
  return rows.join('\n');
}
