// src/app/(app)/personal/[id]/page.tsx
"use client";
import { RequirePermission } from "@/components/auth/RequirePermission";

import { useParams, useRouter, notFound } from "next/navigation";
import { useState, useEffect, useMemo } from "react";
import { withSuspense } from "@/lib/withSuspense";
import { adminService } from "@/lib/services";
import { useStaffHr } from "@/hooks/use-staff-hr";
import { visibleHr } from "@/lib/hr";
import type { User as StaffUser } from "@/types";
import { RoleBadge } from "@/app/(app)/usuarios/components/role-badge";
import { DocumentsTab } from "@/components/shared/documents-tab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  ArrowLeft, Loader2, User, Phone, Mail, Calendar,
  DollarSign, Percent, FileText, LayoutDashboard,
} from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { format, isValid } from "date-fns";
import { es } from "date-fns/locale";
import { round2 } from '@/lib/money';

function StaffProfilePage() {
  const params = useParams();
  const memberId = decodeURIComponent((params?.id as string) ?? "");
  const router = useRouter();
  const [activeTab, setActiveTab] = useState("overview");
  const [member, setMember] = useState<StaffUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const hrIds = useMemo(() => (memberId ? [memberId] : []), [memberId]);
  const { hrById, loaded: hrLoaded } = useStaffHr(hrIds);

  useEffect(() => {
    if (!memberId) return;
    let cancelled = false;
    let unsub: (() => void) | null = null;

    adminService.getUserById(memberId).then(
      (user) => {
        if (cancelled) return;
        if (!user) {
          setMissing(true);
          setIsLoading(false);
          return;
        }
        setMember(user);
        setLoadError(null);
        setIsLoading(false);
        unsub = adminService.onUserUpdate(
          memberId,
          (live) => {
            if (!cancelled && live) setMember(live);
          },
          (err) => console.warn("[personal/detalle] el listener falló; se conservan los datos:", err.message),
        );
      },
      (err: Error) => {
        if (cancelled) return;
        setLoadError(err);
        setIsLoading(false);
      },
    );

    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [memberId, attempt]);

  if (missing) notFound();

  if (isLoading || !hrLoaded) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="animate-spin h-8 w-8 text-muted-foreground" aria-label="Cargando perfil" />
      </div>
    );
  }

  if (loadError || !member) {
    return (
      <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
        <p className="text-sm text-muted-foreground">No se pudo cargar el perfil. Revisa tu conexión e inténtalo de nuevo.</p>
        <Button variant="outline" onClick={() => { setLoadError(null); setIsLoading(true); setAttempt((a) => a + 1); }}>
          Reintentar
        </Button>
      </div>
    );
  }

  const hireDate = member.hireDate ? new Date(member.hireDate) : null;
  // El Técnico solo lee su propio hr; el de otro (o una lectura fallida) se ve como «—».
  const hr = visibleHr(hrById.get(member.id));

  const infoItems = [
    { icon: User, label: "Nombre", value: member.name },
    { icon: Phone, label: "Teléfono", value: member.phone },
    { icon: Mail, label: "Email", value: member.email },
    { icon: Calendar, label: "Fecha de Contratación", value: hireDate && isValid(hireDate) ? format(hireDate, "dd 'de' MMMM, yyyy", { locale: es }) : null },
    { icon: DollarSign, label: "Salario Mensual", value: hr?.monthlySalary ? formatCurrency(hr.monthlySalary) : "—" },
    { icon: Percent, label: "Comisión", value: hr?.commissionRate != null ? `${round2(hr.commissionRate)}%` : "—" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border bg-card p-5 sm:flex-row sm:items-center sm:p-6">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-muted text-2xl font-black text-foreground">
          {(member.name?.trim() || "?").charAt(0).toUpperCase()}
        </div>
        <div className="flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <h1 className="type-display text-3xl">{member.name || "Sin nombre"}</h1>
            <RoleBadge role={member.role} />
            {member.isArchived && <Badge variant="lightGray">Inactivo</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">Perfil de empleado · Personal</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => router.push("/personal")} className="shrink-0">
          <ArrowLeft className="mr-1.5 h-4 w-4" /> Volver
        </Button>
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="overview" className="gap-2">
            <LayoutDashboard className="h-3.5 w-3.5" /> Información
          </TabsTrigger>
          <TabsTrigger value="docs" className="gap-2">
            <FileText className="h-3.5 w-3.5" /> Documentos
          </TabsTrigger>
        </TabsList>

        {/* Overview */}
        <TabsContent value="overview" className="mt-6">
          <Card>
            <CardContent className="p-6">
              <div className="space-y-3">
                {infoItems.map(({ icon: Icon, label, value }) => value ? (
                  <div key={label} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                    <div className="flex items-center gap-2.5 text-muted-foreground">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="text-xs">{label}</span>
                    </div>
                    <span className="text-sm font-semibold text-foreground">{value}</span>
                  </div>
                ) : null)}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Documents */}
        <TabsContent value="docs" className="mt-6">
          <DocumentsTab
            person={{
              name: member.name,
              phone: member.phone,
              role: member.role,
              hireDate: member.hireDate,
              monthlySalary: hr?.monthlySalary ?? undefined,
            }}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

const StaffProfileWithSuspense = withSuspense(StaffProfilePage);
export default function PersonalDetailPage() {
  const params = useParams();
  const memberId = typeof params?.id === "string" ? params.id : undefined;
  return (
    <RequirePermission permission={["admin:manage_users_roles", "finances:view"]} allowSelfUserId={memberId}>
      <StaffProfileWithSuspense />
    </RequirePermission>
  );
}
