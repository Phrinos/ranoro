import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebaseAdmin';
import { authGuard } from '@/lib/server-auth';
import { getFacturapiClient } from '@/lib/server/facturapi';
import { SAFE_INVOICE_ID } from '@/lib/server/invoice-admin';
import { roleHasPermission } from '@/lib/server/service-orders';

async function streamToBytes(stream: unknown): Promise<Uint8Array> {
  if (stream instanceof Uint8Array) return stream;
  if (stream instanceof ArrayBuffer) return new Uint8Array(stream);
  if (typeof Blob !== 'undefined' && stream instanceof Blob) {
    return new Uint8Array(await stream.arrayBuffer());
  }
  if (stream && typeof (stream as AsyncIterable<Uint8Array | string>)[Symbol.asyncIterator] === 'function') {
    const chunks: Uint8Array[] = [];
    for await (const chunk of stream as AsyncIterable<Uint8Array | string>) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    }
    return new Uint8Array(Buffer.concat(chunks));
  }
  throw new Error('Formato de stream no soportado al descargar la factura.');
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const guard = await authGuard(req, { minRole: 'staff' });
    if ('response' in guard) return guard.response;
    // BILL-07: descargar PDF/XML (datos fiscales del cliente) pide el permiso de facturación, no solo ser staff.
    if (!(await roleHasPermission(getAdminDb(), guard.actor.role, 'billing:manage'))) {
      return new NextResponse('No tienes permiso para descargar facturas', { status: 403 });
    }

    const { id } = await params;
    if (!SAFE_INVOICE_ID.test(id)) {
      return new NextResponse('Identificador de factura inválido', { status: 400 });
    }

    const type = req.nextUrl.searchParams.get('type') || 'pdf'; // 'pdf' | 'xml' | 'zip'

    // Sin modo simulado (SEC-01): sin llave válida no hay descarga.
    const facturapiClient = await getFacturapiClient();
    if (!facturapiClient.ok) {
      return new NextResponse('Facturapi no está configurado', { status: 503 });
    }
    const facturapi = facturapiClient.client;

    let rawStream: unknown;
    let contentType = '';
    let ext = '';

    if (type === 'xml') {
      rawStream = await facturapi.invoices.downloadXml(id);
      contentType = 'application/xml';
      ext = 'xml';
    } else if (type === 'zip') {
      rawStream = await facturapi.invoices.downloadZip(id);
      contentType = 'application/zip';
      ext = 'zip';
    } else {
      rawStream = await facturapi.invoices.downloadPdf(id);
      contentType = 'application/pdf';
      ext = 'pdf';
    }

    const bytes = await streamToBytes(rawStream);
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="factura_${id}.${ext}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Error downloading invoice:', error);
    return new NextResponse('Error descargando la factura', { status: 500 });
  }
}
