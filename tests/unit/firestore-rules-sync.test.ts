import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HR_KEYS, COMMISSION_RATE_MAX } from '@/lib/hr';
import { PUBLIC_MECHANICAL_FIELDS, PUBLIC_ORDER_FIELDS, PUBLIC_SYSTEM_FIELDS } from '@/lib/public-service';
import { RULES_ROLE_NAMES, STAFF_ROLES } from '@/lib/roles';
import { TECHNICIAN_FIELDS } from '@/lib/service-permissions';

// Las reglas repiten listas que viven en TypeScript; si una cambia sin la otra, la app escribe algo que las reglas
// niegan (o las reglas dejan pasar de más). Esta prueba ata cada lista a su fuente.
const root = process.cwd();
const firestoreRules = readFileSync(join(root, 'firestore.rules'), 'utf8');
const storageRules = readFileSync(join(root, 'storage.rules'), 'utf8');

const stringsIn = (text: string): string[] => [...text.matchAll(/'([^']*)'/g)].map((m) => m[1]);

function functionBody(rules: string, name: string): string {
  const start = rules.indexOf(`function ${name}(`);
  expect(start, `firestore.rules debe definir ${name}()`).toBeGreaterThanOrEqual(0);
  const open = rules.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < rules.length; i++) {
    if (rules[i] === '{') depth++;
    if (rules[i] === '}' && --depth === 0) return rules.slice(open + 1, i);
  }
  throw new Error(`${name}() sin cierre`);
}

const listOf = (rules: string, name: string): string[] => stringsIn(functionBody(rules, name));
const sorted = (xs: Iterable<string>): string[] => [...new Set(xs)].sort();

function matchBlock(rules: string, header: string): string {
  const start = rules.indexOf(header);
  expect(start, `falta el bloque ${header}`).toBeGreaterThanOrEqual(0);
  const open = rules.indexOf('{', start + header.length);
  let depth = 0;
  for (let i = open; i < rules.length; i++) {
    if (rules[i] === '{') depth++;
    if (rules[i] === '}' && --depth === 0) return rules.slice(open + 1, i);
  }
  throw new Error(`${header} sin cierre`);
}

describe('firestore.rules en sincronía con TypeScript', () => {
  it('la lista blanca de publicServices es exactamente la de src/lib/public-service.ts', () => {
    expect(sorted(listOf(firestoreRules, 'publicServiceFields'))).toEqual(
      sorted([...PUBLIC_ORDER_FIELDS, ...PUBLIC_MECHANICAL_FIELDS, ...PUBLIC_SYSTEM_FIELDS]),
    );
  });

  it('el Técnico solo toca campos de su lista blanca, nunca estado, dinero, anticipo, pintura, citas ni folio', () => {
    const fields = listOf(firestoreRules, 'technicianOrderFields');
    const allowed = new Set<string>([...TECHNICIAN_FIELDS, 'updatedAt', 'lastTechnicianUpdateByUid']);
    expect(fields.filter((f) => !allowed.has(f))).toEqual([]);
    for (const forbidden of [
      'status', 'folio', 'payments', 'serviceItems', 'totalCost', 'depositAmount', 'depositPaidAt', 'retainedDeposit',
      'paint', 'appointmentKind', 'appointmentDateTime', 'deliveryDateTime', 'promisedDeliveryDate', 'technicianId',
    ]) {
      expect(fields).not.toContain(forbidden);
    }
  });

  it('todo campo del CFDI que escribe el servidor en el ticket está protegido de los clientes', () => {
    const server = ['src/lib/server/invoicing.ts', 'src/lib/server/invoice-admin.ts']
      .map((p) => readFileSync(join(root, p), 'utf8'))
      .join('\n');
    const written = new Set(
      [...server.matchAll(/\b(invoice[A-Z][A-Za-z]*|invoicing[A-Z][A-Za-z]*|billingData|failedInvoiceIds|canceledInvoiceIds)\s*[:=]/g)]
        .map((m) => m[1]),
    );
    written.delete('invoiceUrl');
    expect(written.size).toBeGreaterThan(5);
    const protectedFields = new Set(listOf(firestoreRules, 'invoiceFields'));
    expect([...written].filter((f) => !protectedFields.has(f))).toEqual([]);
  });

  it('con CFDI vigente la orden tampoco cambia el anticipo ni el estado', () => {
    const locked = listOf(firestoreRules, 'invoicedOrderLockedFields');
    for (const f of ['status', 'payments', 'serviceItems', 'depositAmount', 'depositPaidAt', 'retainedDeposit']) {
      expect(locked).toContain(f);
    }
  });

  it('los roles de las reglas son los textos exactos de src/lib/roles.ts', () => {
    const superAdmin = stringsIn(functionBody(firestoreRules, 'isSuperAdmin'));
    const staff = stringsIn(functionBody(firestoreRules, 'isStaff'));
    const technician = stringsIn(functionBody(firestoreRules, 'isTechnician'));
    const byRole = (role: string) => Object.entries(RULES_ROLE_NAMES).filter(([, r]) => r === role).map(([t]) => t);

    expect(sorted(superAdmin)).toEqual(sorted(byRole('Superadministrador')));
    expect(sorted(staff)).toEqual(sorted([...STAFF_ROLES].flatMap(byRole)));
    expect(sorted(technician)).toEqual(sorted(byRole('Técnico')));
    expect(sorted([...superAdmin, ...staff, ...technician])).toEqual(sorted(Object.keys(RULES_ROLE_NAMES)));
  });

  it('storage.rules usa los mismos textos de rol', () => {
    expect(sorted(stringsIn(functionBody(storageRules, 'isAnyRole')))).toEqual(sorted(Object.keys(RULES_ROLE_NAMES)));
    expect(sorted(stringsIn(functionBody(storageRules, 'isStaff')))).toEqual(sorted([...STAFF_ROLES].flatMap(
      (role) => Object.entries(RULES_ROLE_NAMES).filter(([, r]) => r === role).map(([t]) => t),
    )));
    expect(stringsIn(functionBody(storageRules, 'isSuperAdmin'))).toEqual(['Superadministrador']);
  });

  it('el doc private/hr acepta exactamente HR_KEYS y el tope de comisión de src/lib/hr.ts', () => {
    const block = matchBlock(firestoreRules, 'match /private/{docId}');
    const hasOnly = block.match(/keys\(\)\.hasOnly\(\[([^\]]*)\]\)/);
    expect(hasOnly).not.toBeNull();
    expect(sorted(stringsIn(hasOnly![1]))).toEqual(sorted(HR_KEYS));
    expect(block).toContain(`commissionRate <= ${COMMISSION_RATE_MAX}`);
    expect(block).toContain("signedBy('updatedByUid')");
  });

  it('settings/billing y settings/whatsapp-agent siguen fuera del comodín (credenciales)', () => {
    const block = matchBlock(firestoreRules, 'match /settings/{id}');
    expect(block).toMatch(/!\(id in \['billing', 'whatsapp-agent'\]\)/);
  });

  it('SHARED-10: inventario, compras, cuentas por pagar y órdenes exigen autoría firmada', () => {
    expect(matchBlock(firestoreRules, 'match /inventoryMovements/{id}')).toContain("signedBy('userId')");
    const purchases = matchBlock(firestoreRules, 'match /purchases/{id}');
    expect(purchases).toContain("signedByMap('createdBy', 'userId')");
    expect(purchases).toContain("signedBy('voidedByUid')");
    expect(purchases).toContain("signedByMap('updatedBy', 'userId')");
    expect(matchBlock(firestoreRules, 'match /payableAccounts/{id}')).toContain("appendsOneOwnEntry('payments', 'userId')");
    expect(matchBlock(firestoreRules, 'match /inventoryItems/{id}')).toContain("signedByMap('archivedBy', 'userId')");
    const orders = matchBlock(firestoreRules, 'match /serviceRecords/{id}');
    expect(orders).toContain("signedBy('depositByUid')");
    expect(orders).toContain("signedBy('deliveredByUid')");
    expect(orders).toContain("signedByMap('intakeOverride', 'byUid')");
  });
});
