// Con emuladores (npm run dev:emu) las fotos de las órdenes salen del emulador de Storage, en http y en una IP local
// que next/image rechaza por defecto. Solo en ese modo; producción sirve de firebasestorage.googleapis.com.
const useEmulators = process.env.NEXT_PUBLIC_USE_EMULATORS === "1";
const emulatorHost = process.env.NEXT_PUBLIC_EMU_HOST || "127.0.0.1";
const isDev = process.env.NODE_ENV === "development";

// Deben coincidir con authDomain y projectId de src/lib/firebase.config.ts (tests/unit/security-headers.test.ts lo
// revisa). El authDomain sirve el iframe de /__/auth/iframe que signInWithPopup abre en la página.
const FIREBASE_AUTH_DOMAIN = "ranoro-jm8l0.firebaseapp.com";
const FIREBASE_PROJECT_ID = "ranoro-jm8l0";

/** Orígenes http de los emuladores (mismos puertos y defaults que src/lib/emulators.ts). */
function emulatorOrigins() {
  const port = (value, fallback) => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : fallback);
  const origin = (value, fallback) => `http://${emulatorHost}:${port(value, fallback)}`;
  return {
    auth: origin(process.env.NEXT_PUBLIC_EMU_AUTH_PORT, 9100),
    firestore: origin(process.env.NEXT_PUBLIC_EMU_FIRESTORE_PORT, 8181),
    storage: origin(process.env.NEXT_PUBLIC_EMU_STORAGE_PORT, 9299),
  };
}

// CSP sin nonces: el sitio público se prerenderiza estático y un nonce obliga a renderizar cada página por petición
// (con proxy), así que los scripts en línea de Next (carga del RSC) necesitan 'unsafe-inline'. Lo que sí cierra:
// orígenes de scripts, plugins, <base>, destinos de formularios, quién nos enmarca y a quién se conecta el navegador.
function contentSecurityPolicy() {
  const emu = useEmulators ? emulatorOrigins() : null;
  const directives = {
    "default-src": ["'self'"],
    // En dev React usa eval para reconstruir las pilas de error del servidor; en producción no hace falta.
    // apis.google.com: cargador gapi de Firebase Auth para signInWithPopup (firebase.google.com/docs/web/environments-js-sdk).
    "script-src": ["'self'", "'unsafe-inline'", ...(isDev ? ["'unsafe-eval'"] : []), "https://apis.google.com"],
    // next/font y Next escriben estilos en línea.
    "style-src": ["'self'", "'unsafe-inline'"],
    // blob: vista previa de las fotos de «Cotiza con fotos»; data: firmas y logotipos en base64.
    "img-src": ["'self'", "data:", "blob:", "https://firebasestorage.googleapis.com", ...(emu ? [emu.storage] : [])],
    "font-src": ["'self'"],
    "connect-src": [
      "'self'",
      "https://identitytoolkit.googleapis.com",
      "https://securetoken.googleapis.com",
      "https://firestore.googleapis.com",
      "https://firebasestorage.googleapis.com",
      `https://us-central1-${FIREBASE_PROJECT_ID}.cloudfunctions.net`,
      // @iconify/react pide el ícono de WhatsApp de la vista previa del ticket; se va cuando ese ícono sea un SVG local.
      "https://api.iconify.design",
      ...(emu ? [emu.auth, emu.firestore, emu.storage] : []),
    ],
    // www.google.com: mapa embebido de /ubicacion. El authDomain (o el emulador de Auth): iframe de signInWithPopup.
    "frame-src": ["'self'", "https://www.google.com", `https://${FIREBASE_AUTH_DOMAIN}`, ...(emu ? [emu.auth] : [])],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    // 'self' y no 'none': react-to-print imprime desde un iframe del mismo origen.
    "frame-ancestors": ["'self'"],
  };
  const policy = Object.entries(directives).map(([name, sources]) => `${name} ${sources.join(" ")}`);
  // Con emuladores el navegador habla con http://127.0.0.1: subirlo a https lo rompería.
  if (!isDev && !useEmulators) policy.push("upgrade-insecure-requests");
  return policy.join("; ");
}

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
          { key: "Content-Security-Policy", value: contentSecurityPolicy() },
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
      ...(useEmulators ? [{ protocol: "http", hostname: emulatorHost }] : []),
    ],
    ...(useEmulators ? { dangerouslyAllowLocalIP: true } : {}),
  },
};

export default nextConfig;
