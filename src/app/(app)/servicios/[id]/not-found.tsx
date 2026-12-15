import { RouteNotFoundFallback } from "@/components/shared/RouteNotFoundFallback";
export default function NotFound() {
  return <RouteNotFoundFallback title="Servicio no encontrado" description="La orden de servicio que buscas no existe o fue eliminada." backHref="/servicios" backLabel="Volver a Servicios" />;
}
