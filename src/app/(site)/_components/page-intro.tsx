import Link from 'next/link';
import type { AmbientImageId } from '@/lib/site/content';
import { AmbientImage } from './ambient-image';
import { Container } from './container';

interface PageIntroProps {
  eyebrow: string;
  title: React.ReactNode;
  children?: React.ReactNode;
  /** Migas: el último elemento es la página actual. */
  trail?: ReadonlyArray<{ name: string; path: string }>;
  /** Fotografía de ambiente para dar profundidad editorial al encabezado oscuro. */
  image?: { id: AmbientImageId; alt: string };
}

/** Encabezado editorial oscuro con fondo fotográfico sutil, migas de pan y título de alto contraste. */
export function PageIntro({ eyebrow, title, children, trail, image }: PageIntroProps) {
  return (
    <section className="theme-site relative overflow-hidden border-b border-border bg-background">
      {image ? (
        <div className="pointer-events-none absolute inset-0">
          <AmbientImage
            id={image.id}
            alt={image.alt}
            fill
            priority
            sizes="100vw"
            className="object-cover object-center opacity-55"
          />
          <div className="absolute inset-0 bg-linear-to-r from-overlay via-overlay/85 to-overlay/35" />
          <div className="absolute inset-0 bg-linear-to-t from-overlay via-transparent to-overlay/40" />
        </div>
      ) : null}

      <Container className="relative z-10 py-14 md:py-20">
        {trail && trail.length > 1 ? (
          <nav aria-label="Migas de pan" className="mb-7 text-sm text-muted-foreground">
            <ol className="flex flex-wrap items-center gap-2">
              {trail.map((crumb, index) => {
                const last = index === trail.length - 1;
                return (
                  <li key={crumb.path} className="flex items-center gap-2">
                    {last ? (
                      <span aria-current="page" className="font-semibold text-foreground">
                        {crumb.name}
                      </span>
                    ) : (
                      <>
                        <Link href={crumb.path} className="underline-offset-4 transition-colors hover:text-foreground hover:underline">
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

        <p className="inline-flex items-center gap-2 rounded-full border border-border-strong/80 bg-card/80 px-3.5 py-1 text-xs font-bold tracking-[0.14em] text-brand-text uppercase backdrop-blur-xs">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-brand" />
          {eyebrow}
        </p>
        <h1 className="mt-5 max-w-4xl text-4xl font-extrabold tracking-tight text-foreground sm:text-5xl md:text-6xl">
          {title}
        </h1>
        {children ? (
          <div className="mt-5 max-w-2xl text-lg leading-relaxed text-foreground/85 md:text-xl">{children}</div>
        ) : null}
      </Container>
    </section>
  );
}
