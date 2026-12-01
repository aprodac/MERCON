/**
 * Service quotes list (Multi-service round 2, phase 3; module job-orders, Admin + Operator): quotes
 * for jobs with several services, sent to customers as PDFs. KPI cards: waiting for an answer,
 * won this month, win rate, accepted but not an order yet. Tabs by state (a sent quote past its
 * date shows Expired). A row opens the quote.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ClipboardList, FileText, Hourglass, Plus, Search, Trophy, X } from 'lucide-react';
import { quoteLook, type ServiceQuoteState } from '@mercon/shared-types';
import DashboardLayout from '@/components/layout/DashboardLayout';
import KpiCard from '@/components/ui/KpiCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { serviceQuoteService } from '@/services/serviceQuoteService';
import { CueChip, ServiceIcons, sar } from '../orderUi';

type Tab = 'Open' | ServiceQuoteState | 'All';
const TABS: { key: Tab; label: string }[] = [
  { key: 'Open', label: 'Open' }, { key: 'Draft', label: 'Drafts' }, { key: 'Sent', label: 'Sent' }, { key: 'Accepted', label: 'Accepted' },
  { key: 'Expired', label: 'Expired' }, { key: 'Rejected', label: 'Rejected' }, { key: 'All', label: 'All' },
];
const dayText = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

export default function ServiceQuotesPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.key === params.get('tab'))?.key ?? 'Open') as Tab;
  const [search, setSearch] = useState('');
  const { data: all, isLoading, isError } = useQuery({ queryKey: ['service-quotes', 'all', search.trim()], queryFn: () => serviceQuoteService.list(search.trim() ? { search: search.trim() } : {}), placeholderData: keepPreviousData });
  const s = all?.summary;
  const rows = useMemo(() => (all?.data ?? []).filter((q) => tab === 'All' || (tab === 'Open' ? q.state === 'Draft' || q.state === 'Sent' : q.state === tab)), [all, tab]);
  const count = (t: Tab) => (!s ? null : t === 'All' ? all!.data.length : t === 'Open' ? s.counts.Draft + s.counts.Sent : s.counts[t]);
  const setTab = (t: Tab) => { params.set('tab', t); setParams(params, { replace: true }); };

  return (
    <DashboardLayout active="/orders/quotes" title="Quotes">
      <div className="px-4 sm:px-6 pb-8 w-full flex flex-col gap-5 animate-fade-in">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">Quotes</h1>
            <p className="text-sm text-slate-500">Quotes for jobs with transport, equipment and manpower, sent as PDF. Accepted, a quote becomes a job order.</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" asChild className="gap-1.5"><Link to="/orders/rates">Agreed rates</Link></Button>
            <Button className="gap-1.5" onClick={() => navigate('/orders/quotes/new')}><Plus className="h-4 w-4" /> New quote</Button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard title="WAITING FOR AN ANSWER" icon={Hourglass} variant="blue" value={s ? sar(s.waiting_value) : '—'} trend="neutral" trendValue={s ? `${s.counts.Sent} sent · before VAT` : ''} onClick={() => setTab('Sent')} isActive={tab === 'Sent'} />
          <KpiCard title="WON THIS MONTH" icon={Trophy} variant="emerald" value={s ? sar(s.won_this_month.value) : '—'} trend="neutral" trendValue={s ? `${s.won_this_month.count} accepted` : ''} onClick={() => setTab('Accepted')} isActive={tab === 'Accepted'} />
          <KpiCard title="WIN RATE" icon={FileText} variant="purple" value={s?.win_rate != null ? `${s.win_rate}%` : '—'} trend="neutral" trendValue="Accepted of answered" />
          <KpiCard title="TO MAKE INTO ORDERS" icon={ClipboardList} variant={s?.to_order ? 'amber' : 'slate'} value={s?.to_order ?? '—'} trend="neutral" trendValue={s?.to_order ? 'Accepted, no order yet' : 'Nothing waiting'} onClick={() => setTab('Accepted')} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden" role="tablist" aria-label="Quote state">
            {TABS.map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
                className={cn('px-3 py-2 text-xs font-semibold', tab === t.key ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800')}>
                {t.label}{count(t.key) ? <span className="ml-1.5 opacity-70 tabular-nums">{count(t.key)}</span> : null}
              </button>
            ))}
          </div>
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search quote no., customer, subject or service" className="pl-9" aria-label="Search quotes" />
          </div>
          {search && <Button variant="ghost" size="sm" className="gap-1" onClick={() => setSearch('')}><X className="h-3.5 w-3.5" /> Clear</Button>}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <th className="px-3 py-2.5 font-bold">Quote</th><th className="px-3 py-2.5 font-bold">Customer</th><th className="px-3 py-2.5 font-bold">Services</th>
                <th className="px-3 py-2.5 font-bold">Valid until</th><th className="px-3 py-2.5 font-bold text-right">Total</th><th className="px-3 py-2.5 font-bold">State</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? <tr><td colSpan={6} className="px-3 py-10 text-center text-slate-500">Loading quotes…</td></tr>
                : isError ? <tr><td colSpan={6} className="px-3 py-10 text-center text-rose-600">Could not load the quotes.</td></tr>
                  : !rows.length ? (
                    <tr><td colSpan={6} className="px-3 py-12 text-center">
                      <div className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-slate-100 dark:bg-slate-800"><FileText className="h-6 w-6 text-slate-500" /></div>
                      <p className="mt-3 font-semibold text-slate-800 dark:text-slate-100">{all?.data.length ? 'No quote here' : 'No quotes yet'}</p>
                      <p className="mt-1 text-xs text-slate-500">{all?.data.length ? 'Try another tab.' : 'Quote a job with transport, cranes and crews in one PDF; accepted, it becomes the order.'}</p>
                      {!all?.data.length && <Button className="mt-3 gap-1.5" size="sm" onClick={() => navigate('/orders/quotes/new')}><Plus className="h-4 w-4" /> New quote</Button>}
                    </td></tr>
                  ) : rows.map((q) => (
                    <tr key={q.id} className="border-b border-slate-100 dark:border-slate-800 last:border-0 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer" onClick={() => navigate(`/orders/quotes/${q.id}`)}>
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-slate-900 dark:text-slate-100 tabular-nums">{q.ref_id}</div>
                        <div className="text-xs text-slate-500 truncate max-w-[260px]">{q.subject || dayText(q.quote_date)}</div>
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-700 dark:text-slate-200">{q.customer.name}</td>
                      <td className="px-3 py-2.5"><span className="inline-flex items-center gap-2"><ServiceIcons services={q.services} /><span className="text-xs text-slate-500">{q.lines.length} line{q.lines.length === 1 ? '' : 's'}</span></span></td>
                      <td className={cn('px-3 py-2.5 whitespace-nowrap text-xs', q.state === 'Expired' ? 'font-semibold text-amber-700 dark:text-amber-300' : 'text-slate-600 dark:text-slate-300')}>{dayText(q.valid_until)}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="font-bold tabular-nums text-slate-900 dark:text-slate-100">{sar(q.total_amount)}</div>
                        {q.margin_pct != null && <div className={cn('text-[11px] tabular-nums', q.margin_pct < 0 ? 'text-rose-600' : 'text-emerald-700 dark:text-emerald-400')}>{q.margin_pct}% margin</div>}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="inline-flex flex-wrap items-center gap-1">
                          <CueChip look={quoteLook(q.state, !!q.order)} />
                          {q.order && <Link to={`/orders/${q.order.id}`} onClick={(e) => e.stopPropagation()} className="text-xs font-semibold text-slate-600 hover:underline">{q.order.ref_id}</Link>}
                        </span>
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      </div>
    </DashboardLayout>
  );
}
