import { RouteNotFoundFallback } from "@/components/shared/RouteNotFoundFallback";
export default function NotFound() {
  return <RouteNotFoundFallback title="Usuario no encontrado" description="El usuario que buscas no existe o fue eliminado." backHref="/usuarios" backLabel="Volver a Usuarios" />;
}
