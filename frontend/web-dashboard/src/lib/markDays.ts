import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { AttendanceChange } from '@mercon/shared-types';
import { spanText, type Mark, type SheetPerson } from '@/lib/attendance';
import { fail, plural, usePayrollInvalidation } from '@/lib/payroll';
import { payrollService } from '@/services/payrollService';

/** Saves marks, and offers to undo each one. */
export function useMarkDays() {
  const invalidate = usePayrollInvalidation();
  return useMutation({
    mutationFn: ({ changes }: { changes: AttendanceChange[]; done: string; undoing?: boolean }) => payrollService.markDays(changes),
    onSuccess: (r, { done, undoing }) => {
      invalidate();
      toast.success(done, undoing ? undefined : { duration: 8000, action: { label: 'Undo', onClick: () => payrollService.markDays(r.undo).then(() => { invalidate(); toast.success('Undone'); }, fail) } });
    },
    onError: fail,
  });
}
export type MarkDays = ReturnType<typeof useMarkDays>;

export const changesFor = (people: SheetPerson[], from: string, to: string, m: Mark): AttendanceChange[] => people.map((p) => ({ employee_id: p.employee_id, from, to, type: m.type, pay_percent: m.pay, ...(m.type === null && m.id === 'work' && from === to ? { worked: true } : {}) }));
export const doneText = (people: SheetPerson[], from: string, to: string, m: Mark) => `${people.length === 1 ? people[0].name : plural(people.length, 'person', 'people')}: ${m.label.split(',')[0].toLowerCase()}, ${spanText(from, to)}`;
