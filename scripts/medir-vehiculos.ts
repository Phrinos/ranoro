// Mide (SOLO LECTURA) lo que hace falta para decidir la limpieza de vehículos y de la flotilla retirada (Corte 7 del
// plan durango-carroceria): campos solo-flotilla en `vehicles`, placas (vacías, sin normalizar, duplicadas), marcas
// que difieren solo en mayúsculas, órdenes huérfanas, `vehicleData`, `systemStats/vehicles`, el tamaño de las
// colecciones de flotilla, si el cron `generateDailyRentalCharges` sigue vivo y qué rol conserva el acceso a
// /vehiculos y a la agenda.
// Imprime conteos agregados; nunca nombres, teléfonos, direcciones, montos individuales ni ids de documentos. Las
// marcas y los nombres de rol sí se imprimen (no son de personas); las placas, solo como patrón («AAA-999»).
// Uso:
//   node scripts/medir-vehiculos.ts            → producción (projectId de .firebaserc, llave de .env.local)
//   con FIRESTORE_EMULATOR_HOST + GCLOUD_PROJECT=demo-* → el emulador
// No escribe nada en Firestore: no hay modo --aplicar. Deja un informe JSON (solo agregados) en ~/ranoro-informes/
// (o RANORO_INFORMES_DIR), fuera del repo.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { FieldPath, getFirestore, Timestamp, type CollectionReference, type DocumentData, type Firestore, type Query, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import type * as Permissions from '../src/lib/permissions';
import type * as Plate from '../src/lib/vehicles/plate';
import type * as VehiclePermissions from '../src/lib/vehicles/permissions';

// node no resuelve el alias '@/' ni imports sin extensión: los módulos compartidos se cargan por URL (no tienen imports).
const { normalizePlate } = (await import(new URL('../src/lib/vehicles/plate.ts', import.meta.url).href)) as typeof Plate;
const { ALL_PERMISSIONS, RETIRED_FLEET_PERMISSIONS } = (await import(new URL('../src/lib/permissions.ts', import.meta.url).href)) as typeof Permissions;
const { vehicleAccess } = (await import(new URL('../src/lib/vehicles/permissions.ts', import.meta.url).href)) as typeof VehiclePermissions;

const NOMBRE = 'medir-vehiculos';
const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PAGINA = 1000;
const TZ = 'America/Mexico_City';

const CAMPOS_FLOTILLA = ['isFleetVehicle', 'purchasePrice', 'dailyRentalCost', 'gpsCost', 'insuranceCost', 'adminCost', 'assignedDriverId', 'assignedDriverName', 'ownerLicence', 'ownerAddress', 'fineChecks', 'paperwork', 'documents'] as const;
const COLECCIONES_FLOTILLA = ['drivers', 'rentalPayments', 'dailyRentalCharges', 'manualDebts', 'ownerWithdrawals', 'vehicleExpenses', 'fleetMonthlyBalances'] as const;
const TIPOS_CAJA_FLOTILLA = ['Flotilla', 'GastoVehiculo', 'RetiroSocio', 'OwnerWithdrawal'] as const;
// El gate de la agenda (src/app/(app)/agenda/page.tsx) acepta cualquiera de estos; vive en un .tsx que node no importa.
const PERMISOS_AGENDA = ['agenda:view', 'services:view', 'services:create'] as const;

function abortar(mensaje: string): never {
  console.error(`${NOMBRE}: ${mensaje}`);
  process.exit(1);
}

if (process.argv.length > 2) abortar(`no acepta argumentos (llegó ${process.argv.slice(2).join(' ')}): es solo lectura`);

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

function iniciar(): { db: Firestore; destino: string } {
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const projectId = process.env.GCLOUD_PROJECT ?? '';
    if (!projectId.startsWith('demo-')) abortar(`con emulador, GCLOUD_PROJECT debe ser demo-* (llegó "${projectId}")`);
    initializeApp({ projectId });
    return { db: getFirestore(), destino: `emulador ${process.env.FIRESTORE_EMULATOR_HOST} (${projectId})` };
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
  return { db: getFirestore(), destino: `producción (${projectId}), solo lectura` };
}

const dirInformes = resolve(process.env.RANORO_INFORMES_DIR || join(homedir(), 'ranoro-informes'));
if (dirInformes === RAIZ || dirInformes.startsWith(RAIZ + sep)) abortar(`los informes no van dentro del repo (${dirInformes})`);

const { db, destino } = iniciar();

type Conteo = Record<string, number>;
const sumar = (c: Conteo, k: string, n = 1) => { c[k] = (c[k] ?? 0) + n; };
const contar = async (q: Query) => (await q.count().get()).data().count;

async function leerTodos(col: CollectionReference, campos: string[]): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const out: QueryDocumentSnapshot<DocumentData>[] = [];
  let ultimo: QueryDocumentSnapshot<DocumentData> | undefined;
  for (;;) {
    let q = col.orderBy(FieldPath.documentId()).select(...campos).limit(PAGINA);
    if (ultimo) q = q.startAfter(ultimo);
    const snap = await q.get();
    out.push(...snap.docs);
    if (snap.size < PAGINA) return out;
    ultimo = snap.docs[snap.docs.length - 1];
  }
}

const conValor = (v: unknown) =>
  !(v === null || v === undefined || v === '' || v === false || v === 0 ||
    (Array.isArray(v) && v.length === 0) ||
    (typeof v === 'object' && !Array.isArray(v) && !(v instanceof Timestamp) && Object.keys(v as object).length === 0));

// Forma de una placa sin la placa: letra mayúscula → A, minúscula → a, dígito → 9; separadores tal cual.
const patronDePlaca = (p: string) =>
  [...p].map((c) => (/\p{Lu}/u.test(c) ? 'A' : /\p{Ll}/u.test(c) ? 'a' : /\p{Nd}/u.test(c) ? '9' : /\s/u.test(c) && c !== ' ' ? '⎵' : c)).join('');

const diaMx = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

function imprimir(titulo: string, c: Conteo) {
  const filas = Object.entries(c).sort((a, b) => b[1] - a[1]);
  console.log(`  ${titulo}:${filas.length ? '' : ' (ninguno)'}`);
  for (const [k, n] of filas) console.log(`    ${k}: ${n}`);
}

const informe: Record<string, unknown> = { destino, medido: new Date().toISOString() };

async function vehiculos() {
  const col = db.collection('vehicles');
  const total = await contar(col);
  const flotillaServidor = await contar(col.where('isFleetVehicle', '==', true));
  const docs = await leerTodos(col, ['licensePlate', 'make', 'ownerName', 'ownerId', ...CAMPOS_FLOTILLA]);

  const presentes: Conteo = {};
  const conDato: Conteo = {};
  let conAlguno = 0, conOwnerId = 0, sinOwnerName = 0;
  const placaVacia: Conteo = {};
  let placaDistinta = 0;
  const patrones: Conteo = {};
  const porNormalizada = new Map<string, string[]>();
  const porMarca = new Map<string, Conteo>();
  const flotillaIds = new Set<string>();
  for (const d of docs) {
    const v = d.data();
    let alguno = false;
    for (const c of CAMPOS_FLOTILLA) {
      if (!(c in v)) continue;
      alguno = true;
      sumar(presentes, c);
      if (conValor(v[c])) sumar(conDato, c);
    }
    if (alguno) conAlguno++;
    if (v.isFleetVehicle === true) flotillaIds.add(d.id);
    if ('ownerId' in v) conOwnerId++;
    if (typeof v.ownerName !== 'string' || !v.ownerName.trim()) sinOwnerName++;

    const lp = v.licensePlate;
    const norm = normalizePlate(lp);
    if (!norm) sumar(placaVacia, lp === undefined || lp === null ? 'ausente o null' : typeof lp !== 'string' ? 'no es texto' : lp.trim() ? 'sin letras ni dígitos' : 'texto vacío');
    else {
      if (lp !== norm) {
        placaDistinta++;
        sumar(patrones, `«${patronDePlaca(String(lp))}»`);
      }
      // Con la comparación vieja (trim + mayúsculas) se sabe qué duplicados solo aparecen al normalizar.
      const lista = porNormalizada.get(norm) ?? [];
      lista.push(String(lp).trim().toUpperCase());
      porNormalizada.set(norm, lista);
    }
    if (typeof v.make === 'string' && v.make.trim()) {
      const clave = v.make.trim().toLowerCase();
      const variantes = porMarca.get(clave) ?? {};
      sumar(variantes, v.make.trim());
      porMarca.set(clave, variantes);
    }
  }

  let grupos = 0, sobrantes = 0, soloAlNormalizar = 0;
  for (const claves of porNormalizada.values()) {
    if (claves.length < 2) continue;
    grupos++;
    sobrantes += claves.length - 1;
    if (new Set(claves).size === claves.length) soloAlNormalizar++;
  }
  const marcasConVariantes = [...porMarca.entries()].filter(([, v]) => Object.keys(v).length > 1);
  const vehiculosEnMarcasConVariantes = marcasConVariantes.reduce((n, [, v]) => n + Object.values(v).reduce((a, b) => a + b, 0), 0);

  console.log(`vehicles (count del servidor): ${total} · leídos: ${docs.length}`);
  console.log(`  isFleetVehicle == true: ${flotillaServidor} (count del servidor) · ${flotillaIds.size} (leídos)`);
  console.log(`  con algún campo solo-flotilla: ${conAlguno}`);
  console.log('  por campo (presente · con valor distinto de null/vacío/0/false):');
  for (const c of CAMPOS_FLOTILLA) console.log(`    ${c}: ${presentes[c] ?? 0} · ${conDato[c] ?? 0}`);
  console.log(`  con campo ownerId: ${conOwnerId} · sin ownerName: ${sinOwnerName}`);
  const vacias = Object.values(placaVacia).reduce((a, b) => a + b, 0);
  console.log(`  placa vacía: ${vacias}`);
  if (vacias) imprimir('placa vacía por causa', placaVacia);
  console.log(`  placa guardada distinta de su forma normalizada: ${placaDistinta}`);
  if (placaDistinta) imprimir('forma de esas placas (A mayúscula, a minúscula, 9 dígito; separadores tal cual)', patrones);
  console.log(`  placas duplicadas (por placa normalizada): ${grupos} grupos · ${sobrantes} registros sobrantes · ${soloAlNormalizar} grupos que solo aparecen al normalizar (con trim + mayúsculas no chocaban)`);
  console.log(`  marcas que difieren solo en mayúsculas: ${marcasConVariantes.length} marcas · ${vehiculosEnMarcasConVariantes} vehículos en ellas`);
  for (const [, v] of marcasConVariantes.sort((a, b) => Object.values(b[1]).reduce((x, y) => x + y, 0) - Object.values(a[1]).reduce((x, y) => x + y, 0)).slice(0, 25)) {
    console.log(`    ${Object.entries(v).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (${n})`).join(' · ')}`);
  }
  if (marcasConVariantes.length > 25) console.log(`    … y ${marcasConVariantes.length - 25} más (en el informe)`);

  informe.vehicles = {
    total, leidos: docs.length, isFleetVehicleTrue: flotillaServidor, conAlgunCampoFlotilla: conAlguno, presentes, conDato, conOwnerId, sinOwnerName,
    placaVacia, placaDistintaDeNormalizada: placaDistinta, patronesDePlacaDistinta: patrones, duplicadas: { grupos, sobrantes, soloAlNormalizar },
    marcasConVariantes: marcasConVariantes.map(([, v]) => v),
  };
  return { ids: new Set(docs.map((d) => d.id)), flotillaIds };
}

async function ordenes(ids: Set<string>, flotillaIds: Set<string>) {
  const col = db.collection('serviceRecords');
  const total = await contar(col);
  const docs = await leerTodos(col, ['vehicleId']);
  const ordenesPorVehiculo = new Map<string, number>();
  let sinVehicleId = 0, huerfanas = 0, deFlotilla = 0;
  for (const d of docs) {
    const vid = d.get('vehicleId') as unknown;
    if (typeof vid !== 'string' || !vid) { sinVehicleId++; continue; }
    ordenesPorVehiculo.set(vid, (ordenesPorVehiculo.get(vid) ?? 0) + 1);
    if (!ids.has(vid)) huerfanas++;
    if (flotillaIds.has(vid)) deFlotilla++;
  }
  const flotillaConOrdenes = [...flotillaIds].filter((id) => ordenesPorVehiculo.has(id)).length;
  const sinOrdenes = [...ids].filter((id) => !ordenesPorVehiculo.has(id)).length;
  const vehiculosInexistentes = [...ordenesPorVehiculo.keys()].filter((id) => !ids.has(id)).length;
  console.log(`serviceRecords (count del servidor): ${total} · leídas: ${docs.length}`);
  console.log(`  vehículos de flotilla con órdenes: ${flotillaConOrdenes} de ${flotillaIds.size} (${deFlotilla} órdenes)`);
  console.log(`  órdenes cuyo vehicleId no existe en vehicles: ${huerfanas} (apuntan a ${vehiculosInexistentes} vehículos distintos) · órdenes sin vehicleId: ${sinVehicleId}`);
  console.log(`  vehículos sin ninguna orden: ${sinOrdenes} de ${ids.size}`);
  informe.serviceRecords = { total, leidas: docs.length, flotillaConOrdenes, ordenesDeFlotilla: deFlotilla, huerfanas, vehiculosInexistentes, sinVehicleId, vehiculosSinOrdenes: sinOrdenes };
}

async function catalogoDeModelos() {
  const docs = await leerTodos(db.collection('vehicleData'), ['models']);
  const forma: Conteo = {};
  for (const d of docs) {
    const m = d.get('models') as unknown;
    if (!Array.isArray(m)) { sumar(forma, 'models ausente o no es arreglo'); continue; }
    if (m.length === 0) { sumar(forma, 'arreglo vacío'); continue; }
    const strings = m.some((x) => typeof x === 'string');
    const objetos = m.some((x) => x !== null && typeof x === 'object');
    const otros = m.some((x) => typeof x !== 'string' && (x === null || typeof x !== 'object'));
    sumar(forma, strings && objetos ? 'MEZCLA objetos y strings' : strings ? 'solo strings' : objetos ? 'solo objetos' : 'otro');
    if (otros) sumar(forma, '(con elementos que no son ni string ni objeto)');
  }
  console.log(`vehicleData: ${docs.length} docs`);
  imprimir('forma de models', forma);
  informe.vehicleData = { docs: docs.length, forma };
}

async function estadistica() {
  const [snap] = await db.getAll(db.doc('systemStats/vehicles'), { fieldMask: ['lastUpdated'] });
  const lu = snap.get('lastUpdated') as unknown;
  const fecha = lu instanceof Timestamp ? lu.toDate().toISOString() : typeof lu === 'string' ? lu : null;
  console.log(`systemStats/vehicles: ${snap.exists ? `existe · lastUpdated ${fecha ?? '(sin fecha legible)'}` : 'no existe'}`);
  informe.systemStatsVehicles = { existe: snap.exists, lastUpdated: fecha };
}

async function ultimoCargoDiario(): Promise<string | null> {
  const col = db.collection('dailyRentalCharges');
  const dias: string[] = [];
  // `date` puede ser Timestamp (cron) o texto (datos viejos): un filtro de rango solo trae valores de su mismo tipo.
  const ts = await col.where('date', '>=', Timestamp.fromMillis(0)).orderBy('date', 'desc').limit(1).select('date').get();
  if (!ts.empty) dias.push(diaMx((ts.docs[0].get('date') as Timestamp).toDate()));
  const txt = await col.where('date', '>=', '').orderBy('date', 'desc').limit(1).select('date').get();
  if (!txt.empty) dias.push(String(txt.docs[0].get('date')).slice(0, 10));
  const dk = await col.orderBy('dateKey', 'desc').limit(1).select('dateKey').get();
  if (!dk.empty) dias.push(String(dk.docs[0].get('dateKey')).slice(0, 10));
  return dias.length ? dias.sort().at(-1)! : null;
}

async function flotilla() {
  const tamanos: Conteo = {};
  for (const c of COLECCIONES_FLOTILLA) tamanos[c] = await contar(db.collection(c));
  const ultimo = await ultimoCargoDiario();
  console.log('Colecciones de flotilla (count del servidor):');
  for (const c of COLECCIONES_FLOTILLA) console.log(`  ${c}: ${tamanos[c]}`);
  const hoy = diaMx(new Date());
  console.log(`  dailyRentalCharges más reciente: ${ultimo ?? '(ninguno)'} (hoy en CDMX: ${hoy})${ultimo && ultimo >= diaMx(new Date(Date.now() - 48 * 3600 * 1000)) ? ' → el cron generateDailyRentalCharges SIGUE VIVO' : ''}`);

  const caja: Conteo = {};
  for (const t of TIPOS_CAJA_FLOTILLA) {
    const rel = await contar(db.collection('cashDrawerTransactions').where('relatedType', '==', t));
    const tipo = await contar(db.collection('cashDrawerTransactions').where('type', '==', t));
    if (rel) caja[`relatedType ${t}`] = rel;
    if (tipo) caja[`type ${t}`] = tipo;
  }
  console.log('cashDrawerTransactions de flotilla (se conservan; solo conteo):');
  for (const t of TIPOS_CAJA_FLOTILLA) console.log(`  ${t}: relatedType ${caja[`relatedType ${t}`] ?? 0} · type ${caja[`type ${t}`] ?? 0}`);

  const roles = await leerTodos(db.collection('appRoles'), ['permissions']);
  let rolesConFleet = 0, idsFleet = 0;
  for (const r of roles) {
    const p = r.get('permissions') as unknown;
    const n = Array.isArray(p) ? p.filter((x) => typeof x === 'string' && /^(fleet|rentals|drivers):/.test(x)).length : 0;
    if (n) rolesConFleet++;
    idsFleet += n;
  }
  const auditFlotilla = await contar(db.collection('auditLogs').where('entityType', '==', 'Flotilla'));
  console.log(`appRoles con algún id fleet:*/rentals:*/drivers:*: ${rolesConFleet} de ${roles.length} (ids: ${idsFleet})`);
  console.log(`auditLogs con entityType 'Flotilla': ${auditFlotilla}`);
  informe.flotilla = { tamanos, dailyRentalChargesMasReciente: ultimo, hoyCdmx: hoy, caja, appRolesConFleet: rolesConFleet, appRoles: roles.length, idsFleet, auditLogsFlotilla: auditFlotilla };
}

const sinAcentos = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Espejo de usePermissions: permiso vigente, etiqueta de un permiso vigente o id retirado de la flotilla traducido con
// RETIRED_FLEET_PERMISSIONS. Los otros ids legados (LEGACY_ID_MAP vive en un hook con React) se cuentan aparte.
async function rolesYAcceso() {
  const validos = new Set(ALL_PERMISSIONS.map((p) => p.id));
  const porEtiqueta = new Map(ALL_PERMISSIONS.map((p) => [p.label, p.id]));
  const roles = await leerTodos(db.collection('appRoles'), ['name', 'permissions']);
  const usuarios = await leerTodos(db.collection('users'), ['role', 'isArchived']);
  const activosPorRol: Conteo = {};
  for (const u of usuarios) {
    const r = u.get('role') as unknown;
    if (u.get('isArchived') === true || typeof r !== 'string') continue;
    sumar(activosPorRol, sinAcentos(r));
  }
  const filas: { rol: string; vehiculos: boolean; agenda: boolean; superadmin: boolean; legadosSinResolver: number; usuariosActivos: number }[] = [];
  for (const d of roles) {
    const nombre = typeof d.get('name') === 'string' && String(d.get('name')).trim() ? String(d.get('name')) : '(sin nombre)';
    const crudos = d.get('permissions') as unknown;
    const efectivos = new Set<string>();
    let legadosSinResolver = 0;
    for (const p of Array.isArray(crudos) ? crudos : []) {
      if (typeof p !== 'string') continue;
      if (validos.has(p)) efectivos.add(p);
      else if (porEtiqueta.has(p)) efectivos.add(porEtiqueta.get(p)!);
      else if (Object.hasOwn(RETIRED_FLEET_PERMISSIONS, p)) RETIRED_FLEET_PERMISSIONS[p].forEach((n) => efectivos.add(n));
      else legadosSinResolver++;
    }
    // usePermissions da todos los permisos al usuario cuyo rol es exactamente 'Superadministrador'.
    const superadmin = nombre === 'Superadministrador';
    filas.push({
      rol: nombre,
      vehiculos: superadmin || vehicleAccess(efectivos, nombre).canView,
      agenda: superadmin || PERMISOS_AGENDA.some((p) => efectivos.has(p)),
      superadmin,
      legadosSinResolver,
      usuariosActivos: activosPorRol[sinAcentos(nombre)] ?? 0,
    });
  }
  const conocidos = new Set(filas.map((f) => sinAcentos(f.rol)));
  const sinRol = Object.entries(activosPorRol).filter(([r]) => !conocidos.has(r)).reduce((n, [, c]) => n + c, 0);
  const sn = (b: boolean) => (b ? 'sí' : 'NO');
  console.log('Acceso por rol (vehículos = /vehiculos y /vehiculos/[id] con vehicles:view o vehicles:manage; agenda = agenda:view, services:view o services:create):');
  for (const f of filas) {
    const nota = f.superadmin ? ' (Superadministrador: todos los permisos)' : f.legadosSinResolver && (!f.vehiculos || !f.agenda) ? ` (${f.legadosSinResolver} ids legados sin resolver aquí; la app podría traducir alguno)` : '';
    console.log(`  «${f.rol}»: vehículos ${sn(f.vehiculos)} · agenda ${sn(f.agenda)} · usuarios activos ${f.usuariosActivos}${nota}`);
  }
  console.log(`  usuarios activos cuyo rol no está en appRoles: ${sinRol}`);
  informe.roles = { filas, usuariosActivosSinRol: sinRol };
}

console.log(`${NOMBRE} → ${destino}\n`);
const { ids, flotillaIds } = await vehiculos();
await ordenes(ids, flotillaIds);
await catalogoDeModelos();
await estadistica();
await flotilla();
await rolesYAcceso();

mkdirSync(dirInformes, { recursive: true, mode: 0o700 });
const ruta = join(dirInformes, `${NOMBRE}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
writeFileSync(ruta, JSON.stringify(informe, null, 2), { mode: 0o600 });
chmodSync(ruta, 0o600);
console.log(`\nInforme (solo agregados): ${ruta}`);
