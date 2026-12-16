// Metadata heredada del root layout (src/app/layout.tsx). No redeclarar aquí
// para no romper el OG unificado ni el merge de Open Graph del App Router.

export default function PublicPageLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Sin <main> ni max-w aquí: cada página pública define su propio ancho/landmark.
  // La landing necesita full-bleed; /facturar y /s/[id] traen su propio contenedor.
  return (
    <div className="flex min-h-screen flex-col bg-background">
        <div className="flex-1">
            {children}
        </div>
    </div>
  );
}
