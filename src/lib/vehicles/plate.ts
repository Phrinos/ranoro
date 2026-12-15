// Placa normalizada: mayúsculas, sin acentos y solo letras y dígitos («abc-123 d» → «ABC123D»).
// Es la forma que se guarda y con la que se comparan duplicados en la app y en los scripts
// (scripts/medir-vehiculos.ts la importa por URL: este módulo no debe importar nada).
export function normalizePlate(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}
