import { Fragment, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Plus, Search, ClipboardList } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { formatInDeploymentTz, useDeploymentTimezone } from '@/lib/datetime';
import { jobOrderService, type JobOrderListParams, type JobOrderStatus } from '@/services/jobOrderService';
import { MarginText, OrderStatusPill, ProgressBar, sar } from './orderUi';

const FILTERS: { value: JobOrderListParams['status'] | 'all'; label: string }[] = [
  { value: 'Open', label: 'Open' },
  { value: 'Draft', label: 'Drafts' },
  { value: 'Completed', label: 'Completed' },
  { value: 'Cancelled', label: 'Cancelled' },
  { value: 'all', label: 'All' },
];

export default function OrderListPage() {
  const navigate = useNavigate();
  const tz = useDeploymentTimezone();
  const [status, setStatus] = useState<JobOrderListParams['status'] | 'all'>('Open');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Set<string>>(new Set());

  const { data, isLoading, isError } = useQuery({
    queryKey: ['job-orders', status, search, page],
    queryFn: () => jobOrderService.list({ ...(status !== 'all' ? { status } : {}), ...(search.trim() ? { search: search.trim() } : {}), page, per_page: 25 }),
    placeholderData: keepPreviousData,
  });
  const orders = data?.data ?? [];
  const summary = data?.summary;
  const total = data?.meta?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / 25));

  const toggle = (id: string) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const counts = summary?.counts;
  const kpis: { label: string; value: string }[] = [
    { label: 'Open orders', value: String(summary?.open ?? 0) },
    { label: 'In progress', value: String(counts?.InProgress ?? 0) },
    { label: 'Value of these orders', value: sar(summary?.money.price) },
    { label: 'Margin on them', value: summary?.money.margin_pct != null ? `${summary.money.margin_pct}%` : '—' },
  ];

  return (
    <DashboardLayout active="/orders" title="Orders">
      <div className="px-4 sm:px-6 pb-8 w-full flex flex-col gap-5 animate-fade-in">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">Orders</h1>
            <p className="text-sm text-slate-500">One customer order, several services. Transport lines run as normal trips.</p>
          </div>
          <Button onClick={() => navigate('/orders/new')} className="gap-1.5">
            <Plus className="h-4 w-4" /> New order
          </Button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {kpis.map((k) => (
            <div key={k.label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
              <div className="text-xs font-semibold text-slate-500">{k.label}</div>
              <div className="text-xl font-extrabold tabular-nums text-slate-900 dark:text-slate-50">{k.value}</div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              id="orders-search"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search order no., customer, their reference, trip no."
              className="pl-9"
            />
          </div>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Order status">
            {FILTERS.map((f) => (
              <button
                key={f.label}
                type="button"
                role="tab"
                aria-selected={status === f.value}
                onClick={() => { setStatus(f.value); setPage(1); }}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors',
                  status === f.value
                    ? 'border-brand bg-brand/10 text-brand'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <th className="px-3 py-2.5 font-bold">Order / service</th>
                <th className="px-3 py-2.5 font-bold">Customer</th>
                <th className="px-3 py-2.5 font-bold">Route</th>
                <th className="px-3 py-2.5 font-bold min-w-[130px]">Progress</th>
                <th className="px-3 py-2.5 font-bold text-right">Price</th>
                <th className="px-3 py-2.5 font-bold text-right">Cost</th>
                <th className="px-3 py-2.5 font-bold text-right">Margin</th>
                <th className="px-3 py-2.5 font-bold">Status</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && (
                <tr><td colSpan={8} className="px-3 py-10 text-center text-slate-500">Loading orders…</td></tr>
              )}
              {isError && (
                <tr><td colSpan={8} className="px-3 py-10 text-center text-rose-600">Couldn't load the orders. Refresh the page to try again.</td></tr>
              )}
              {!isLoading && !isError && orders.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-12 text-center">
                    <ClipboardList className="mx-auto h-8 w-8 text-slate-300" />
                    <p className="mt-2 font-semibold text-slate-700 dark:text-slate-200">No orders here</p>
                    <p className="text-sm text-slate-500">Create one with <span className="font-semibold">New order</span>; confirming it creates the trips.</p>
                  </td>
                </tr>
              )}
              {orders.map((o) => {
                const expanded = open.has(o.id);
                const routes = [...new Set(o.lines.map((l) => l.route).filter(Boolean))];
                return (
                  <Fragment key={o.id}>
                    <tr className={cn('border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50/70 dark:hover:bg-slate-800/40', expanded && 'bg-brand/5')}>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <button type="button" onClick={() => toggle(o.id)} aria-label={expanded ? 'Hide services' : 'Show services'} aria-expanded={expanded} className="rounded p-0.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </button>
                          <Link to={`/orders/${o.ref_id}`} className="font-mono font-bold text-slate-900 dark:text-slate-50 hover:text-brand">{o.ref_id}</Link>
                        </div>
                        <div className="pl-6 text-xs text-slate-500">
                          {o.customer_reference ? `Ref ${o.customer_reference} · ` : ''}{o.lines.length} service{o.lines.length === 1 ? '' : 's'} · {formatInDeploymentTz(o.order_date, tz, 'dd MMM')}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">{o.customer.name}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{routes.length > 1 ? `${routes[0]} +${routes.length - 1}` : routes[0] ?? '—'}</td>
                      <td className="px-3 py-2.5">
                        {o.stored_status === 'Cancelled' ? <span className="text-xs text-slate-400">—</span> : o.stored_status === 'Draft' ? <span className="text-xs text-slate-500">{o.progress.wanted} trips to create</span> : (
                          <div className="flex flex-col gap-1">
                            <span className="text-xs tabular-nums text-slate-600 dark:text-slate-300">{o.progress.done} of {o.progress.wanted} trips done{o.progress.missing ? ` · ${o.progress.missing} not created` : ''}</span>
                            <ProgressBar done={o.progress.done} started={o.progress.started} wanted={o.progress.wanted} />
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{sar(o.money.price)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{sar(o.money.cost)}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap"><MarginText margin={o.money.margin} pct={o.money.margin_pct} /></td>
                      <td className="px-3 py-2.5"><OrderStatusPill status={o.status as JobOrderStatus} /></td>
                    </tr>
                    {expanded && o.lines.map((l) => {
                      const m = o.stored_status === 'Draft' ? l.planned : l.actual;
                      return (
                        <tr key={l.id} className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 text-[13px]">
                          <td className="py-2 pl-10 pr-3">
                            <span className="inline-flex items-center gap-1.5 font-semibold"><span className="h-2 w-2 rounded-sm bg-brand" />Transport</span>
                            <span className="text-slate-500"> · {l.quantity} × {l.vehicle_type || 'truck'}</span>
                          </td>
                          <td className="px-3 py-2 text-slate-500">{l.fulfilment === 'ThirdParty' ? `Partner${l.provider ? `: ${l.provider.name}` : ''}` : 'Own fleet'}</td>
                          <td className="px-3 py-2 whitespace-nowrap">{l.route ?? '—'}</td>
                          <td className="px-3 py-2 text-xs tabular-nums text-slate-600 dark:text-slate-300">{o.stored_status !== 'Confirmed' ? '—' : `${l.progress.done} of ${l.quantity} done`}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{sar(m.price)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{sar(m.cost)}</td>
                          <td className="px-3 py-2 text-right"><MarginText margin={m.margin} pct={m.margin_pct} /></td>
                          <td />
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 text-sm">
            <span className="text-slate-500 tabular-nums">Page {page} of {pages} · {total} orders</span>
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
