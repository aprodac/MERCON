import { Fragment, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Pencil, CheckCircle2, XCircle, RefreshCw } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatInDeploymentTz, useDeploymentTimezone } from '@/lib/datetime';
import { jobOrderService, type JobOrder, type JobOrderLine, type JobOrderStatus } from '@/services/jobOrderService';
import { MarginText, OrderStatusPill, ProgressBar, TripStatusPill, apiError, sar } from './orderUi';

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col min-w-0">
      <span className="text-[11px] font-semibold text-slate-500">{label}</span>
      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{children || '—'}</span>
    </div>
  );
}

/** Changes how many trips a line asks for (confirmed orders create or cancel trips at once). */
function QuantityEditor({ order, line, onDone }: { order: JobOrder; line: JobOrderLine; onDone: (o: JobOrder, msg: string) => void }) {
  const [value, setValue] = useState(String(line.quantity));
  const [editing, setEditing] = useState(false);
  const save = useMutation({
    mutationFn: () => jobOrderService.setLineQuantity(order.id, line.id, Number(value)),
    onSuccess: (res) => {
      setEditing(false);
      const created = res.trips?.created.length ?? 0;
      const failed = res.trips?.failed ?? [];
      onDone(res.data, failed.length ? `Trips changed; ${failed[0].message}` : created ? `${created} trip${created === 1 ? '' : 's'} added.` : 'Trips updated.');
    },
    onError: (err) => toast.error(apiError(err, 'Could not change the trips')),
  });
  if (order.stored_status === 'Cancelled') return null;
  if (!editing) {
    return <button type="button" onClick={() => setEditing(true)} className="text-xs font-semibold text-brand hover:underline">Change trips</button>;
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <Input id={`qty-${line.id}`} aria-label="Number of trips" type="number" min={1} max={50} value={value} onChange={(e) => setValue(e.target.value)} className="h-8 w-16" />
      <Button size="sm" className="h-8" disabled={save.isPending || !(Number(value) >= 1)} onClick={() => save.mutate()}>Save</Button>
      <Button size="sm" variant="ghost" className="h-8" onClick={() => { setEditing(false); setValue(String(line.quantity)); }}>Back</Button>
    </span>
  );
}

export default function OrderDetailsPage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const tz = useDeploymentTimezone();
  const queryClient = useQueryClient();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const { data: order, isLoading, isError } = useQuery({
    queryKey: ['job-order', id],
    queryFn: () => jobOrderService.get(id),
  });

  const refresh = (o: JobOrder, msg?: string) => {
    queryClient.setQueryData(['job-order', id], o);
    queryClient.invalidateQueries({ queryKey: ['job-orders'] });
    queryClient.invalidateQueries({ queryKey: ['trips'] });
    if (msg) toast.success(msg);
  };

  const confirm = useMutation({
    mutationFn: () => jobOrderService.confirm(order!.id),
    onSuccess: (res) => {
      const created = res.trips?.created.length ?? 0;
      const failed = res.trips?.failed ?? [];
      queryClient.setQueryData(['job-order', id], res.data);
      queryClient.invalidateQueries({ queryKey: ['job-orders'] });
      queryClient.invalidateQueries({ queryKey: ['trips'] });
      if (failed.length) toast.warning(`${created} trip${created === 1 ? '' : 's'} created. Service ${failed[0].line_no}, trip ${failed[0].trip_number}: ${failed[0].message}`);
      else toast.success(created ? `${created} trip${created === 1 ? '' : 's'} created.` : 'All trips already exist.');
    },
    onError: (err) => toast.error(apiError(err, 'Could not confirm the order')),
  });

  const cancel = useMutation({
    mutationFn: () => jobOrderService.cancel(order!.id, cancelReason.trim()),
    onSuccess: (o) => { setCancelOpen(false); refresh(o, `${o.ref_id} cancelled.`); },
    onError: (err) => toast.error(apiError(err, 'Could not cancel the order')),
  });

  const dt = (v: string | null | undefined, f = 'dd MMM HH:mm') => (v ? formatInDeploymentTz(v, tz, f) : '—');

  if (isLoading) {
    return <DashboardLayout active="/orders" title="Order"><div className="px-6 py-16 text-center text-slate-500">Loading the order…</div></DashboardLayout>;
  }
  if (isError || !order) {
    return (
      <DashboardLayout active="/orders" title="Order">
        <div className="px-6 py-16 text-center">
          <p className="font-semibold text-slate-800 dark:text-slate-100">Order not found</p>
          <Link to="/orders" className="text-sm font-semibold text-brand hover:underline">Back to orders</Link>
        </div>
      </DashboardLayout>
    );
  }

  const isDraft = order.stored_status === 'Draft';
  const isCancelled = order.stored_status === 'Cancelled';
  const m = order.money;

  return (
    <DashboardLayout active="/orders" title={order.ref_id}>
      <div className="px-4 sm:px-6 pb-10 w-full flex flex-col gap-5 animate-fade-in">
        <Link to="/orders" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-brand w-fit">
          <ArrowLeft className="h-3.5 w-3.5" /> Orders
        </Link>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap gap-4 justify-between">
          <div className="flex flex-col gap-3 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-mono text-2xl font-extrabold text-slate-900 dark:text-slate-50">{order.ref_id}</h1>
              <OrderStatusPill status={order.status as JobOrderStatus} />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-6 gap-y-2">
              <Meta label="Customer">{order.customer.name}</Meta>
              <Meta label="Requested by">{order.requested_by}</Meta>
              <Meta label="Division">{order.division}</Meta>
              <Meta label="Their reference"><span className="font-mono">{order.customer_reference ?? '—'}</span></Meta>
              <Meta label="Order date">{dt(order.order_date, 'dd MMM yyyy')}</Meta>
              <Meta label="Needed by">{order.needed_by ? dt(order.needed_by, 'dd MMM yyyy') : '—'}</Meta>
            </div>
            {order.notes && <p className="text-sm text-slate-600 dark:text-slate-300 max-w-3xl">{order.notes}</p>}
            {isCancelled && (
              <p className="text-sm text-rose-700 dark:text-rose-300">Cancelled {dt(order.cancelled_at, 'dd MMM yyyy')}{order.cancel_reason ? `: ${order.cancel_reason}` : ''}</p>
            )}
          </div>
          <div className="flex flex-wrap items-start gap-2">
            {isDraft && (
              <>
                <Button variant="outline" className="gap-1.5" onClick={() => navigate(`/orders/${order.ref_id}/edit`)}><Pencil className="h-4 w-4" /> Edit</Button>
                <Button className="gap-1.5" disabled={confirm.isPending} onClick={() => confirm.mutate()}>
                  <CheckCircle2 className="h-4 w-4" /> {confirm.isPending ? 'Creating trips…' : `Confirm and create ${order.progress.wanted} trips`}
                </Button>
              </>
            )}
            {!isDraft && !isCancelled && order.progress.missing > 0 && (
              <Button className="gap-1.5" disabled={confirm.isPending} onClick={() => confirm.mutate()}>
                <RefreshCw className="h-4 w-4" /> Create the {order.progress.missing} missing trip{order.progress.missing === 1 ? '' : 's'}
              </Button>
            )}
            {!isCancelled && order.status !== 'Completed' && (
              <Button variant="outline" className="gap-1.5 text-rose-600 hover:text-rose-700" onClick={() => setCancelOpen((v) => !v)}>
                <XCircle className="h-4 w-4" /> Cancel order
              </Button>
            )}
          </div>
          {cancelOpen && (
            <div className="w-full rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/60 dark:bg-rose-950/30 p-3 flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[220px] flex flex-col gap-1">
                <label htmlFor="cancel-reason" className="text-xs font-semibold text-rose-800 dark:text-rose-200">
                  {isDraft ? 'Cancel this draft?' : `Cancel the order and its ${order.progress.active} trip${order.progress.active === 1 ? '' : 's'} that haven't started?`}
                </label>
                <Input id="cancel-reason" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Reason (optional)" />
              </div>
              <Button variant="destructive" disabled={cancel.isPending} onClick={() => cancel.mutate()}>{cancel.isPending ? 'Cancelling…' : 'Cancel order'}</Button>
              <Button variant="ghost" onClick={() => setCancelOpen(false)}>Keep it</Button>
            </div>
          )}
        </section>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-slate-500">Progress</span>
            <span className="text-xl font-extrabold tabular-nums">{isDraft ? `${order.progress.wanted} trips planned` : `${order.progress.done} of ${order.progress.wanted} trips`}</span>
            {!isDraft && <ProgressBar done={order.progress.done} started={order.progress.started} wanted={order.progress.wanted} />}
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
            <div className="text-xs font-semibold text-slate-500">{isDraft ? 'Expected price' : 'Price'}</div>
            <div className="text-xl font-extrabold tabular-nums">{sar(m.price)}</div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
            <div className="text-xs font-semibold text-slate-500">{isDraft ? 'Expected cost' : 'Cost so far'}</div>
            <div className="text-xl font-extrabold tabular-nums">{sar(m.cost)}</div>
            {!isDraft && <div className="text-[11px] text-slate-500 tabular-nums">Driver {sar(m.driver_pay)} · Partner {sar(m.subcontract)} · Expenses {sar(m.expenses)}</div>}
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
            <div className="text-xs font-semibold text-slate-500">Margin</div>
            <div className="text-xl"><MarginText margin={m.margin} pct={m.margin_pct} className="font-extrabold" /></div>
          </div>
        </div>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <th className="px-3 py-2.5 font-bold">Service / trip</th>
                <th className="px-3 py-2.5 font-bold">Driver · truck</th>
                <th className="px-3 py-2.5 font-bold">Planned start</th>
                <th className="px-3 py-2.5 font-bold">Arrived</th>
                <th className="px-3 py-2.5 font-bold">Unloaded</th>
                <th className="px-3 py-2.5 font-bold text-right">Price</th>
                <th className="px-3 py-2.5 font-bold text-right">Cost</th>
                <th className="px-3 py-2.5 font-bold">Status</th>
              </tr>
            </thead>
            <tbody>
              {order.lines.map((l) => {
                const lm = isDraft ? l.planned : l.actual;
                return (
                  <Fragment key={l.id}>
                    <tr className="border-b border-slate-100 dark:border-slate-800 bg-brand/5">
                      <td className="px-3 py-2.5" colSpan={2}>
                        <div className="font-semibold">
                          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-brand" />{l.line_no} · Transport</span>
                          <span className="font-normal text-slate-600 dark:text-slate-300"> · {l.quantity} × {l.vehicle_type || 'truck'}{l.line_type ? ` · ${l.line_type}` : ''}</span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {l.route ?? '—'}
                          {l.quotation ? ` · Quotation ${l.quotation.number != null ? `#${l.quotation.number}` : l.quotation.name}` : ''}
                          {' · '}{l.fulfilment === 'ThirdParty' ? `Partner${l.provider ? `: ${l.provider.name}` : ''}` : 'Own fleet'}
                          {l.unit_price != null ? ` · ${sar(l.unit_price)} a trip` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-500" colSpan={3}>
                        {isDraft ? (
                          <>First trip {dt(l.planned_start)}{l.quantity > 1 ? (l.interval_hours ? `, then every ${l.interval_hours} h` : ', all at once') : ''}</>
                        ) : (
                          <span className="inline-flex flex-wrap items-center gap-2">
                            <span className="tabular-nums">{l.progress.done} of {l.quantity} done{l.progress.missing ? ` · ${l.progress.missing} not created yet` : ''}</span>
                            <QuantityEditor order={order} line={l} onDone={(o, msg) => refresh(o, msg)} />
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{sar(lm.price)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums font-semibold">{sar(lm.cost)}</td>
                      <td className="px-3 py-2.5"><MarginText margin={lm.margin} pct={lm.margin_pct} className="text-xs" /></td>
                    </tr>
                    {(l.trips ?? []).map((t) => (
                      <tr key={t.id} className="border-b border-slate-100 dark:border-slate-800 text-[13px]">
                        <td className="py-2 pl-9 pr-3"><Link to={`/trips/${t.id}`} className="font-mono font-semibold hover:text-brand">{t.ref_id ?? 'Trip'}</Link></td>
                        <td className="px-3 py-2">
                          {t.is_third_party
                            ? <span className="text-slate-600 dark:text-slate-300">{t.partner?.name ?? 'Partner'}{t.partner?.driver ? ` · ${t.partner.driver}` : ''}{t.partner?.plate ? ` · ${t.partner.plate}` : ''}</span>
                            : t.driver || t.vehicle
                              ? <span>{t.driver?.name ?? 'No driver'}{t.vehicle ? ` · ${t.vehicle.plate}` : ''}</span>
                              : <Link to={`/trips/${t.id}`} className="text-amber-700 dark:text-amber-300 font-semibold hover:underline">Needs a driver</Link>}
                        </td>
                        <td className="px-3 py-2 tabular-nums whitespace-nowrap">{dt(t.planned_start)}</td>
                        <td className="px-3 py-2 tabular-nums whitespace-nowrap">{dt(t.arrived_at)}</td>
                        <td className="px-3 py-2 tabular-nums whitespace-nowrap">{dt(t.unloaded_at)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{sar(t.price)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{sar(t.cost)}</td>
                        <td className="px-3 py-2"><TripStatusPill status={t.status} /></td>
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </section>
        {isDraft && <p className="text-xs text-slate-500">Nothing is sent to dispatch until the order is confirmed.</p>}
      </div>
    </DashboardLayout>
  );
}
