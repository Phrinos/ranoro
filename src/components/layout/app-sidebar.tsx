"use client";

import React, { useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { LogOut, Menu, Plus, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { withSuspense } from "@/lib/withSuspense";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { RanoroLogo } from "@/components/brand/ranoro-logo";
import { usePermissionsState } from "@/hooks/usePermissions";
import { useWorkshopConfig } from "@/lib/workshop/use-workshop-config";
import { ruleRoleOf } from "@/lib/roles";
import { confirmLeave } from "@/lib/leave-guard";
import {
  NEW_ORDER_ACTION,
  activeNavItemId,
  homeHref,
  isNavItemPaused,
  visibleNavSections,
  type NavFlags,
  type NavItem,
  type NavItemId,
  type NavSection,
} from "@/lib/navigation";
import type { User } from "@/types";

interface AppSidebarProps {
  currentUser: User;
  onLogout: () => Promise<void>;
}

/** Pregunta antes de salir de una pantalla con cambios sin guardar; si la persona se queda, cancela el clic. */
function guardLeave(event: React.MouseEvent): boolean {
  if (confirmLeave((message) => window.confirm(message))) return true;
  event.preventDefault();
  return false;
}

function NavLink({
  item,
  active,
  paused,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  paused: boolean;
  onNavigate?: () => void;
}) {
  const child = Boolean(item.parent);
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      onClick={(event) => {
        if (guardLeave(event)) onNavigate?.();
      }}
      className={cn(
        "flex min-h-touch items-center gap-2 rounded-md px-3 text-sm transition-colors lg:min-h-0",
        child ? "ml-3 py-1.5 lg:text-[13px]" : "py-2",
        active
          ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-[inset_3px_0_0_hsl(var(--brand))]"
          : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
        "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring",
      )}
    >
      <span className="truncate">{item.label}</span>
      {paused && <span className="shrink-0 text-xs font-normal text-subtle-foreground">· en pausa</span>}
    </Link>
  );
}

/** Los hijos (Cotizaciones, Historial) solo se despliegan cuando su padre o uno de ellos está activo. */
function sectionLinks(section: NavSection, activeId: NavItemId | null): NavItem[] {
  const activeItem = section.items.find((item) => item.id === activeId);
  const openParent = activeItem ? (activeItem.parent ?? activeItem.id) : null;
  return section.items.filter((item) => !item.parent || item.parent === openParent);
}

function NavPanel({
  currentUser,
  onLogout,
  onNavigate,
  inSheet = false,
}: AppSidebarProps & { onNavigate?: () => void; inSheet?: boolean }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const { permissions, ready } = usePermissionsState();
  const { config } = useWorkshopConfig();
  const flags: NavFlags = config.features;

  const sections = useMemo(() => visibleNavSections(permissions, flags, currentUser.role), [permissions, flags, currentUser.role]);
  const activeId = useMemo(
    () => activeNavItemId(sections.flatMap((s) => s.items), pathname, search),
    [sections, pathname, search],
  );
  const home = homeHref(permissions, flags, currentUser.role) ?? "/dashboard";
  const canCreateOrder = NEW_ORDER_ACTION.permissions.some((p) => permissions.has(p));
  const roleLabel = ruleRoleOf(currentUser.role) ?? "Rol no reconocido";
  const name = typeof currentUser.name === "string" && currentUser.name.trim() ? currentUser.name.trim() : "Mi cuenta";

  return (
    <div className="flex h-full flex-col">
      <div className={cn("px-5 pb-4 pt-5", inSheet && "pr-12")}>
        <Link
          href={home}
          onClick={(event) => {
            if (guardLeave(event)) onNavigate?.();
          }}
          aria-label="Ranoro, ir al inicio"
          className="inline-flex min-h-touch items-center rounded-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring lg:min-h-0"
        >
          <RanoroLogo className="h-8" alt="" priority />
        </Link>
      </div>

      {canCreateOrder && (
        <div className="px-4 pb-3">
          <Button asChild className="h-touch w-full lg:h-control">
            <Link
              href={NEW_ORDER_ACTION.href}
              onClick={(event) => {
                if (guardLeave(event)) onNavigate?.();
              }}
            >
              <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
              {NEW_ORDER_ACTION.label}
            </Link>
          </Button>
        </div>
      )}

      <nav aria-label="Menú principal" className="flex-1 overflow-y-auto px-4 pb-4">
        {!ready ? (
          <div className="space-y-2 pt-1" aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="h-8 animate-pulse rounded-md bg-muted" />
            ))}
          </div>
        ) : (
          sections.map((section) => (
            <div key={section.id} className={cn(section.label && "mt-4")}>
              {section.label && (
                <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-subtle-foreground">
                  {section.label}
                </p>
              )}
              <ul className="space-y-0.5">
                {sectionLinks(section, activeId).map((item) => (
                  <li key={item.id}>
                    <NavLink
                      item={item}
                      active={item.id === activeId}
                      paused={isNavItemPaused(item, flags)}
                      onNavigate={onNavigate}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </nav>

      <div className="border-t border-sidebar-border px-4 py-4">
        <div className="flex items-center gap-3 px-1">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-bold text-foreground"
            aria-hidden="true"
          >
            {name[0]?.toUpperCase() ?? "U"}
          </div>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold text-foreground">{name}</p>
            <p className="truncate text-xs text-muted-foreground">{roleLabel}</p>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button asChild variant="outline" size="sm" className="h-touch lg:h-8">
            <Link
              href={`/personal/${currentUser.id}`}
              onClick={(event) => {
                if (guardLeave(event)) onNavigate?.();
              }}
            >
              <UserRound className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Mi perfil
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-touch lg:h-8"
            onClick={(event) => {
              if (guardLeave(event)) void onLogout();
            }}
          >
            <LogOut className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Salir
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Menú de la app (Corte 13, D11): columna blanca fija de 232 px en escritorio; en móvil y tableta, barra superior
 * clara con el menú en un panel lateral. Sin campana (D28) ni barra inferior.
 */
function AppSidebarInner({ currentUser, onLogout }: AppSidebarProps) {
  const [open, setOpen] = useState(false);
  const drawerId = useId();
  const sheetContentRef = useRef<HTMLDivElement>(null);
  const { permissions } = usePermissionsState();
  const { config } = useWorkshopConfig();
  const home = homeHref(permissions, config.features, currentUser.role) ?? "/dashboard";
  const canCreateOrder = NEW_ORDER_ACTION.permissions.some((p) => permissions.has(p));

  return (
    <>
      <aside className="sticky top-0 hidden h-screen w-sidebar shrink-0 border-r border-sidebar-border bg-sidebar lg:block print:hidden">
        <NavPanel currentUser={currentUser} onLogout={onLogout} />
      </aside>

      <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-sidebar-border bg-sidebar px-2 lg:hidden print:hidden">
        <Button
          variant="ghost"
          size="icon"
          className="size-touch"
          aria-label="Abrir menú"
          aria-expanded={open}
          aria-controls={drawerId}
          onClick={() => setOpen(true)}
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </Button>
        <Link
          href={home}
          onClick={(event) => void guardLeave(event)}
          aria-label="Ranoro, ir al inicio"
          className="inline-flex min-h-touch items-center rounded-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <RanoroLogo className="h-7" alt="" priority />
        </Link>
        {canCreateOrder && (
          <Button asChild size="icon" className="ml-auto size-touch" aria-label={NEW_ORDER_ACTION.label}>
            <Link href={NEW_ORDER_ACTION.href} onClick={(event) => void guardLeave(event)}>
              <Plus className="h-5 w-5" aria-hidden="true" />
            </Link>
          </Button>
        )}
      </header>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          ref={sheetContentRef}
          id={drawerId}
          side="left"
          // H44: evita que el foco inicial del menú móvil caiga en «Salir»; lo coloca en el botón Cerrar del cajón.
          onOpenAutoFocus={(event) => {
            const closeBtn = sheetContentRef.current?.querySelector<HTMLElement>("[data-sheet-close]");
            if (closeBtn) {
              event.preventDefault();
              closeBtn.focus({ preventScroll: true });
            }
          }}
          className="w-[85vw] max-w-xs border-sidebar-border bg-sidebar p-0 print:hidden"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Menú</SheetTitle>
            <SheetDescription>Módulos de Ranoro</SheetDescription>
          </SheetHeader>
          <NavPanel currentUser={currentUser} onLogout={onLogout} onNavigate={() => setOpen(false)} inSheet />
        </SheetContent>
      </Sheet>
    </>
  );
}

export const AppSidebar = withSuspense(AppSidebarInner, null);
export default AppSidebar;
