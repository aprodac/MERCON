import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { payrollService, type EmployeeList } from '@/services/payrollService';
import { fail, usePayrollInvalidation } from '@/lib/payroll';

/** Puts drivers on the employee list. They stay linked: name, phone and salary are one record. */
export function AddDriversSheet({ open, onClose, drivers }: { open: boolean; onClose: () => void; drivers: EmployeeList['drivers_to_add'] }) {
  const invalidate = usePayrollInvalidation();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) setPicked(new Set(drivers.map((d) => d.id))); }, [open]);
  const add = useMutation({
    mutationFn: () => payrollService.addDrivers([...picked]),
    onSuccess: ({ added }) => { toast.success(`${added} ${added === 1 ? 'driver' : 'drivers'} added`); invalidate(); onClose(); },
    onError: fail,
  });
  const toggle = (id: string, on: boolean) => setPicked((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n; });
  return (
    <Sheet open={open} onOpenChange={(o) => !o && !add.isPending && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b p-5 pr-14">
          <SheetTitle className="text-base">Add drivers</SheetTitle>
          <SheetDescription className="text-xs">These drivers are not on the employee list. Their name, phone and salary come along.</SheetDescription>
        </SheetHeader>
        <div className="flex items-center justify-between px-5 py-2 text-xs text-muted-foreground">
          <span>{picked.size} of {drivers.length} chosen</span>
          <button type="button" className="hover:text-foreground" onClick={() => setPicked(picked.size === drivers.length ? new Set() : new Set(drivers.map((d) => d.id)))}>{picked.size === drivers.length ? 'Clear all' : 'Pick all'}</button>
        </div>
        <div className="min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto border-t text-xs">
          {drivers.map((d) => (
            <label key={d.id} className="flex cursor-pointer items-center gap-2.5 px-5 py-2 hover:bg-muted/40">
              <Checkbox checked={picked.has(d.id)} onCheckedChange={(c) => toggle(d.id, !!c)} aria-label={d.name} />
              <span className="flex-1 font-medium text-foreground">{d.name}</span>
              <span className="text-muted-foreground">{d.ref_id}</span>
            </label>
          ))}
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t p-4">
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose}>Cancel</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-brand text-xs text-white hover:bg-brand-hover" disabled={!picked.size || add.isPending} onClick={() => add.mutate()}>
            {add.isPending && <Loader2 className="size-3.5 animate-spin" />} Add {picked.size}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
