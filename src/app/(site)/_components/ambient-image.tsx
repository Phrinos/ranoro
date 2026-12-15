import Image from 'next/image';
import { AMBIENT_IMAGES, type AmbientImageId } from '@/lib/site/content';
import { cn } from '@/lib/utils';

interface AmbientImageProps {
  id: AmbientImageId;
  alt: string;
  sizes: string;
  className?: string;
  priority?: boolean;
}

/** Foto de ambiente (IA, D10) con su tamaño real: sin saltos de diseño mientras carga. */
export function AmbientImage({ id, alt, sizes, className, priority }: AmbientImageProps) {
  const image = AMBIENT_IMAGES[id];
  return (
    <Image
      src={image.src}
      width={image.width}
      height={image.height}
      alt={alt}
      sizes={sizes}
      priority={priority}
      className={cn('h-auto w-full bg-muted object-cover', className)}
    />
  );
}
