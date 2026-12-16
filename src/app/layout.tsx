// app/layout.tsx
import type { Metadata, Viewport } from "next";
import { BUSINESS } from "@/lib/constants/business";
import { APP_THEME_COLOR } from "@/lib/design/tokens";
import { Toaster } from "@/components/ui/toaster";
import { archivo, archivoCondensed, archivoWide } from "./fonts";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: APP_THEME_COLOR,
};

// Solo lo común a toda la app. Título, descripción, canónico, Open Graph y JSON-LD del negocio los declara cada página
// del sitio (grupo `(site)`): aquí se heredarían a /login, /s/* y al panel (WEB-04, WEB-05, WEB-V04).
export const metadata: Metadata = {
  metadataBase: new URL(BUSINESS.siteUrl),
  applicationName: BUSINESS.name,
  title: {
    default: BUSINESS.name,
    template: `%s · ${BUSINESS.name}`,
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-video-preview": -1,
      "max-snippet": -1,
    },
  },
  formatDetection: {
    telephone: false,
    address: false,
    email: false,
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="es-MX"
      className={`${archivo.variable} ${archivoCondensed.variable} ${archivoWide.variable}`}
      suppressHydrationWarning
    >
      <body className="font-sans">
        {children}
        {/* El único Toaster de la app: el sitio, /facturar, /s/[id], /login y el panel avisan por aquí (SHARED-01, WEB-03). */}
        <Toaster />
      </body>
    </html>
  );
}
