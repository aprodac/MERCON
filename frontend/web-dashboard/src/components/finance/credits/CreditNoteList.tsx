import { Link } from 'react-router-dom';
import { ArrowRightLeft, Banknote, MoreHorizontal, Printer, Undo2, XCircle } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Progress } from '@/components/ui/progress';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { StatusChip } from '@/lib/finance/chips';
import { creditDisplayStatus, settledPct } from '@/lib/finance/credits';
import type { CreditNote, CustomerRefund } from '@/services/financeService';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { CreditNoteMenu } from './CreditNoteMenu';
import type { CreditWorkflow } from './useCreditWorkflow';

type MenuItem = { label: string; icon: typeof Printer; onClick: () => void; danger?: boolean };

export function RowMenu({ label, items }: { label: string; items: MenuItem[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-6 text-muted-foreground" aria-label={label} onClick={(e) => e.stopPropagation()}>
          <MoreHorizontal className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48" onClick={(e) => e.stopPropagation()}>
        {items.map((i) => (
          <DropdownMenuItem key={i.label} className={cn('gap-2 text-xs', i.danger && 'text-destructive focus:text-destructive')} onClick={i.onClick}>
            <i.icon className="size-3.5" /> {i.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One use or refund of a credit note, as a line with its ⋯ menu. */
export function CreditMovements({ note, flow, invoiceId }: { note: CreditNote; flow: CreditWorkflow; invoiceId?: string }) {
  if (!note.applications.length && !note.refunds.length) return null;
  return (
    <ul className="space-y-0.5 text-[11px]">
      {note.applications.map((a) => (
        <li key={a.id} className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <ArrowRightLeft className="size-3 shrink-0" />
            <span className="truncate">
              Used on{' '}
              {a.invoice_id === invoiceId ? <span className="text-foreground">this invoice</span> : <Link to={`/finance/invoices/${a.invoice_id}`} className="text-foreground hover:underline">{a.invoice_ref ?? 'invoice'}</Link>}
              {' · '}{formatDate(a.applied_date)}
            </span>
          </span>
          <span className="flex items-center gap-1">
            <span className="fin-num text-foreground">{formatMoney(a.amount)}</span>
            {note.status === 'Issued' && <RowMenu label={`Actions for use on ${a.invoice_ref ?? 'invoice'}`} items={[{ label: 'Take credit back…', icon: Undo2, onClick: () => flow.removeUse(note, a), danger: true }]} />}
          </span>
        </li>
      ))}
      {note.refunds.map((r: CustomerRefund) => {
        const rVoid = r.status === 'Void';
        return (
          <li key={r.id} className="flex items-center justify-between gap-2">
            <span className={cn('flex min-w-0 items-center gap-1.5 text-muted-foreground', rVoid && 'line-through opacity-60')}>
              <Banknote className="size-3 shrink-0" />
              <span className="truncate">
                {r.ref_id} refunded · {formatDate(r.refund_date)}{r.account_name ? ` · ${r.account_name}` : ''}{r.reference ? ` · ${r.reference}` : ''}
              </span>
            </span>
            <span className="flex items-center gap-1">
              <span className={cn('fin-num text-foreground', rVoid && 'line-through opacity-60')}>{formatMoney(r.amount)}</span>
              <RowMenu
                label={`Actions for refund ${r.ref_id ?? ''}`}
                items={[
                  { label: 'Print voucher', icon: Printer, onClick: () => flow.printVoucher(r) },
                  ...(rVoid ? [] : [{ label: 'Void refund…', icon: XCircle, onClick: () => flow.voidRefund(r), danger: true }]),
                ]}
              />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Credit notes as compact rows (used in the invoice panel): number → record page, where the credit
 * stands, a settled bar, then each use and refund with its own ⋯ menu. `invoiceId` marks the invoice
 * being looked at, so it reads "this invoice" instead of linking to itself.
 */
export function CreditNoteList({ notes, invoiceId, flow }: { notes: CreditNote[]; invoiceId?: string; flow: CreditWorkflow }) {
  if (!notes.length) return null;
  return (
    <ul className="divide-y divide-border/60 rounded-xl border bg-card">
      {notes.map((n) => {
        const voided = n.status === 'Void';
        const pct = settledPct(n);
        return (
          <li key={n.id} className={cn('space-y-2 px-3 py-2.5 text-xs', voided && 'text-muted-foreground')}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Link to={`/finance/credit-notes/${n.id}`} className="fin-num font-semibold text-foreground hover:underline">{n.ref_id}</Link>
                  <StatusChip status={creditDisplayStatus(n)} />
                  <span className="text-muted-foreground">{formatDate(n.credit_date)}</span>
                  {n.invoice_id !== invoiceId && n.invoice_ref && (
                    <span className="text-muted-foreground">
                      · from <Link to={`/finance/invoices/${n.invoice_id}`} className="hover:text-foreground hover:underline">{n.invoice_ref}</Link>
                    </span>
                  )}
                </div>
                <p className="truncate text-[11px] text-muted-foreground" title={n.lines.map((l) => l.description).join(', ')}>{n.reason}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <span className={cn('fin-num font-semibold', voided ? 'line-through' : 'text-foreground')}>−{formatMoney(n.total_amount)}</span>
                <CreditNoteMenu note={n} flow={flow} />
              </div>
            </div>

            {!voided && (
              <div className="flex items-center gap-3">
                <Progress value={pct} className="h-1.5 flex-1 bg-muted" aria-label={`${pct}% used or refunded`} />
                <span className="shrink-0 text-[11px] text-muted-foreground">
                  {n.remaining_amount > 0.005 ? (
                    <>Credit left <span className={cn('fin-num font-semibold', TONE_CLASSES.info.fg)}>{formatMoney(n.remaining_amount)}</span></>
                  ) : (
                    'Fully settled'
                  )}
                </span>
              </div>
            )}

            {!voided && <CreditMovements note={n} flow={flow} invoiceId={invoiceId} />}
          </li>
        );
      })}
    </ul>
  );
}
