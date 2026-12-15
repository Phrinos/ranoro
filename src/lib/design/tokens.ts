/**
 * Catálogo de la línea visual A · Taller de autor (D11): app clara y sitio oscuro.
 *
 * El color que pinta la pantalla vive en `src/app/globals.css` (variables HSL por ámbito). Este archivo guarda el mismo
 * valor en hex para lo que no puede leer CSS (themeColor, la guía /sistema-de-diseno y la documentación) y
 * `tests/unit/design-tokens.test.ts` falla si los dos se separan o si un par pierde el contraste AA.
 */

export type ThemeScope = "app" | "site";

const APP_COLORS = {
  background: "#F6F4F0",
  foreground: "#16161A",
  card: "#FFFFFF",
  "card-foreground": "#16161A",
  popover: "#FFFFFF",
  "popover-foreground": "#16161A",
  primary: "#16161A",
  "primary-foreground": "#FFFFFF",
  secondary: "#EDE9E2",
  "secondary-foreground": "#16161A",
  muted: "#F1EDE6",
  "muted-foreground": "#57534D",
  "subtle-foreground": "#6B665F",
  accent: "#F1EDE6",
  "accent-foreground": "#16161A",
  border: "#E4E0D8",
  "border-strong": "#CFC9BF",
  input: "#8C867C",
  ring: "#16161A",
  overlay: "#16161A",
  brand: "#C8102E",
  "brand-foreground": "#FFFFFF",
  "brand-text": "#C8102E",
  destructive: "#B42318",
  "destructive-foreground": "#FFFFFF",
  "destructive-soft": "#FBEAE7",
  success: "#17703A",
  "success-foreground": "#FFFFFF",
  "success-soft": "#E6F2EA",
  warning: "#8A4B00",
  "warning-foreground": "#FFFFFF",
  "warning-soft": "#FBF0DC",
  info: "#1F57A3",
  "info-foreground": "#FFFFFF",
  "info-soft": "#E7EEF8",
  violet: "#6A3FB0",
  "violet-foreground": "#FFFFFF",
  "violet-soft": "#F1EBF9",
  "chart-1": "#1F57A3",
  "chart-2": "#17703A",
  "chart-3": "#B86E00",
  "chart-4": "#6A3FB0",
  "chart-5": "#57534D",
  "sidebar-background": "#FFFFFF",
  "sidebar-foreground": "#57534D",
  "sidebar-primary": "#16161A",
  "sidebar-primary-foreground": "#FFFFFF",
  "sidebar-accent": "#F1EDE6",
  "sidebar-accent-foreground": "#16161A",
  "sidebar-border": "#E4E0D8",
  "sidebar-ring": "#16161A",
} as const;

export type ColorToken = keyof typeof APP_COLORS;

/** El sitio solo redefine lo que cambia; las gráficas y el menú heredan los de la app. */
const SITE_COLORS = {
  background: "#0E0E10",
  foreground: "#F2EEE8",
  card: "#16161A",
  "card-foreground": "#F2EEE8",
  popover: "#16161A",
  "popover-foreground": "#F2EEE8",
  primary: "#C8102E",
  "primary-foreground": "#FFFFFF",
  secondary: "#24242A",
  "secondary-foreground": "#F2EEE8",
  muted: "#1C1C20",
  "muted-foreground": "#A8A39B",
  "subtle-foreground": "#8E8A83",
  accent: "#24242A",
  "accent-foreground": "#F2EEE8",
  border: "#2A2A2F",
  "border-strong": "#5A5650",
  input: "#6E6A64",
  ring: "#F2EEE8",
  overlay: "#0E0E10",
  brand: "#C8102E",
  "brand-foreground": "#FFFFFF",
  "brand-text": "#E25A6B",
  destructive: "#F2867A",
  "destructive-foreground": "#0E0E10",
  "destructive-soft": "#2A1513",
  success: "#6CCB8F",
  "success-foreground": "#0E0E10",
  "success-soft": "#12251A",
  warning: "#E9B45C",
  "warning-foreground": "#0E0E10",
  "warning-soft": "#2A2010",
  info: "#8DB4F2",
  "info-foreground": "#0E0E10",
  "info-soft": "#142033",
  violet: "#B9A0F0",
  "violet-foreground": "#0E0E10",
  "violet-soft": "#1F1830",
} as const satisfies Partial<Record<ColorToken, string>>;

export const COLOR_TOKENS: Record<ThemeScope, Partial<Record<ColorToken, string>>> = {
  app: APP_COLORS,
  site: SITE_COLORS,
};

/** Valor efectivo de un token en un ámbito (lo que el sitio no redefine lo hereda de la app). */
export function tokenHex(scope: ThemeScope, token: ColorToken): string {
  return COLOR_TOKENS[scope][token] ?? APP_COLORS[token];
}

/** Color para `<meta name="theme-color">`: el fondo de la app. */
export const APP_THEME_COLOR = APP_COLORS.background;

export interface ColorTokenInfo {
  token: ColorToken;
  uso: string;
}

export const COLOR_GROUPS: ReadonlyArray<{ titulo: string; tokens: ReadonlyArray<ColorTokenInfo> }> = [
  {
    titulo: "Superficies",
    tokens: [
      { token: "background", uso: "Fondo de la página" },
      { token: "card", uso: "Tarjetas, menú y campos" },
      { token: "muted", uso: "Seleccionado y zonas tenues" },
      { token: "secondary", uso: "Botón secundario" },
      { token: "border", uso: "Bordes y divisiones" },
      { token: "border-strong", uso: "Borde de botón contorno y zonas punteadas" },
      { token: "input", uso: "Borde de campos y casillas (3:1)" },
    ],
  },
  {
    titulo: "Texto",
    tokens: [
      { token: "foreground", uso: "Texto principal" },
      { token: "muted-foreground", uso: "Texto secundario" },
      { token: "subtle-foreground", uso: "Texto tenue: migas, etiquetas, notas" },
    ],
  },
  {
    titulo: "Acción y marca",
    tokens: [
      { token: "primary", uso: "Botón principal (grafito, nunca rojo)" },
      { token: "ring", uso: "Anillo de foco" },
      { token: "brand", uso: "Solo marca: wordmark, sección activa, etapas, avance" },
      { token: "brand-text", uso: "Texto de marca: la palabra «promo»" },
    ],
  },
  {
    titulo: "Estados",
    tokens: [
      { token: "destructive", uso: "Error y borrar (con ícono, texto y confirmación)" },
      { token: "success", uso: "Hecho, pagado, confirmado" },
      { token: "warning", uso: "En espera, por vencer" },
      { token: "info", uso: "Informativo, en proceso" },
      { token: "violet", uso: "Categoría: tarjeta y meses" },
    ],
  },
  {
    titulo: "Gráficas",
    tokens: [
      { token: "chart-1", uso: "Serie 1" },
      { token: "chart-2", uso: "Serie 2" },
      { token: "chart-3", uso: "Serie 3" },
      { token: "chart-4", uso: "Serie 4" },
      { token: "chart-5", uso: "Serie 5" },
    ],
  },
];

export interface ContrastPair {
  fg: ColorToken;
  bg: ColorToken;
  /** 4.5 para texto (AA), 3 para bordes de controles, foco y marcas gráficas (WCAG 1.4.11). */
  min: 4.5 | 3;
  scopes: ReadonlyArray<ThemeScope>;
}

const BOTH: ReadonlyArray<ThemeScope> = ["app", "site"];
const APP_ONLY: ReadonlyArray<ThemeScope> = ["app"];

const textOn = (fg: ColorToken, bgs: ColorToken[], scopes = BOTH): ContrastPair[] =>
  bgs.map((bg) => ({ fg, bg, min: 4.5, scopes }));
const markOn = (fg: ColorToken, bgs: ColorToken[], scopes = BOTH): ContrastPair[] =>
  bgs.map((bg) => ({ fg, bg, min: 3, scopes }));

const SURFACES: ColorToken[] = ["background", "card", "muted"];

export const CONTRAST_PAIRS: ReadonlyArray<ContrastPair> = [
  ...textOn("foreground", [...SURFACES, "secondary"]),
  ...textOn("muted-foreground", [...SURFACES, "secondary"]),
  ...textOn("subtle-foreground", SURFACES),
  ...textOn("primary-foreground", ["primary"]),
  ...textOn("secondary-foreground", ["secondary"]),
  ...textOn("accent-foreground", ["accent"]),
  ...textOn("brand-foreground", ["brand"]),
  ...textOn("brand-text", SURFACES),
  // Insignia «delivered»: texto de tarjeta sobre el gris secundario.
  ...textOn("card", ["muted-foreground"]),
  ...(["destructive", "success", "warning", "info", "violet"] as const).flatMap((s) => [
    ...textOn(`${s}-foreground`, [s]),
    ...textOn(s, ["background", "card", `${s}-soft`]),
  ]),
  ...textOn("sidebar-foreground", ["sidebar-background", "sidebar-accent"], APP_ONLY),
  ...textOn("sidebar-accent-foreground", ["sidebar-accent"], APP_ONLY),
  ...textOn("sidebar-primary-foreground", ["sidebar-primary"], APP_ONLY),
  ...markOn("input", ["background", "card"]),
  ...markOn("ring", ["background", "card"]),
  ...markOn("brand", ["background", "card"]),
  ...markOn("chart-1", ["card"], APP_ONLY),
  ...markOn("chart-2", ["card"], APP_ONLY),
  ...markOn("chart-3", ["card"], APP_ONLY),
  ...markOn("chart-4", ["card"], APP_ONLY),
  ...markOn("chart-5", ["card"], APP_ONLY),
];

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razón de contraste WCAG 2.x entre dos colores hex. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Convierte el triplete HSL de globals.css («40 25% 95.29%») a hex. */
export function hslTripletToHex(triplet: string): string {
  const [h, s, l] = triplet
    .trim()
    .split(/\s+/)
    .map((part) => parseFloat(part));
  const sat = s / 100;
  const lig = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return (
    "#" +
    [f(0), f(8), f(4)]
      .map((v) => Math.round(v * 255).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}
