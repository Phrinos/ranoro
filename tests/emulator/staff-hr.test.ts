// Sueldo y comisión en users/{uid}/private/hr (D26, Corte 15) contra el emulador del carril, con las reglas reales:
// el guardado del Superadministrador (lote con el doc de usuario, que queda sin sueldo), quién lee el hr (Asesor sí,
// Técnico solo el suyo) y scripts/migrar-sueldos-hr.ts de punta a punta (simulacro, copia, idempotencia, --forzar,
// borrado de originales y reversa), limitado con --ids a los usuarios de esta prueba. Ver tests/emulator/support/env.ts.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { HR_KEYS, hrDocPath } from '@/lib/hr';
import { emulatorTestsEnabled, STAFF_UID } from './support/env';

vi.mock('@/lib/firebaseClient', () => import('./support/client-db'));

const RUN = `emu-c15hr-${Date.now()}`;
const ASESOR = `${RUN}-ase`;
const TECNICO = `${RUN}-tec`;
const OTRO = `${RUN}-otro`;
const NUEVO = `${RUN}-nuevo`;
const LEG1 = `${RUN}-leg1`;
const LEG2 = `${RUN}-leg2`;
const LEG3 = `${RUN}-leg3`;
const ALL = [ASESOR, TECNICO, OTRO, NUEVO, LEG1, LEG2, LEG3];
const SUPERADMIN = { id: STAFF_UID, name: 'Sara Superadmin (EMU)', role: 'Superadministrador' };

type AdminModule = typeof import('@/lib/services/admin.service');
type AdminDb = import('firebase-admin/firestore').Firestore;

describe.skipIf(!emulatorTestsEnabled)('sueldo y comisión en private/hr (emulador)', { timeout: 90_000 }, () => {
  let svc: AdminModule['adminService'];
  let admin: AdminDb;
  let informes: string;

  const userData = async (id: string) => (await admin.doc(`users/${id}`).get()).data() ?? {};
  const hrSnap = (id: string) => admin.doc(hrDocPath(id)).get();
  const baseUser = (role: string, extra: Record<string, unknown> = {}) => ({
    name: `Prueba ${role}`, email: `${role.toLowerCase()}@c15.test`, role, isArchived: false, functions: [], ...extra,
  });

  function script(...args: string[]): string {
    return execFileSync(process.execPath, ['scripts/migrar-sueldos-hr.ts', ...args], {
      cwd: process.cwd(),
      env: { ...process.env, RANORO_INFORMES_DIR: informes },
      encoding: 'utf8',
    });
  }
  const respaldoDe = (salida: string) => /Respaldo: (\S+)/.exec(salida)?.[1] ?? '';

  beforeAll(async () => {
    svc = (await import('@/lib/services/admin.service')).adminService;
    admin = (await import('./support/admin-db')).getEmulatorAdminDb();
    informes = mkdtempSync(join(tmpdir(), 'ranoro-c15-hr-'));
    await Promise.all([
      admin.doc(`users/${ASESOR}`).set(baseUser('Asesor')),
      admin.doc(`users/${TECNICO}`).set(baseUser('Técnico')),
      admin.doc(`users/${OTRO}`).set(baseUser('Técnico', { monthlySalary: 7000, commissionRate: 3 })),
      admin.doc(hrDocPath(TECNICO)).set({ monthlySalary: 6000, commissionRate: 2, updatedByUid: 'claudio', updatedByName: 'Cambios de Claudio' }),
      admin.doc(`users/${LEG1}`).set(baseUser('Técnico', { monthlySalary: 12000, commissionRate: 7.5 })),
      admin.doc(`users/${LEG2}`).set(baseUser('Técnico', { monthlySalary: '9000' })),
      admin.doc(hrDocPath(LEG2)).set({ monthlySalary: 1, commissionRate: null, updatedByUid: 'claudio', updatedByName: 'Cambios de Claudio' }),
      admin.doc(`users/${LEG3}`).set(baseUser('Técnico', { monthlySalary: 5000, commissionRate: 150 })),
    ]);
  });

  afterAll(async () => {
    if (admin) {
      for (const id of ALL) {
        await admin.doc(hrDocPath(id)).delete();
        await admin.doc(`users/${id}`).delete();
      }
      const logs = await admin.collection('auditLogs').where('entityId', 'in', ALL).get();
      await Promise.all(logs.docs.map((d) => d.ref.delete()));
    }
    if (informes) rmSync(informes, { recursive: true, force: true });
  });

  it('el Superadministrador edita: el hr queda en private/hr y el doc de usuario sin sueldo ni comisión', async () => {
    const saved = await svc.saveUser(
      { id: OTRO, name: 'Prueba Técnico', email: 'otro@c15.test', role: 'Técnico', functions: [], hr: { monthlySalary: 7500, commissionRate: 4 } },
      false,
      SUPERADMIN,
    );
    const user = await userData(OTRO);
    expect(user).not.toHaveProperty('monthlySalary');
    expect(user).not.toHaveProperty('commissionRate');
    expect(saved).not.toHaveProperty('monthlySalary');
    const hr = await hrSnap(OTRO);
    expect(Object.keys(hr.data() ?? {}).sort()).toEqual([...HR_KEYS].sort());
    expect(hr.data()).toMatchObject({ monthlySalary: 7500, commissionRate: 4, updatedByUid: STAFF_UID, updatedByName: SUPERADMIN.name });
  });

  it('un alta nueva crea el usuario y su hr en el mismo lote; vacío guarda null', async () => {
    await svc.saveUser(
      { id: NUEVO, name: 'Prueba Nuevo', email: 'nuevo@c15.test', role: 'Asesor', functions: [], hr: { monthlySalary: null, commissionRate: 10 } },
      true,
      SUPERADMIN,
    );
    const user = await userData(NUEVO);
    expect(user).toHaveProperty('createdAt');
    expect(user).not.toHaveProperty('monthlySalary');
    expect((await hrSnap(NUEVO)).data()).toMatchObject({ monthlySalary: null, commissionRate: 10 });
  });

  it('un hr fuera de rango no se escribe (ni el usuario)', async () => {
    const before = (await admin.doc(`users/${OTRO}`).get()).updateTime;
    await expect(
      svc.saveUser({ id: OTRO, name: 'Prueba Técnico', email: 'otro@c15.test', role: 'Técnico', hr: { monthlySalary: 7500, commissionRate: 150 } }, false, SUPERADMIN),
    ).rejects.toThrow(/0 a 100/);
    const after = (await admin.doc(`users/${OTRO}`).get()).updateTime;
    expect(after && before && after.isEqual(before)).toBe(true);
    expect((await hrSnap(OTRO)).get('commissionRate')).toBe(4);
  });

  it('las reglas: solo el Superadministrador escribe el hr y sin llaves de más', async () => {
    const { db: superDb } = await import('./support/client-db');
    const { clientDbAs } = await import('./support/client-db-as');
    const hr = { monthlySalary: 1, commissionRate: 1, updatedAt: serverTimestamp(), updatedByName: 'x' };
    await expect(setDoc(doc(superDb, hrDocPath(OTRO)), { ...hr, updatedByUid: STAFF_UID, role: 'Superadministrador' })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(superDb, hrDocPath(OTRO)), { ...hr, updatedByUid: 'otra-persona' })).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(setDoc(doc(clientDbAs(ASESOR).db, hrDocPath(OTRO)), { ...hr, updatedByUid: ASESOR })).rejects.toMatchObject({ code: 'permission-denied' });
    expect((await hrSnap(OTRO)).get('monthlySalary')).toBe(7500);
  });

  it('el Asesor lee el hr de otro; el Técnico lee el suyo y NO el de otro', async () => {
    const { clientDbAs } = await import('./support/client-db-as');
    const asesor = await getDoc(doc(clientDbAs(ASESOR).db, hrDocPath(OTRO)));
    expect(asesor.data()).toMatchObject({ monthlySalary: 7500, commissionRate: 4 });

    const tecDb = clientDbAs(TECNICO).db;
    expect((await getDoc(doc(tecDb, hrDocPath(TECNICO)))).data()).toMatchObject({ monthlySalary: 6000, commissionRate: 2 });
    await expect(getDoc(doc(tecDb, hrDocPath(OTRO)))).rejects.toMatchObject({ code: 'permission-denied' });
    // El doc de usuario que sí lee ya no trae sueldo.
    expect((await getDoc(doc(tecDb, 'users', OTRO))).data()).not.toHaveProperty('monthlySalary');
  });

  it('scripts/migrar-sueldos-hr.ts: simulacro, copia idempotente, --forzar, borrado de originales y reversa', async () => {
    const ids = ['--ids', `${LEG1},${LEG2},${LEG3}`];

    const simulacro = script(...ids);
    expect(simulacro).toMatch(/^SIMULACRO · copiar a private\/hr · emulador /);
    expect(simulacro).toMatch(/por copiar 1 · ya copiados \(campo viejo = hr\) 0 · hr distinto 1 · valor inválido 1/);
    expect(simulacro).toMatch(/Nada se escribió/);
    for (const id of [LEG1, LEG2, LEG3]) expect(simulacro).not.toContain(id);
    expect((await hrSnap(LEG1)).exists).toBe(false);

    const copia = script('--aplicar', ...ids);
    expect(copia).toMatch(/Escritos: 1 · saltados/);
    const hr1 = await hrSnap(LEG1);
    expect(hr1.data()).toMatchObject({ monthlySalary: 12000, commissionRate: 7.5, updatedByUid: 'claudio', updatedByName: 'Cambios de Claudio' });
    expect(Object.keys(hr1.data() ?? {}).sort()).toEqual([...HR_KEYS].sort());
    expect(await userData(LEG1)).toMatchObject({ monthlySalary: 12000, commissionRate: 7.5 });
    expect((await hrSnap(LEG2)).get('monthlySalary')).toBe(1);
    expect((await hrSnap(LEG3)).exists).toBe(false);

    const otraVez = script('--aplicar', ...ids);
    expect(otraVez).toMatch(/por copiar 0 · ya copiados \(campo viejo = hr\) 1/);
    expect(otraVez).toMatch(/Escritos: 0/);
    const sinCambio = (await hrSnap(LEG1)).updateTime;
    expect(sinCambio && hr1.updateTime && sinCambio.isEqual(hr1.updateTime)).toBe(true);

    const forzar = script('--aplicar', '--forzar', '--ids', LEG2);
    expect(forzar).toMatch(/valores guardados como texto que se copian como número: 1/);
    expect((await hrSnap(LEG2)).data()).toMatchObject({ monthlySalary: 9000, commissionRate: null });

    const simulaBorrado = script('--borrar-originales', ...ids);
    expect(simulaBorrado).toMatch(/^SIMULACRO · borrar originales/);
    expect(await userData(LEG1)).toHaveProperty('monthlySalary');

    const borrado = script('--borrar-originales', '--aplicar', ...ids);
    expect(borrado).toMatch(/Escritos: 2/);
    expect(await userData(LEG1)).not.toHaveProperty('monthlySalary');
    expect(await userData(LEG1)).not.toHaveProperty('commissionRate');
    expect(await userData(LEG2)).not.toHaveProperty('monthlySalary');
    expect(await userData(LEG3)).toMatchObject({ monthlySalary: 5000, commissionRate: 150 });
    expect((await hrSnap(LEG1)).get('monthlySalary')).toBe(12000);

    const reversa = script('--revertir', respaldoDe(borrado), '--aplicar');
    expect(reversa).toMatch(/revertidos 2/);
    expect(await userData(LEG1)).toMatchObject({ monthlySalary: 12000, commissionRate: 7.5 });
    expect(await userData(LEG2)).toMatchObject({ monthlySalary: '9000' });
    expect(await userData(LEG2)).not.toHaveProperty('commissionRate');

    const logs = await admin.collection('auditLogs').where('entityId', '==', LEG1).get();
    expect(logs.docs.map((d) => d.get('userId'))).toEqual(['claudio', 'claudio', 'claudio']);
  });
});
