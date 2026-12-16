// src/app/(app)/personal/components/staff-list-tab.tsx
"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Search, PlusCircle, User, Archive, ArrowRight } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { isSuperAdminRole } from "@/lib/roles";
import { RoleBadge } from "@/app/(app)/usuarios/components/role-badge";
import { useRouter } from "next/navigation";
import type { User as UserType } from "@/types";
import { visibleHr, type HrEntry } from "@/lib/hr";

interface Props {
  staff: UserType[];
  archivedStaff: UserType[];
  hrById: ReadonlyMap<string, HrEntry>;
  currentUser: UserType | null;
}

export function StaffListTab({ staff, archivedStaff, hrById, currentUser }: Props) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const canCreate = isSuperAdminRole(currentUser?.role);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = showArchived ? archivedStaff : staff;
    if (!q) return list;
    return list.filter((s) =>
      `${s.name} ${s.role} ${s.email ?? ""}`.toLowerCase().includes(q)
    );
  }, [staff, archivedStaff, search, showArchived]);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input aria-label="Buscar en el personal" placeholder="Buscar por nombre, rol…" value={search} onChange={(e) => setSearch(e.target.value)} containerClassName="pl-8" />
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
          <Button
            variant="outline"
            onClick={() => setShowArchived(!showArchived)}
            className="flex-1 sm:flex-none"
          >
            <Archive className="mr-2 h-4 w-4" />
            {showArchived ? `Activos (${staff.length})` : `Archivados (${archivedStaff.length})`}
          </Button>
          {canCreate && (
            <Button asChild className="flex-1 sm:flex-none">
              <Link href="/usuarios/nuevo"><PlusCircle className="mr-2 h-4 w-4" /> Nuevo</Link>
            </Button>
          )}
        </div>
      </div>

      {/* Count */}
      <p className="text-xs text-subtle-foreground">
        {filtered.length} {showArchived ? "archivados" : "activos"}
      </p>

      {/* Table — desktop */}
      <div className="hidden md:block">
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader className="bg-muted">
                <TableRow>
                  <TableHead>Nombre</TableHead>
                  <TableHead>Rol</TableHead>
                  <TableHead className="text-right">Salario</TableHead>
                  <TableHead className="text-right">Comisión</TableHead>
                  <TableHead><span className="sr-only">Abrir</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length > 0 ? filtered.map((member) => {
                  const hr = visibleHr(hrById.get(member.id));
                  return (
                    <TableRow
                      key={member.id}
                      className="hover:bg-muted cursor-pointer"
                      onClick={() => router.push(`/personal/${member.id}`)}
                    >
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="bg-muted p-2 rounded-full">
                            <User className="h-4 w-4 text-muted-foreground" />
                          </div>
                          <div>
                            <p className="font-semibold text-sm">{member.name}</p>
                            {member.email && <p className="text-[11px] text-muted-foreground">{member.email}</p>}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <RoleBadge role={member.role} />
                      </TableCell>
                      <TableCell className="text-right text-sm">
                        {hr?.monthlySalary ? formatCurrency(hr.monthlySalary) : "—"}
                      </TableCell>
                      <TableCell className="text-right text-sm">
                        {hr?.commissionRate != null ? `${hr.commissionRate}%` : "—"}
                      </TableCell>
                      <TableCell>
                        <Button asChild variant="ghost" size="icon" className="h-8 w-8">
                          <Link href={`/personal/${member.id}`} aria-label={`Abrir a ${member.name}`} onClick={(e) => e.stopPropagation()}>
                            <ArrowRight className="h-4 w-4" />
                          </Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                }) : (
                  <TableRow>
                    <TableCell colSpan={5} className="h-32 text-center text-muted-foreground">
                      No se encontraron miembros del equipo.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {/* Cards — mobile */}
      <div className="grid gap-3 md:hidden">
        {filtered.map((member) => {
          const hr = visibleHr(hrById.get(member.id));
          return (
            <Card key={member.id} className="cursor-pointer hover:shadow-md" onClick={() => router.push(`/personal/${member.id}`)}>
              <CardContent className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="bg-muted p-2 rounded-full shrink-0">
                    <User className="h-5 w-5 text-muted-foreground" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-sm truncate">{member.name}</p>
                    <RoleBadge role={member.role} className="mt-0.5 text-[10px]" />
                  </div>
                </div>
                <div className="text-right shrink-0">
                  {hr === null ? (
                    <p className="text-xs text-muted-foreground">—</p>
                  ) : hr.monthlySalary ? (
                    <p className="font-bold text-sm">{formatCurrency(hr.monthlySalary)}</p>
                  ) : (
                    <p className="text-xs text-muted-foreground">Sin sueldo</p>
                  )}
                  {hr?.commissionRate != null && (
                    <p className="text-xs text-muted-foreground">{hr.commissionRate}% comisión</p>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
        {filtered.length === 0 && (
          <div className="text-center text-muted-foreground py-12">No se encontraron miembros del equipo.</div>
        )}
      </div>
    </div>
  );
}
