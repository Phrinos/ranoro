import type { MetadataRoute } from 'next';
import { PRIVATE_PATHS, SITEMAP_URL } from '@/lib/site/seo';

// Un solo grupo: los buscadores y los asistentes de IA (de búsqueda, de usuario y de entrenamiento) heredan `*`. Un
// grupo propio por bot reemplazaría a `*` y tendría que repetir los Disallow (WEB-31). Se conserva la decisión previa
// del dueño de dejar entrar a los bots de IA.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: [...PRIVATE_PATHS] }],
    sitemap: SITEMAP_URL,
  };
}
