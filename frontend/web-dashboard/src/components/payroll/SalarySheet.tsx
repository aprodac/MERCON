import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Loader2, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { payrollService, type Employee, type EmployeeSalary, type SalaryTemplate } from '@/services/payrollService';
import { fail, packageDraft, packageValues, usePayrollInvalidation, type PackageDraft } from '@/lib/payroll';
import { PackageFields } from './PackageFields';

/** Set the salary of one or many people from a day. For one person, their history is below. */
export function SalarySheet({ people, today, templates, onClose }: { people: Employee[] | null; today: string; templates: SalaryTemplate[]; onClose: () => void }) {
  const invalidate = usePayrollInvalidation();
  const one = people?.length === 1 ? people[0] : null;
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  const [draft, setDraft] = useState<PackageDraft>(packageDraft());
  const [from, setFrom] = useState(firstOfMonth);
  const [editing, setEditing] = useState<EmployeeSalary | null>(null);
  const [removing, setRemoving] = useState<EmployeeSalary | null>(null);
  const key = people?.map((p) => p.id).join();
  const fresh = () => {
    setEditing(null);
    setDraft(packageDraft(one?.salary));
    // A first salary runs from the day they joined, so the first month is complete
    setFrom(one && !one.salaries.length && one.joining_date ? one.joining_date : firstOfMonth);
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(fresh, [key]);

  const save = useMutation({
    mutationFn: async () => {
      const b = packageValues(draft);
      if (editing) await payrollService.updateSalary(one!.id, editing.id, b);
      else if (one) await payrollService.addSalary(one.id, { ...b, effective_from: from });
      else await payrollService.bulkSalary({ ...b, effective_from: from, employee_ids: people!.map((p) => p.id) });
    },
    onSuccess: () => { toast.success(one ? 'Salary saved' : `Salary saved for ${people!.length} people`); invalidate(); onClose(); },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: () => payrollService.deleteSalary(one!.id, removing!.id),
    onSuccess: () => { toast.success('Salary removed'); setRemoving(null); fresh(); invalidate(); },
    onError: fail,
  });
  const raise = !!one?.salary && !editing;

  return (
    <Sheet open={people !== null} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">{one ? one.name : `Set salary for ${people?.length ?? 0} people`}</SheetTitle>
          <SheetDescription className="text-xs">{one ? [one.ref_id, one.job_title].filter(Boolean).join(' · ') : people?.map((p) => p.name).join(', ')}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{editing ? `Correct the salary from ${formatDate(editing.effective_from)}` : raise ? 'New salary (raise or change)' : 'Salary'}</h3>
              {templates.length > 0 && (
                <Select value="" onValueChange={(id) => { const t = templates.find((x) => x.id === id); if (t) setDraft(packageDraft(t)); }}>
                  <SelectTrigger className="h-8 w-44 text-xs" aria-label="Fill from a preset"><SelectValue placeholder="Fill from a preset…" /></SelectTrigger>
                  <SelectContent>{templates.map((t) => <SelectItem key={t.id} value={t.id} className="text-xs">{t.name}</SelectItem>)}</SelectContent>
                </Select>
              )}
            </div>
            <PackageFields draft={draft} onChange={setDraft} />
            {!editing && (
              <div className="space-y-1">
                <Label htmlFor="salary-from" className="text-[11px] font-medium text-muted-foreground">Starts on</Label>
                <Input id="salary-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-44 text-sm" />
                {(raise || !one) && <p className="text-[11px] text-muted-foreground">The salary before it stops the day before. Months already paid keep the old one.</p>}
              </div>
            )}
          </section>
          {one && one.salaries.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">History</h3>
              <ul className="divide-y rounded-lg border">
                {one.salaries.map((s) => (
                  <li key={s.id} className="flex items-center gap-2 px-3 py-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 font-medium">
                        {formatDate(s.effective_from)} – {s.effective_to ? formatDate(s.effective_to) : 'now'}
                        {one.salary?.id === s.id && <Chip tone="positive" size="sm">Current</Chip>}
                        {s.effective_from > today && <Chip tone="info" size="sm">Planned</Chip>}
                      </p>
                      <p className="text-[11px] text-muted-foreground">Basic {formatMoney(s.base_salary)} · allowances {formatMoney(s.allowances)}{s.fixed_deduction > 0 && ` · taken off ${formatMoney(s.fixed_deduction)}`}</p>
                    </div>
                    <span className="fin-num font-semibold">{formatMoney(s.monthly_total)}</span>
                    <Button variant="ghost" size="icon" className="size-7" aria-label="Correct this salary" onClick={() => { setEditing(s); setDraft(packageDraft(s)); }}><Pencil className="size-3.5" /></Button>
                    <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-chip-negative-fg" aria-label="Remove this salary" onClick={() => setRemoving(s)}><Trash2 className="size-3.5" /></Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t p-4">
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={editing ? fresh : onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!(Number(draft.base_salary) > 0) || (!editing && !from) || save.isPending} onClick={() => save.mutate()}>
            {save.isPending && <Loader2 className="size-3.5 animate-spin" />} Save salary
          </Button>
        </SheetFooter>
        <ConfirmModal isOpen={!!removing} onClose={() => setRemoving(null)} onConfirm={() => remove.mutate()} isLoading={remove.isPending} variant="destructive" title="Remove this salary?" confirmLabel="Remove" description="The salary before it carries on in its place. Months already approved don’t change." />
      </SheetContent>
    </Sheet>
  );
}
