/**
 * The driver's trip kanakku on the trip page: cash advance given, bata, what the driver spent on
 * the road (from the advance or their own money), and the balance to collect from or pay the
 * driver. Figures come from GET /trips/:id/kanakku.
 */
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { BATA_CATEGORY } from '@mercon/shared-types';
import { CalendarDays, HandCoins, Plus, Scale, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { WhatsAppIcon } from '@/components/ui/whatsapp-icon';
import { kanakkuMoney, kanakkuService, kanakkuText, type TripKanakku } from '@/services/kanakkuService';
import { financeService } from '@/services/financeService';
import { expenseService } from '@/services/expenseService';
import { whatsAppLink } from '@/lib/share';
import { cn } from '@/lib/utils';

const PAID_BY: Record<TripKanakku['lines'][number]['paid_by'], { label: string; cls: string }> = {
  advance: { label: 'Driver · from advance', cls: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300' },
  own: { label: 'Driver · own money', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300' },
  office: { label: 'Office', cls: 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-900 dark:text-slate-300' },
};

const today = () => new Date().toISOString().slice(0, 10);
const errMsg = (e: any, fallback: string) => e?.response?.data?.error?.message || (typeof e?.response?.data?.error === 'string' ? e.response.data.error : null) || fallback;

export function TripKanakkuCard({ tripId, driverPhone, financeEnabled = true }: { tripId: string; driverPhone?: string | null; financeEnabled?: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const key = ['trip-kanakku', tripId];
  const { data: k, isLoading } = useQuery({ queryKey: key, queryFn: () => kanakkuService.trip(tripId) });
  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [bataOpen, setBataOpen] = useState(false);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: ['trip', tripId] });
    queryClient.invalidateQueries({ queryKey: ['expenses'] });
    queryClient.invalidateQueries({ queryKey: ['advances'] });
  };

  const offset = useMutation({
    mutationFn: () => kanakkuService.offset(tripId),
    onSuccess: (r) => {
      refresh();
      toast.success(r.result.offset > 0 ? `${r.result.offset} expense${r.result.offset === 1 ? '' : 's'} paid from the advance` : 'Nothing could be paid from the advance');
    },
    onError: (e) => toast.error(errMsg(e, 'Could not settle')),
  });

  if (isLoading || !k) {
    return <div className="h-40 animate-pulse rounded-2xl border border-black/[0.06] bg-white dark:border-white/10 dark:bg-slate-900" />;
  }
  if (!k.trip.driverId) return null;

  const m = (v: number) => kanakkuMoney(v, k.currency);
  const b = k.totals.balance;
  const canOffset = k.totals.own_money > 0.005 && k.totals.with_driver > 0.005;
  const shareHref = whatsAppLink(driverPhone ?? '', kanakkuText(k));

  return (
    <div className="rounded-2xl border border-black/[0.06] bg-white shadow-sm dark:border-white/10 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] px-4 py-3 dark:border-white/10">
        <div className="flex items-center gap-2">
          <Wallet className="size-4 text-violet-600" />
          <h3 className="text-sm font-semibold">Driver kanakku</h3>
          {k.trip.driver_name && <span className="text-xs text-muted-foreground">· {k.trip.driver_name}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {financeEnabled && (
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setAdvanceOpen(true)}>
              <HandCoins className="mr-1 size-3.5" /> Give advance
            </Button>
          )}
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setBataOpen(true)}>
            <CalendarDays className="mr-1 size-3.5" /> Add bata
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            onClick={() => navigate(`/expenses/new?trip=${tripId}&paid_by=driver&back=${encodeURIComponent(`/trips/${tripId}`)}`)}
          >
            <Plus className="mr-1 size-3.5" /> Driver expense
          </Button>
          {canOffset && (
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={offset.isPending} onClick={() => offset.mutate()}>
              <Scale className="mr-1 size-3.5" /> Pay own money from advance
            </Button>
          )}
          <a href={shareHref} target="_blank" rel="noreferrer" className="inline-flex h-7 items-center rounded-md border px-2 text-xs font-medium hover:bg-muted">
            <WhatsAppIcon className="mr-1 size-3.5" /> Share
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-px bg-black/[0.04] sm:grid-cols-5 dark:bg-white/5">
        <Figure label="Advance given" value={m(k.totals.advance_given)} />
        <Figure label="Spent by driver" value={m(k.totals.driver_spend)} hint={k.totals.bata > 0 ? `bata ${m(k.totals.bata)}` : undefined} />
        <Figure label="Cash with driver" value={m(k.totals.with_driver)} hint={k.totals.settled > 0.005 ? `${m(k.totals.settled)} returned` : undefined} />
        <Figure label="Driver's own money" value={m(k.totals.own_money)} hint="owed back" />
        <Figure
          label="Balance"
          value={b > 0.005 ? `Collect ${m(b)}` : b < -0.005 ? `Pay ${m(-b)}` : 'Settled'}
          tone={b > 0.005 ? 'collect' : b < -0.005 ? 'pay' : 'ok'}
        />
      </div>

      <div className="space-y-2 px-4 py-3">
        <p className="text-xs text-muted-foreground">
          {k.bata.rate != null ? (
            <>
              Bata: {k.bata.days} day{k.bata.days === 1 ? '' : 's'} × {m(k.bata.rate)} ({k.bata.rate_source === 'driver' ? "driver's rate" : 'company rate'}) = <strong className="text-foreground">{m(k.bata.suggested ?? 0)}</strong>
              {' · '}recorded {m(k.bata.recorded)}
            </>
          ) : (
            <>No bata rate set. Set one on the driver, or the company rate in Settings.</>
          )}
        </p>
        {k.lines.length > 0 ? (
          <table className="w-full text-xs">
            <tbody>
              {k.lines.map((l) => (
                <tr key={l.id} className="border-t border-black/[0.04] dark:border-white/5">
                  <td className="py-1.5 pr-2 text-muted-foreground">{new Date(l.expense_date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</td>
                  <td className="py-1.5 pr-2">
                    <button type="button" className="hover:underline" onClick={() => navigate(`/expenses/${l.id}`)}>{l.category}</button>
                    {l.description && <span className="text-muted-foreground"> · {l.description}</span>}
                  </td>
                  <td className="py-1.5 pr-2">
                    <span className={cn('rounded-full border px-1.5 py-0.5 text-[10px] font-medium', PAID_BY[l.paid_by].cls)}>
                      {PAID_BY[l.paid_by].label}
                      {l.paid_by === 'own' && l.status === 'Pending' ? ' · to pay' : ''}
                    </span>
                  </td>
                  <td className="py-1.5 text-right font-medium tabular-nums">{m(l.amount)}</td>
                </tr>
              ))}
              <tr className="border-t border-black/[0.08] font-semibold dark:border-white/10">
                <td colSpan={3} className="py-1.5">Trip costs (office {m(k.totals.office_paid)} + driver {m(k.totals.driver_spend)})</td>
                <td className="py-1.5 text-right tabular-nums">{m(k.totals.trip_costs)}</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <p className="text-xs text-muted-foreground">No costs on this trip yet.</p>
        )}
        <p className="text-xs text-muted-foreground">
          Freight {m(k.freight.billing + k.freight.charges)} − driver pay {m(k.freight.driver_pay)} − costs {m(k.totals.trip_costs)} ={' '}
          <strong className={k.freight.margin < 0 ? 'text-rose-600' : 'text-emerald-700 dark:text-emerald-400'}>{m(k.freight.margin)}</strong> left on this trip.
        </p>
        {b > 0.005 && k.advances.length > 0 && (
          <p className="text-[11px] text-muted-foreground">
            When the driver hands back the cash, record it on the advance (Finance → Advances → {k.advances[0].ref_id} → Return), or Driver Pay takes it off their trip pay.
          </p>
        )}
      </div>

      {advanceOpen && <GiveAdvanceDialog k={k} onClose={() => setAdvanceOpen(false)} onDone={refresh} />}
      {bataOpen && <AddBataDialog k={k} onClose={() => setBataOpen(false)} onDone={refresh} />}
    </div>
  );
}

function Figure({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'collect' | 'pay' | 'ok' }) {
  return (
    <div className="bg-white px-4 py-2.5 dark:bg-slate-900">
      <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div
        className={cn(
          'text-sm font-semibold tabular-nums',
          tone === 'collect' && 'text-amber-700 dark:text-amber-400',
          tone === 'pay' && 'text-rose-600',
          tone === 'ok' && 'text-emerald-700 dark:text-emerald-400',
        )}
      >
        {value}
      </div>
      {hint && <div className="text-[10px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

function GiveAdvanceDialog({ k, onClose, onDone }: { k: TripKanakku; onClose: () => void; onDone: () => void }) {
  const { data: banks } = useQuery({ queryKey: ['bankAccounts'], queryFn: () => financeService.getBankAccounts() });
  const accounts = banks?.data ?? [];
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [accountId, setAccountId] = useState('');
  const [memo, setMemo] = useState('');
  useEffect(() => {
    if (!accountId && accounts.length > 0) setAccountId((accounts.find((a) => a.is_cash) ?? accounts[0]).accountId);
  }, [accounts, accountId]);

  const save = useMutation({
    mutationFn: () =>
      financeService.createAdvance({
        party_type: 'Employee',
        party_id: k.trip.driverId,
        direction: 'Paid',
        amount: Number(amount),
        advance_date: date,
        accountId,
        memo: memo || `Trip ${k.trip.ref_id ?? ''} advance`,
        trip_id: k.trip.id,
      } as any),
    onSuccess: () => {
      toast.success('Advance recorded');
      onDone();
      onClose();
    },
    onError: (e) => toast.error(errMsg(e, 'Could not record the advance')),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Give advance to {k.trip.driver_name ?? 'driver'}</DialogTitle>
          <DialogDescription>Cash for diesel, toll and bata on trip {k.trip.ref_id}.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="adv-amount" className="text-xs">Amount ({k.currency})</Label>
            <Input id="adv-amount" type="number" min={0} inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="adv-date" className="text-xs">Date</Label>
            <Input id="adv-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Paid from</Label>
            {accounts.length === 0 ? (
              <p className="text-xs text-rose-600">Add a bank or cash account first (Finance → Bank &amp; cash).</p>
            ) : (
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Choose account" /></SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.accountId}>{a.account?.name ?? a.bank_name ?? (a.is_cash ? 'Cash' : 'Bank')}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="adv-memo" className="text-xs">Note (optional)</Label>
            <Input id="adv-memo" value={memo} onChange={(e) => setMemo(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!(Number(amount) > 0) || !accountId || !date || save.isPending} onClick={() => save.mutate()}>Save advance</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AddBataDialog({ k, onClose, onDone }: { k: TripKanakku; onClose: () => void; onDone: () => void }) {
  const [days, setDays] = useState(String(k.bata.days));
  const [rate, setRate] = useState(k.bata.rate != null ? String(k.bata.rate) : '');
  const amount = Math.round(Number(days) * Number(rate) * 100) / 100;
  const openAdvance = k.advances.find((a) => a.remaining >= amount - 0.005 && a.status !== 'Void' && a.remaining > 0);
  const [from, setFrom] = useState<string>(openAdvance ? openAdvance.id : 'own');
  useEffect(() => {
    if (from !== 'own' && from !== 'office' && !k.advances.some((a) => a.id === from && a.remaining >= amount - 0.005)) setFrom(openAdvance ? openAdvance.id : 'own');
  }, [amount]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: () =>
      expenseService.create({
        category: BATA_CATEGORY,
        trip_id: k.trip.id,
        amount,
        expense_date: today(),
        description: `${days} day${Number(days) === 1 ? '' : 's'} × ${rate}`,
        paid_by_driver: true,
        ...(from === 'own' ? { status: 'Pending' as const, advance_id: null } : { advance_id: from }),
      }),
    onSuccess: () => {
      toast.success('Bata recorded');
      onDone();
      onClose();
    },
    onError: (e) => toast.error(errMsg(e, 'Could not record the bata')),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Bata for trip {k.trip.ref_id}</DialogTitle>
          <DialogDescription>Days on the road × the driver's daily rate.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="bata-days" className="text-xs">Days</Label>
            <Input id="bata-days" type="number" min={0} step="0.5" value={days} onChange={(e) => setDays(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="bata-rate" className="text-xs">Rate per day ({k.currency})</Label>
            <Input id="bata-rate" type="number" min={0} value={rate} onChange={(e) => setRate(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">How the driver got it</Label>
          <Select value={from} onValueChange={setFrom}>
            <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              {k.advances.filter((a) => a.remaining > 0).map((a) => (
                <SelectItem key={a.id} value={a.id} disabled={a.remaining < amount - 0.005}>
                  Kept from advance {a.ref_id} ({kanakkuMoney(a.remaining, k.currency)} left)
                </SelectItem>
              ))}
              <SelectItem value="own">Not paid yet — owed to the driver</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <p className="text-sm">Bata: <strong>{kanakkuMoney(Number.isFinite(amount) ? amount : 0, k.currency)}</strong></p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!(amount > 0) || save.isPending} onClick={() => save.mutate()}>Save bata</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
