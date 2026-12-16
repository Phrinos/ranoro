export const DEFAULT_DATE_SORT_KEYS: readonly string[] = ['serviceDate', 'deliveryDateTime'];

export function isDateSortKey(sortKey: string, dateSortKeys: readonly string[] = DEFAULT_DATE_SORT_KEYS): boolean {
  return dateSortKeys.includes(sortKey);
}

/** Página válida (1..totalPages) cuando la lista se encoge por un snapshot en vivo o un filtro; con 0 páginas, la 1. */
export function clampPage(page: number, totalPages: number): number {
  return Math.min(Math.max(1, page), Math.max(1, totalPages));
}
