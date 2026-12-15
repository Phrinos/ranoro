import { RouteNotFoundFallback } from "@/components/shared/RouteNotFoundFallback";
export default function NotFound() {
  return <RouteNotFoundFallback title="Conductor no encontrado" description="El conductor que buscas no existe o fue eliminado." backHref="/flotilla" backLabel="Volver a Flotilla" />;
}
