
// src/types/index.ts
import type { BodyPanelId, BodyworkStageId, ServiceLine, ServiceSubStatus, TreatmentId } from "@/lib/bodywork";
import type { PromiseLogEntry } from "@/lib/service-promise";
import type { StageLogEntry } from "@/lib/bodywork-order";
import type { AppointmentKind, PaintSupply, SupplyStatus } from "@/lib/bodywork-flow";

export type { BodyPanelId, BodyworkStageId, ServiceLine, ServiceSubStatus, TreatmentId, PromiseLogEntry, StageLogEntry };
export type { AppointmentKind, PaintSupply, SupplyStatus };

// ✅ Roles: tu UI compara contra "Superadministrador" y también tienes data legacy "superadmin"
export type AppRoleName =
  | "Superadministrador"
  | "Administrador"
  | "Supervisor"
  | "Asesor"
  | "Recepcionista"
  | "Técnico"
  | "Cajero"
  | "Usuario"
  // legacy si existe en data vieja:
  | "Admin"
  | "superadmin"
  | "admin"
  | "user";

export type AppRole = {
  id: string;
  name: AppRoleName | string;
  permissions: string[];
};

// ✅ Payment methods: incluye Crédito + combos + Transferencia/Contadora
export type PaymentMethod =
  | "Efectivo"
  | "Tarjeta"
  | "Tarjeta MSI" // legacy support
  | "Tarjeta 3 MSI"
  | "Tarjeta 6 MSI"
  | "Tarjeta 9 MSI"
  | "Tarjeta 12 MSI"
  | "Tarjeta 18 MSI"
  | "Tarjeta 24 MSI"
  | "Transferencia"
  | "Transferencia/Contadora"
  | "Crédito";
export const PAYMENT_METHODS = [
  "Efectivo",
  "Tarjeta",
  "Tarjeta 3 MSI",
  "Tarjeta 6 MSI",
  "Tarjeta 9 MSI",
  "Tarjeta 12 MSI",
  "Tarjeta 18 MSI",
  "Tarjeta 24 MSI",
  "Transferencia",
  "Transferencia/Contadora",
  "Crédito",
] as const;

// Revisión de seguridad de la mecánica (D13: detrás de features.mecanica). Se guarda como un objeto con un valor por
// punto (`luces_*`, `fugas_*`…) más las notas y la firma, no como arreglo (SHARED-16).
export type SafetyCheckStatus = "ok" | "atencion" | "inmediata" | "na";

export type SafetyCheckValue = {
  status?: SafetyCheckStatus;
  notes?: string;
  photos?: string[];
};

export type SafetyInspection = {
  inspectionNotes?: string;
  technicianSignature?: string;
  [point: string]: SafetyCheckValue | string | undefined;
};

/** El valor de un punto de la revisión, o undefined si no se capturó (las notas y la firma no son puntos). */
export function safetyPoint(inspection: SafetyInspection | null | undefined, key: string): SafetyCheckValue | undefined {
  const value = inspection?.[key];
  return value && typeof value === "object" ? value : undefined;
}

// ✅ Items/Payments: tu ticket usa sellingPrice y folio
export type ServiceItem = {
  id?: string;
  /** Tipo de servicio; en carrocería, la etiqueta del tratamiento. */
  name?: string;
  quantity?: number;
  sellingPrice?: number;
  price?: number;
  suppliesUsed?: any[];
  /** Descripción del trabajo; en carrocería, la pieza (editable). */
  itemName?: string;
  /** Carrocería: pieza reparada (BODY_PANELS). */
  panel?: BodyPanelId | null;
  /** Carrocería: tratamiento (TREATMENTS). */
  treatment?: TreatmentId | null;
  /** Carrocería: precio de la pieza sin promoción. Con promoción, sellingPrice es el de PROMO (IVA incluido). */
  listPrice?: number | null;
  /** Carrocería: la pieza se cobra con la promoción por pieza (D7). */
  promoApplied?: boolean;
  /** Carrocería, partida de reemplazo: la pieza nueva está pendiente, pedida o recibida (D32). */
  supplyStatus?: SupplyStatus;
  [k: string]: any;
};

export type Payment = {
  id?: string;
  date?: string;
  method: PaymentMethod;
  amount: number;
  folio?: string;
  paymentMethod?: PaymentMethod;
  /** 'deposit': anticipo del 50 % (D30), cobrado antes del ingreso; su caja es `<orden>__deposit`. */
  kind?: 'deposit';
  /** Llave de la petición que registró el anticipo: un reintento o un doble clic no lo cobran dos veces. */
  requestId?: string;
  [k: string]: any;
};

// ✅ ServiceRecord
export type ServiceRecord = {
  id: string;
  appointmentStatus?: string;
  /** Subestado de la operación mecánica (o un valor legado); las órdenes de carrocería usan bodyworkStage. */
  subStatus?: ServiceSubStatus;
  payments?: Payment[];
  paymentMethod?: PaymentMethod;
  cardCommission?: number;
  serviceItems: ServiceItem[];
  vehicleId?: string;
  vehicle?: any;
  safetyInspection?: SafetyInspection;
  totalAmount?: number;
  totalCost?: number;
  serviceProfit?: number;
  /** Ausente en las órdenes de antes del pivote: se tratan como mecánica (serviceLineOf). */
  serviceLine?: ServiceLine;
  /** Etapa de carrocería (D27). */
  bodyworkStage?: BodyworkStageId;
  /** Cada cambio de etapa, con quién y cuándo (lo agrega el guardado, nunca el formulario). */
  stageLog?: StageLogEntry[];
  /** D8: día comprometido en CDMX ('yyyy-MM-dd'); se fija al ingresar al taller y solo cambia con motivo (promiseLog). */
  promisedDeliveryDate?: string;
  /** Instante del ingreso al taller desde el que se cuentan los días hábiles (ISO). */
  promiseStartedAt?: string;
  promisedBusinessDays?: number;
  promiseLog?: PromiseLogEntry[];
  /** Carrocería: la cita es de valoración o de ingreso; sin dato, ingreso (bodywork-flow, Corte 21). */
  appointmentKind?: AppointmentKind;
  /** D30: anticipo cobrado (50 % del total al cobrarlo; no se recalcula si cambia la cotización). */
  depositAmount?: number;
  /** Instante del cobro del anticipo (ISO); entra al corte de ese día. */
  depositPaidAt?: string;
  /** Cuándo fue la cita de valoración que terminó con el anticipo (ISO). */
  valuationDateTime?: string;
  /** Pintura: color revisado en la valoración y cuándo se pidió y se recibió (D31, D32). */
  paint?: PaintSupply;
  /** D31: anticipo que no se devolvió al cancelar (ya se había pedido la pintura); ingreso del día de la cancelación. */
  retainedDeposit?: number;
  [k: string]: any;
};

// ✅ Appointment – standalone appointment record (nueva agenda unificada)
export type AppointmentStatus = 'Pendiente' | 'Confirmada' | 'Cancelada' | 'Completada' | 'No se presentó';

export interface Appointment {
  id: string;
  vehicleId: string;
  licensePlate: string;          // identificador principal del vehículo
  vehicleIdentifier?: string;    // "Make Model Year – Placa"
  ownerName?: string;
  ownerPhone?: string;
  technicianId?: string;
  technicianName?: string;
  serviceAdvisorId?: string;
  serviceAdvisorName?: string;
  appointmentDateTime: string;   // ISO
  durationMinutes?: number;
  status: AppointmentStatus;
  notes?: string;
  serviceTypeLabels?: string[];  // categorías de servicio a realizar
  relatedQuoteId?: string;       // si viene de una cotización previa
  relatedServiceId?: string;     // si ya se convirtió en servicio
  /** Valoración o ingreso; sin dato se lee como ingreso (Corte 21). */
  appointmentKind?: AppointmentKind;
  createdAt?: string;
  updatedAt?: string;
  [k: string]: any;
}

// ✅ SaleReceipt
export type SaleLineItem = {
  itemId: string;
  inventoryItemId?: string;
  itemName: string;
  quantity: number;
  total: number;
  unitPrice?: number;
  totalPrice?: number;
  isService?: boolean;
};

export type SaleReceipt = {
  id: string;
  totalAmount: number;
  totalCost?: number;
  items: SaleLineItem[];
  payments?: any[];
  [k: string]: any;
};

export type TicketType = ServiceRecord | SaleReceipt;

// ✅ Cash drawer types
export type CashDrawerTransactionType =
  | "Entrada"
  | "Salida"
  | "Venta"
  | "Servicio"
  | "in"
  | "out";

export type CashDrawerTransaction = {
  id: string;
  date: string;
  type: CashDrawerTransactionType;
  amount: number;
  note?: string;
  userId?: string;
  userName?: string;
  [k: string]: any;
};

// ✅ AuditLog
export type AuditLogAction =
  | "Crear"
  | "Editar"
  | "Eliminar"
  | "Registrar"
  | "Cancelar"
  | "Pagar"
  | "Archivar"
  | "Restaurar"
  | "CREATE"
  | "EDIT"
  | "DELETE"
  | "REGISTER"
  | "CANCEL"
  | "PAY"
  | "ARCHIVE"
  | "RESTORE";

export type AuditLog = {
  id: string;
  actionType: AuditLogAction;
  description: string;
  createdAt: string;
  entityType?: string;
  entityId?: string;
  userId?: string;
  userName?: string;
  [k: string]: any;
};

export type InventoryCategory = {
  id: string;
  name: string;
  type: 'product' | 'service';
};

export interface Supplier {
  id: string;
  name: string;
  description?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  rfc?: string;
  taxRegime?: string;
  debtAmount?: number;
}

export interface InventoryItem {
  id: string;
  name: string;
  category: string;
  supplier: string;
  supplierId?: string;
  supplierName?: string;
  // ── Canonical fields (new schema: inventoryItems collection) ──
  stock?: number;          // was: quantity
  costPrice?: number;      // was: unitPrice / purchasePrice
  salePrice?: number;      // was: sellingPrice
  // ── Legacy aliases (kept for backwards compatibility) ──
  quantity?: number;
  unitPrice?: number;
  purchasePrice?: number;
  sellingPrice?: number;
  // ── Other ──
  lowStockThreshold?: number;
  sku?: string;
  brand?: string;
  isService?: boolean;
  unitType?: string;
  description?: string;
  rendimiento?: number;
  itemName?: string;
  inventoryItemId?: string;
}

export interface MonthlyFixedExpense {
  id: string;
  name: string;
  amount: number;
  date: string;
  category?: string;
}

export interface User {
  id: string;
  name: string;
  role: string;
  isArchived?: boolean;
  monthlySalary?: number;
  commissionRate?: number;
  phone?: string;
  functions?: string[];
  hireDate?: string;
  signatureDataUrl?: string;
  email?: string;
}

export interface Personnel {
  id: string;
  name: string;
  role: string;
  isArchived?: boolean;
  standardHoursPerDay?: number;
  monthlySalary?: number;
}

// Los docs viejos de `vehicles` pueden traer campos de la flotilla retirada: la app ya no los lee ni los escribe
// (la lista y su limpieza están en scripts/exportar-y-borrar-flotilla.ts).
export interface Vehicle {
  id: string;
  name: string;
  ownerName?: string;
  licensePlate: string;
  make: string;
  model: string;
  year: number;
  ownerPhone?: string;
  color?: string;
  vin?: string;
  engineSerialNumber?: string;
  notes?: string;
  currentMileage?: number;
  lastServiceDate?: string;
  engine?: string;
  chatMetaLink?: string;
}

// ── Lista de Precios v2 ──────────────────────────────────────────────────────

/** Un vehículo dentro de un grupo (comparten motor/insumos) */
export interface VehicleMatch {
  make: string;      // "NISSAN"
  model: string;     // "VERSA"
  yearFrom: number;
  yearTo: number;
  engine?: string;   // "1.6L" — solo si existen variantes de motor
}

/** Un insumo ESPECÍFICO de un vehículo (marca, SKU, precio propio) */
export interface VehiclePart {
  id: string;          // nanoid — ID local dentro del grupo
  typeName: string;    // "Bujía Cobre" — display name (referencia débil al catálogo global)
  typeId?: string;     // opcional — ref a partTypesCatalog doc id
  brand: string;       // "NGK"
  partNumber?: string; // "BKR6E"
  sku?: string;        // SKU interno del taller
  cost: number;        // Costo interno por unidad
  price: number;       // Precio al cliente por unidad
  unit: string;        // "pieza" | "par" | "juego" | "litro"
}

/** Un componente de un servicio — referencia a VehiclePart o aceite global */
export interface ServiceComponent {
  type: "part" | "oil";
  // type="part"
  partId?: string;       // ref a VehiclePart.id dentro del mismo grupo
  partName?: string;     // desnormalizado para display
  quantity?: number;
  // type="oil"
  oilId?: string;        // ref a OilType.id en el catálogo global
  oilName?: string;      // desnormalizado
  useOilCapacity?: boolean; // si true: cantidad = group.oilCapacityLiters
  oilQuantity?: number;  // manual (ignorado si useOilCapacity=true)
}

/** Una receta de trabajo (afinación, cambio de aceite, etc.) */
export interface ServiceTemplate {
  id: string;
  name: string;
  description?: string;
  laborCost: number;    // Costo mano de obra
  laborPrice: number;   // Precio mano de obra al cliente
  components: ServiceComponent[];
}

/** Grupo de vehículos con sus insumos y servicios */
export interface PricingGroup {
  id: string;
  name: string;
  vehicles: VehicleMatch[];
  oilCapacityLiters: number;
  defaultOilId?: string;       // ID del aceite global usado por default
  parts: VehiclePart[];        // Insumos específicos de este vehículo
  services: ServiceTemplate[]; // Trabajos/recetas
  createdAt?: any;
  updatedAt?: any;
}

/** Aceite — precio GLOBAL por litro (aplica a todos los vehículos) */
export interface OilType {
  id: string;
  name: string;           // "Sintético 5W-30"
  brand: string;          // "Mobil 1"
  viscosity?: string;     // "5W-30"
  costPerLiter: number;
  pricePerLiter: number;
}

/** Tipo de insumo del catálogo global (Bujía Cobre, Filtro de Aceite, etc.) */
export interface PartTypeCatalogEntry {
  id: string;
  name: string;   // "Bujía Cobre"
  unit: string;   // "pieza" | "par" | "juego"
  order?: number;
}

export interface NextServiceInfo {
  date?: string;
  mileage?: number;
}

export interface ServiceTypeRecord {
  id: string;
  name: string;
  description: string;
  estimatedHours?: number;
}

export type PayableAccount = {
  id: string;
  supplierId: string;
  supplierName?: string;
  amount: number;
  dueDate: string;
  status?: string;
  invoiceId?: string;
  invoiceDate?: string;
  totalAmount?: number;
  paidAmount?: number;
  supplier?: Supplier;
};

export interface NavigationEntry {
  path?: string;
  isActive?: boolean;
  label?: string;
  icon?: React.ElementType;
  groupTag?: string;
  permissions?: string[];
}

export interface Area {
  id: string;
  name: string;
}

export interface InitialCashBalance {
  id: string;
  amount: number;
  timestamp: string;
}

export interface MonthlyBalances {
  id: string; // ej. "2026-04"
  cashTotal: number;
  cardTotal: number;
  transferTotal: number;
  lastUpdated: string;
  updatedBy: string;
}

