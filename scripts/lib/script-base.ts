// scripts/lib/script-base.ts
// Plomería común de los scripts de mantenimiento (Corte 18): destino fijo (emulador demo-* o el projectId de
// .firebaserc, nunca el default de gcloud), carril protegido, informes fuera del repo y bitácora con el autor estándar.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

export const AUTOR = { uid: 'claudio', name: 'Cambios de Claudio' } as const;
const RAIZ = resolve(fileURLToPath(new URL('../..', import.meta.url)));

export function abortar(nombre: string, mensaje: string): never {
  console.error(`${nombre}: ${mensaje}`);
  process.exit(1);
}

export interface Argumentos {
  aplicar: boolean;
  valores: Record<string, string>;
}

/** Banderas booleanas (`--aplicar`) y con valor (`--limit 5`); cualquier otra cosa aborta. */
export function leerArgumentos(nombre: string, conValor: readonly string[]): Argumentos {
  const args = process.argv.slice(2);
  const valores: Record<string, string> = {};
  let aplicar = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--aplicar') aplicar = true;
    else if (conValor.includes(a)) {
      const v = args[++i];
      if (!v || v.startsWith('--')) abortar(nombre, `${a} necesita un valor`);
      valores[a] = v;
    } else abortar(nombre, `argumento no reconocido: ${a}`);
  }
  return { aplicar, valores };
}

export function enteroPositivo(nombre: string, bandera: string, v: string | undefined): number {
  if (v === undefined) return 0;
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) abortar(nombre, `${bandera} debe ser un entero mayor que 0`);
  return n;
}

export function guardaDeCarril(nombre: string) {
  const declaran = ['.env.development.local', '.env.production.local'].filter((f) => {
    const ruta = join(RAIZ, f);
    return existsSync(ruta) && /^\s*(export\s+)?FIRESTORE_EMULATOR_HOST\s*=\s*\S/m.test(readFileSync(ruta, 'utf8'));
  });
  if (declaran.length === 0) return;
  if (process.env.RANORO_CARRIL_A_PRODUCCION === '1') {
    console.warn(`AVISO: este árbol es un carril (${declaran.join(', ')}), pero RANORO_CARRIL_A_PRODUCCION=1 pide PRODUCCIÓN.`);
    return;
  }
  abortar(nombre, `este árbol es un carril configurado para el emulador (${declaran.join(', ')}). Exporta FIRESTORE_EMULATOR_HOST y GCLOUD_PROJECT=demo-*, o corre el script desde el árbol principal. Para ir a producción desde este carril a propósito: RANORO_CARRIL_A_PRODUCCION=1.`);
}

export function iniciarFirestore(nombre: string): { db: Firestore; destino: string } {
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const projectId = process.env.GCLOUD_PROJECT ?? '';
    if (!projectId.startsWith('demo-')) abortar(nombre, `con emulador, GCLOUD_PROJECT debe ser demo-* (llegó "${projectId}")`);
    initializeApp({ projectId });
    return { db: getFirestore(), destino: `emulador ${process.env.FIRESTORE_EMULATOR_HOST} (${projectId})` };
  }
  guardaDeCarril(nombre);
  const rc = JSON.parse(readFileSync(join(RAIZ, '.firebaserc'), 'utf8')) as { projects?: { default?: string } };
  const projectId = rc.projects?.default;
  if (!projectId) abortar(nombre, '.firebaserc sin projects.default');
  const envLocal = join(RAIZ, '.env.local');
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY && existsSync(envLocal)) process.loadEnvFile(envLocal);
  if (process.env.FIRESTORE_EMULATOR_HOST) abortar(nombre, '.env.local define FIRESTORE_EMULATOR_HOST: destino ambiguo, no sigo');
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) abortar(nombre, 'falta FIREBASE_SERVICE_ACCOUNT_KEY (en el entorno o en .env.local)');
  const sa = JSON.parse(raw) as { project_id?: string };
  if (sa.project_id !== projectId) abortar(nombre, `la llave es de "${sa.project_id}" y .firebaserc dice "${projectId}"`);
  initializeApp({ credential: cert(sa as Parameters<typeof cert>[0]), projectId });
  return { db: getFirestore(), destino: `PRODUCCIÓN (${projectId})` };
}

export function guardarInforme(nombre: string, datos: unknown): string {
  const dir = resolve(process.env.RANORO_INFORMES_DIR || join(homedir(), 'ranoro-informes'));
  if (dir === RAIZ || dir.startsWith(RAIZ + sep)) abortar(nombre, `los informes no van dentro del repo (${dir})`);
  mkdirSync(dir, { recursive: true });
  const ruta = join(dir, `${nombre}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(ruta, JSON.stringify(datos, null, 2));
  return ruta;
}

export async function registrarAuditoria(db: Firestore, entityType: string, actionType: string, description: string): Promise<void> {
  await db.collection('auditLogs').add({
    actionType,
    description,
    entityType,
    userId: AUTOR.uid,
    userName: AUTOR.name,
    userEmail: '',
    createdAt: new Date().toISOString(),
  });
}
