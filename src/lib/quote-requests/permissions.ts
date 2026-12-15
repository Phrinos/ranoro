// Quién usa el buzón de «Cotiza con fotos». Une los permisos del rol con lo que dejan las reglas: quoteRequests y sus
// fotos son solo del staff (Superadministrador y Asesor), así que un Técnico con services:view no las ve. Se evalúa
// igual en la UI y en la Server Action de conversión (que además relee el permiso en el servidor).
import { isStaffRole, isSuperAdminRole } from '@/lib/service-permissions';

export interface QuoteInboxAbilities {
  view: boolean;
  /** Marcar como contactada, descartada o de vuelta a nueva. */
  update: boolean;
  /** «Convertir en cotización» (crea una orden). */
  convert: boolean;
}

export function quoteInboxAbilities(permissions: ReadonlySet<string>, role: unknown): QuoteInboxAbilities {
  const has = (p: string) => isSuperAdminRole(role) || permissions.has(p);
  const staff = isStaffRole(role);
  return {
    view: staff && has('services:view'),
    update: staff && has('services:edit'),
    convert: staff && has('services:create'),
  };
}
