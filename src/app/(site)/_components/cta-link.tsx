import Link from 'next/link';
import { cn } from '@/lib/utils';

const VARIANTS = {
  // En el sitio `primary` es el rojo de marca: el único acento y el CTA (D11).
  primary: 'bg-primary text-primary-foreground hover:bg-primary/85',
  outline: 'border border-border-strong text-foreground hover:bg-accent',
} as const;

const SIZES = {
  md: 'px-5 py-3 text-[0.9375rem]',
  lg: 'px-7 py-4 text-[1.0625rem]',
} as const;

interface CtaLinkProps {
  href: string;
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  className?: string;
  children: React.ReactNode;
  external?: boolean;
}

/** Enlace con forma de botón; las rutas internas van con next/link y las externas abren en otra pestaña. */
export function CtaLink({ href, variant = 'primary', size = 'lg', className, children, external }: CtaLinkProps) {
  const classes = cn(
    'inline-flex min-h-touch items-center justify-center gap-2 font-bold transition-colors',
    VARIANTS[variant],
    SIZES[size],
    className,
  );
  if (external) {
    return (
      <a href={href} className={classes} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={classes}>
      {children}
    </Link>
  );
}
