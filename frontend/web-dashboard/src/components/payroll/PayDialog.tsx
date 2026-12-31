import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { cur } from '@/lib/currency';
import { formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';
import { payrollService, type PayrollItem, type PayrollRunDetail } from '@/services/payrollService';
import { fail, monthLabel } from '@/lib/payroll';
import { PaidFromFields, fieldLabel, usePaidFrom } from './PaidFrom';

/** Record paying the chosen people, or the month's GOSI. */
export function PayDialog({ run, what, onClose, onPaid }: { run: PayrollRunDetail; what: PayrollItem[] | 'GOSI' | null; onClose: () => void; onPaid: (r: PayrollRunDetail) => void }) {
  const open = what !== null;
  const [reference, setReference] = useState('');
  const people = Array.isArray(what) ? what : [];
  const allCash = people.length > 0 && people.every((p) => p.pay_method === 'Cash');
  const from = usePaidFrom(open, allCash);
  useEffect(() => { if (open) setReference(''); }, [open]);

  const amount = what === 'GOSI' ? run.items.filter((i) => i.included).reduce((t, i) => t + i.gosi_employee + i.gosi_employer, 0) : people.reduce((t, i) => t + i.net, 0);
  const mixed = people.length > 0 && !allCash && people.some((p) => p.pay_method === 'Cash');
  const noIban = from.chosen && !from.chosen.is_cash ? people.filter((p) => p.pay_method === 'Bank' && !p.has_iban) : [];

  const pay = useMutation({
    mutationFn: () => payrollService.pay(run.id, { kind: what === 'GOSI' ? 'GOSI' : 'Salary', item_ids: what === 'GOSI' ? undefined : people.map((p) => p.id), payment_account_id: from.account, paid_date: from.date, reference: reference.trim() || null }),
    onSuccess: (r) => { toast.success(`${cur()} ${formatMoney(amount)} recorded as paid`); onPaid(r); onClose(); },
    onError: fail,
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !pay.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{what === 'GOSI' ? 'Pay GOSI' : `Pay ${people.length} ${people.length === 1 ? 'person' : 'people'}`}</DialogTitle>
          <DialogDescription className="text-xs">{monthLabel(run.month)}. This records the payment; send the money from your bank yourself.</DialogDescription>
        </DialogHeader>
        <p className="fin-num text-2xl font-semibold"><span className="mr-1 text-sm font-medium text-muted-foreground">{cur()}</span>{formatMoney(amount)}</p>
        <div className="grid grid-cols-2 gap-3">
          <PaidFromFields from={from} id="payroll-paid" />
          <div className="col-span-2 space-y-1">
            <Label htmlFor="payroll-ref" className={fieldLabel}>Reference</Label>
            <Input id="payroll-ref" value={reference} maxLength={80} onChange={(e) => setReference(e.target.value)} placeholder="Transfer number, as on the bank statement" className="h-9 text-sm" />
          </div>
        </div>
        <div className={cn('space-y-1 text-xs', TONE_CLASSES.warning.fg)}>
          {mixed && <p>Some of these people are paid in cash. Pay bank and cash people separately so your bank balance stays right.</p>}
          {noIban.length > 0 && <p>No IBAN: {noIban.map((p) => p.name).join(', ')}.</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={pay.isPending}>Cancel</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!from.ok || pay.isPending} onClick={() => pay.mutate()}>
            {pay.isPending && <Loader2 className="size-3.5 animate-spin" />} Record payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
