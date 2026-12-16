// src/schemas/user-form-schema.ts
import * as z from "zod";
import { FIXED_ROLES } from "@/lib/roles";

export const userFormSchema = z.object({
  name: z.string().trim().min(3, "El nombre debe tener al menos 3 caracteres."),
  email: z.string().trim().email("Ingrese un correo electrónico válido."),
  phone: z.string().optional(),
  role: z.enum(FIXED_ROLES, { message: "Debe seleccionar un rol." }),
  functions: z.array(z.string()).default([]),
  monthlySalary: z.coerce.number().min(0, "El sueldo no puede ser negativo.").optional(),
  commissionRate: z.coerce.number().min(0, "La comisión es un porcentaje de 0 a 100.").max(100, "La comisión es un porcentaje de 0 a 100.").optional(),
  hireDate: z.date().optional(),
  signatureDataUrl: z.string().optional(),
});

export type UserFormValues = z.infer<typeof userFormSchema>;
export type UserFormInput = z.input<typeof userFormSchema>;
