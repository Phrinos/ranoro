// src/app/(app)/ticket/components/TicketContent.tsx
// Single source of truth for 80mm receipt-format ticket rendering.
"use client";

import type { SaleReceipt, ServiceRecord, Vehicle, User } from '@/types';
import { format, isValid } from 'date-fns';
import { es } from 'date-fns/locale';
import React, { useMemo } from 'react';
import { cn, formatCurrency, formatNumber } from "@/lib/utils";
import { parseDate } from '@/lib/forms';
import Image from 'next/image';
import { round2, splitIva, toNumber } from '@/lib/money';
import { WALK_IN_CUSTOMER, saleCreditState } from '@/lib/pos/sale-math';
import { displayServiceFolio } from '@/lib/service-folio';
import { toTicketSettings, type TicketSettings } from '@/lib/workshop/config';
import { useWorkshopConfig } from '@/lib/workshop/use-workshop-config';
import { getBodyPanel, getTreatment, serviceLineOf } from '@/lib/bodywork';
import { PROMO } from '@/lib/constants/business';
import { DEPOSIT_TERMS } from '@/lib/constants/legal-text';
import { balancePaymentsOf, depositPaymentsOf, depositShown } from '@/lib/bodywork-flow';
import { formatDayKey, formatMx, parseAnyDate } from '@/lib/date-mx';
import { hasPromise } from '@/lib/service-promise';

const PROMO_TEXT = `Promo $${PROMO.pricePerPanelMXN.toLocaleString('es-MX')} por pieza${PROMO.ivaIncluded ? ', IVA incluido' : ''}`;

const textOf = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Un anticipo del ticket (D30): de `payments` con `kind: 'deposit'` o, en la copia pública sin pagos, de `depositAmount`. */
interface DepositLine {
  amount: number;
  label: string;
  folio: string | null;
}

function depositLinesOf(service: ServiceRecord): DepositLine[] {
  const label = (date: unknown, method: unknown) => {
    const when = parseAnyDate(date);
    const parts = [when ? formatMx(when, 'dd/MM/yyyy') : null, textOf(method)].filter(Boolean);
    return parts.length > 0 ? `Anticipo (${parts.join(', ')})` : 'Anticipo';
  };
  const fromPayments = depositPaymentsOf(service.payments).map((p) => ({
    amount: toNumber(p.amount),
    label: label(p.date, p.method),
    folio: textOf(p.folio),
  }));
  if (fromPayments.some((p) => p.amount > 0)) return fromPayments;
  const amount = depositShown(service);
  return amount > 0 ? [{ amount, label: label(service.depositPaidAt, null), folio: null }] : [];
}

export interface TicketContentProps {
  sale?: SaleReceipt;
  service?: ServiceRecord;
  vehicle?: Vehicle;
  technician?: User;
  /** Sustituye la configuración guardada (vista previa de Opciones › Ticket). */
  previewWorkshopInfo?: Partial<TicketSettings>;
}

/**
 * 80mm receipt-format ticket.
 * Renders a sale (SaleReceipt) or a service (ServiceRecord).
 * Used as the *single* ticket rendering component across the entire app.
 */
export const TicketContent = React.forwardRef<HTMLDivElement, TicketContentProps>(
  ({ sale, service, vehicle, technician, previewWorkshopInfo }, ref) => {
    const { config } = useWorkshopConfig();
    const settings: TicketSettings = { ...toTicketSettings(config), ...previewWorkshopInfo };

    const {
      logoWidth, blankLinesTop, blankLinesBottom,
      headerFontSize, bodyFontSize, itemsFontSize, totalsFontSize, footerFontSize,
      name, nameBold, phone, phoneBold, addressLine1, addressLine1Bold,
      addressLine2, addressLine2Bold, cityState, cityStateBold,
      footerLine1, footerLine1Bold, footerLine2, footerLine2Bold,
      fixedFooterText, fixedFooterTextBold, logoUrl,
    } = settings;

    const operation = sale || service;
    // Una venta u orden cancelada lleva la marca en el propio ticket: la imagen copiada o compartida no pasa por comprobante válido.
    const cancellation = useMemo(() => {
      const source: Record<string, unknown> | undefined = sale ?? service;
      if (!source || source.status !== 'Cancelado') return null;
      const when = parseAnyDate(source.cancellationTimestamp);
      return {
        title: sale ? 'VENTA CANCELADA' : 'ORDEN CANCELADA',
        when: when ? formatMx(when, 'dd/MM/yyyy HH:mm') : null,
        reason: textOf(source.cancellationReason),
      };
    }, [sale, service]);
    const isBodywork = !!service && serviceLineOf(service) === 'bodywork';
    // D13: lo mecánico solo en órdenes de mecánica y con la mecánica encendida.
    const showMechanical = !!service && config.features.mecanica && !isBodywork;
    const promisedDay =
      service?.promisedDeliveryDate && hasPromise(service) && service.status !== 'Cancelado' ? formatDayKey(service.promisedDeliveryDate, 'dd/MM/yyyy') : null;
    const hasPromoItems = isBodywork && (service?.serviceItems ?? []).some((item) => item.promoApplied);
    const operationId = sale ? sale.id : displayServiceFolio(service);
    const depositLines = useMemo(() => (service ? depositLinesOf(service) : []), [service]);
    const depositTotal = round2(depositLines.reduce((sum, line) => sum + line.amount, 0));
    // D30: con anticipo y sin entregar, el ticket es el recibo del anticipo; al entregar, el de siempre con el anticipo.
    const isDepositReceipt = !!service && depositTotal > 0 && service.status !== 'Entregado' && service.status !== 'Cancelado';

    const operationDate = useMemo(() => {
      if (sale) return parseDate(sale.saleDate);
      if (service && isDepositReceipt) return parseDate(service.depositPaidAt) || parseDate(service.serviceDate);
      if (service) return parseDate(service.deliveryDateTime) || parseDate(service.serviceDate);
      return new Date();
    }, [sale, service, isDepositReceipt]);

    const formattedOperationDateTime =
      operationDate && isValid(operationDate)
        ? format(operationDate, "dd/MM/yyyy HH:mm:ss", { locale: es })
        : 'N/A';

    const formattedPrintDateTime = format(new Date(), "dd/MM/yyyy HH:mm:ss", { locale: es });

    const calculatedTotals = useMemo(() => {
      // SHARED-09: el IVA se desglosa siempre con splitIva (el mismo redondeo que la venta y la hoja de servicio).
      if (sale) {
        const totalAmount = toNumber(sale.totalAmount);
        if (sale.subTotal != null && sale.tax != null) return { subTotal: toNumber(sale.subTotal), tax: toNumber(sale.tax), totalAmount };
        const { net, iva } = splitIva(totalAmount);
        return { subTotal: net, tax: iva, totalAmount };
      }
      if (service) {
        const itemsTotal = (service.serviceItems || []).reduce(
          (sum, item) => sum + (Number(item.sellingPrice) || 0), 0
        );
        const { net, iva } = splitIva(itemsTotal);
        return { subTotal: net, tax: iva, totalAmount: itemsTotal };
      }
      return { subTotal: 0, tax: 0, totalAmount: 0 };
    }, [sale, service]);

    const { subTotal, tax, totalAmount } = calculatedTotals;
    const items = sale?.items || [];
    const serviceItems = service?.serviceItems || [];
    const balance = round2(totalAmount - depositTotal);
    const listedPayments = depositTotal > 0 ? balancePaymentsOf(operation?.payments) : operation?.payments ?? [];
    const vehicleLabel = vehicle ? `${vehicle.make} ${vehicle.model} (${vehicle.licensePlate})` : service?.vehicleIdentifier;

    const customerNameToDisplay =
      sale?.customerName || service?.customerName || vehicle?.ownerName || WALK_IN_CUSTOMER;
    const changeGiven = toNumber(sale?.changeGiven);
    const credit = sale ? saleCreditState(sale) : null;

    const renderLine = (label: string, value: string, isBold = false) => (
      <div className="flex justify-between">
        <span>{label}</span>
        <span className={cn(isBold && "font-semibold")}>{value}</span>
      </div>
    );

    const renderDashedLine = () => (
      <div className="border-t border-dashed border-neutral-400 mt-2 mb-1" />
    );

    return (
      <div
        ref={ref}
        data-format="receipt"
        // 80mm paper ≈ 302px at 96 dpi (80mm × 96 / 25.4 ≈ 302)
        className="font-mono bg-white text-black p-2 mx-auto"
        style={{ width: '302px', minWidth: '302px', maxWidth: '302px' }}
      >
        {Array.from({ length: blankLinesTop || 0 }).map((_, i) => (
          <div key={`top-${i}`} style={{ height: '10px' }}>&nbsp;</div>
        ))}

        {/* Header */}
        <div className="text-center mb-1 space-y-0 leading-tight">
          {logoUrl && (
            <div
              className="mx-auto mb-1 relative"
              style={{ width: logoWidth ? `${logoWidth}px` : '120px', height: `${(logoWidth || 120) / 3}px` }}
            >
              <Image
                src={logoUrl}
                alt="Logo"
                fill
                style={{ objectFit: 'contain' }}
                crossOrigin="anonymous"
                unoptimized
              />
            </div>
          )}
          <div style={{ fontSize: `${headerFontSize}px` }}>
            <p className={cn({ "font-bold": !!nameBold })}>{name}</p>
            {addressLine1 && <p className={cn({ "font-bold": !!addressLine1Bold })}>{addressLine1}</p>}
            {addressLine2 && <p className={cn({ "font-bold": !!addressLine2Bold })}>{addressLine2}</p>}
            {cityState && <p className={cn({ "font-bold": !!cityStateBold })}>{cityState}</p>}
            {phone && <p className={cn({ "font-bold": !!phoneBold })}>Tel: {phone}</p>}
          </div>
        </div>

        {renderDashedLine()}

        {cancellation && (
          <div className="border-2 border-black text-center my-1 py-1 px-1 leading-tight" style={{ fontSize: `${bodyFontSize}px` }}>
            <p className="font-bold">*** {cancellation.title} ***</p>
            {cancellation.when && <p>Cancelada el {cancellation.when}</p>}
            {cancellation.reason && <p className="wrap-break-word">Motivo: {cancellation.reason}</p>}
            <p className="font-semibold">Sin validez como comprobante</p>
          </div>
        )}

        {isDepositReceipt && (
          <div className="font-bold text-center my-1" style={{ fontSize: `${bodyFontSize}px` }}>
            RECIBO DE ANTICIPO
          </div>
        )}

        {/* Document info */}
        <div style={{ fontSize: `${bodyFontSize}px` }}>
          <div>Fecha: {formattedOperationDateTime}</div>
          <div>Impreso el: {formattedPrintDateTime}</div>
          <div>Folio: {operationId}</div>
          {vehicleLabel && <div className="wrap-break-word">Vehículo: {vehicleLabel}</div>}
          <div>Cliente: {customerNameToDisplay}</div>
          {service?.serviceAdvisorName && <div>Asesor: {service.serviceAdvisorName}</div>}
          {technician && <div>Técnico: {technician.name}</div>}
          {promisedDay && <div className="font-semibold">Entrega comprometida: {promisedDay}</div>}
        </div>

        {renderDashedLine()}

        <div className="font-semibold text-center my-1" style={{ fontSize: `${bodyFontSize}px` }}>
          DETALLE
        </div>

        {/* Items */}
        <div className="py-0.5 space-y-1" style={{ fontSize: `${itemsFontSize}px` }}>
          {items
            .filter((item) => item.inventoryItemId !== 'COMMISSION_FEE')
            .map((item, idx) => {
              const quantity = toNumber(item.quantity);
              const unitPrice = item.unitPrice ?? (quantity ? toNumber(item.total) / quantity : 0);
              const totalPrice = item.totalPrice ?? item.total ?? unitPrice * quantity;
              const itemName = item.itemName || 'Artículo';
              return (
                <div key={`sale-${idx}`}>
                  <div className="w-full">{itemName}</div>
                  <div className="flex justify-between">
                    <span>&nbsp;&nbsp;{item.quantity} x {formatCurrency(unitPrice)}</span>
                    <span className="font-medium">{formatCurrency(totalPrice)}</span>
                  </div>
                </div>
              );
            })}

          {isBodywork && serviceItems.map((item, idx) => {
            const description = item.itemName?.trim() || null;
            const panelLabel = item.panel && item.panel !== 'other' ? getBodyPanel(item.panel)?.label : null;
            const panel = panelLabel ?? description ?? 'Pieza';
            const treatment = getTreatment(item.treatment)?.label ?? item.name;
            const listPrice = Number(item.listPrice) || 0;
            const sellingPrice = Number(item.sellingPrice) || 0;
            return (
              <div key={`bodywork-${idx}`}>
                <div className="flex justify-between gap-2 font-semibold">
                  <span className="min-w-0 wrap-break-word">{panel}</span>
                  <span className="shrink-0">{formatCurrency(sellingPrice)}</span>
                </div>
                {description && description !== panel && <div className="pl-2 wrap-break-word">{description}</div>}
                {treatment && treatment !== panel && <div className="pl-2">{treatment}</div>}
                {listPrice > sellingPrice && (
                  <div className="flex justify-between gap-2 pl-2 text-neutral-600">
                    <span>Precio regular</span>
                    <span className="shrink-0 line-through">{formatCurrency(listPrice)}</span>
                  </div>
                )}
                {item.promoApplied && <div className="pl-2 font-semibold">* Promoción por pieza</div>}
              </div>
            );
          })}

          {!isBodywork && serviceItems.map((item, idx) => (
            <div key={`service-${idx}`}>
              <div className="flex justify-between font-semibold">
                <span>{item.itemName || item.name}</span>
                <span>{formatCurrency(item.sellingPrice)}</span>
              </div>
              {item.suppliesUsed && item.suppliesUsed.length > 0 &&
                item.suppliesUsed.map((supply, supplyIdx) => (
                  <div key={`supply-${supplyIdx}`} className="flex justify-between text-neutral-600 pl-2">
                    <span>- {supply.supplyName}</span>
                    <span>Cant: {supply.quantity}</span>
                  </div>
                ))
              }
            </div>
          ))}
        </div>

        {renderDashedLine()}

        {/* Totals */}
        <div className="space-y-0 mt-1" style={{ fontSize: `${totalsFontSize}px` }}>
          {renderLine("Subtotal:", formatCurrency(subTotal))}
          {renderLine("IVA:", formatCurrency(tax))}
          <div className="flex justify-between font-bold">
            <span>TOTAL:</span>
            <span>{formatCurrency(totalAmount)}</span>
          </div>
        </div>

        {depositTotal > 0 && (
          <>
            {renderDashedLine()}
            <div className="space-y-0 mt-1" style={{ fontSize: `${totalsFontSize}px` }}>
              {depositLines.map((line, index) => (
                <div key={`deposit-${index}`}>
                  <div className="flex justify-between gap-2">
                    <span className="min-w-0 wrap-break-word">{line.label}</span>
                    <span className="shrink-0">{formatCurrency(line.amount)}</span>
                  </div>
                  {line.folio && <div className="pl-2 wrap-break-word">Folio: {line.folio}</div>}
                </div>
              ))}
              {service?.status !== 'Cancelado' && (
                <div className="flex justify-between gap-2 font-bold">
                  <span>{isDepositReceipt ? 'SALDO AL ENTREGAR:' : 'SALDO:'}</span>
                  <span className="shrink-0">{formatCurrency(balance)}</span>
                </div>
              )}
            </div>
          </>
        )}

        {/* Payments */}
        {!isDepositReceipt && listedPayments.length > 0 && (
          <>
            {renderDashedLine()}
            <div className="text-center" style={{ fontSize: `${bodyFontSize}px` }}>
              <p className="font-bold">{depositTotal > 0 ? 'Pago del saldo:' : 'Forma(s) de Pago:'}</p>
              <div className="text-center">
                {listedPayments.map((p, index) => (
                  <p key={index}>
                    {textOf(p.method)}: {formatCurrency(toNumber(p.amount))}
                    {textOf(p.folio) && ` (Folio: ${textOf(p.folio)})`}
                  </p>
                ))}
              </div>
            </div>
            {changeGiven > 0 && (
              <div className="mt-1" style={{ fontSize: `${bodyFontSize}px` }}>
                {renderLine("Recibido en efectivo:", formatCurrency(sale?.cashReceived))}
                {renderLine("Cambio:", formatCurrency(changeGiven), true)}
              </div>
            )}
            {credit?.status && credit.status !== 'Cancelado' && (
              <div className="mt-1" style={{ fontSize: `${bodyFontSize}px` }}>
                {renderLine("A crédito:", formatCurrency(credit.credit))}
                {credit.paid > 0 && renderLine("Abonado:", formatCurrency(credit.paid))}
                {renderLine("Saldo pendiente:", formatCurrency(credit.pending), true)}
              </div>
            )}
          </>
        )}

        {isDepositReceipt && (
          <>
            {renderDashedLine()}
            <p className="mt-1 text-center leading-tight" style={{ fontSize: `${bodyFontSize}px` }}>
              {DEPOSIT_TERMS.short}
            </p>
          </>
        )}

        {hasPromoItems && (
          <>
            {renderDashedLine()}
            <div className="mt-1 text-center" style={{ fontSize: `${bodyFontSize}px` }}>
              <div className="font-semibold">* {PROMO_TEXT}</div>
              {PROMO.conditions.map((condition) => (
                <p key={condition} className="text-[10px] leading-tight">{condition}</p>
              ))}
            </div>
          </>
        )}

        {/* Próximo servicio */}
        {showMechanical && service?.nextServiceInfo?.date &&
          isValid(parseDate(service.nextServiceInfo.date)!) && (
            <>
              {renderDashedLine()}
              <div className="mt-1 text-center" style={{ fontSize: `${bodyFontSize}px` }}>
                <div className="font-semibold">PRÓXIMO SERVICIO</div>
                <p className="text-xs">
                  {format(parseDate(service.nextServiceInfo.date)!, "dd MMMM yyyy", { locale: es })}
                  {service.nextServiceInfo.mileage &&
                    typeof service.nextServiceInfo.mileage === 'number' &&
                    isFinite(service.nextServiceInfo.mileage) && (
                      <><br />o a los {formatNumber(service.nextServiceInfo.mileage)} km</>
                    )}
                </p>
              </div>
            </>
          )}

        {renderDashedLine()}

        {/* Footer */}
        <div className="text-center mt-1 space-y-0" style={{ fontSize: `${footerFontSize}px` }}>
          {footerLine1 && <div className={cn({ "font-bold": !!footerLine1Bold })}>{footerLine1}</div>}
          {footerLine2 && <div className={cn({ "font-bold": !!footerLine2Bold })}>{footerLine2}</div>}
        </div>

        {fixedFooterText && (
          <>
            {renderDashedLine()}
            <div
              className="text-center mt-1 whitespace-pre-wrap"
              style={{ fontSize: `${footerFontSize ? footerFontSize - 2 : 8}px` }}
            >
              <p className={cn({ "font-bold": !!fixedFooterTextBold })}>{fixedFooterText}</p>
            </div>
          </>
        )}

        {Array.from({ length: blankLinesBottom || 0 }).map((_, i) => (
          <div key={`bottom-${i}`} style={{ height: '10px' }}>&nbsp;</div>
        ))}
      </div>
    );
  }
);

TicketContent.displayName = "TicketContent";
