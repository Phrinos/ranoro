import { CalendarCheck2 } from 'lucide-react';
import { PROMO } from '@/lib/constants/business';
import { BUSINESS_DAYS_RULE, PROMISE_START_TEXT, STAGES, capitalize } from '@/lib/site/content';

/** Las 10 etapas del taller (D27) en tarjetas modernas; la tarjeta de cierre destaca el plazo compromiso. */
export function StageGrid() {
  return (
    <ol className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {STAGES.map((stage, index) => (
        <li
          key={stage.id}
          className="group rounded-2xl border border-border bg-card p-6 shadow-xs transition-all hover:border-border-strong hover:shadow-md"
        >
          <span
            className="inline-flex h-8 min-w-8 items-center justify-center rounded-lg bg-muted px-2.5 text-xs font-extrabold tracking-[0.08em] text-brand-text"
            aria-hidden="true"
          >
            {String(index + 1).padStart(2, '0')}
          </span>
          <h3 className="mt-4 text-lg font-bold tracking-tight text-card-foreground">{stage.label}</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{stage.text}</p>
        </li>
      ))}
      <li className="flex flex-col justify-between rounded-2xl bg-primary p-6 text-primary-foreground shadow-lg sm:col-span-2 lg:col-span-2 md:p-7">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-2 rounded-full bg-primary-foreground/15 px-3.5 py-1 text-xs font-bold tracking-[0.12em] uppercase">
            <CalendarCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
            Fecha compromiso fija
          </span>
          <span className="type-figure text-3xl leading-none md:text-4xl">≤ {PROMO.maxBusinessDays} días</span>
        </div>
        <div className="mt-6">
          <p className="text-base font-semibold leading-snug md:text-lg">{capitalize(PROMISE_START_TEXT)}.</p>
          <p className="mt-2 text-sm leading-relaxed text-primary-foreground/85">{BUSINESS_DAYS_RULE}</p>
        </div>
      </li>
    </ol>
  );
}
