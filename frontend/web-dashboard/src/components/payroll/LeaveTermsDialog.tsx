import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { WEEKDAYS } from '@mercon/shared-types';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SegmentedControl } from '@/components/finance/kit/SegmentedControl';
import { fail, usePayrollInvalidation } from '@/lib/payroll';
import { payrollService, type LeavePerson } from '@/services/payrollService';
import { DaysOffPicker } from './DaysOffPicker';
import { fieldLabel } from './PaidFrom';

/** How much annual leave someone gets, and what they had left before this system counted it. */
export function LeaveTermsDialog({ person, today, company, onClose }: { person: LeavePerson | null; today: string; company: number[]; onClose: () => void }) {
  const invalidate = usePayrollInvalidation();
  const [yearly, setYearly] = useState('');
  const [left, setLeft] = useState('');
  const [on, setOn] = useState('');
  const [own, setOwn] = useState(false);
  const [off, setOff] = useState<number[]>([]);
  useEffect(() => { if (person) { setOwn(person.own_days_off); setOff(person.days_off); setYearly(person.annual_leave_days?.toString() ?? ''); setLeft(person.leave_opening_days?.toString() ?? ''); setOn(person.leave_opening_date ?? today); } }, [person, today]);
  const save = useMutation({
    mutationFn: () => payrollService.saveLeaveTerms(person!.employee_id, { annual_leave_days: yearly === '' ? null : Number(yearly), leave_opening_days: left === '' ? null : Number(left), leave_opening_date: left === '' ? null : on, own_days_off: own, weekly_off: own ? off : [] }),
    onSuccess: () => { invalidate(); toast.success('Saved'); onClose(); }, onError: fail,
  });
  return (
    <Dialog open={person !== null} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Leave of {person?.name}</DialogTitle><DialogDescription className="text-xs">Leave is earned a little every day. Tell us what they had left on one day, and it counts on from there.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1"><Label htmlFor="lt-left" className={fieldLabel}>Days left</Label><Input id="lt-left" type="number" step="any" value={left} onChange={(e) => setLeft(e.target.value)} placeholder="Not entered" className="h-9 text-sm" /></div>
          <div className="space-y-1"><Label htmlFor="lt-on" className={fieldLabel}>On this day</Label><Input id="lt-on" type="date" value={on} onChange={(e) => setOn(e.target.value)} className="h-9 text-sm" /></div>
          <div className="col-span-2 space-y-1"><Label htmlFor="lt-year" className={fieldLabel}>Days a year</Label><Input id="lt-year" type="number" min={0} max={365} step="any" value={yearly} onChange={(e) => setYearly(e.target.value)} placeholder="By law: 21, then 30 after 5 years" className="h-9 text-sm" /></div>
          <div className="col-span-2 space-y-1.5 border-t pt-3">
            <p className={fieldLabel}>Weekly day off</p>
            <SegmentedControl aria-label="Weekly day off" value={own ? 'own' : 'company'} onChange={(v) => { setOwn(v === 'own'); if (v === 'company') setOff(company); }} options={[{ value: 'company', label: `As the company: ${company.map((d) => WEEKDAYS[d]).join(', ') || 'none'}` }, { value: 'own', label: 'Different' }]} />
            {own && <DaysOffPicker label="Their days off" value={off} onChange={setOff} />}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={(left !== '' && !on) || save.isPending} onClick={() => save.mutate()}>{save.isPending && <Loader2 className="size-3.5 animate-spin" />} Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
