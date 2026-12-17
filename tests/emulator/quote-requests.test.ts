// «Cotiza con fotos» (Corte 11) contra los emuladores de Firestore y Storage del carril: el envío completo de la Server
// Action pública, la cuota por IP y global, las reglas (un anónimo y el Técnico no leen solicitudes ni fotos; el staff
// solo cambia el estado a mano) y la conversión en cotización con sus piezas y fotos. Ver tests/emulator/support/env.ts;
// además hace falta FIREBASE_STORAGE_EMULATOR_HOST (lo exporta `npm run emu` en el carril).
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { QUOTE_FORM_FIELDS } from '@/lib/quote-requests/shared';
import { emulatorTestsEnabled, EMULATOR_HOST, EMULATOR_PROJECT } from './support/env';

const STORAGE_HOST = process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? '';
const enabled = emulatorTestsEnabled && STORAGE_HOST !== '';

// La IP que «ve» la acción en cada envío (x-forwarded-for del balanceador: cliente, balanceador).
let forwardedFor = '203.0.113.10, 34.0.0.1';

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-forwarded-for': forwardedFor }),
}));
vi.mock('@/lib/firebaseAdmin', async () => {
  const { getEmulatorAdminDb } = await import('./support/admin-db');
  const { getApps } = await import('firebase-admin/app');
  const { getStorage } = await import('firebase-admin/storage');
  const { FieldValue } = await import('firebase-admin/firestore');
  return {
    getAdminDb: () => getEmulatorAdminDb(),
    getAdminBucket: () => {
      getEmulatorAdminDb();
      const app = getApps().find((a) => a.name === 'ranoro-emulator-admin')!;
      return getStorage(app).bucket(`${process.env.GCLOUD_PROJECT}.appspot.com`);
    },
    serverTimestamp: () => FieldValue.serverTimestamp(),
  };
});

const RUN = `emu-c11-${Date.now()}`;
const RUN_END = `${RUN}\uf8ff`;
const WEBP = (n: number) =>
  new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x20, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, n])], { type: 'image/webp' });

type ActionModule = typeof import('@/app/(site)/cotiza/actions');
type ServerModule = typeof import('@/lib/server/quote-requests');
type AdminDb = import('firebase-admin/firestore').Firestore;
type Loose = Record<string, unknown>;

function quoteForm(name: string, overrides: Record<string, string | string[] | Blob[]> = {}): FormData {
  const base: Record<string, string | string[] | Blob[]> = {
    name,
    phone: '6181234567',
    make: 'Nissan',
    model: 'Versa',
    year: '2018',
    color: 'Gris',
    panels: ['front_bumper', 'hood'],
    description: 'Golpe de prueba',
    consent: 'on',
    elapsedMs: '9000',
    [QUOTE_FORM_FIELDS.honeypot]: '',
    photos: [WEBP(1), WEBP(2)],
  };
  const fd = new FormData();
  for (const [k, v] of Object.entries({ ...base, ...overrides })) {
    for (const value of Array.isArray(v) ? v : [v]) {
      if (value instanceof Blob) fd.append(k, value, `${k}.webp`);
      else fd.append(k, value);
    }
  }
  return fd;
}

describe.skipIf(!enabled)('«Cotiza con fotos»: envío, cuota, reglas y conversión (emulador)', { timeout: 90_000 }, () => {
  let action: ActionModule;
  let server: ServerModule;
  let admin: AdminDb;
  let bucket: ReturnType<ReturnType<typeof import('firebase-admin/storage').getStorage>['bucket']>;
  const requestIds: string[] = [];
  const serviceIds: string[] = [];

  async function requestsNamed(name: string): Promise<Array<Loose & { id: string }>> {
    const snap = await admin.collection('quoteRequests').where('customerName', '==', name).get();
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  }

  beforeAll(async () => {
    action = await import('@/app/(site)/cotiza/actions');
    server = await import('@/lib/server/quote-requests');
    const { getAdminBucket, getAdminDb } = await import('@/lib/firebaseAdmin');
    admin = getAdminDb();
    bucket = getAdminBucket();
    // La cuota es del día: otra corrida de hoy no debe dejar a esta sin cupo.
    await admin.doc(server.QUOTE_QUOTA_DOC).delete();
  });

  afterAll(async () => {
    // También lo que dejó una prueba que falló antes de anotar sus ids: todo lo de esta corrida lleva el prefijo RUN y
    // `RUN_END` es el mayor texto con ese prefijo (escrito con escape: el carácter suelto no se ve y parece rango vacío).
    const leftovers = await admin.collection('quoteRequests').where('customerName', '>=', RUN).where('customerName', '<', RUN_END).get();
    for (const id of new Set([...requestIds, ...leftovers.docs.map((d) => d.id)])) {
      await admin.collection('quoteRequests').doc(id).delete();
      await bucket.deleteFiles({ prefix: `quote-requests/${id}/` }).catch(() => undefined);
    }
    for (const id of serviceIds) {
      const order = await admin.collection('serviceRecords').doc(id).get();
      const publicId = order.get('publicId');
      if (typeof publicId === 'string') await admin.collection('publicServices').doc(publicId).delete();
      await admin.collection('serviceRecords').doc(id).delete();
      await bucket.deleteFiles({ prefix: `service-photos/${id}/` }).catch(() => undefined);
    }
    await admin.doc(server.QUOTE_QUOTA_DOC).delete();
  });

  it('un envío completo crea la solicitud «nueva» y guarda sus fotos en Storage', async () => {
    forwardedFor = '203.0.113.10, 34.0.0.1';
    const name = `${RUN} completa`;
    const result = await action.submitQuoteRequest(quoteForm(name));
    expect(result).toEqual({ ok: true });

    const [doc] = await requestsNamed(name);
    expect(doc).toBeDefined();
    requestIds.push(doc.id);
    expect(doc).toMatchObject({
      status: 'nueva',
      source: 'site',
      customerPhone: '526181234567',
      vehicle: { make: 'Nissan', model: 'Versa', year: 2018, color: 'Gris' },
      panels: ['front_bumper', 'hood'],
      privacyNoticePath: '/legal/privacidad',
    });
    const photos = doc.photos as Array<{ path: string; contentType: string }>;
    expect(photos.map((p) => p.path)).toEqual([
      expect.stringMatching(new RegExp(`^quote-requests/${doc.id}/[0-9a-f]{8}-1\\.webp$`)),
      expect.stringMatching(new RegExp(`^quote-requests/${doc.id}/[0-9a-f]{8}-2\\.webp$`)),
    ]);
    for (const p of photos) {
      const [exists] = await bucket.file(p.path).exists();
      expect(exists).toBe(true);
    }
    // La cuota no guarda la IP, solo su hash con la sal del día.
    const quota = (await admin.doc(server.QUOTE_QUOTA_DOC).get()).data() ?? {};
    expect(JSON.stringify(quota)).not.toContain('203.0.113.10');
  });

  it('la trampa para bots y el envío instantáneo no guardan nada', async () => {
    forwardedFor = '203.0.113.11, 34.0.0.1';
    const trap = `${RUN} trampa`;
    expect(await action.submitQuoteRequest(quoteForm(trap, { [QUOTE_FORM_FIELDS.honeypot]: 'http://spam.example' }))).toEqual({ ok: true });
    expect(await action.submitQuoteRequest(quoteForm(trap, { elapsedMs: '300' }))).toEqual({ ok: true });
    expect(await requestsNamed(trap)).toHaveLength(0);
  });

  it('rechaza fotos que no son imagen y campos inválidos sin guardar', async () => {
    forwardedFor = '203.0.113.12, 34.0.0.1';
    const bad = `${RUN} invalida`;
    const notImage = await action.submitQuoteRequest(
      quoteForm(bad, { photos: [new Blob(['<svg onload=alert(1)>'], { type: 'image/webp' })] }),
    );
    expect(notImage).toMatchObject({ ok: false, fieldErrors: { photos: expect.stringMatching(/no se pudo leer/) } });
    const noPhotos = await action.submitQuoteRequest(quoteForm(bad, { photos: [] }));
    expect(noPhotos).toMatchObject({ ok: false, fieldErrors: { photos: expect.any(String) } });
    const noConsent = await action.submitQuoteRequest(quoteForm(bad, { consent: '' }));
    expect(noConsent).toMatchObject({ ok: false, fieldErrors: { consent: expect.any(String) } });
    expect(await requestsNamed(bad)).toHaveLength(0);
  });

  it('el límite por IP corta a partir del umbral y el global a partir del tope del día', async () => {
    const { QUOTE_LIMITS } = await import('@/lib/quote-requests/shared');
    forwardedFor = '6.6.6.6, 198.51.100.7, 34.0.0.1';
    const name = `${RUN} cuota`;
    for (let i = 0; i < QUOTE_LIMITS.perIpPerDay; i++) {
      expect(await action.submitQuoteRequest(quoteForm(name))).toEqual({ ok: true });
    }
    const blocked = await action.submitQuoteRequest(quoteForm(name));
    expect(blocked).toMatchObject({ ok: false, error: expect.stringMatching(/varias solicitudes desde tu conexión/) });
    // Cambiar lo que el cliente escribe al inicio de X-Forwarded-For no le da cupo nuevo.
    forwardedFor = '7.7.7.7, 198.51.100.7, 34.0.0.1';
    expect((await action.submitQuoteRequest(quoteForm(name))).ok).toBe(false);
    // Otra conexión sí pasa.
    forwardedFor = '198.51.100.8, 34.0.0.1';
    expect(await action.submitQuoteRequest(quoteForm(name))).toEqual({ ok: true });

    // Tope global: con el día lleno nadie más entra.
    const quotaRef = admin.doc(server.QUOTE_QUOTA_DOC);
    await quotaRef.update({ total: QUOTE_LIMITS.globalPerDay });
    forwardedFor = '198.51.100.9, 34.0.0.1';
    const full = await action.submitQuoteRequest(quoteForm(name));
    expect(full).toMatchObject({ ok: false, error: expect.stringMatching(/muchas solicitudes/) });
    await quotaRef.delete();

    const created = await requestsNamed(name);
    expect(created).toHaveLength(QUOTE_LIMITS.perIpPerDay + 1);
    requestIds.push(...created.map((d) => d.id));
  });

  describe('reglas de Firestore y Storage', () => {
    let requestId = '';
    let photoPath = '';

    beforeAll(async () => {
      const { FieldValue } = await import('firebase-admin/firestore');
      const ref = admin.collection('quoteRequests').doc();
      requestId = ref.id;
      requestIds.push(requestId);
      photoPath = `quote-requests/${requestId}/1.webp`;
      await bucket.file(photoPath).save(Buffer.from(await WEBP(9).arrayBuffer()), { contentType: 'image/webp', resumable: false });
      await ref.set({
        id: requestId,
        status: 'nueva',
        source: 'site',
        customerName: `${RUN} reglas`,
        customerPhone: '526181234567',
        customerEmail: null,
        vehicle: { make: 'Nissan', model: 'Versa', year: null, color: null },
        panels: ['hood'],
        otherPanel: null,
        description: null,
        photos: [{ path: photoPath, contentType: 'image/webp', size: 17 }],
        privacyConsentAt: new Date().toISOString(),
        privacyNoticePath: '/legal/privacidad',
        statusLog: [{ status: 'nueva', at: new Date().toISOString(), byUid: '', byName: 'Cliente (sitio)' }],
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    async function firestoreAs(uid: string | null) {
      const { initializeApp, getApps } = await import('firebase/app');
      const { connectFirestoreEmulator, initializeFirestore } = await import('firebase/firestore');
      const name = `c11-fs-${uid ?? 'anon'}`;
      const app = getApps().find((a) => a.name === name) ?? initializeApp({ projectId: EMULATOR_PROJECT, apiKey: 'demo-api-key' }, name);
      const db = initializeFirestore(app, {});
      const [host, port] = EMULATOR_HOST.split(':');
      connectFirestoreEmulator(db, host, Number(port), uid ? { mockUserToken: { sub: uid, user_id: uid } } : {});
      return db;
    }

    async function storageAs(uid: string | null) {
      const { initializeApp, getApps } = await import('firebase/app');
      const { connectStorageEmulator, getStorage } = await import('firebase/storage');
      const name = `c11-st-${uid ?? 'anon'}`;
      const app =
        getApps().find((a) => a.name === name) ??
        initializeApp({ projectId: EMULATOR_PROJECT, apiKey: 'demo-api-key', storageBucket: `${EMULATOR_PROJECT}.appspot.com` }, name);
      const storage = getStorage(app);
      const [host, port] = STORAGE_HOST.split(':');
      connectStorageEmulator(storage, host, Number(port), uid ? { mockUserToken: { sub: uid, user_id: uid } } : {});
      return storage;
    }

    const denied = async (p: Promise<unknown>) => {
      await expect(p).rejects.toMatchObject({ code: expect.stringMatching(/permission-denied|unauthorized/) });
    };

    it('un anónimo y el Técnico no leen solicitudes; el Asesor sí', async () => {
      const { collection, doc, getDoc, getDocs, query, where } = await import('firebase/firestore');
      for (const uid of [null, 'emu-tecnico']) {
        const db = await firestoreAs(uid);
        await denied(getDoc(doc(db, 'quoteRequests', requestId)));
        await denied(getDocs(query(collection(db, 'quoteRequests'), where('status', '==', 'nueva'))));
      }
      const asesor = await firestoreAs('emu-asesor');
      expect((await getDoc(doc(asesor, 'quoteRequests', requestId))).exists()).toBe(true);
    });

    it('nadie crea ni borra desde el cliente; el staff solo cambia el estado a mano con su entrada en la bitácora', async () => {
      const { arrayUnion, deleteDoc, doc, setDoc, updateDoc } = await import('firebase/firestore');
      const anon = await firestoreAs(null);
      await denied(setDoc(doc(anon, 'quoteRequests', `${RUN}-anon`), { status: 'nueva', customerName: 'x' }));
      const db = await firestoreAs('emu-asesor');
      const ref = doc(db, 'quoteRequests', requestId);
      await denied(setDoc(doc(db, 'quoteRequests', `${RUN}-staff`), { status: 'nueva', customerName: 'x' }));
      await denied(deleteDoc(ref));

      const entry = (status: string) => ({ status, at: new Date().toISOString(), byUid: 'emu-asesor', byName: 'Alberto' });
      // «convertida» solo la pone el servidor.
      await denied(updateDoc(ref, { status: 'convertida', statusLog: arrayUnion(entry('convertida')), updatedByUid: 'emu-asesor', updatedByName: 'A' }));
      // Sin su entrada en la bitácora, o firmando como otro, no.
      await denied(updateDoc(ref, { status: 'contactada', updatedByUid: 'emu-asesor', updatedByName: 'A' }));
      await denied(updateDoc(ref, { status: 'contactada', statusLog: arrayUnion(entry('contactada')), updatedByUid: 'emu-superadmin', updatedByName: 'A' }));
      // La bitácora solo crece por el final, con una entrada propia y del estado nuevo.
      const seeded = (await admin.collection('quoteRequests').doc(requestId).get()).get('statusLog') as Array<Record<string, unknown>>;
      await denied(
        updateDoc(ref, {
          status: 'contactada',
          statusLog: [{ ...seeded[0], byName: 'Reescrita' }, entry('contactada')],
          updatedByUid: 'emu-asesor',
          updatedByName: 'A',
        }),
      );
      await denied(updateDoc(ref, { status: 'contactada', statusLog: arrayUnion({ ...entry('contactada'), byUid: 'emu-superadmin' }), updatedByUid: 'emu-asesor', updatedByName: 'A' }));
      await denied(updateDoc(ref, { status: 'contactada', statusLog: arrayUnion(entry('descartada')), updatedByUid: 'emu-asesor', updatedByName: 'A' }));
      // Los datos del cliente no se tocan.
      await denied(updateDoc(ref, { customerName: 'Otro', statusLog: arrayUnion(entry('nueva')), updatedByUid: 'emu-asesor', updatedByName: 'A' }));

      await updateDoc(ref, { status: 'contactada', statusLog: arrayUnion(entry('contactada')), updatedByUid: 'emu-asesor', updatedByName: 'A' });
      expect((await admin.collection('quoteRequests').doc(requestId).get()).get('status')).toBe('contactada');

      const tecnico = await firestoreAs('emu-tecnico');
      await denied(
        updateDoc(doc(tecnico, 'quoteRequests', requestId), {
          status: 'nueva',
          statusLog: arrayUnion({ ...entry('nueva'), byUid: 'emu-tecnico' }),
          updatedByUid: 'emu-tecnico',
          updatedByName: 'T',
        }),
      );
    });

    it('un anónimo y el Técnico no leen las fotos; el Asesor sí; nadie sube desde el cliente', async () => {
      const { getBytes, ref, uploadBytes } = await import('firebase/storage');
      for (const uid of [null, 'emu-tecnico']) {
        await denied(getBytes(ref(await storageAs(uid), photoPath)));
      }
      const asesor = await storageAs('emu-asesor');
      expect((await getBytes(ref(asesor, photoPath))).byteLength).toBeGreaterThan(0);
      await denied(uploadBytes(ref(asesor, `quote-requests/${requestId}/9.webp`), new Uint8Array([1, 2, 3]), { contentType: 'image/webp' }));
      await denied(uploadBytes(ref(await storageAs(null), `quote-requests/${requestId}/9.webp`), new Uint8Array([1, 2, 3]), { contentType: 'image/webp' }));
    });
  });

  it('convertir crea la orden de carrocería con sus piezas, fotos, folio y copia pública; dos veces da la misma orden', async () => {
    forwardedFor = '198.51.100.20, 34.0.0.1';
    const name = `${RUN} conversion`;
    expect(
      await action.submitQuoteRequest(
        quoteForm(name, { panels: ['front_bumper', 'other'], otherPanel: 'Moldura del faro', photos: [WEBP(1), WEBP(2), WEBP(3)] }),
      ),
    ).toEqual({ ok: true });
    const [request] = await requestsNamed(name);
    requestIds.push(request.id);

    const actor = { uid: 'emu-asesor', name: 'Alberto Asesor (EMU)' };
    const assignments = ['front_bumper', 'other', null];
    const [a, b] = await Promise.allSettled([
      server.convertQuoteRequest(admin, bucket, actor, { requestId: request.id, assignments }),
      server.convertQuoteRequest(admin, bucket, actor, { requestId: request.id, assignments }),
    ]);
    const done = [a, b].filter((r) => r.status === 'fulfilled').map((r) => (r as PromiseFulfilledResult<{ serviceId: string }>).value);
    expect(done.length).toBeGreaterThanOrEqual(1);
    const serviceId = done[0].serviceId;
    serviceIds.push(serviceId);
    // El doble clic no crea dos órdenes.
    const orders = await admin.collection('serviceRecords').where('quoteRequestId', '==', request.id).get();
    expect(orders.size).toBe(1);

    const order = (await admin.collection('serviceRecords').doc(serviceId).get()).data() as Loose;
    expect(order).toMatchObject({
      status: 'Cotizacion',
      serviceLine: 'bodywork',
      vehicleId: '',
      customerName: name,
      customerPhone: '6181234567',
      totalCost: 4000,
      quoteRequestId: request.id,
      serviceAdvisorId: 'emu-asesor',
    });
    expect(String(order.folio)).toMatch(/^RNR/);
    expect(order.folioPending).toBeUndefined();
    const items = order.serviceItems as Loose[];
    expect(items.map((i) => [i.panel, i.itemName, i.sellingPrice, i.promoApplied])).toEqual([
      ['front_bumper', 'Defensa delantera', 2000, true],
      ['other', 'Moldura del faro', 2000, true],
    ]);
    const reports = order.photoReports as Array<{ category: string; panel: string | null; photos: string[] }>;
    expect(reports.map((r) => [r.category, r.panel, r.photos.length])).toEqual([
      ['before', 'front_bumper', 1],
      ['before', 'other', 1],
      ['reception', null, 1],
    ]);
    // Las fotos copiadas a la orden se abren con su URL (token propio), con el prefijo del emulador que acepta la copia
    // pública en modo emulador (el de producción lo cubre tests/unit/quote-requests.test.ts).
    for (const url of reports.flatMap((r) => r.photos)) {
      expect(url.startsWith(`http://${STORAGE_HOST}/v0/b/${EMULATOR_PROJECT}.appspot.com/o/service-photos%2F${serviceId}%2F`)).toBe(true);
      const res = await fetch(url);
      expect(res.status).toBe(200);
    }

    const copy = (await admin.collection('publicServices').doc(String(order.publicId)).get()).data() as Loose;
    expect(copy).toMatchObject({ serviceId, folio: order.folio, isPublic: true, customerName: name });
    for (const key of ['customerPhone', 'notes', 'quoteRequestId']) expect(copy).not.toHaveProperty(key);

    const after = (await admin.collection('quoteRequests').doc(request.id).get()).data() as Loose;
    expect(after).toMatchObject({ status: 'convertida', serviceId, convertedByUid: 'emu-asesor' });
    expect(after.conversion).toBeUndefined();
    expect((after.statusLog as Loose[]).at(-1)).toMatchObject({ status: 'convertida', byUid: 'emu-asesor' });
    // La solicitud conserva sus fotos originales.
    const [stillThere] = await bucket.file((request.photos as Array<{ path: string }>)[0].path).exists();
    expect(stillThere).toBe(true);

    const again = await server.convertQuoteRequest(admin, bucket, actor, { requestId: request.id, assignments });
    expect(again).toMatchObject({ serviceId, alreadyConverted: true, folio: order.folio });
    const audit = await admin.collection('auditLogs').where('entityId', '==', serviceId).get();
    expect(audit.size).toBe(1);
  });

  it('si la conversión falla a medias, borra sus copias y el reintento usa la misma orden', async () => {
    forwardedFor = '198.51.100.21, 34.0.0.1';
    const name = `${RUN} reintento`;
    expect(await action.submitQuoteRequest(quoteForm(name))).toEqual({ ok: true });
    const [request] = await requestsNamed(name);
    requestIds.push(request.id);
    const actor = { uid: 'emu-asesor', name: 'Alberto Asesor (EMU)' };

    // Storage falla al copiar la segunda foto.
    let saves = 0;
    const flaky = {
      name: bucket.name,
      file(path: string) {
        const real = bucket.file(path);
        if (!path.startsWith('service-photos/')) return real;
        return {
          save: async (...args: unknown[]) => {
            saves += 1;
            if (saves === 2) throw new Error('falla simulada de Storage');
            return (real.save as (...a: unknown[]) => Promise<void>).apply(real, args);
          },
          delete: (...args: unknown[]) => (real.delete as (...a: unknown[]) => Promise<unknown>).apply(real, args),
        };
      },
    } as unknown as typeof bucket;
    await expect(server.convertQuoteRequest(admin, flaky, actor, { requestId: request.id, assignments: [] })).rejects.toThrow(
      'falla simulada',
    );

    const after = (await admin.collection('quoteRequests').doc(request.id).get()).data() as Loose;
    const conversion = after.conversion as Loose;
    expect(after.status).toBe('nueva');
    expect(typeof conversion.serviceId).toBe('string');
    expect(conversion.claimedAt).toBeUndefined();
    const [left] = await bucket.getFiles({ prefix: `service-photos/${conversion.serviceId}/` });
    expect(left).toHaveLength(0);

    const retry = await server.convertQuoteRequest(admin, bucket, actor, { requestId: request.id, assignments: [] });
    serviceIds.push(retry.serviceId);
    expect(retry).toMatchObject({ serviceId: conversion.serviceId, alreadyConverted: false });
    const [files] = await bucket.getFiles({ prefix: `service-photos/${retry.serviceId}/` });
    expect(files).toHaveLength(2);
  });

  it('si el guardado falla, la cuota se devuelve: el cliente no pierde intentos por un error nuestro', async () => {
    const { QUOTE_LIMITS } = await import('@/lib/quote-requests/shared');
    const quotaRef = admin.doc(server.QUOTE_QUOTA_DOC);
    await quotaRef.delete();
    const now = new Date();
    const ip = '198.51.100.30';
    for (let i = 0; i < QUOTE_LIMITS.perIpPerDay; i++) expect(await server.reserveQuoteQuota(admin, ip, now)).toBe('ok');
    expect(await server.reserveQuoteQuota(admin, ip, now)).toBe('ip');
    await server.releaseQuoteQuota(admin, ip, now);
    expect(await server.reserveQuoteQuota(admin, ip, now)).toBe('ok');
    expect((await quotaRef.get()).get('total')).toBe(QUOTE_LIMITS.perIpPerDay);
    await quotaRef.delete();
  });
});
