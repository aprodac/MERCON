/**
 * Settings → AI usage (Admin): what the Gemini calls cost, in SAR and INR.
 *
 * Filters in one row: period (Today … This year, or any range), group by day /
 * week / month, feature, what started it, model, user, customer, trip. Then the
 * totals, the cost over time, where it went (feature, source, model, user,
 * customer, trip) and every call, with a CSV export.
 *
 * Costs are saved in USD per call (Google's list price per million tokens at the
 * time, backend services/aiUsage.ts). SAR is pegged at 3.75; the INR rate moves,
 * so both rates can be changed here and are remembered on this browser.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { format, startOfMonth, endOfMonth, subMonths, startOfYear, subDays, parseISO } from 'date-fns';
import type { DateRange } from 'react-day-picker';
import { Download, Sparkles } from 'lucide-react';

import { SettingsPage } from '@/components/settings/SettingsKit';
import DataTable, { Column } from '@/components/ui/DataTable';
import { ChartContainer, ChartTooltip, type ChartConfig } from '@/components/ui/chart';
import { DateRangePicker } from '@/components/ui/date-range-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { aiUsageService, type AiUsageBucket, type AiUsageCall, type AiUsageFilters } from '@/services/aiUsageService';

// ── Labels ───────────────────────────────────────────────────────────────────
const FEATURE: Record<string, string> = {
  screenshot_read: 'Screenshot reading',
  document_ocr: 'Document reading (OCR)',
  receipt_read: 'Receipt scan (expenses)',
};
const SOURCE: Record<string, string> = {
  upload: 'Automatic, on upload',
  auto_fill: 'Auto-fill button',
  read_button: '✨ Read button',
  document_import: 'Document import',
  bulk_ocr: 'Bulk OCR',
  none: 'Not recorded',
};
const label = (map: Record<string, string>, k: string) => map[k] ?? k;

// ── Money ────────────────────────────────────────────────────────────────────
const RATES_KEY = 'ai-usage.rates';
interface Rates { sar: number; inr: number }
const DEFAULT_RATES: Rates = { sar: 3.75, inr: 88 };
function loadRates(): Rates {
  try {
    const r = JSON.parse(localStorage.getItem(RATES_KEY) ?? 'null');
    if (r && Number(r.sar) > 0 && Number(r.inr) > 0) return { sar: Number(r.sar), inr: Number(r.inr) };
  } catch { /* private mode etc. */ }
  return DEFAULT_RATES;
}
/** Small amounts need more decimals: 0.0042 SAR, not 0.00. */
function money(v: number, cur: 'SAR' | 'INR' | 'USD'): string {
  const abs = Math.abs(v);
  const digits = abs === 0 ? 2 : abs < 0.01 ? 4 : abs < 1 ? 3 : 2;
  const sym = cur === 'INR' ? '₹' : cur === 'USD' ? '$' : '';
  const n = v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return cur === 'SAR' ? `SAR ${n}` : `${sym}${n}`;
}
const tokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)} M` : n >= 1000 ? `${(n / 1000).toFixed(1)} k` : String(n));

// ── Periods ──────────────────────────────────────────────────────────────────
type Preset = 'today' | 'yesterday' | '7d' | '30d' | 'month' | 'last-month' | 'year' | 'custom';
const PRESETS: { key: Preset; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
  { key: 'month', label: 'This month' },
  { key: 'last-month', label: 'Last month' },
  { key: 'year', label: 'This year' },
];
const ymd = (d: Date) => format(d, 'yyyy-MM-dd');
function periodOf(p: Preset, custom?: DateRange): { from: string; to: string } {
  const now = new Date();
  switch (p) {
    case 'today': return { from: ymd(now), to: ymd(now) };
    case 'yesterday': return { from: ymd(subDays(now, 1)), to: ymd(subDays(now, 1)) };
    case '7d': return { from: ymd(subDays(now, 6)), to: ymd(now) };
    case 'month': return { from: ymd(startOfMonth(now)), to: ymd(now) };
    case 'last-month': { const m = subMonths(now, 1); return { from: ymd(startOfMonth(m)), to: ymd(endOfMonth(m)) }; }
    case 'year': return { from: ymd(startOfYear(now)), to: ymd(now) };
    case 'custom': return { from: ymd(custom?.from ?? subDays(now, 29)), to: ymd(custom?.to ?? custom?.from ?? now) };
    default: return { from: ymd(subDays(now, 29)), to: ymd(now) };
  }
}
function bucketLabel(key: string, group: string): string {
  if (group === 'month') return format(parseISO(`${key}-01`), 'MMM yyyy');
  if (group === 'week') return `Week of ${format(parseISO(key), 'd MMM')}`;
  return format(parseISO(key), 'EEE d MMM');
}

// ── Pieces ───────────────────────────────────────────────────────────────────
function Tile({ title, main, sub, hint }: { title: string; main: string; sub?: string; hint?: string }) {
  return (
    <div className="rounded-xl border bg-card px-4 py-3">
      <p className="text-xs font-medium text-muted-foreground">{title}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{main}</p>
      {sub ? <p className="mt-0.5 text-sm tabular-nums text-muted-foreground">{sub}</p> : null}
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** One "where did it go" list: name · calls · SAR · INR, with a bar for its share. */
function Breakdown({ title, rows, name, rates, onPick, empty = 'Nothing in this period.' }: {
  title: string;
  rows: AiUsageBucket[];
  name: (r: AiUsageBucket) => React.ReactNode;
  rates: Rates;
  /** Click a row to filter the page by it. */
  onPick?: (r: AiUsageBucket) => void;
  empty?: string;
}) {
  const total = rows.reduce((a, r) => a + r.cost_usd, 0) || 1;
  return (
    <div className="rounded-xl border bg-card">
      <p className="border-b px-4 py-2.5 text-sm font-semibold">{title}</p>
      {rows.length ? (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="px-4 py-1.5 text-left font-medium">Name</th>
              <th className="px-2 py-1.5 text-right font-medium">Calls</th>
              <th className="px-2 py-1.5 text-right font-medium">SAR</th>
              <th className="px-4 py-1.5 text-right font-medium">INR</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={cn('border-t', onPick && 'cursor-pointer hover:bg-muted/50')} onClick={onPick ? () => onPick(r) : undefined}>
                <td className="w-full max-w-0 py-2 pl-4 pr-2">
                  <div className="truncate font-medium text-foreground">{name(r)}</div>
                  <div className="mt-1 h-1.5 w-full rounded-full bg-muted">
                    <div className="h-1.5 rounded-full" style={{ width: `${Math.max(2, (r.cost_usd / total) * 100)}%`, background: 'var(--primary)' }} />
                  </div>
                </td>
                <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums text-muted-foreground">{r.calls.toLocaleString()}</td>
                <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{money(r.cost_usd * rates.sar, 'SAR').replace('SAR ', '')}</td>
                <td className="whitespace-nowrap py-2 pl-2 pr-4 text-right tabular-nums text-muted-foreground">{money(r.cost_usd * rates.inr, 'INR')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="px-4 py-6 text-center text-sm text-muted-foreground">{empty}</p>}
    </div>
  );
}

function FilterSelect({ value, onChange, all, options, width = 'w-[170px]' }: {
  value: string; onChange: (v: string) => void; all: string; options: { value: string; label: string }[]; width?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={cn('h-9', width)}><SelectValue placeholder={all} /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{all}</SelectItem>
        {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function AiUsagePage() {
  const [preset, setPreset] = useState<Preset>('30d');
  const [custom, setCustom] = useState<DateRange | undefined>();
  const [group, setGroup] = useState<'day' | 'week' | 'month'>('day');
  const [feature, setFeature] = useState('all');
  const [source, setSource] = useState('all');
  const [model, setModel] = useState('all');
  const [user, setUser] = useState('all');
  const [customer, setCustomer] = useState('all');
  const [trip, setTrip] = useState('');
  const [page, setPage] = useState(1);
  const [rates, setRatesState] = useState<Rates>(loadRates);
  const setRates = (r: Rates) => {
    setRatesState(r);
    try { localStorage.setItem(RATES_KEY, JSON.stringify(r)); } catch { /* ignore */ }
  };
  const pageSize = 25;

  const period = periodOf(preset, custom);
  const filters: AiUsageFilters = { ...period, group, feature, source, model, user, customer, trip: trip.trim() || undefined };
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };

  const summaryQ = useQuery({
    queryKey: ['ai-usage', 'summary', filters],
    queryFn: () => aiUsageService.summary(filters),
    placeholderData: keepPreviousData,
  });
  const callsQ = useQuery({
    queryKey: ['ai-usage', 'calls', filters, page],
    queryFn: () => aiUsageService.calls(filters, page, pageSize),
    placeholderData: keepPreviousData,
  });
  const s = summaryQ.data;
  const t = s?.totals;
  const opts = s?.options;

  const chartData = useMemo(
    () => (s?.series ?? []).map((b) => ({ ...b, label: bucketLabel(b.key, s!.group), sar: b.cost_usd * rates.sar })),
    [s, rates.sar],
  );
  const chartConfig: ChartConfig = { sar: { label: 'Cost (SAR)', color: 'var(--primary)' } };

  const exportCsv = async () => {
    const all = await aiUsageService.calls(filters, 1, 5000);
    const head = ['When', 'Feature', 'Started by', 'Model', 'Input tokens', 'Output tokens', 'Cost USD', 'Cost SAR', 'Cost INR', 'Trip', 'Customer', 'User'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = (all.data ?? []).map((c) => [
      format(new Date(c.at), 'yyyy-MM-dd HH:mm:ss'), label(FEATURE, c.feature), label(SOURCE, c.source ?? 'none'), c.model,
      c.input_tokens, c.output_tokens, c.cost_usd.toFixed(6), (c.cost_usd * rates.sar).toFixed(4), (c.cost_usd * rates.inr).toFixed(4),
      c.trip?.ref ?? '', c.trip?.customer ?? '', c.user ?? (c.source === 'upload' ? 'Automatic' : ''),
    ].map(esc).join(','));
    const blob = new Blob([[head.map(esc).join(','), ...lines].join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ai-usage_${period.from}_${period.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const columns: Column<AiUsageCall>[] = [
    { header: 'When', accessor: (c) => <span className="whitespace-nowrap tabular-nums text-muted-foreground">{format(new Date(c.at), 'd MMM, HH:mm')}</span> },
    {
      header: 'What',
      accessor: (c) => (
        <div className="min-w-0">
          <p className="font-medium text-foreground">{label(FEATURE, c.feature)}</p>
          <p className="text-xs text-muted-foreground">{label(SOURCE, c.source ?? 'none')}{c.user ? ` · ${c.user}` : ''}</p>
        </div>
      ),
    },
    {
      header: 'Trip',
      accessor: (c) => (c.trip ? (
        <Link to={`/trips/${c.trip.id}`} className="font-medium text-primary hover:underline" onClick={(e) => e.stopPropagation()}>
          {c.trip.ref ?? 'Trip'}
          {c.trip.customer ? <span className="ml-1 font-normal text-muted-foreground">· {c.trip.customer}</span> : null}
        </Link>
      ) : <span className="text-muted-foreground">—</span>),
    },
    { header: 'Model', accessor: (c) => <span className="text-muted-foreground">{c.model}</span>, mobilePriority: 'hidden' },
    { header: 'Tokens in / out', accessor: (c) => <span className="tabular-nums text-muted-foreground">{c.input_tokens.toLocaleString()} / {c.output_tokens.toLocaleString()}</span>, mobilePriority: 'hidden' },
    {
      header: 'Cost',
      accessor: (c) => (
        <div className="text-right tabular-nums">
          <p className="font-medium">{money(c.cost_usd * rates.sar, 'SAR')}</p>
          <p className="text-xs text-muted-foreground">{money(c.cost_usd * rates.inr, 'INR')}</p>
        </div>
      ),
      headerClassName: 'text-right',
    },
  ];

  const anyFilter = feature !== 'all' || source !== 'all' || model !== 'all' || user !== 'all' || customer !== 'all' || !!trip.trim();
  const perCall = t && t.calls ? t.cost_usd / t.calls : 0;
  const perTrip = t && t.trips ? (s!.by_trip.reduce((a, r) => a + r.cost_usd, 0) / t.trips) : 0;
  const totalCalls = callsQ.data?.meta?.total ?? 0;

  return (
    <SettingsPage
      wide
      title="AI usage"
      description="What the AI (Gemini) costs: reading drivers' customer-app screenshots and documents. Prices are Google's list prices at the time of each call."
      actions={
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm">1 USD = {rates.sar} SAR · {rates.inr} INR</Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-64 space-y-3">
            <p className="text-sm font-semibold">Exchange rates</p>
            <label className="block text-xs text-muted-foreground">SAR per 1 USD
              <Input type="number" step="0.01" min="0" value={rates.sar} onChange={(e) => setRates({ ...rates, sar: Number(e.target.value) || DEFAULT_RATES.sar })} className="mt-1 h-8" />
            </label>
            <label className="block text-xs text-muted-foreground">INR per 1 USD
              <Input type="number" step="0.1" min="0" value={rates.inr} onChange={(e) => setRates({ ...rates, inr: Number(e.target.value) || DEFAULT_RATES.inr })} className="mt-1 h-8" />
            </label>
            <p className="text-xs text-muted-foreground">Remembered on this browser. SAR is pegged at 3.75.</p>
            <Button variant="ghost" size="sm" className="w-full" onClick={() => setRates(DEFAULT_RATES)}>Reset</Button>
          </PopoverContent>
        </Popover>
      }
    >
      {/* Filters — one row above everything they change. */}
      <div className="mb-4 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map((p) => (
            <Button key={p.key} size="sm" variant={preset === p.key ? 'default' : 'outline'} onClick={() => { setPreset(p.key); setPage(1); }}>{p.label}</Button>
          ))}
          <DateRangePicker
            value={preset === 'custom' ? custom : { from: parseISO(period.from), to: parseISO(period.to) }}
            onChange={(r) => { setCustom(r); setPreset('custom'); setPage(1); }}
            customLabel={preset === 'custom' ? undefined : 'Custom range'}
            className="w-auto"
            buttonClassName="h-8 w-auto"
          />
          <div className="ml-auto flex rounded-md border p-0.5">
            {(['day', 'week', 'month'] as const).map((g) => (
              <button key={g} type="button" onClick={() => setGroup(g)}
                className={cn('rounded px-2.5 py-1 text-xs font-medium', group === g ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground')}>
                By {g}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FilterSelect value={feature} onChange={reset(setFeature)} all="All features"
            options={(opts?.features ?? []).map((f) => ({ value: f, label: label(FEATURE, f) }))} />
          <FilterSelect value={source} onChange={reset(setSource)} all="Started by: any"
            options={(opts?.sources ?? []).map((v) => ({ value: v, label: label(SOURCE, v) }))} />
          <FilterSelect value={model} onChange={reset(setModel)} all="All models" width="w-[180px]"
            options={(opts?.models ?? []).map((v) => ({ value: v, label: v }))} />
          <FilterSelect value={user} onChange={reset(setUser)} all="All users"
            options={(opts?.users ?? []).map((u) => ({ value: u.id, label: u.name }))} />
          <FilterSelect value={customer} onChange={reset(setCustomer)} all="All customers" width="w-[200px]"
            options={(opts?.customers ?? []).map((c) => ({ value: c.id, label: c.name }))} />
          <Input value={trip} onChange={(e) => { setTrip(e.target.value); setPage(1); }} placeholder="Trip no. (TRP-0124)" className="h-9 w-[170px]" />
          {anyFilter ? (
            <Button variant="ghost" size="sm" onClick={() => { setFeature('all'); setSource('all'); setModel('all'); setUser('all'); setCustomer('all'); setTrip(''); setPage(1); }}>Clear filters</Button>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          {format(parseISO(period.from), 'd MMM yyyy')} – {format(parseISO(period.to), 'd MMM yyyy')}{s ? ` · times in ${s.timezone}` : ''}
        </p>
      </div>

      {summaryQ.isError ? <p className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm">Couldn't load AI usage.</p> : null}

      {/* The numbers */}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Tile title="Total cost" main={money((t?.cost_usd ?? 0) * rates.sar, 'SAR')} sub={`${money((t?.cost_usd ?? 0) * rates.inr, 'INR')} · ${money(t?.cost_usd ?? 0, 'USD')}`} />
        <Tile title="AI calls" main={(t?.calls ?? 0).toLocaleString()} sub={t?.trips ? `on ${t.trips} trip${t.trips === 1 ? '' : 's'}` : undefined} />
        <Tile title="Average per call" main={money(perCall * rates.sar, 'SAR')} sub={money(perCall * rates.inr, 'INR')} />
        <Tile title="Average per trip" main={t?.trips ? money(perTrip * rates.sar, 'SAR') : '—'} sub={t?.trips ? money(perTrip * rates.inr, 'INR') : 'No trip screenshots here'} hint="Screenshot reading only" />
        <Tile title="Tokens" main={tokens((t?.input_tokens ?? 0) + (t?.output_tokens ?? 0))} sub={`${tokens(t?.input_tokens ?? 0)} in · ${tokens(t?.output_tokens ?? 0)} out`} />
      </div>

      {/* Cost over time — one series, so no legend; the title names it. */}
      <div className="mb-4 rounded-xl border bg-card px-4 pb-3 pt-3">
        <p className="text-sm font-semibold">Cost by {group} <span className="font-normal text-muted-foreground">(SAR)</span></p>
        {chartData.some((d) => d.calls > 0) ? (
          <ChartContainer config={chartConfig} className="mt-2 aspect-auto h-56 w-full">
            <BarChart data={chartData} margin={{ top: 8, left: 4, right: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} minTickGap={16} />
              <YAxis tickLine={false} axisLine={false} width={52} fontSize={11} tickFormatter={(n: number) => (n >= 1 ? n.toFixed(0) : n.toFixed(2))} />
              <ChartTooltip
                cursor={{ fill: 'var(--muted)' }}
                content={({ active, payload }) => {
                  const p = active ? payload?.[0]?.payload : null;
                  if (!p) return null;
                  return (
                    <div className="rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-md">
                      <p className="text-muted-foreground">{p.label}</p>
                      <p className="font-semibold tabular-nums">{money(p.cost_usd * rates.sar, 'SAR')}</p>
                      <p className="tabular-nums text-muted-foreground">{money(p.cost_usd * rates.inr, 'INR')} · {p.calls} call{p.calls === 1 ? '' : 's'}</p>
                    </div>
                  );
                }}
              />
              <Bar dataKey="sar" fill="var(--color-sar)" radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ChartContainer>
        ) : (
          <div className="flex h-40 flex-col items-center justify-center gap-1 text-sm text-muted-foreground">
            <Sparkles className="h-5 w-5" />
            No AI calls in this period.
          </div>
        )}
      </div>

      {/* Where it went — click a row to filter by it. */}
      <div className="mb-4 grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        <Breakdown title="By feature" rows={s?.by_feature ?? []} rates={rates} name={(r) => label(FEATURE, r.key)} onPick={(r) => reset(setFeature)(r.key)} />
        <Breakdown title="Started by" rows={s?.by_source ?? []} rates={rates} name={(r) => label(SOURCE, r.key)} onPick={(r) => reset(setSource)(r.key)} />
        <Breakdown title="By model" rows={s?.by_model ?? []} rates={rates} name={(r) => r.key} onPick={(r) => reset(setModel)(r.key)} />
        <Breakdown title="By user" rows={s?.by_user ?? []} rates={rates} name={(r) => (r as AiUsageBucket & { name: string }).name} onPick={(r) => reset(setUser)(r.key)} />
        <Breakdown title="By customer" rows={s?.by_customer ?? []} rates={rates} name={(r) => (r as AiUsageBucket & { name: string }).name}
          onPick={(r) => (r.key !== 'none' ? reset(setCustomer)(r.key) : undefined)} empty="No trip screenshots in this period." />
        <Breakdown title="Top trips" rows={s?.by_trip ?? []} rates={rates} empty="No trip screenshots in this period."
          name={(r) => { const x = r as AiUsageBucket & { ref: string | null; customer: string | null }; return <>{x.ref ?? 'Trip'}{x.customer ? <span className="font-normal text-muted-foreground"> · {x.customer}</span> : null}</>; }}
          onPick={(r) => { const x = r as AiUsageBucket & { ref: string | null }; if (x.ref) { setTrip(x.ref); setPage(1); } }} />
      </div>

      {/* Every call */}
      <DataTable
        columns={columns}
        data={callsQ.data?.data ?? []}
        compact
        isLoading={callsQ.isLoading}
        isError={callsQ.isError}
        errorMessage="Couldn't load the AI calls."
        emptyTitle="No AI calls"
        emptyMessage="Nothing matches these filters."
        currentPage={page}
        onPageChange={setPage}
        pageSize={pageSize}
        totalRecords={totalCalls}
        totalPages={Math.max(1, Math.ceil(totalCalls / pageSize))}
        filterElement={
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold">Calls</p>
            <Button variant="outline" size="sm" onClick={() => { void exportCsv(); }} disabled={!totalCalls}>
              <Download className="mr-1.5 h-4 w-4" /> Export CSV
            </Button>
          </div>
        }
      />
    </SettingsPage>
  );
}
