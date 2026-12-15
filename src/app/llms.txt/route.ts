import { buildLlmsTxt } from '@/lib/site/llms';
import { getSiteContact } from '@/lib/site/contact';

// Se regenera con el sitio (ISR, 10 min) para tomar el teléfono y el WhatsApp de Opciones (D3).
export const revalidate = 600;

export async function GET() {
  const contact = await getSiteContact();
  return new Response(buildLlmsTxt(contact), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'public, max-age=600, s-maxage=600',
    },
  });
}
