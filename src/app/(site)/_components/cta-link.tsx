import Link from 'next/link';
import { cn } from '@/lib/utils';

const VARIANTS = {
  primary: 'bg-primary text-primary-foreground shadow-md hover:bg-primary/90 hover:shadow-lg',
  outline: 'border border-border-strong bg-card/80 text-foreground backdrop-blur-xs hover:border-foreground/40 hover:bg-accent',
  subtle: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
} as const;

const SIZES = {
  md: 'px-5 py-2.5 text-sm sm:text-[0.9375rem]',
  lg: 'px-7 py-3.5 text-base',
} as const;

interface CtaLinkProps {
  href: string;
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  className?: string;
  children: React.ReactNode;
  external?: boolean;
}

/** Enlace con forma de botón píldora; las rutas internas van con next/link y las externas abren en otra pestaña. */
export function CtaLink({ href, variant = 'primary', size = 'lg', className, children, external }: CtaLinkProps) {
  const classes = cn(
    'inline-flex min-h-touch items-center justify-center gap-2 rounded-full font-bold transition-all',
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
