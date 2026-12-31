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
import { cur } from '@/lib/currency';
import { Legend, PartsBar, payParts } from './kit';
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
    <div className="text-xs">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {templates.map((t) => (
          <div key={t.id} className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-semibold text-foreground">{t.name}</p>
              <span className="-mr-1.5 -mt-1 flex">
                <Button variant="ghost" size="icon" className="size-7" aria-label={`Change ${t.name}`} onClick={() => edit(t)}><Pencil className="size-3.5" /></Button>
                <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-chip-negative-fg" aria-label={`Remove ${t.name}`} disabled={remove.isPending} onClick={() => remove.mutate(t.id)}><Trash2 className="size-3.5" /></Button>
              </span>
            </div>
            <p><span className="mr-1 text-[11px] text-muted-foreground">{cur()}</span><span className="fin-num text-xl font-semibold">{formatMoney(packageTotal(t))}</span><span className="text-[11px] text-muted-foreground"> a month</span></p>
            <PartsBar parts={payParts(t)} />
            <Legend values parts={payParts(t).filter((x) => x.value > 0)} />
          </div>
        ))}
        <button type="button" onClick={() => edit('new')} className="flex min-h-36 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed p-4 text-center text-muted-foreground outline-none transition hover:border-brand hover:text-brand focus-visible:ring-2 focus-visible:ring-ring">
          <Plus className="size-5" /><span className="font-medium">New preset</span>
          <span className="max-w-52 text-[11px]">For example “Heavy driver”. It fills the salary form; changing it later changes nobody&apos;s salary.</span>
        </button>
      </div>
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
