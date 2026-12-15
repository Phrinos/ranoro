import { cn } from '@/lib/utils';

/** Ancho y márgenes del sitio (1280 px, como la maqueta A-Sitio). */
export function Container({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn('mx-auto w-full max-w-[80rem] px-5 md:px-10', className)}>{children}</div>;
}
