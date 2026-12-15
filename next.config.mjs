// Con emuladores (npm run dev:emu) las fotos de las órdenes salen del emulador de Storage, en http y en una IP local
// que next/image rechaza por defecto. Solo en ese modo; producción sirve de firebasestorage.googleapis.com.
const useEmulators = process.env.NEXT_PUBLIC_USE_EMULATORS === "1";
const emulatorImageHost = process.env.NEXT_PUBLIC_EMU_HOST || "127.0.0.1";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // next dev (16.5+) escribe bloques propios en AGENTS.md en cada arranque: ensucia el árbol de cada carril y el
  // AGENTS.md del repo es curado (≤ 24 KB). Con false, Next además retira los bloques que ya hubiera escrito.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    // «Cotiza con fotos» (Corte 11) manda hasta 6 fotos ya comprimidas, 5 MB en total como máximo (lo revisa la
    // acción); el límite de fábrica de 1 MB lo rechazaría antes de llegar a ella.
    serverActions: { bodySizeLimit: "6mb" },
  },
  async redirects() {
    return [
      // /landing era una copia duplicada de la home; consolidar en "/".
      { source: "/landing", destination: "/", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
      {
        // Las páginas de servicio compartido (/s/:id) contienen datos del cliente (PII)
        // y no deben indexarse. X-Robots-Tag funciona sin depender de JS.
        source: "/s/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }],
      },
    ];
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "firebasestorage.googleapis.com",
      },
      ...(useEmulators ? [{ protocol: "http", hostname: emulatorImageHost }] : []),
    ],
    ...(useEmulators ? { dangerouslyAllowLocalIP: true } : {}),
  },
};

export default nextConfig;
