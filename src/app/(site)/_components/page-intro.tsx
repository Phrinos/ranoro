import Link from 'next/link';
import { Container } from './container';

interface PageIntroProps {
  eyebrow: string;
  title: React.ReactNode;
  children?: React.ReactNode;
  /** Migas: el último elemento es la página actual. */
  trail?: ReadonlyArray<{ name: string; path: string }>;
}

/** Encabezado de cada página interior: migas, etiqueta, h1 condensado y entrada. */
export function PageIntro({ eyebrow, title, children, trail }: PageIntroProps) {
  return (
    <Container className="pt-10 pb-14 md:pt-16 md:pb-20">
      {trail && trail.length > 1 ? (
        <nav aria-label="Migas de pan" className="mb-8 text-sm text-muted-foreground">
          <ol className="flex flex-wrap items-center gap-2">
            {trail.map((crumb, index) => {
              const last = index === trail.length - 1;
              return (
                <li key={crumb.path} className="flex items-center gap-2">
                  {last ? (
                    <span aria-current="page" className="text-foreground">
                      {crumb.name}
                    </span>
                  ) : (
                    <>
                      <Link href={crumb.path} className="underline-offset-4 hover:text-foreground hover:underline">
                        {crumb.name}
                      </Link>
                      <span aria-hidden="true">/</span>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
      ) : null}
      <p className="mb-6 text-xs font-medium tracking-[0.22em] text-muted-foreground uppercase md:text-[0.8125rem]">{eyebrow}</p>
      <h1 className="type-display text-[3.5rem] leading-[0.88] sm:text-7xl md:text-8xl lg:text-[8.5rem]">{title}</h1>
      {children ? <div className="mt-8 max-w-2xl text-lg leading-relaxed text-foreground/85 md:text-xl">{children}</div> : null}
    </Container>
  );
}
