import { api } from '@mercon/mobile-shared/lib/api';
import type { TransitQuery, TransitReport } from '@mercon/shared-types';

export interface SheetFormat {
  id: string;
  name: string;
  source: 'trips' | 'statement' | 'rates';
  customerId: string | null;
}

/** What a report file will hold: its sheets as text (the preview shown before downloading). */
export interface ReportPreviewData {
  filename?: string;
  layout?: string;
  rows?: number;
  amount?: number;
  closingBalance?: number;
  sheets: { name: string; columns: { label: string; type: string }[]; rows: string[][]; total_rows: number }[];
}

export const reportsApi = {
  /** A saved layout (shared or a customer's own) — POST /report-templates/:id/preview. */
  async layoutPreview(id: string, body: object): Promise<ReportPreviewData> {
    const { data } = await api.post(`/report-templates/${id}/preview`, body, { timeout: 90_000 });
    return data.data;
  },
  /** Mercon's standard sheet — POST /report-templates/standard/:source/preview. */
  async standardPreview(source: string, body: object): Promise<ReportPreviewData> {
    const { data } = await api.post(`/report-templates/standard/${source}/preview`, body, { timeout: 90_000 });
    return data.data;
  },
  /** Every company on one sheet, with trip charges and balance — POST /report-templates/overall/preview. */
  async overallPreview(body: { startDate: string; endDate: string }): Promise<ReportPreviewData> {
    const { data } = await api.post('/report-templates/overall/preview', body, { timeout: 90_000 });
    return data.data;
  },
  /** A GET export (delays, profit) with ?preview=1: the same workbook, as text. */
  async exportPreview(path: string, params: Record<string, string | undefined>): Promise<ReportPreviewData> {
    const { data } = await api.get(path, { params: { ...params, preview: '1' }, timeout: 90_000 });
    return data.data;
  },
  async transitDelays(q: TransitQuery): Promise<TransitReport> {
    const { data } = await api.get('/reports/delays/transit', { params: q, timeout: 60_000 });
    return data.data as TransitReport;
  },
  /** Excel layouts: a customer's own plus the shared ones; no customer = every layout. */
  async sheetFormats(customerId?: string): Promise<SheetFormat[]> {
    const { data } = await api.get('/report-templates', { params: customerId ? { customerId } : {} });
    return (data?.data ?? []) as SheetFormat[];
  },
  /** How many rows a period holds per data type. No customer = the whole company (trips only). */
  async sheetSummary(customerId: string | undefined, range: { startDate: string; endDate: string }): Promise<Record<string, { rows: number; amount?: number; closingBalance?: number }>> {
    const { data } = await api.post('/report-templates/summary', { customerId, ...range });
    return data?.data ?? {};
  },
};
