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

  // Sin `cn` de @/lib/utils: arrastraría al cliente el catálogo de carrocería y tailwind-merge (LCP móvil del sitio).
  const linkClass = (href: string) =>
    `underline-offset-[6px] decoration-2 decoration-brand transition-colors hover:text-foreground ${
      isCurrent(pathname, href) ? 'text-foreground underline' : 'text-foreground/80'
    }`;

  return (
    <>
      <nav aria-label="Principal" className="hidden lg:block">
        <ul className="flex items-center gap-7 text-[0.9375rem]">
          {links.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className={linkClass(link.href)} aria-current={isCurrent(pathname, link.href) ? 'page' : undefined}>
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="flex items-center gap-2">
        <Link
          href="/cotiza"
          onClick={close}
          className="inline-flex min-h-touch items-center bg-primary px-4 text-sm font-bold text-primary-foreground transition-colors hover:bg-primary/85 sm:px-5 sm:text-[0.9375rem]"
        >
          Cotiza con fotos
        </Link>
        <button
          ref={buttonRef}
          type="button"
          className="inline-flex min-h-touch min-w-touch items-center justify-center border border-border-strong text-foreground lg:hidden"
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

      <div id={panelId} hidden={!open} className="absolute inset-x-0 top-full z-40 border-y border-border bg-background lg:hidden">
        <nav aria-label="Principal (móvil)">
          <ul className="mx-auto flex max-w-[80rem] flex-col px-5 py-3 md:px-10">
            {links.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className={`flex min-h-touch items-center py-3 text-lg ${linkClass(link.href)}`}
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
