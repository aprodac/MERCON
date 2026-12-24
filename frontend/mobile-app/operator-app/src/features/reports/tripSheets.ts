/**
 * The trip sheet / statement files a run can make, best first. For a trip sheet that is the
 * Mercon sheet — the web's orange-header design with the columns you picked (owner, 20 Nov) —
 * then the customer's own layout and the shared one (one layout for every company). For a
 * statement the customer's own layout still comes first. Each choice knows how to preview itself
 * and how to make the file — used by Trip sheets and the Reports hub's quick downloads, so both
 * always pick the same layout and the same columns.
 */
import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { REPORT_FIELDS_BY_SOURCE } from '@mercon/shared-types';
import { safeSecureStore } from '@mercon/mobile-shared/lib/secure-store';
import { niceName } from '../trips/create/components/ui';
import { reportsApi, type ReportPreviewData, type SheetFormat } from './reportsApi';
import { shareReportPost } from './reportFiles';
import { brandText } from '@mercon/mobile-shared/lib/brand';

export type SheetKind = 'trips' | 'statement';

export interface SheetChoice {
  key: string;
  layout: string;
  tag: string;
  /** Changes whenever the file would come out different (the columns picked). */
  cache: string;
  preview: () => Promise<ReportPreviewData>;
  download: () => Promise<void>;
}

/** Columns the Mercon sheet can hold. Driver payout and balance never go to a customer. */
const INTERNAL = new Set(['driver_payout', 'balance_amount']);
export const sheetFields = (kind: SheetKind) => REPORT_FIELDS_BY_SOURCE[kind].filter((f) => !INTERNAL.has(f.key)).map((f) => ({ key: f.key as string, label: f.label }));

/** The Mercon sheet's columns for this kind, kept on the phone. null = every column. */
export function useSheetColumns(kind: SheetKind) {
  const qc = useQueryClient();
  const key = ['report-columns', kind];
  const q = useQuery({
    queryKey: key,
    staleTime: Infinity,
    queryFn: async () => {
      try {
        const raw = await safeSecureStore.getItemAsync(`report_columns_${kind}`);
        const list = raw ? (JSON.parse(raw) as string[]) : null;
        const known = new Set(sheetFields(kind).map((f) => f.key));
        const kept = Array.isArray(list) ? list.filter((k) => known.has(k)) : [];
        return kept.length ? kept : null;
      } catch {
        return null;
      }
    },
  });
  const set = (cols: string[] | null) => {
    qc.setQueryData(key, cols);
    void safeSecureStore.setItemAsync(`report_columns_${kind}`, JSON.stringify(cols ?? [])).catch(() => {});
  };
  return { columns: q.data ?? null, setColumns: set, ready: !q.isLoading };
}

export function useSheetChoices(opts: { customerId: string; customerName?: string; kind: SheetKind; start: string; end: string }) {
  const { customerId, customerName, kind, start, end } = opts;
  const all = !customerId;
  const { columns } = useSheetColumns(kind);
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
    const layouts: SheetChoice[] = list.map((f) => {
      // A customer's own layout always runs for them; a shared one for whoever is picked.
      const body = f.customerId ? run : { ...run, ...who };
      return {
        key: f.id,
        layout: f.name,
        tag: f.customerId ? 'Their own layout' : 'Shared layout · every company',
        cache: f.id,
        preview: () => reportsApi.layoutPreview(f.id, body),
        download: () => shareReportPost(`/report-templates/${f.id}/generate`, body, base),
      };
    });
    const body = { ...run, ...who, ...(columns ? { columns } : {}) };
    const total = sheetFields(kind).length;
    const mercon: SheetChoice = {
      key: 'standard',
      layout: brandText('Mercon sheet'),
      cache: `standard:${columns ? columns.join(',') : 'all'}`,
      tag: `Orange header · ${columns ? `${columns.length} of ${total}` : `all ${total}`} columns`,
      preview: () => reportsApi.standardPreview(kind, body),
      download: () => shareReportPost(`/report-templates/standard/${kind}`, body, base),
    };
    // Every company, in the office's own trip sheet layout (owner, 24 Dec). Not for a customer: it has the trip charges.
    const overall: SheetChoice = {
      key: 'overall',
      layout: 'Overall trip sheet',
      cache: 'overall',
      tag: 'Office only: shows trip charges',
      preview: () => reportsApi.overallPreview(run),
      download: () => shareReportPost('/report-templates/overall/generate', run, `overall-trip-sheet-${stamp}`),
    };
    if (kind !== 'trips') return [...layouts, mercon];
    return all ? [overall, mercon, ...layouts] : [mercon, ...layouts];
  }, [formats.data, kind, all, customerId, customerName, start, end, columns]);

  return { choices, loading: formats.isLoading };
}
