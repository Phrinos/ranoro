// src/lib/services/range-query.ts
// Lecturas por rango de fechas para los reportes de dinero. Las fechas del taller se guardan como ISO (string), pero
// puede haber documentos viejos con Timestamp: se consultan los dos tipos y se unen. El rango de strings se abre un día
// por lado (un 'yyyy-MM-dd' suelto ordena antes que el ISO de su propio día) y luego se filtra exacto en CDMX.
import {
  collection,
  getDocsFromServer,
  onSnapshot,
  query,
  Timestamp,
  where,
  type Query,
  type QuerySnapshot,
} from 'firebase/firestore';
import { db } from '../firebaseClient';
import { isInRange, parseAnyDate, type DateRange } from '../date-mx';

export type DocWithId = Record<string, unknown> & { id: string };

export interface LiveMeta {
  /** Ya llegó al menos una respuesta de cada consulta. */
  loaded: boolean;
  /** Alguna respuesta vino solo de la caché local (todavía no confirmada por el servidor). */
  fromCache: boolean;
  error: Error | null;
}

export const LIVE_META_LOADING: LiveMeta = { loaded: false, fromCache: true, error: null };

const DAY_MS = 24 * 60 * 60 * 1000;

function rangeQueries(collectionName: string, field: string, range: DateRange): Query[] {
  const col = collection(db, collectionName);
  const wideStart = new Date(range.start.getTime() - DAY_MS).toISOString();
  const wideEnd = new Date(range.end.getTime() + DAY_MS).toISOString();
  return [
    query(col, where(field, '>=', wideStart), where(field, '<', wideEnd)),
    query(col, where(field, '>=', Timestamp.fromDate(range.start)), where(field, '<', Timestamp.fromDate(range.end))),
  ];
}

function mergeInRange(snaps: readonly (QuerySnapshot | null)[], field: string, range: DateRange): DocWithId[] {
  const byId = new Map<string, DocWithId>();
  for (const snap of snaps) {
    snap?.docs.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      if (isInRange(parseAnyDate(data[field]), range)) byId.set(d.id, { ...data, id: d.id });
    });
  }
  return [...byId.values()];
}

/** Escucha en vivo los documentos de `collectionName` cuyo `field` cae en el rango (CDMX). */
export function subscribeDateRange(
  collectionName: string,
  field: string,
  range: DateRange,
  onChange: (docs: DocWithId[], meta: LiveMeta) => void,
): () => void {
  const queries = rangeQueries(collectionName, field, range);
  const snaps: (QuerySnapshot | null)[] = queries.map(() => null);
  let error: Error | null = null;

  const emit = () => {
    const loaded = snaps.every((s) => s !== null) || error !== null;
    const fromCache = snaps.some((s) => s === null || s.metadata.fromCache);
    onChange(mergeInRange(snaps, field, range), { loaded, fromCache, error });
  };

  const unsubs = queries.map((q, i) =>
    onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => {
        snaps[i] = snap;
        emit();
      },
      (err) => {
        console.warn(`[range-query] ${collectionName}.${field}:`, err.message);
        error = err;
        emit();
      },
    ),
  );
  return () => unsubs.forEach((u) => u());
}

/** Lee el rango directo del servidor (sin caché). Lanza si no hay conexión o permiso: nunca devuelve una lista parcial. */
export async function fetchDateRangeFromServer(collectionName: string, field: string, range: DateRange): Promise<DocWithId[]> {
  const snaps = await Promise.all(rangeQueries(collectionName, field, range).map((q) => getDocsFromServer(q)));
  return mergeInRange(snaps, field, range);
}
