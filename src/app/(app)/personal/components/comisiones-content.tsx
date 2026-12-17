"use client";

import React, { useState, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { User } from '@/types';
import type { HrEntry } from '@/lib/hr';
import { formatCurrency } from "@/lib/utils";
import { Loader2, User as UserIcon, Wrench, DollarSign, Wallet } from 'lucide-react';
import { RoleBadge } from '@/app/(app)/usuarios/components/role-badge';
import { monthOptions as buildMonthOptions, mxMonthKey } from '@/lib/date-mx';
import { useCommissionServices } from '../hooks/use-commission-services';
import { commissionRows } from '../lib/commission-rows';

interface ComisionesContentProps {
  /** Personal activo y archivado: un archivado aparece solo en los meses en que atendió órdenes, sin sueldo base. */
  allUsers: User[];
  /** Sueldo y comisión de `private/hr`: quien no puede leerlos ve «—» en lugar de un cero. */
  hrById: ReadonlyMap<string, HrEntry>;
}

const moneyOrDash = (value: number | null) => (value === null ? '—' : formatCurrency(value));

export default function ComisionesContent({ allUsers, hrById }: ComisionesContentProps) {
  const monthOptions = useMemo(() => buildMonthOptions(12), []);
  const [selectedMonth, setSelectedMonth] = useState<string>(() => mxMonthKey());
  const { services, isLoading, error, retry } = useCommissionServices(selectedMonth);

  const performanceData = useMemo(() => commissionRows(allUsers, hrById, services), [services, allUsers, hrById]);

  return (
    <div className="space-y-8 animate-in fade-in zoom-in-95 duration-200">
      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <CardTitle>Comisiones y rendimiento</CardTitle>
              <CardDescription>
                Resumen de tareas atendidas, ingresos generados (sin IVA), comisiones y sueldos mensuales.
              </CardDescription>
            </div>
            <Select value={selectedMonth} onValueChange={setSelectedMonth}>
              <SelectTrigger className="w-full sm:w-[200px] bg-card">
                <SelectValue placeholder="Seleccionar mes..." />
              </SelectTrigger>
              <SelectContent>
                {monthOptions.map(option => (
                  <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
          {error ? (
            <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border bg-muted p-8 text-center sm:col-span-2 xl:col-span-3">
              <p className="text-sm text-muted-foreground">No se pudieron cargar las órdenes del mes. Las comisiones no se muestran para no dar cifras incompletas.</p>
              <Button variant="outline" onClick={retry}>Reintentar</Button>
            </div>
          ) : isLoading ? (
            <div className="flex h-32 items-center justify-center sm:col-span-2 xl:col-span-3">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-label="Cargando comisiones" />
            </div>
          ) : performanceData.length > 0 ? performanceData.map(person => (
            <Card key={person.id} className="shadow-xs overflow-hidden border-border">
              <CardHeader className="pb-3 border-b border-border bg-muted">
                <div className="flex justify-between items-start gap-2">
                  <CardTitle className="text-lg flex items-center gap-2">
                    <UserIcon className="h-5 w-5 text-muted-foreground" />
                    {person.name}
                  </CardTitle>
                </div>
                <div className="pt-1">
                  <RoleBadge role={person.role} />
                </div>
              </CardHeader>
              <CardContent className="space-y-3 pt-4 text-sm">
                <div className="flex justify-between items-center text-muted-foreground">
                  <span className="flex items-center gap-2"><Wrench className="h-4 w-4" /> Tareas atendidas</span>
                  <span className="font-semibold text-foreground">{person.servicesCount}</span>
                </div>
                <div className="flex justify-between items-center text-muted-foreground">
                  <span className="flex items-center gap-2"><DollarSign className="h-4 w-4" /> Ingreso generado (sin IVA)</span>
                  <span className="font-semibold text-foreground">{formatCurrency(person.generatedRevenue)}</span>
                </div>
                <div className="border-t border-border pt-3 mt-2 space-y-2">
                  <div className="flex justify-between items-center text-muted-foreground">
                    <span>Sueldo base</span>
                    <span className="font-semibold text-foreground">{moneyOrDash(person.baseSalary)}</span>
                  </div>
                  <div className="flex justify-between items-center text-muted-foreground">
                    <span>Comisión ({person.commissionRate === null ? '—' : `${person.commissionRate}%`})</span>
                    <span className="font-semibold text-success">{moneyOrDash(person.commission)}</span>
                  </div>
                </div>
                <div className="flex justify-between items-center border-t border-border pt-3 mt-2 font-bold bg-muted p-2 rounded-lg">
                  <span className="text-foreground flex items-center gap-2"><Wallet className="h-4 w-4" /> Total a pagar</span>
                  <span className="text-lg text-primary">{moneyOrDash(person.totalSalary)}</span>
                </div>
              </CardContent>
            </Card>
          )) : (
            <div className="sm:col-span-2 xl:col-span-3 text-center text-muted-foreground p-8 border rounded-xl bg-muted">
              No hay registros de comisiones o participación en este mes.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
