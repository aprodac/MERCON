import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AccountingPeriod } from '@mercon/shared-types';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FixLink } from '@/components/finance/kit/FixLink';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { payFromOptions } from '@/lib/expenses/expenseForm';
import { todayIso } from '@/lib/expenses/expenseMeta';
import { cn } from '@/lib/utils';
import { financeService } from '@/services/financeService';

export const fieldLabel = 'text-[11px] font-medium text-muted-foreground';

/** The bank or cash account and the day money left, with what stops it being saved. */
export function usePaidFrom(open: boolean, cash = false) {
  const banks = useQuery({ queryKey: ['bank-accounts'], queryFn: () => financeService.getBankAccounts(), enabled: open });
  const periods = useQuery({ queryKey: ['accountingPeriods'], queryFn: () => financeService.getAccountingPeriods(), enabled: open });
  const options = useMemo(() => payFromOptions((banks.data?.data ?? []) as any[]), [banks.data]);
  const [date, setDate] = useState(todayIso());
  const [account, setAccount] = useState('');
  useEffect(() => { if (open) { setDate(todayIso()); setAccount(''); } }, [open]);
  useEffect(() => { if (open && !account && options.length) setAccount((options.find((p) => p.is_cash === cash) ?? options[0]).accountId); }, [open, account, options, cash]);
  const periodOpen = !periods.data || ((periods.data.data ?? []) as AccountingPeriod[]).some((p) => p.status === 'Open' && String(p.start_date).slice(0, 10) <= date && date <= String(p.end_date).slice(0, 10));
  return { options, date, setDate, account, setAccount, periodOpen, none: banks.isSuccess && options.length === 0, chosen: options.find((p) => p.accountId === account), ok: !!account && !!date && periodOpen };
}

export function PaidFromFields({ from, id, dateLabel = 'Paid on' }: { from: ReturnType<typeof usePaidFrom>; id: string; dateLabel?: string }) {
  return (
    <>
      <div className="space-y-1">
        <Label className={fieldLabel}>Paid from</Label>
        <Select value={from.account || undefined} onValueChange={(v) => v && from.setAccount(v)}>
          <SelectTrigger className="h-9 w-full text-xs" aria-label="Paid from"><SelectValue placeholder="Bank or cash…">{from.chosen?.name}</SelectValue></SelectTrigger>
          <SelectContent>{from.options.map((p) => <SelectItem key={p.accountId} value={p.accountId} className="text-xs">{p.name} <span className="text-muted-foreground">· {p.is_cash ? 'cash' : 'bank'}</span></SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${id}-on`} className={fieldLabel}>{dateLabel}</Label>
        <Input id={`${id}-on`} type="date" value={from.date} onChange={(e) => from.setDate(e.target.value)} className="h-9 text-sm" />
      </div>
      {(!from.periodOpen || from.none) && (
        <div className="col-span-2 space-y-1 text-xs">
          {!from.periodOpen && <p className={TONE_CLASSES.negative.fg}>This date is not in an open accounting period.<FixLink to="/finance/periods" label="Open one" refresh="accountingPeriods" /></p>}
          {from.none && <p className={cn(TONE_CLASSES.warning.fg)}>There is no bank or cash account yet.<FixLink to="/finance/bank-accounts" label="Add one" refresh="bank-accounts" /></p>}
        </div>
      )}
    </>
  );
}
