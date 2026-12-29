import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { financeService } from '@/services/financeService';
import { cn } from '@/lib/utils';

const KEY = ['invoices', 'numbering'];

/** Admin: the number the next invoice gets, so numbering continues from the old software. */
export function InvoiceNumberingDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const queryClient = useQueryClient();
  // Always asked again on opening: an invoice made since then has taken a number.
  const q = useQuery({ queryKey: KEY, queryFn: financeService.getInvoiceNumbering, enabled: open, staleTime: 0, gcTime: 0 });
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && q.data) setValue(String(q.data.next_number));
  }, [open, q.data]);
  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const number = Number(value);
  const valid = /^\d{1,7}$/.test(value) && number >= 1;
  const changed = valid && number !== q.data?.next_number;
  const width = q.data ? q.data.next_ref.length - q.data.prefix.length : 4;
  const preview = q.data && valid ? `${q.data.prefix}${String(number).padStart(width, '0')}` : null;
  const lower = q.data?.lower_drafts ?? [];

  const save = async () => {
    if (!changed) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await financeService.updateInvoiceNumbering(number);
      queryClient.setQueryData(KEY, saved);
      toast.success(`The next invoice will be ${saved.next_ref}`);
      onOpenChange(false);
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || 'Could not save the number.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Next invoice number</DialogTitle>
          <DialogDescription>To continue from your old software, enter its last invoice number plus one. For example, after 208 enter 209.</DialogDescription>
        </DialogHeader>
        {q.isError ? (
          <p className={cn('text-sm', TONE_CLASSES.negative.fg)}>
            Could not load the number.{' '}
            <button type="button" className="font-medium underline" onClick={() => q.refetch()}>Try again</button>
          </p>
        ) : (
          <form
            id="invoice-numbering"
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="next-invoice-number">Number</Label>
              <Input
                id="next-invoice-number"
                inputMode="numeric"
                autoComplete="off"
                maxLength={7}
                value={value}
                disabled={saving || !q.data}
                aria-invalid={!!error}
                onChange={(e) => {
                  setValue(e.target.value.replace(/\D/g, ''));
                  setError(null);
                }}
              />
            </div>
            {error ? (
              <p role="alert" className={cn('text-sm', TONE_CLASSES.negative.fg)}>{error}</p>
            ) : preview ? (
              <p className="text-sm text-muted-foreground">
                The next invoice will be <span className="font-semibold text-foreground">{preview}</span>
              </p>
            ) : null}
            {lower.length > 0 && (
              <p className={cn('rounded-lg border p-3 text-xs', TONE_CLASSES.warning.bg, TONE_CLASSES.warning.border, TONE_CLASSES.warning.fg)}>
                {lower.length === 1 ? `Draft ${lower[0]} keeps its number.` : `${lower.length} drafts keep their numbers (${lower.slice(0, 4).join(', ')}${lower.length > 4 ? '…' : ''}).`}{' '}
                {lower.length === 1 ? 'For a new number, delete it and create it again.' : 'For new numbers, delete them and create them again.'}
              </p>
            )}
          </form>
        )}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button type="submit" form="invoice-numbering" disabled={saving || !changed} className="gap-1.5 bg-brand text-white hover:bg-brand-hover">
            {saving && <Loader2 className="size-3.5 animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
