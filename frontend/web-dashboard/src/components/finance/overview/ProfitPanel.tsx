import { Bar, CartesianGrid, Cell, ComposedChart, ReferenceLine, XAxis, YAxis } from 'recharts';
import { ArrowDown, ArrowUp, CircleAlert, Equal } from 'lucide-react';
import { profitSplit, type ProfitOverview } from '@mercon/shared-types';

import { ChartContainer, ChartTooltip } from '@/components/ui/chart';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { change, compact, monthName, rangeText, whole } from '@/lib/finance/overview';
import { cur } from '@/lib/currency';
import { cn } from '@/lib/utils';

const PART_FILL: Record<string, string> = { expenses: 'bg-chip-orange-dot', other: 'bg-chip-warning-dot', driver_pay: 'bg-chip-info-dot', hired: 'bg-chip-violet-dot' };

const ENTERED: Record<ProfitOverview['entered'][number]['key'], string> = {
  price: 'trip prices', driver_pay: 'driver trip pay', fuel: 'fuel', salary: 'driver salaries', truck_costs: 'truck insurance and value',
};

function MonthTip({ active, payload }: { active?: boolean; payload?: { payload: { label: string; revenue: number; kept: number } }[] }) {
  const m = active ? payload?.[0]?.payload : null;
  if (!m) return null;
  return (
    <div className="space-y-1 rounded-lg border bg-background px-3 py-2 text-xs shadow-lg">
      <p className="font-semibold text-foreground">{m.label}</p>
      <p className="flex justify-between gap-6 text-muted-foreground">Billed <span className="fin-num font-medium text-foreground">{whole(m.revenue)}</span></p>
      <p className="flex justify-between gap-6 text-muted-foreground">Costs <span className="fin-num font-medium text-foreground">{whole(m.revenue - m.kept)}</span></p>
      <p className="flex justify-between gap-6 text-muted-foreground">{m.kept < 0 ? 'Lost' : 'Kept'} <span className={cn('fin-num font-semibold', TONE_CLASSES[m.kept < 0 ? 'negative' : 'positive'].fg)}>{whole(m.kept)}</span></p>
    </div>
  );
}

/** Are we making money: what is kept after every cost, against the period before, and six months of it. */
export function ProfitPanel({ d, books }: { d: ProfitOverview; books: number | null }) {
  const s = d.summary;
  const sp = profitSplit(s);
  const kept = s.after_all_costs;
  const delta = sp.noCosts ? null : change(kept, d.previous?.after_all_costs ?? null);
  const gaps = d.entered.filter((e) => e.done < e.total);
  const data = d.months.map((m) => ({ label: monthName(m.month), revenue: m.revenue, kept: m.after_all_costs }));
  const DeltaIcon = !delta || delta.flat ? Equal : delta.up ? ArrowUp : ArrowDown;
  const deltaTone = TONE_CLASSES[!delta || delta.flat ? 'neutral' : delta.up ? 'positive' : 'negative'];

  return (
    <>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <p className={cn('text-4xl font-bold leading-none tracking-tight', sp.noCosts || !s.trips ? 'text-foreground' : TONE_CLASSES[kept < 0 ? 'negative' : 'positive'].fg)}>
          <span className="mr-1.5 text-base font-medium text-muted-foreground">{cur()}</span><span className="fin-num">{whole(sp.noCosts ? s.revenue : kept)}</span>
        </p>
        {delta && (
          <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold', deltaTone.bg, deltaTone.border, deltaTone.fg)}>
            <DeltaIcon className="size-3.5" strokeWidth={2.75} />{delta.text}<span className="font-normal">against {rangeText(d.compared_with)}</span>
          </span>
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {!s.trips ? 'No finished trips in this period.' : sp.noCosts ? 'Billed. No costs are entered yet, so profit cannot be shown.' : (
          <>{kept < 0 ? 'Lost' : 'Kept'} after every cost. Billed <span className="font-semibold text-foreground">{whole(s.revenue)}</span>, spent <span className="font-semibold text-foreground">{whole(sp.spent)}</span> on {s.trips} finished trip{s.trips === 1 ? '' : 's'}.</>
        )}
      </p>

      {!sp.noCosts && s.revenue > 0 && (
        <div className="mt-4">
          <p className="text-sm text-foreground">
            {sp.keptPct !== null && sp.keptPct >= 0 ? <>Of every {cur()} 100 you bill, you keep <span className={cn('font-bold', TONE_CLASSES.positive.fg)}>{cur()} {sp.keptPct}</span></> : 'You spent more than you billed'}
          </p>
          <div className="mt-2 flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
            {kept > 0 && <span className="bg-chip-positive-dot" style={{ width: `${(kept / s.revenue) * 100}%` }} />}
            {sp.parts.map((p) => <span key={p.key} className={PART_FILL[p.key]} style={{ width: `${(p.value / Math.max(s.revenue, sp.spent)) * 100}%` }} />)}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            {kept > 0 && <Legend fill="bg-chip-positive-dot" label="Kept" value={kept} />}
            {sp.parts.map((p) => <Legend key={p.key} fill={PART_FILL[p.key]} label={p.label} value={p.value} />)}
          </div>
        </div>
      )}

      {data.some((m) => m.revenue || m.kept) ? <>
      <div className="mt-5 flex items-center gap-4 text-[11px] text-muted-foreground">
        <span className="text-xs font-medium text-foreground">Last 6 months</span>
        <span className="flex-1" />
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-foreground/15" />Billed</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-chip-positive-dot" />Kept</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-chip-negative-dot" />Lost</span>
      </div>
      <ChartContainer config={{ revenue: { label: 'Billed' }, kept: { label: 'Kept' } }} className="mt-2 aspect-auto h-52 w-full">
        <ComposedChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
          {/* A second, hidden axis puts the kept bar inside the billed one instead of beside it */}
          <XAxis xAxisId="kept" dataKey="label" hide />
          <YAxis tickFormatter={compact} tickLine={false} axisLine={false} width={40} fontSize={11} />
          <ReferenceLine y={0} stroke="var(--muted-foreground)" strokeOpacity={0.5} />
          <ChartTooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<MonthTip />} />
          <Bar dataKey="revenue" fill="var(--foreground)" fillOpacity={0.12} radius={[5, 5, 0, 0]} maxBarSize={44} isAnimationActive={false} />
          <Bar xAxisId="kept" dataKey="kept" radius={[5, 5, 0, 0]} maxBarSize={44} isAnimationActive={false}>
            {data.map((m) => <Cell key={m.label} fill={m.kept < 0 ? 'var(--chip-negative-dot)' : 'var(--chip-positive-dot)'} />)}
          </Bar>
        </ComposedChart>
      </ChartContainer>
      </> : <p className="flex flex-1 items-center justify-center py-14 text-xs text-muted-foreground">No finished trips in the last 6 months.</p>}

      <div className="mt-auto space-y-1 border-t pt-3 text-[11px] text-muted-foreground">
        {gaps.length > 0 && s.trips > 0 && (
          <p className="flex items-start gap-1.5"><CircleAlert className={cn('mt-px size-3.5 shrink-0', TONE_CLASSES.warning.fg)} />Not fully entered: {gaps.map((g) => ENTERED[g.key]).join(', ')}. The real profit may differ.</p>
        )}
        <p>
          Counts finished trips, billed or not.
          {books !== null && <> The books (profit and loss) show {cur()} <span className="fin-num font-medium text-foreground">{whole(books)}</span> for the same days, from posted entries only.</>}
        </p>
      </div>
    </>
  );
}

function Legend({ fill, label, value }: { fill: string; label: string; value: number }) {
  return <span className="inline-flex items-center gap-1.5"><span className={cn('size-2 rounded-full', fill)} />{label} <span className="fin-num font-medium text-foreground">{whole(value)}</span></span>;
}
