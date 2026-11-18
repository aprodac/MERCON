/**
 * The trip sheet / statement files a run can make, best first: the customer's own layout, then
 * the shared one (one layout for every company), then Mercon's standard sheet. Each choice knows
 * how to preview itself and how to make the file — used by Trip sheets and the Reports hub's
 * quick downloads, so both always pick the same layout.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { niceName } from '../trips/create/components/ui';
import { reportsApi, type ReportPreviewData, type SheetFormat } from './reportsApi';
import { shareReportPost } from './reportFiles';

export type SheetKind = 'trips' | 'statement';

export interface SheetChoice {
  key: string;
  layout: string;
  tag: string;
  preview: () => Promise<ReportPreviewData>;
  download: () => Promise<void>;
}

export function useSheetChoices(opts: { customerId: string; customerName?: string; kind: SheetKind; start: string; end: string }) {
  const { customerId, customerName, kind, start, end } = opts;
  const all = !customerId;
  const formats = useQuery({
    queryKey: ['reports', 'formats', customerId],
    queryFn: () => reportsApi.sheetFormats(all ? undefined : customerId),
    retry: false,
    staleTime: 5 * 60_000,
  });

  const choices = useMemo<SheetChoice[]>(() => {
    const run = { startDate: start, endDate: end };
    const who = all ? {} : { customerId };
    const stamp = start === end ? start : `${start}_${end}`;
    const base = `${all ? 'all-customers' : niceName(customerName ?? 'customer')}-${kind === 'trips' ? 'trip-sheet' : 'statement'}-${stamp}`;
    const list = (formats.data ?? []).filter((f: SheetFormat) => f.source === kind && (all ? !f.customerId : true));
    list.sort((a, b) => Number(!a.customerId) - Number(!b.customerId));
    return [
      ...list.map((f) => {
        // A customer's own layout always runs for them; a shared one for whoever is picked.
        const body = f.customerId ? run : { ...run, ...who };
        return {
          key: f.id,
          layout: f.name,
          tag: f.customerId ? 'Their own layout' : 'Shared layout · every company',
          preview: () => reportsApi.layoutPreview(f.id, body),
          download: () => shareReportPost(`/report-templates/${f.id}/generate`, body, base),
        };
      }),
      {
        key: 'standard',
        layout: 'Mercon standard sheet',
        tag: 'Plain columns · always works',
        preview: () => reportsApi.standardPreview(kind, { ...run, ...who }),
        download: () => shareReportPost(`/report-templates/standard/${kind}`, { ...run, ...who }, `${base}_standard`),
      },
    ];
  }, [formats.data, kind, all, customerId, customerName, start, end]);

  return { choices, loading: formats.isLoading };
}
