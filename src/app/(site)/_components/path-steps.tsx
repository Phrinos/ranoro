import { PATH_STEPS } from '@/lib/site/content';

/** El camino completo (D8, D30–D32): de la cotización a la entrega en tarjetas numeradas. */
export function PathSteps() {
  return (
    <ol className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
      {PATH_STEPS.map((step, index) => (
        <li
          key={step.title}
          className="relative flex flex-col rounded-2xl border border-border bg-card p-6 shadow-xs transition-all hover:border-border-strong hover:shadow-md md:p-7"
        >
          <div className="flex items-center gap-3">
            <span
              className="type-figure inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-lg text-primary-foreground shadow-xs"
              aria-hidden="true"
            >
              {index + 1}
            </span>
            <span className="text-xs font-bold tracking-[0.14em] text-subtle-foreground uppercase">Paso 0{index + 1}</span>
          </div>
          <h3 className="mt-5 text-xl font-bold tracking-tight text-card-foreground">{step.title}</h3>
          <p className="mt-2.5 text-[0.9375rem] leading-relaxed text-muted-foreground">{step.text}</p>
        </li>
      ))}
    </ol>
  );
}
