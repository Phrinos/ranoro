import { RouteNotFoundFallback } from "@/components/shared/RouteNotFoundFallback";
export default function NotFound() {
  return <RouteNotFoundFallback title="Solicitud no encontrada" description="La solicitud de cotización que buscas no existe." backHref="/solicitudes" backLabel="Volver a Solicitudes" />;
}
