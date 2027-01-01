/**
 * Reports — every report in one place, grouped by what it answers. Cards for the delay reports
 * show yesterday's / this week's number so you can see from here whether one needs a look.
 * Finance statements stay under Finance; this page links to them.
 */
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight, BarChart3, CalendarClock, FileSpreadsheet, Gauge, ListChecks, Percent, ReceiptText,
  SlidersHorizontal, TimerReset, Truck, Users, type LucideIcon,
} from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { reportsService } from '@/services/reportsService';
import { useDeploymentTimezone } from '@/lib/datetime';
import { resolvePeriod } from './delayReportFormat';
import { isMercon } from '@/lib/company';

interface ReportCard {
  title: string;
  text: string;
  path: string;
  icon: LucideIcon;
  tone: string;
  stat?: { label: string; tone: string } | null;
  tag?: string;
}

const TONES = {
  bad: 'bg-danger-bg text-danger',
  warn: 'bg-warning-bg text-warning',
  ok: 'bg-success-bg text-success',
  info: 'bg-info-bg text-info',
  none: 'bg-black/[0.04] text-subtle',
};

function Card({ r, onOpen }: { r: ReportCard; onOpen: () => void }) {
  const Icon = r.icon;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group text-left bg-white dark:bg-card rounded-2xl border border-black/[0.06] shadow-sm p-5 flex flex-col gap-3 min-w-0 hover:border-brand/40 hover:shadow-md transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
    >
      <div className="flex items-start justify-between gap-3">
        <span className={`inline-flex size-9 items-center justify-center rounded-xl ${r.tone}`}><Icon size={17} /></span>
        {r.stat ? (
          <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold tabular-nums ${r.stat.tone}`}>{r.stat.label}</span>
        ) : r.tag ? (
          <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${TONES.info}`}>{r.tag}</span>
        ) : null}
      </div>
      <div className="min-w-0">
        <p className="text-sm font-bold text-ink">{r.title}</p>
        <p className="mt-1 text-xs text-subtle leading-relaxed">{r.text}</p>
      </div>
      <span className="mt-auto inline-flex items-center gap-1 text-xs font-bold text-brand">
        Open <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
      </span>
    </button>
  );
}

function Group({ title, sub, cards }: { title: string; sub: string; cards: ReportCard[] }) {
  const navigate = useNavigate();
  return (
    <section className="space-y-3">
      <div>
        <p className="text-[10px] uppercase tracking-wider text-faint font-bold">{title}</p>
        <p className="text-xs text-subtle">{sub}</p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {cards.map((c) => <Card key={c.path} r={c} onOpen={() => navigate(c.path)} />)}
      </div>
    </section>
  );
}

export default function ReportsHubPage() {
  const tz = useDeploymentTimezone();
  const yesterday = resolvePeriod('yesterday', tz);
  const week = resolvePeriod('week', tz);

  const y = useQuery({
    queryKey: ['transit-delays', 'hub', yesterday],
    queryFn: () => reportsService.getTransitDelays({ startDate: yesterday.start, endDate: yesterday.end }),
    staleTime: 5 * 60_000,
  });
  const w = useQuery({
    queryKey: ['transit-delays', 'hub', week],
    queryFn: () => reportsService.getTransitDelays({ startDate: week.start, endDate: week.end }),
    staleTime: 5 * 60_000,
  });

  const lateYesterday = y.data?.summary;
  const weekPct = w.data?.summary.pct_late;
  const noReason = w.data?.rows.filter((r) => r.status === 'late' && !r.reason).length;

  const delays: ReportCard[] = [
    {
      title: 'Daily delay report',
      text: 'Which truck was late, by how much, and for which customer. Like the JDL report, filter by driver, truck or route and export to Excel.',
      path: '/reports/daily-delays?period=yesterday',
      icon: TimerReset,
      tone: TONES.bad,
      stat: lateYesterday ? { label: `${lateYesterday.late} late yesterday`, tone: lateYesterday.late ? TONES.bad : TONES.ok } : null,
    },
    {
      title: 'Drivers who are often late',
      text: 'The same trips rolled up per driver, the most late first. Click a driver to see their trips.',
      path: '/reports/daily-delays?period=month&view=driver',
      icon: Users,
      tone: TONES.warn,
      stat: weekPct != null ? { label: `${Math.round(100 - weekPct)}% on time this week`, tone: weekPct <= 10 ? TONES.ok : weekPct <= 30 ? TONES.warn : TONES.bad } : null,
    },
    {
      title: 'Stop delays and reasons',
      text: 'Every late stop, why it was late, and the on-time grid per route, driver, company or truck.',
      path: '/reports/stop-delays',
      icon: ListChecks,
      tone: TONES.info,
      stat: noReason ? { label: `${noReason} need a reason`, tone: TONES.warn } : null,
    },
  ];

  const overall: ReportCard[] = [
    { title: 'Overall trip sheet', text: 'Every company on one sheet: trips, billing, trip charges and balance. For one day or a month.', path: '/reports/overall-trip-sheet?period=today', icon: FileSpreadsheet, tone: TONES.ok, tag: 'All companies' },
  ];

  const sheets: ReportCard[] = [
    { title: 'Daily trip sheet', text: `One customer's trips for one day, in their own Excel layout (or ${isMercon() ? "Mercon's" : 'the standard one'}).`, path: '/reports/customer-sheets?period=day', icon: CalendarClock, tone: TONES.info, tag: 'Customer layout' },
    { title: 'Monthly trip sheet', text: 'The month you send the customer, the same layout as on the customer page.', path: '/reports/customer-sheets?period=last_month', icon: FileSpreadsheet, tone: TONES.info, tag: 'Customer layout' },
    { title: 'Statement of account', text: 'Invoices, payments and the running balance for one customer.', path: '/reports/customer-sheets?period=this_month', icon: ReceiptText, tone: TONES.info, tag: 'Customer layout' },
  ];

  const more: ReportCard[] = [
    { title: 'Trip profitability', text: 'What each trip, customer and route earned after driver pay and costs.', path: '/finance/trip-profitability', icon: Percent, tone: TONES.ok },
    { title: 'Truck P&L', text: 'Income and costs per truck.', path: '/vehicles/financials', icon: Truck, tone: TONES.ok },
    { title: 'Quick report', text: 'Pick fields and filters, see the table, download it.', path: '/reports/custom', icon: Gauge, tone: TONES.none },
    { title: 'Report builder', text: 'Saved and scheduled reports, and the advanced builder.', path: '/report-builder', icon: SlidersHorizontal, tone: TONES.none },
    { title: 'Profit & loss', text: 'Income statement for any period.', path: '/finance/profit-and-loss', icon: BarChart3, tone: TONES.ok },
  ];

  return (
    <DashboardLayout active="Reports" title="Reports" pageTitle="Reports" pageSub="Every report in one place. Each one exports to Excel.">
      <div className="px-6 pb-10 space-y-8">
        <Group title="Delays and on time" sub="From the times drivers and operators save on each trip." cards={delays} />
        <Group title={isMercon() ? "Mercon's own sheet" : 'Our own sheet'} sub="For the office. It shows trip charges, so don't send it to a customer." cards={overall} />
        <Group title="Customer sheets" sub="Filled into the customer's own Excel layout, uploaded on the customer page." cards={sheets} />
        <Group title="Money and custom" sub="Profit, truck P&L and reports you build yourself." cards={more} />
      </div>
    </DashboardLayout>
  );
}
