import { PROMO_PRICE_TEXT } from '@/lib/site/content';

/**
 * Dibujo técnico del sedán con la pieza marcada (línea A, D11). SVG en línea: sin red ni JavaScript, y con colores de
 * los tokens del ámbito (el rojo de marca es la pieza).
 */
export function CarDiagram({ label = 'Puerta delantera' }: { label?: string }) {
  return (
    <figure className="m-0">
      <svg
        viewBox="0 0 600 300"
        className="block h-auto w-full"
        role="img"
        aria-label={`Silueta de un sedán con la ${label.toLowerCase()} marcada como la pieza a reparar`}
      >
        <ellipse cx="300" cy="236" rx="270" ry="10" className="fill-muted" />
        <path
          d="M40 210 L32 176 L62 146 L196 132 L262 74 L404 70 L472 122 L560 132 L576 168 L570 210 L502 210 A42 42 0 0 0 418 210 L182 210 A42 42 0 0 0 98 210 Z"
          fill="none"
          className="stroke-foreground"
          strokeWidth="2"
        />
        <path d="M252 134 L346 130 L346 208 L252 208 Z" className="fill-brand" opacity="0.9" />
        <path
          d="M214 132 L266 80 L340 78 L340 128 Z M352 78 L398 76 L452 124 L352 128 Z"
          fill="none"
          className="stroke-subtle-foreground"
          strokeWidth="1.5"
        />
        <line x1="440" y1="126" x2="440" y2="208" className="stroke-subtle-foreground" strokeWidth="1.5" />
        <circle cx="140" cy="210" r="34" className="fill-background stroke-foreground" strokeWidth="2" />
        <circle cx="460" cy="210" r="34" className="fill-background stroke-foreground" strokeWidth="2" />
        <circle cx="140" cy="210" r="13" fill="none" className="stroke-subtle-foreground" strokeWidth="1.5" />
        <circle cx="460" cy="210" r="13" fill="none" className="stroke-subtle-foreground" strokeWidth="1.5" />
        <line x1="299" y1="170" x2="299" y2="276" className="stroke-foreground" strokeWidth="1" />
        <text x="310" y="272" className="fill-foreground" fontSize="15" fontWeight="700">
          {label} · {PROMO_PRICE_TEXT}
        </text>
      </svg>
      <figcaption className="mt-4 text-[0.8125rem] text-muted-foreground">
        Cotizamos pieza por pieza: sabes el precio antes de empezar.
      </figcaption>
    </figure>
  );
}
