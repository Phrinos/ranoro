// src/app/(app)/servicios/components/GuidedInspectionWizard.tsx
"use client";

import React, { useState } from 'react';
import { useFormContext, Controller } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { FormField, FormItem } from '@/components/ui/form';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { cn } from "@/lib/utils";
import Image from "next/image";
import { PhotoUploader } from './PhotoUploader'; 
import { Card, CardContent } from '@/components/ui/card';
import type { SafetyCheckStatus } from '@/types';
import { Label } from '@/components/ui/label';


interface GuidedInspectionWizardProps {
    inspectionItems: { name: `safetyInspection.${string}`; label: string }[];
    onClose: () => void;
    serviceId: string;
    onPhotoUploaded: (fieldName: `safetyInspection.${string}`, url: string) => void;
}

export function GuidedInspectionWizard({ inspectionItems, onClose, serviceId, onPhotoUploaded }: GuidedInspectionWizardProps) {
    const { control, getValues, setValue, watch } = useFormContext();
    const [currentIndex, setCurrentIndex] = useState(0);
    const currentItem = inspectionItems[currentIndex];
    
    const progress = ((currentIndex + 1) / inspectionItems.length) * 100;

    const goToNext = () => {
        if (currentIndex < inspectionItems.length - 1) {
            setCurrentIndex(currentIndex + 1);
        } else {
            onClose(); // Close when the last item is done
        }
    };

    const goToPrev = () => {
        if (currentIndex > 0) {
            setCurrentIndex(currentIndex - 1);
        }
    };

    const handleStatusChange = (newStatus: Exclude<SafetyCheckStatus, 'na'>) => {
        const currentItemName = currentItem.name;
        const currentValue = getValues(currentItemName) || { photos: [], notes: '' };
        setValue(currentItemName, { ...currentValue, status: newStatus }, { shouldDirty: true });
    };
    
    // Suave sin elegir y sólido al elegirse; el texto y la palomita dicen el estado, no solo el color.
    const statusOptions: { value: Exclude<SafetyCheckStatus, 'na'>; label: string; idle: string; selected: string }[] = [
        { value: 'ok', label: 'Bien', idle: 'border-success/40 bg-success-soft text-success hover:bg-success/15 hover:text-success', selected: 'border-success bg-success text-success-foreground ring-success hover:bg-success/90 hover:text-success-foreground' },
        { value: 'atencion', label: 'Atención', idle: 'border-warning/40 bg-warning-soft text-warning hover:bg-warning/15 hover:text-warning', selected: 'border-warning bg-warning text-warning-foreground ring-warning hover:bg-warning/90 hover:text-warning-foreground' },
        { value: 'inmediata', label: 'Inmediata', idle: 'border-destructive/40 bg-destructive-soft text-destructive hover:bg-destructive/15 hover:text-destructive', selected: 'border-destructive bg-destructive text-destructive-foreground ring-destructive hover:bg-destructive/90 hover:text-destructive-foreground' },
    ];


    return (
        <div className="flex flex-col h-full p-4">
            <Progress value={progress} className="mb-4 w-full" aria-label="Avance de la revisión" />
            <div className="text-center mb-4">
                <p className="type-eyebrow">Punto <span className="tabular-nums">{currentIndex + 1} de {inspectionItems.length}</span></p>
                <h3 className="text-lg font-semibold">{currentItem.label}</h3>
            </div>

            <div className="grow space-y-4" key={currentItem.name}>
                <Controller
                    name={currentItem.name}
                    control={control}
                    defaultValue={{ status: 'na', photos: [], notes: '' }}
                    render={({ field }) => (
                        <div className="space-y-4">
                            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Estado del punto">
                                {statusOptions.map(status => {
                                    const isSelected = field.value?.status === status.value;
                                    return (
                                        <Button
                                            key={status.value}
                                            type="button"
                                            variant="outline"
                                            onClick={() => handleStatusChange(status.value)}
                                            aria-pressed={isSelected}
                                            className={cn(
                                                "h-12 gap-1.5 px-2 text-xs sm:text-sm",
                                                isSelected ? cn("ring-2 ring-offset-2", status.selected) : status.idle
                                            )}
                                        >
                                            {isSelected && <Check className="h-4 w-4 shrink-0" aria-hidden />}
                                            {status.label}
                                        </Button>
                                    );
                                })}
                            </div>
                            
                            <Card>
                              <CardContent className="p-4 space-y-4">
                                 <FormField
                                    control={control}
                                    name={`${currentItem.name}.notes`}
                                    render={({ field: notesField }) => (
                                      <FormItem>
                                        <Label htmlFor="inspection-point-notes">Notas</Label>
                                        <Textarea
                                          id="inspection-point-notes"
                                          placeholder="Detalles sobre este punto..."
                                          rows={2}
                                          {...notesField}
                                        />
                                      </FormItem>
                                    )}
                                  />
                                  
                                   <div className="space-y-2">
                                      <div>
                                        <p className="text-sm font-medium">Fotos</p>
                                        <p className="text-xs text-muted-foreground">Sube hasta 2 fotos como evidencia.</p>
                                      </div>
                                        <div className="grid grid-cols-2 gap-2">
                                            {(watch(currentItem.name)?.photos || []).map((photoUrl: string, pIndex: number) => (
                                                <div key={pIndex} className="relative aspect-video w-full bg-muted rounded-md overflow-hidden group">
                                                    <Image src={photoUrl} alt={`Foto ${pIndex + 1}`} fill style={{objectFit:"contain"}} sizes="150px" />
                                                </div>
                                            ))}
                                        </div>
                                       <PhotoUploader
                                            reportIndex={0} // Not needed for this context, but prop is required
                                            fieldName={currentItem.name} // Pass the specific field name
                                            serviceId={serviceId}
                                            onUploadComplete={(_fieldName, url) => onPhotoUploaded(currentItem.name, url)}
                                            photosLength={(watch(currentItem.name)?.photos || []).length}
                                            maxPhotos={2}
                                        />
                                   </div>
                                </CardContent>
                            </Card>

                        </div>
                    )}
                />
            </div>

            <div className="flex justify-between items-center pt-4 mt-auto">
                <Button type="button" variant="outline" onClick={goToPrev} disabled={currentIndex === 0} className="h-touch md:h-control">
                    <ArrowLeft className="mr-2 h-4 w-4" aria-hidden />
                    Anterior
                </Button>
                <Button type="button" onClick={goToNext} className="h-touch md:h-control">
                    {currentIndex === inspectionItems.length - 1 ? 'Finalizar' : 'Siguiente'}
                    <ArrowRight className="ml-2 h-4 w-4" aria-hidden />
                </Button>
            </div>
        </div>
    );
}
