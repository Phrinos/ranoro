import { RouteNotFoundFallback } from "@/components/shared/RouteNotFoundFallback";
export default function NotFound() {
  return <RouteNotFoundFallback title="Vehículo no encontrado" description="El vehículo que buscas no existe o fue eliminado." backHref="/vehiculos" backLabel="Volver a Vehículos" />;
}
