// src/components/shared/unified-preview-dialog.tsx
"use client";

import React from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { SaleReceipt } from '@/types';

interface UnifiedPreviewDialogProps {
  open: boolean;
  onOpenChange: (isOpen: boolean) => void;
  title: string;
  children: React.ReactNode;
  footerContent?: React.ReactNode;
  /** Con venta, el diálogo toma el ancho de ticket de 80 mm. */
  sale?: SaleReceipt;
}

export function UnifiedPreviewDialog({ 
  open, 
  onOpenChange, 
  title, 
  children,
  footerContent,
  sale,
}: UnifiedPreviewDialogProps) {
  const isTicket = sale !== undefined;

  // Use a specific class for ticket previews to control width, otherwise use a larger default
  const dialogWidthClass = isTicket ? 'sm:max-w-[350px]' : 'sm:max-w-4xl';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("max-h-[90vh] flex flex-col p-0 no-print", dialogWidthClass)}>
        <DialogHeader className="p-6 pb-2">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Contenido del documento listo para imprimir o compartir.
          </DialogDescription>
        </DialogHeader>
        <div className={cn(
          "printable-content grow overflow-y-auto px-6 bg-muted/30 pb-6 print:bg-white print:p-0",
          isTicket && "flex justify-center" // Center the ticket within the scroll area
        )}>
          <div className={cn(
            "bg-white mx-auto my-4 shadow-lg w-full print:shadow-none",
            isTicket && "w-[300px]" // Fix ticket width for consistent rendering
          )}>
            {children}
          </div>
        </div>
        {footerContent && (
            <DialogFooter className="p-4 border-t shrink-0 bg-background sm:justify-end no-print">
                {footerContent}
            </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
