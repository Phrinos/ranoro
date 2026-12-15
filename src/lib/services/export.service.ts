// src/lib/services/export.service.ts
import { toast } from '@/hooks/use-toast';

interface ExportToCsvOptions {
  data: any[];
  headers: { key: string; label: string }[];
  fileName: string;
}

/**
 * Neutraliza inyección de fórmulas en Excel/Sheets (CSV injection) y escapa comillas.
 */
export function sanitizeCsvCell(raw: string): string {
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

const getNestedValue = (obj: any, path: string): string => {
  const value = path.split('.').reduce((acc, part) => (acc && acc[part] !== undefined) ? acc[part] : '', obj);

  if (value instanceof Date) {
    return sanitizeCsvCell(value.toLocaleString('es-MX'));
  }

  if (typeof value === 'object' && value !== null) {
    if (Array.isArray(value)) {
      const itemDescriptions = value.map(item => {
        if (item?.name) return String(item.name);
        if (item?.supplyName) return String(item.supplyName);
        return JSON.stringify(item);
      }).join('; ');
      return sanitizeCsvCell(itemDescriptions);
    }
    return sanitizeCsvCell(JSON.stringify(value));
  }

  return sanitizeCsvCell(String(value ?? ''));
};

export function exportToCsv({ data, headers, fileName }: ExportToCsvOptions): void {
  if (data.length === 0) {
    toast({
      title: "No hay datos para exportar",
      description: "Por favor, ajusta los filtros o asegúrate de que haya datos disponibles.",
      variant: "destructive",
    });
    return;
  }

  const headerLabels = headers.map(h => sanitizeCsvCell(h.label)).join(',');
  const csvRows = [headerLabels];

  data.forEach(item => {
    const row = headers.map(header => getNestedValue(item, header.key)).join(',');
    csvRows.push(row);
  });

  const csvString = csvRows.join('\n');
  const blob = new Blob([`\uFEFF${csvString}`], { type: 'text/csv;charset=utf-8;' });

  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.setAttribute("href", url);
  link.setAttribute("download", `${fileName}_${new Date().toISOString().split("T")[0]}.csv`);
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
