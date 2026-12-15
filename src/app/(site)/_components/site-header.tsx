import Link from 'next/link';
import { Wordmark } from '@/components/brand/wordmark';
import { BUSINESS } from '@/lib/constants/business';
import { MAIN_NAV } from '@/lib/site/content';
import { SiteNav } from './site-nav';

export function SiteHeader() {
  return (
    <header className="relative">
      <div className="mx-auto flex w-full max-w-[80rem] items-center justify-between gap-6 px-5 py-5 md:px-10 md:py-7">
        <Link href="/" className="flex min-h-touch items-center gap-3.5">
          <Wordmark variant="condensed" title={BUSINESS.name} className="h-6 md:h-7" />
          <span className="hidden text-xs tracking-[0.18em] text-muted-foreground uppercase sm:inline">
            Carrocería · {BUSINESS.address.city}
          </span>
        </Link>
        <SiteNav links={MAIN_NAV} />
      </div>
    </header>
  );
}
