// Mueve sueldo y comisión de `users/{uid}` a `users/{uid}/private/hr` (D26; Corte 15 del plan durango-carroceria).
// El doc de usuario lo lee todo el personal, también el Técnico; el hr solo el staff y el propio usuario. La app ya no
// lee el campo viejo: sin esta copia, la nómina y el personal salen en «—» tras el ship.
//
// Dos pasos, cada uno con simulacro por defecto (solo escribe con --aplicar). Lo corre el dueño, desde el árbol principal:
//   node scripts/migrar-sueldos-hr.ts                                   → SIMULACRO de la copia
//   node scripts/migrar-sueldos-hr.ts --aplicar [--forzar]              → ANTES del ship: copia a private/hr
//   node scripts/migrar-sueldos-hr.ts --borrar-originales               → SIMULACRO del borrado
//   node scripts/migrar-sueldos-hr.ts --borrar-originales --aplicar     → DESPUÉS del ship: borra los campos viejos
//   node scripts/migrar-sueldos-hr.ts --revertir <respaldo.json> [--aplicar]
//                                                                       → deshace lo que escribió esa corrida
//   --ids <uid1,uid2>  limita la corrida a esos usuarios (ensayo acotado antes de la pasada completa)
//
// Copia: por usuario con `monthlySalary` o `commissionRate` en su doc. Sin hr → lo crea con esos valores. Con hr igual
// → nada (idempotente). Con hr distinto → lo reporta y NO lo pisa salvo --forzar. Un valor que las reglas rechazarían
// (sueldo negativo, comisión fuera de 0–100, texto no numérico) se reporta y no se copia: corrígelo a mano. Un número
// guardado como texto ("9000") se copia como número.
// Borrado: quita los dos campos del doc de usuario solo si el hr ya existe y coincide; nunca toca el hr.
// Cada escritura va en una transacción que relee el usuario y su hr (si cambiaron desde el análisis, se salta) junto con
// su entrada de auditLogs. Autor: claudio / Cambios de Claudio.
//
// Emulador (pruebas): exporta FIRESTORE_EMULATOR_HOST=127.0.0.1:<puerto> y GCLOUD_PROJECT=demo-… (los del carril están
// en .env.development.local). RANORO_INFORMES_DIR cambia la carpeta de informes y respaldos (nunca dentro del repo).
//
// Consola e informe: conteos e ids enmascarados; nunca sueldos, nombres ni correos. El respaldo (0600, en
// ~/ranoro-informes/) sí guarda ids completos y los valores de antes: es lo que permite revertir.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, type DocumentData, type DocumentReference, type DocumentSnapshot, type Firestore, type Transaction } from 'firebase-admin/firestore';
import { HR_DOC_ID, HR_SUBCOLLECTION, sameStaffHr, staffHrError, staffHrFromData, type StaffHr } from '../src/lib/hr.ts';

const NOMBRE = 'migrar-sueldos-hr';
const AUTOR = { uid: 'claudio', name: 'Cambios de Claudio' } as const;
const RAIZ = resolve(fileURLToPath(new URL('..', import.meta.url)));
const CAMPOS = ['monthlySalary', 'commissionRate'] as const;
type Campo = (typeof CAMPOS)[number];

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

const { banderas, valores } = leerArgs(['--aplicar', '--forzar', '--borrar-originales'], ['--revertir', '--ids']);
const APLICAR = banderas.has('--aplicar');
const FORZAR = banderas.has('--forzar');
const BORRAR = banderas.has('--borrar-originales');
const REVERTIR = valores.get('--revertir') ?? null;
const IDS = valores.has('--ids') ? [...new Set(valores.get('--ids')!.split(',').map((s) => s.trim()).filter(Boolean))] : null;
if (IDS && IDS.length === 0) abortar('--ids necesita al menos un id');
if (FORZAR && BORRAR) abortar('--forzar es de la copia; no se combina con --borrar-originales');
if (REVERTIR && (FORZAR || BORRAR || IDS)) abortar('--revertir solo se combina con --aplicar');
const MODO: 'copiar' | 'borrar' = BORRAR ? 'borrar' : 'copiar';

function proyectoDeFirebaserc(): string {
  const rc = JSON.parse(readFileSync(join(RAIZ, '.firebaserc'), 'utf8')) as { projects?: { default?: string } };
  const id = rc.projects?.default;
  if (!id) abortar('.firebaserc sin projects.default');
  return id;
}

// Un carril (scripts/dev/carril.sh) declara el emulador en estos archivos. Sin FIRESTORE_EMULATOR_HOST exportada, el
// script cargaría .env.local e iría a PRODUCCIÓN creyendo hablar con el emulador: se aborta antes de leer la llave.
function guardaDeCarril() {
  const declaran = ['.env.development.local', '.env.production.local'].filter((f) => {
    const ruta = join(RAIZ, f);
    return existsSync(ruta) && /^\s*(export\s+)?FIRESTORE_EMULATOR_HOST\s*=\s*\S/m.test(readFileSync(ruta, 'utf8'));
  });
  if (declaran.length === 0) return;
  if (process.env.RANORO_CARRIL_A_PRODUCCION === '1') {
    console.warn(`AVISO: este árbol es un carril (${declaran.join(', ')}), pero RANORO_CARRIL_A_PRODUCCION=1 pide PRODUCCIÓN.`);
    return;
  }
  abortar(`este árbol es un carril configurado para el emulador (${declaran.join(', ')} declara FIRESTORE_EMULATOR_HOST). Exporta FIRESTORE_EMULATOR_HOST y GCLOUD_PROJECT=demo-*, o corre el script desde el árbol principal. Para ir a producción desde este carril a propósito: RANORO_CARRIL_A_PRODUCCION=1.`);
}

function iniciar(): { db: Firestore; destino: string; proyecto: string } {
  const fsEmu = process.env.FIRESTORE_EMULATOR_HOST;
  if (fsEmu) {
    const projectId = process.env.GCLOUD_PROJECT ?? '';
    if (!projectId.startsWith('demo-')) abortar(`con emulador, GCLOUD_PROJECT debe ser demo-* (llegó "${projectId}")`);
    return { db: getFirestore(initializeApp({ projectId })), destino: `emulador ${fsEmu} (${projectId})`, proyecto: projectId };
  }
  guardaDeCarril();
  const projectId = proyectoDeFirebaserc();
  const envLocal = join(RAIZ, '.env.local');
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY && existsSync(envLocal)) process.loadEnvFile(envLocal);
  if (process.env.FIRESTORE_EMULATOR_HOST) abortar('.env.local define un emulador: destino ambiguo, no sigo');
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) abortar('falta FIREBASE_SERVICE_ACCOUNT_KEY (en el entorno o en .env.local)');
  const sa = JSON.parse(raw) as { project_id?: string };
  if (sa.project_id !== projectId) abortar(`la llave es de "${sa.project_id}" y .firebaserc dice "${projectId}"`);
  const app = initializeApp({ credential: cert(sa as Parameters<typeof cert>[0]), projectId });
  return { db: getFirestore(app), destino: `PRODUCCIÓN (${projectId})`, proyecto: projectId };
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
const errorCorto = (e: unknown) => (e instanceof Error ? e.message.split('\n')[0] : String(e));
const enmascarar = (id: string) => (id.length <= 6 ? '*'.repeat(id.length) : `${id.slice(0, 3)}…${id.slice(-2)}`);
const userRef = (id: string) => db.collection('users').doc(id);
const hrRef = (id: string) => userRef(id).collection(HR_SUBCOLLECTION).doc(HR_DOC_ID);

// ── Análisis ────────────────────────────────────────────────────────────────────────────────────────────────────────

type Estado = 'copiar' | 'yaCopiado' | 'distinto' | 'invalido' | 'soloHr' | 'sinSueldo';
const ESTADOS: Estado[] = ['copiar', 'yaCopiado', 'distinto', 'invalido', 'soloHr', 'sinSueldo'];

/** Valor viejo tal como está en el doc: `existia` distingue un campo ausente de uno en null. */
type Previo = { existia: boolean; valor?: unknown };

interface Analisis {
  id: string;
  estado: Estado;
  previos: Record<Campo, Previo>;
  /** Lo que se copiaría al hr (null si el campo viejo es inválido). */
  copia: StaffHr | null;
  hr: StaffHr | null;
  convertidosDeTexto: number;
}

function numeroViejo(v: unknown): { ok: true; valor: number | null; texto: boolean } | { ok: false } {
  if (v === undefined || v === null || v === '') return { ok: true, valor: null, texto: false };
  if (typeof v === 'number') return Number.isFinite(v) ? { ok: true, valor: v, texto: false } : { ok: false };
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v.trim()))) return { ok: true, valor: Number(v.trim()), texto: true };
  return { ok: false };
}

function analizar(id: string, user: DocumentData | undefined, hrSnap: DocumentSnapshot): Analisis {
  const data = user ?? {};
  const previos = Object.fromEntries(CAMPOS.map((c) => [c, Object.hasOwn(data, c) ? { existia: true, valor: data[c] } : { existia: false }])) as Record<Campo, Previo>;
  const hr = hrSnap.exists ? staffHrFromData(hrSnap.data()) : null;
  const tieneViejo = CAMPOS.some((c) => previos[c].existia);
  const base = { id, previos, hr, copia: null, convertidosDeTexto: 0 };
  if (!tieneViejo) return { ...base, estado: hrSnap.exists ? 'soloHr' : 'sinSueldo' };
  const sueldo = numeroViejo(data.monthlySalary);
  const comision = numeroViejo(data.commissionRate);
  if (!sueldo.ok || !comision.ok) return { ...base, estado: 'invalido' };
  const copia: StaffHr = { monthlySalary: sueldo.valor, commissionRate: comision.valor };
  const convertidosDeTexto = Number(sueldo.texto) + Number(comision.texto);
  if (staffHrError(copia)) return { ...base, estado: 'invalido', convertidosDeTexto };
  if (!hrSnap.exists) return { ...base, copia, convertidosDeTexto, estado: 'copiar' };
  return { ...base, copia, convertidosDeTexto, estado: sameStaffHr(hr, copia) ? 'yaCopiado' : 'distinto' };
}

async function leerUsuarios(): Promise<Map<string, DocumentData | undefined>> {
  const usuarios = new Map<string, DocumentData | undefined>();
  if (IDS) {
    const snaps = await db.getAll(...IDS.map(userRef), { fieldMask: [...CAMPOS] });
    for (const s of snaps) usuarios.set(s.id, s.exists ? s.data() : undefined);
  } else {
    const snap = await db.collection('users').select(...CAMPOS).get();
    for (const d of snap.docs) usuarios.set(d.id, d.data());
  }
  return usuarios;
}

async function conteosServidor() {
  const users = db.collection('users');
  const [total, conSueldo, conComision] = await Promise.all([
    users.count().get(),
    users.where('monthlySalary', '!=', null).count().get(),
    users.where('commissionRate', '!=', null).count().get(),
  ]);
  return { users: total.data().count, conMonthlySalary: conSueldo.data().count, conCommissionRate: conComision.data().count };
}

async function analizarTodo(titulo: string) {
  const [servidor, usuarios] = await Promise.all([conteosServidor(), leerUsuarios()]);
  const ids = [...usuarios.keys()];
  const hrSnaps = ids.length ? await db.getAll(...ids.map(hrRef)) : [];
  const lista = ids.map((id, i) => analizar(id, usuarios.get(id), hrSnaps[i]));
  const faltan = IDS ? IDS.filter((id) => usuarios.get(id) === undefined) : [];
  const porEstado = Object.fromEntries(ESTADOS.map((e) => [e, lista.filter((a) => a.estado === e).length])) as Record<Estado, number>;
  const resumen = {
    servidor,
    alcance: IDS ? `--ids (${IDS.length})` : 'todos los usuarios',
    leidos: lista.length,
    porEstado,
    convertidosDeTexto: lista.reduce((n, a) => n + a.convertidosDeTexto, 0),
    distinto: lista.filter((a) => a.estado === 'distinto').map((a) => enmascarar(a.id)),
    invalido: lista.filter((a) => a.estado === 'invalido').map((a) => enmascarar(a.id)),
    sinDocDeUsuario: faltan.map(enmascarar),
  };
  const e = porEstado;
  console.log(`${titulo}: users en el servidor ${servidor.users} (con monthlySalary no nulo ${servidor.conMonthlySalary} · con commissionRate no nulo ${servidor.conCommissionRate}) · alcance ${resumen.alcance} · leídos ${lista.length}`);
  console.log(`   por copiar ${e.copiar} · ya copiados (campo viejo = hr) ${e.yaCopiado} · hr distinto ${e.distinto} · valor inválido ${e.invalido} · solo hr (ya limpios) ${e.soloHr} · sin sueldo ni hr ${e.sinSueldo}`);
  if (resumen.convertidosDeTexto) console.log(`   valores guardados como texto que se copian como número: ${resumen.convertidosDeTexto}`);
  if (resumen.distinto.length) console.log(`   hr distinto del campo viejo (no se pisa${FORZAR ? '; --forzar lo pisa' : ' sin --forzar'}): [${resumen.distinto.join(', ')}]`);
  if (resumen.invalido.length) console.log(`   valor que las reglas rechazarían (no se copia ni se borra; corrígelo a mano): [${resumen.invalido.join(', ')}]`);
  if (faltan.length) console.log(`   ids sin doc de usuario: [${resumen.sinDocDeUsuario.join(', ')}]`);
  return { lista, resumen };
}

// ── Respaldo y escritura ────────────────────────────────────────────────────────────────────────────────────────────

interface EntradaRespaldo {
  id: string;
  estado: Estado;
  previos: Record<Campo, Previo>;
  hrAntes: StaffHr | null;
  /** Lo que el script dejó en el hr (copia) o null (borrado). */
  hrEscrito: StaffHr | null;
  intentado: boolean;
  escrito: boolean;
}

interface Respaldo {
  script: string;
  formato: number;
  destino: string;
  proyecto: string;
  creado: string;
  modo: 'copiar' | 'borrar';
  aplicado: boolean;
  forzar: boolean;
  usuarios: EntradaRespaldo[];
}

const auditoria = (id: string, description: string) => ({
  actionType: 'Editar',
  description,
  entityType: 'Usuario',
  entityId: id,
  userId: AUTOR.uid,
  userName: AUTOR.name,
  userEmail: '',
  createdAt: new Date().toISOString(),
});

const hrDatos = (hr: StaffHr) => ({
  monthlySalary: hr.monthlySalary,
  commissionRate: hr.commissionRate,
  updatedAt: FieldValue.serverTimestamp(),
  updatedByUid: AUTOR.uid,
  updatedByName: AUTOR.name,
});

/** Relee usuario y hr dentro de la transacción y devuelve el análisis de ese instante. */
async function releer(tx: Transaction, id: string): Promise<{ a: Analisis; refs: [DocumentReference, DocumentReference] }> {
  const [u, h] = await tx.getAll(userRef(id), hrRef(id));
  return { a: analizar(id, u.exists ? u.data() : undefined, h), refs: [u.ref, h.ref] };
}

async function migrar() {
  const antes = await analizarTodo('ANTES');
  const elegibles = antes.lista.filter((a) =>
    MODO === 'copiar' ? a.estado === 'copiar' || (FORZAR && a.estado === 'distinto') : a.estado === 'yaCopiado',
  );
  if (MODO === 'borrar') {
    const bloquean = antes.resumen.porEstado.copiar + antes.resumen.porEstado.distinto + antes.resumen.porEstado.invalido;
    if (bloquean) console.log(`   AVISO: ${bloquean} usuario(s) conservan el campo viejo porque su hr no coincide (por copiar, distinto o inválido): corre primero la copia o corrígelos.`);
  }
  const respaldo: Respaldo = {
    script: NOMBRE,
    formato: 1,
    destino,
    proyecto,
    creado: new Date().toISOString(),
    modo: MODO,
    aplicado: APLICAR,
    forzar: FORZAR,
    usuarios: elegibles.map((a) => ({ id: a.id, estado: a.estado, previos: a.previos, hrAntes: a.hr, hrEscrito: MODO === 'copiar' ? a.copia : null, intentado: false, escrito: false })),
  };
  const accion = MODO === 'copiar' ? 'copiar a private/hr' : 'borrar monthlySalary y commissionRate del doc de usuario';
  console.log(`Plan: ${elegibles.length} usuario(s) a ${accion}${elegibles.length ? `: [${elegibles.map((a) => enmascarar(a.id)).join(', ')}]` : ''}`);
  // El respaldo se escribe antes de la primera escritura y tras cada una: si el proceso muere, la reversa ya tiene con qué.
  const rutaRespaldo = guardar(`${NOMBRE}-respaldo`, respaldo);
  const reescribir = () => writeFileSync(rutaRespaldo, JSON.stringify(respaldo, null, 2), { mode: 0o600 });

  const saltados: string[] = [];
  if (APLICAR) {
    for (const entrada of respaldo.usuarios) {
      entrada.intentado = true;
      reescribir();
      try {
        const hecho = await db.runTransaction(async (tx) => {
          const { a, refs } = await releer(tx, entrada.id);
          const [uRef, hRef] = refs;
          if (MODO === 'copiar') {
            const sigue = a.estado === 'copiar' || (FORZAR && a.estado === 'distinto');
            if (!sigue || !a.copia || !sameStaffHr(a.copia, entrada.hrEscrito) || !sameStaffHr(a.hr, entrada.hrAntes)) return false;
            tx.set(hRef, hrDatos(a.copia));
            tx.create(db.collection('auditLogs').doc(), auditoria(entrada.id, `Copió sueldo y comisión del doc de usuario a private/hr${a.estado === 'distinto' ? ' (pisó un hr distinto con --forzar)' : ''} (scripts/migrar-sueldos-hr.ts).`));
          } else {
            if (a.estado !== 'yaCopiado') return false;
            tx.update(uRef, { monthlySalary: FieldValue.delete(), commissionRate: FieldValue.delete(), updatedByUid: AUTOR.uid, updatedByName: AUTOR.name });
            tx.create(db.collection('auditLogs').doc(), auditoria(entrada.id, 'Borró monthlySalary y commissionRate del doc de usuario; siguen en private/hr (scripts/migrar-sueldos-hr.ts --borrar-originales).'));
          }
          return true;
        });
        entrada.escrito = hecho;
        if (!hecho) saltados.push(enmascarar(entrada.id));
      } catch (e) {
        saltados.push(enmascarar(entrada.id));
        console.warn(`   ${enmascarar(entrada.id)}: no se escribió (${errorCorto(e)})`);
      }
      reescribir();
    }
  }

  const despues = await analizarTodo('DESPUÉS (relectura)');
  const escritos = respaldo.usuarios.filter((u) => u.escrito).length;
  console.log(`Escritos: ${escritos} · saltados (cambiaron desde el análisis o fallaron): ${saltados.length}${saltados.length ? ` [${saltados.join(', ')}]` : ''}`);
  const ruta = guardar(NOMBRE, { aplicado: APLICAR, modo: MODO, forzar: FORZAR, destino, antes: antes.resumen, despues: despues.resumen, plan: elegibles.length, escritos, saltados, respaldo: rutaRespaldo });
  console.log(`Respaldo: ${rutaRespaldo}`);
  console.log(`Informe: ${ruta}`);
  if (!APLICAR) console.log(`Nada se escribió (SIMULACRO). Repite con --aplicar.`);
  else if (escritos) console.log(`Reversa: node scripts/migrar-sueldos-hr.ts --revertir ${rutaRespaldo} --aplicar`);
}

// ── Reversa ─────────────────────────────────────────────────────────────────────────────────────────────────────────

async function revertir(rutaRespaldo: string) {
  const r = JSON.parse(readFileSync(rutaRespaldo, 'utf8')) as Partial<Respaldo>;
  if (r.script !== NOMBRE || r.formato !== 1 || !Array.isArray(r.usuarios) || (r.modo !== 'copiar' && r.modo !== 'borrar')) {
    abortar(`ese archivo no es un respaldo de ${NOMBRE}`);
  }
  if (r.destino !== destino) abortar(`el respaldo es de "${String(r.destino)}" y este destino es "${destino}"`);
  if (!r.aplicado) console.log('   El respaldo es de un simulacro: no escribió nada, así que no hay qué revertir.');
  const modo = r.modo;
  let revertidos = 0;
  const cambiaron: string[] = [];
  for (const u of r.usuarios) {
    if (!u.escrito) continue;
    try {
      const hecho = await db.runTransaction(async (tx) => {
        const [uSnap, hSnap] = await tx.getAll(userRef(u.id), hrRef(u.id));
        if (modo === 'copiar') {
          // Solo si el hr sigue con lo que escribió el script: una edición posterior del Superadministrador manda.
          const hr = hSnap.exists ? staffHrFromData(hSnap.data()) : null;
          if (!hSnap.exists || !sameStaffHr(hr, u.hrEscrito) || hSnap.get('updatedByUid') !== AUTOR.uid) return false;
          if (APLICAR) {
            if (u.hrAntes) tx.set(hSnap.ref, hrDatos(u.hrAntes));
            else tx.delete(hSnap.ref);
            tx.create(db.collection('auditLogs').doc(), auditoria(u.id, `Revirtió la copia de sueldo y comisión a private/hr (scripts/migrar-sueldos-hr.ts --revertir).`));
          }
          return true;
        }
        // Borrado: se restauran los campos viejos solo si el doc sigue sin ellos.
        const data = uSnap.exists ? uSnap.data() ?? {} : null;
        if (!data || CAMPOS.some((c) => Object.hasOwn(data, c))) return false;
        if (APLICAR) {
          const restaura: DocumentData = { updatedByUid: AUTOR.uid, updatedByName: AUTOR.name };
          for (const c of CAMPOS) if (u.previos[c]?.existia) restaura[c] = u.previos[c].valor ?? null;
          tx.update(uSnap.ref, restaura);
          tx.create(db.collection('auditLogs').doc(), auditoria(u.id, 'Revirtió el borrado de monthlySalary y commissionRate del doc de usuario (scripts/migrar-sueldos-hr.ts --revertir).'));
        }
        return true;
      });
      if (hecho) revertidos++;
      else cambiaron.push(enmascarar(u.id));
    } catch (e) {
      cambiaron.push(enmascarar(u.id));
      console.warn(`   ${enmascarar(u.id)}: no se revirtió (${errorCorto(e)})`);
    }
  }
  console.log(`Reversa (${modo}): ${APLICAR ? 'revertidos' : 'se revertirían'} ${revertidos} · cambiaron después o fallaron (no se tocan): ${cambiaron.length}${cambiaron.length ? ` [${cambiaron.join(', ')}]` : ''}`);
  const ruta = guardar(`${NOMBRE}-reversa`, { aplicado: APLICAR, respaldo: rutaRespaldo, modo, revertidos, cambiaron });
  console.log(`Informe: ${ruta}`);
  if (!APLICAR) console.log('Nada se escribió (SIMULACRO). Repite con --aplicar.');
}

console.log(`${APLICAR ? 'APLICAR' : 'SIMULACRO'} · ${REVERTIR ? 'revertir' : MODO === 'copiar' ? `copiar a private/hr${FORZAR ? ' (--forzar)' : ''}` : 'borrar originales'} · ${destino}`);
if (REVERTIR) await revertir(REVERTIR);
else await migrar();
