// src/components/finance/figures.tsx
// Piezas de presentación de cifras para el tablero y Caja (Corte 17), sobre los tokens del sistema de diseño. El dinero
// nunca se distingue solo por color: lleva signo, flecha y texto para lectores de pantalla.
import * as React from "react";
import { ArrowDownRight, ArrowUpRight, type LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn, formatCurrency } from "@/lib/utils";

export type FigureTone = "default" | "success" | "destructive" | "warning";

const TONE_TEXT: Record<FigureTone, string> = {
  default: "text-foreground",
  success: "text-success",
  destructive: "text-destructive",
  warning: "text-warning",
};

/** Tono de una cifra con signo: cero o más es éxito; negativo, destructivo. */
export const signTone = (value: number): FigureTone => (value < 0 ? "destructive" : "success");

interface StatCardProps {
  label: string;
  value: React.ReactNode;
  icon?: LucideIcon;
  tone?: FigureTone;
  caption?: React.ReactNode;
  /** Pie de la tarjeta, separado por una línea (detalle o enlace). */
  footer?: React.ReactNode;
  loading?: boolean;
  className?: string;
}

/** Tarjeta de indicador: etiqueta en versalitas, cifra ancha y una línea de contexto. */
export function StatCard({ label, value, icon: Icon, tone = "default", caption, footer, loading, className }: StatCardProps) {
  return (
    <Card className={cn("flex flex-col p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="type-eyebrow">{label}</p>
        {Icon ? <Icon className="h-4 w-4 shrink-0 text-subtle-foreground" aria-hidden /> : null}
      </div>
      <p className={cn("type-figure mt-3 text-3xl", TONE_TEXT[tone])} aria-busy={loading || undefined}>
        {loading ? <span className="text-subtle-foreground">—</span> : value}
      </p>
      {caption && !loading ? <div className="mt-1 text-sm text-muted-foreground">{caption}</div> : null}
      {footer && !loading ? <div className="mt-4 flex flex-1 flex-col justify-end border-t pt-3 text-sm">{footer}</div> : null}
    </Card>
  );
}

/** Importe de entrada (+, verde) o salida (-, rojo de error) con flecha y texto oculto para lectores de pantalla. */
export function SignedAmount({ amount, income, className }: { amount: number; income: boolean; className?: string }) {
  const Icon = income ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("inline-flex items-center justify-end gap-1 tabular-nums", income ? "text-success" : "text-destructive", className)}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="sr-only">{income ? "Entrada" : "Salida"}</span>
      {income ? "+" : "-"}
      {formatCurrency(Math.abs(amount))}
    </span>
  );
}

/** Cifra con signo para totales netos: el signo menos va escrito, nunca solo el color. */
export function NetAmount({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("tabular-nums", value < 0 ? "text-destructive" : "text-success", className)}>
      {value < 0 ? "-" : ""}
      {formatCurrency(Math.abs(value))}
    </span>
  );
}
