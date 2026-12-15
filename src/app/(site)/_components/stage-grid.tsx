import { PROMO } from '@/lib/constants/business';
import { BUSINESS_DAYS_RULE, PROMISE_START_TEXT, STAGES, capitalize } from '@/lib/site/content';

/** Las etapas del taller (D27) en la retícula de la maqueta; la última celda es el plazo en rojo. */
export function StageGrid() {
  return (
    <ol className="grid grid-cols-1 gap-px bg-border sm:grid-cols-2 lg:grid-cols-4">
      {STAGES.map((stage, index) => (
        <li key={stage.id} className="bg-background px-6 pt-7 pb-8 md:px-7">
          <span className="text-[0.8125rem] font-bold tracking-[0.12em] text-brand-text" aria-hidden="true">
            {String(index + 1).padStart(2, '0')}
          </span>
          <h3 className="mt-4 mb-2 text-xl font-bold md:text-[1.375rem]">{stage.label}</h3>
          <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">{stage.text}</p>
        </li>
      ))}
      <li className="bg-brand px-6 pt-7 pb-8 text-brand-foreground md:px-7 sm:col-span-2 lg:col-span-2">
        <span className="text-[0.8125rem] font-bold tracking-[0.12em] uppercase">≤ {PROMO.maxBusinessDays} días hábiles</span>
        <p className="mt-4 text-[1.0625rem] leading-snug">
          {capitalize(PROMISE_START_TEXT)}. {BUSINESS_DAYS_RULE}
        </p>
      </li>
    </ol>
  );
}
