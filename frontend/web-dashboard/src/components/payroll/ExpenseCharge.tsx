import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Wallet } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useModuleEnabled } from '@/components/auth/RequireModule';
import { cur } from '@/lib/currency';
import { formatMoney } from '@/lib/finance/format';
import { monthLabel } from '@/lib/payroll';
import { authStore } from '@/store/authStore';
import { payrollService } from '@/services/payrollService';
import { ChargeSheet, type NewCharge } from './ChargeSheet';
import { Person } from './kit';

/** On an expense: take what the company paid from someone's salary. Admins only, as all of HR & Payroll. */
export function ExpenseCharge({ expense }: { expense: { id: string; ref: string; category: string; amount: number; date: string } }) {
  const on = useModuleEnabled('payroll') && authStore.getUser()?.role === 'Admin';
  const q = useQuery({ queryKey: ['payroll', 'expense-charge', expense.id], queryFn: () => payrollService.expenseCharge(expense.id), enabled: on, retry: false });
  const [sheet, setSheet] = useState<NewCharge | null>(null);
  if (!on || !q.data || expense.category === 'Salary') return null;
  const c = q.data.charge;
  return (
    <section className="rounded-2xl border bg-card p-5 text-xs text-foreground shadow-xs">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Wallet className="size-4 text-brand" /> Salary</h3>
      {c ? (
        <>
          <div className="flex items-center justify-between gap-3"><Person name={c.name} photo={c.photo} sub={c.reason} /><span className="text-right"><span className="fin-num block font-semibold">{formatMoney(c.taken)}</span><span className="text-[11px] text-muted-foreground">of {formatMoney(c.amount)} taken</span></span></div>
          <p className="mt-3 text-muted-foreground">{c.stopped ? 'Stopped: nothing more is taken.' : c.remaining <= 0 ? 'All of it is taken.' : `Next: ${cur()} ${formatMoney(Math.min(c.installment, c.remaining))} from the ${monthLabel(c.next_month!)} salary.`} <Link to="/payroll/loans?show=charges" className="font-medium text-foreground underline underline-offset-2">Fines & charges</Link></p>
        </>
      ) : (
        <>
          <p className="mb-3 text-muted-foreground">If someone has to pay this back, such as a driver&apos;s traffic fine, take it from their salary.</p>
          <Button variant="outline" size="sm" className="h-8 w-full text-xs" onClick={() => setSheet({ expense: { id: expense.id, ref: expense.ref, amount: expense.amount }, reason: `${expense.category} ${expense.ref}`, date: expense.date, employee_id: q.data.suggested_employee_id, next_pay: q.data.next_pay })}>Take this from a salary</Button>
        </>
      )}
      <ChargeSheet open={sheet} onClose={() => setSheet(null)} />
    </section>
  );
}
