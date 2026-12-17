import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { BUSINESS, PROMO } from '@/lib/constants/business';
import { tokenHex } from '@/lib/design/tokens';
import { PROMISE_DAYS_TEXT, PROMO_PRICE_TEXT, capitalize } from '@/lib/site/content';
import { OG_IMAGE } from '@/lib/site/metadata';

export const alt = OG_IMAGE.alt;
export const size = { width: OG_IMAGE.width, height: OG_IMAGE.height };
export const contentType = 'image/png';

// Satori no lee fuentes variables ni woff2: usa instancias estáticas en TTF de la misma Archivo (assets/fonts/OFL.txt).
// El logo va en assets/brand/ y NUNCA en public/: si @vercel/nft traza un archivo de public/ dentro de
// .next/standalone/public/, @apphosting/adapter-nextjs omite copiar el resto de public/ y todas las imágenes dan 404.
const FONT_DIR = join(process.cwd(), 'assets/fonts');
const LOGO_FILE = join(process.cwd(), 'assets/brand/ranoro-logo.png');

export default async function OpengraphImage() {
  const [display, text, logoBuffer] = await Promise.all([
    readFile(join(FONT_DIR, 'og-archivo-condensed-900.ttf')),
    readFile(join(FONT_DIR, 'og-archivo-500.ttf')),
    readFile(LOGO_FILE),
  ]);
  const logoSrc = `data:image/png;base64,${logoBuffer.toString('base64')}`;
  const background = tokenHex('site', 'background');
  const foreground = tokenHex('site', 'foreground');
  const muted = tokenHex('site', 'muted-foreground');
  const brand = tokenHex('site', 'brand');
  const brandForeground = tokenHex('site', 'brand-foreground');

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background,
          color: foreground,
          padding: '64px 72px',
          fontFamily: 'Archivo',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <img src={logoSrc} alt={BUSINESS.name} width={250} height={64} />
          <div style={{ display: 'flex', fontSize: 24, letterSpacing: 4, color: muted, textTransform: 'uppercase' }}>
            {`Carrocería · ${BUSINESS.address.city}`}
          </div>
        </div>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            fontFamily: 'Archivo Display',
            fontSize: 150,
            lineHeight: 0.9,
            textTransform: 'uppercase',
          }}
        >
          <span>Enderezado</span>
          <span>y pintura.</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'stretch' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: brand,
              color: brandForeground,
              padding: '10px 28px',
              fontFamily: 'Archivo Display',
              fontSize: 84,
            }}
          >
            {PROMO_PRICE_TEXT}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', paddingLeft: 28, fontSize: 30 }}>
            <span>{`Por ${PROMO.unit}, IVA incluido.`}</span>
            <span style={{ color: muted }}>{`${capitalize(PROMISE_DAYS_TEXT)} desde que tu auto ingresa.`}</span>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: 'Archivo Display', data: display, weight: 900, style: 'normal' },
        { name: 'Archivo', data: text, weight: 500, style: 'normal' },
      ],
    },
  );
}
