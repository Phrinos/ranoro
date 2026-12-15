// src/app/(app)/administracion/components/gastos-fijos-tab.tsx
"use client";

import React, { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PlusCircle, Edit, Trash2 } from "lucide-react";
import { formatCurrency, cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Dialog, DialogContent, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { monthlyEquivalent, type ExpenseFrequency } from "@/lib/finance-metrics";
import { round2 } from "@/lib/money";
import { financeService, type FinanceActor, type FixedExpense } from "@/lib/services/finance.service";
import { useAuthContext } from "@/lib/contexts/auth-context";
import { useFixedExpenses } from "../hooks/use-finance-data";
import { DataStatus } from "./data-status";

const schema = z.object({
  name: z.string().trim().min(1, "Nombre requerido"),
  amount: z.coerce.number<string | number>().min(0, "Monto inválido"),
  category: z.string().min(1, "Categoría requerida"),
  frequency: z.enum(["mensual", "quincenal", "semanal"]),
  isActive: z.boolean(),
  notes: z.string().optional(),
});
type FormInput = z.input<typeof schema>;
type FormValues = z.output<typeof schema>;

const CATEGORIES = ["Servicios Básicos", "Renta", "Nómina", "Seguros", "Mantenimiento", "Marketing", "Impuestos", "Otro"];
const FREQ_LABELS: Record<ExpenseFrequency, string> = { mensual: "Mensual", quincenal: "Quincenal", semanal: "Semanal" };

function ExpenseDialog({
  open, onOpenChange, expense, onSave,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  expense: FixedExpense | null;
  /** Lanza si no se guardó: el diálogo sigue abierto (FIN-14). */
  onSave: (v: FormValues, id?: string) => Promise<void>;
}) {
  const form = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", amount: 0, category: "", frequency: "mensual", isActive: true, notes: "" },
  });

  React.useEffect(() => {
    if (open) form.reset({
      name: expense?.name ?? "",
      amount: expense?.amount ?? 0,
      category: expense?.category ?? "",
      frequency: expense?.frequency ?? "mensual",
      isActive: expense?.isActive ?? true,
      notes: expense?.notes ?? "",
    });
  }, [open, expense, form]);

  const submit = async (values: FormValues) => {
    try {
      await onSave(values, expense?.id);
      onOpenChange(false);
    } catch {
      // onSave ya avisó con un toast; el formulario conserva lo capturado.
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm p-0 overflow-hidden">
        <div className="bg-red-700 text-white px-6 py-4">
          <DialogTitle className="text-base font-bold text-white">{expense ? "Editar" : "Nuevo"} Gasto Fijo</DialogTitle>
          <DialogDescription className="text-red-200 text-xs mt-0.5">Gastos recurrentes del taller.</DialogDescription>
        </div>
        <div className="p-6">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(submit)} className="space-y-4">
              <FormField control={form.control} name="name" render={({ field }) => (
                <FormItem><FormLabel>Nombre *</FormLabel>
                  <FormControl><Input placeholder="Ej: Renta, Internet…" className="bg-white" {...field} /></FormControl>
                  <FormMessage /></FormItem>
              )} />
              <div className="grid grid-cols-2 gap-3">
                <FormField control={form.control} name="amount" render={({ field }) => (
                  <FormItem><FormLabel>Monto *</FormLabel>
                    <FormControl><Input type="number" min="0" step="0.01" className="bg-white" {...field} /></FormControl>
                    <FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="frequency" render={({ field }) => (
                  <FormItem><FormLabel>Frecuencia</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl><SelectTrigger className="bg-white"><SelectValue /></SelectTrigger></FormControl>
                      <SelectContent>
                        {Object.entries(FREQ_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
                      </SelectContent>
                    </Select></FormItem>
                )} />
              </div>
              <FormField control={form.control} name="category" render={({ field }) => (
                <FormItem><FormLabel>Categoría *</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl><SelectTrigger className="bg-white"><SelectValue placeholder="Selecciona…" /></SelectTrigger></FormControl>
                    <SelectContent>{CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select><FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="notes" render={({ field }) => (
                <FormItem><FormLabel>Notas / Detalles</FormLabel>
                  <FormControl><Textarea className="resize-none h-16 bg-white" placeholder="Información adicional…" {...field} /></FormControl>
                  <FormMessage /></FormItem>
              )} />
              <FormField control={form.control} name="isActive" render={({ field }) => (
                <div className="flex items-center gap-3 p-3 rounded-xl border bg-muted/30">
                  <Label htmlFor="expense-active">Activo en resumen mensual</Label>
                  <Switch id="expense-active" checked={field.value} onCheckedChange={field.onChange} />
                </div>
              )} />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
                <Button type="submit" className="bg-red-700 hover:bg-red-800 text-white" disabled={form.formState.isSubmitting}>
                  {form.formState.isSubmitting ? "Guardando…" : expense ? "Actualizar" : "Crear"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function GastosFijosTab() {
  const { toast } = useToast();
  const { currentUser } = useAuthContext();
  const { expenses, meta } = useFixedExpenses();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editExpense, setEditExpense] = useState<FixedExpense | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FixedExpense | null>(null);

  // Las reglas solo dejan escribir fixedMonthlyExpenses al Superadministrador: la UI y el servicio exigen lo mismo.
  const canEdit = currentUser?.role === "Superadministrador";
  const actor: FinanceActor | null = currentUser ? { id: currentUser.id, name: currentUser.name, role: currentUser.role } : null;
  const totalMensual = round2(expenses.reduce((s, e) => s + monthlyEquivalent(e), 0));

  const fail = (title: string, e: unknown) => {
    console.error(e);
    toast({ title, description: e instanceof Error ? e.message : undefined, variant: "destructive" });
  };

  const handleSave = async (values: FormValues, id?: string) => {
    try {
      await financeService.saveFixedExpense(values, actor, id);
      toast({ title: id ? "Gasto actualizado" : "Gasto creado" });
    } catch (e) {
      fail("No se guardó el gasto", e);
      throw e;
    }
  };

  const handleDelete = async (e: FixedExpense) => {
    try {
      await financeService.deleteFixedExpense(e, actor);
      toast({ title: "Gasto eliminado" });
      setDeleteTarget(null);
    } catch (err) {
      fail("No se eliminó el gasto", err);
    }
  };

  const handleToggleActive = async (e: FixedExpense) => {
    try {
      await financeService.setFixedExpenseActive(e, !e.isActive, actor);
      toast({ title: e.isActive ? "Gasto desactivado" : "Gasto activado" });
    } catch (err) {
      fail("No se cambió el estado", err);
    }
  };

  return (
    <>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-lg font-bold">Gastos Fijos</h3>
            <p className="text-sm text-muted-foreground">
              Total mensual estimado: <span className="font-bold text-foreground">{formatCurrency(totalMensual)}</span>
            </p>
            {!canEdit && <p className="text-xs text-muted-foreground mt-0.5">Solo el Superadministrador puede cambiar los gastos fijos.</p>}
          </div>
          {canEdit && (
            <Button onClick={() => { setEditExpense(null); setDialogOpen(true); }}>
              <PlusCircle className="mr-2 h-4 w-4" /> Nuevo Gasto
            </Button>
          )}
        </div>

        <DataStatus meta={meta} what="los gastos fijos" />

        <Card className="overflow-hidden">
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="text-xs w-[200px]">Nombre</TableHead>
                <TableHead className="text-xs">Categoría</TableHead>
                <TableHead className="text-xs">Frecuencia</TableHead>
                <TableHead className="text-xs text-right">Monto</TableHead>
                <TableHead className="text-xs text-right">Equiv. Mensual</TableHead>
                <TableHead className="text-xs">Notas</TableHead>
                <TableHead className="text-xs text-center">Estado</TableHead>
                {canEdit && <TableHead className="text-xs"><span className="sr-only">Acciones</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {expenses.length > 0 ? expenses.map((e) => (
                <TableRow key={e.id} className={cn("transition-all", !e.isActive && "opacity-50")}>
                  <TableCell><p className="font-semibold text-sm">{e.name}</p></TableCell>
                  <TableCell><Badge variant="outline" className="text-[10px] bg-muted/30">{e.category}</Badge></TableCell>
                  <TableCell className="text-sm text-muted-foreground">{FREQ_LABELS[e.frequency]}</TableCell>
                  <TableCell className="text-right font-bold text-sm text-primary">{formatCurrency(e.amount)}</TableCell>
                  <TableCell className="text-right text-sm text-muted-foreground">
                    {e.frequency !== "mensual" ? <span className="font-semibold">≈ {formatCurrency(monthlyEquivalent({ ...e, isActive: true }))}</span> : <span>&mdash;</span>}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-[160px] truncate" title={e.notes}>
                    {e.notes || <span className="text-muted-foreground/50">—</span>}
                  </TableCell>
                  <TableCell className="text-center">
                    <div className="flex items-center justify-center gap-2">
                      <Switch
                        checked={e.isActive}
                        onCheckedChange={() => handleToggleActive(e)}
                        disabled={!canEdit}
                        id={`switch-${e.id}`}
                        aria-label={e.isActive ? `Desactivar ${e.name}` : `Activar ${e.name}`}
                      />
                      <span className={cn("text-[10px] font-semibold", e.isActive ? "text-emerald-600" : "text-muted-foreground")}>
                        {e.isActive ? "Activo" : "Inactivo"}
                      </span>
                    </div>
                  </TableCell>
                  {canEdit && (
                    <TableCell>
                      <div className="flex gap-0.5 justify-end">
                        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Editar ${e.name}`} onClick={() => { setEditExpense(e); setDialogOpen(true); }}>
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive hover:bg-destructive hover:text-destructive-foreground"
                          aria-label={`Eliminar ${e.name}`}
                          onClick={() => setDeleteTarget(e)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              )) : (
                <TableRow>
                  <TableCell colSpan={canEdit ? 8 : 7} className="h-24 text-center text-muted-foreground">
                    {meta.loaded ? "Sin gastos fijos registrados." : "Cargando…"}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Card>
      </div>

      <AlertDialog open={!!deleteTarget} onOpenChange={(v) => !v && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar Gasto Fijo</AlertDialogTitle>
            <AlertDialogDescription>
              ¿Eliminar &quot;{deleteTarget?.name}&quot;? Deja de contar en el resumen; queda registro en la bitácora.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive hover:bg-destructive/90" onClick={() => deleteTarget && handleDelete(deleteTarget)}>
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {canEdit && <ExpenseDialog open={dialogOpen} onOpenChange={setDialogOpen} expense={editExpense} onSave={handleSave} />}
    </>
  );
}
