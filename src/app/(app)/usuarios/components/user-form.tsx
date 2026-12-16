// src/app/(app)/usuarios/components/user-form.tsx
"use client";

import React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { userFormSchema, type UserFormInput, type UserFormValues } from '@/schemas/user-form-schema';
import type { User } from '@/types';
import type { StaffHr } from '@/lib/hr';
import { FIXED_ROLES, ROLE_DESCRIPTIONS, ruleRoleOf } from '@/lib/roles';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DatePicker } from '@/components/ui/date-picker';
import { round2 } from '@/lib/money';

interface UserFormProps {
  id?: string;
  initialData?: User | null;
  /** Sueldo y comisión de `users/{uid}/private/hr` (D26); el doc de usuario ya no los trae. */
  initialHr?: StaffHr | null;
  /** Impide cambiar el rol (p. ej. el propio Superadministrador). */
  lockRole?: boolean;
  disabled?: boolean;
  onSubmit: (values: UserFormValues) => Promise<void>;
}

export function UserForm({ id, initialData, initialHr, lockRole = false, disabled = false, onSubmit }: UserFormProps) {
  const unrecognizedRole = initialData != null && ruleRoleOf(initialData.role) === null;
  const form = useForm<UserFormInput, unknown, UserFormValues>({
    resolver: zodResolver(userFormSchema),
    defaultValues: {
      name: initialData?.name ?? '',
      email: initialData?.email ?? '',
      phone: initialData?.phone ?? '',
      role: ruleRoleOf(initialData?.role) ?? undefined,
      functions: initialData?.functions ?? [],
      monthlySalary: initialHr?.monthlySalary ?? undefined,
      // El seed guardó float32 (0.10000000149011612): se muestra y se vuelve a guardar a centésimas.
      commissionRate: initialHr?.commissionRate == null ? undefined : round2(initialHr.commissionRate),
      hireDate: initialData?.hireDate ? new Date(initialData.hireDate) : undefined,
      signatureDataUrl: initialData?.signatureDataUrl ?? undefined,
    },
  });

  return (
    <Form {...form}>
      <form id={id} onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-6">
        <fieldset disabled={disabled} className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nombre completo</FormLabel>
                  <FormControl><Input {...field} placeholder="Ej: Juan García" /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Correo electrónico</FormLabel>
                  <FormControl><Input {...field} type="email" placeholder="correo@empresa.com" /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Teléfono</FormLabel>
                  <FormControl><Input {...field} placeholder="Ej: 614123456" /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="role"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Rol</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value ?? ''} disabled={disabled || lockRole}>
                    <FormControl>
                      <SelectTrigger><SelectValue placeholder="Seleccionar rol…" /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {FIXED_ROLES.map(r => (
                        <SelectItem key={r} value={r}>{r}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {field.value && <FormDescription>{ROLE_DESCRIPTIONS[field.value]}</FormDescription>}
                  {lockRole && <FormDescription>No puedes cambiar tu propio rol.</FormDescription>}
                  {unrecognizedRole && (
                    <p role="alert" className="text-sm font-medium text-warning">
                      El rol guardado («{initialData?.role}») no lo reconoce el sistema: este usuario no puede entrar ni ver nada hasta que elijas uno de los tres roles y guardes.
                    </p>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="hireDate"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Fecha de ingreso</FormLabel>
                  <FormControl>
                    <DatePicker
                      date={field.value}
                      onDateChange={field.onChange}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="monthlySalary"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Sueldo mensual base ($)</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="0.00"
                      {...field}
                      value={typeof field.value === 'number' ? field.value : ''}
                      onChange={e => field.onChange(e.target.value === '' ? undefined : Number(e.target.value))}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="commissionRate"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>% de Comisión</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      placeholder="0"
                      {...field}
                      value={typeof field.value === 'number' ? field.value : ''}
                      onChange={e => field.onChange(e.target.value === '' ? undefined : Number(e.target.value))}
                    />
                  </FormControl>
                  <FormDescription>Porcentaje sobre el ingreso generado.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

        </fieldset>
      </form>
    </Form>
  );
}
