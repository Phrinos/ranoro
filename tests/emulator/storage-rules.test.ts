// storage.rules (Corte 15) contra los emuladores de Storage y Firestore del carril con @firebase/rules-unit-testing: ruta,
// tipo y tamaño de cada subida, quién lista y quién borra. Las reglas leen el rol de Firestore (firestore.get), así que
// los usuarios se siembran ahí. Además de lo de tests/emulator/support/env.ts hace falta FIREBASE_STORAGE_EMULATOR_HOST.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, beforeAll, afterAll } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import type firebase from 'firebase/compat/app';
import { EMULATOR_HOST, EMULATOR_PROJECT, emulatorTestsEnabled } from './support/env';

type Storage = firebase.storage.Storage;

const STORAGE_HOST = process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? '';
const enabled = emulatorTestsEnabled && STORAGE_HOST !== '';
const BUCKET = `gs://${EMULATOR_PROJECT}.appspot.com`;

const RUN = `r15s-${Date.now()}`;
const UID = {
  super: `${RUN}-super`,
  asesor: `${RUN}-asesor`,
  tecnico: `${RUN}-tecnico`,
  archivado: `${RUN}-archivado`,
  cajero: `${RUN}-cajero`,
};
const ORDER = `${RUN}-orden`;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]);
const MB = 1024 * 1024;

describe.skipIf(!enabled)('storage.rules por rol (emulador, Corte 15)', { timeout: 120_000 }, () => {
  let env: RulesTestEnvironment;
  const as = (uid: string): Storage => env.authenticatedContext(uid).storage(BUCKET);
  const anon = (): Storage => env.unauthenticatedContext().storage(BUCKET);
  const put = (s: Storage, p: string, contentType: string, bytes: Uint8Array = JPEG) =>
    s.ref(p).put(bytes, { contentType }).then((snap) => snap);

  beforeAll(async () => {
    const [fsHost, fsPort] = EMULATOR_HOST.split(':');
    const [stHost, stPort] = STORAGE_HOST.split(':');
    env = await initializeTestEnvironment({
      projectId: EMULATOR_PROJECT,
      firestore: { host: fsHost, port: Number(fsPort), rules: readFileSync(path.resolve('firestore.rules'), 'utf8') },
      storage: { host: stHost, port: Number(stPort), rules: readFileSync(path.resolve('storage.rules'), 'utf8') },
    });
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await Promise.all([
        db.doc(`users/${UID.super}`).set({ name: 'Storage Super', role: 'Superadministrador' }),
        db.doc(`users/${UID.asesor}`).set({ name: 'Storage Asesor', role: 'Asesor' }),
        db.doc(`users/${UID.tecnico}`).set({ name: 'Storage Técnico', role: 'Tecnico' }),
        db.doc(`users/${UID.archivado}`).set({ name: 'Storage Archivado', role: 'Técnico', isArchived: true }),
        db.doc(`users/${UID.cajero}`).set({ name: 'Storage Cajero', role: 'Cajero' }),
      ]);
      const st = ctx.storage(BUCKET);
      await st.ref(`service-photos/${ORDER}/semilla.jpg`).put(JPEG, { contentType: 'image/jpeg' });
      await st.ref(`quote-requests/${RUN}/1.webp`).put(JPEG, { contentType: 'image/webp' });
    });
  });

  afterAll(async () => {
    await env?.cleanup();
  });

  it('el personal sube fotos jpeg, png o webp de menos de 10 MB a la carpeta de la orden', async () => {
    await assertSucceeds(put(as(UID.tecnico), `service-photos/${ORDER}/1734300000_frente.jpg`, 'image/jpeg'));
    await assertSucceeds(put(as(UID.asesor), `service-photos/${ORDER}/1734300001_lado.png`, 'image/png'));
    await assertSucceeds(put(as(UID.super), `service-photos/${ORDER}/1734300002_atras.webp`, 'image/webp'));
  });

  it('nada de SVG, HTML, otros tipos, archivos vacíos ni de 10 MB o más', async () => {
    const db = as(UID.tecnico);
    await assertFails(put(db, `service-photos/${ORDER}/x.svg`, 'image/svg+xml'));
    await assertFails(put(db, `service-photos/${ORDER}/x.html`, 'text/html'));
    await assertFails(put(db, `service-photos/${ORDER}/x.pdf`, 'application/pdf'));
    await assertFails(put(db, `service-photos/${ORDER}/vacia.jpg`, 'image/jpeg', new Uint8Array()));
    await assertFails(put(db, `service-photos/${ORDER}/grande.jpg`, 'image/jpeg', new Uint8Array(10 * MB)));
  });

  it('nombres raros y rutas fuera de la carpeta de una orden se rechazan', async () => {
    const db = as(UID.tecnico);
    await assertFails(put(db, `service-photos/${ORDER}/.oculta.jpg`, 'image/jpeg'));
    await assertFails(put(db, `service-photos/${ORDER}/con espacio.jpg`, 'image/jpeg'));
    await assertFails(put(db, `service-photos/${ORDER}/sub/dir.jpg`, 'image/jpeg'));
    await assertFails(put(db, `service-photos/suelta.jpg`, 'image/jpeg'));
    await assertFails(put(db, `otra-carpeta/${ORDER}/x.jpg`, 'image/jpeg'));
  });

  it('una foto no se reemplaza y solo el Superadministrador la borra', async () => {
    await assertFails(put(as(UID.asesor), `service-photos/${ORDER}/semilla.jpg`, 'image/jpeg'));
    await assertFails(as(UID.tecnico).ref(`service-photos/${ORDER}/semilla.jpg`).delete());
    await assertFails(as(UID.asesor).ref(`service-photos/${ORDER}/semilla.jpg`).delete());
    await assertSucceeds(as(UID.super).ref(`service-photos/${ORDER}/1734300002_atras.webp`).delete());
  });

  it('archivados, roles fuera de la lista y anónimos no suben', async () => {
    await assertFails(put(as(UID.archivado), `service-photos/${ORDER}/a.jpg`, 'image/jpeg'));
    await assertFails(put(as(UID.cajero), `service-photos/${ORDER}/c.jpg`, 'image/jpeg'));
    await assertFails(put(anon(), `service-photos/${ORDER}/n.jpg`, 'image/jpeg'));
  });

  it('quien tiene la ruta baja la foto; listar una carpeta es solo del personal', async () => {
    await assertSucceeds(anon().ref(`service-photos/${ORDER}/semilla.jpg`).getMetadata());
    await assertFails(anon().ref(`service-photos/${ORDER}`).listAll());
    await assertFails(as(UID.cajero).ref(`service-photos/${ORDER}`).listAll());
    await assertSucceeds(as(UID.tecnico).ref(`service-photos/${ORDER}`).listAll());
  });

  it('logos del taller: públicos para leer, solo el Superadministrador sube', async () => {
    await assertFails(put(as(UID.asesor), `workshop-logos/logo-${RUN}.png`, 'image/png'));
    await assertFails(put(as(UID.super), `workshop-logos/logo-${RUN}.svg`, 'image/svg+xml'));
    await assertSucceeds(put(as(UID.super), `workshop-logos/logo-${RUN}.png`, 'image/png'));
    await assertSucceeds(anon().ref(`workshop-logos/logo-${RUN}.png`).getMetadata());
    await assertFails(anon().ref('workshop-logos').listAll());
  });

  it('fotos de «Cotiza con fotos»: solo el staff las ve y nadie sube desde el cliente', async () => {
    await assertSucceeds(as(UID.asesor).ref(`quote-requests/${RUN}/1.webp`).getMetadata());
    await assertFails(as(UID.tecnico).ref(`quote-requests/${RUN}/1.webp`).getMetadata());
    await assertFails(anon().ref(`quote-requests/${RUN}/1.webp`).getMetadata());
    await assertFails(put(as(UID.super), `quote-requests/${RUN}/2.webp`, 'image/webp'));
  });
});
