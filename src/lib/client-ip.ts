// src/lib/client-ip.ts
// La única fuente de la IP del cliente en todo el sitio (C1V-SEC-RL-01). Detrás de App Hosting, el balanceador de
// Google agrega al FINAL de X-Forwarded-For «IP_DEL_CLIENTE, IP_DEL_BALANCEADOR»; lo que viene antes lo escribe quien
// manda la petición y no vale para limitar. `*.run.app` no acepta tráfico directo (403, acta 011), así que toda petición
// real pasa por ese balanceador.

/**
 * Entradas que la infraestructura confiable agrega DESPUÉS de la IP del cliente (hoy, la del balanceador). Si la
 * medición del runbook (`xffEntradas` del log de «Cotiza con fotos») muestra otra cosa, se corrige solo este número.
 */
export const TRUSTED_PROXY_HOPS = 1;

/** IP del cliente según X-Forwarded-For, o null sin encabezado. Con menos entradas que saltos (desarrollo), la primera. */
export function clientIpFromForwardedFor(header: string | null | undefined): string | null {
  const parts = String(header ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const index = parts.length - 1 - TRUSTED_PROXY_HOPS;
  return index >= 0 ? parts[index] : parts[0];
}
