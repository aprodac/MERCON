/**
 * Overall trip sheet: every company's trips on one sheet, in the layout the office fills by hand
 * (owner, 24 Dec). The page shows the sheet as it will download. A monthly set stays on its own day,
 * also the trucks that load after midnight. The period lives in the address bar.
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, ChevronLeft, ChevronRight, Download, Loader2 } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { reportTemplateService } from '@/services/reportTemplateService';
import { formatMoney, shiftMonth } from '@/components/trips/monthly/monthlyBoardUtils';
import { useDeploymentTimezone } from '@/lib/datetime';
import { addDays, fmtRange, resolvePeriod, todayIn } from './delayReportFormat';

const PERIODS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
];
const input = 'h-9 rounded-xl border border-black/[0.08] bg-white dark:bg-card px-2.5 text-xs font-semibold text-ink tabular-nums';
const arrow = 'grid size-9 place-items-center rounded-xl border border-black/[0.08] text-subtle hover:bg-black/[0.03]';

export default function OverallTripSheetPage() {
  const tz = useDeploymentTimezone();
  const [params, setParams] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const from = params.get('from');
  const to = params.get('to');
  const periodId = from && to ? 'custom' : PERIODS.find((p) => p.id === params.get('period'))?.id ?? 'today';
  const { start, end } = resolvePeriod(periodId, tz, from, to);
  const oneDay = start === end;
  // The arrows step by day, or by whole month when the sheet starts on a 1st.
  const byMonth = !oneDay && start.endsWith('-01') && start.slice(0, 7) === end.slice(0, 7);
  const step = (n: number) => {
    if (!byMonth) return pick(addDays(start, n), addDays(start, n));
    const m = shiftMonth(start.slice(0, 7), n);
    pick(`${m}-01`, addDays(`${shiftMonth(m, 1)}-01`, -1));
  };

  const pick = (s: string, e: string) => { if (s && e) setParams(s <= e ? { from: s, to: e } : { from: s, to: s }, { replace: true }); };
  const range = { startDate: start, endDate: end };
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['overall-trip-sheet', start, end],
    queryFn: () => reportTemplateService.overallPreview(range),
  });
  const sheet = data?.sheets[0];

  const download = async () => {
    setBusy(true);
    try {
      await reportTemplateService.downloadOverall(range);
    } catch (e: any) {
      toast.error(e?.response?.data?.error?.message ?? 'Could not make the sheet');
    } finally {
      setBusy(false);
    }
  };

  const figures = data ? [
    { label: 'Trips', value: String(data.rows) },
    { label: 'Total amount', value: formatMoney(data.totals.total) },
    { label: 'Trip charges', value: formatMoney(data.totals.trip_charges) },
    { label: 'Balance', value: formatMoney(data.totals.balance) },
  ] : [];

  return (
    <DashboardLayout active="Reports" title="Overall trip sheet" pageTitle="Overall trip sheet" pageSub="Every company on one sheet. For the office: it shows trip charges.">
      <div className="px-6 pb-10 space-y-4">
        <div className="bg-white dark:bg-card rounded-2xl border border-black/[0.06] shadow-sm p-3 flex flex-wrap items-center gap-2">
          {PERIODS.map((p) => (
            <button key={p.id} type="button" onClick={() => setParams({ period: p.id }, { replace: true })}
              className={`h-9 rounded-xl px-3 text-xs font-bold ${periodId === p.id ? 'bg-ink text-white' : 'text-subtle hover:bg-black/[0.03]'}`}>{p.label}</button>
          ))}
          <span className="mx-1 h-5 w-px bg-black/[0.08]" />
          {(oneDay || byMonth) && <button type="button" aria-label={byMonth ? 'Month before' : 'Day before'} className={arrow} onClick={() => step(-1)}><ChevronLeft size={15} /></button>}
          <input type="date" aria-label="From" className={input} value={start} onChange={(e) => pick(e.target.value, oneDay ? e.target.value : end)} />
          <span className="text-xs text-subtle">to</span>
          <input type="date" aria-label="To" className={input} value={end} min={start} onChange={(e) => pick(start, e.target.value)} />
          {(oneDay || byMonth) && <button type="button" aria-label={byMonth ? 'Month after' : 'Day after'} className={arrow} onClick={() => step(1)}><ChevronRight size={15} /></button>}
          {start === todayIn(tz) && oneDay && <span className="text-xs text-subtle">Today</span>}
          <button type="button" onClick={download} disabled={busy || !data?.rows}
            className="ms-auto inline-flex h-9 items-center gap-2 rounded-xl bg-brand px-4 text-xs font-bold text-white disabled:opacity-40">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Download Excel
          </button>
        </div>

        {figures.length > 0 && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {figures.map((f) => (
              <div key={f.label} className="bg-white dark:bg-card rounded-2xl border border-black/[0.06] shadow-sm p-4">
                <p className="text-xs text-subtle">{f.label}</p>
                <p className="mt-1 text-xl font-bold text-ink tabular-nums">{f.value}</p>
              </div>
            ))}
          </div>
        )}

        {!!data?.unpriced.length && (
          <p className="flex items-start gap-2 rounded-xl bg-warning-bg px-4 py-3 text-xs text-warning">
            <AlertTriangle size={14} className="mt-px shrink-0" />
            <span>{data.unpriced.length === 1 ? '1 trip has' : `${data.unpriced.length} trips have`} no price yet, so the total is low: {data.unpriced.slice(0, 8).join(', ')}{data.unpriced.length > 8 ? ' …' : ''}. <Link to="/trips" className="font-bold underline">Open trips</Link></span>
          </p>
        )}

        <div className="bg-white dark:bg-card rounded-2xl border border-black/[0.06] shadow-sm overflow-hidden">
          {isLoading ? (
            <p className="p-10 text-center text-xs text-subtle"><Loader2 size={16} className="mx-auto mb-2 animate-spin" />Making the sheet…</p>
          ) : isError ? (
            <p className="p-10 text-center text-xs text-subtle">The sheet didn't load. <button type="button" onClick={() => refetch()} className="font-bold text-brand">Try again</button></p>
          ) : !sheet?.rows.length ? (
            <p className="p-10 text-center text-xs text-subtle">No trips for {fmtRange(start, end)}.</p>
          ) : (
            <div className="overflow-auto max-h-[70vh]">
              <table className="w-full border-collapse text-[11px]">
                <thead className="sticky top-0 z-10">
                  <tr>{sheet.columns.map((c) => <th key={c.label} className="border border-black/20 bg-brand px-1.5 py-2 text-left font-bold text-white">{c.label}</th>)}</tr>
                </thead>
                <tbody>
                  {sheet.rows.map((r, i) => (
                    <tr key={i}>
                      {r.map((v, j) => {
                        const label = sheet.columns[j].label;
                        const red = label === 'TRIP CHARGES' || (label === 'MERCON OR 3RD PARTY' && v.startsWith('3DP/'));
                        const wrap = label === 'DRIVER NAME' || label === 'RECEIVER' || label === 'MERCON OR 3RD PARTY';
                        return <td key={j} className={`border border-black/10 px-1.5 py-2 font-semibold tabular-nums ${red ? 'text-red-700' : 'text-ink'} ${wrap ? 'min-w-[104px]' : 'whitespace-nowrap'}`}>{v}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {sheet && sheet.total_rows > sheet.rows.length && <p className="p-3 text-center text-xs text-subtle">Showing the first {sheet.rows.length} of {sheet.total_rows}. The file has them all.</p>}
        </div>
        <p className="text-xs text-subtle">A monthly set stays on its own day, also the trucks that load after midnight. Cancelled trips are left out. For the office only: it shows trip charges.</p>
      </div>
    </DashboardLayout>
  );
}
