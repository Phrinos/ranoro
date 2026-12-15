import 'server-only';
import { z } from 'zod';
import Facturapi from 'facturapi';
import { getAdminDb } from '@/lib/firebaseAdmin';
import { IVA_RATE } from '@/lib/money';

export const satCustomerSchema = z.object({
  rfc: z
    .string()
    .trim()
    .min(12, { message: 'El RFC debe tener entre 12 y 13 caracteres.' })
    .max(13, { message: 'El RFC debe tener entre 12 y 13 caracteres.' }),
  name: z.string().trim().min(1, { message: 'El nombre o razón social es requerido.' }),
  email: z.string().trim().email({ message: 'Correo inválido.' }),
  address: z.object({
    zip: z.string().trim().length(5, { message: 'El código postal debe tener 5 dígitos.' }),
  }),
  taxSystem: z.string().trim().min(1, { message: 'Debe seleccionar un régimen fiscal.' }),
  cfdiUse: z.string().trim().min(1, { message: 'El Uso de CFDI es requerido.' }),
});

export type SatCustomerInput = z.infer<typeof satCustomerSchema>;

export interface CreateSatInvoiceResult {
  success: boolean;
  invoiceId?: string;
  invoiceUrl?: string;
  status?: string;
  error?: string;
}

export async function getFacturapiClient(): Promise<Facturapi | 'mock'> {
  const db = getAdminDb();
  const configSnap = await db.collection('settings').doc('billing').get();
  if (!configSnap.exists) return 'mock';

  const billingConfig = configSnap.data() as {
    liveSecretKey?: string;
    testSecretKey?: string;
  };
  const apiKey = (billingConfig.liveSecretKey || billingConfig.testSecretKey || '').trim();
  if (!apiKey) return 'mock';

  return new Facturapi(apiKey);
}

/**
 * Mapea el método de pago registrado en el ticket al catálogo c_FormaPago del SAT.
 */
export function mapPaymentFormToSat(ticket: Record<string, unknown>): string {
  const payments = Array.isArray(ticket.payments)
    ? (ticket.payments as Array<{ method?: string }>)
    : [];
  const rawMethod = String(payments[0]?.method || ticket.paymentMethod || '').toLowerCase();

  if (rawMethod.includes('transfer')) return '03';
  if (rawMethod.includes('débito') || rawMethod.includes('debito')) return '28';
  if (rawMethod.includes('tarjeta') || rawMethod.includes('crédito') || rawMethod.includes('credito') || rawMethod.includes('msi')) {
    return '04';
  }
  if (rawMethod.includes('cheque')) return '02';
  return '01'; // Efectivo
}

export async function createSatInvoice(params: {
  customer: SatCustomerInput;
  ticket: Record<string, unknown>;
}): Promise<CreateSatInvoiceResult> {
  try {
    const parsedCustomer = satCustomerSchema.parse(params.customer);
    const facturapi = await getFacturapiClient();

    if (facturapi === 'mock') {
      return {
        success: true,
        invoiceId: `mock_inv_${Date.now()}`,
        invoiceUrl: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
        status: 'valid',
      };
    }

    const { ticket } = params;
    const isSale = Array.isArray(ticket.items);

    const rawItems: Array<{
      description: string;
      quantity: number;
      unitPriceWithTax: number;
      product_key: string;
      unit_key: string;
    }> = [];

    if (isSale) {
      for (const item of ticket.items as Array<Record<string, unknown>>) {
        const rawQuantity = Number(item.quantity);
        const quantity = Number.isFinite(rawQuantity) && rawQuantity > 0 ? rawQuantity : 1;
        const explicitUnitPrice = Number(item.unitPrice);
        const lineTotal = Number(item.total ?? item.totalPrice ?? 0);
        const unitPriceWithTax =
          Number.isFinite(explicitUnitPrice) && explicitUnitPrice > 0
            ? explicitUnitPrice
            : lineTotal / quantity;

        if (!Number.isFinite(unitPriceWithTax) || unitPriceWithTax <= 0) continue;

        rawItems.push({
          description: String(item.itemName || item.name || 'Refacción / Producto').slice(0, 1000),
          quantity,
          unitPriceWithTax: Math.round(unitPriceWithTax * 100) / 100,
          product_key: String(item.satProductKey || '01010101'),
          unit_key: 'H87',
        });
      }
    } else {
      const serviceItems = Array.isArray(ticket.serviceItems)
        ? (ticket.serviceItems as Array<Record<string, unknown>>)
        : [];
      for (const item of serviceItems) {
        const unitPriceWithTax = Number(item.sellingPrice ?? item.price ?? 0);
        if (!Number.isFinite(unitPriceWithTax) || unitPriceWithTax <= 0) continue;

        rawItems.push({
          description: String(item.name || item.itemName || 'Servicio automotriz').slice(0, 1000),
          quantity: 1,
          unitPriceWithTax: Math.round(unitPriceWithTax * 100) / 100,
          product_key: String(item.satProductKey || '78181500'),
          unit_key: 'E48',
        });
      }
    }

    if (rawItems.length === 0) {
      return {
        success: false,
        error: 'El ticket no contiene conceptos facturables con monto mayor a cero.',
      };
    }

    const client = await facturapi.customers.create({
      legal_name: parsedCustomer.name,
      tax_id: parsedCustomer.rfc.toUpperCase(),
      tax_system: parsedCustomer.taxSystem,
      email: parsedCustomer.email,
      address: {
        zip: parsedCustomer.address.zip,
      },
    });

    // Los precios en Ranoro incluyen IVA 16%. Se envían con tax_included: true
    // para que Facturapi desglose subtotal + IVA sin doble descuento ni descuadre.
    const conceptos = rawItems.map((item) => ({
      product: {
        description: item.description,
        product_key: item.product_key,
        unit_key: item.unit_key,
        price: item.unitPriceWithTax,
        tax_included: true,
        taxes: [
          {
            type: 'IVA' as const,
            rate: IVA_RATE,
          },
        ],
      },
      quantity: item.quantity,
    }));

    const invoice = await facturapi.invoices.create({
      type: 'I',
      customer: client.id,
      use: parsedCustomer.cfdiUse,
      payment_form: mapPaymentFormToSat(ticket),
      payment_method: 'PUE',
      items: conceptos,
    });

    return {
      success: true,
      invoiceId: invoice.id,
      invoiceUrl: invoice.verification_url || undefined,
      status: invoice.status,
    };
  } catch (e: unknown) {
    console.error('[Facturapi] Error en createSatInvoice:', e);
    const err = e as { message?: string; data?: { message?: string } };
    return {
      success: false,
      error: err?.data?.message || err?.message || 'Error inesperado al timbrar la factura.',
    };
  }
}
