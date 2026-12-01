import { Fragment, useMemo, useState } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, ChevronDown, ChevronRight, ClipboardList, Download, Plus, Search, X } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';
import { cn } from '@/lib/utils';
import { formatInDeploymentTz, useDeploymentTimezone } from '@/lib/datetime';
import { downloadCSVTable } from '@/utils/exportUtils';
import { customerService } from '@/services/customerService';
import { useModuleEnabled } from '@/components/auth/RequireModule';
import {
  JOB_ORDER_STATUS_LABEL,
  jobOrderService,
  unitsText,
  type JobOrder,
  type JobOrderListParams,
  type JobOrderService,
  type JobOrderStatus,
} from '@/services/jobOrderService';
import { AttentionChips, MarginText, OrderStatusPill, ProgressBar, ServiceBadge, ServiceIcons, SERVICE_META, sar } from './orderUi';

type Tab = NonNullable<JobOrderListParams['status']> | 'all';
const TABS: { value: Tab; label: string }[] = [
  { value: 'Open', label: 'Open' },
  { value: 'Attention', label: 'Needs attention' },
  { value: 'Draft', label: 'Drafts' },
  { value: 'Completed', label: 'Completed' },
  { value: 'Cancelled', label: 'Cancelled' },
  { value: 'all', label: 'All' },
];

const PER_PAGE = 25;

/** What a line is, in a few words. */
function lineWhat(l: JobOrder['lines'][number]) {
  if (l.service === 'Transport') return `${l.quantity} × ${l.vehicle_type || 'truck'}`;
  return `${l.quantity} × ${l.resource_type ?? l.service} · ${unitsText(l.rate_unit, l.planned_units)}`;
}

function monthRange(month: string): { from?: string; to?: string } {
  if (!/^\d{4}-\d{2}$/.test(month)) return {};
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

export default function OrderListPage() {
  const navigate = useNavigate();
  const tz = useDeploymentTimezone();
  // ?tab=Attention (from the home page's Orders strip) opens on that tab.
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => {
    const t = searchParams.get('tab');
    return TABS.find((x) => x.value === t)?.value ?? 'Open';
  });
  const [search, setSearch] = useState('');
  const [service, setService] = useState<JobOrderService | ''>('');
  const [customerId, setCustomerId] = useState('');
  const [month, setMonth] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const invoicesOn = useModuleEnabled('invoices');

  const params: JobOrderListParams = {
    ...(tab !== 'all' ? { status: tab } : {}),
    ...(service ? { service } : {}),
    ...(customerId ? { customer_id: customerId } : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
    ...monthRange(month),
  };
  const { data, isLoading, isError, isFetching } = useQuery({
    queryKey: ['job-orders', params, page],
    queryFn: () => jobOrderService.list({ ...params, page, per_page: PER_PAGE }),
    placeholderData: keepPreviousData,
  });
  // The attention count on the tab comes from the open orders, whatever tab is showing
  const { data: openData } = useQuery({
    queryKey: ['job-orders', 'open-summary'],
    queryFn: () => jobOrderService.list({ status: 'Open', per_page: 1 }),
    staleTime: 30_000,
  });
  const { data: customers } = useQuery({ queryKey: ['customers', 'order-picker'], queryFn: () => customerService.getAll({ per_page: 500 } as any), staleTime: 60_000 });
  const customerOptions: ComboboxOption[] = useMemo(() => (customers?.data ?? []).map((c) => ({ value: c.id, label: c.name })), [customers]);

  const orders = data?.data ?? [];
  const summary = data?.summary;
  const total = data?.meta?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const filtered = !!(service || customerId || month || search.trim());

  const toggle = (id: string) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const reset = () => { setService(''); setCustomerId(''); setMonth(''); setSearch(''); setPage(1); };

  const exportCsv = async () => {
    try {
      const all = await jobOrderService.list({ ...params, per_page: 500 });
      const rows = (all.data ?? []).flatMap((o) => o.lines.map((l) => [
        o.ref_id, formatInDeploymentTz(o.order_date, tz, 'yyyy-MM-dd'), o.customer.name, o.customer_reference ?? '', o.division ?? '', o.requested_by ?? '',
        JOB_ORDER_STATUS_LABEL[o.status], l.line_no, l.service, lineWhat(l), l.route ?? '', l.fulfilment === 'ThirdParty' ? `Partner ${l.provider?.name ?? ''}`.trim() : 'Own',
        `${l.progress.done}/${l.progress.wanted}`,
        (o.stored_status === 'Draft' ? l.planned : l.actual).price, (o.stored_status === 'Draft' ? l.planned : l.actual).cost, (o.stored_status === 'Draft' ? l.planned : l.actual).margin,
      ]));
      if (!rows.length) { toast.info('Nothing to export with these filters.'); return; }
      downloadCSVTable(
        ['Order', 'Order date', 'Customer', 'Their reference', 'Division', 'Requested by', 'Status', 'Line', 'Service', 'What', 'Where', 'Supplied by', 'Done', 'Price (SAR)', 'Cost (SAR)', 'Margin (SAR)'],
        rows,
        `orders_${formatInDeploymentTz(new Date(), tz, 'yyyy-MM-dd')}.csv`,
      );
    } catch {
      toast.error('Could not export the orders.');
    }
  };

  const kpis = [
    { label: 'Open orders', value: String(openData?.summary.open ?? '—'), sub: 'Confirmed or in progress' },
    { label: 'Need attention', value: String(openData?.summary.attention ?? '—'), sub: 'No driver, late, double-booked or to sign', warn: (openData?.summary.attention ?? 0) > 0 },
    { label: filtered || tab !== 'all' ? 'Value shown' : 'Value', value: sar(summary?.money.price), sub: `${total} order${total === 1 ? '' : 's'}` },
    { label: 'Margin shown', value: summary?.money.margin_pct != null ? `${summary.money.margin_pct}%` : '—', sub: summary ? sar(summary.money.margin) : '' },
  ];

  return (
    <DashboardLayout active="/orders" title="Orders">
      <div className="px-4 sm:px-6 pb-8 w-full flex flex-col gap-5 animate-fade-in">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50">Orders</h1>
            <p className="text-sm text-slate-500">One customer order, several services: trucks, equipment and people.</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="gap-1.5" onClick={exportCsv}><Download className="h-4 w-4" /> Export</Button>
            <Button onClick={() => navigate('/orders/new')} className="gap-1.5"><Plus className="h-4 w-4" /> New order</Button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {kpis.map((k) => (
            <div key={k.label} className={cn('rounded-xl border bg-white dark:bg-slate-900 px-4 py-3', k.warn ? 'border-amber-300 dark:border-amber-800' : 'border-slate-200 dark:border-slate-800')}>
              <div className={cn('text-xs font-semibold', k.warn ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500')}>{k.label}</div>
              <div className="text-xl font-extrabold tabular-nums text-slate-900 dark:text-slate-50">{k.value}</div>
              <div className="text-[11px] text-slate-500 tabular-nums">{k.sub}</div>
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Order status">
            {TABS.map((t) => (
              <button key={t.value} type="button" role="tab" aria-selected={tab === t.value} onClick={() => { setTab(t.value); setPage(1); }}
                className={cn('inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors',
                  tab === t.value ? 'border-brand bg-brand/10 text-brand' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800')}>
                {t.value === 'Attention' && <AlertTriangle className="h-3.5 w-3.5" />}
                {t.label}
                {t.value === 'Attention' && (openData?.summary.attention ?? 0) > 0 && (
                  <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white tabular-nums">{openData?.summary.attention}</span>
                )}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input id="orders-search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search order no., customer, reference, equipment, site, trip no." className="pl-9" />
            </div>
            <div className="w-[200px]">
              <Combobox id="orders-customer" options={[{ value: '', label: 'All customers' }, ...customerOptions]} value={customerId} onChange={(v) => { setCustomerId(v); setPage(1); }} placeholder="All customers" />
            </div>
            <Input id="orders-month" type="month" aria-label="Order month" value={month} onChange={(e) => { setMonth(e.target.value); setPage(1); }} className="w-[160px]" />
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden" role="group" aria-label="Service">
              {(['', 'Transport', 'Equipment', 'Manpower'] as const).map((s) => {
                const M = s ? SERVICE_META[s] : null;
                return (
                  <button key={s || 'all'} type="button" aria-pressed={service === s} onClick={() => { setService(s); setPage(1); }}
                    className={cn('inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold', service === s ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800')}>
                    {M && <M.Icon className="h-3.5 w-3.5" aria-hidden />}{s || 'All services'}
                  </button>
                );
              })}
            </div>
            {filtered && <Button variant="ghost" size="sm" className="gap-1" onClick={reset}><X className="h-3.5 w-3.5" /> Clear</Button>}
          </div>
        </div>

        <div className={cn('rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto transition-opacity', isFetching && !isLoading && 'opacity-70')}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <th className="px-3 py-2.5 font-bold">Order</th>
                <th className="px-3 py-2.5 font-bold">Customer</th>
                <th className="px-3 py-2.5 font-bold">Services</th>
                <th className="px-3 py-2.5 font-bold min-w-[140px]">Progress</th>
                <th className="px-3 py-2.5 font-bold">Needed by</th>
                <th className="px-3 py-2.5 font-bold text-right">Price</th>
                <th className="px-3 py-2.5 font-bold text-right">Margin</th>
                <th className="px-3 py-2.5 font-bold">Status</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && Array.from({ length: 4 }).map((_, i) => (
                <tr key={i} className="border-b border-slate-100 dark:border-slate-800"><td colSpan={8} className="px-3 py-3"><div className="h-6 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" /></td></tr>
              ))}
              {isError && (
                <tr><td colSpan={8} className="px-3 py-10 text-center text-rose-600">Couldn't load the orders. Refresh the page to try again.</td></tr>
              )}
              {!isLoading && !isError && orders.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-12 text-center">
                    <ClipboardList className="mx-auto h-8 w-8 text-slate-300" />
                    <p className="mt-2 font-semibold text-slate-700 dark:text-slate-200">{tab === 'Attention' ? 'Nothing needs attention' : 'No orders here'}</p>
                    <p className="text-sm text-slate-500">
                      {filtered ? <>Try <button type="button" className="font-semibold text-brand hover:underline" onClick={reset}>clearing the filters</button>.</> : <>Create one with <span className="font-semibold">New order</span>; confirming it sends the work out.</>}
                    </p>
                  </td>
                </tr>
              )}
              {orders.map((o) => {
                const expanded = open.has(o.id);
                const late = o.needed_by && o.attention.overdue;
                return (
                  <Fragment key={o.id}>
                    <tr className={cn('border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 cursor-pointer', expanded && 'bg-brand/5')}
                      onClick={() => navigate(`/orders/${o.ref_id}`)}>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <button type="button" onClick={(e) => { e.stopPropagation(); toggle(o.id); }} aria-label={expanded ? 'Hide services' : 'Show services'} aria-expanded={expanded}
                            className="rounded p-0.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
                            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </button>
                          <Link to={`/orders/${o.ref_id}`} onClick={(e) => e.stopPropagation()} className="font-mono font-bold text-slate-900 dark:text-slate-50 hover:text-brand">{o.ref_id}</Link>
                        </div>
                        <div className="pl-6 text-xs text-slate-500">
                          {formatInDeploymentTz(o.order_date, tz, 'dd MMM')}{o.customer_reference ? ` · ${o.customer_reference}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium">{o.customer.name}</div>
                        {o.division && <div className="text-xs text-slate-500">{o.division}</div>}
                      </td>
                      <td className="px-3 py-2.5"><ServiceIcons services={o.services} /></td>
                      <td className="px-3 py-2.5">
                        {o.stored_status === 'Cancelled' ? <span className="text-xs text-slate-400">—</span>
                          : o.stored_status === 'Draft' ? <span className="text-xs text-slate-500">{o.progress.wanted} to send out</span> : (
                            <div className="flex flex-col gap-1">
                              <span className="text-xs tabular-nums text-slate-600 dark:text-slate-300">{o.progress.done} of {o.progress.wanted} done</span>
                              <ProgressBar done={o.progress.done} started={o.progress.started} wanted={o.progress.wanted} />
                              <AttentionChips attention={{ ...o.attention, overdue: false }} />
                              {invoicesOn && o.billing.to_bill_count > 0 && (
                                <span className="inline-flex w-fit items-center rounded-full bg-brand/10 px-2.5 py-0.5 text-[11px] font-bold text-brand tabular-nums">{sar(o.billing.to_bill_amount)} to bill</span>
                              )}
                            </div>
                          )}
                      </td>
                      <td className={cn('px-3 py-2.5 whitespace-nowrap tabular-nums', late ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-slate-600 dark:text-slate-300')}>
                        {o.needed_by ? formatInDeploymentTz(o.needed_by, tz, 'dd MMM') : '—'}{late ? ' · late' : ''}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{sar(o.money.price)}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap"><MarginText margin={o.money.margin} pct={o.money.margin_pct} /></td>
                      <td className="px-3 py-2.5"><OrderStatusPill status={o.status as JobOrderStatus} /></td>
                    </tr>
                    {expanded && o.lines.map((l) => {
                      const m = o.stored_status === 'Draft' ? l.planned : l.actual;
                      return (
                        <tr key={l.id} className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 text-[13px]">
                          <td className="py-2 pl-10 pr-3" colSpan={2}>
                            <div className="flex items-center gap-2"><ServiceBadge service={l.service} compact /><span>{lineWhat(l)}</span></div>
                          </td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                            {l.route ?? '—'}<span className="text-slate-400"> · {l.fulfilment === 'ThirdParty' ? `Partner${l.provider ? `: ${l.provider.name}` : ''}` : 'Own'}</span>
                          </td>
                          <td className="px-3 py-2 text-xs tabular-nums text-slate-600 dark:text-slate-300">{o.stored_status !== 'Confirmed' ? '—' : `${l.progress.done} of ${l.progress.wanted} done`}</td>
                          <td />
                          <td className="px-3 py-2 text-right tabular-nums">{sar(m.price)}</td>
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
