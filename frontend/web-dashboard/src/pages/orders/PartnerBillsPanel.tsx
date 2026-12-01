/**
 * What we owe partners for the equipment and manpower they supplied on this order (Multi-service
 * phase 4): finished partner work not on a bill yet, one button to draft a supplier bill per
 * partner (or add to their draft from this order), and the bills holding the order's partner work.
 * Amounts are the partner cost on the order — from the client-signed timesheets when there are any.
 * The bills are checked, approved and paid on the Bills page.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Handshake, ReceiptText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { jobOrderService, type JobOrder } from '@/services/jobOrderService';
import { partnerBillLook } from '@mercon/shared-types';
import { Chip } from '@/components/ui/chip';
import { CUE_TONE, apiError, sar } from './orderUi';

/** "BIL-0004 · Draft" — links to the supplier bill; the colour is the bill's state (partnerBillLook). */
export function PartnerBillBadge({ bill }: { bill: { id: string; ref_id: string | null; status: string } }) {
  const look = partnerBillLook(bill.status);
  return (
    <Chip asChild tone={look.cue === 'quiet' ? 'violet' : CUE_TONE[look.cue]} size="sm" icon={Handshake}>
      <Link to={`/finance/bills/${bill.id}`} onClick={(e) => e.stopPropagation()} title="The partner's bill">{bill.ref_id ?? 'Bill'} · {look.label}</Link>
    </Chip>
  );
}

export default function PartnerBillsPanel({ order, onChange }: { order: JobOrder; onChange: (o: JobOrder) => void }) {
  const [vat, setVat] = useState<15 | 0>(15);
  const pb = order.partner_billing;
  const make = useMutation({
    mutationFn: () => jobOrderService.billPartners(order.id, { tax_rate: vat }),
    onSuccess: (res) => {
      onChange(res.data);
      for (const b of res.bills) {
        toast.success(b.updated
          ? `${b.added} added to ${b.ref_id} for ${b.provider} (now ${sar(b.total_amount)}).`
          : `${b.ref_id} drafted for ${b.provider}: ${b.added} line${b.added === 1 ? '' : 's'}, ${sar(b.total_amount)}.`);
      }
      if (res.no_cost.length) toast.warning(`${res.no_cost.join(', ')} not billed: no partner cost on the order.`);
      if (res.needs_account) toast.warning('No expense account to book these to. Set the default expense account in Finance settings before approving.');
    },
    onError: (err) => toast.error(apiError(err, 'Could not draft the partner bills')),
  });
  if (!pb) return null;
  const partnerLines = order.lines.filter((l) => l.service !== 'Transport' && l.fulfilment === 'ThirdParty');
  if (!partnerLines.length && !pb.bills.length) return null;
  const canBill = order.stored_status !== 'Draft' && pb.to_bill_count > 0;
  const partners = [...new Set(partnerLines.map((l) => l.provider?.name).filter(Boolean))];

  const drafts = pb.bills.filter((b) => b.status === 'Draft').length;
  return (
    <section className="flex flex-col gap-4" aria-label="Partner bills">
      <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100"><Handshake className="h-4 w-4 text-violet-600" /> Partners' bills</h3>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className={cn('rounded-xl border bg-white dark:bg-slate-900 px-4 py-3', canBill ? 'border-violet-400/70 dark:border-violet-700' : 'border-slate-200 dark:border-slate-800')}>
          <div className="text-xs font-semibold text-slate-500">Owed, not billed</div>
          <div className={cn('text-xl font-extrabold tabular-nums', canBill && 'text-violet-700 dark:text-violet-300')}>{sar(pb.to_bill_amount)}</div>
          <div className="text-[11px] text-slate-500">{pb.to_bill_count} finished item{pb.to_bill_count === 1 ? '' : 's'} not on a partner's bill · before VAT</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
          <div className="text-xs font-semibold text-slate-500">Partner bills</div>
          <div className="text-xl font-extrabold tabular-nums">{pb.bills.length}</div>
          <div className="text-[11px] text-slate-500">{pb.bills.length ? `${drafts} draft${drafts === 1 ? '' : 's'} to check and approve` : 'None drafted yet'}</div>
        </div>
        <div className={cn('rounded-xl border bg-white dark:bg-slate-900 px-4 py-3', pb.no_cost_count ? 'border-amber-300 dark:border-amber-800' : 'border-slate-200 dark:border-slate-800')}>
          <div className="text-xs font-semibold text-slate-500">No partner cost</div>
          <div className={cn('text-xl font-extrabold tabular-nums', pb.no_cost_count > 0 && 'text-amber-700 dark:text-amber-300')}>{pb.no_cost_count}</div>
          <div className="text-[11px] text-slate-500">{pb.no_cost_count ? 'Set the cost on the order to bill these' : 'Every partner line has a cost'}</div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center gap-3">
        <ReceiptText className="h-5 w-5 text-violet-600" aria-hidden />
        <div className="flex-1 min-w-[220px] text-sm">
          {order.stored_status === 'Draft' ? 'Confirm the order first.'
            : canBill ? <>Draft what we owe {partners.join(' and ') || 'the partners'} for their finished equipment and crews, at the partner cost on the order (signed timesheets where there are any).</>
              : pb.bills.length ? 'Everything finished is on a partner\'s bill.' : 'Nothing to bill yet: partners\' equipment and crews must be marked done.'}
        </div>
        {canBill && (
          <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden text-xs" role="group" aria-label="Partner VAT">
            {([15, 0] as const).map((v) => (
              <button key={v} type="button" aria-pressed={vat === v} onClick={() => setVat(v)}
                className={cn('px-2.5 py-1.5 font-semibold', vat === v ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 dark:text-slate-300')}>
                VAT {v}%
              </button>
            ))}
          </div>
        )}
        {canBill && (
          <Button className="gap-1.5 bg-violet-600 hover:bg-violet-700" disabled={make.isPending} onClick={() => make.mutate()}>
            <ReceiptText className="h-4 w-4" />{make.isPending ? 'Drafting…' : 'Bill the partners'}
          </Button>
        )}
      </div>

      {pb.bills.length > 0 && (
        <ul className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          {pb.bills.map((b) => (
            <li key={b.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <PartnerBillBadge bill={b} />
              <span className="font-semibold text-slate-700 dark:text-slate-200">{b.provider ?? 'Partner'}</span>
              <Link to={`/finance/bills/${b.id}`} className="ml-auto text-xs font-semibold text-violet-700 dark:text-violet-300 hover:underline">{b.status === 'Draft' ? 'Check and approve' : 'Open'}</Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
