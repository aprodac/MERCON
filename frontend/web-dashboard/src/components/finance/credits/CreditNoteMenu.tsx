import { useNavigate } from 'react-router-dom';
import { ArrowRightLeft, Banknote, Eye, MoreHorizontal, Printer, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { CreditNote } from '@/services/financeService';
import { formatMoney } from '@/lib/finance/format';
import type { CreditWorkflow } from './useCreditWorkflow';

/** The ⋯ menu of a credit note row: open, print, refund, use, void. Stops row clicks. */
export function CreditNoteMenu({ note, flow, hideOpen = false }: { note: CreditNote; flow: CreditWorkflow; hideOpen?: boolean }) {
  const navigate = useNavigate();
  const live = note.status === 'Issued';
  const left = note.remaining_amount > 0.005;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-7" aria-label={`Actions for ${note.ref_id ?? 'credit note'}`} onClick={(e) => e.stopPropagation()}>
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52" onClick={(e) => e.stopPropagation()}>
        {!hideOpen && (
          <DropdownMenuItem className="gap-2 text-xs" onClick={() => navigate(`/finance/credit-notes/${note.id}`)}>
            <Eye className="size-3.5" /> Open credit note
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className="gap-2 text-xs" onClick={() => flow.printNote(note)}>
          <Printer className="size-3.5" /> Print or PDF
        </DropdownMenuItem>
        {live && left && (
          <>
            <DropdownMenuItem className="gap-2 text-xs" onClick={() => flow.refund(note)}>
              <Banknote className="size-3.5" /> Refund {formatMoney(note.remaining_amount)}
            </DropdownMenuItem>
            <DropdownMenuItem className="gap-2 text-xs" onClick={() => flow.useOnInvoices(note)}>
              <ArrowRightLeft className="size-3.5" /> Use on invoices
            </DropdownMenuItem>
          </>
        )}
        {live && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2 text-xs text-destructive focus:text-destructive" onClick={() => flow.voidNote(note)}>
              <XCircle className="size-3.5" /> Void credit note…
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
