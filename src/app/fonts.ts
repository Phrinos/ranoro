import localFont from 'next/font/local';

// Archivo (SIL OFL 1.1, assets/fonts/OFL.txt) partida en tres instancias de la variable de Google Fonts, recortadas a
// latín y español: texto (ancho 100 %, peso 400–900), condensada del sitio (62 %, 800–900) y ancha de la app (112 %,
// 800). La variable completa pesaba 90 KB y frenaba el LCP móvil del sitio; así el sitio baja ~50 KB y la app ~42 KB.
// `--font-display` (globals.css) elige la condensada o la ancha. Las tres se declaran en el layout raíz, así que la de
// texto y la condensada (la del h1 del sitio, su LCP) se precargan en todas las rutas, también en la app; la ancha
// no, porque en la app solo la usan los títulos de exhibición.

export const archivo = localFont({
  src: '../../assets/fonts/archivo-text.woff2',
  weight: '400 900',
  style: 'normal',
  display: 'swap',
  variable: '--font-archivo',
  adjustFontFallback: 'Arial',
});

export const archivoCondensed = localFont({
  src: '../../assets/fonts/archivo-condensed.woff2',
  weight: '800 900',
  style: 'normal',
  display: 'swap',
  variable: '--font-archivo-condensed',
  adjustFontFallback: 'Arial',
  declarations: [{ prop: 'font-stretch', value: '62%' }],
});

export const archivoWide = localFont({
  src: '../../assets/fonts/archivo-wide.woff2',
  weight: '800',
  style: 'normal',
  display: 'swap',
  variable: '--font-archivo-wide',
  adjustFontFallback: 'Arial',
  declarations: [{ prop: 'font-stretch', value: '112%' }],
  preload: false,
});
