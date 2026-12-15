import Link from "next/link";
import { FileQuestion } from "lucide-react";
import { BUSINESS, formatBusinessAddress, formatPhoneDisplay } from "@/lib/constants/business";

export default function PublicServiceNotFound() {
  const phone = formatPhoneDisplay(BUSINESS.phone);
  return (
    <main className="container mx-auto flex min-h-[60vh] flex-col items-center justify-center px-6 py-12 text-center">
      <FileQuestion className="h-14 w-14 text-slate-400" aria-hidden />
      <h1 className="mt-4 text-2xl font-bold text-slate-900">No encontramos esta orden</h1>
      <p className="mt-3 max-w-md text-slate-600">
        El enlace no es correcto o la orden ya no está disponible. Revisa el enlace que te compartió el taller o pídenos uno nuevo.
      </p>
      <p className="mt-4 max-w-md text-sm text-slate-500">
        {BUSINESS.name} · {formatBusinessAddress()}
        {phone ? ` · ${phone}` : ""}
      </p>
      <Link
        href="/"
        className="mt-8 inline-flex h-12 items-center justify-center rounded-full bg-primary px-8 text-base font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
      >
        Ir al inicio
      </Link>
    </main>
  );
}
