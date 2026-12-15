// Línea de las 10 etapas de carrocería (D27) con la línea visual A (D11): las completadas llevan el rojo de marca, la
// actual va en grafito y las que faltan en el borde. La usan el editor, la lista, el tablero y el portal.
import { Check } from "lucide-react";
import { BODYWORK_STAGES, getBodyworkStage, stageNumber } from "@/lib/bodywork";
import { cn } from "@/lib/utils";

const TOTAL = BODYWORK_STAGES.length;

/** Etapas con su nombre (editor y portal). En móvil van en dos filas de cinco. */
export function StageRail({ stageId, className }: { stageId: string | null | undefined; className?: string }) {
  const current = stageNumber(stageId);
  return (
    <ol aria-label="Etapas de la orden" className={cn("grid grid-cols-5 gap-x-1 gap-y-3 md:grid-cols-10", className)}>
      {BODYWORK_STAGES.map((stage, index) => {
        const position = index + 1;
        const done = current > 0 && position < current;
        const active = position === current;
        return (
          <li
            key={stage.id}
            aria-current={active ? "step" : undefined}
            className={cn(
              "min-w-0 border-t-[3px] pt-2 text-xs leading-tight",
              done && "border-brand text-muted-foreground",
              active && "border-foreground font-bold text-foreground",
              !done && !active && "border-border text-subtle-foreground",
            )}
          >
            <span className="block truncate">
              {/* Impreso en blanco y negro el borde no distingue las completadas: la palomita sí. */}
              {done && <Check className="mr-0.5 hidden h-3 w-3 align-[-2px] print:inline-block" aria-hidden />}
              {stage.label}
            </span>
            <span className="sr-only">{done ? " (completada)" : active ? " (etapa actual)" : " (pendiente)"}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Versión sin nombres para tarjetas de lista y del tablero: segmentos y «N/10 · Etapa». */
export function StageMeter({ stageId, showLabel = true, className }: { stageId: string | null | undefined; showLabel?: boolean; className?: string }) {
  const current = stageNumber(stageId);
  const stage = getBodyworkStage(stageId);
  if (!stage || current === 0) return null;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      {showLabel && (
        <span className="text-xs font-semibold text-foreground">
          <span className="tabular-nums">
            {current}/{TOTAL}
          </span>{" "}
          · {stage.label}
        </span>
      )}
      <div
        role="progressbar"
        aria-label="Avance de la orden"
        aria-valuemin={0}
        aria-valuemax={TOTAL}
        aria-valuenow={current}
        aria-valuetext={`Etapa ${current} de ${TOTAL}: ${stage.label}`}
        className="flex w-full gap-0.5"
      >
        {BODYWORK_STAGES.map((s, index) => (
          <span
            key={s.id}
            className={cn(
              "h-1 flex-1 rounded-full",
              index + 1 < current ? "bg-brand" : index + 1 === current ? "bg-foreground" : "bg-border",
            )}
          />
        ))}
      </div>
    </div>
  );
}
