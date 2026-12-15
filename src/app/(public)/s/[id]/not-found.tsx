import Link from "next/link";
import { FileQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BUSINESS, formatBusinessAddress, formatPhoneDisplay } from "@/lib/constants/business";

export default function PublicServiceNotFound() {
  const phone = formatPhoneDisplay(BUSINESS.phone);
  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto flex min-h-[60vh] w-full max-w-4xl flex-col items-center justify-center px-6 py-12 text-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-muted text-muted-foreground" aria-hidden>
          <FileQuestion className="h-7 w-7" />
        </span>
        <h1 className="type-display mt-5 text-2xl sm:text-3xl">No encontramos esta orden</h1>
        <p className="mt-3 max-w-md text-muted-foreground">
          El enlace no es correcto o la orden ya no está disponible. Revisa el enlace que te compartió el taller o pídenos uno nuevo.
        </p>
        <p className="mt-4 max-w-md text-sm text-subtle-foreground">
          {BUSINESS.name} · {formatBusinessAddress()}
          {phone ? ` · ${phone}` : ""}
        </p>
        <Button asChild size="lg" className="mt-8 w-full sm:w-auto">
          <Link href="/">Ir al inicio</Link>
        </Button>
      </main>
    </div>
  );
}
