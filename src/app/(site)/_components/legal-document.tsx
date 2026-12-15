import { Container } from './container';

interface LegalDocumentProps {
  title: string;
  /** «15 de diciembre de 2026». */
  updatedAt: string;
  children: React.ReactNode;
}

/**
 * Documento legal del sitio (aviso de privacidad, términos). Sin `prose` (el plugin no está instalado, WEB-13): los
 * estilos de h2, h3, p, ul y a salen de aquí. El texto se escribe con etiquetas semánticas dentro de `children`.
 */
export function LegalDocument({ title, updatedAt, children }: LegalDocumentProps) {
  return (
    <Container className="pt-10 pb-20 md:pt-16 md:pb-28">
      <h1 className="type-display text-5xl leading-[0.9] sm:text-6xl md:text-7xl">{title}</h1>
      <p className="mt-6 text-sm text-muted-foreground">Última actualización: {updatedAt}</p>
      <div
        className={[
          'mt-12 max-w-3xl text-base leading-relaxed text-foreground/85 md:text-[1.0625rem]',
          '[&_h2]:mt-12 [&_h2]:mb-4 [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:text-foreground',
          '[&_h3]:mt-8 [&_h3]:mb-3 [&_h3]:text-lg [&_h3]:font-bold [&_h3]:text-foreground',
          '[&_p]:mb-4 [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6 [&_ol]:mb-4 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-6',
          '[&_strong]:text-foreground [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-4',
        ].join(' ')}
      >
        {children}
      </div>
    </Container>
  );
}
