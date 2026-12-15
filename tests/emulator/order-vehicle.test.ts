// «Editar vehículo» desde la orden contra el emulador de Firestore, con las reglas reales y el SDK web autenticado como
// el Superadministrador sembrado. Desde el Corte 7 la placa duplicada se rechaza: editar sin el id chocaba con el propio
// vehículo. Ver tests/emulator/support/env.ts para correrlo.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { emulatorTestsEnabled } from './support/env';

vi.mock('@/lib/firebaseClient', () => import('./support/client-db'));

const RUN = Date.now().toString(36).toUpperCase();
const PLATE = `C9V${RUN}`;

type OrderVehicleModule = typeof import('@/app/(app)/servicios/lib/order-vehicle');
type AdminDb = import('firebase-admin/firestore').Firestore;

describe.skipIf(!emulatorTestsEnabled)('vehículo desde la orden (emulador)', { timeout: 30_000 }, () => {
  let saveVehicleFromOrder: OrderVehicleModule['saveVehicleFromOrder'];
  let admin: AdminDb;
  const created: string[] = [];

  beforeAll(async () => {
    saveVehicleFromOrder = (await import('@/app/(app)/servicios/lib/order-vehicle')).saveVehicleFromOrder;
    admin = (await import('./support/admin-db')).getEmulatorAdminDb();
  });

  afterAll(async () => {
    if (!admin) return;
    const extra = await admin.collection('vehicles').where('licensePlate', '==', PLATE).get();
    await Promise.all([...created.map((id) => admin.doc(`vehicles/${id}`).delete()), ...extra.docs.map((d) => d.ref.delete())]);
  });

  const withPlate = async () => (await admin.collection('vehicles').where('licensePlate', '==', PLATE).get()).docs;

  it('editar con su id actualiza el mismo vehículo aunque conserve la placa; sin id, la placa repetida se rechaza', async () => {
    const id = `emu-c9-veh-${RUN}`;
    created.push(id);
    const base = { make: 'Nissan', model: 'Tsuru', year: 2010, licensePlate: PLATE, ownerName: 'Cliente Prueba' };
    await admin.doc(`vehicles/${id}`).set(base);

    const edited = await saveVehicleFromOrder({ ...base, ownerName: 'Cliente Editado', color: 'Rojo' }, id);
    expect(edited.created).toBe(false);
    expect(edited.vehicle.id).toBe(id);
    expect((await admin.doc(`vehicles/${id}`).get()).data()).toMatchObject({ ownerName: 'Cliente Editado', color: 'Rojo', licensePlate: PLATE });
    expect((await withPlate()).map((d) => d.id)).toEqual([id]);

    await expect(saveVehicleFromOrder({ ...base, ownerName: 'Otro' }, null)).rejects.toThrow('ya está registrada');
    expect((await withPlate()).map((d) => d.id)).toEqual([id]);
  });

  it('sin vehículo en edición da de alta uno nuevo con la placa normalizada', async () => {
    const plate = `${PLATE}N`;
    const result = await saveVehicleFromOrder({ make: 'Kia', model: 'Rio', year: 2020, licensePlate: plate.toLowerCase(), ownerName: 'Nuevo' });
    created.push(result.vehicle.id);
    expect(result.created).toBe(true);
    expect((await admin.doc(`vehicles/${result.vehicle.id}`).get()).get('licensePlate')).toBe(plate);
  });
});
