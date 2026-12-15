import { PATH_STEPS } from '@/lib/site/content';

/** El camino completo (D8, D30–D32): de la cotización a la entrega. */
export function PathSteps() {
  return (
    <ol className="grid gap-px bg-border md:grid-cols-2 lg:grid-cols-3">
      {PATH_STEPS.map((step, index) => (
        <li key={step.title} className="bg-background px-6 pt-7 pb-8 md:px-7">
          <span className="type-figure text-4xl text-brand-text" aria-hidden="true">
            {index + 1}
          </span>
          <h3 className="mt-3 mb-2 text-xl font-bold md:text-[1.375rem]">{step.title}</h3>
          <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">{step.text}</p>
        </li>
      ))}
    </ol>
  );
}
