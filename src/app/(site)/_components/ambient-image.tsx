import Image from 'next/image';
import { AMBIENT_IMAGES, type AmbientImageId } from '@/lib/site/content';
import { cn } from '@/lib/utils';

interface AmbientImageProps {
  id: AmbientImageId;
  alt: string;
  sizes: string;
  className?: string;
  priority?: boolean;
  /** Solo usar `fill` dentro de un contenedor `relative` con alto o proporción definidos. */
  fill?: boolean;
}

/** Fotografía ilustrativa del taller con tamaño intrínseco y prioridad LCP controlada (sin CLS). */
export function AmbientImage({ id, alt, sizes, className, priority = false, fill = false }: AmbientImageProps) {
  const image = AMBIENT_IMAGES[id];
  const fetchPriority = priority ? 'high' : undefined;
  if (fill) {
    return (
      <Image
        src={image.src}
        alt={alt}
        fill
        sizes={sizes}
        priority={priority}
        fetchPriority={fetchPriority}
        className={cn('bg-muted object-cover', className)}
      />
    );
  }
  return (
    <Image
      src={image.src}
      width={image.width}
      height={image.height}
      alt={alt}
      sizes={sizes}
      priority={priority}
      fetchPriority={fetchPriority}
      className={cn('h-auto w-full rounded-2xl bg-muted object-cover', className)}
    />
  );
}
