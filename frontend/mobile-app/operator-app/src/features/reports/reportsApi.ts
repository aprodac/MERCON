import { api } from '@mercon/mobile-shared/lib/api';
import type { TransitQuery, TransitReport } from '@mercon/shared-types';

export interface SheetFormat {
  id: string;
  name: string;
  source: 'trips' | 'statement' | 'rates';
  customerId: string | null;
}

export const reportsApi = {
  async transitDelays(q: TransitQuery): Promise<TransitReport> {
    const { data } = await api.get('/reports/delays/transit', { params: q, timeout: 60_000 });
    return data.data as TransitReport;
  },
  /** A customer's own Excel layouts (trips, statement, rates). */
  async sheetFormats(customerId: string): Promise<SheetFormat[]> {
    const { data } = await api.get('/report-templates', { params: { customerId } });
    return (data?.data ?? []) as SheetFormat[];
  },
  /** How many rows a period holds per data type. */
  async sheetSummary(customerId: string, range: { startDate: string; endDate: string }): Promise<Record<string, { rows: number; amount?: number; closingBalance?: number }>> {
    const { data } = await api.post('/report-templates/summary', { customerId, ...range });
    return data?.data ?? {};
  },
};
