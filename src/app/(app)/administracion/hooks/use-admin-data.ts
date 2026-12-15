// src/app/(app)/administracion/hooks/use-admin-data.ts
"use client";

import { useState, useEffect, useMemo } from "react";
import { db } from "@/lib/firebaseClient";
import { collection, onSnapshot, orderBy, query, limit, Timestamp } from "firebase/firestore";

// Cap de seguridad contra OOM: las colecciones transaccionales crecen sin techo.
// orderBy desc + limit trae lo más reciente (cubre meses de operación) y evita
// cargar decenas de miles de docs en memoria por pestaña.
const MAX_TX = 3000;
import type { ServiceRecord, SaleReceipt, User, CashDrawerTransaction, InventoryItem } from "@/types";

// ── Tipos nuevos ──────────────────────────────────────────────────────────────

export interface DailyCut {
  id: string;
  date: string;             // 'YYYY-MM-DD'
  income: number;
  expenses: number;
  netBalance: number;
  breakdown: {
    cash: { income: number; expenses: number; net: number };
    card: { income: number; expenses: number; net: number };
    transfer: { income: number; expenses: number; net: number };
  };
  bySource: Record<string, { total: number; count: number }>;
  transactionCount: number;
  closedBy: string;
  closedByName: string;
  closedAt: string;
  notes?: string;
}

export interface FixedExpense {
  id: string;
  name: string;
  amount: number;
  category: string;
  frequency: "mensual" | "quincenal" | "semanal";
  nextDueDate?: string;
  isActive: boolean;
  notes?: string;
}

export interface AdminPurchase {
  id: string;
  invoiceDate: string;
  invoiceTotal: number;
  supplierId: string;
  supplierName: string;
  paymentMethod: string;
  [k: string]: any;
}

// Tipos de transacción que pertenecen a Flotilla — se excluyen del corte de taller
const FLOTILLA_TYPES = new Set(["Flotilla", "GastoVehiculo", "RetiroSocio", "OwnerWithdrawal"]);

// ── Helpers ───────────────────────────────────────────────────────────────────

function tsToIso(v: any): string | undefined {
  if (!v) return undefined;
  if (v instanceof Timestamp) return v.toDate().toISOString();
  if (typeof v === "string") return v;
  return undefined;
}

// ── Hook ──────────────────────────────────────────────────────────────────────

interface AdminData {
  services: ServiceRecord[];
  sales: SaleReceipt[];
  cashTransactions: CashDrawerTransaction[];   // Solo taller (filtrado)
  users: User[];
  fixedExpenses: FixedExpense[];
  purchases: AdminPurchase[];
  dailyCuts: DailyCut[];
  inventoryItems: InventoryItem[];
  isLoading: boolean;
}

export function useAdminData(): AdminData {
  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [sales, setSales] = useState<SaleReceipt[]>([]);
  const [allCashTxs, setAllCashTxs] = useState<CashDrawerTransaction[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [fixedExpenses, setFixedExpenses] = useState<FixedExpense[]>([]);
  const [purchases, setPurchases] = useState<AdminPurchase[]>([]);
  const [dailyCuts, setDailyCuts] = useState<DailyCut[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [loadedSources, setLoadedSources] = useState<Set<string>>(() => new Set());

  const isLoading = loadedSources.size < 8;
  const markLoaded = (key: string) =>
    setLoadedSources((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });

  useEffect(() => {
    const unsubs: (() => void)[] = [];
    const onErr = (key: string) => (err: Error) => {
      console.warn(`[useAdminData] Error en ${key}:`, err.message);
      markLoaded(key);
    };

    unsubs.push(onSnapshot(
      query(collection(db, "serviceRecords"), orderBy("createdAt", "desc"), limit(MAX_TX)),
      (snap) => { setServices(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }))); markLoaded("services"); },
      onErr("services")
    ));

    unsubs.push(onSnapshot(
      query(collection(db, "sales"), orderBy("saleDate", "desc"), limit(MAX_TX)),
      (snap) => { setSales(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }))); markLoaded("sales"); },
      onErr("sales")
    ));

    unsubs.push(onSnapshot(
      query(collection(db, "cashDrawerTransactions"), orderBy("date", "desc"), limit(MAX_TX)),
      (snap) => {
        setAllCashTxs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
        markLoaded("cash");
      },
      onErr("cash")
    ));

    unsubs.push(onSnapshot(collection(db, "users"), (snap) => {
      setUsers(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
      markLoaded("users");
    }, onErr("users")));

    unsubs.push(onSnapshot(collection(db, "fixedMonthlyExpenses"), (snap) => {
      setFixedExpenses(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as FixedExpense)));
      markLoaded("fixed");
    }, onErr("fixed")));

    unsubs.push(onSnapshot(
      query(collection(db, "purchases"), orderBy("invoiceDate", "desc"), limit(MAX_TX)),
      (snap) => { setPurchases(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as AdminPurchase))); markLoaded("purchases"); },
      onErr("purchases")
    ));

    unsubs.push(onSnapshot(
      query(collection(db, "dailyCuts"), orderBy("date", "desc"), limit(120)),
      (snap) => {
        setDailyCuts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any), closedAt: tsToIso((d.data() as any).closedAt) ?? "" })));
        markLoaded("cuts");
      },
      onErr("cuts")
    ));

    unsubs.push(onSnapshot(collection(db, "inventoryItems"), (snap) => {
      setInventoryItems(snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: data.name ?? "",
          category: data.category ?? "",
          supplier: data.supplierName ?? data.supplier ?? "",
          unitPrice: Number(data.costPrice ?? data.unitPrice ?? 0),
          sellingPrice: Number(data.salePrice ?? data.sellingPrice ?? 0),
        } as InventoryItem;
      }));
      markLoaded("inventory");
    }, onErr("inventory")));

    return () => unsubs.forEach((u) => u());
  }, []);

  // Filtra transacciones: solo del taller, excluye flotilla
  const cashTransactions = useMemo(
    () => allCashTxs.filter((t) => !FLOTILLA_TYPES.has(t.relatedType ?? t.type ?? "")),
    [allCashTxs]
  );

  return { services, sales, cashTransactions, users, fixedExpenses, purchases, dailyCuts, inventoryItems, isLoading };
}
