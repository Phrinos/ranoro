// src/app/(app)/servicios/cotizaciones/page.tsx
import { redirect } from "next/navigation";

// Ruta vieja (enlaces y marcadores): la pestaña vive en /servicios?tab= (SRV-27).
export default function Page() {
  redirect("/servicios?tab=cotizaciones");
}
