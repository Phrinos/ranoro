// src/app/(app)/usuarios/components/users-list-tab.tsx
"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Search, PlusCircle, Shield, ArrowRight, Archive } from "lucide-react";
import { isSuperAdminRole } from "@/lib/roles";
import type { User as AppUser } from "@/types";
import { RoleBadge } from "./role-badge";

interface Props {
  users: AppUser[];
  currentUser: AppUser | null;
}

function StatusBadge({ archived }: { archived: boolean | undefined }) {
  return <Badge variant={archived ? "lightGray" : "success"}>{archived ? "Archivado" : "Activo"}</Badge>;
}

export function UsersListTab({ users, currentUser }: Props) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const canCreate = isSuperAdminRole(currentUser?.role);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = users.filter((u) => (showArchived ? u.isArchived : !u.isArchived));
    if (!q) return list;
    return list.filter((u) => `${u.name} ${u.role} ${u.email ?? ""}`.toLowerCase().includes(q));
  }, [users, search, showArchived]);

  const activeCount = users.filter((u) => !u.isArchived).length;
  const archivedCount = users.length - activeCount;

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            aria-label="Buscar usuarios"
            placeholder="Buscar por nombre, rol o correo…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            containerClassName="pl-8"
          />
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <Button variant="outline" onClick={() => setShowArchived((v) => !v)} className="flex-1 sm:flex-none">
            <Archive className="mr-2 h-4 w-4" />
            {showArchived ? `Activos (${activeCount})` : `Archivados (${archivedCount})`}
          </Button>
          {canCreate && (
            <Button asChild className="flex-1 sm:flex-none">
              <Link href="/usuarios/nuevo"><PlusCircle className="mr-2 h-4 w-4" /> Nuevo usuario</Link>
            </Button>
          )}
        </div>
      </div>

      <p className="text-xs text-subtle-foreground">{filtered.length} {showArchived ? "archivados" : "activos"}</p>

      <div className="hidden md:block">
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader className="bg-muted">
                <TableRow>
                  <TableHead>Usuario</TableHead>
                  <TableHead>Rol</TableHead>
                  <TableHead>Correo</TableHead>
                  <TableHead className="text-center">Estado</TableHead>
                  <TableHead><span className="sr-only">Abrir</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length > 0 ? filtered.map((user) => (
                  <TableRow
                    key={user.id}
                    className="cursor-pointer hover:bg-muted"
                    onClick={() => router.push(`/usuarios/${user.id}`)}
                  >
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="rounded-full bg-muted p-2">
                          <Shield className="h-4 w-4 text-muted-foreground" />
                        </div>
                        <p className="text-sm font-semibold">{user.name}</p>
                      </div>
                    </TableCell>
                    <TableCell><RoleBadge role={user.role} /></TableCell>
                    <TableCell className="text-sm text-muted-foreground">{user.email || "—"}</TableCell>
                    <TableCell className="text-center"><StatusBadge archived={user.isArchived} /></TableCell>
                    <TableCell>
                      <Button asChild variant="ghost" size="icon" className="h-8 w-8">
                        <Link href={`/usuarios/${user.id}`} aria-label={`Abrir a ${user.name}`} onClick={(e) => e.stopPropagation()}>
                          <ArrowRight className="h-4 w-4" />
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                )) : (
                  <TableRow>
                    <TableCell colSpan={5} className="h-32 text-center text-muted-foreground">
                      No se encontraron usuarios.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-3 md:hidden">
        {filtered.map((user) => (
          <Card key={user.id}>
            <CardContent className="p-4">
              <Link href={`/usuarios/${user.id}`} className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="shrink-0 rounded-full bg-muted p-2">
                    <Shield className="h-5 w-5 text-muted-foreground" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{user.name}</p>
                    <RoleBadge role={user.role} className="mt-0.5 text-[10px]" />
                  </div>
                </div>
                <div className="shrink-0 space-y-1 text-right">
                  <p className="text-xs text-muted-foreground">{user.email || "Sin correo"}</p>
                  <StatusBadge archived={user.isArchived} />
                </div>
              </Link>
            </CardContent>
          </Card>
        ))}
        {filtered.length === 0 && <div className="py-12 text-center text-muted-foreground">No se encontraron usuarios.</div>}
      </div>
    </div>
  );
}
