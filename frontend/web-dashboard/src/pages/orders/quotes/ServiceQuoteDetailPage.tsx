/**
 * One service quote (Multi-service round 2, phase 3): its state, the customer, services and totals,
 * our cost and margin (office only), and the one next step: Download PDF · Mark sent · Accepted ·
 * Rejected (with the reason) · Make the job order (or open it) · Reopen · Edit · Delete.
 * /orders/quotes/:id (id or SQ-0001)
 */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Check, ClipboardList, Download, Pencil, RotateCcw, Send, Trash2, X } from 'lucide-react';
import { quoteLook, quoteQtyText, type ServiceQuote } from '@mercon/shared-types';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { cn } from '@/lib/utils';
import { serviceQuoteService } from '@/services/serviceQuoteService';
import { CueChip, MarginText, ServiceBadge, apiError, sar } from '../orderUi';

const dayText = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const whenText = (d: string | null) => (d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null);
const UNIT: Record<string, string> = { Trip: 'per trip', Hour: 'per hour', Day: 'per day', Job: 'per job' };

export default function ServiceQuoteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['service-quotes', 'one', id], queryFn: () => serviceQuoteService.get(id!) });
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const done = (x: ServiceQuote, msg: string) => { qc.setQueryData(['service-quotes', 'one', id], x); qc.invalidateQueries({ queryKey: ['service-quotes'] }); toast.success(msg); };
  const act = useMutation({
    mutationFn: async (a: 'send' | 'accept' | 'reopen') => serviceQuoteService[a](q.data!.id),
    onSuccess: (x, a) => done(x, a === 'send' ? `${x.ref_id} marked sent` : a === 'accept' ? `${x.ref_id} accepted — make the job order when ready` : `${x.ref_id} is a draft again`),
    onError: (e) => toast.error(apiError(e, 'Could not change the quote')),
  });
  const reject = useMutation({
    mutationFn: () => serviceQuoteService.reject(q.data!.id, rejecting!.trim()),
    onSuccess: (x) => { setRejecting(null); done(x, `${x.ref_id} marked rejected`); },
    onError: (e) => toast.error(apiError(e, 'Could not reject the quote')),
  });
  const order = useMutation({
    mutationFn: () => serviceQuoteService.order(q.data!.id),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['service-quotes'] }); qc.invalidateQueries({ queryKey: ['job-orders'] }); toast.success(`${r.order.ref_id} made from ${r.data.ref_id}: check the dates, then confirm it`); navigate(`/orders/${r.order.id}/edit`); },
    onError: (e) => toast.error(apiError(e, 'Could not make the order')),
  });
  const remove = useMutation({
    mutationFn: () => serviceQuoteService.remove(q.data!.id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['service-quotes'] }); toast.success('Quote deleted'); navigate('/orders/quotes'); },
    onError: (e) => toast.error(apiError(e, 'Could not delete the quote')),
  });
  const pdf = useMutation({ mutationFn: () => serviceQuoteService.pdf(q.data!), onError: (e) => toast.error(apiError(e, 'Could not make the PDF')) });

  const x = q.data;
  return (
    <DashboardLayout active="/orders/quotes" title={x?.ref_id ?? 'Quote'}>
      <div className="px-4 sm:px-6 pb-10 w-full flex flex-col gap-5 animate-fade-in">
        <Link to="/orders/quotes" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:underline w-fit"><ArrowLeft className="h-4 w-4" /> Quotes</Link>
        {q.isLoading ? <div className="h-40 rounded-xl bg-white dark:bg-slate-900 animate-pulse" />
          : q.isError || !x ? <p className="text-sm text-rose-600">{apiError(q.error, 'Quote not found')}</p>
            : (
              <>
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <h1 className="text-2xl font-extrabold tracking-tight tabular-nums">{x.ref_id}</h1>
                    <CueChip look={quoteLook(x.state, !!x.order)} size="md" />
                    <div className="ml-auto flex flex-wrap gap-2">
                      <Button variant="outline" className="gap-1.5" onClick={() => pdf.mutate()} disabled={pdf.isPending}><Download className="h-4 w-4" /> PDF</Button>
                      {!x.order && x.status !== 'Rejected' && <Button variant="outline" className="gap-1.5" onClick={() => navigate(`/orders/quotes/${x.id}/edit`)}><Pencil className="h-4 w-4" /> Edit</Button>}
                      {x.status === 'Draft' && <Button className="gap-1.5" onClick={() => act.mutate('send')} disabled={act.isPending}><Send className="h-4 w-4" /> Mark sent</Button>}
                      {(x.status === 'Draft' || x.status === 'Sent') && <Button className="gap-1.5 bg-emerald-600 hover:bg-emerald-700" onClick={() => act.mutate('accept')} disabled={act.isPending}><Check className="h-4 w-4" /> Accepted</Button>}
                      {(x.status === 'Draft' || x.status === 'Sent' || (x.status === 'Accepted' && !x.order)) && <Button variant="outline" className="gap-1.5 text-rose-700" onClick={() => setRejecting('')}><X className="h-4 w-4" /> Rejected</Button>}
                      {x.status === 'Accepted' && !x.order && <Button className="gap-1.5" onClick={() => order.mutate()} disabled={order.isPending}><ClipboardList className="h-4 w-4" /> {order.isPending ? 'Making…' : 'Make the job order'}</Button>}
                      {x.order && <Button asChild className="gap-1.5"><Link to={`/orders/${x.order.id}`}><ClipboardList className="h-4 w-4" /> Open {x.order.ref_id}</Link></Button>}
                      {!x.order && x.status !== 'Draft' && <Button variant="ghost" className="gap-1.5" onClick={() => act.mutate('reopen')} disabled={act.isPending}><RotateCcw className="h-4 w-4" /> Reopen</Button>}
                      {!x.order && <Button variant="ghost" size="icon" aria-label="Delete quote" onClick={() => setDeleting(true)}><Trash2 className="h-4 w-4 text-slate-500" /></Button>}
                    </div>
                  </div>
                  {rejecting != null && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 p-3">
                      <span className="text-sm font-semibold text-rose-800 dark:text-rose-200">Why did they say no?</span>
                      <Input autoFocus value={rejecting} onChange={(e) => setRejecting(e.target.value)} placeholder="Price, dates, went with another supplier…" className="h-9 flex-1 min-w-[220px]" />
                      <Button size="sm" variant="outline" disabled={rejecting.trim().length < 2 || reject.isPending} onClick={() => reject.mutate()}>Mark rejected</Button>
                      <Button size="sm" variant="ghost" onClick={() => setRejecting(null)}>Cancel</Button>
                    </div>
                  )}
                  {x.state === 'Expired' && <p className="text-sm font-semibold text-amber-800 dark:text-amber-200 rounded-lg bg-amber-50 dark:bg-amber-950/30 px-3 py-2">Past its valid-until date with no answer. Edit the date and send it again, or mark the answer.</p>}
                  {x.status === 'Rejected' && x.reject_reason && <p className="text-sm text-rose-800 dark:text-rose-200 rounded-lg bg-rose-50 dark:bg-rose-950/30 px-3 py-2">Rejected: {x.reject_reason}</p>}
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 text-sm">
                    <Fact label="Customer" value={x.customer.name} strong />
                    <Fact label="Attention of" value={x.contact_name ?? '—'} />
                    <Fact label="Date" value={dayText(x.quote_date)} />
                    <Fact label="Valid until" value={dayText(x.valid_until)} warn={x.state === 'Expired'} />
                    <Fact label="Sent · answered" value={[whenText(x.sent_at), whenText(x.accepted_at ?? x.rejected_at)].filter(Boolean).join(' · ') || '—'} />
                  </div>
                  {x.subject && <p className="font-semibold text-slate-800 dark:text-slate-100">{x.subject}</p>}
                </section>

                <div className="grid gap-5 lg:grid-cols-[1fr_300px] items-start">
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead><tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                        <th className="px-3 py-2.5 font-bold">Service</th><th className="px-3 py-2.5 font-bold">Quantity</th><th className="px-3 py-2.5 font-bold text-right">Unit price</th><th className="px-3 py-2.5 font-bold text-right">Amount</th><th className="px-3 py-2.5 font-bold text-right">Our cost</th>
                      </tr></thead>
                      <tbody>
                        {x.lines.map((l) => (
                          <tr key={l.id} className="border-b border-slate-100 dark:border-slate-800 last:border-0 align-top">
                            <td className="px-3 py-2.5"><div className="flex items-start gap-2"><ServiceBadge service={l.service} compact /><div className="min-w-0"><div className="font-semibold">{l.description}</div>
                              <div className="text-xs text-slate-500">{[l.site_name, l.vehicle_type, l.fulfilment === 'ThirdParty' ? 'Partner' : null, l.service_rate_id ? 'Agreed rate' : null, l.notes].filter(Boolean).join(' · ')}</div></div></div></td>
                            <td className="px-3 py-2.5 whitespace-nowrap">{quoteQtyText(l)}</td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">{sar(l.unit_price)}<div className="text-[11px] text-slate-500">{UNIT[l.rate_unit]}</div></td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap font-bold tabular-nums">{sar(l.amount)}</td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-slate-500">{l.unit_cost != null ? sar(l.unit_cost) : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {(x.notes || x.terms) && (
                      <div className="grid gap-3 sm:grid-cols-2 p-4 border-t border-slate-100 dark:border-slate-800 text-sm">
                        {x.notes && <div><div className="text-[11px] font-bold uppercase text-slate-500">Notes</div><p className="whitespace-pre-wrap">{x.notes}</p></div>}
                        {x.terms && <div><div className="text-[11px] font-bold uppercase text-slate-500">Terms</div><p className="whitespace-pre-wrap">{x.terms}</p></div>}
                      </div>
                    )}
                  </section>
                  <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col gap-1.5 text-sm">
                    <div className="flex justify-between"><span className="text-slate-500">Subtotal</span><span className="tabular-nums">{sar(x.subtotal)}</span></div>
                    <div className="flex justify-between"><span className="text-slate-500">VAT {x.tax_rate}%</span><span className="tabular-nums">{sar(x.tax_amount)}</span></div>
                    <div className="flex justify-between text-base font-extrabold"><span>Total</span><span className="tabular-nums">{sar(x.total_amount)}</span></div>
                    <div className="mt-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 p-2.5 flex flex-col gap-1 text-xs">
                      <div className="flex justify-between"><span className="text-slate-500">Our cost</span><span className="tabular-nums">{sar(x.cost)}</span></div>
                      <div className="flex justify-between"><span className="text-slate-500">Margin</span><MarginText margin={x.subtotal - x.cost} pct={x.margin_pct} /></div>
                      <span className="text-[11px] text-slate-400">Not on the PDF.</span>
                    </div>
                  </aside>
                </div>
              </>
            )}
      </div>
      <ConfirmModal isOpen={deleting} onClose={() => setDeleting(false)} onConfirm={() => remove.mutate()} title={`Delete ${x?.ref_id ?? 'the quote'}?`} message="It is removed from the list." confirmLabel="Delete" isDestructive isLoading={remove.isPending} />
    </DashboardLayout>
  );
}

function Fact({ label, value, strong, warn }: { label: string; value: string; strong?: boolean; warn?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-semibold text-slate-500">{label}</div>
      <div className={cn('truncate', strong && 'font-bold', warn && 'font-semibold text-amber-700 dark:text-amber-300')}>{value}</div>
    </div>
  );
}
