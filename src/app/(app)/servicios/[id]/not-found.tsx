import { RouteNotFoundFallback } from "@/components/shared/RouteNotFoundFallback";
export default function NotFound() {
  return <RouteNotFoundFallback title="Orden no encontrada" description="La orden que buscas no existe o fue eliminada." backHref="/servicios" backLabel="Volver a Órdenes" />;
}
