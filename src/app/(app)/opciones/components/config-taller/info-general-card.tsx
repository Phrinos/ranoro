import React from 'react';
import { useFormContext } from 'react-hook-form';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { FormField, FormItem, FormLabel, FormControl, FormMessage, FormDescription } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Building2, UploadCloud, Loader2, MapPin, Phone, Mail, MessageCircle } from 'lucide-react';
import Image from 'next/image';
import type { WorkshopProfileFormValues } from '@/lib/workshop/forms';

interface InfoGeneralCardProps {
  watchedLogoUrl: string;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  isUploading: boolean;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

type TextFieldName = Exclude<keyof WorkshopProfileFormValues, 'features'>;

const labelClass = 'text-xs uppercase tracking-wider text-muted-foreground font-bold';

function ProfileTextField({
  name,
  label,
  placeholder,
  icon: IconComponent,
  type = 'text',
  description,
}: {
  name: TextFieldName;
  label: string;
  placeholder?: string;
  icon?: React.ComponentType<{ className?: string }>;
  type?: 'text' | 'tel' | 'email' | 'url';
  description?: string;
}) {
  const { control } = useFormContext<WorkshopProfileFormValues>();
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel className={labelClass}>{label}</FormLabel>
          <FormControl>
            <div className="relative">
              {IconComponent && <IconComponent className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground/60" />}
              <Input
                type={type}
                className={IconComponent ? 'pl-9 h-10' : 'h-10'}
                placeholder={placeholder}
                {...field}
                value={field.value ?? ''}
              />
            </div>
          </FormControl>
          {description && <FormDescription className="text-[11px]">{description}</FormDescription>}
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

export const InfoGeneralCard: React.FC<InfoGeneralCardProps> = ({
  watchedLogoUrl,
  fileInputRef,
  isUploading,
  onFileChange,
}) => {
  return (
    <Card className="overflow-hidden border-border/50 shadow-xs transition-all hover:shadow-md">
      <CardHeader className="bg-linear-to-r from-muted/50 to-muted/10 border-b border-border/50 pb-6">
        <CardTitle className="text-xl flex items-center gap-2">
          <Building2 className="h-5 w-5 text-primary" />
          Perfil del Taller
        </CardTitle>
        <CardDescription>
          Datos públicos: salen en los tickets, en la hoja de servicio y en el portal del cliente. Lo que dejes vacío no se muestra.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-6 pt-6">
        <div className="flex flex-col sm:flex-row gap-6 items-center sm:items-start p-4 rounded-xl border border-dashed border-border/60 bg-muted/20">
          <div className="w-32 h-32 shrink-0 bg-white dark:bg-black rounded-2xl flex items-center justify-center border shadow-xs relative overflow-hidden group">
            {watchedLogoUrl ? (
              <Image src={watchedLogoUrl} alt="Logo del Taller" fill style={{ objectFit: 'contain', padding: '8px' }} sizes="128px" className="transition-transform group-hover:scale-105 duration-300" />
            ) : (
              <div className="text-center w-full">
                 <Building2 className="h-10 w-10 mx-auto text-muted-foreground/30 mb-1" />
                 <p className="text-[10px] uppercase font-bold text-muted-foreground/50">Sin logo</p>
              </div>
            )}
          </div>

          <div className="flex-1 w-full text-center sm:text-left pt-2">
            <h3 className="font-semibold text-base mb-1">Identidad Visual</h3>
            <p className="text-xs text-muted-foreground mb-4">
              Sube un logo (recomendado formato apaisado .png transparente).
            </p>
            <Button
              type="button"
              variant="default"
              size="sm"
              className="w-full sm:w-auto font-medium"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
            >
              {isUploading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <UploadCloud className="mr-2 h-4 w-4" />
              )}
              {isUploading ? 'Subiendo...' : 'Actualizar Logo'}
            </Button>
            <input
              type="file"
              ref={fileInputRef}
              className="hidden"
              accept="image/png, image/jpeg, image/webp"
              onChange={onFileChange}
            />
          </div>
        </div>

        <div className="space-y-4 pt-2">
          <ProfileTextField name="name" label="Nombre del taller" placeholder="Ranoro" icon={Building2} />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ProfileTextField name="phone" label="Teléfono" type="tel" placeholder="618 123 4567" icon={Phone} />
            <ProfileTextField
              name="whatsapp"
              label="WhatsApp"
              type="tel"
              placeholder="618 123 4567"
              icon={MessageCircle}
              description="El botón de WhatsApp aparece solo si capturas este número."
            />
          </div>

          <ProfileTextField name="email" label="Correo de contacto" type="email" placeholder="contacto@ejemplo.mx" icon={Mail} />

          <ProfileTextField name="addressLine1" label="Calle y número" placeholder="Calle 123" icon={MapPin} />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ProfileTextField name="addressLine2" label="Colonia y C.P." placeholder="Col. Centro, C.P. 34000" />
            <ProfileTextField name="cityState" label="Ciudad y estado" placeholder="Durango, Dgo." />
          </div>

          <ProfileTextField
            name="googleMapsUrl"
            label="URL de Google Maps"
            type="url"
            placeholder="https://maps.app.goo.gl/..."
            description="Si la dejas vacía, el botón de ubicación busca la dirección de arriba en Google Maps."
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ProfileTextField name="facebookUrl" label="Facebook" type="url" placeholder="https://www.facebook.com/..." />
            <ProfileTextField name="instagramUrl" label="Instagram" type="url" placeholder="https://www.instagram.com/..." />
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
