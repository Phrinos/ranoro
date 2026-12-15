// Compresión de las fotos de «Cotiza con fotos» en el navegador, con canvas nativo (sin dependencias): lado mayor de
// 1600 px en WebP. Si el navegador no codifica WebP (Safari viejo), JPEG. Volver a dibujar la foto también le quita los
// metadatos EXIF (ubicación del teléfono, modelo de la cámara).
import { QUOTE_LIMITS, type QuotePhoto } from './shared';

export class PhotoCompressionError extends Error {}

const ATTEMPTS = [
  { side: QUOTE_LIMITS.photoMaxSide, quality: 0.8 },
  { side: 1280, quality: 0.72 },
  { side: 1024, quality: 0.65 },
] as const;

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; release: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Algunos navegadores no abren HEIC con createImageBitmap pero sí con <img>.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new PhotoCompressionError('No pudimos abrir esta foto. Prueba con otra (JPG o PNG).');
  }
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/** Foto lista para mandar: WebP (o JPEG) de hasta 1600 px y por debajo de `maxPhotoBytes`. */
export async function compressQuotePhoto(file: Blob): Promise<{ blob: Blob; contentType: QuotePhoto['contentType'] }> {
  const image = await decode(file);
  try {
    if (!image.width || !image.height) throw new PhotoCompressionError('No pudimos abrir esta foto. Prueba con otra (JPG o PNG).');
    for (const { side, quality } of ATTEMPTS) {
      const scale = Math.min(1, side / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new PhotoCompressionError('Tu navegador no pudo preparar la foto. Prueba con otro navegador.');
      ctx.drawImage(image.source, 0, 0, canvas.width, canvas.height);

      let blob = await toBlob(canvas, 'image/webp', quality);
      if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', quality);
      if (!blob || (blob.type !== 'image/webp' && blob.type !== 'image/jpeg')) continue;
      if (blob.size <= QUOTE_LIMITS.maxPhotoBytes) return { blob, contentType: blob.type };
    }
    throw new PhotoCompressionError('Esta foto es demasiado pesada. Prueba con otra.');
  } finally {
    image.release();
  }
}
