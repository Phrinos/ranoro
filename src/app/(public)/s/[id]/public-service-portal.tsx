"use client";

// Interacción del portal /s/[id]: firmar, agendar, confirmar y cancelar. Cada acción es una Server Action y, al
// terminar, la página vuelve a leer la copia pública en el servidor (router.refresh). El aviso va en la propia página:
// el portal no depende del montaje de toasts.
import { useEffect, useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import SignatureCanvas from "react-signature-canvas";
import { AlertTriangle, Car as CarIcon, CheckCircle, Eraser, Key, Loader2, PenTool, Save, User, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AppointmentScheduler } from "@/components/shared/AppointmentScheduler";
import { ServiceSheetContent, type SignatureType } from "@/components/shared/ServiceSheetContent";
import { getBodyPanel, getTreatment, serviceLineOf } from "@/lib/bodywork";
import { DEPOSIT_RATE, depositShown } from "@/lib/bodywork-flow";
import { SIGNATURE_STATEMENTS } from "@/lib/constants/legal-text";
import type { PublicServiceView, PublicWorkshop } from "@/lib/public-service";
import { capitalizeWords, cn } from "@/lib/utils";
import type { ServiceRecord } from "@/types";
import { cancelAppointmentAction, confirmAppointmentAction, saveSignatureAction, scheduleAppointmentAction } from "../actions";

// El ticket (html2canvas) solo se descarga si el cliente lo abre.
const TicketPreviewModal = dynamic(
  () => import("@/app/(app)/ticket/components/TicketPreviewModal").then((mod) => mod.TicketPreviewModal),
  { ssr: false },
);

type Notice = { kind: "success" | "error"; text: string };

const VALUATION_INTRO = `Elige el día y la hora en que traerás tu vehículo: revisamos color y piezas y se deja el anticipo del ${Math.round(DEPOSIT_RATE * 100)} %.`;

/** Lo que pinta el ticket de 80 mm, tomado de la vista pública (sin teléfono ni pagos: el anticipo, por su importe). */
function ticketServiceOf(view: PublicServiceView): ServiceRecord {
  return {
    id: view.serviceId ?? view.id,
    publicId: view.id,
    folio: view.folio,
    status: view.status,
    customerName: view.customerName,
    vehicleIdentifier: view.vehicleIdentifier,
    serviceAdvisorName: view.serviceAdvisorName,
    serviceDate: view.serviceDate,
    deliveryDateTime: view.deliveryDateTime,
    promisedDeliveryDate: view.promisedDeliveryDate,
    nextServiceInfo: view.nextServiceInfo,
    serviceLine: serviceLineOf(view),
    serviceItems: (view.serviceItems ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      itemName: item.itemName,
      sellingPrice: item.sellingPrice,
      panel: getBodyPanel(item.panel)?.id ?? null,
      treatment: getTreatment(item.treatment)?.id ?? null,
      listPrice: item.listPrice ?? null,
      promoApplied: item.promoApplied === true,
    })),
    totalCost: view.totalCost,
    depositAmount: view.depositAmount,
    depositPaidAt: view.depositPaidAt,
  };
}

function SignatureModal({
  type,
  service,
  isSaving,
  onClose,
  onSave,
}: {
  type: SignatureType;
  service: PublicServiceView;
  isSaving: boolean;
  onClose: () => void;
  onSave: (dataUrl: string) => void;
}) {
  const sigCanvas = useRef<InstanceType<typeof SignatureCanvas> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSave = () => {
    if (!sigCanvas.current || sigCanvas.current.isEmpty()) {
      setError("Traza tu firma en el recuadro.");
      return;
    }
    setError(null);
    onSave(sigCanvas.current.getTrimmedCanvas().toDataURL("image/png"));
  };

  const isReception = type === "reception";
  const statement = isReception
    ? serviceLineOf(service) === "bodywork"
      ? SIGNATURE_STATEMENTS.receptionBodywork
      : SIGNATURE_STATEMENTS.receptionMechanical
    : SIGNATURE_STATEMENTS.delivery;

  return (
    <Dialog open onOpenChange={(open) => !open && !isSaving && onClose()}>
      <DialogContent className="sm:max-w-md w-[95vw] rounded-3xl p-0 overflow-hidden flex flex-col max-h-[90vh] shadow-2xl border-0">
        <div
          className={cn(
            "relative p-5 pb-4 border-b",
            isReception ? "bg-linear-to-b from-primary/10 to-white border-primary/10" : "bg-linear-to-b from-green-500/10 to-white border-green-500/10",
          )}
        >
          <DialogTitle className={cn("text-xl font-black flex items-center gap-2.5", isReception ? "text-primary" : "text-green-700")}>
            <span className={cn("p-2 rounded-xl shadow-xs", isReception ? "bg-primary/10 text-primary" : "bg-green-500/10 text-green-600")}>
              {isReception ? <PenTool className="h-5 w-5" aria-hidden /> : <Key className="h-5 w-5" aria-hidden />}
            </span>
            {isReception ? "Autorización de ingreso" : "Conformidad de entrega"}
          </DialogTitle>
          <DialogDescription
            className={cn(
              "mt-3 p-3 rounded-xl border font-semibold text-xs leading-relaxed shadow-xs",
              isReception ? "bg-amber-50/80 text-amber-900 border-amber-100/50" : "bg-blue-50/80 text-blue-900 border-blue-100/50",
            )}
          >
            {statement}
          </DialogDescription>
        </div>

        <div className="px-5 py-4 overflow-y-auto bg-white flex-1 flex flex-col gap-4">
          <div className="bg-slate-50 border border-slate-100 rounded-2xl flex flex-col shadow-xs divide-y divide-slate-100">
            <div className="p-3 px-4 flex items-center gap-3">
              <div className="bg-white p-2.5 rounded-full border border-slate-200 shadow-xs shrink-0">
                <CarIcon className="h-4 w-4 text-slate-500" aria-hidden />
              </div>
              <p className="flex-1 font-black text-slate-800 text-sm truncate uppercase">{service.vehicleIdentifier || "Vehículo"}</p>
            </div>
            <div className="p-3 px-4 flex items-center gap-3">
              <div className="bg-white p-2.5 rounded-full border border-slate-200 shadow-xs shrink-0">
                <User className="h-4 w-4 text-slate-400" aria-hidden />
              </div>
              <p className="flex-1 font-bold text-slate-800 text-sm truncate">{capitalizeWords(service.customerName) || "Cliente"}</p>
            </div>
          </div>

          <div className="border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50/50 relative overflow-hidden h-[190px] touch-none shadow-inner shrink-0">
            <div className="absolute top-3 left-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest pointer-events-none">Área de firma</div>
            <SignatureCanvas ref={sigCanvas} penColor="#000" canvasProps={{ className: "w-full h-full cursor-crosshair", "aria-label": "Área de firma" }} />
          </div>
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}
        </div>

        <div className="p-5 border-t border-slate-100 bg-slate-50/50 flex justify-between gap-3 mt-auto">
          <Button
            variant="outline"
            onClick={() => sigCanvas.current?.clear()}
            disabled={isSaving}
            className="w-1/3 rounded-xl h-12 shadow-xs bg-white hover:bg-slate-50 text-slate-600 font-bold"
          >
            <Eraser className="mr-2 h-4 w-4 text-slate-400" aria-hidden /> Limpiar
          </Button>
          <Button
            onClick={handleSave}
            disabled={isSaving}
            className={cn(
              "w-2/3 rounded-xl h-12 text-white font-black shadow-md transition-all active:scale-[0.98]",
              isReception ? "bg-primary hover:bg-primary/90" : "bg-green-600 hover:bg-green-700",
            )}
          >
            {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Save className="mr-2 h-4 w-4" aria-hidden />}
            {isReception ? "Autorizar" : "Firmar"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PublicServicePortal({
  publicId,
  service,
  workshop,
}: {
  publicId: string;
  service: PublicServiceView;
  workshop: PublicWorkshop;
}) {
  const router = useRouter();
  const [isRefreshing, startRefresh] = useTransition();
  const [pendingAction, setPendingAction] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [signatureType, setSignatureType] = useState<SignatureType | null>(null);
  const [isScheduling, setIsScheduling] = useState(false);
  const [isTicketOpen, setIsTicketOpen] = useState(false);
  const isBusy = pendingAction || isRefreshing;
  const isBodywork = serviceLineOf(service) === "bodywork";
  // D32: con anticipo, la cita es la de ingreso que propuso el taller (igual que en las acciones del portal).
  const isIntake = isBodywork && service.status === "Agendado" && depositShown({ ...service }) > 0;

  // La firma que falta se pide sola una vez por estado de la orden; si el cliente la cierra, queda el botón.
  const pendingSignature: SignatureType | null =
    service.status === "En Taller" && !service.customerSignatureReception
      ? "reception"
      : service.status === "Entregado" && !service.customerSignatureDelivery
        ? "delivery"
        : null;
  const promptedFor = useRef<SignatureType | null>(null);
  useEffect(() => {
    if (pendingSignature && promptedFor.current !== pendingSignature) {
      promptedFor.current = pendingSignature;
      setSignatureType(pendingSignature);
    }
  }, [pendingSignature]);

  const run = async (action: () => Promise<{ success: boolean; error?: string }>, success: string): Promise<boolean> => {
    setPendingAction(true);
    setNotice(null);
    try {
      const result = await action();
      if (!result.success) {
        setNotice({ kind: "error", text: result.error ?? "No se pudo completar la acción. Inténtalo de nuevo." });
        return false;
      }
      setNotice({ kind: "success", text: success });
      startRefresh(() => router.refresh());
      return true;
    } catch {
      setNotice({ kind: "error", text: "No hay conexión con el taller. Revisa tu internet e inténtalo de nuevo." });
      return false;
    } finally {
      setPendingAction(false);
    }
  };

  const handleSaveSignature = async (dataUrl: string) => {
    if (!signatureType) return;
    const type = signatureType;
    const ok = await run(
      () => saveSignatureAction(publicId, dataUrl, type),
      type === "reception" ? "Gracias: tu autorización quedó registrada." : "Gracias: tu conformidad de entrega quedó registrada.",
    );
    if (ok) setSignatureType(null);
  };

  return (
    <>
      <main className="container mx-auto py-4 sm:py-8 print:max-w-none print:p-0">
        {notice && (
          <div
            role={notice.kind === "error" ? "alert" : "status"}
            className={cn(
              "mb-6 flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm font-medium print:hidden",
              notice.kind === "error" ? "border-red-200 bg-red-50 text-red-800" : "border-green-200 bg-green-50 text-green-800",
            )}
          >
            {notice.kind === "error" ? (
              <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden />
            ) : (
              <CheckCircle className="h-5 w-5 shrink-0" aria-hidden />
            )}
            <p className="flex-1">{notice.text}</p>
            <button type="button" onClick={() => setNotice(null)} className="shrink-0 rounded-full p-0.5 hover:bg-black/5" aria-label="Cerrar aviso">
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        )}
        <ServiceSheetContent
          service={service}
          workshop={workshop}
          isBusy={isBusy}
          onScheduleClick={() => setIsScheduling(true)}
          onConfirmClick={() =>
            void run(
              () => confirmAppointmentAction(publicId),
              isIntake ? "¡Gracias! Confirmaste la fecha de ingreso de tu vehículo." : "¡Gracias! Tu cita quedó confirmada.",
            )
          }
          onCancelAppointment={() =>
            void run(
              () => cancelAppointmentAction(publicId),
              isIntake
                ? "Rechazaste la fecha de ingreso. El taller te propondrá otra."
                : "Tu cita se canceló. Tu orden volvió a cotización y puedes agendar otra fecha.",
            )
          }
          onSignClick={setSignatureType}
          onShowTicketClick={service.status === "Entregado" ? () => setIsTicketOpen(true) : undefined}
        />
      </main>

      {signatureType && (
        <SignatureModal
          type={signatureType}
          service={service}
          isSaving={isBusy}
          onClose={() => setSignatureType(null)}
          onSave={handleSaveSignature}
        />
      )}

      {isScheduling && (
        <AppointmentScheduler
          open
          onOpenChange={setIsScheduling}
          closedDates={workshop.closedDates}
          title={isBodywork ? "Agendar valoración" : undefined}
          intro={isBodywork ? VALUATION_INTRO : undefined}
          onConfirm={(scheduledAt) =>
            run(
              () => scheduleAppointmentAction(publicId, scheduledAt.toISOString()),
              !isBodywork
                ? "Tu cita quedó agendada. Te esperamos."
                : service.status === "Agendado"
                  ? "Tu cita de valoración cambió de fecha. Te esperamos."
                  : "Tu cita de valoración quedó agendada. Te esperamos.",
            )
          }
        />
      )}

      {isTicketOpen && (
        <TicketPreviewModal open onOpenChange={setIsTicketOpen} service={ticketServiceOf(service)} isPublicView />
      )}
    </>
  );
}
