import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { normalizePermissions } from '@/hooks/usePermissions';
import { ALL_PERMISSIONS, RETIRED_FLEET_PERMISSIONS } from '@/lib/permissions';
import { sanitizeCsvCell } from '@/lib/services/export.service';

describe('normalizePermissions', () => {
  it('mantiene IDs válidos, mapea IDs legacy y descarta desconocidos', () => {
    const result = normalizePermissions([
      'services:view',
      'inventory:manage',
      'finances:view_report',
      'permiso_inexistente',
    ]);

    expect(result.has('services:view')).toBe(true);
    expect(result.has('inventory:view')).toBe(true);
    expect(result.has('inventory:create')).toBe(true);
    expect(result.has('inventory:edit')).toBe(true);
    expect(result.has('inventory:delete')).toBe(true);
    expect(result.has('finances:view')).toBe(true);
    expect(result.has('permiso_inexistente')).toBe(false);
  });
});

describe('ids viejos de appRoles que ya no existen', () => {
  it('se descartan sin dar nada, y los que sí mapean siguen dando su permiso', () => {
    expect(normalizePermissions(['dashboard:view', 'reports:view', 'reports:export', 'reports:view_payroll', 'admin:view_audit', 'audits:view']).size).toBe(0);
    expect([...normalizePermissions(['services:view_history', 'workshop:manage'])].sort()).toEqual(['admin:settings', 'services:view']);
  });
});

describe('sanitizeCsvCell', () => {
  it('neutraliza inyección de fórmulas CSV y escapa comillas dobles', () => {
    expect(sanitizeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
    expect(sanitizeCsvCell('+1234')).toBe('"\'+1234"');
    expect(sanitizeCsvCell('Filtro "Premium"')).toBe('"Filtro ""Premium"""');
    expect(sanitizeCsvCell('Cambio de aceite')).toBe('"Cambio de aceite"');
  });
});

describe('permisos de la flotilla retirada (D15)', () => {
  const validIds = new Set(ALL_PERMISSIONS.map((p) => p.id));

  it('el catálogo ya no ofrece ningún permiso fleet:* ni rentals:*', () => {
    expect([...validIds].filter((id) => /^(fleet|rentals):/.test(id))).toEqual([]);
  });

  it('un rol guardado con ids de flotilla conserva el acceso a vehículos según D15', () => {
    expect([...normalizePermissions(['fleet:view'])]).toEqual(['vehicles:view']);
    expect([...normalizePermissions(['fleet:create'])]).toEqual(['vehicles:manage']);
    expect([...normalizePermissions(['fleet:edit'])]).toEqual(['vehicles:manage']);
    expect([...normalizePermissions(['fleet:delete'])]).toEqual(['vehicles:delete']);
    expect([...normalizePermissions(['fleet:manage'])].sort()).toEqual(['vehicles:manage', 'vehicles:view']);
    expect([...normalizePermissions(['fleet:manage_vehicles'])]).toEqual(['vehicles:manage']);
  });

  it('los permisos de renta y conductores no dan nada', () => {
    const resolved = normalizePermissions([
      'fleet:manage_drivers', 'fleet:manage_rentals', 'fleet:delete_rentals', 'rentals:view', 'rentals:manage',
      'drivers:create', 'drivers:archive',
    ]);
    expect(resolved.size).toBe(0);
  });

  it('todo destino del mapa existe en el catálogo', () => {
    for (const targets of Object.values(RETIRED_FLEET_PERMISSIONS)) {
      for (const id of targets) expect(validIds.has(id), id).toBe(true);
    }
  });
});

// Los permisos son cadenas: tsc no avisa si una pantalla pide un id que ya no existe (así se perdían Editar y Eliminar
// del detalle de vehículo al quitar fleet:*). Esta prueba lee el código y exige que cada id evaluado esté en el catálogo.
describe('ids de permiso usados en src/', () => {
  const MODULES = ['inventory', 'pos', 'services', 'agenda', 'vehicles', 'purchases', 'suppliers', 'finances', 'billing', 'admin', 'reports', 'fleet', 'rentals', 'drivers'];
  const PERMISSION_LITERAL = new RegExp(`['"\`]((?:${MODULES.join('|')}):[a-z_]+)['"\`]`, 'g');
  // Archivos que DEFINEN ids (catálogo y mapas de ids legacy), no los evalúan.
  const DEFINITION_FILES = new Set(['src/lib/permissions.ts', 'src/hooks/usePermissions.ts']);

  const sourceFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
    });

  it('cada id evaluado existe en ALL_PERMISSIONS', () => {
    const validIds = new Set(ALL_PERMISSIONS.map((p) => p.id));
    const unknown: string[] = [];
    for (const file of sourceFiles('src')) {
      if (DEFINITION_FILES.has(file.split(sep).join('/'))) continue;
      for (const match of readFileSync(file, 'utf8').matchAll(PERMISSION_LITERAL)) {
        if (!validIds.has(match[1])) unknown.push(`${file}: ${match[1]}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  it('cada id de ALL_PERMISSIONS se evalúa en algún archivo de src fuera del catálogo y de usePermissions (sin ids huérfanos)', () => {
    const stripComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    const used = new Set<string>();
    for (const file of sourceFiles('src')) {
      if (DEFINITION_FILES.has(file.split(sep).join('/'))) continue;
      for (const match of stripComments(readFileSync(file, 'utf8')).matchAll(PERMISSION_LITERAL)) used.add(match[1]);
    }
    const orphans = ALL_PERMISSIONS.map((p) => p.id).filter((id) => !used.has(id));
    expect(orphans).toEqual([]);
  });

  it('el detector de ids huérfanos ve un id que solo aparece en un comentario', () => {
    const stripComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    expect(stripComments("// 'agenda:view'\nconst a = 1; /* 'pos:view_sales' */")).not.toMatch(PERMISSION_LITERAL);
    expect(stripComments("has('agenda:view') // nota")).toMatch(PERMISSION_LITERAL);
  });

  it('vehículos se gatea con vehicles:* (detalle, lista y menú)', () => {
    const detail = readFileSync('src/app/(app)/vehiculos/[id]/page.tsx', 'utf8');
    expect(detail).toMatch(/['"]vehicles:manage['"]/);
    expect(detail).toMatch(/['"]vehicles:delete['"]/);
    const list = readFileSync('src/app/(app)/vehiculos/page.tsx', 'utf8');
    expect(list).toMatch(/<RequirePermission permission=\{VEHICLE_PAGE_PERMISSIONS\}>/);
    expect(list).toMatch(/vehicleAccess\(userPermissions, currentUser\?\.role\)/);
    const menu = readFileSync('src/lib/navigation.ts', 'utf8');
    expect(menu).toMatch(/href: '\/vehiculos',[^\n]*permissions: \['vehicles:view', 'vehicles:manage'\]/);
  });
});
