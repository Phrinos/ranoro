// src/lib/services/export.service.ts
import { toast } from '@/hooks/use-toast';
import { buildCsv } from '@/lib/csv';
import { mxDayKey } from '@/lib/date-mx';

export { sanitizeCsvCell } from '@/lib/csv';

interface ExportToCsvOptions {
  data: readonly unknown[];
  headers: { key: string; label: string }[];
  fileName: string;
}

export function exportToCsv({ data, headers, fileName }: ExportToCsvOptions): void {
  if (data.length === 0) {
    toast({
      title: "No hay datos para exportar",
      description: "Por favor, ajusta los filtros o asegúrate de que haya datos disponibles.",
      variant: "destructive",
    });
    return;
  }

  const csvString = buildCsv(data, headers);
  const blob = new Blob([`\uFEFF${csvString}`], { type: 'text/csv;charset=utf-8;' });

  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.setAttribute("href", url);
  link.setAttribute("download", `${fileName}_${mxDayKey()}.csv`);
  link.style.visibility = "hidden";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  toast({
    title: "Exportación Exitosa",
    description: `${data.length} registros han sido exportados.`,
  });
}
