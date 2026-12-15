// src/app/(app)/usuarios/components/role-badge.tsx
import { Badge } from "@/components/ui/badge";
import { ROLE_BADGE_VARIANT, ruleRoleOf } from "@/lib/roles";

/** Insignia del rol según lo que leen las reglas: un texto que no reconocen se marca como advertencia. */
export function RoleBadge({ role, className }: { role: unknown; className?: string }) {
  const fixed = ruleRoleOf(role);
  if (!fixed) {
    return <Badge variant="waiting" className={className}>Rol no reconocido</Badge>;
  }
  return <Badge variant={ROLE_BADGE_VARIANT[fixed]} className={className}>{fixed}</Badge>;
}
