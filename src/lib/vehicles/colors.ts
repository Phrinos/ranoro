// El color del vehículo se captura como texto libre en español («Blanco», «Rojo Cereza»). Para el indicador visual se
// traduce a un hex conocido; lo que no se reconoce se pinta neutro, nunca se usa el texto como valor CSS.
const PHRASE_HEX: [string, string][] = [
  ['azul marino', '#1e3a8a'],
  ['azul rey', '#1d4ed8'],
  ['verde militar', '#4b5320'],
];

const WORD_HEX: Record<string, string> = {
  blanco: '#f8fafc',
  perla: '#f5f5f0',
  hueso: '#f2ead3',
  crema: '#fdf6e3',
  negro: '#0f172a',
  gris: '#6b7280',
  grafito: '#41424c',
  plata: '#c0c0c0',
  plateado: '#c0c0c0',
  rojo: '#dc2626',
  azul: '#1d4ed8',
  celeste: '#7dd3fc',
  turquesa: '#14b8a6',
  verde: '#15803d',
  amarillo: '#facc15',
  naranja: '#f97316',
  anaranjado: '#f97316',
  cafe: '#78350f',
  marron: '#78350f',
  chocolate: '#5b3a1e',
  beige: '#d6c7a1',
  arena: '#c2b280',
  champan: '#f1e5c8',
  champagne: '#f1e5c8',
  dorado: '#d4a017',
  oro: '#d4a017',
  bronce: '#cd7f32',
  cobre: '#b87333',
  vino: '#7f1d1d',
  guinda: '#7f1d1d',
  tinto: '#7f1d1d',
  granate: '#7f1d1d',
  morado: '#7e22ce',
  violeta: '#7e22ce',
  lila: '#c4b5fd',
  rosa: '#ec4899',
};

const fold = (value: string) =>
  value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function vehicleColorHex(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = fold(raw).replace(/[^a-z]+/g, ' ').trim();
  if (!text) return null;
  for (const [phrase, hex] of PHRASE_HEX) {
    if (` ${text} `.includes(` ${phrase} `)) return hex;
  }
  for (const word of text.split(' ')) {
    const hex = WORD_HEX[word];
    if (hex) return hex;
  }
  return null;
}
