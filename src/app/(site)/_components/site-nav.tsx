'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';

interface NavLink {
  href: string;
  label: string;
}

function isCurrent(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

/** Isla cliente del encabezado: estado activo de la navegación y el menú móvil. */
export function SiteNav({ links }: { links: readonly NavLink[] }) {
  const pathname = usePathname() ?? '/';
  // El menú recuerda la ruta en la que se abrió: el layout persiste entre navegaciones (también con «atrás»), y al
  // cambiar de página queda cerrado sin un efecto que lo reinicie.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const close = () => setOpenAt(null);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpenAt(null);
      buttonRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  // Sin `cn` de @/lib/utils ni lucide: mantiene mínimo el bundle cliente del sitio (LCP móvil).
  const desktopLinkClass = (href: string) =>
    `relative rounded-full px-3.5 py-2 text-sm font-medium transition-colors ${
      isCurrent(pathname, href)
        ? 'bg-secondary text-foreground font-semibold'
        : 'text-foreground/80 hover:bg-secondary/70 hover:text-foreground'
    }`;

  const mobileLinkClass = (href: string) =>
    `flex min-h-touch items-center rounded-xl px-4 py-3 text-base font-medium transition-colors ${
      isCurrent(pathname, href)
        ? 'bg-secondary text-foreground font-semibold'
        : 'text-foreground/85 hover:bg-secondary/60 hover:text-foreground'
    }`;

  return (
    <>
      <nav aria-label="Principal" className="hidden lg:block">
        <ul className="flex items-center gap-1">
          {links.map((link) => (
            <li key={link.href}>
              <Link
                href={link.href}
                className={desktopLinkClass(link.href)}
                aria-current={isCurrent(pathname, link.href) ? 'page' : undefined}
              >
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
        <Link
          href="/cotiza"
          onClick={close}
          className="inline-flex min-h-touch items-center whitespace-nowrap rounded-full bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 sm:px-5 sm:text-sm"
        >
          Cotiza con fotos
        </Link>
        <button
          ref={buttonRef}
          type="button"
          className="inline-flex min-h-touch min-w-touch items-center justify-center rounded-full border border-border-strong bg-card text-foreground transition-colors hover:bg-secondary lg:hidden"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpenAt(open ? null : pathname)}
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            {open ? <path d="M18 6 6 18M6 6l12 12" /> : <path d="M4 6h16M4 12h16M4 18h16" />}
          </svg>
          <span className="sr-only">{open ? 'Cerrar menú' : 'Abrir menú'}</span>
        </button>
      </div>

      <div id={panelId} hidden={!open} className="absolute inset-x-0 top-full z-40 border-b border-border bg-background/95 shadow-xl backdrop-blur-xl lg:hidden">
        <nav aria-label="Principal (móvil)">
          <ul className="mx-auto flex max-w-[80rem] flex-col gap-1 px-5 py-4 md:px-10">
            {links.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className={mobileLinkClass(link.href)}
                  aria-current={isCurrent(pathname, link.href) ? 'page' : undefined}
                  onClick={close}
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </>
  );
}
