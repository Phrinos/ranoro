import React from "react";
import Link from "next/link";
import { FileQuestion, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

interface RouteNotFoundFallbackProps {
  title?: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
}

export function RouteNotFoundFallback({
  title = "Registro no encontrado",
  description = "El registro que buscas no existe o fue eliminado.",
  backHref = "/dashboard",
  backLabel = "Volver al inicio",
}: RouteNotFoundFallbackProps) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center justify-center py-20 text-center">
      <div className="mb-4 rounded-full bg-muted p-4 text-muted-foreground">
        <FileQuestion className="h-10 w-10" />
      </div>
      <h2 className="text-xl font-bold tracking-tight">{title}</h2>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      <Button asChild variant="outline" className="mt-6">
        <Link href={backHref}>
          <ArrowLeft className="mr-2 h-4 w-4" />
          {backLabel}
        </Link>
      </Button>
    </div>
  );
}
