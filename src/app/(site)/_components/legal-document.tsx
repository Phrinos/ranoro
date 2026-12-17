import { Container } from './container';

interface LegalDocumentProps {
  title: string;
  /** «15 de diciembre de 2026». */
  updatedAt: string;
  children: React.ReactNode;
}

/**
 * Documento legal del sitio (aviso de privacidad, términos) sobre superficie clara cómoda para lectura.
 */
export function LegalDocument({ title, updatedAt, children }: LegalDocumentProps) {
  return (
    <div className="theme-app bg-background py-12 md:py-20">
      <Container>
        <article className="mx-auto max-w-3xl rounded-2xl border border-border bg-card p-7 shadow-sm sm:p-10 md:p-12">
          <p className="text-xs font-bold tracking-[0.14em] text-brand-text uppercase">Información legal</p>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl md:text-5xl">{title}</h1>
          <p className="mt-4 text-sm text-muted-foreground">Última actualización: {updatedAt}</p>
          <div
            className={[
              'mt-10 border-t border-border pt-8 text-base leading-relaxed text-muted-foreground md:text-[1.0625rem]',
              '[&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:tracking-tight [&_h2]:text-foreground',
              '[&_h3]:mt-7 [&_h3]:mb-2 [&_h3]:text-lg [&_h3]:font-bold [&_h3]:text-foreground',
              '[&_p]:mb-4 [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6 [&_ol]:mb-4 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-6',
              '[&_strong]:text-foreground [&_a]:font-medium [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-4',
            ].join(' ')}
          >
            {children}
          </div>
        </article>
      </Container>
    </div>
  );
}
