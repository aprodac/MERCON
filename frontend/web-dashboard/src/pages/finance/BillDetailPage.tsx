import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, CreditCard, ExternalLink, FileMinus2, Loader2, MoreHorizontal, Paperclip, Receipt, Undo2, Upload, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { BankAccount, Bill } from '@mercon/shared-types';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { BalanceHeroCard, DocStatusBar, FinanceEmptyState, JournalLinesTable, SidePanelTabs } from '@/components/finance/kit';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { BankAccountPicker } from '@/components/finance/settlement/BankAccountPicker';
import { RowMenu } from '@/components/finance/credits/CreditNoteList';
import { apiError } from '@/components/finance/credits/useCreditRefresh';
import { ReversePaymentDialog, type PaymentToReverse } from '@/components/finance/payments/ReversePaymentDialog';
import { SupplierCreditSheet } from '@/components/finance/bills/SupplierCreditSheet';
import { SupplierCreditList, useSupplierCreditWorkflow } from '@/components/finance/bills/SupplierCreditFlow';
import { StatusChip } from '@/lib/finance/chips';
import { financeService, type BillActivity } from '@/services/financeService';
import { todayIso } from '@/lib/expenses/expenseMeta';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';

const n = (v: unknown) => Number(v ?? 0);
const th = 'px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground';

const ACTIVITY_LABEL: Record<string, string> = {
  BILL_DRAFT_CREATED: 'Draft created',
  BILL_CREATED: 'Draft created',
  BILL_APPROVED: 'Approved',
  BILL_PAYMENT_RECORDED: 'Payment recorded',
  BILL_PAYMENT_REVERSED: 'Payment reversed',
  BILL_VOIDED: 'Voided',
  BILL_DOCUMENT_UPDATED: "Supplier's invoice updated",
  SUPPLIER_CREDIT_ISSUED: 'Supplier credit issued',
  SUPPLIER_CREDIT_VOIDED: 'Supplier credit voided',
  SUPPLIER_CREDIT_APPLIED: 'Supplier credit used here',
  SUPPLIER_CREDIT_UNAPPLIED: 'Supplier credit taken back',
};

/** Record a payment on the bill: Dr payable · Cr bank, with "Pay in full" and the Will-post preview. */
function PayBillSheet({ bill, onClose }: { bill: Bill | null; onClose: () => void }) {
  const open = bill !== null;
  const qc = useQueryClient();
  const { data: bankRes } = useQuery({ queryKey: ['bank-accounts'], queryFn: () => financeService.getBankAccounts(), enabled: open });
  const banks: BankAccount[] = ((bankRes?.data ?? []) as BankAccount[]).filter((b) => b.isActive !== false);
  const balance = n(bill?.balance_due);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [accountId, setAccountId] = useState('');
  const [method, setMethod] = useState('Bank transfer');
  const [reference, setReference] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setAmount(String(balance));
    setDate(todayIso());
    setReference('');
  }, [open, bill?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open && !accountId && banks.length) setAccountId(banks.find((b) => !b.is_cash)?.accountId ?? banks[0].accountId);
  }, [open, banks, accountId]);
  const value = Math.round((Number(amount) || 0) * 100) / 100;
  const bank = banks.find((b) => b.accountId === accountId);
  const problem = !(value > 0) ? 'Enter the amount paid.' : value - balance > 0.005 ? `The bill only owes ${formatMoney(balance)}.` : !accountId ? 'Pick the account it was paid from.' : null;
  const save = async () => {
    if (!bill || problem || saving) return;
    setSaving(true);
    try {
      await financeService.recordBillPayment(bill.id, { amount: value, payment_date: date, accountId, payment_method: method, reference: reference.trim() || null });
      toast.success(`SAR ${formatMoney(value)} paid on ${bill.ref_id}`);
      ['bills', 'finance-reports', 'journalEntries', 'bank-accounts'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    } catch (err) {
      toast.error(apiError(err, 'The payment could not be recorded.'));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Sheet open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[540px]">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">Pay {bill?.ref_id}</SheetTitle>
          <SheetDescription className="text-xs">{bill?.provider?.name ?? bill?.payee_name ?? 'Supplier'} · owes <span className="fin-num font-medium text-foreground">SAR {formatMoney(balance)}</span></SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="pb-amount" className="text-[11px] text-muted-foreground">Amount (SAR)</Label>
              <Input id="pb-amount" type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="fin-num h-9 text-right text-sm" />
              {Number(amount) !== balance && <button type="button" onClick={() => setAmount(String(balance))} className="text-[11px] text-muted-foreground hover:text-foreground">Pay in full · {formatMoney(balance)}</button>}
            </div>
            <div className="space-y-1">
              <Label htmlFor="pb-date" className="text-[11px] text-muted-foreground">Date</Label>
              <Input id="pb-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 text-sm" />
            </div>
          </div>
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">Paid from</p>
            <BankAccountPicker accounts={banks} value={accountId} onChange={setAccountId} idPrefix="pb" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-[11px] text-muted-foreground">Method</Label>
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>{['Bank transfer', 'Cheque', 'Cash', 'Card'].map((m) => <SelectItem key={m} value={m} className="text-xs">{m}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pb-ref" className="text-[11px] text-muted-foreground">Reference</Label>
              <Input id="pb-ref" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} placeholder="Transfer or cheque no." className="h-9 text-xs" />
            </div>
          </div>
          {value > 0 && <JournalLinesTable variant="preview" lines={[{ account: { name: 'Accounts payable' }, debit: value, credit: 0 }, { account: { name: bank?.bank_name || (bank?.is_cash ? 'Cash' : 'Bank') }, debit: 0, credit: value }]} />}
          {problem && amount !== '' && <p className={cn('text-[11px]', TONE_CLASSES.negative.fg)}>{problem}</p>}
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t p-4">
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={save} disabled={saving || Boolean(problem)}>
            {saving && <Loader2 className="size-3.5 animate-spin" />} Record payment
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/** The supplier's own invoice: their number and the scan / PDF. Editable at any status (posts nothing). */
function SupplierDocument({ bill }: { bill: Bill }) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [ref, setRef] = useState(bill.supplier_ref ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => setRef(bill.supplier_ref ?? ''), [bill.supplier_ref]);
  const save = async (body: { attachment_url?: string | null; supplier_ref?: string | null }, ok: string) => {
    setBusy(true);
    try {
      await financeService.updateBillDocument(bill.id, body);
      toast.success(ok);
      qc.invalidateQueries({ queryKey: ['bills'] });
    } catch (err) {
      toast.error(apiError(err, 'Could not save.'));
    } finally {
      setBusy(false);
    }
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) return toast.error('That file is over 15 MB.');
    setBusy(true);
    try {
      const url = await financeService.uploadFile(f);
      await save({ attachment_url: url }, "Supplier's invoice attached");
    } catch (err) {
      toast.error(apiError(err, 'The file could not be uploaded.'));
      setBusy(false);
    }
  };
  return (
    <section className="rounded-xl border bg-card p-4 shadow-xs">
      <h3 className="mb-3 flex items-center gap-1.5 text-[15px] font-semibold"><Receipt className="size-4 text-muted-foreground" /> Supplier's invoice</h3>
      <div className="grid gap-3 sm:grid-cols-[14rem_minmax(0,1fr)]">
        <div className="space-y-1">
          <Label htmlFor="sup-ref" className="text-[11px] text-muted-foreground">Their invoice no.</Label>
          <Input
            id="sup-ref"
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            onBlur={() => ref.trim() !== (bill.supplier_ref ?? '') && save({ supplier_ref: ref.trim() || null }, 'Invoice number saved')}
            placeholder="e.g. INV-55021"
            maxLength={80}
            className="h-8 text-xs"
          />
        </div>
        <div className="space-y-1">
          <p className="text-[11px] text-muted-foreground">Scan / PDF</p>
          <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
          {bill.attachment_url ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <a href={bill.attachment_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-medium hover:bg-muted">
                <Paperclip className="size-3.5" /> Open attachment <ExternalLink className="size-3" />
              </a>
              <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="text-muted-foreground hover:text-foreground">Replace</button>
              <button type="button" disabled={busy} onClick={() => save({ attachment_url: null }, 'Attachment removed')} className="text-muted-foreground hover:text-destructive">Remove</button>
            </div>
          ) : (
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={busy} onClick={() => fileRef.current?.click()}>
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />} Attach their invoice
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

/**
 * One bill as a page (roadmap 1.4, design spec §4.2): status, lines and totals, the supplier's
 * invoice, payments (with reverse), supplier credits, balance, journal and activity.
 */
export default function BillDetailPage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const scFlow = useSupplierCreditWorkflow();
  const [side, setSide] = useState<'journal' | 'activity'>('journal');
  const [paying, setPaying] = useState<Bill | null>(null);
  const [crediting, setCrediting] = useState<Bill | null>(null);
  const [reversing, setReversing] = useState<PaymentToReverse | null>(null);
  const [confirm, setConfirm] = useState<'approve' | 'void' | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: billRes, isLoading, isError, refetch } = useQuery({ queryKey: ['bills', 'detail', id], queryFn: () => financeService.getBillById(id) });
  const bill = billRes?.data as (Bill & { journalEntry?: any; payments?: any[] }) | undefined;
  const { data: credits = [] } = useQuery({ queryKey: ['supplier-credits', 'bill-page', id], queryFn: () => financeService.getSupplierCredits({ bill_id: id }), enabled: Boolean(bill) });
  const { data: usedHereAll = [] } = useQuery({
    queryKey: ['supplier-credits', 'supplier', bill?.providerId, bill?.payee_name],
    queryFn: () => financeService.getSupplierCredits(bill?.providerId ? { provider_id: bill.providerId } : { payee_name: bill?.payee_name ?? '' }),
    enabled: Boolean(bill),
  });
  const { data: activity = [], isLoading: loadingActivity } = useQuery({ queryKey: ['bills', 'activity', id], queryFn: () => financeService.getBillActivity(id), enabled: side === 'activity' });

  const back = (
    <Link to="/finance/bills" className="inline-flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-3.5" /> Bills
    </Link>
  );
  if (isLoading) {
    return (
      <DashboardLayout active="finance" title="Bill">
        <div className="mx-auto w-full max-w-[1400px] space-y-3 p-4">{back}<Skeleton className="h-20 rounded-xl" /><Skeleton className="h-12 rounded-xl" /><Skeleton className="h-80 rounded-xl" /></div>
      </DashboardLayout>
    );
  }
  if (isError || !bill) {
    return (
      <DashboardLayout active="finance" title="Bill">
        <div className="mx-auto w-full max-w-[1400px] space-y-3 p-4">{back}<FinanceEmptyState icon={CreditCard} title="This bill could not be loaded" action={{ label: 'Retry', onClick: () => refetch() }} /></div>
      </DashboardLayout>
    );
  }

  const status = bill.status;
  const open = status === 'Approved' || status === 'PartiallyPaid';
  const total = n(bill.total_amount);
  const paid = n(bill.paid_amount);
  const credited = n(bill.credited_amount);
  const balance = n(bill.balance_due);
  const settledPct = total > 0 ? Math.min(100, Math.round(((paid + credited) / total) * 100)) : 0;
  const overdue = open && bill.due_date && new Date(bill.due_date) < new Date(new Date().toDateString());
  const supplier = bill.provider?.name ?? bill.payee_name ?? 'Supplier';
  const usedHere = usedHereAll.filter((c) => c.bill_id !== bill.id && c.status === 'Issued' && c.applications.some((a) => a.bill_id === bill.id));
  const creditAvailable = usedHereAll.filter((c) => c.status === 'Issued').reduce((t, c) => t + c.remaining_amount, 0);
  const steps =
    status === 'Void'
      ? { steps: [{ key: 'draft', label: 'Draft' }, { key: 'approved', label: 'Approved' }, { key: 'void', label: 'Void' }], current: 'void' }
      : { steps: [{ key: 'Draft', label: 'Draft', at: bill.createdAt }, { key: 'Approved', label: 'Approved' }, { key: 'PartiallyPaid', label: 'Part paid' }, { key: 'Paid', label: 'Paid' }], current: status };
  const je = bill.journalEntry;

  const run = async (kind: 'approve' | 'void') => {
    setBusy(true);
    try {
      if (kind === 'approve') await financeService.approveBill(bill.id);
      else await financeService.voidBill(bill.id);
      toast.success(kind === 'approve' ? `${bill.ref_id} approved and posted` : `${bill.ref_id} voided`);
      ['bills', 'finance-reports', 'journalEntries'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      setConfirm(null);
    } catch (err) {
      toast.error(apiError(err, `Could not ${kind} the bill.`));
    } finally {
      setBusy(false);
    }
  };

  return (
    <DashboardLayout active="finance" title={`Bill ${bill.ref_id ?? ''}`.trim()}>
      <div className="mx-auto w-full max-w-[1400px] space-y-3 p-4 animate-fade-in">
        {back}

        <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="fin-num text-xl font-semibold">{bill.ref_id}</h2>
              <StatusChip status={overdue ? 'Overdue' : status} />
              {overdue && <span className={cn('text-xs', TONE_CLASSES.negative.fg)}>Overdue since {formatDate(bill.due_date!)}</span>}
            </div>
            <p className="text-xs text-muted-foreground">
              {bill.providerId ? <Link to={`/third-party/${bill.providerId}`} className="font-medium text-foreground hover:underline">{supplier}</Link> : <span className="font-medium text-foreground">{supplier}</span>}
              {' · '}Bill date {formatDate(bill.bill_date)}{bill.due_date ? ` · due ${formatDate(bill.due_date)}` : ''}{bill.supplier_ref ? ` · their no. ${bill.supplier_ref}` : ''}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {status === 'Draft' && (
              <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={() => setConfirm('approve')}>
                <CheckCircle2 className="size-3.5" /> Approve
              </Button>
            )}
            {open && (
              <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" onClick={() => setPaying(bill)}>
                <CreditCard className="size-3.5" /> Record payment
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="size-8" aria-label="More actions"><MoreHorizontal className="size-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {(open || status === 'Paid') && (
                  <DropdownMenuItem className="gap-2 text-xs" onClick={() => setCrediting(bill)}>
                    <FileMinus2 className="size-3.5" /> Supplier credit / return…
                  </DropdownMenuItem>
                )}
                {status !== 'Draft' && status !== 'Void' && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="gap-2 text-xs text-destructive focus:text-destructive" onClick={() => setConfirm('void')}>
                      <XCircle className="size-3.5" /> Void bill…
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <DocStatusBar steps={steps.steps} current={steps.current} voided={status === 'Void'} />

        {open && creditAvailable > 0.005 && (
          <div className={cn('flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs', TONE_CLASSES.info.bg, TONE_CLASSES.info.border)}>
            <span className={TONE_CLASSES.info.fg}>{supplier} has given you <span className="fin-num font-semibold">SAR {formatMoney(creditAvailable)}</span> of credit you haven't used.</span>
            <button type="button" className={cn('font-medium hover:underline', TONE_CLASSES.info.fg)} onClick={() => { const c = usedHereAll.find((x) => x.status === 'Issued' && x.remaining_amount > 0.005); if (c) scFlow.useOnBills(c); }}>
              Use it
            </button>
          </div>
        )}

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-3">
            <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
              <div className="flex items-center justify-between border-b px-4 py-2.5"><h3 className="text-[15px] font-semibold">Lines</h3><span className="text-xs text-muted-foreground">SAR</span></div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="border-b bg-muted/40"><tr><th className={th}>Item</th><th className={th}>Account</th><th className={cn(th, 'text-right')}>Amount</th></tr></thead>
                  <tbody className="divide-y divide-border/60">
                    {(bill.lines ?? []).map((l: any) => (
                      <tr key={l.id}>
                        <td className="px-3 py-2 text-foreground">{l.description}{l.vehicle?.plate_number && <span className="ml-1.5 text-[11px] text-muted-foreground">· {l.vehicle.plate_number}</span>}{l.job_order && <Link to={`/orders/${l.job_order.id}`} className="ml-1.5 inline-flex rounded bg-teal-50 dark:bg-teal-950/50 px-1.5 py-0.5 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline">{l.job_order.ref_id ?? 'Job order'}</Link>}</td>
                        <td className="px-3 py-2 text-muted-foreground">{l.account ? `${l.account.account_code} · ${l.account.name}` : '—'}</td>
                        <td className="fin-num px-3 py-2 text-right">{formatMoney(l.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <dl className="ml-auto w-full max-w-72 space-y-1 p-4 text-xs">
                <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd className="fin-num">{formatMoney(bill.subtotal)}</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">VAT</dt><dd className="fin-num">{formatMoney(bill.tax_amount)}</dd></div>
                <div className="flex justify-between border-t pt-1 font-semibold"><dt>Total</dt><dd className="fin-num">{formatMoney(total)}</dd></div>
                {paid > 0 && <div className={cn('flex justify-between', TONE_CLASSES.positive.fg)}><dt>Paid</dt><dd className="fin-num">−{formatMoney(paid)}</dd></div>}
                {credited > 0 && <div className={cn('flex justify-between', TONE_CLASSES.warning.fg)}><dt>Supplier credit</dt><dd className="fin-num">−{formatMoney(credited)}</dd></div>}
                {status !== 'Draft' && status !== 'Void' && <div className={cn('flex justify-between font-semibold', overdue && TONE_CLASSES.negative.fg)}><dt>Balance due</dt><dd className="fin-num">{formatMoney(balance)}</dd></div>}
              </dl>
            </section>

            <SupplierDocument bill={bill} />

            <section className="rounded-xl border bg-card p-4 shadow-xs">
              <h3 className="mb-3 text-[15px] font-semibold">Payments</h3>
              {(bill.payments ?? []).length === 0 ? (
                <p className="py-3 text-center text-xs text-muted-foreground">{status === 'Draft' ? 'Approve the bill before paying it.' : 'No payments recorded yet.'}</p>
              ) : (
                <ul className="divide-y divide-border/60 rounded-xl border">
                  {(bill.payments ?? []).map((p: any) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                      <div>
                        <p className="font-medium text-foreground">{formatDate(p.payment_date)}</p>
                        <p className="text-[11px] text-muted-foreground">{[p.payment_method, p.reference, p.account ? `from ${p.account.name}` : null].filter(Boolean).join(' · ')}</p>
                      </div>
                      <span className="flex items-center gap-1">
                        <span className="fin-num font-semibold">{formatMoney(p.amount)}</span>
                        {status !== 'Void' && (
                          <RowMenu
                            label={`Actions for payment of ${formatMoney(p.amount)}`}
                            items={[{ label: 'Reverse payment…', icon: Undo2, danger: true, onClick: () => setReversing({ kind: 'bill', id: p.id, amount: p.amount, payment_date: p.payment_date, payment_method: p.payment_method, reference: p.reference, account: p.account?.name ?? null, journalEntryId: p.journalEntryId ?? null, docRef: bill.ref_id ?? 'the bill', docBalance: bill.balance_due }) }]}
                          />
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {(credits.length > 0 || usedHere.length > 0) && (
              <section className="space-y-2 rounded-xl border bg-card p-4 shadow-xs">
                <h3 className="text-[15px] font-semibold">Supplier credits</h3>
                <SupplierCreditList credits={credits} billId={bill.id} flow={scFlow} />
                {usedHere.length > 0 && (
                  <>
                    <p className="pt-1 text-[11px] font-medium text-muted-foreground">Credit from other bills used here</p>
                    <SupplierCreditList credits={usedHere} billId={bill.id} flow={scFlow} />
                  </>
                )}
              </section>
            )}
          </div>

          <aside className="space-y-3">
            <BalanceHeroCard label={status === 'Void' ? 'Void' : 'Balance due'} amount={status === 'Void' ? 0 : balance} appliedPct={settledPct} appliedAmount={paid + credited} totalAmount={total} footerLeft={`Paid ${formatMoney(paid)}${credited ? ` · Credited ${formatMoney(credited)}` : ''}`} footerRight={`${settledPct}% settled`} />
            <SidePanelTabs tabs={[{ key: 'journal', label: 'Journal' }, { key: 'activity', label: 'Activity' }]} value={side} onChange={(k) => setSide(k as 'journal' | 'activity')}>
              {side === 'journal' ? (
                je ? (
                  <div className="space-y-2">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Posted when approved · {formatDate(je.entry_date)}</p>
                    <ul className="divide-y divide-border/60 rounded-lg border text-xs">
                      {(je.lines ?? []).map((l: any) => {
                        const dr = n(l.debit) > 0;
                        return (
                          <li key={l.id} className={cn('flex items-center justify-between gap-3 px-3 py-2', !dr && 'pl-6')}>
                            <span className="min-w-0"><span className="block truncate text-foreground">{l.account?.name ?? 'Account'}</span><span className="block truncate text-[11px] text-muted-foreground">{l.account?.account_code}</span></span>
                            <span className={cn('fin-num shrink-0 font-medium', dr ? TONE_CLASSES.positive.fg : TONE_CLASSES.negative.fg)}>{dr ? 'Dr' : 'Cr'} {formatMoney(dr ? l.debit : l.credit)}</span>
                          </li>
                        );
                      })}
                    </ul>
                    <Link to={`/finance/journal-entries/${je.id}`} className="inline-block text-xs font-medium hover:underline">Open {je.ref_id ?? 'journal entry'} →</Link>
                  </div>
                ) : (
                  <p className="py-4 text-center text-xs text-muted-foreground">{status === 'Draft' ? 'Approving posts Dr cost / Dr VAT input · Cr payable.' : 'No journal entry linked.'}</p>
                )
              ) : loadingActivity ? (
                <Skeleton className="h-24 w-full" />
              ) : activity.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">No activity recorded yet.</p>
              ) : (
                <ol className="space-y-2.5 text-xs">
                  {activity.map((a: BillActivity) => (
                    <li key={a.id}>
                      <p className="font-medium text-foreground">{ACTIVITY_LABEL[a.action] ?? a.action.replace(/_/g, ' ').toLowerCase()}{a.details.amount != null && <span className="fin-num font-normal"> · SAR {formatMoney(a.details.amount)}</span>}</p>
                      {a.details.reason && <p className="text-[11px] text-foreground">“{a.details.reason}”{a.details.reversal_entry ? ` · ${a.details.reversal_entry}` : ''}</p>}
                      <p className="text-[11px] text-muted-foreground">{formatDate(a.at)} {new Date(a.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}{a.by ? ` · ${a.by}` : ''}</p>
                    </li>
                  ))}
                </ol>
              )}
            </SidePanelTabs>
          </aside>
        </div>
      </div>

      <PayBillSheet bill={paying} onClose={() => setPaying(null)} />
      <SupplierCreditSheet bill={crediting} onOpenChange={(o) => !o && setCrediting(null)} />
      <ReversePaymentDialog payment={reversing} onClose={() => setReversing(null)} />
      {scFlow.sheets}
      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && !busy && setConfirm(null)}>
        <AlertDialogContent className="max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base">{confirm === 'approve' ? `Approve ${bill.ref_id}?` : `Void ${bill.ref_id}?`}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="text-xs text-muted-foreground">
                {confirm === 'approve'
                  ? 'It posts to the ledger (each line to its cost account, VAT to input VAT, the total to payables) and can then be paid.'
                  : paid > 0 || credited > 0
                    ? 'It has payments or supplier credit on it. Reverse the payments and take the credit back first — the server will refuse otherwise.'
                    : 'Its entry is reversed and nothing is owed any more.'}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          {confirm === 'void' && je && (
            <JournalLinesTable variant="preview" title="Will post (reversal)" lines={(je.lines ?? []).map((l: any) => ({ account: l.account, debit: l.credit, credit: l.debit }))} />
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy} className="h-8 text-xs">Cancel</AlertDialogCancel>
            <Button size="sm" variant={confirm === 'void' ? 'destructive' : 'default'} className={cn('h-8 gap-1.5 text-xs', confirm === 'approve' && 'bg-brand text-white hover:bg-brand-hover')} disabled={busy} onClick={() => confirm && run(confirm)}>
              {busy && <Loader2 className="size-3.5 animate-spin" />} {confirm === 'approve' ? 'Approve and post' : 'Void bill'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
}
