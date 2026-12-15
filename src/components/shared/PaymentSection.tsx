// src/components/shared/PaymentSection.tsx
"use client";

import React, { useMemo } from "react";
import { useFormContext, useFieldArray, useWatch } from "react-hook-form";
import { FormField, FormItem, FormLabel, FormControl, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Wallet, CreditCard, Landmark, CheckCircle, DollarSign, PlusCircle, Trash2 } from "lucide-react";
import type { Payment } from "@/types";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";

const UI_METHODS = ["Efectivo", "Tarjeta", "Tarjeta MSI", "Transferencia", "Transferencia/Contadora", "Crédito"];
const MSI_OPTIONS = ["3", "6"];

const paymentMethodIcons: Record<string, React.ElementType> = {
  Efectivo: Wallet,
  Tarjeta: CreditCard,
  "Tarjeta MSI": CreditCard,
  Transferencia: Landmark,
  "Transferencia/Contadora": Landmark,
  "Crédito": CreditCard,
};

interface PaymentSectionProps {
  onOpenValidateDialog?: (index: number) => void;
  validatedFolios?: Record<number, boolean>;
  totalAmount?: number;
}

const toNumber = (v: unknown): number => {
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const s = String(v).trim();
  if (s === '') return 0;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

export function PaymentSection({
  onOpenValidateDialog,
  validatedFolios = {},
  totalAmount: totalAmountProp = 0,
}: PaymentSectionProps) {
  const { control } = useFormContext();
  const { fields, append, remove } = useFieldArray({ control, name: "payments" });

  const items = useWatch({ control, name: "serviceItems" }) as any[] | undefined;
  const watchedPayments = useWatch({ control, name: "payments" }) as Payment[] | undefined;

  const totalAmountLive = useMemo(
    () => (items ?? []).reduce((s, i) => s + toNumber(i?.sellingPrice), 0),
    [items]
  );

  const totalAmount = totalAmountLive > 0 ? totalAmountLive : toNumber(totalAmountProp);

  const totalPaid = useMemo(
    () => (watchedPayments ?? []).reduce((acc, p) => acc + toNumber(p?.amount), 0),
    [watchedPayments]
  );
  
  const remaining = Math.max(0, totalAmount - totalPaid);

  const handleAddPayment = () => {
    append({
      method: "Efectivo",
      amount: remaining > 0 ? remaining : 0,
      folio: "",
    });
  };

  return (
    <div className="w-full">
        <FormField
            control={control}
            name="payments"
            render={() => (
                <FormItem>
                    <FormLabel>Métodos de Pago</FormLabel>
                    <div className="space-y-4 mt-2">
                    {fields.map((field, index) => {
                        const preciseMethod = watchedPayments?.[index]?.method || "Efectivo";
                        const isMsi = preciseMethod.startsWith("Tarjeta") && preciseMethod.includes("MSI");
                        
                        const baseUIMethod = isMsi ? "Tarjeta MSI" : preciseMethod;
                        const currentMonths = isMsi ? preciseMethod.replace("Tarjeta ", "").replace(" MSI", "") : "6"; // fallback 6
                        const needsFolio = preciseMethod.includes("Tarjeta") || preciseMethod.includes("Transferencia");
                        
                        const folioLabel = preciseMethod.includes("Transferencia") ? "Folio de Transferencia" : "Folio de Voucher / Terminal";
                        const isFolioValidated = validatedFolios[index];

                        return (
                        <div key={field.id} className="space-y-3 rounded-md border bg-background p-3">
                            <div className="flex flex-wrap items-start gap-2">
                            <FormField
                                control={control}
                                name={`payments.${index}.amount`}
                                render={({ field: formField }) => (
                                <FormItem className="min-w-36 grow basis-36">
                                    <div className="relative">
                                    <DollarSign className="absolute left-2.5 top-3 z-10 h-4 w-4 text-muted-foreground" aria-hidden />
                                    <FormControl>
                                        <Input
                                        type="number"
                                        step="0.01"
                                        placeholder="0.00"
                                        {...formField}
                                        value={formField.value ?? ""}
                                        aria-label="Monto del pago"
                                        className="pl-8 tabular-nums"
                                        onChange={(e) => {
                                            const raw = e.target.value;
                                            formField.onChange(raw === "" ? undefined : raw);
                                        }}
                                        onBlur={(e) => {
                                            const raw = e.target.value;
                                            formField.onChange(raw === "" ? undefined : toNumber(raw));
                                        }}
                                        />
                                    </FormControl>
                                    </div>
                                </FormItem>
                                )}
                            />
                            
                            <FormField
                                control={control}
                                name={`payments.${index}.method`}
                                render={({ field: formField }) => (
                                <FormItem className="w-44">
                                    <Select 
                                      onValueChange={(val) => {
                                        if (val === "Tarjeta MSI") {
                                          formField.onChange("Tarjeta 6 MSI"); // default to 6 months
                                        } else {
                                          formField.onChange(val);
                                        }
                                      }} 
                                      value={baseUIMethod}
                                    >
                                    <FormControl>
                                        <SelectTrigger aria-label="Método de pago">
                                        <SelectValue />
                                        </SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                        {UI_METHODS.map((method) => {
                                        const Icon = paymentMethodIcons[method] ?? Wallet;
                                        return (
                                            <SelectItem key={method} value={method}>
                                            <div className="flex items-center gap-2">
                                                <Icon className="h-4 w-4" aria-hidden />
                                                <span>{method}</span>
                                            </div>
                                            </SelectItem>
                                        );
                                        })}
                                    </SelectContent>
                                    </Select>
                                </FormItem>
                                )}
                            />

                            {/* SELECTOR MSI ANIDADO */}
                            {isMsi && (
                              <FormField
                                control={control}
                                name={`payments.${index}.method`}
                                render={({ field: formField }) => (
                                <FormItem className="w-32">
                                    <Select 
                                      value={currentMonths}
                                      onValueChange={(val) => formField.onChange(`Tarjeta ${val} MSI`)} 
                                    >
                                    <FormControl>
                                        <SelectTrigger aria-label="Meses sin intereses">
                                        <SelectValue placeholder="Meses" />
                                        </SelectTrigger>
                                    </FormControl>
                                    <SelectContent>
                                        {MSI_OPTIONS.map((opt) => (
                                            <SelectItem key={opt} value={opt}>
                                             {opt} Meses
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                    </Select>
                                </FormItem>
                                )}
                              />
                            )}

                            {fields.length > 1 && (
                                <Button type="button" variant="ghost" size="icon" onClick={() => remove(index)} aria-label="Quitar este pago">
                                <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
                                </Button>
                            )}
                            </div>

                            {needsFolio && (
                            <div className="flex items-start gap-2 mt-2">
                                <FormField
                                control={control}
                                name={`payments.${index}.folio`}
                                render={({ field: formField }) => (
                                    <FormItem className="grow">
                                        <div className="relative">
                                        <FormControl>
                                            <Input
                                                placeholder={folioLabel}
                                                {...formField}
                                                value={formField.value ?? ""}
                                                aria-label={folioLabel}
                                            />
                                        </FormControl>
                                        {isFolioValidated && (
                                            <CheckCircle className="absolute right-2 top-2.5 h-5 w-5 text-success" role="img" aria-label="Folio validado" />
                                        )}
                                        </div>
                                    <FormMessage />
                                    </FormItem>
                                )}
                                />
                                {preciseMethod.includes("Tarjeta") &&
                                onOpenValidateDialog && (
                                    <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => onOpenValidateDialog(index)}
                                    className="h-control px-4"
                                    >
                                    Validar
                                    </Button>
                                )}
                            </div>
                            )}

                            <FormMessage />
                        </div>
                        );
                    })}

                    <div className="flex justify-end">
                        <Button type="button" variant="outline" size="sm" onClick={handleAddPayment}>
                            <PlusCircle className="mr-2 h-4 w-4" aria-hidden />
                            Añadir método de pago
                        </Button>
                    </div>

                    <div className="flex justify-between border-t pt-2 font-semibold">
                        <span>Total Pagado:</span>
                        <span className="tabular-nums">{formatCurrency(totalPaid)}</span>
                    </div>
                    <div className={remaining > 0 ? "flex justify-between font-semibold text-warning" : "flex justify-between font-semibold text-muted-foreground"}>
                        <span>Faltante por Pagar:</span>
                        <span className="tabular-nums">{formatCurrency(remaining)}</span>
                    </div>
                    </div>
                    <FormMessage />
                </FormItem>
            )}
        />
    </div>
  );
}
