import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cur } from '@/lib/currency';
import { formatMoney } from '@/lib/finance/format';
import { packageTotal, packageValues, type PackageDraft } from '@/lib/payroll';
import type { PayPackageFields } from '@/services/payrollService';

/** The parts of a monthly salary, with their total. */
export function PackageFields({ draft, onChange, id = 'pkg' }: { draft: PackageDraft; onChange: (d: PackageDraft) => void; id?: string }) {
  const field = (k: keyof PayPackageFields, label: string, hint?: string) => (
    <div className="space-y-1">
      <Label htmlFor={`${id}-${k}`} className="text-[11px] font-medium text-muted-foreground">{label}</Label>
      <Input id={`${id}-${k}`} type="number" inputMode="decimal" min={0} step="0.01" placeholder="0.00" value={draft[k]} onChange={(e) => onChange({ ...draft, [k]: e.target.value })} className="fin-num h-9 text-right text-sm" />
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {field('base_salary', 'Basic salary')}
        {field('housing_allowance', 'Housing')}
        {field('transport_allowance', 'Transport')}
        {field('food_allowance', 'Food')}
        {field('other_allowance', 'Other allowances')}
        {field('fixed_deduction', 'Taken off every month', 'For example a loan or a phone')}
      </div>
      <p className="flex items-baseline justify-between rounded-lg bg-muted/50 px-3 py-2 text-xs">
        <span className="text-muted-foreground">Salary per month</span>
        <span className="fin-num text-sm font-semibold">{cur()} {formatMoney(packageTotal(packageValues(draft)))}</span>
      </p>
    </div>
  );
}
