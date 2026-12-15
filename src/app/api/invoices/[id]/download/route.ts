import { NextRequest, NextResponse } from 'next/server';
import { authGuard } from '@/lib/server-auth';
import { getFacturapiClient } from '@/lib/server/facturapi';

const SAFE_INVOICE_ID = /^[a-zA-Z0-9_-]{3,80}$/;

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

    const { id } = await params;
    if (!SAFE_INVOICE_ID.test(id)) {
      return new NextResponse('Identificador de factura inválido', { status: 400 });
    }

    const type = req.nextUrl.searchParams.get('type') || 'pdf'; // 'pdf' | 'xml' | 'zip'

    if (id.startsWith('mock_inv_')) {
      if (type === 'pdf') {
        return NextResponse.redirect('https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf');
      }
      return new NextResponse('<xml>Mock Factura</xml>', {
        headers: {
          'Content-Type': 'application/xml',
          'Content-Disposition': `attachment; filename="factura_${id}.xml"`,
        },
      });
    }

    const facturapi = await getFacturapiClient();
    if (facturapi === 'mock') {
      return new NextResponse('Facturapi no configurado', { status: 400 });
    }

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
