/**
 * Catálogos del SAT para CFDI 4.0 (Anexo 20): régimen fiscal del receptor y uso del CFDI, en una sola tabla cada uno.
 * Los usan el formulario de /facturar y el esquema del servidor (src/lib/billing/customer-schema.ts), así que no
 * pueden divergir (BILL-11, BILL-12). Copiados celda por celda de catCFDI_V_4_20261204.xls del SAT (Anexo 20): el
 * catálogo 4.0 tiene 20 regímenes (termina en 626; 628, 629 y 630 no existen y el SAT rechaza el timbrado).
 */

export interface TaxRegime {
  code: string;
  label: string;
  fisica: boolean;
  moral: boolean;
}

export const TAX_REGIMES: readonly TaxRegime[] = [
  { code: '601', label: 'General de Ley Personas Morales', fisica: false, moral: true },
  { code: '603', label: 'Personas Morales con Fines no Lucrativos', fisica: false, moral: true },
  { code: '605', label: 'Sueldos y Salarios e Ingresos Asimilados a Salarios', fisica: true, moral: false },
  { code: '606', label: 'Arrendamiento', fisica: true, moral: false },
  { code: '607', label: 'Régimen de Enajenación o Adquisición de Bienes', fisica: true, moral: false },
  { code: '608', label: 'Demás ingresos', fisica: true, moral: false },
  { code: '610', label: 'Residentes en el Extranjero sin Establecimiento Permanente en México', fisica: true, moral: true },
  { code: '611', label: 'Ingresos por Dividendos (socios y accionistas)', fisica: true, moral: false },
  { code: '612', label: 'Personas Físicas con Actividades Empresariales y Profesionales', fisica: true, moral: false },
  { code: '614', label: 'Ingresos por intereses', fisica: true, moral: false },
  { code: '615', label: 'Régimen de los ingresos por obtención de premios', fisica: true, moral: false },
  { code: '616', label: 'Sin obligaciones fiscales', fisica: true, moral: false },
  { code: '620', label: 'Sociedades Cooperativas de Producción que optan por diferir sus ingresos', fisica: false, moral: true },
  { code: '621', label: 'Incorporación Fiscal', fisica: true, moral: false },
  { code: '622', label: 'Actividades Agrícolas, Ganaderas, Silvícolas y Pesqueras', fisica: false, moral: true },
  { code: '623', label: 'Opcional para Grupos de Sociedades', fisica: false, moral: true },
  { code: '624', label: 'Coordinados', fisica: false, moral: true },
  { code: '625', label: 'Régimen de las Actividades Empresariales con ingresos a través de Plataformas Tecnológicas', fisica: true, moral: false },
  { code: '626', label: 'Régimen Simplificado de Confianza', fisica: true, moral: true },
];

export const taxRegimeLabels: Readonly<Record<string, string>> = Object.fromEntries(
  TAX_REGIMES.map((r) => [r.code, `${r.code} - ${r.label}`])
);

export const regimesFisica: readonly string[] = TAX_REGIMES.filter((r) => r.fisica).map((r) => r.code);
export const regimesMoral: readonly string[] = TAX_REGIMES.filter((r) => r.moral).map((r) => r.code);

export function regimeAllowsPersona(code: string, persona: 'fisica' | 'moral'): boolean {
  const regime = TAX_REGIMES.find((r) => r.code === code);
  return !!regime && (persona === 'fisica' ? regime.fisica : regime.moral);
}

// Regímenes del receptor que admite cada uso (c_UsoCFDI). Gastos e inversiones: quien deduce. «Sin efectos
// fiscales»: casi todos. No se ofrece la serie D (deducciones personales: no aplican a reparar un auto) ni CN01.
const DEDUCTIBLE_REGIMES = ['601', '603', '606', '612', '620', '621', '622', '623', '624', '625', '626'] as const;
const NO_EFFECT_REGIMES = [
  '601', '603', '605', '606', '607', '608', '610', '611', '612', '614', '615', '616', '620', '621', '622', '623', '624', '625', '626',
] as const;

export interface CfdiUse {
  code: string;
  label: string;
  regimes: readonly string[];
}

export const CFDI_USES: readonly CfdiUse[] = [
  { code: 'G01', label: 'Adquisición de mercancías', regimes: DEDUCTIBLE_REGIMES },
  { code: 'G03', label: 'Gastos en general', regimes: DEDUCTIBLE_REGIMES },
  { code: 'I01', label: 'Construcciones', regimes: DEDUCTIBLE_REGIMES },
  { code: 'I02', label: 'Mobiliario y equipo de oficina por inversiones', regimes: DEDUCTIBLE_REGIMES },
  { code: 'I03', label: 'Equipo de transporte', regimes: DEDUCTIBLE_REGIMES },
  { code: 'I04', label: 'Equipo de cómputo y accesorios', regimes: DEDUCTIBLE_REGIMES },
  { code: 'I08', label: 'Otra maquinaria y equipo', regimes: DEDUCTIBLE_REGIMES },
  { code: 'S01', label: 'Sin efectos fiscales', regimes: NO_EFFECT_REGIMES },
];

export function isCfdiUseAllowed(use: string, regime: string): boolean {
  return CFDI_USES.some((u) => u.code === use && u.regimes.includes(regime));
}

/** Usos que admite un régimen, para el selector (sin régimen elegido, ninguno). */
export function cfdiUsesForRegime(regime: string): readonly CfdiUse[] {
  return regime ? CFDI_USES.filter((u) => u.regimes.includes(regime)) : [];
}

/**
 * Tipo de contribuyente por la forma del RFC: 13 caracteres persona física, 12 persona moral.
 * @returns 'fisica', 'moral' o 'invalido' si el formato no corresponde.
 */
export function detectarTipoPersona(rfc: string): 'fisica' | 'moral' | 'invalido' {
  const personaFisicaRegex = /^[A-Z&Ñ]{4}\d{6}[A-Z0-9]{3}$/i;
  const personaMoralRegex = /^[A-Z&Ñ]{3}\d{6}[A-Z0-9]{3}$/i;

  if (personaFisicaRegex.test(rfc)) return 'fisica';
  if (personaMoralRegex.test(rfc)) return 'moral';
  return 'invalido';
}
