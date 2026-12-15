import { RouteNotFoundFallback } from "@/components/shared/RouteNotFoundFallback";
export default function NotFound() {
  return <RouteNotFoundFallback title="Vehículo de flotilla no encontrado" description="El vehículo que buscas no existe en la flotilla." backHref="/flotilla" backLabel="Volver a Flotilla" />;
}
