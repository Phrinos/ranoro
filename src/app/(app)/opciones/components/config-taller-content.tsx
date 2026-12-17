"use client";

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useForm, useWatch, FormProvider } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Form } from '@/components/ui/form';
import { Save, Crop, Loader2, AlertTriangle } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { storage } from '@/lib/firebaseClient';
import { ref, uploadString, getDownloadURL } from 'firebase/storage';
import { optimizeImage } from '@/lib/utils';
import Image from 'next/image';
import ReactCrop, { centerCrop, makeAspectCrop, type Crop as ReactCropType } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import { useAuthContext } from '@/lib/contexts/auth-context';
import { useWorkshopConfig } from '@/lib/workshop/use-workshop-config';
import { fetchWorkshopConfig, getWorkshopContact, saveWorkshopContact, saveWorkshopProfile } from '@/lib/workshop/client';
import {
  profileFormValues,
  profileFromForm,
  workshopProfileFormSchema,
  type WorkshopProfileFormValues,
} from '@/lib/workshop/forms';
import type { WorkshopContact } from '@/lib/workshop/config';

import { InfoGeneralCard } from './config-taller/info-general-card';
import { ContactoAdicionalCard } from './config-taller/contacto-adicional-card';
import { FuncionesCard } from './config-taller/funciones-card';
import { ClosedDatesCard } from './config-taller/closed-dates-card';

const CONTACT_FORM_FIELDS = ['contactPersonName', 'contactPersonPhone', 'contactPersonRole'] as const;

export function ConfigTallerPageContent() {
  const { toast } = useToast();
  const { currentUser } = useAuthContext();
  const canSave = currentUser?.role === 'Superadministrador';
  const { config } = useWorkshopConfig();
  const [contact, setContact] = useState<WorkshopContact | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isCropping, setIsCropping] = useState(false);
  const [imgSrc, setImgSrc] = useState('');
  const [crop, setCrop] = useState<ReactCropType>();
  const [completedCrop, setCompletedCrop] = useState<ReactCropType>();
  const imgRef = useRef<HTMLImageElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  const methods = useForm<WorkshopProfileFormValues>({
    resolver: zodResolver(workshopProfileFormSchema),
    defaultValues: profileFormValues(config, {
      contactPersonName: null,
      contactPersonPhone: null,
      contactPersonRole: null,
    }),
  });

  // El formulario se llena una sola vez, con una lectura fresca de ambos documentos (no con la caché de la sesión,
  // que puede traer lo de otro equipo): así un refresco no pisa lo que se escribe ni se guarda sobre datos viejos.
  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchWorkshopConfig(), getWorkshopContact()])
      .then(([freshConfig, freshContact]) => {
        if (cancelled) return;
        setContact(freshContact);
        methods.reset(profileFormValues(freshConfig, freshContact));
        setHydrated(true);
      })
      .catch((error: unknown) => {
        console.error('No se pudo leer la configuración del taller:', error instanceof Error ? error.message : String(error));
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [methods]);
  const watchedLogoUrl = useWatch({ control: methods.control, name: 'logoUrl' });

  const onSubmit = useCallback(async (values: WorkshopProfileFormValues) => {
    if (!canSave || !currentUser || !hydrated) {
      toast({ title: 'Sin permiso', description: 'Solo el Superadministrador puede cambiar los datos del taller.', variant: 'destructive' });
      return;
    }
    const actor = { id: currentUser.id, name: currentUser.name };
    const { profile, features, contact: nextContact } = profileFromForm(values);
    const contactDirty = CONTACT_FORM_FIELDS.some((key) => nextContact[key] !== (contact?.[key] ?? null));
    let profileSaved = false;
    try {
      const saved = await saveWorkshopProfile(profile, features, actor);
      profileSaved = true;
      if (contactDirty) await saveWorkshopContact(nextContact, actor);
      methods.reset(profileFormValues(saved, contactDirty ? nextContact : contact ?? nextContact));
      if (contactDirty) setContact(nextContact);
      toast({ title: 'Información guardada', description: 'Se actualizaron los datos del taller.' });
    } catch (error) {
      console.error('Error al guardar la configuración del taller:', error instanceof Error ? error.message : String(error));
      toast({
        title: profileSaved ? 'Guardado incompleto' : 'Error al guardar',
        description: profileSaved
          ? 'Se guardaron los datos del taller, pero no el contacto interno. Intenta de nuevo.'
          : 'No se guardó ningún cambio. Intenta de nuevo.',
        variant: 'destructive',
      });
    }
  }, [canSave, currentUser, hydrated, methods, contact, toast]);

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const reader = new FileReader();
      reader.addEventListener('load', () => {
        setImgSrc(String(reader.result));
        setIsCropping(true);
      });
      reader.readAsDataURL(e.target.files[0]);
      e.target.value = '';
    }
  };

  const onImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const { width, height } = e.currentTarget;
    const aspect = 16 / 6;
    const newCrop = centerCrop(
      makeAspectCrop({ unit: '%', width: 90 }, aspect, width, height),
      width, height
    );
    setCrop(newCrop);
  };

  const handleCropComplete = useCallback(async () => {
    if (!previewCanvasRef.current || !imgRef.current || !completedCrop) return;

    const canvas = previewCanvasRef.current;
    const image = imgRef.current;

    setIsUploading(true);
    toast({ title: 'Subiendo logo...', description: 'Por favor, espere.' });

    try {
      const scaleX = image.naturalWidth / image.width;
      const scaleY = image.naturalHeight / image.height;
      canvas.width = completedCrop.width * scaleX;
      canvas.height = completedCrop.height * scaleY;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(image, completedCrop.x * scaleX, completedCrop.y * scaleY, completedCrop.width * scaleX, completedCrop.height * scaleY, 0, 0, canvas.width, canvas.height);
      const base64Image = canvas.toDataURL('image/png');

      const optimizedUrl = await optimizeImage(base64Image, 400, 0.9, 'image/png');
      const storageRef = ref(storage, `workshop-logos/logo-${Date.now()}.png`);
      await uploadString(storageRef, optimizedUrl, 'data_url');
      const downloadURL = await getDownloadURL(storageRef);

      methods.setValue('logoUrl', downloadURL, { shouldDirty: true, shouldValidate: true });
      toast({ title: 'Logo listo', description: 'Guarda los cambios para usarlo en tickets y en el portal.' });
    } catch (e) {
      console.error(e instanceof Error ? e.message : String(e));
      toast({ title: 'Error al subir', variant: 'destructive' });
    } finally {
      setIsUploading(false);
      setIsCropping(false);
      setImgSrc('');
    }
  }, [completedCrop, methods, toast]);

  if (loadFailed) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm max-w-3xl">
        <AlertTriangle className="h-5 w-5 text-destructive shrink-0" />
        <p>No se pudo cargar la configuración del taller. Revisa tu conexión y recarga la página; no guardes hasta que cargue.</p>
      </div>
    );
  }

  if (!hydrated) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const { isDirty, isSubmitting } = methods.formState;

  return (
    <>
      <FormProvider {...methods}>
        <Form {...methods}>
          <form onSubmit={methods.handleSubmit(onSubmit)} noValidate className="space-y-6 max-w-5xl">
            {!canSave && (
              <p className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
                Solo el Superadministrador puede cambiar estos datos.
              </p>
            )}
            <fieldset disabled={!canSave} className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-5 gap-6 items-start">
                <div className="md:col-span-3">
                  <InfoGeneralCard
                    watchedLogoUrl={watchedLogoUrl}
                    fileInputRef={fileInputRef}
                    isUploading={isUploading}
                    onFileChange={onFileChange}
                  />
                </div>
                <div className="md:col-span-2 space-y-6">
                  <FuncionesCard />
                  <ContactoAdicionalCard />
                  <ClosedDatesCard />
                </div>
              </div>
            </fieldset>
            <div className="flex items-center justify-end gap-3 pt-4 pb-2 sticky bottom-0 bg-background/90 backdrop-blur-sm border-t mt-4 -mx-1 px-1 py-3">
              {isDirty && <span className="text-xs text-muted-foreground">Hay cambios sin guardar</span>}
              <Button
                type="submit"
                className="bg-primary hover:bg-primary/90 text-white gap-2 h-10 px-6"
                disabled={!canSave || !isDirty || isSubmitting || isUploading}
              >
                <Save className="h-4 w-4" />
                {isSubmitting ? 'Guardando...' : 'Guardar cambios'}
              </Button>
            </div>
          </form>
        </Form>
      </FormProvider>

      <Dialog open={isCropping} onOpenChange={setIsCropping}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Recortar Logo</DialogTitle>
          </DialogHeader>
          <div className="my-4 flex justify-center">
            {imgSrc && (
              <ReactCrop
                crop={crop}
                onChange={(c) => setCrop(c)}
                onComplete={(c) => setCompletedCrop(c)}
                aspect={16 / 6}
                minWidth={100}
              >
                <Image
                  ref={imgRef}
                  src={imgSrc}
                  alt="Imagen para recortar"
                  onLoad={onImageLoad}
                  width={600}
                  height={400}
                  style={{ maxHeight: '70vh', objectFit: 'contain' }}
                  sizes="100vw"
                />
              </ReactCrop>
            )}
          </div>
          <canvas ref={previewCanvasRef} className="hidden" />
          <DialogFooter>
            <Button onClick={handleCropComplete} disabled={isUploading}>
              <Crop className="mr-2 h-4 w-4" />
              Recortar y Subir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
