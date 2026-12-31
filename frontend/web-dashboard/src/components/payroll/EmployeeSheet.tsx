import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FileText, Loader2, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { GOSI_TYPES, GOSI_TYPE_LABEL } from '@mercon/shared-types';

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { resolveFileUrl } from '@/lib/documents';
import { formatMoney } from '@/lib/finance/format';
import { cur } from '@/lib/currency';
import { payrollService, type Employee, type EmployeeInput } from '@/services/payrollService';
import { fail, usePayrollInvalidation } from '@/lib/payroll';

const EMPTY: EmployeeInput = {
  full_name: '', full_name_ar: null, phone: null, email: null, job_title: null, department: null, nationality: null, joining_date: null, leaving_date: null,
  gosi_type: 'Expat', id_number: null, id_expiry: null, passport_number: null, passport_expiry: null, pay_method: 'Bank', bank_name: null, iban: null, notes: null,
};
const toForm = (e: Employee): EmployeeInput => ({
  ...(Object.fromEntries((Object.keys(EMPTY) as (keyof EmployeeInput)[]).map((k) => [k, e[k]])) as unknown as EmployeeInput),
  full_name: e.name,
});

const GROUP = 'space-y-3 border-t pt-4 first:border-t-0 first:pt-0';

/** Add or edit one person. A driver's name and phone come from the driver record. */
export function EmployeeSheet({ employee, onClose, departments }: { employee: Employee | 'new' | null; onClose: () => void; departments: string[] }) {
  const invalidate = usePayrollInvalidation();
  const queryClient = useQueryClient();
  const isNew = employee === 'new';
  const e = employee && employee !== 'new' ? employee : null;
  const [form, setForm] = useState<EmployeeInput>(EMPTY);
  const [removing, setRemoving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const key = isNew ? 'new' : e?.id;
  // Only when another person opens: a refetch must not wipe what is being typed
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setForm(e ? toForm(e) : EMPTY); setRemoving(false); }, [key]);

  const save = useMutation({
    mutationFn: () => (e ? payrollService.updateEmployee(e.id, form) : payrollService.createEmployee(form)),
    onSuccess: () => { toast.success(isNew ? `${form.full_name} added` : 'Saved'); invalidate(); onClose(); },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: () => payrollService.deleteEmployee(e!.id),
    onSuccess: () => { toast.success(`${e!.name} removed from the list`); invalidate(); onClose(); },
    onError: (err) => { setRemoving(false); fail(err); },
  });
  const files = useMutation({
    mutationFn: async (f: { add?: File[]; remove?: string }) => {
      if (f.remove) await payrollService.deleteFile(e!.id, f.remove);
      for (const x of f.add ?? []) await payrollService.addFile(e!.id, x);
    },
    onError: fail,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['payroll', 'employees'] }),
  });

  const set = <K extends keyof EmployeeInput>(k: K, v: EmployeeInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const field = (k: Exclude<keyof EmployeeInput, 'gosi_type' | 'pay_method'>, label: string, o: { type?: string; hint?: string; disabled?: boolean; list?: string; dir?: string; className?: string } = {}) => (
    <div className={`space-y-1 ${o.className ?? ''}`}>
      <Label htmlFor={`emp-${k}`} className="text-[11px] font-medium text-muted-foreground">{label}</Label>
      <Input id={`emp-${k}`} type={o.type ?? 'text'} dir={o.dir} list={o.list} disabled={o.disabled} value={form[k] ?? ''} onChange={(ev) => set(k, (ev.target.value || (k === 'full_name' ? '' : null)) as never)} className="h-9 text-sm" />
      {o.hint && <p className="text-[11px] text-muted-foreground">{o.hint}</p>}
    </div>
  );

  return (
    <Sheet open={employee !== null} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[600px]">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">{isNew ? 'Add employee' : e?.name}</SheetTitle>
          <SheetDescription className="text-xs">
            {isNew ? 'No login is needed. Drivers are added with “Add drivers” so nothing is typed twice.' : (
              <>
                {e?.ref_id} · {e?.salary ? `${cur()} ${formatMoney(e.salary.monthly_total)} a month` : 'No salary yet'}{' · '}
                <Link to={`/payroll/salaries?person=${e?.id}`} className="font-medium underline underline-offset-2">Salary</Link>
                {e?.driver_id && !e.driver_removed && <>{' · '}<Link to={`/drivers/${e.driver_id}`} className="font-medium underline underline-offset-2">Driver record</Link></>}
              </>
            )}
          </SheetDescription>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <section className={GROUP}>
            <div className="grid grid-cols-2 gap-3">
              {field('full_name', 'Full name', { disabled: !!e?.driver_id, hint: e?.driver_id ? 'Change it on the driver record' : undefined })}
              {field('full_name_ar', 'Name in Arabic', { dir: 'rtl', hint: 'Printed on the payslip' })}
              {field('job_title', 'Job')}
              {field('department', 'Department', { list: 'emp-departments' })}
              <datalist id="emp-departments">{departments.map((d) => <option key={d} value={d} />)}</datalist>
              {field('phone', 'Phone', { type: 'tel', disabled: !!e?.driver_id })}
              {field('email', 'Email', { type: 'email' })}
              {field('joining_date', 'Joined on', { type: 'date', hint: 'The first month is paid from this day' })}
              {field('leaving_date', 'Last day', { type: 'date', hint: 'Only if they left' })}
            </div>
          </section>

          <section className={GROUP}>
            <h3 className="text-sm font-semibold">Papers</h3>
            <div className="grid grid-cols-2 gap-3">
              {field('nationality', 'Nationality')}
              <div className="space-y-1">
                <Label className="text-[11px] font-medium text-muted-foreground">GOSI</Label>
                <Select value={form.gosi_type} onValueChange={(v) => v && set('gosi_type', v as EmployeeInput['gosi_type'])}>
                  <SelectTrigger className="h-9 w-full text-xs" aria-label="GOSI"><SelectValue>{GOSI_TYPE_LABEL[form.gosi_type]}</SelectValue></SelectTrigger>
                  <SelectContent>{GOSI_TYPES.map((t) => <SelectItem key={t} value={t} className="text-xs">{GOSI_TYPE_LABEL[t]}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              {field('id_number', 'Iqama / ID number')}
              {field('id_expiry', 'Iqama / ID expires', { type: 'date' })}
              {field('passport_number', 'Passport number')}
              {field('passport_expiry', 'Passport expires', { type: 'date' })}
            </div>
          </section>

          <section className={GROUP}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">How they are paid</h3>
              <SegmentedControl aria-label="How they are paid" value={form.pay_method} onChange={(v) => set('pay_method', v)} options={[{ value: 'Bank', label: 'Bank transfer' }, { value: 'Cash', label: 'Cash' }]} />
            </div>
            {form.pay_method === 'Bank' && (
              <div className="grid grid-cols-5 gap-3">
                {field('iban', 'IBAN', { className: 'col-span-3' })}
                {field('bank_name', 'Bank', { className: 'col-span-2' })}
              </div>
            )}
          </section>

          {e && (
            <section className={GROUP}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Documents</h3>
                <input ref={fileInput} type="file" multiple accept="image/*,application/pdf" className="hidden" onChange={(ev) => { const add = [...(ev.target.files ?? [])]; ev.target.value = ''; if (add.length) files.mutate({ add }); }} />
                <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" disabled={files.isPending} onClick={() => fileInput.current?.click()}>
                  {files.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />} Upload
                </Button>
              </div>
              {e.files.length === 0 ? (
                <p className="text-xs text-muted-foreground">Contract, iqama or passport copy. Only Admins can open them.</p>
              ) : (
                <ul className="divide-y rounded-lg border text-xs">
                  {e.files.map((f) => (
                    <li key={f.id} className="flex items-center gap-2 px-3 py-1.5">
                      <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                      <a href={resolveFileUrl(f.file_url)} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate font-medium hover:underline">{f.name}</a>
                      <Button variant="ghost" size="icon" className="size-7 text-muted-foreground hover:text-chip-negative-fg" aria-label={`Remove ${f.name}`} disabled={files.isPending} onClick={() => files.mutate({ remove: f.id })}>
                        <Trash2 className="size-3.5" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section className={GROUP}>
            <Label htmlFor="emp-notes" className="text-[11px] font-medium text-muted-foreground">Notes</Label>
            <Textarea id="emp-notes" rows={2} value={form.notes ?? ''} onChange={(ev) => set('notes', ev.target.value || null)} className="text-sm" />
          </section>
        </div>

        <SheetFooter className="flex-row items-center justify-between gap-2 border-t p-4">
          {e ? <Button variant="ghost" size="sm" className="h-8 text-xs text-chip-negative-fg" onClick={() => setRemoving(true)}>Remove from list</Button> : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={save.isPending}>Cancel</Button>
            <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!form.full_name.trim() || save.isPending} onClick={() => save.mutate()}>
              {save.isPending && <Loader2 className="size-3.5 animate-spin" />} {isNew ? 'Add employee' : 'Save'}
            </Button>
          </div>
        </SheetFooter>
        <ConfirmModal
          isOpen={removing} onClose={() => setRemoving(false)} onConfirm={() => remove.mutate()} isLoading={remove.isPending} variant="destructive"
          title={`Remove ${e?.name}?`} confirmLabel="Remove"
          description={e?.driver_id ? 'The driver stays in Drivers and keeps their salary; only the employee details and documents go.' : 'Only for someone added by mistake. If they left, set their last day instead.'}
        />
      </SheetContent>
    </Sheet>
  );
}
