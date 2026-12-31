import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { formatMoney } from '@/lib/finance';
import { financeService } from '@/services/financeService';
import type { BankAccount } from '@mercon/shared-types';

/** Confirms deleting a deactivated bank or cash account. Its past entries stay in the books. */
export default function DeleteBankAccountDialog({ account, onClose, onDeleted }: {
  account: BankAccount | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: (id: string) => financeService.deleteBankAccount(id),
    onSuccess: () => {
      toast.success('Account deleted');
      onClose();
      onDeleted?.();
      queryClient.invalidateQueries({ queryKey: ['bankAccounts'] });
      queryClient.invalidateQueries({ queryKey: ['bank-accounts'] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || 'Could not delete this account'),
  });

  const name = account?.is_cash ? account.account?.name || 'Cash Drawer' : account?.bank_name || account?.account?.name || 'this account';
  const balance = Number(account?.book_balance ?? account?.opening_balance ?? 0);

  return (
    <AlertDialog open={Boolean(account)} onOpenChange={(o) => !o && !remove.isPending && onClose()}>
      <AlertDialogContent className="rounded-xl">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg font-bold">Delete {name}?</AlertDialogTitle>
          <AlertDialogDescription className="text-xs text-muted-foreground">
            It goes from this page, from payments and from printed invoices. Payments already recorded on it stay in the books.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {Math.abs(balance) >= 0.01 && (
          <p className="text-xs rounded-lg border border-chip-warning-border bg-chip-warning-bg text-chip-warning-fg px-3 py-2">
            This account still shows a balance of <b>{formatMoney(balance, { currency: account?.currency })}</b>. If the money is really in another account, cancel, activate this one and transfer it there first.
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending} className="h-9 text-xs rounded-xl">Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={remove.isPending}
            onClick={(e) => { e.preventDefault(); if (account) remove.mutate(account.id); }}
            className="h-9 text-xs font-bold rounded-xl text-white bg-rose-600 hover:bg-rose-700"
          >
            {remove.isPending ? 'Deleting…' : 'Delete account'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
