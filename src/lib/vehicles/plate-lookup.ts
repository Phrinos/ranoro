import { normalizePlate } from './plate';

// Formas con las que una placa puede estar guardada. Las altas nuevas ya se guardan normalizadas («ABC123D»), pero
// las placas viejas siguen tal como se capturaron («ABC-123-D», «ABC 123 D») hasta que se migren, y una igualdad
// de Firestore no las encuentra. Se consulta con `in` la forma normalizada, la forma escrita y las variantes con
// guion y con espacio entre los bloques de letras y de dígitos.
export function plateLookupCandidates(raw: string): string[] {
  const normalized = normalizePlate(raw);
  if (!normalized) return [];
  const typed = raw.trim().toUpperCase().replace(/\s+/g, ' ');
  const blocks = normalized.match(/[A-Z]+|[0-9]+/g) ?? [normalized];
  const candidates = new Set([normalized, typed, blocks.join('-'), blocks.join(' ')]);
  return [...candidates].filter(Boolean);
}
