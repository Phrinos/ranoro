// Migra los permisos de la flotilla retirada (plan durango-carroceria, D15) en `appRoles`: cada id fleet:*/rentals:*
// gana su equivalente de vehículos. El mapeo NO vive aquí: sale de RETIRED_FLEET_PERMISSIONS (src/lib/permissions.ts),
// la misma tabla con la que la app lee los roles viejos. Los ids que no están ni en ALL_PERMISSIONS ni en ese mapa solo
// se cuentan; nunca se tocan.
//
// Dos modos de escritura (ambos exigen --aplicar):
//   - ADITIVO (default): agrega los vehicles:* equivalentes y CONSERVA los fleet:*/rentals:*. Es seguro antes del ship:
//     el front que hoy está en producción todavía pide fleet:edit/fleet:delete en el detalle de vehículo.
//   - --quitar-retirados: además quita los ids retirados. Solo DESPUÉS del ship del Corte 7.
//
// DRY-RUN por defecto: solo escribe con --aplicar. Lo corre el dueño.
//   node scripts/migrar-roles-fleet.ts                                  → DRY-RUN aditivo contra producción (.firebaserc)
//   node scripts/migrar-roles-fleet.ts --quitar-retirados               → DRY-RUN del modo que quita
//   node scripts/migrar-roles-fleet.ts --aplicar [--quitar-retirados] [--rol <id>[,<id>]]
//                                                                       → escribe (--rol: solo esos roles, para ensayar)
//   node scripts/migrar-roles-fleet.ts --revertir <respaldo.json> [--aplicar]
//                                                                       → devuelve `permissions` a como estaba
//   Con FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* habla con el emulador.
// Antes de escribir deja un respaldo (permissions de antes y de después de cada rol que cambia) en ~/ranoro-informes/
// (o RANORO_INFORMES_DIR), fuera del repo. La reversa solo toca el rol que sigue exactamente como lo dejó el script: si
// alguien lo editó después, se reporta y no se pisa. Idempotente: una segunda corrida no encuentra nada que cambiar.
// Cada escritura lleva la precondición de que el rol no cambió desde que se leyó, y va en el mismo lote que su entrada
// de auditLogs (entityType 'Rol', autor claudio / Cambios de Claudio).
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore, type DocumentData, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import type * as Permissions from '../src/lib/permissions';

// node no resuelve el alias '@/' ni imports sin extensión: el módulo compartido se carga por URL (no tiene imports).
const { ALL_PERMISSIONS, RETIRED_FLEET_PERMISSIONS } = (await import(
  new URL('../src/lib/permissions.ts', import.meta.url).href
)) as typeof Permissions;

const NOMBRE = 'migrar-roles-fleet';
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

const { banderas, valores } = leerArgs(['--aplicar', '--quitar-retirados'], ['--revertir', '--rol']);
const APLICAR = banderas.has('--aplicar');
const QUITAR = banderas.has('--quitar-retirados');
const REVERTIR = valores.get('--revertir') ?? null;
const SOLO_ROLES = valores.has('--rol') ? new Set(valores.get('--rol')!.split(',').map((s) => s.trim()).filter(Boolean)) : null;
if (REVERTIR && (QUITAR || SOLO_ROLES)) abortar('--revertir no se combina con --quitar-retirados ni con --rol');
if (SOLO_ROLES && SOLO_ROLES.size === 0) abortar('--rol necesita al menos un id');

const VALIDOS = new Set(ALL_PERMISSIONS.map((p) => p.id));
const ETIQUETAS = new Set(ALL_PERMISSIONS.map((p) => p.label));
const esRetirado = (p: string) => Object.hasOwn(RETIRED_FLEET_PERMISSIONS, p);
// El mapa y el catálogo deben coincidir: un equivalente que la app no conoce sería un permiso muerto.
for (const [viejo, nuevos] of Object.entries(RETIRED_FLEET_PERMISSIONS)) {
  if (VALIDOS.has(viejo)) abortar(`${viejo} sigue en ALL_PERMISSIONS y también en RETIRED_FLEET_PERMISSIONS`);
  for (const n of nuevos) if (!VALIDOS.has(n)) abortar(`${viejo} → ${n}, pero ${n} no está en ALL_PERMISSIONS`);
}

function proyectoDeFirebaserc(): string {
  const rc = JSON.parse(readFileSync(join(RAIZ, '.firebaserc'), 'utf8')) as { projects?: { default?: string } };
  const id = rc.projects?.default;
  if (!id) abortar('.firebaserc sin projects.default');
  return id;
}

// Un carril (scripts/dev/carril.sh) declara el emulador en estos archivos. Sin FIRESTORE_EMULATOR_HOST exportado, el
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
  abortar(`este árbol es un carril configurado para el emulador (${declaran.join(', ')} ${declaran.length > 1 ? 'declaran' : 'declara'} FIRESTORE_EMULATOR_HOST). Exporta FIRESTORE_EMULATOR_HOST y GCLOUD_PROJECT=demo-*, o corre el script desde el árbol principal. Para ir a producción desde este carril a propósito: RANORO_CARRIL_A_PRODUCCION=1.`);
}

function iniciar(): { db: Firestore; destino: string; proyecto: string } {
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const projectId = process.env.GCLOUD_PROJECT ?? '';
    if (!projectId.startsWith('demo-')) abortar(`con emulador, GCLOUD_PROJECT debe ser demo-* (llegó "${projectId}")`);
    initializeApp({ projectId });
    return { db: getFirestore(), destino: `emulador ${process.env.FIRESTORE_EMULATOR_HOST} (${projectId})`, proyecto: projectId };
  }
  guardaDeCarril();
  const projectId = proyectoDeFirebaserc();
  const envLocal = join(RAIZ, '.env.local');
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY && existsSync(envLocal)) process.loadEnvFile(envLocal);
  if (process.env.FIRESTORE_EMULATOR_HOST) abortar('.env.local define FIRESTORE_EMULATOR_HOST: destino ambiguo, no sigo');
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) abortar('falta FIREBASE_SERVICE_ACCOUNT_KEY (en el entorno o en .env.local)');
  const sa = JSON.parse(raw) as { project_id?: string };
  if (sa.project_id !== projectId) abortar(`la llave es de "${sa.project_id}" y .firebaserc dice "${projectId}"`);
  initializeApp({ credential: cert(sa as Parameters<typeof cert>[0]), projectId });
  return { db: getFirestore(), destino: `PRODUCCIÓN (${projectId})`, proyecto: projectId };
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

const { db, destino, proyecto } = iniciar();

interface Analisis {
  id: string;
  nombre: string;
  sinArreglo: boolean;
  antes: unknown[];
  despues: unknown[];
  retirados: string[];
  agrega: string[];
  quita: string[];
  desconocidos: { etiquetaVigente: string[]; otros: string[]; noTexto: number };
}

function analizar(d: QueryDocumentSnapshot<DocumentData>): Analisis {
  const data = d.data();
  const nombre = typeof data.name === 'string' && data.name.trim() ? data.name : '(sin nombre)';
  const vacio = { etiquetaVigente: [], otros: [], noTexto: 0 };
  if (!Array.isArray(data.permissions)) {
    return { id: d.id, nombre, sinArreglo: true, antes: [], despues: [], retirados: [], agrega: [], quita: [], desconocidos: vacio };
  }
  const antes = data.permissions as unknown[];
  const presentes = new Set(antes.filter((p): p is string => typeof p === 'string'));
  const retirados = [...presentes].filter(esRetirado);
  const agrega: string[] = [];
  for (const r of retirados) for (const n of RETIRED_FLEET_PERMISSIONS[r]) if (!presentes.has(n) && !agrega.includes(n)) agrega.push(n);
  const quita = QUITAR ? retirados : [];
  const despues = [...antes.filter((p) => !(typeof p === 'string' && quita.includes(p))), ...agrega];
  const desconocidos = { etiquetaVigente: [] as string[], otros: [] as string[], noTexto: 0 };
  for (const p of antes) {
    if (typeof p !== 'string') desconocidos.noTexto++;
    else if (VALIDOS.has(p) || esRetirado(p)) continue;
    // normalizePermissions también acepta la etiqueta de un permiso vigente: no es basura, pero tampoco es un id.
    else if (ETIQUETAS.has(p)) desconocidos.etiquetaVigente.push(p);
    else desconocidos.otros.push(p);
  }
  return { id: d.id, nombre, sinArreglo: false, antes, despues, retirados, agrega, quita, desconocidos };
}

const cambia = (a: Analisis) => a.agrega.length > 0 || a.quita.length > 0;

async function leerRoles() {
  const docs = (await db.collection('appRoles').select('name', 'permissions').get()).docs;
  return SOLO_ROLES ? docs.filter((d) => SOLO_ROLES.has(d.id)) : docs;
}

function resumen(analisis: Analisis[]) {
  const etiquetas = new Set<string>();
  const otros = new Set<string>();
  let ocurrenciasDesconocidas = 0;
  let noTexto = 0;
  for (const a of analisis) {
    a.desconocidos.etiquetaVigente.forEach((p) => etiquetas.add(p));
    a.desconocidos.otros.forEach((p) => otros.add(p));
    ocurrenciasDesconocidas += a.desconocidos.etiquetaVigente.length + a.desconocidos.otros.length;
    noTexto += a.desconocidos.noTexto;
  }
  return {
    roles: analisis.length,
    sinArregloDePermisos: analisis.filter((a) => a.sinArreglo).length,
    conIdsRetirados: analisis.filter((a) => a.retirados.length > 0).length,
    idsRetirados: analisis.reduce((n, a) => n + a.retirados.length, 0),
    lesFaltaElEquivalente: analisis.filter((a) => a.agrega.length > 0).length,
    cambiarianEnEsteModo: analisis.filter(cambia).length,
    desconocidos: {
      rolesConAlguno: analisis.filter((a) => a.desconocidos.etiquetaVigente.length + a.desconocidos.otros.length + a.desconocidos.noTexto > 0).length,
      ocurrencias: ocurrenciasDesconocidas,
      distintosEtiquetaVigente: etiquetas.size,
      distintosOtros: otros.size,
      // Ids con prefijo de flotilla que RETIRED_FLEET_PERMISSIONS no cubre: no se tocan; para migrarlos, se agregan al mapa.
      distintosConPrefijoDeFlotilla: [...otros].filter((p) => /^(fleet|rentals|drivers):/.test(p)).length,
      noTexto,
      // Van al informe (fuera del repo), no a la consola: son ids de permiso, no datos personales.
      listaEtiquetaVigente: [...etiquetas].sort(),
      listaOtros: [...otros].sort(),
    },
  };
}

function imprimirResumen(titulo: string, r: ReturnType<typeof resumen>) {
  console.log(`${titulo}: roles ${r.roles} · sin arreglo de permisos (no se tocan) ${r.sinArregloDePermisos} · con ids fleet/rentals ${r.conIdsRetirados} (ids: ${r.idsRetirados}) · les falta el equivalente de vehículos ${r.lesFaltaElEquivalente} · cambiarían en este modo ${r.cambiarianEnEsteModo}`);
  const d = r.desconocidos;
  console.log(`  ids desconocidos (ni en ALL_PERMISSIONS ni en el mapa; no se tocan): ${d.ocurrencias} en ${d.rolesConAlguno} roles · distintos: ${d.distintosOtros} desconocidos (${d.distintosConPrefijoDeFlotilla} con prefijo fleet:/rentals:/drivers:, fuera del mapa) + ${d.distintosEtiquetaVigente} etiquetas de permisos vigentes · valores que no son texto: ${d.noTexto}`);
}

interface RolRespaldo {
  id: string;
  nombre: string;
  antes: unknown[];
  despues: unknown[];
  agrega: string[];
  quita: string[];
}

async function migrar() {
  const servidor = (await db.collection('appRoles').count().get()).data().count;
  const docs = await leerRoles();
  const porId = new Map(docs.map((d) => [d.id, d]));
  const analisis = docs.map(analizar);
  if (SOLO_ROLES) {
    const faltan = [...SOLO_ROLES].filter((id) => !porId.has(id));
    if (faltan.length) abortar(`--rol: ${faltan.length} id(s) no existen en appRoles`);
  }
  console.log(`appRoles (count del servidor): ${servidor} · leídos: ${docs.length}${SOLO_ROLES ? ` (--rol: ${SOLO_ROLES.size})` : ''}`);
  const antes = resumen(analisis);
  imprimirResumen('ANTES', antes);

  const cambios = analisis.filter(cambia);
  const conRetirados = analisis.filter((a) => a.retirados.length > 0);
  console.log(`Por rol (${conRetirados.length} con ids retirados):`);
  for (const a of conRetirados) {
    const quitaria = QUITAR ? 'quita' : 'quitaría con --quitar-retirados';
    console.log(`  «${a.nombre}»: agrega [${a.agrega.join(', ') || '—'}] · ${quitaria} [${a.retirados.join(', ')}]`);
  }
  console.log(`Roles sin nada que cambiar: ${analisis.length - cambios.length}`);

  const respaldo: { script: string; formato: number; modo: string; aplicado: boolean; destino: string; proyecto: string; creado: string; roles: RolRespaldo[] } = {
    script: NOMBRE,
    formato: 1,
    modo: QUITAR ? 'quitar-retirados' : 'aditivo',
    aplicado: false,
    destino,
    proyecto,
    creado: new Date().toISOString(),
    roles: cambios.map((a) => ({ id: a.id, nombre: a.nombre, antes: a.antes, despues: a.despues, agrega: a.agrega, quita: a.quita })),
  };
  // El respaldo se escribe ANTES de la primera escritura: si el proceso muere a la mitad, la reversa ya tiene con qué.
  const rutaRespaldo = guardar(`${NOMBRE}-respaldo`, respaldo);

  const escritos: string[] = [];
  const cambiaron: string[] = [];
  if (APLICAR) {
    for (const a of cambios) {
      const snap = porId.get(a.id)!;
      const lote = db.batch();
      lote.update(snap.ref, { permissions: a.despues, updatedByUid: AUTOR.uid, updatedByName: AUTOR.name }, { lastUpdateTime: snap.updateTime });
      lote.create(db.collection('auditLogs').doc(), {
        actionType: 'Editar',
        description: `Migró los permisos de la flotilla retirada del rol "${a.nombre}": agregó ${a.agrega.join(', ') || 'nada'}; quitó ${a.quita.join(', ') || 'nada'} (scripts/migrar-roles-fleet.ts).`,
        entityType: 'Rol',
        entityId: a.id,
        userId: AUTOR.uid,
        userName: AUTOR.name,
        userEmail: '',
        createdAt: new Date().toISOString(),
      });
      try {
        await lote.commit();
        escritos.push(a.id);
      } catch (e) {
        // El rol cambió desde la lectura (alguien lo editó en este momento): no se pisa; la próxima corrida lo ve.
        cambiaron.push(a.id);
        console.warn(`  «${a.nombre}»: no se escribió (${e instanceof Error ? e.message.split('\n')[0] : String(e)})`);
      }
    }
    respaldo.aplicado = true;
    writeFileSync(rutaRespaldo, JSON.stringify({ ...respaldo, escritos, cambiaron }, null, 2), { mode: 0o600 });
  }

  const despues = resumen((await leerRoles()).map(analizar));
  imprimirResumen('DESPUÉS (relectura)', despues);
  console.log(`Escritos: ${escritos.length} · cambiaron desde la lectura y no se tocaron: ${cambiaron.length}`);
  const ruta = guardar(NOMBRE, { aplicado: APLICAR, modo: respaldo.modo, destino, soloRoles: SOLO_ROLES ? [...SOLO_ROLES] : null, antes, despues, escritos, cambiaron, respaldo: rutaRespaldo });
  console.log(`Respaldo: ${rutaRespaldo}`);
  console.log(`Informe: ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
  else if (escritos.length) console.log(`Reversa: node scripts/migrar-roles-fleet.ts --revertir ${rutaRespaldo} --aplicar`);
}

const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function revertir(rutaRespaldo: string) {
  const r = JSON.parse(readFileSync(rutaRespaldo, 'utf8')) as { script?: unknown; roles?: RolRespaldo[]; destino?: unknown };
  if (r.script !== NOMBRE || !Array.isArray(r.roles)) abortar('ese archivo no es un respaldo de migrar-roles-fleet');
  if (r.destino !== destino) abortar(`el respaldo es de "${String(r.destino)}" y este destino es "${destino}"`);
  const revertidos: string[] = [];
  const yaEstaban: string[] = [];
  const cambiaronDespues: string[] = [];
  const noExisten: string[] = [];
  for (const rol of r.roles) {
    const snap = await db.collection('appRoles').doc(rol.id).get();
    if (!snap.exists) {
      noExisten.push(rol.id);
      continue;
    }
    const actual = snap.get('permissions') as unknown;
    if (igual(actual, rol.antes)) {
      yaEstaban.push(rol.id);
      continue;
    }
    // Solo se revierte lo que sigue exactamente como lo dejó el script: una edición posterior del dueño manda.
    if (!igual(actual, rol.despues)) {
      cambiaronDespues.push(rol.id);
      console.log(`  «${rol.nombre}»: cambió después de la migración; no se toca (el respaldo trae sus permisos de antes)`);
      continue;
    }
    console.log(`  «${rol.nombre}»: ${APLICAR ? 'vuelve' : 'volvería'} a como estaba (quita [${rol.agrega.join(', ') || '—'}] · devuelve [${rol.quita.join(', ') || '—'}])`);
    if (APLICAR) {
      const lote = db.batch();
      lote.update(snap.ref, { permissions: rol.antes, updatedByUid: AUTOR.uid, updatedByName: AUTOR.name }, { lastUpdateTime: snap.updateTime! });
      lote.create(db.collection('auditLogs').doc(), {
        actionType: 'Editar',
        description: `Revirtió la migración de permisos de la flotilla retirada del rol "${rol.nombre}" (scripts/migrar-roles-fleet.ts --revertir).`,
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
        cambiaronDespues.push(rol.id);
        console.warn(`  «${rol.nombre}»: no se escribió (${e instanceof Error ? e.message.split('\n')[0] : String(e)})`);
        continue;
      }
    }
    revertidos.push(rol.id);
  }
  console.log(`${APLICAR ? 'Revertidos' : 'Se revertirían'}: ${revertidos.length} · ya estaban como antes: ${yaEstaban.length} · cambiaron después y no se tocan: ${cambiaronDespues.length} · ya no existen: ${noExisten.length}`);
  const ruta = guardar(`${NOMBRE}-revertir`, { aplicado: APLICAR, destino, respaldo: rutaRespaldo, revertidos, yaEstaban, cambiaronDespues, noExisten });
  console.log(`Informe: ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió. Repite con --aplicar.');
}

console.log(`${APLICAR ? 'APLICAR' : 'DRY-RUN'} · ${REVERTIR ? 'revertir' : QUITAR ? 'migrar (quitar retirados)' : 'migrar (aditivo)'} · ${destino}`);
if (REVERTIR) await revertir(REVERTIR);
else await migrar();
