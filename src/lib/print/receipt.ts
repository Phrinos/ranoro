// Ticket térmico de 80 mm impreso desde el navegador con react-to-print.
// react-to-print copia al iframe las hojas de estilo de la app, y globals.css oculta en @media print todo lo que no
// esté dentro de `.printable-content`: sin el `visibility` de abajo el ticket sale en blanco. `size: 80mm auto` es CSS
// inválido (Chrome lo descarta y saca carta), así que el alto se mide del ticket ya montado en el iframe.

export const RECEIPT_WIDTH_MM = 80;
const PX_PER_MM = 96 / 25.4;
const BOTTOM_FEED_MM = 4;
const MIN_HEIGHT_MM = 40;

export function receiptHeightMm(contentHeightPx: number): number {
  const px = Number.isFinite(contentHeightPx) && contentHeightPx > 0 ? contentHeightPx : 0;
  return Math.max(MIN_HEIGHT_MM, Math.ceil(px / PX_PER_MM) + BOTTOM_FEED_MM);
}

export function receiptPrintCss(contentHeightPx: number): string {
  return [
    `@page { size: ${RECEIPT_WIDTH_MM}mm ${receiptHeightMm(contentHeightPx)}mm; margin: 0; }`,
    'html, body { margin: 0 !important; padding: 0 !important; }',
    'html body * { visibility: visible !important; }',
  ].join('\n');
}

export async function printReceiptIframe(iframe: HTMLIFrameElement): Promise<void> {
  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) throw new Error('No se pudo preparar la impresión del ticket.');
  const receipt = doc.querySelector<HTMLElement>('[data-format="receipt"]') ?? doc.body;
  const style = doc.createElement('style');
  style.textContent = receiptPrintCss(receipt.getBoundingClientRect().height);
  doc.head.appendChild(style);
  win.print();
}
