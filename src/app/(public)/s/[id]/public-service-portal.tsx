"use client";

// Interacción del portal /s/[id]: firmar, agendar, confirmar y cancelar. Cada acción es una Server Action y, al
// terminar, bien o con rechazo, la página vuelve a leer la copia pública en el servidor (router.refresh). El aviso
// va en la propia página: el portal no depende del montaje de toasts.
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

const VALUATION_INTRO = `Elige el día y la hora en que traerás tu vehículo: revisamos color y piezas y se deja el anticipo del ${Math.round(DEPOSIT_RATE * 100)}\u00a0%.`;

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
      <DialogContent className="flex max-h-11/12 w-11/12 flex-col gap-0 overflow-hidden rounded-lg p-0 sm:w-full sm:max-w-md">
        <div className="border-b p-4 sm:p-5">
          <DialogTitle className="flex items-center gap-2.5 pr-8">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-foreground" aria-hidden>
              {isReception ? <PenTool className="h-4 w-4" /> : <Key className="h-4 w-4" />}
            </span>
            {isReception ? "Autorización de ingreso" : "Conformidad de entrega"}
          </DialogTitle>
          <DialogDescription className="mt-3 rounded-md border bg-muted p-3 text-xs font-medium leading-relaxed text-foreground">
            {statement}
          </DialogDescription>
        </div>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-5">
          <dl className="divide-y rounded-lg border">
            <div className="flex items-center gap-3 px-4 py-3">
              <dt>
                <CarIcon className="h-4 w-4 text-subtle-foreground" aria-hidden />
                <span className="sr-only">Vehículo</span>
              </dt>
              <dd className="min-w-0 flex-1 truncate text-sm font-bold uppercase">{service.vehicleIdentifier || "Vehículo"}</dd>
            </div>
            <div className="flex items-center gap-3 px-4 py-3">
              <dt>
                <User className="h-4 w-4 text-subtle-foreground" aria-hidden />
                <span className="sr-only">Cliente</span>
              </dt>
              <dd className="min-w-0 flex-1 truncate text-sm font-semibold">{capitalizeWords(service.customerName) || "Cliente"}</dd>
            </div>
          </dl>

          <div className="relative h-48 shrink-0 touch-none overflow-hidden rounded-lg border-2 border-dashed border-border-strong bg-card">
            <p className="type-eyebrow pointer-events-none absolute left-4 top-3">Área de firma</p>
            <SignatureCanvas ref={sigCanvas} penColor="#000" canvasProps={{ className: "w-full h-full cursor-crosshair", "aria-label": "Área de firma" }} />
          </div>
          {error && (
            <p role="alert" className="flex items-center gap-2 text-sm font-medium text-destructive">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              {error}
            </p>
          )}
        </div>

        <div className="mt-auto flex justify-between gap-3 border-t p-4 sm:p-5">
          <Button variant="outline" onClick={() => sigCanvas.current?.clear()} disabled={isSaving} className="h-touch w-1/3">
            <Eraser className="mr-2 h-4 w-4" aria-hidden /> Limpiar
          </Button>
          <Button onClick={handleSave} disabled={isSaving} className="h-touch w-2/3">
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

  type ActionOutcome = "ok" | "rejected" | "network";

  const run = async (action: () => Promise<{ success: boolean; error?: string }>, success: string): Promise<ActionOutcome> => {
    setPendingAction(true);
    setNotice(null);
    try {
      const result = await action();
      if (!result.success) {
        setNotice({ kind: "error", text: result.error ?? "No se pudo completar la acción. Inténtalo de nuevo." });
        // El rechazo suele venir de un estado que cambió en otra pestaña o en el taller: se relee para no dejar
        // botones de una fase que ya pasó junto al aviso.
        startRefresh(() => router.refresh());
        return "rejected";
      }
      setNotice({ kind: "success", text: success });
      startRefresh(() => router.refresh());
      return "ok";
    } catch {
      setNotice({ kind: "error", text: "No hay conexión con el taller. Revisa tu internet e inténtalo de nuevo." });
      return "network";
    } finally {
      setPendingAction(false);
    }
  };

  const handleSaveSignature = async (dataUrl: string) => {
    if (!signatureType) return;
    const type = signatureType;
    const outcome = await run(
      () => saveSignatureAction(publicId, dataUrl, type),
      type === "reception" ? "Gracias: tu autorización quedó registrada." : "Gracias: tu conformidad de entrega quedó registrada.",
    );
    // Si el servidor rechazó (p. ej. la orden ya avanzó o ya se firmó en otra pestaña), cerramos el diálogo para dejar
    // visible el aviso de error y la vista refrescada; en error de red se conserva abierta para no perder la firma.
    if (outcome !== "network") setSignatureType(null);
  };

  // Fondo de página de la línea A: el layout de (public) todavía pinta el suyo.
  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-10 print:max-w-none print:p-0">
        {notice && (
          <div
            role={notice.kind === "error" ? "alert" : "status"}
            className={cn(
              "mb-5 flex items-start gap-3 rounded-lg border px-4 py-3 text-sm font-medium print:hidden",
              notice.kind === "error"
                ? "border-destructive/25 bg-destructive-soft text-destructive"
                : "border-success/25 bg-success-soft text-success",
            )}
          >
            {notice.kind === "error" ? (
              <AlertTriangle className="mt-px h-5 w-5 shrink-0" aria-hidden />
            ) : (
              <CheckCircle className="mt-px h-5 w-5 shrink-0" aria-hidden />
            )}
            <p className="flex-1 self-center">{notice.text}</p>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="-my-2.5 -mr-2.5 inline-flex size-touch shrink-0 items-center justify-center rounded-full transition-colors hover:bg-foreground/5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Cerrar aviso"
            >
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
          onConfirm={async (scheduledAt) => {
            const outcome = await run(
              () => scheduleAppointmentAction(publicId, scheduledAt.toISOString()),
              !isBodywork
                ? "Tu cita quedó agendada. Te esperamos."
                : service.status === "Agendado"
                  ? "Tu cita de valoración cambió de fecha. Te esperamos."
                  : "Tu cita de valoración quedó agendada. Te esperamos.",
            );
            // En rechazo del servidor (p. ej. pestaña vieja cuya orden ya cambió), cerramos para mostrar aviso + fase actual.
            return outcome !== "network";
          }}
        />
      )}

      {isTicketOpen && (
        <TicketPreviewModal open onOpenChange={setIsTicketOpen} service={ticketServiceOf(service)} isPublicView />
      )}
    </div>
  );
}
