// Sanea usuarios y roles antes del ship del Corte 13 (plan durango-carroceria). Tres partes:
//   A. appRoles: al rol Asesor (todo doc cuyo `name` es «Asesor» sin acentos ni mayúsculas: fixedRoleFromName) le agrega
//      agenda:view y agenda:manage si no los trae ni por id ni por su etiqueta (normalizePermissions acepta ambas). Solo
//      agrega, nunca quita: el Corte 12 gateó crear, confirmar y cancelar citas con agenda:manage. Si el Asesor tiene
//      dos docs, ambos lo reciben (la app usa el primero y así no depende del orden). Reporta los roles que no son uno de
//      los tres fijos, los que no traen `name` de texto o `permissions` arreglo, y los roles fijos con más de un doc.
//   B. users: cuenta por rol según el texto exacto que aceptan las reglas (ruleRoleOf) y los archivados. Solo reporta.
//   C. Usuarios heredados (AUTH-V03): las reglas leen users/{request.auth.uid}, así que un doc cuyo id no es el uid de
//      una cuenta de Auth deja a su dueño fuera. Si el doc trae correo, hay cuenta de Auth con ese correo y NO existe
//      users/{uid}, se copia a users/{uid} (create: falla si ya existe; sin el campo `id`) y el viejo queda con
//      isArchived, migratedToUid, migratedAt y migratedBy* (nunca se borra). Sin correo, sin cuenta, correo repetido
//      entre heredados o users/{uid} ya existente («conflicto»): solo se reporta.
//
// DRY-RUN por defecto: solo escribe con --aplicar. Lo corre el dueño, desde el árbol principal.
//   node scripts/sanear-usuarios-roles.ts                                → DRY-RUN contra producción (.firebaserc)
//   node scripts/sanear-usuarios-roles.ts --aplicar [--solo agenda|usuarios]
//                                                                        → escribe (--solo: solo la parte A o la C)
//   node scripts/sanear-usuarios-roles.ts --revertir <respaldo.json> [--aplicar]
//                                                                        → deshace lo que escribió esa corrida
// Emulador (pruebas): con los emuladores levantados (npm run emu), exporta las tres a la vez:
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:<firestore>  FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:<auth>  GCLOUD_PROJECT=demo-…
//   (los puertos del carril están en .env.development.local y firebase.carril.json; GCLOUD_PROJECT es el projectId con
//   que arrancó el emulador). Con solo una de las dos *_EMULATOR_HOST el script aborta: Firestore y Auth irían a
//   destinos distintos. RANORO_INFORMES_DIR cambia la carpeta de informes y respaldos (nunca dentro del repo).
//
// Consola e informe: solo conteos, ids de documento y nombres de rol; nunca correos, nombres, teléfonos ni sueldos.
// Antes de la primera escritura deja un respaldo (0600) en ~/ranoro-informes/ con lo necesario para revertir: los
// permissions de antes y de después de cada rol, y por usuario migrado sus ids y el valor previo de los campos marcados
// (sin datos personales: el doc viejo nunca se borra). Se reescribe tras cada escritura confirmada.
// Cada escritura lleva precondición (el doc no cambió desde que se leyó; users/{uid} no existe) y va en el mismo lote
// que su entrada de auditLogs (autor claudio / Cambios de Claudio). Idempotente: la segunda corrida no encuentra nada.
// La reversa solo toca lo que sigue exactamente como lo dejó el script: el rol con los permissions que escribió, y el
// par de usuarios cuyo doc nuevo no se ha modificado desde que se creó y cuyo doc viejo no cambió desde ese mismo lote.
// Sin triggers: functions/ no escucha `users` ni `appRoles`.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type DocumentData, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import type * as Permissions from '../src/lib/permissions';
import type * as Roles from '../src/lib/roles';

// node no resuelve el alias '@/' ni imports sin extensión: los módulos compartidos se cargan por URL (no importan nada).
const { ALL_PERMISSIONS } = (await import(new URL('../src/lib/permissions.ts', import.meta.url).href)) as typeof Permissions;
const { FIXED_ROLES, fixedRoleFromName, ruleRoleOf } = (await import(
  new URL('../src/lib/roles.ts', import.meta.url).href
)) as typeof Roles;
type FixedRole = Roles.FixedRole;

const NOMBRE = 'sanear-usuarios-roles';
const AUTOR = { uid: 'claudio', name: 'Cambios de Claudio' } as const;
const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));

function abortar(mensaje: string): never {
  console.error(`${NOMBRE}: ${mensaje}`);
  process.exit(1);
}

function leerArgs(sinValor: string[], conValor: string[]) {
  const banderas = new Set<string>();
  const valores = new Map<string, string>();
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) abortar(`argumento suelto: ${a}`);
    if (banderas.has(a) || valores.has(a)) abortar(`bandera repetida: ${a}`);
    if (sinValor.includes(a)) banderas.add(a);
    else if (conValor.includes(a)) {
      const v = argv[i + 1];
      if (!v || v.startsWith('--')) abortar(`${a} necesita un valor`);
      valores.set(a, v);
      i++;
    } else abortar(`bandera desconocida: ${a}`);
  }
  return { banderas, valores };
}

const { banderas, valores } = leerArgs(['--aplicar'], ['--revertir', '--solo']);
const APLICAR = banderas.has('--aplicar');
const REVERTIR = valores.get('--revertir') ?? null;
const SOLO = valores.get('--solo') ?? null;
if (SOLO !== null && SOLO !== 'agenda' && SOLO !== 'usuarios') abortar('--solo acepta agenda o usuarios');
if (REVERTIR && SOLO) abortar('--revertir no se combina con --solo');
const ESCRIBE_AGENDA = SOLO !== 'usuarios';
const ESCRIBE_USUARIOS = SOLO !== 'agenda';

const AGENDA = ['agenda:view', 'agenda:manage'] as const;
const ETIQUETA = new Map(ALL_PERMISSIONS.map((p) => [p.id, p.label]));
for (const p of AGENDA) if (!ETIQUETA.has(p)) abortar(`${p} no está en ALL_PERMISSIONS`);

function proyectoDeFirebaserc(): string {
  const rc = JSON.parse(readFileSync(join(RAIZ, '.firebaserc'), 'utf8')) as { projects?: { default?: string } };
  const id = rc.projects?.default;
  if (!id) abortar('.firebaserc sin projects.default');
  return id;
}

// Un carril (scripts/dev/carril.sh) declara el emulador en estos archivos. Sin las variables del emulador exportadas, el
// script cargaría .env.local e iría a PRODUCCIÓN creyendo hablar con el emulador: se aborta antes de leer la llave.
function guardaDeCarril() {
  const declaran = ['.env.development.local', '.env.production.local'].filter((f) => {
    const ruta = join(RAIZ, f);
    return existsSync(ruta) && /^\s*(export\s+)?FIRESTORE_EMULATOR_HOST\s*=\s*\S/m.test(readFileSync(ruta, 'utf8'));
  });
  if (declaran.length === 0) return;
  if (process.env.RANORO_CARRIL_A_PRODUCCION === '1') {
    console.warn(`AVISO: este árbol es un carril (${declaran.join(', ')} ${declaran.length > 1 ? 'declaran' : 'declara'} el emulador), pero RANORO_CARRIL_A_PRODUCCION=1 pide PRODUCCIÓN.`);
    return;
  }
  abortar(`este árbol es un carril configurado para el emulador (${declaran.join(', ')} ${declaran.length > 1 ? 'declaran' : 'declara'} FIRESTORE_EMULATOR_HOST). Exporta FIRESTORE_EMULATOR_HOST, FIREBASE_AUTH_EMULATOR_HOST y GCLOUD_PROJECT=demo-*, o corre el script desde el árbol principal. Para ir a producción desde este carril a propósito: RANORO_CARRIL_A_PRODUCCION=1.`);
}

function iniciar(): { db: Firestore; auth: Auth; destino: string; proyecto: string } {
  const fsEmu = process.env.FIRESTORE_EMULATOR_HOST;
  const authEmu = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (fsEmu || authEmu) {
    if (!fsEmu || !authEmu) abortar('FIRESTORE_EMULATOR_HOST y FIREBASE_AUTH_EMULATOR_HOST van juntas: con una sola, Firestore y Auth hablarían con destinos distintos');
    const projectId = process.env.GCLOUD_PROJECT ?? '';
    if (!projectId.startsWith('demo-')) abortar(`con emulador, GCLOUD_PROJECT debe ser demo-* (llegó "${projectId}")`);
    const app = initializeApp({ projectId });
    return { db: getFirestore(app), auth: getAuth(app), destino: `emulador firestore ${fsEmu} · auth ${authEmu} (${projectId})`, proyecto: projectId };
  }
  guardaDeCarril();
  const projectId = proyectoDeFirebaserc();
  const envLocal = join(RAIZ, '.env.local');
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY && existsSync(envLocal)) process.loadEnvFile(envLocal);
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) abortar('.env.local define un emulador: destino ambiguo, no sigo');
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) abortar('falta FIREBASE_SERVICE_ACCOUNT_KEY (en el entorno o en .env.local)');
  const sa = JSON.parse(raw) as { project_id?: string };
  if (sa.project_id !== projectId) abortar(`la llave es de "${sa.project_id}" y .firebaserc dice "${projectId}"`);
  const app = initializeApp({ credential: cert(sa as Parameters<typeof cert>[0]), projectId });
  return { db: getFirestore(app), auth: getAuth(app), destino: `PRODUCCIÓN (${projectId})`, proyecto: projectId };
}

const dirInformes = resolve(process.env.RANORO_INFORMES_DIR || join(homedir(), 'ranoro-informes'));
if (dirInformes === RAIZ || dirInformes.startsWith(RAIZ + sep)) abortar(`los informes no van dentro del repo (${dirInformes})`);
const sello = new Date().toISOString().replace(/[:.]/g, '-');

function guardar(nombre: string, datos: unknown): string {
  mkdirSync(dirInformes, { recursive: true, mode: 0o700 });
  const ruta = join(dirInformes, `${nombre}-${sello}.json`);
  writeFileSync(ruta, JSON.stringify(datos, null, 2), { mode: 0o600 });
  chmodSync(ruta, 0o600);
  return ruta;
}

const { db, auth, destino, proyecto } = iniciar();
type Doc = QueryDocumentSnapshot<DocumentData>;
const errorCorto = (e: unknown) => (e instanceof Error ? e.message.split('\n')[0] : String(e));

// ── A. appRoles ─────────────────────────────────────────────────────────────────────────────────────────────────────

interface RolInfo {
  id: string;
  nombre: string;
  nameTexto: boolean;
  rolFijo: FixedRole | null;
  sinArreglo: boolean;
  antes: unknown[];
  agrega: string[];
  despues: unknown[];
}

function analizarRol(d: Doc): RolInfo {
  const data = d.data();
  const nameTexto = typeof data.name === 'string' && data.name.trim() !== '';
  const nombre = nameTexto ? (data.name as string) : '(sin nombre)';
  const rolFijo = fixedRoleFromName(data.name);
  if (!Array.isArray(data.permissions)) {
    return { id: d.id, nombre, nameTexto, rolFijo, sinArreglo: true, antes: [], agrega: [], despues: [] };
  }
  const antes = data.permissions as unknown[];
  const presentes = new Set(antes.filter((p): p is string => typeof p === 'string'));
  const agrega = rolFijo === 'Asesor' ? AGENDA.filter((p) => !presentes.has(p) && !presentes.has(ETIQUETA.get(p)!)) : [];
  return { id: d.id, nombre, nameTexto, rolFijo, sinArreglo: false, antes, agrega, despues: [...antes, ...agrega] };
}

function resumenRoles(roles: RolInfo[]) {
  const idsDe = (r: FixedRole) => roles.filter((x) => x.rolFijo === r).map((x) => x.id);
  return {
    roles: roles.length,
    porRolFijo: Object.fromEntries(FIXED_ROLES.map((r) => [r, idsDe(r).length])),
    duplicados: FIXED_ROLES.filter((r) => idsDe(r).length > 1).map((r) => ({ rol: r, ids: idsDe(r) })),
    noFijos: roles.filter((x) => x.nameTexto && !x.rolFijo).map((x) => ({ id: x.id, nombre: x.nombre })),
    sinNameTexto: roles.filter((x) => !x.nameTexto).map((x) => x.id),
    sinArregloDePermisos: roles.filter((x) => x.sinArreglo).map((x) => ({ id: x.id, nombre: x.nombre })),
    asesor: roles.filter((x) => x.rolFijo === 'Asesor').map((x) => ({ id: x.id, nombre: x.nombre, sinArreglo: x.sinArreglo, agrega: x.agrega })),
    asesorPendientes: roles.filter((x) => x.agrega.length > 0).length,
  };
}

function imprimirRoles(titulo: string, r: ReturnType<typeof resumenRoles>, servidor: number) {
  const fijos = FIXED_ROLES.map((f) => `${f} ${r.porRolFijo[f]}`).join(' · ');
  console.log(`A. appRoles ${titulo}: count del servidor ${servidor} · leídos ${r.roles} · docs por rol fijo: ${fijos}`);
  console.log(`   no son rol fijo: ${r.noFijos.length}${r.noFijos.length ? ` [${r.noFijos.map((x) => `«${x.nombre}» (${x.id})`).join(', ')}]` : ''}`);
  console.log(`   sin name de texto: ${r.sinNameTexto.length}${r.sinNameTexto.length ? ` [${r.sinNameTexto.join(', ')}]` : ''} · sin permissions arreglo: ${r.sinArregloDePermisos.length}${r.sinArregloDePermisos.length ? ` [${r.sinArregloDePermisos.map((x) => `«${x.nombre}» (${x.id})`).join(', ')}]` : ''}`);
  console.log(`   rol fijo con más de un doc: ${r.duplicados.length ? r.duplicados.map((d) => `${d.rol} [${d.ids.join(', ')}]`).join(' · ') : 'ninguno'}`);
  if (r.asesor.length === 0) console.log('   Asesor: no hay doc del rol Asesor en appRoles; nada que agregar (la app le da cero permisos de interfaz)');
  for (const a of r.asesor) {
    const estado = a.sinArreglo ? 'sin permissions arreglo: no se toca' : a.agrega.length ? `le falta [${a.agrega.join(', ')}]` : 'ya tiene agenda:view y agenda:manage';
    console.log(`   Asesor «${a.nombre}» (${a.id}): ${estado}`);
  }
}

// ── B. users por rol ────────────────────────────────────────────────────────────────────────────────────────────────

function resumenUsuarios(docs: Doc[]) {
  const porRol = Object.fromEntries(FIXED_ROLES.map((r) => [r, { total: 0, archivados: 0, textos: {} as Record<string, number> }]));
  const noReconocido = { total: 0, archivados: 0, textos: {} as Record<string, number> };
  const sinRol = { total: 0, archivados: 0 };
  let archivados = 0;
  for (const d of docs) {
    const role: unknown = d.get('role');
    // Las reglas: archivado solo si isArchived == true.
    const archivado = d.get('isArchived') === true;
    if (archivado) archivados++;
    const fijo = ruleRoleOf(role);
    if (fijo) {
      const g = porRol[fijo];
      g.total++;
      if (archivado) g.archivados++;
      g.textos[role as string] = (g.textos[role as string] ?? 0) + 1;
    } else if (role === undefined || role === null || (typeof role === 'string' && role.trim() === '')) {
      sinRol.total++;
      if (archivado) sinRol.archivados++;
    } else {
      noReconocido.total++;
      if (archivado) noReconocido.archivados++;
      const texto = typeof role === 'string' ? JSON.stringify(role.length > 40 ? `${role.slice(0, 40)}…` : role) : `(${typeof role})`;
      noReconocido.textos[texto] = (noReconocido.textos[texto] ?? 0) + 1;
    }
  }
  return { usuarios: docs.length, archivados, porRol, noReconocido, sinRol };
}

function imprimirUsuarios(titulo: string, r: ReturnType<typeof resumenUsuarios>, servidor: number) {
  console.log(`B. users ${titulo}: count del servidor ${servidor} · leídos ${r.usuarios} · archivados ${r.archivados}`);
  for (const f of FIXED_ROLES) {
    const g = r.porRol[f];
    const textos = Object.entries(g.textos).map(([t, n]) => `"${t}" ${n}`).join(', ');
    console.log(`   ${f}: ${g.total} (archivados ${g.archivados})${textos ? ` · textos: ${textos}` : ''}`);
  }
  const textos = Object.entries(r.noReconocido.textos).map(([t, n]) => `${t} ${n}`).join(', ');
  console.log(`   rol que las reglas no reconocen: ${r.noReconocido.total} (archivados ${r.noReconocido.archivados})${textos ? ` · textos: ${textos}` : ''}`);
  console.log(`   sin rol: ${r.sinRol.total} (archivados ${r.sinRol.archivados})`);
}

// ── C. usuarios heredados ───────────────────────────────────────────────────────────────────────────────────────────

type Estado = 'migrar' | 'yaMigrado' | 'migradoSinDestino' | 'conflicto' | 'sinCuenta' | 'sinCorreo' | 'correoRepetido';
const ESTADOS: Estado[] = ['migrar', 'yaMigrado', 'migradoSinDestino', 'conflicto', 'sinCuenta', 'sinCorreo', 'correoRepetido'];

interface Heredado {
  id: string;
  estado: Estado;
  uid: string | null;
  archivado: boolean;
  rolRegla: FixedRole | null;
  cuentaDeshabilitada: boolean;
  // El correo del doc no es idéntico al de la cuenta (mayúsculas o espacios): se copia tal cual.
  correoDistinto: boolean;
  ordenes: { tecnico: number; asesor: number } | null;
}

// Mismos límites que el validador del Admin SDK (isUid, isEmail): un id o correo fuera de ellos tumbaría el lote entero.
const esUid = (id: string) => id.length > 0 && id.length <= 128;
const esCorreo = (s: string) => /^[^@\s]+@[^@\s]+$/.test(s);
const LOTE_AUTH = 100;

async function uidsEnAuth(ids: string[]): Promise<Set<string>> {
  const candidatos = ids.filter(esUid);
  const existen = new Set<string>();
  for (let i = 0; i < candidatos.length; i += LOTE_AUTH) {
    const r = await auth.getUsers(candidatos.slice(i, i + LOTE_AUTH).map((uid) => ({ uid })));
    for (const u of r.users) existen.add(u.uid);
  }
  return existen;
}

async function cuentasPorCorreo(correos: string[]): Promise<Map<string, { uid: string; email: string; deshabilitada: boolean }>> {
  const mapa = new Map<string, { uid: string; email: string; deshabilitada: boolean }>();
  for (let i = 0; i < correos.length; i += LOTE_AUTH) {
    const r = await auth.getUsers(correos.slice(i, i + LOTE_AUTH).map((email) => ({ email })));
    for (const u of r.users) if (u.email) mapa.set(u.email.toLowerCase(), { uid: u.uid, email: u.email, deshabilitada: u.disabled });
  }
  return mapa;
}

function correoDe(d: Doc): string | null {
  const e: unknown = d.get('email');
  if (typeof e !== 'string') return null;
  const limpio = e.trim().toLowerCase();
  return esCorreo(limpio) ? limpio : null;
}

const migradoA = (d: Doc): string | null => {
  const v: unknown = d.get('migratedToUid');
  return typeof v === 'string' && v !== '' ? v : null;
};

async function contarOrdenes(id: string) {
  const col = db.collection('serviceRecords');
  const [tecnico, asesor] = await Promise.all([
    col.where('technicianId', '==', id).count().get(),
    col.where('serviceAdvisorId', '==', id).count().get(),
  ]);
  return { tecnico: tecnico.data().count, asesor: asesor.data().count };
}

async function analizarHeredados(docs: Doc[]): Promise<Heredado[]> {
  const porId = new Map(docs.map((d) => [d.id, d]));
  const enAuth = await uidsEnAuth(docs.map((d) => d.id));
  const heredados = docs.filter((d) => !enAuth.has(d.id));
  const repeticiones = new Map<string, number>();
  for (const d of heredados) {
    const c = correoDe(d);
    if (c && !migradoA(d)) repeticiones.set(c, (repeticiones.get(c) ?? 0) + 1);
  }
  const cuentas = await cuentasPorCorreo([...repeticiones.keys()]);
  const salida: Heredado[] = [];
  for (const d of heredados) {
    const base = { id: d.id, uid: null as string | null, archivado: d.get('isArchived') === true, rolRegla: ruleRoleOf(d.get('role')), cuentaDeshabilitada: false, correoDistinto: false, ordenes: null };
    const destinoPrevio = migradoA(d);
    if (destinoPrevio) {
      salida.push({ ...base, uid: destinoPrevio, estado: porId.has(destinoPrevio) ? 'yaMigrado' : 'migradoSinDestino' });
      continue;
    }
    const correo = correoDe(d);
    if (!correo) {
      salida.push({ ...base, estado: 'sinCorreo' });
      continue;
    }
    if ((repeticiones.get(correo) ?? 0) > 1) {
      salida.push({ ...base, estado: 'correoRepetido' });
      continue;
    }
    const cuenta = cuentas.get(correo);
    if (!cuenta) {
      salida.push({ ...base, estado: 'sinCuenta' });
      continue;
    }
    if (porId.has(cuenta.uid)) {
      salida.push({ ...base, uid: cuenta.uid, cuentaDeshabilitada: cuenta.deshabilitada, correoDistinto: d.get('email') !== cuenta.email, estado: 'conflicto' });
      continue;
    }
    salida.push({ ...base, uid: cuenta.uid, cuentaDeshabilitada: cuenta.deshabilitada, correoDistinto: d.get('email') !== cuenta.email, estado: 'migrar', ordenes: await contarOrdenes(d.id) });
  }
  return salida;
}

function resumenHeredados(h: Heredado[], usuarios: number) {
  const ids = (e: Estado) => h.filter((x) => x.estado === e).map((x) => x.id);
  const migrar = h.filter((x) => x.estado === 'migrar');
  return {
    usuarios,
    heredados: h.length,
    porEstado: Object.fromEntries(ESTADOS.map((e) => [e, ids(e).length])) as Record<Estado, number>,
    migrar: migrar.map((x) => ({ viejo: x.id, uid: x.uid, archivado: x.archivado, rolRegla: x.rolRegla, cuentaDeshabilitada: x.cuentaDeshabilitada, correoDistinto: x.correoDistinto, ordenes: x.ordenes })),
    migrarArchivados: migrar.filter((x) => x.archivado).length,
    migrarSinRolDeReglas: migrar.filter((x) => !x.rolRegla).length,
    migrarConCuentaDeshabilitada: migrar.filter((x) => x.cuentaDeshabilitada).length,
    migrarConCorreoDistinto: migrar.filter((x) => x.correoDistinto).length,
    ordenesConIdViejo: migrar.reduce((n, x) => n + (x.ordenes ? x.ordenes.tecnico + x.ordenes.asesor : 0), 0),
    conflicto: h.filter((x) => x.estado === 'conflicto').map((x) => ({ viejo: x.id, uid: x.uid })),
    yaMigrado: h.filter((x) => x.estado === 'yaMigrado').map((x) => ({ viejo: x.id, uid: x.uid })),
    migradoSinDestino: h.filter((x) => x.estado === 'migradoSinDestino').map((x) => ({ viejo: x.id, uid: x.uid })),
    sinCuenta: ids('sinCuenta'),
    sinCorreo: ids('sinCorreo'),
    correoRepetido: ids('correoRepetido'),
  };
}

function imprimirHeredados(titulo: string, r: ReturnType<typeof resumenHeredados>) {
  const e = r.porEstado;
  console.log(`C. heredados ${titulo} (id que no es uid de Auth): ${r.heredados} de ${r.usuarios} · por migrar ${e.migrar} · ya migrados ${e.yaMigrado} · conflicto ${e.conflicto} · sin cuenta ${e.sinCuenta} · sin correo ${e.sinCorreo} · correo repetido ${e.correoRepetido} · marcados sin doc destino ${e.migradoSinDestino}`);
  if (r.migrar.length) {
    console.log(`   por migrar: archivados ${r.migrarArchivados} · con rol que las reglas no reconocen ${r.migrarSinRolDeReglas} · con cuenta de Auth deshabilitada ${r.migrarConCuentaDeshabilitada} · con correo que difiere del de Auth en mayúsculas o espacios (se copia tal cual) ${r.migrarConCorreoDistinto} · órdenes que guardan el id viejo (technicianId/serviceAdvisorId; no se reescriben) ${r.ordenesConIdViejo}`);
    for (const m of r.migrar) console.log(`   migrar ${m.viejo} → users/${m.uid}${m.archivado ? ' (archivado)' : ''} · rol ${m.rolRegla ?? 'no reconocido'} · órdenes técnico ${m.ordenes?.tecnico ?? 0} / asesor ${m.ordenes?.asesor ?? 0}`);
  }
  for (const c of r.conflicto) console.log(`   conflicto ${c.viejo}: users/${c.uid} ya existe; no se toca`);
  for (const c of r.migradoSinDestino) console.log(`   marcado sin destino ${c.viejo}: dice migratedToUid ${c.uid} y ese doc no existe; no se toca`);
  if (r.sinCuenta.length) console.log(`   sin cuenta de Auth para su correo: [${r.sinCuenta.join(', ')}]`);
  if (r.sinCorreo.length) console.log(`   sin correo usable: [${r.sinCorreo.join(', ')}]`);
  if (r.correoRepetido.length) console.log(`   correo repetido entre heredados: [${r.correoRepetido.join(', ')}]`);
}

// ── Lectura y respaldo ──────────────────────────────────────────────────────────────────────────────────────────────

async function leer() {
  const [rolesCount, usersCount, roles, users] = await Promise.all([
    db.collection('appRoles').count().get(),
    db.collection('users').count().get(),
    db.collection('appRoles').get(),
    db.collection('users').get(),
  ]);
  return { rolesServidor: rolesCount.data().count, usersServidor: usersCount.data().count, roles: roles.docs, users: users.docs };
}

async function analizarTodo(titulo: string) {
  const l = await leer();
  const rolesInfo = l.roles.map(analizarRol);
  const heredados = await analizarHeredados(l.users);
  const r = {
    roles: resumenRoles(rolesInfo),
    usuarios: resumenUsuarios(l.users),
    heredados: resumenHeredados(heredados, l.users.length),
  };
  imprimirRoles(titulo, r.roles, l.rolesServidor);
  imprimirUsuarios(titulo, r.usuarios, l.usersServidor);
  imprimirHeredados(titulo, r.heredados);
  if (l.rolesServidor !== l.roles.length || l.usersServidor !== l.users.length) console.warn('   AVISO: el count del servidor no coincide con lo leído (alguien escribe en este momento); repite la corrida.');
  return { lectura: l, rolesInfo, heredados, resumen: r, servidor: { appRoles: l.rolesServidor, users: l.usersServidor } };
}

const CAMPOS_MARCA = ['isArchived', 'migratedToUid', 'migratedAt', 'migratedByUid', 'migratedByName'] as const;

interface RespaldoRol {
  id: string;
  nombre: string;
  antes: unknown[];
  despues: unknown[];
  agrega: string[];
  intentado: boolean;
  escrito: boolean;
}

interface RespaldoUsuario {
  viejo: string;
  uid: string;
  previos: Record<string, { existia: boolean; valor?: unknown }>;
  intentado: boolean;
  escrito: boolean;
  writeTime: string | null;
}

interface Respaldo {
  script: string;
  formato: number;
  destino: string;
  proyecto: string;
  creado: string;
  aplicado: boolean;
  solo: string | null;
  migratedAt: string;
  roles: RespaldoRol[];
  usuarios: RespaldoUsuario[];
}

async function sanear() {
  const antes = await analizarTodo('ANTES');
  const migratedAt = new Date().toISOString();
  const porIdUsuario = new Map(antes.lectura.users.map((d) => [d.id, d]));
  const porIdRol = new Map(antes.lectura.roles.map((d) => [d.id, d]));

  const respaldo: Respaldo = {
    script: NOMBRE,
    formato: 1,
    destino,
    proyecto,
    creado: new Date().toISOString(),
    aplicado: APLICAR,
    solo: SOLO,
    migratedAt,
    roles: ESCRIBE_AGENDA
      ? antes.rolesInfo.filter((a) => a.agrega.length > 0).map((a) => ({ id: a.id, nombre: a.nombre, antes: a.antes, despues: a.despues, agrega: a.agrega, intentado: false, escrito: false }))
      : [],
    usuarios: ESCRIBE_USUARIOS
      ? antes.heredados.filter((h) => h.estado === 'migrar').map((h) => {
          const data = porIdUsuario.get(h.id)!.data();
          const previos = Object.fromEntries(CAMPOS_MARCA.map((c) => [c, Object.hasOwn(data, c) ? { existia: true, valor: data[c] } : { existia: false }]));
          return { viejo: h.id, uid: h.uid!, previos, intentado: false, escrito: false, writeTime: null };
        })
      : [],
  };
  console.log(`Plan: ${respaldo.roles.length} rol(es) Asesor a completar · ${respaldo.usuarios.length} usuario(s) heredado(s) a migrar${SOLO ? ` (--solo ${SOLO})` : ''}`);
  // El respaldo se escribe ANTES de la primera escritura y otra vez tras cada lote: si el proceso muere a la mitad, la
  // reversa ya tiene con qué y una nueva corrida retoma (lo ya escrito sale como hecho).
  const rutaRespaldo = guardar(`${NOMBRE}-respaldo`, respaldo);
  const reescribir = () => writeFileSync(rutaRespaldo, JSON.stringify(respaldo, null, 2), { mode: 0o600 });

  const fallidos: string[] = [];
  if (APLICAR) {
    for (const rol of respaldo.roles) {
      const snap = porIdRol.get(rol.id)!;
      const lote = db.batch();
      lote.update(snap.ref, { permissions: rol.despues, updatedByUid: AUTOR.uid, updatedByName: AUTOR.name }, { lastUpdateTime: snap.updateTime });
      lote.create(db.collection('auditLogs').doc(), {
        actionType: 'Editar',
        description: `Agregó ${rol.agrega.join(', ')} al rol "${rol.nombre}" (scripts/sanear-usuarios-roles.ts).`,
        entityType: 'Rol',
        entityId: rol.id,
        userId: AUTOR.uid,
        userName: AUTOR.name,
        userEmail: '',
        createdAt: new Date().toISOString(),
      });
      rol.intentado = true;
      reescribir();
      try {
        await lote.commit();
        rol.escrito = true;
      } catch (e) {
        fallidos.push(`appRoles/${rol.id}`);
        console.warn(`   rol ${rol.id}: no se escribió (${errorCorto(e)})`);
      }
      reescribir();
    }
    const marca = { migratedAt, migratedByUid: AUTOR.uid, migratedByName: AUTOR.name };
    for (const u of respaldo.usuarios) {
      const snap = porIdUsuario.get(u.viejo)!;
      const copia: DocumentData = { ...snap.data() };
      delete copia.id;
      const lote = db.batch();
      lote.create(db.collection('users').doc(u.uid), { ...copia, migratedFromId: u.viejo, ...marca });
      lote.update(snap.ref, { isArchived: true, migratedToUid: u.uid, ...marca }, { lastUpdateTime: snap.updateTime });
      lote.create(db.collection('auditLogs').doc(), {
        actionType: 'Editar',
        description: `Migró el usuario heredado ${u.viejo} a users/${u.uid} y archivó el documento viejo (AUTH-V03, scripts/sanear-usuarios-roles.ts).`,
        entityType: 'Usuario',
        entityId: u.uid,
        userId: AUTOR.uid,
        userName: AUTOR.name,
        userEmail: '',
        createdAt: new Date().toISOString(),
      });
      u.intentado = true;
      reescribir();
      try {
        const res = await lote.commit();
        u.escrito = true;
        u.writeTime = res[0].writeTime.toDate().toISOString();
      } catch (e) {
        // users/{uid} apareció o el doc viejo cambió desde la lectura: no se pisa; la próxima corrida lo reclasifica.
        fallidos.push(`users/${u.viejo}`);
        console.warn(`   usuario ${u.viejo}: no se escribió (${errorCorto(e)})`);
      }
      reescribir();
    }
  }

  const despues = await analizarTodo('DESPUÉS (relectura)');
  const escritos = { roles: respaldo.roles.filter((r) => r.escrito).map((r) => r.id), usuarios: respaldo.usuarios.filter((u) => u.escrito).map((u) => ({ viejo: u.viejo, uid: u.uid })) };
  console.log(`Escritos: ${escritos.roles.length} rol(es) · ${escritos.usuarios.length} usuario(s) migrado(s) · no se escribieron (cambiaron desde la lectura): ${fallidos.length}${fallidos.length ? ` [${fallidos.join(', ')}]` : ''}`);
  const ruta = guardar(NOMBRE, { aplicado: APLICAR, solo: SOLO, destino, antes: { servidor: antes.servidor, ...antes.resumen }, despues: { servidor: despues.servidor, ...despues.resumen }, escritos, fallidos, respaldo: rutaRespaldo });
  console.log(`Respaldo: ${rutaRespaldo}`);
  console.log(`Informe: ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
  else if (escritos.roles.length || escritos.usuarios.length) console.log(`Reversa: node scripts/sanear-usuarios-roles.ts --revertir ${rutaRespaldo} --aplicar`);
}

// ── Reversa ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function revertir(rutaRespaldo: string) {
  const r = JSON.parse(readFileSync(rutaRespaldo, 'utf8')) as Partial<Respaldo>;
  if (r.script !== NOMBRE || r.formato !== 1 || !Array.isArray(r.roles) || !Array.isArray(r.usuarios) || typeof r.migratedAt !== 'string') {
    abortar(`ese archivo no es un respaldo de ${NOMBRE}`);
  }
  if (r.destino !== destino) abortar(`el respaldo es de "${String(r.destino)}" y este destino es "${destino}"`);
  if (!r.aplicado) console.log('   El respaldo es de un dry-run: no escribió nada, así que no hay qué revertir.');
  const migratedAt = r.migratedAt;
  const revertidos: string[] = [];
  const yaEstaban: string[] = [];
  const cambiaronDespues: string[] = [];

  for (const rol of r.roles) {
    if (!rol.intentado) continue;
    const snap = await db.collection('appRoles').doc(rol.id).get();
    const actual: unknown = snap.exists ? snap.get('permissions') : undefined;
    if (!snap.exists || igual(actual, rol.antes)) {
      yaEstaban.push(`appRoles/${rol.id}`);
      continue;
    }
    // Solo se revierte lo que sigue exactamente como lo dejó el script: una edición posterior del dueño manda.
    if (!igual(actual, rol.despues)) {
      cambiaronDespues.push(`appRoles/${rol.id}`);
      console.log(`   rol «${rol.nombre}» (${rol.id}): sus permisos cambiaron después; no se toca (el respaldo trae los de antes)`);
      continue;
    }
    console.log(`   rol «${rol.nombre}» (${rol.id}): ${APLICAR ? 'quita' : 'quitaría'} [${rol.agrega.join(', ')}]`);
    if (APLICAR) {
      const lote = db.batch();
      lote.update(snap.ref, { permissions: rol.antes, updatedByUid: AUTOR.uid, updatedByName: AUTOR.name }, { lastUpdateTime: snap.updateTime! });
      lote.create(db.collection('auditLogs').doc(), {
        actionType: 'Editar',
        description: `Revirtió el alta de ${rol.agrega.join(', ')} en el rol "${rol.nombre}" (scripts/sanear-usuarios-roles.ts --revertir).`,
        entityType: 'Rol',
        entityId: rol.id,
        userId: AUTOR.uid,
        userName: AUTOR.name,
        userEmail: '',
        createdAt: new Date().toISOString(),
      });
      try {
        await lote.commit();
      } catch (e) {
        cambiaronDespues.push(`appRoles/${rol.id}`);
        console.warn(`   rol ${rol.id}: no se escribió (${errorCorto(e)})`);
        continue;
      }
    }
    revertidos.push(`appRoles/${rol.id}`);
  }

  for (const u of r.usuarios) {
    if (!u.intentado) continue;
    const [nuevo, viejo] = await Promise.all([db.collection('users').doc(u.uid).get(), db.collection('users').doc(u.viejo).get()]);
    // La marca migratedAt es única de esa corrida: prueba que el doc nuevo y la marca del viejo son de este script.
    const nuevoDelScript = nuevo.exists && nuevo.get('migratedFromId') === u.viejo && nuevo.get('migratedAt') === migratedAt;
    const viejoMarcado = viejo.exists && viejo.get('migratedToUid') === u.uid && viejo.get('migratedAt') === migratedAt;
    if (!nuevoDelScript && !viejoMarcado) {
      yaEstaban.push(`users/${u.viejo}`);
      continue;
    }
    // Intacto = el doc nuevo no se ha escrito desde que se creó, y el viejo no cambió desde ese mismo lote.
    const intacto = nuevoDelScript && viejoMarcado
      && nuevo.createTime!.isEqual(nuevo.updateTime!)
      && viejo.updateTime!.isEqual(nuevo.createTime!);
    if (!intacto) {
      cambiaronDespues.push(`users/${u.viejo}`);
      const motivo = !nuevoDelScript ? `users/${u.uid} ya no es el que creó el script` : !viejoMarcado ? `users/${u.viejo} ya no trae la marca` : 'alguno de los dos se editó después';
      console.log(`   usuario ${u.viejo} → ${u.uid}: ${motivo}; no se toca ninguno de los dos`);
      continue;
    }
    console.log(`   usuario ${u.viejo} → ${u.uid}: ${APLICAR ? 'borra' : 'borraría'} users/${u.uid} y ${APLICAR ? 'devuelve' : 'devolvería'} users/${u.viejo} a como estaba`);
    if (APLICAR) {
      const restaura: DocumentData = {};
      for (const [campo, p] of Object.entries(u.previos)) restaura[campo] = p.existia ? p.valor : FieldValue.delete();
      const lote = db.batch();
      lote.delete(nuevo.ref, { lastUpdateTime: nuevo.updateTime! });
      lote.update(viejo.ref, restaura, { lastUpdateTime: viejo.updateTime! });
      lote.create(db.collection('auditLogs').doc(), {
        actionType: 'Editar',
        description: `Revirtió la migración del usuario heredado ${u.viejo}: borró users/${u.uid} (lo había creado el script) y restauró el documento viejo (scripts/sanear-usuarios-roles.ts --revertir).`,
        entityType: 'Usuario',
        entityId: u.viejo,
        userId: AUTOR.uid,
        userName: AUTOR.name,
        userEmail: '',
        createdAt: new Date().toISOString(),
      });
      try {
        await lote.commit();
      } catch (e) {
        cambiaronDespues.push(`users/${u.viejo}`);
        console.warn(`   usuario ${u.viejo}: no se escribió (${errorCorto(e)})`);
        continue;
      }
    }
    revertidos.push(`users/${u.viejo}`);
  }

  console.log(`${APLICAR ? 'Revertidos' : 'Se revertirían'}: ${revertidos.length} · ya estaban como antes (o nunca se escribieron): ${yaEstaban.length} · cambiaron después y no se tocan: ${cambiaronDespues.length}${cambiaronDespues.length ? ` [${cambiaronDespues.join(', ')}]` : ''}`);
  const ruta = guardar(`${NOMBRE}-revertir`, { aplicado: APLICAR, destino, respaldo: rutaRespaldo, revertidos, yaEstaban, cambiaronDespues });
  console.log(`Informe: ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
}

console.log(`${APLICAR ? 'APLICAR' : 'DRY-RUN'} · ${REVERTIR ? 'revertir' : `sanear usuarios y roles${SOLO ? ` (--solo ${SOLO})` : ''}`} · ${destino}`);
if (REVERTIR) await revertir(REVERTIR);
else await sanear();
