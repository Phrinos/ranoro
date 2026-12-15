// src/app/(public)/s/[id]/page.tsx
// Portal del cliente (sin sesión). La copia pública se lee en el servidor y llega en el HTML ya filtrada por la lista
// blanca (Corte 12): el navegador no abre Firestore ni recibe teléfono, pagos o datos internos de la orden.
import { notFound } from "next/navigation";
import { getPublicService, isSafePublicId } from "@/lib/server/public-service";
import { getWorkshopConfig } from "@/lib/workshop/server";
import { toPublicWorkshop } from "@/lib/public-service";
import { PublicServicePortal } from "./public-service-portal";

export const dynamic = "force-dynamic";

function decodeId(raw: string): string | null {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return null;
  }
}

export default async function PublicServicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const publicId = decodeId(id);
  if (!publicId || !isSafePublicId(publicId)) notFound();

  const [service, workshop] = await Promise.all([getPublicService(publicId), getWorkshopConfig()]);
  if (!service) notFound();

  return <PublicServicePortal publicId={publicId} service={service} workshop={toPublicWorkshop(workshop)} />;
}
