
"use client";

import React from 'react';
import { useFormContext, useFieldArray } from 'react-hook-form';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { FormField, FormItem } from '@/components/ui/form';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { PlusCircle, Trash2, Eye } from 'lucide-react';
import Image from 'next/image';
import { PhotoUploader } from './PhotoUploader';
import type { ServiceFormValues } from '@/schemas/service-form';

const MAX_PHOTOS_PER_REPORT = 20;

/**
 * Reportes de una sola categoría (recepción o servicio); el índice es el real del arreglo, que guarda todas (SRV-21).
 * `bare` lo pinta sin su tarjeta, para cuando ya vive dentro de otra (la columna de recepción).
 */
export function PhotoReportTab({
  category = 'service',
  bare = false,
  isReadOnly = false,
  canDelete = true,
}: {
  category?: 'service' | 'reception';
  bare?: boolean;
  isReadOnly?: boolean;
  canDelete?: boolean;
}) {
  const { control, watch, setValue } = useFormContext<ServiceFormValues>();
  const serviceId = watch('id');
  const reports = watch('photoReports');

  const { fields, append, remove } = useFieldArray({
    control,
    name: 'photoReports' as const,
  });

  // Los reportes viejos sin categoría son del servicio.
  const visible = fields.map((_, i) => i).filter((i) => (reports?.[i]?.category ?? 'service') === category);

  const handleAddReport = () => {
    append({
      category,
      photos: [],
      title: 'Fotografías del vehículo',
      description: '',
    });
  };

  const onPhotoUploaded = (reportIndex: number, url: string) => {
    const current = (watch(`photoReports.${reportIndex}.photos`) ?? []) as string[];
    setValue(`photoReports.${reportIndex}.photos`, [...current, url], { shouldDirty: true, shouldValidate: true });
  };

  const onViewImage = (url: string) => window.open(url, '_blank');

  const content = (
    <div className="space-y-3">
      {fields.map((field, index) => {
        if (!visible.includes(index)) return null;
        const photos = (watch(`photoReports.${index}.photos`) ?? []) as string[];
        const number = visible.indexOf(index) + 1;

        return (
          <div key={field.id} className="space-y-3 rounded-lg border bg-background p-3 sm:p-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-base font-bold">Reporte {number}</h4>
              {!isReadOnly && canDelete && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-touch text-destructive hover:bg-destructive-soft hover:text-destructive md:size-control"
                  onClick={() => remove(index)}
                  aria-label={`Eliminar reporte ${number}`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              )}
            </div>

            <FormField
              control={control}
              name={`photoReports.${index}.title`}
              render={({ field }) => (
                <FormItem>
                  <Label htmlFor={`photo-report-title-${index}`}>Descripción</Label>
                  <Textarea id={`photo-report-title-${index}`} placeholder="Describa el propósito de estas fotos..." {...field} />
                </FormItem>
              )}
            />

            {photos.length > 0 && (
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {photos.map((url, pIndex) => (
                  <li key={pIndex}>
                    <button
                      type="button"
                      className="group relative block aspect-video w-full overflow-hidden rounded-md bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      onClick={() => onViewImage(url)}
                      aria-label={`Ver foto ${pIndex + 1} en grande`}
                    >
                      <Image
                        src={url}
                        alt={`Foto ${pIndex + 1}`}
                        fill
                        style={{ objectFit: 'contain' }}
                        sizes="300px"
                        data-ai-hint="car damage photo"
                      />
                      <span className="absolute inset-0 flex items-center justify-center bg-overlay/45 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                        <span className="rounded-full bg-card p-2 text-foreground">
                          <Eye className="h-5 w-5" aria-hidden />
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {!isReadOnly && (
              <PhotoUploader
                reportIndex={index}
                serviceId={serviceId || ''}
                onUploadComplete={(_target, url) => onPhotoUploaded(index, url)}
                photosLength={photos.length}
                maxPhotos={MAX_PHOTOS_PER_REPORT}
              />
            )}
          </div>
        );
      })}

      {!isReadOnly && (
        <Button type="button" variant="outline" className="h-touch w-full sm:w-auto md:h-control" onClick={handleAddReport}>
          <PlusCircle className="mr-2 h-4 w-4" aria-hidden />
          Nuevo reporte fotográfico
        </Button>
      )}
    </div>
  );

  if (bare) return content;

  return (
    <Card>
      <CardHeader className="p-4 pb-3 sm:p-5 sm:pb-3">
        <CardTitle>Reporte fotográfico</CardTitle>
        <CardDescription>Documenta el proceso con imágenes. Puedes crear varios reportes.</CardDescription>
      </CardHeader>
      <CardContent className="p-4 pt-0 sm:p-5 sm:pt-0">{content}</CardContent>
    </Card>
  );
}
