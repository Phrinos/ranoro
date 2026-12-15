import { RouteNotFoundFallback } from "@/components/shared/RouteNotFoundFallback";
export default function NotFound() {
  return <RouteNotFoundFallback title="Perfil no encontrado" description="El miembro del equipo que buscas no existe o fue archivado." backHref="/personal" backLabel="Volver a Personal" />;
}
