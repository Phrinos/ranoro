import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COLOR_TOKENS,
  CONTRAST_PAIRS,
  contrastRatio,
  hslTripletToHex,
  tokenHex,
  type ColorToken,
  type ThemeScope,
} from '@/lib/design/tokens';

const ROOT = path.resolve(import.meta.dirname, '../..');
const css = readFileSync(path.join(ROOT, 'src/app/globals.css'), 'utf8');

/** Variables de color de un bloque de globals.css: { nombre: { triplet, hexComment } }. */
function scopeVars(selectorStart: string): Map<string, { triplet: string; hex: string }> {
  const start = css.indexOf(selectorStart);
  expect(start, `no encuentro ${selectorStart} en globals.css`).toBeGreaterThanOrEqual(0);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  const body = css.slice(open + 1, close);
  const vars = new Map<string, { triplet: string; hex: string }>();
  for (const match of body.matchAll(/--([a-z0-9-]+):\s*([0-9.]+ [0-9.]+% [0-9.]+%);\s*\/\*\s*(#[0-9A-F]{6})\s*\*\//g)) {
    vars.set(match[1], { triplet: match[2], hex: match[3] });
  }
  return vars;
}

const CSS_SCOPES: Record<ThemeScope, Map<string, { triplet: string; hex: string }>> = {
  app: scopeVars(':root,\n  .theme-app {'),
  site: scopeVars('.theme-site {'),
};

describe('tokens de color: globals.css y tokens.ts dicen lo mismo', () => {
  for (const scope of ['app', 'site'] as const) {
    it(`${scope}: cada triplete HSL corresponde a su hex comentado`, () => {
      for (const [name, { triplet, hex }] of CSS_SCOPES[scope]) {
        expect(hslTripletToHex(triplet), `--${name}`).toBe(hex);
      }
    });

    it(`${scope}: cada token del catálogo existe en CSS con el mismo valor, y viceversa`, () => {
      const cssVars = CSS_SCOPES[scope];
      const catalog = COLOR_TOKENS[scope];
      for (const [token, hex] of Object.entries(catalog)) {
        expect(cssVars.get(token)?.hex, `--${token} en ${scope}`).toBe(hex);
      }
      for (const name of cssVars.keys()) {
        if (name === 'shadow-color') continue;
        expect(Object.keys(catalog), `--${name} de globals.css no está en tokens.ts (${scope})`).toContain(name);
      }
    });
  }
});

describe('contraste AA (WCAG 2.x)', () => {
  it('la fórmula da los valores de referencia', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
    expect(contrastRatio('#6B665F', '#F1EDE6')).toBeCloseTo(4.88, 2);
  });

  for (const pair of CONTRAST_PAIRS) {
    for (const scope of pair.scopes) {
      it(`${scope}: ${pair.fg} sobre ${pair.bg} ≥ ${pair.min}:1`, () => {
        const ratio = contrastRatio(tokenHex(scope, pair.fg), tokenHex(scope, pair.bg));
        expect(ratio).toBeGreaterThanOrEqual(pair.min);
      });
    }
  }
});

describe('reglas de marca y superficies de la app', () => {
  const app = (token: ColorToken) => tokenHex('app', token);

  it('el botón principal de la app usa el rojo Ranoro oficial con texto blanco', () => {
    expect(app('primary')).toBe('#D12027');
    expect(app('primary-foreground')).toBe('#FFFFFF');
    expect(app('primary')).toBe(app('brand'));
  });

  it('error y borrar tienen su propio rojo carmesí oscuro, distinto del de marca y acción', () => {
    expect(app('destructive')).not.toBe(app('brand'));
    expect(app('destructive')).not.toBe(app('primary'));
    expect(tokenHex('site', 'destructive')).not.toBe(tokenHex('site', 'brand'));
  });

  it('la app no tiene fondos oscuros: superficies neutras y menú claros', () => {
    expect(app('background')).toBe('#F5F5F5');
    for (const token of ['background', 'card', 'popover', 'muted', 'accent', 'secondary', 'sidebar-background', 'sidebar-accent'] as const) {
      expect(contrastRatio(app(token), '#000000'), token).toBeGreaterThan(15);
    }
  });

  it('los assets del emblema oficial de Ranoro existen en public/', () => {
    for (const asset of ['public/ranoro-logo.png', 'public/ranoro-logo-negro.png', 'public/brand/ranoro-logo.png']) {
      expect(existsSync(path.join(ROOT, asset)), asset).toBe(true);
    }
  });
});

const COLOR_LITERAL =
  /#[0-9a-fA-F]{3,8}\b|rgba?\(|\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|decoration|shadow|divide|placeholder|caret|accent)-(?:white|black|(?:red|green|blue|gray|zinc|neutral|slate|stone|orange|amber|yellow|lime|emerald|teal|cyan|sky|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/;

function filesUnder(dir: string): string[] {
  if (statSync(dir).isFile()) return [dir];
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    return statSync(full).isDirectory() ? filesUnder(full) : /\.(tsx?|css)$/.test(entry) ? [full] : [];
  });
}

describe('sin colores sueltos en el sistema de diseño ni en el sitio', () => {
  const dirs = [
    'src/components/ui',
    'src/components/brand',
    'src/app/(app)/sistema-de-diseno',
    'src/app/(site)',
    'src/app/login',
    'src/app/acceso-denegado',
    'src/app/not-found.tsx',
    'src/app/opengraph-image.tsx',
  ];
  for (const dir of dirs) {
    it(`${dir} solo usa tokens`, () => {
      const offenders = filesUnder(path.join(ROOT, dir)).flatMap((file) =>
        readFileSync(file, 'utf8')
          .split('\n')
          .map((line, index) => ({ line, index }))
          .filter(({ line }) => COLOR_LITERAL.test(line))
          .map(({ line, index }) => `${path.relative(ROOT, file)}:${index + 1}: ${line.trim()}`)
      );
      expect(offenders).toEqual([]);
    });
  }
});

describe('globals.css sin restos (SHARED-26, SHARED-27)', () => {
  it('no hay modo oscuro ni animaciones de accordion', () => {
    expect(css).not.toMatch(/@custom-variant\s+dark/);
    expect(css).not.toMatch(/\.dark\b/);
    expect(css).not.toMatch(/accordion/);
  });

  it('las reglas de impresión viven en un solo bloque @media print', () => {
    expect(css).not.toMatch(/@utility\s+(printable-content|no-print)/);
    expect(css.match(/@media print/g)).toHaveLength(1);
  });
});
