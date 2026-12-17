import Image from "next/image";
import { cn } from "@/lib/utils";

export type RanoroLogoTone = "red" | "black";

const LOGO_ASSETS: Record<RanoroLogoTone, string> = {
  red: "/ranoro-logo.png",
  black: "/ranoro-logo-negro.png",
};

export const RANORO_LOGO_SIZE = { width: 825, height: 211 } as const;

export interface RanoroLogoProps {
  /** Variante oficial del emblema Ranoro®: rojo por defecto; negro para usos monocromáticos o impresión B/N. */
  tone?: RanoroLogoTone;
  /** Nombre accesible; pásalo vacío cuando el contenedor (`<a>`, `<header>`) ya incluye el texto «Ranoro». */
  alt?: string;
  /** Prioridad de carga para el encabezado principal visible al abrir la página. */
  priority?: boolean;
  className?: string;
}

export function RanoroLogo({
  tone = "red",
  alt = "Ranoro",
  priority = false,
  className,
}: RanoroLogoProps) {
  return (
    <Image
      src={LOGO_ASSETS[tone]}
      alt={alt}
      width={RANORO_LOGO_SIZE.width}
      height={RANORO_LOGO_SIZE.height}
      priority={priority}
      unoptimized
      className={cn("h-8 w-auto shrink-0 select-none object-contain", className)}
    />
  );
}
