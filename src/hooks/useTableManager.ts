
"use client";

import { useState, useMemo, useCallback, type SetStateAction } from 'react';
import { isWithinInterval, isValid, startOfDay, endOfDay, compareAsc, compareDesc } from 'date-fns';
import { parseDate } from '@/lib/forms';
import { clampPage, isDateSortKey } from '@/lib/table-manager';

interface DateRange {
    from: Date | undefined;
    to?: Date | undefined;
}

type FilterFn<T> = (item: T) => Date | null;

interface UseTableManagerOptions<T> {
  initialData: T[];
  initialSortOption?: string;
  searchKeys: (keyof T | string)[];
  dateFilterKey?: keyof T | string | FilterFn<T>;
  itemsPerPage?: number;
  initialDateRange?: DateRange;
  minSearchLength?: number;
  /** Claves de orden que son fechas; por omisión las de las listas de órdenes (serviceDate, deliveryDateTime). */
  dateSortKeys?: readonly string[];
}

const getNestedValue = (obj: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>(
    (acc, part) => (acc != null && typeof acc === 'object' ? (acc as Record<string, unknown>)[part] : undefined),
    obj,
  );

const getSortDate = (item: Record<string, unknown>, sortKey: string) => {
  if (item.status === 'Cancelado' && sortKey.includes('deliveryDateTime')) {
    return parseDate(item.cancellationTimestamp || item.deliveryDateTime);
  }
  return parseDate(getNestedValue(item, sortKey));
};

export function useTableManager<T extends Record<string, unknown>>({
  initialData,
  initialSortOption = 'date_desc',
  searchKeys,
  dateFilterKey,
  itemsPerPage = 20,
  initialDateRange,
  minSearchLength = 0,
  dateSortKeys,
}: UseTableManagerOptions<T>) {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortOption, setSortOption] = useState<string>(initialSortOption);
  const [otherFilters, setOtherFilters] = useState<Record<string, unknown>>({});
  const [currentPage, setCurrentPage] = useState(1);
  const [dateRange, setDateRange] = useState<DateRange | undefined>(initialDateRange);

  const fullFilteredData = useMemo(() => {
    let data = [...initialData];

    // 1. Apply search filter first (only when minSearchLength threshold is met)
    const activeSearch = searchTerm.trim().length >= Math.max(1, minSearchLength);

    if (activeSearch) {
      const q = searchTerm.toLowerCase();
      data = data.filter(item =>
        searchKeys.some(key => {
          const val = getNestedValue(item, key as string);
          if (Array.isArray(val)) {
            return val.some(sub =>
              typeof sub === 'object' && sub !== null
                ? Object.values(sub).some(v => String(v ?? '').toLowerCase().includes(q))
                : String(sub ?? '').toLowerCase().includes(q)
            );
          }
          return String(val ?? '').toLowerCase().includes(q);
        })
      );
    }

    // 2. Apply date range filter ONLY if there is no active search
    if (!activeSearch && dateFilterKey && dateRange?.from) {
      const from = startOfDay(dateRange.from);
      const to = dateRange.to ? endOfDay(dateRange.to) : endOfDay(from);
      data = data.filter(item => {
        let d: Date | null;
        if (typeof dateFilterKey === 'function') {
          d = dateFilterKey(item);
        } else {
          const raw = getNestedValue(item, dateFilterKey as string);
          d = raw ? parseDate(raw) : null;
        }
        return d && isValid(d) && isWithinInterval(d, { start: from, end: to });
      });
    }

    // 3. Apply other select-based filters
    Object.entries(otherFilters).forEach(([key, value]) => {
      if (value !== 'all' && value !== undefined) {
        data = data.filter(item => {
          const raw = getNestedValue(item, key);
          
          if (Array.isArray(value)) {
            if (value.length === 0) return true;
            if (Array.isArray(raw)) {
               return raw.some((subItem) => {
                 if (!subItem) return false;
                 const method = typeof subItem === 'object' && 'method' in subItem ? (subItem as { method?: unknown }).method : undefined;
                 return value.includes(method) || value.includes(subItem);
               });
            }
            if (typeof raw === 'string') {
                return value.some(v => raw.toLowerCase().includes(String(v).toLowerCase()));
            }
            return value.includes(raw);
          }

          if (Array.isArray(raw)) {
            return raw.some(subItem => subItem && (subItem.method === value || subItem === value));
          }
          if (typeof raw === 'string') return raw.toLowerCase().includes(String(value).toLowerCase());
          return raw === value;
        });
      }
    });

    // 4. Apply sorting
    if (sortOption !== 'default_order') {
      const [sortKey, dir] = sortOption.split('_');
      const isAsc = dir === 'asc';
      
      data.sort((a, b) => {
        const isDateKey = isDateSortKey(sortKey, dateSortKeys);

        if (isDateKey) {
            const da = getSortDate(a, sortKey);
            const db = getSortDate(b, sortKey);
            if (!da || !isValid(da)) return isAsc ? 1 : -1;
            if (!db || !isValid(db)) return isAsc ? -1 : 1;
            return isAsc ? compareAsc(da, db) : compareDesc(da, db);
        }

        const va = getNestedValue(a, sortKey);
        const vb = getNestedValue(b, sortKey);

        if (va == null && vb == null) return 0;
        if (va == null) return isAsc ? -1 : 1;
        if (vb == null) return isAsc ? 1 : -1;

        if (typeof va === 'number' && typeof vb === 'number') {
            return isAsc ? va - vb : vb - va;
        }
        
        const strA = String(va).trim().toLowerCase();
        const strB = String(vb).trim().toLowerCase();
        
        if (strA === strB) return 0;
        
        return isAsc 
          ? strA.localeCompare(strB, 'es', { sensitivity: 'base', numeric: true }) 
          : strB.localeCompare(strA, 'es', { sensitivity: 'base', numeric: true });
      });
    }

    return data;
  }, [initialData, searchTerm, sortOption, dateRange, otherFilters, searchKeys, dateFilterKey, minSearchLength, dateSortKeys]);

  const totalItems = fullFilteredData.length;
  const totalPages = Math.ceil(totalItems / itemsPerPage);

  const page = clampPage(currentPage, totalPages);

  const onSearchTermChange = useCallback((value: SetStateAction<string>) => {
    setSearchTerm(value);
    setCurrentPage(1);
  }, []);

  const onSortOptionChange = useCallback((value: SetStateAction<string>) => {
    setSortOption(value);
    setCurrentPage(1);
  }, []);

  const onDateRangeChange = useCallback((value: SetStateAction<DateRange | undefined>) => {
    setDateRange(value);
    setCurrentPage(1);
  }, []);

  const onOtherFiltersChange = useCallback((value: SetStateAction<Record<string, unknown>>) => {
    setOtherFilters(value);
    setCurrentPage(1);
  }, []);

  const paginatedData = useMemo(() => {
    const startIndex = (page - 1) * itemsPerPage;
    return fullFilteredData.slice(startIndex, startIndex + itemsPerPage);
  }, [fullFilteredData, page, itemsPerPage]);

  const goToNextPage = () => setCurrentPage(p => Math.min(clampPage(p, totalPages) + 1, totalPages));
  const goToPreviousPage = () => setCurrentPage(p => Math.max(1, clampPage(p, totalPages) - 1));

  return {
    searchTerm,
    onSearchTermChange,
    sortOption,
    onSortOptionChange,
    dateRange,
    onDateRangeChange,
    otherFilters,
    setOtherFilters: onOtherFiltersChange,
    paginatedData,
    filteredData: paginatedData,
    fullFilteredData,
    currentPage: page,
    totalPages,
    totalItems,
    goToNextPage,
    goToPreviousPage,
    canGoNext: page < totalPages,
    canGoPrevious: page > 1,
    minSearchLength,
    isSearchActive: searchTerm.trim().length >= Math.max(1, minSearchLength),
    paginationSummary: `Mostrando ${paginatedData.length > 0 ? (page - 1) * itemsPerPage + 1 : 0} a ${Math.min(page * itemsPerPage, totalItems)} de ${totalItems} resultados`,
  };
}
