/**
 * Daily delay report — which truck was late, by how much, for which customer. One row per trip
 * leg: the transit time promised (TT) against the time the truck took, like the JDL daily delay
 * report (requested in the Mercon history group, #9514–20, #9840–42). Filter per driver, truck,
 * route or customer; the tabs roll the same rows up so the drivers who are late again and again
 * show at the top; Export Excel gives the same file with every sheet filterable.
 *
 * Filters live in the address bar, so a filtered view can be bookmarked or sent on.
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, CalendarDays, ChevronDown, Download, Loader2, X } from 'lucide-react';
import type { TransitGroup, TransitGroupBy, TransitQuery, TransitRow } from '@mercon/shared-types';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Combobox } from '@/components/ui/combobox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import DataTable, { type Column } from '@/components/ui/DataTable';
import { reportsService } from '@/services/reportsService';
import { DELAY_REASON_LABELS, type DelayReason } from '@/services/tripService';
import { formatInDeploymentTz, useDeploymentTimezone } from '@/lib/datetime';
import { PERIODS, fmtMinutes, fmtRange, resolvePeriod, todayIn } from './delayReportFormat';

type Tab = 'trips' | TransitGroupBy;

const TABS: { id: Tab; label: string; column: string }[] = [
  { id: 'trips', label: 'Trips', column: '' },
  { id: 'driver', label: 'By driver', column: 'Driver' },
  { id: 'vehicle', label: 'By truck', column: 'Truck' },
  { id: 'route', label: 'By route', column: 'Route' },
  { id: 'customer', label: 'By customer', column: 'Customer' },
];

const ALL = '__all__';

const TONE = {
  ok: 'bg-success-bg text-success',
  minor: 'bg-warning-bg text-warning',
  major: 'bg-brand-light text-brand',
  bad: 'bg-danger-bg text-danger',
  none: 'bg-black/[0.04] text-subtle',
  info: 'bg-info-bg text-info',
} as const;

const delayTone = (min: number) => (min >= 120 ? TONE.bad : min >= 30 ? TONE.major : TONE.minor);
const pctTone = (pct: number | null) => (pct == null ? TONE.none : pct <= 5 ? TONE.ok : pct <= 15 ? TONE.minor : pct <= 40 ? TONE.major : TONE.bad);

function StatusPill({ row }: { row: TransitRow }) {
  const cls = 'inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums whitespace-nowrap';
  if (row.status === 'late') return <span className={`${cls} ${delayTone(row.delay_min!)}`}>+{fmtMinutes(row.delay_min!)}</span>;
  if (row.status === 'on_time') return <span className={`${cls} ${TONE.ok}`}>On time</span>;
  if (row.status === 'no_plan') return <span className={`${cls} ${TONE.none}`}>No TT set</span>;
  return <span className={`${cls} ${row.departed_at ? TONE.info : TONE.none}`}>{row.departed_at ? 'On the road' : 'No times yet'}</span>;
}

const Card = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
  <div className={`bg-white dark:bg-card rounded-2xl border border-black/[0.06] shadow-sm ${className}`}>{children}</div>
);

const Micro = ({ children }: { children: React.ReactNode }) => (
  <p className="text-[10px] uppercase tracking-wider text-faint font-bold">{children}</p>
);

function Kpi({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: string }) {
  return (
    <Card className="p-4 min-w-0">
      <Micro>{label}</Micro>
      <div className="mt-1 flex items-baseline gap-2 flex-wrap">
        <span className="text-2xl font-bold text-ink tabular-nums">{value}</span>
        {sub != null && <span className={`text-[11px] font-semibold rounded-md px-1.5 py-0.5 ${tone ?? 'text-subtle'}`}>{sub}</span>}
      </div>
    </Card>
  );
}

function PeriodPicker({ periodId, start, end, tz, onChange }: {
  periodId: string; start: string; end: string; tz: string;
  onChange: (id: string, custom?: { start: string; end: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ start, end });
  const invalid = !draft.start || !draft.end || draft.start > draft.end;
  const label = periodId === 'custom' ? 'Custom' : PERIODS.find((p) => p.id === periodId)?.label ?? 'Last 7 days';
  return (
    <Popover open={open} onOpenChange={(v) => { if (v) setDraft({ start, end }); setOpen(v); }}>
      <PopoverTrigger asChild>
        <button type="button" className="h-9 inline-flex items-center gap-2 rounded-xl border border-black/[0.08] bg-white dark:bg-card px-3 text-xs hover:bg-black/[0.02] focus:outline-none focus-visible:border-brand">
          <CalendarDays size={14} className="text-subtle" />
          <span className="font-bold text-ink">{label}</span>
          <span className="text-subtle tabular-nums">{fmtRange(start, end)}</span>
          <ChevronDown size={13} className="text-faint" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-1.5">
        {PERIODS.map((p) => (
          <button key={p.id} type="button" onClick={() => { onChange(p.id); setOpen(false); }}
            className={`w-full text-left rounded-lg px-2.5 py-1.5 text-xs ${periodId === p.id ? 'bg-brand-light text-brand font-bold' : 'text-ink hover:bg-black/[0.03]'}`}>
            {p.label}
          </button>
        ))}
        <div className="mt-1.5 border-t border-black/[0.06] pt-2 px-1 space-y-1.5">
          <Micro>Custom range</Micro>
          <div className="flex gap-1.5">
            <input aria-label="From" type="date" value={draft.start} max={draft.end || undefined} onChange={(e) => setDraft((d) => ({ ...d, start: e.target.value }))} className="h-8 w-full min-w-0 rounded-lg border border-black/[0.08] px-1.5 text-[11px] bg-transparent" />
            <input aria-label="To" type="date" value={draft.end} min={draft.start || undefined} max={todayIn(tz)} onChange={(e) => setDraft((d) => ({ ...d, end: e.target.value }))} className="h-8 w-full min-w-0 rounded-lg border border-black/[0.08] px-1.5 text-[11px] bg-transparent" />
          </div>
          <p className="text-[10px] text-subtle">{invalid ? 'Pick a start and an end date.' : fmtRange(draft.start, draft.end)}</p>
          <button type="button" disabled={invalid} onClick={() => { onChange('custom', draft); setOpen(false); }}
            className="w-full h-8 rounded-lg bg-ink text-white text-[11px] font-bold disabled:opacity-35">Apply</button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default function DailyDelayReportPage() {
  const navigate = useNavigate();
  const tz = useDeploymentTimezone();
  const [params, setParams] = useSearchParams();
  const [exporting, setExporting] = useState(false);

  const tab = (TABS.find((t) => t.id === params.get('view'))?.id ?? 'trips') as Tab;
  const periodId = params.get('period') ?? 'week';
  const { start, end } = resolvePeriod(periodId, tz, params.get('from'), params.get('to'));

  const filters: TransitQuery = useMemo(() => {
    const f: TransitQuery = { startDate: start, endDate: end };
    for (const k of ['customer_id', 'driver_id', 'vehicle_id', 'route', 'third_party'] as const) {
      const v = params.get(k);
      if (v) f[k] = v;
    }
    if (params.get('only_late') === 'true') f.only_late = 'true';
    return f;
  }, [start, end, params]);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };

  const report = useQuery({
    queryKey: ['transit-delays', filters],
    queryFn: () => reportsService.getTransitDelays(filters),
    placeholderData: (prev) => prev,
  });
  const data = report.data;
  const s = data?.summary;

  const exportExcel = async () => {
    setExporting(true);
    try {
      await reportsService.downloadTransitDelays(filters);
      toast.success('Excel downloaded');
    } catch {
      toast.error("Couldn't make the Excel file. Try again, or pick a shorter period.");
    } finally {
      setExporting(false);
    }
  };

  const picker = (key: 'customer_id' | 'driver_id' | 'vehicle_id' | 'route', label: string, plural: string, options: { id: string; label: string; count: number }[] = []) => (
    <Combobox
      options={[{ value: ALL, label: `All ${plural}` }, ...options.map((o) => ({ value: o.id, label: `${o.label}`, keywords: `${o.count}` }))]}
      value={params.get(key) || ALL}
      onChange={(v) => set({ [key]: v === ALL ? null : v })}
      placeholder={`All ${plural}`}
      searchPlaceholder={`Search ${plural}…`}
      emptyText={`No ${label.toLowerCase()} ran in this period.`}
      triggerClassName={`h-9 w-[150px] text-xs font-bold rounded-xl px-3 border-black/[0.08] ${params.get(key) ? 'text-brand border-brand/40' : 'text-ink'}`}
    />
  );

  const active = ['customer_id', 'driver_id', 'vehicle_id', 'route', 'third_party', 'only_late'].filter((k) => params.get(k));

  const tripColumns: Column<TransitRow>[] = [
    { header: 'Date', accessor: (r) => <span className="tabular-nums whitespace-nowrap">{r.date ? formatInDeploymentTz(r.date, tz, 'd MMM') : '—'}</span>, mobilePriority: 'meta' },
    {
      header: 'Route', mobilePriority: 'primary',
      accessor: (r) => (
        <div className="min-w-0">
          <p className="font-bold text-ink truncate max-w-[260px]">{r.route}</p>
          <p className="text-[11px] text-faint">{r.trip_ref ?? '—'}{r.shipment_no ? ` · ${r.shipment_no}` : ''}{r.leg === 'round' ? ' · round trip' : r.leg === 'return' ? ' · return' : ''}</p>
        </div>
      ),
    },
    { header: 'Customer', accessor: (r) => r.customer, mobilePriority: 'secondary' },
    {
      header: 'Driver · truck', mobilePriority: 'secondary',
      accessor: (r) => (
        <div>
          <p className="text-ink whitespace-nowrap">{r.driver}</p>
          <p className="text-[11px] text-faint whitespace-nowrap">{r.vehicle}{r.vehicle_type ? ` · ${r.vehicle_type}` : ''}{r.third_party ? ' · hired' : ''}</p>
        </div>
      ),
    },
    { header: 'Departed', accessor: (r) => <span className="tabular-nums whitespace-nowrap">{r.departed_at ? formatInDeploymentTz(r.departed_at, tz, 'HH:mm') : '—'}</span>, mobilePriority: 'hidden' },
    { header: 'Plan', headerClassName: 'text-right', className: 'text-right', accessor: (r) => <span className="tabular-nums">{r.plan_min != null ? fmtMinutes(r.plan_min) : '—'}</span>, mobilePriority: 'meta' },
    { header: 'Actual', headerClassName: 'text-right', className: 'text-right', accessor: (r) => <span className="tabular-nums">{r.actual_min != null ? fmtMinutes(r.actual_min) : '—'}</span>, mobilePriority: 'meta' },
    { header: 'Delay', headerClassName: 'text-right', className: 'text-right', accessor: (r) => <StatusPill row={r} />, mobilePriority: 'primary' },
    { header: 'Reason', accessor: (r) => <span className={r.reason ? 'text-ink' : 'text-faint'}>{r.reason ? DELAY_REASON_LABELS[r.reason as DelayReason] ?? r.reason : r.status === 'late' ? 'Not recorded' : '—'}</span>, mobilePriority: 'hidden' },
  ];

  const groupColumns = (label: string): Column<TransitGroup>[] => [
    { header: label, accessor: (g) => <span className="font-bold text-ink">{g.label}</span>, mobilePriority: 'primary' },
    { header: 'Trips', headerClassName: 'text-right', className: 'text-right tabular-nums', accessor: (g) => g.legs },
    { header: 'Late', headerClassName: 'text-right', className: 'text-right tabular-nums', accessor: (g) => <span className={g.late ? 'font-bold text-ink' : 'text-faint'}>{g.late}</span>, mobilePriority: 'primary' },
    { header: '% late', headerClassName: 'text-right', className: 'text-right', accessor: (g) => <span className={`inline-flex rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${pctTone(g.pct_late)}`}>{g.pct_late == null ? 'No times' : `${Math.round(g.pct_late)}%`}</span> },
    { header: 'Avg delay when late', headerClassName: 'text-right', className: 'text-right tabular-nums', accessor: (g) => (g.avg_late_min != null ? fmtMinutes(g.avg_late_min) : '—') },
    { header: 'Worst', headerClassName: 'text-right', className: 'text-right tabular-nums', accessor: (g) => (g.worst_min != null ? fmtMinutes(g.worst_min) : '—'), mobilePriority: 'meta' },
    { header: 'Plan → actual (avg)', headerClassName: 'text-right', className: 'text-right tabular-nums', accessor: (g) => `${g.avg_plan_min != null ? fmtMinutes(g.avg_plan_min) : '—'} → ${g.avg_actual_min != null ? fmtMinutes(g.avg_actual_min) : '—'}`, mobilePriority: 'hidden' },
  ];

  const drillKey: Record<TransitGroupBy, 'driver_id' | 'vehicle_id' | 'route' | 'customer_id'> = { driver: 'driver_id', vehicle: 'vehicle_id', route: 'route', customer: 'customer_id' };

  return (
    <DashboardLayout
      active="Reports"
      title="Daily delay report"
      pageTitle="Daily delay report"
      pageSub="Which truck was late, by how much, and for which customer"
      actions={
        <button type="button" onClick={exportExcel} disabled={exporting || !data?.rows.length}
          className="h-9 px-4 rounded-xl bg-brand text-white text-xs font-bold inline-flex items-center gap-2 hover:bg-brand-hover disabled:opacity-40">
          {exporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
          Export Excel
        </button>
      }
    >
      <div className="px-6 pb-10 space-y-4">
        {/* Filters */}
        <Card className="p-3 flex flex-wrap items-center gap-2">
          <PeriodPicker periodId={periodId} start={start} end={end} tz={tz}
            onChange={(id, custom) => set({ period: id, from: custom?.start ?? null, to: custom?.end ?? null })} />
          {picker('customer_id', 'Customer', 'customers', data?.options.customers)}
          {picker('driver_id', 'Driver', 'drivers', data?.options.drivers)}
          {picker('vehicle_id', 'Truck', 'trucks', data?.options.vehicles)}
          {picker('route', 'Route', 'routes', data?.options.routes)}
          <div className="flex rounded-xl overflow-hidden border border-black/[0.08] divide-x divide-black/[0.06] text-xs font-bold">
            {[{ v: null, l: 'All' }, { v: 'own', l: 'Own' }, { v: 'hired', l: 'Hired' }].map((o) => (
              <button key={o.l} type="button" onClick={() => set({ third_party: o.v })}
                className={`px-3 h-9 ${params.get('third_party') === o.v || (!o.v && !params.get('third_party')) ? 'bg-ink text-white' : 'bg-white dark:bg-card text-subtle hover:bg-black/[0.03]'}`}>{o.l}</button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-xs font-bold text-subtle cursor-pointer select-none px-1">
            <input type="checkbox" className="accent-brand" checked={params.get('only_late') === 'true'} onChange={(e) => set({ only_late: e.target.checked ? 'true' : null })} />
            Only late
          </label>
          {active.length > 0 && (
            <button type="button" onClick={() => set(Object.fromEntries(active.map((k) => [k, null])))} className="ml-auto h-9 px-3 rounded-xl text-xs font-bold text-subtle hover:text-ink inline-flex items-center gap-1">
              <X size={13} /> Clear filters
            </button>
          )}
          {report.isFetching && <Loader2 size={14} className="animate-spin text-faint ml-1" />}
        </Card>

        {data?.truncated && (
          <div className="flex items-center gap-2 rounded-xl bg-warning-bg text-warning px-3 py-2 text-xs font-bold">
            <AlertTriangle size={14} /> This period has more trips than one report shows. Pick a shorter period to see all of them.
          </div>
        )}

        {/* Summary */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Kpi label="Trips" value={s?.legs ?? '—'} sub={s ? `${s.measured} with times` : undefined} />
          <Kpi label="Late" value={s?.late ?? '—'} sub={s?.pct_late != null ? `${Math.round(s.pct_late)}% of trips` : undefined} tone={pctTone(s?.pct_late ?? null)} />
          <Kpi label="Avg delay when late" value={s?.avg_late_min != null ? fmtMinutes(s.avg_late_min) : '—'} sub={s ? `late = over TT by ${s.grace_min}+ min` : undefined} />
          <Kpi label="Worst" value={s?.worst ? fmtMinutes(s.worst.delay_min) : '—'}
            sub={s?.worst ? `${s.worst.trip_ref ?? ''}${s.worst.date ? ` · ${formatInDeploymentTz(s.worst.date, tz, 'd MMM')}` : ''}` : undefined} />
        </div>

        {/* Views */}
        <div className="flex items-center gap-5 border-b border-black/[0.08] overflow-x-auto">
          {TABS.map((t) => (
            <button key={t.id} type="button" onClick={() => set({ view: t.id === 'trips' ? null : t.id })} aria-current={tab === t.id ? 'page' : undefined}
              className={`relative pb-2.5 text-sm font-bold whitespace-nowrap ${tab === t.id ? 'text-ink after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-brand after:rounded-full' : 'text-subtle hover:text-ink'}`}>
              {t.label}
              {t.id !== 'trips' && data && <span className="ml-1.5 text-[11px] text-faint tabular-nums">{data.groups[t.id as TransitGroupBy].length}</span>}
            </button>
          ))}
        </div>

        {tab === 'trips' ? (
          <DataTable<TransitRow>
            columns={tripColumns}
            data={data?.rows ?? []}
            isLoading={report.isLoading}
            isError={report.isError}
            errorTitle="Couldn't load the report"
            errorMessage="Check your connection and try again."
            emptyTitle="No trips in this period"
            emptyMessage="Pick another period or clear the filters."
            onRowClick={(r) => navigate(`/trips/${r.trip_id}`)}
            getRowId={(r) => `${r.trip_id}-${r.leg}`}
            pageSize={50}
            compact
          />
        ) : (
          <DataTable<TransitGroup>
            columns={groupColumns(TABS.find((t) => t.id === tab)!.column)}
            data={data?.groups[tab] ?? []}
            isLoading={report.isLoading}
            isError={report.isError}
            emptyTitle="Nothing to group yet"
            emptyMessage="No trips in this period."
            onRowClick={(g) => {
              // Hired trucks have no driver / truck record to filter by; their rows stay on this tab.
              if (/^(name|plate):/.test(g.key)) return;
              set({ [drillKey[tab]]: tab === 'route' ? g.label : g.key, view: null });
            }}
            getRowId={(g) => g.key}
            compact
          />
        )}
        <p className="text-[11px] text-faint">
          A trip's transit time runs from leaving the loading to reaching the last stop. Plan is the TT set on the trip; late means more than {s?.grace_min ?? 15} min over it. Click a row to open the trip, or a group to see its trips.
        </p>
      </div>
    </DashboardLayout>
  );
}
