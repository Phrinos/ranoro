// src/app/(app)/servicios/components/SafetyChecklist.tsx
"use client";

import React from 'react';
import { useFormContext } from "react-hook-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from "@/components/ui/button";
import { FormField, FormItem } from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PlayCircle } from "lucide-react";
import { safetyPoint, type SafetyInspection, type SafetyCheckStatus } from '@/types';
import { cn, normalizeDataUrl } from "@/lib/utils";
import Image from "next/image";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { GuidedInspectionWizard } from './GuidedInspectionWizard';

type InspectionItem = { name: `safetyInspection.${string}`; label: string };

const inspectionGroups: { title: string; items: InspectionItem[] }[] = [
  { title: "LUCES", items: [
    { name: "safetyInspection.luces_altas_bajas_niebla", label: "1. ALTAS, BAJAS Y NIEBLA" },
    { name: "safetyInspection.luces_cuartos", label: "2. CUARTOS DELANTEROS, TRASEROS Y LATERALES" },
    { name: "safetyInspection.luces_direccionales", label: "3. DIRECCIONALES E INTERMITENTES" },
    { name: "safetyInspection.luces_frenos_reversa", label: "4. FRENOS Y REVERSA" },
    { name: "safetyInspection.luces_interiores", label: "5. INTERIORES" },
  ]},
  { title: "FUGAS Y NIVELES", items: [
    { name: "safetyInspection.fugas_refrigerante", label: "6. REFRIGERANTE" },
    { name: "safetyInspection.fugas_limpiaparabrisas", label: "7. LIMPIAPARABRISAS" },
    { name: "safetyInspection.fugas_frenos_embrague", label: "8. FRENOS Y EMBRAGUE" },
    { name: "safetyInspection.fugas_transmision", label: "9. TRANSMISIÓN Y TRANSEJE" },
    { name: "safetyInspection.fugas_direccion_hidraulica", label: "10. DIRECCIÓN HIDRÁULICA" },
  ]},
  { title: "CARROCERÍA", items: [
    { name: "safetyInspection.carroceria_cristales_espejos", label: "11. CRISTALES / ESPEJOS" },
    { name: "safetyInspection.carroceria_puertas_cofre", label: "12. PUERTAS / COFRE / CAJUELA / SALPICADERA" },
    { name: "safetyInspection.carroceria_asientos_tablero", label: "13. ASIENTOS / TABLERO / CONSOLA" },
    { name: "safetyInspection.carroceria_plumas", label: "14. PLUMAS LIMPIAPARABRISAS" },
  ]},
  { title: "SUSPENSIÓN Y DIRECCIÓN", items: [
    { name: "safetyInspection.suspension_rotulas", label: "15. RÓTULAS Y GUARDAPOLVOS" },
    { name: "safetyInspection.suspension_amortiguadores", label: "16. AMORTIGUADORES" },
    { name: "safetyInspection.suspension_caja_direccion", label: "17. CAJA DE DIRECCIÓN" },
    { name: "safetyInspection.suspension_terminales", label: "18. TERMINALES DELANTERAS" },
  ]},
  { title: "LLANTAS (ESTADO Y PRESIÓN)", items: [
    { name: "safetyInspection.llantas_delanteras_traseras", label: "19. DELANTERAS / TRASERAS" },
    { name: "safetyInspection.llantas_refaccion", label: "20. REFACCIÓN" },
  ]},
  { title: "FRENOS", items: [
    { name: "safetyInspection.frenos_discos_delanteros", label: "21. DISCOS / BALATAS DELANTERAS" },
    { name: "safetyInspection.frenos_discos_traseros", label: "22. DISCOS / BALATAS TRASERAS" },
  ]},
  { title: "OTROS", items: [
    { name: "safetyInspection.otros_tuberia_escape", label: "23. TUBERÍA DE ESCAPE" },
    { name: "safetyInspection.otros_soportes_motor", label: "24. SOPORTES DE MOTOR" },
    { name: "safetyInspection.otros_claxon", label: "25. CLAXON" },
    { name: "safetyInspection.otros_inspeccion_sdb", label: "26. INSPECCIÓN DE SDB" },
  ]},
];

const SAFETY_STATUSES: readonly SafetyCheckStatus[] = ['ok', 'atencion', 'inmediata', 'na'];

/** Estado de un punto: el valor actual es un objeto; algunos registros viejos guardaron solo el estado como texto. */
function pointStatus(inspection: SafetyInspection | null | undefined, key: string): SafetyCheckStatus | undefined {
  const raw = inspection?.[key];
  if (typeof raw === 'string') return SAFETY_STATUSES.find((status) => status === raw);
  return safetyPoint(inspection, key)?.status;
}

// Semáforo con los tokens de estado; el texto siempre acompaña al color.
const STATUS_INFO: Record<SafetyCheckStatus, { label: string; dot: string; text: string }> = {
  ok: { label: "Bien", dot: "bg-success", text: "text-success" },
  atencion: { label: "Atención", dot: "bg-warning", text: "text-warning" },
  inmediata: { label: "Inmediata", dot: "bg-destructive", text: "text-destructive" },
  na: { label: "N/A", dot: "bg-border-strong", text: "text-subtle-foreground" },
};

const StatusIndicator = ({ status }: { status?: SafetyCheckStatus }) => {
  const currentStatus = STATUS_INFO[status || 'na'] || STATUS_INFO.na;

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <span className={cn("h-2.5 w-2.5 rounded-full", currentStatus.dot)} aria-hidden />
      <span className={cn("text-xs font-semibold", currentStatus.text)}>{currentStatus.label}</span>
    </div>
  );
};

const SafetyChecklistReport = ({ inspection, signatureDataUrl, technicianName }: {
  inspection: SafetyInspection,
  signatureDataUrl?: string;
  technicianName?: string;
}) => {
  const { control } = useFormContext();

  return (
    <div className="space-y-6">
       <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
          {inspectionGroups.map(group => (
            <div key={group.title}>
              <h4 className="type-eyebrow mb-2 border-b pb-1.5">{group.title}</h4>
              <div className="space-y-1">
                {group.items.map(item => {
                  const status = pointStatus(inspection, item.name.replace('safetyInspection.', ''));
                  return (
                    <div key={item.name} className="border-b border-dashed py-1.5 last:border-none">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="min-w-0">{item.label}</span>
                        <StatusIndicator status={status} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
                 <FormField
            control={control}
            name="safetyInspection.inspectionNotes"
            render={({ field }) => (
                <FormItem className="pt-4">
                    <Label htmlFor="inspection-notes" className="font-semibold">Observaciones generales de la inspección</Label>
                    <Textarea
                        id="inspection-notes"
                        placeholder="Anotaciones sobre la inspección, detalles de los puntos que requieren atención, etc."
                        className="min-h-24"
                        {...field}
                    />
                </FormItem>
            )}
        />
        <div>
            <p className="text-sm font-semibold">Firma del técnico</p>
            <div className="mt-2 flex min-h-24 flex-col items-center justify-center rounded-md border bg-background p-2">
                {signatureDataUrl ? (
                    <div className="relative w-full max-w-[200px] aspect-2/1">
                        <Image src={normalizeDataUrl(signatureDataUrl)} alt="Firma del técnico" fill style={{objectFit:"contain"}} sizes="200px" crossOrigin="anonymous"/>
                    </div>
                ) : (
                    <span className="text-sm text-muted-foreground">Firma automática del técnico.</span>
                )}
                 <p className="mt-2 text-xs font-semibold text-muted-foreground">{technicianName || 'Técnico no asignado'}</p>
            </div>
        </div>
    </div>
  )
}

interface SafetyChecklistProps {
  isWizardOpen: boolean;
  setIsWizardOpen: (isOpen: boolean) => void;
}

export const SafetyChecklist = ({ isWizardOpen, setIsWizardOpen }: SafetyChecklistProps) => {
  const { watch, setValue } = useFormContext();
  const inspectionData: SafetyInspection | undefined = watch('safetyInspection');
  const serviceId = watch('id');
  // SRV-24: el bloque «Firma del Técnico» es del técnico asignado, no del asesor.
  const signatureDataUrl: string | null | undefined = watch('technicianSignatureDataUrl');
  const technicianName: string | undefined = watch('technicianName');

  const hasInspectionData = !!inspectionData && Object.keys(inspectionData).some((key) => {
    const status = pointStatus(inspectionData, key);
    return !!status && status !== 'na';
  });

  const onPhotoUploaded = (fieldName: `safetyInspection.${string}`, url: string) => {
    const currentPhotos = watch(`${fieldName}.photos`) || [];
    setValue(`${fieldName}.photos`, [...currentPhotos, url], { shouldDirty: true });
  };
  


  return (
    <>
    <Card>
      <CardHeader className="p-4 sm:p-5">
        <CardTitle>Checklist de puntos de seguridad</CardTitle>
        <CardDescription>Documenta el estado de los componentes clave.</CardDescription>
        <ul className="flex flex-wrap gap-x-4 gap-y-2 pt-2 text-sm" aria-label="Significado de los colores">
          <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-success" aria-hidden /><span>Bien</span></li>
          <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-warning" aria-hidden /><span>Requiere atención</span></li>
          <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-destructive" aria-hidden /><span>Reparación inmediata</span></li>
        </ul>
      </CardHeader>
      
      <CardContent className="space-y-6 p-4 pt-0 sm:p-5 sm:pt-0">
         {!hasInspectionData && (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border-strong p-8 text-center">
                <Button type="button" size="lg" onClick={() => setIsWizardOpen(true)}>
                    <PlayCircle className="mr-2 h-5 w-5" aria-hidden />
                    Iniciar revisión guiada
                </Button>
                <p className="text-sm text-muted-foreground mt-4">Usa el asistente para una inspección rápida y estandarizada.</p>
            </div>
         )}

         {hasInspectionData && (
             <>
                <div className="flex justify-end">
                    <Button type="button" variant="outline" onClick={() => setIsWizardOpen(true)}>
                        <PlayCircle className="mr-2 h-4 w-4" aria-hidden />
                        Continuar revisión
                    </Button>
                </div>
                <SafetyChecklistReport
                  inspection={inspectionData ?? {}}
                  signatureDataUrl={signatureDataUrl ?? undefined}
                  technicianName={technicianName}
                />
             </>
         )}
      </CardContent>
    </Card>

    <Dialog open={isWizardOpen} onOpenChange={setIsWizardOpen}>
        <DialogContent className="sm:max-w-md p-0">
            <DialogHeader className="p-4 pb-0 sr-only">
              <DialogTitle>Asistente de Revisión de Seguridad</DialogTitle>
              <DialogDescription>Complete cada punto de la inspección de manera secuencial.</DialogDescription>
            </DialogHeader>
              <GuidedInspectionWizard 
                  inspectionItems={inspectionGroups.flatMap(g => g.items)}
                  onClose={() => setIsWizardOpen(false)}
                  serviceId={serviceId}
                  onPhotoUploaded={onPhotoUploaded}
              />
        </DialogContent>
    </Dialog>
    </>
  );
};
