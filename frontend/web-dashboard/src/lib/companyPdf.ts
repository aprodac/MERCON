/**
 * Lists and reports on the company's letterhead. The API draws the PDF (services/tablePdf), so a
 * report, a statement and an invoice carry the same header, footer and ruled table.
 */
import { api } from '@/lib/api';

export type CompanyTableKind = 'text' | 'money' | 'number' | 'date';

export interface CompanyTable {
  title: string;
  subtitle?: string | null;
  orientation?: 'portrait' | 'landscape';
  columns: { label: string; kind?: CompanyTableKind; align?: 'left' | 'center' | 'right' }[];
  rows: { cells: (string | number | null)[]; style?: 'section' | 'total' | 'strong'; span?: number }[];
}

/** Any PDF the API makes. An error comes back as JSON inside the blob: its message is read out. */
export async function fetchPdf(request: () => Promise<{ data: Blob }>): Promise<Blob> {
  try {
    const { data } = await request();
    return new Blob([data], { type: 'application/pdf' });
  } catch (err: any) {
    const body = err?.response?.data;
    if (body instanceof Blob && err.response.status < 500) {
      const message = await body.text().then((t) => { const j = JSON.parse(t); return j?.error?.message ?? j?.error; }).catch(() => null);
      if (typeof message === 'string') throw new Error(message);
    }
    throw new Error('The PDF could not be made. Please try again.');
  }
}

export const getPdf = (url: string, params?: Record<string, string | undefined>) => fetchPdf(() => api.get(url, { params, responseType: 'blob' }));

export const companyTablePdf = (table: CompanyTable) => fetchPdf(() => api.post('/exports/table-pdf', table, { responseType: 'blob', timeout: 120_000 }));

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export interface ExportLetterhead {
  name: string;
  vat_number: string | null;
  cr_number: string | null;
  header: { base64: string; width: number; height: number } | null;
}

let letterhead: { at: number; value: Promise<ExportLetterhead | null> } | null = null;
/** The header artwork and company name for the top of an Excel file. An export still works without it. */
export function exportLetterhead(): Promise<ExportLetterhead | null> {
  if (!letterhead || Date.now() - letterhead.at > 10 * 60_000) {
    const value = api.get('/exports/letterhead').then((r) => r.data.data as ExportLetterhead).catch(() => { letterhead = null; return null; });
    letterhead = { at: Date.now(), value };
  }
  return letterhead.value;
}
