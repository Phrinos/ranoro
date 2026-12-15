import { beforeEach, describe, expect, it, vi } from 'vitest';

// Firestore en memoria: lo justo para getDoc/setDoc(merge)/deleteField sobre rutas «colección/id».
const docs = new Map<string, Record<string, unknown>>();
const DELETE = Symbol('deleteField');
let failReads = false;

vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, collection: string, id: string) => ({ path: `${collection}/${id}` }),
  deleteField: () => DELETE,
  getDoc: async (ref: { path: string }) => {
    if (failReads) throw new Error('unavailable');
    const data = docs.get(ref.path);
    return { exists: () => data !== undefined, data: () => (data ? { ...data } : undefined) };
  },
  setDoc: async (ref: { path: string }, payload: Record<string, unknown>, options?: { merge?: boolean }) => {
    const next: Record<string, unknown> = options?.merge ? { ...(docs.get(ref.path) ?? {}) } : {};
    for (const [key, value] of Object.entries(payload)) {
      if (value === DELETE) delete next[key];
      else next[key] = value;
    }
    docs.set(ref.path, next);
  },
}));
vi.mock('@/lib/firebaseClient', () => ({ db: {} }));
const logAudit = vi.fn(async (..._args: unknown[]) => {});
vi.mock('@/lib/services/admin.service', () => ({ logAudit: (...args: unknown[]) => logAudit(...args) }));

const client = await import('@/lib/workshop/client');
const { PROFILE_FIELDS, WORKSHOP_DEFAULTS } = await import('@/lib/workshop/config');
type Profile = import('@/lib/workshop/config').WorkshopProfile;

const MAIN = 'workshopConfig/main';
const CONTACT = 'settings/workshopContact';
const actor = { id: 'uid-super', name: 'Sara Superadmin' };
const legacyContact = { contactPersonName: 'Persona Sintética', contactPersonPhone: '6180000000', contactPersonRole: 'Jefe' };

function profileOf(overrides: Partial<Profile> = {}): Profile {
  const base = Object.fromEntries(PROFILE_FIELDS.map((key) => [key, WORKSHOP_DEFAULTS[key]])) as unknown as Profile;
  return { ...base, ...overrides };
}

describe('workshop/client', () => {
  beforeEach(async () => {
    docs.clear();
    failReads = false;
    logAudit.mockClear();
    await client.fetchWorkshopConfig().catch(() => undefined);
  });

  it('al guardar el perfil muda el contacto viejo a settings antes de borrarlo del documento público', async () => {
    docs.set(MAIN, { name: 'RANORO', ...legacyContact, updatedByUid: 'uid-viejo', updatedByName: 'Alguien' });
    await client.saveWorkshopProfile(profileOf(), WORKSHOP_DEFAULTS.features, actor);

    const main = docs.get(MAIN) ?? {};
    for (const key of Object.keys(legacyContact)) expect(main).not.toHaveProperty(key);
    // Quién guardó queda en auditLogs, no en el documento de lectura pública.
    expect(main).not.toHaveProperty('updatedByUid');
    expect(main).not.toHaveProperty('updatedByName');
    expect(docs.get(CONTACT)).toMatchObject({ ...legacyContact, updatedByUid: actor.id });
  });

  it('si settings ya tiene contacto, no lo pisa con el del documento público', async () => {
    docs.set(MAIN, { ...legacyContact });
    docs.set(CONTACT, { contactPersonName: 'Vigente', contactPersonPhone: null, contactPersonRole: null });
    await client.saveWorkshopProfile(profileOf(), WORKSHOP_DEFAULTS.features, actor);
    expect(docs.get(CONTACT)?.contactPersonName).toBe('Vigente');
    expect(docs.get(MAIN)).not.toHaveProperty('contactPersonName');
  });

  it('getWorkshopContact muestra el contacto viejo mientras settings no exista', async () => {
    docs.set(MAIN, { ...legacyContact });
    expect(await client.getWorkshopContact()).toEqual(legacyContact);
    docs.set(CONTACT, { contactPersonName: 'Vigente' });
    expect((await client.getWorkshopContact()).contactPersonName).toBe('Vigente');
  });

  it('la auditoría nombra los campos y flags que cambiaron, sin sus valores', async () => {
    docs.set(MAIN, { whatsapp: null });
    await client.fetchWorkshopConfig();
    await client.saveWorkshopProfile(profileOf({ whatsapp: '618 123 4567' }), { mecanica: false, facturacion: true }, actor);
    const description = String(logAudit.mock.calls.at(-1)?.[1]);
    expect(description).toContain('WhatsApp');
    expect(description).toContain('Facturación: apagada → encendida');
    expect(description).not.toContain('618');
  });

  it('fetchWorkshopConfig rechaza si falla; loadWorkshopConfig no, y conserva lo que había', async () => {
    docs.set(MAIN, { name: 'Taller Uno' });
    await client.fetchWorkshopConfig();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failReads = true;
    await expect(client.fetchWorkshopConfig()).rejects.toThrow('unavailable');
    expect((await client.loadWorkshopConfig({ force: true })).name).toBe('Taller Uno');
    expect(client.getWorkshopConfigState().status).toBe('ready');
  });

  it('guardar el formato del ticket no deja el uid en el documento público', async () => {
    docs.set(MAIN, { name: 'RANORO' });
    await client.fetchWorkshopConfig();
    const saved = await client.saveTicketLayout({ ...WORKSHOP_DEFAULTS, headerFontSize: 12 }, actor);
    expect(saved.headerFontSize).toBe(12);
    expect(docs.get(MAIN)?.headerFontSize).toBe(12);
    expect(docs.get(MAIN)).not.toHaveProperty('updatedByUid');
  });
});
