import Link from 'next/link';
import { RanoroLogo } from '@/components/brand/ranoro-logo';
import { BUSINESS } from '@/lib/constants/business';
import { MAIN_NAV } from '@/lib/site/content';
import { SiteNav } from './site-nav';

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-border/80 bg-background/85 backdrop-blur-xl">
      <div className="mx-auto flex w-full max-w-[80rem] items-center justify-between gap-2.5 px-4 py-3 sm:gap-4 sm:px-5 md:px-10 md:py-3.5">
        <Link href="/" className="flex min-h-touch min-w-0 items-center gap-3 rounded-md">
          <RanoroLogo alt={BUSINESS.name} priority className="h-7 sm:h-8 md:h-9" />
          <span className="hidden border-l border-border-strong pl-3.5 text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase md:inline">
            Carrocería · {BUSINESS.address.city}
          </span>
        </Link>
        <SiteNav links={MAIN_NAV} />
      </div>
    </header>
  );
}
