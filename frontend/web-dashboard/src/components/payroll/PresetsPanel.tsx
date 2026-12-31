import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatMoney } from '@/lib/finance/format';
import { payrollService, type SalaryTemplate } from '@/services/payrollService';
import { fail, packageDraft, packageTotal, packageValues, usePayrollInvalidation } from '@/lib/payroll';
import { PackageFields } from './PackageFields';

/** Named salaries ("Heavy driver", "Office staff") to fill the form from. Changing one changes nobody's salary. */
export function PresetsPanel({ templates }: { templates: SalaryTemplate[] }) {
  const invalidate = usePayrollInvalidation();
  const [open, setOpen] = useState<SalaryTemplate | 'new' | null>(null);
  const [name, setName] = useState('');
  const [draft, setDraft] = useState(packageDraft());
  const edit = (t: SalaryTemplate | 'new') => { setOpen(t); setName(t === 'new' ? '' : t.name); setDraft(packageDraft(t === 'new' ? null : t)); };
  const save = useMutation({
    mutationFn: () => payrollService.saveTemplate(open && open !== 'new' ? open.id : null, { name, ...packageValues(draft) }),
    onSuccess: () => { toast.success('Preset saved'); invalidate(); setOpen(null); },
    onError: fail,
  });
  const remove = useMutation({ mutationFn: payrollService.deleteTemplate, onSuccess: () => { toast.success('Preset removed'); invalidate(); }, onError: fail });
  return (
    <div className="p-4 text-xs">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-muted-foreground">A preset fills the salary form for you. Changing it later does not change anyone&apos;s salary.</p>
        <Button variant="outline" size="sm" className="h-8 shrink-0 gap-1.5 text-xs" onClick={() => edit('new')}><Plus className="size-3.5" /> New preset</Button>
      </div>
      {templates.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">No presets yet. For example “Heavy driver” or “Office staff”.</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {templates.map((t) => (
            <li key={t.id} className="flex items-center gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-foreground">{t.name}</p>
                <p className="text-[11px] text-muted-foreground">
                  {[['Basic', t.base_salary], ['housing', t.housing_allowance], ['transport', t.transport_allowance], ['food', t.food_allowance], ['other', t.other_allowance], ['taken off', t.fixed_deduction]].filter(([, v]) => Number(v) > 0).map(([l, v]) => `${l} ${formatMoney(v)}`).join(' · ')}
                </p>
              </div>
              <span className="fin-num font-semibold">{formatMoney(packageTotal(t))}</span>
              <Button variant="ghost" size="icon" className="size-7" aria-label={`Change ${t.name}`} onClick={() => edit(t)}><Pencil className="size-3.5" /></Button>
              <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-chip-negative-fg" aria-label={`Remove ${t.name}`} disabled={remove.isPending} onClick={() => remove.mutate(t.id)}><Trash2 className="size-3.5" /></Button>
            </li>
          ))}
        </ul>
      )}
      <Sheet open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b p-5 pr-14">
            <SheetTitle className="text-base">{open === 'new' ? 'New preset' : 'Change preset'}</SheetTitle>
            <SheetDescription className="text-xs">A salary you give to several people.</SheetDescription>
          </SheetHeader>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
            <div className="space-y-1">
              <Label htmlFor="preset-name" className="text-[11px] font-medium text-muted-foreground">Name</Label>
              <Input id="preset-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Heavy driver" className="h-9 text-sm" />
            </div>
            <PackageFields id="preset" draft={draft} onChange={setDraft} />
          </div>
          <SheetFooter className="flex-row justify-end gap-2 border-t p-4">
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => setOpen(null)}>Cancel</Button>
            <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!name.trim() || !(Number(draft.base_salary) > 0) || save.isPending} onClick={() => save.mutate()}>
              {save.isPending && <Loader2 className="size-3.5 animate-spin" />} Save preset
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}
