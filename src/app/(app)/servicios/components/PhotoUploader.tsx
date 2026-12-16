
// src/app/(app)/servicios/components/PhotoUploader.tsx
"use client";

import React, { useRef, useState, useCallback } from "react";
import { ref, uploadString, getDownloadURL } from "firebase/storage";
import { Loader2, Camera } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { optimizeImage } from "@/lib/utils";
import { storage } from "@/lib/firebaseClient";

interface PhotoUploaderProps {
  reportIndex?: number;
  fieldName?: `safetyInspection.${string}` | `photoReports.${number}`;
  serviceId: string;
  onUploadComplete: (fieldNameOrIndex: number | `safetyInspection.${string}` | `photoReports.${number}`, url: string) => void;
  photosLength: number;
  disabled?: boolean;
  maxPhotos?: number;
}

const MAX_FILE_SIZE_MB = 10;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
const ALLOWED_FILE_TYPES = ["image/jpeg", "image/png", "image/webp"];

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([
    p,
    new Promise<T>((_, rej) => setTimeout(() => rej(new Error("Upload timeout")), ms)),
  ]);

export function PhotoUploader({
  reportIndex,
  fieldName,
  serviceId,
  onUploadComplete,
  photosLength,
  disabled,
  maxPhotos = 3,
}: PhotoUploaderProps) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);

  const uploadOne = useCallback(async (file: File): Promise<boolean> => {
    if (!ALLOWED_FILE_TYPES.includes(file.type)) {
        toast({ title: "Tipo de archivo no válido", description: `«${file.name}» no es una imagen jpg, png o webp.`, variant: "destructive" });
        return false;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
        toast({ title: "Archivo demasiado grande", description: `«${file.name}» pesa más de ${MAX_FILE_SIZE_MB} MB.`, variant: "destructive" });
        return false;
    }
    if (!storage) {
        toast({ title: "Storage no disponible", description: "No se ha podido conectar con el servidor de almacenamiento.", variant: "destructive" });
        return false;
    }
    try {
        const dataUrl = await optimizeImage(file, 1280);
        // storage.rules acepta nombres de hasta 160 caracteres: el original se recorta.
        const safeBase = file.name.replace(/\s+/g, "_").replace(/[^a-zA-Z0-9._-]/g, "").slice(0, 80);
        const fileName = `${Date.now()}_${safeBase}.jpg`;
        const photoRef = ref(storage, `service-photos/${serviceId}/${fileName}`);

        await withTimeout(uploadString(photoRef, dataUrl, "data_url"), 20000);
        const downloadURL = await getDownloadURL(photoRef);

        const identifier = fieldName ?? reportIndex ?? 0;
        onUploadComplete(identifier, downloadURL);
        return true;
    } catch (err) {
        console.error("Error al subir:", err);
        let errorMessage = "Ocurrió un error desconocido.";
        if (err instanceof Error) {
            if (String(err).includes("CORS") || String(err).includes("preflight")) {
              errorMessage = "Bloqueado por CORS. Este dominio no está permitido para subir a Storage (configura CORS del bucket).";
            } else if (err.message.includes("storage/unauthorized") || err.message.includes("storage/object-not-found")) {
                errorMessage = "No tienes permisos para realizar esta acción.";
            } else if (err.message.includes("network-request-failed")) {
                errorMessage = "Error de red. Por favor, comprueba tu conexión a internet.";
            } else {
                errorMessage = err.message;
            }
        }
        toast({ title: "Error al subir la imagen", description: errorMessage, variant: "destructive" });
        return false;
    }
  }, [serviceId, onUploadComplete, reportIndex, fieldName, toast]);

  // Galería o cámara (sin `capture`, que en el celular abría solo la cámara) y varias fotos a la vez, hasta el tope.
  const handlePhotoUpload = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;

    if (!serviceId || serviceId === 'new') {
        toast({ title: "Guarda el servicio primero", description: "Debes guardar el servicio antes de poder añadir fotos.", variant: "destructive" });
        return;
    }

    const room = maxPhotos - photosLength;
    if (room <= 0) {
        toast({ title: `Límite de ${maxPhotos} foto(s) excedido`, variant: "destructive" });
        return;
    }
    const batch = files.slice(0, room);
    if (files.length > room) {
        toast({ title: `Solo caben ${room} foto(s) más`, description: `Se subirán las primeras ${room}.` });
    }

    setIsUploading(true);
    toast({ title: batch.length > 1 ? `Subiendo ${batch.length} imágenes...` : "Subiendo imagen...", description: "Por favor, espere." });
    let uploaded = 0;
    try {
        for (const file of batch) {
            if (await uploadOne(file)) uploaded += 1;
        }
    } finally {
        setIsUploading(false);
    }
    if (uploaded > 0) {
        toast({ title: "¡Listo!", description: uploaded === 1 ? "Imagen añadida correctamente." : `${uploaded} imágenes añadidas.` });
    }
  }, [serviceId, photosLength, maxPhotos, uploadOne, toast]);

  const isDisabled = disabled || isUploading || photosLength >= maxPhotos;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-touch w-full gap-2 sm:h-9 sm:w-auto"
        onClick={() => fileInputRef.current?.click()}
        disabled={isDisabled}
        aria-busy={isUploading || undefined}
      >
        {isUploading ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        ) : (
          <Camera className="h-4 w-4" aria-hidden />
        )}
        {isUploading ? "Subiendo…" : "Añadir foto"}
        <span className="font-normal tabular-nums text-subtle-foreground">
          {photosLength}/{maxPhotos}
        </span>
      </Button>

      <input
        ref={fileInputRef}
        type="file"
        accept={ALLOWED_FILE_TYPES.join(",")}
        onChange={handlePhotoUpload}
        multiple={maxPhotos - photosLength > 1}
        className="hidden"
      />
    </>
  );
}

    