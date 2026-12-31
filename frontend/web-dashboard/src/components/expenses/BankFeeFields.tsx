import { useState } from 'react';
import { transferWaysFor, TRANSFER_WAY_LABEL, type TransferWay } from '@mercon/shared-types';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { formatMoney } from '@/lib/finance/format';
import { feeFromTotal, feeProblem } from '@/lib/expenses/bankFee';
import { cn } from '@/lib/utils';

const label = 'text-[11px] font-medium text-muted-foreground';
/** Over this, a fee is more likely a typing mistake than a price. */
const LARGE_FEE = 100;

/** How a payment was sent, what the bank took for it, and the total that left the account. */
export function BankFeeFields({
  idPrefix,
  amount,
  way,
  fee,
  usualFee,
  onWay,
  onFee,
}: {
  idPrefix: string;
  amount: number;
  way: TransferWay | '';
  /** As typed. */
  fee: string;
  /** What the price list says for this way and amount; null when there is no price list. */
  usualFee: number | null;
  onWay: (w: TransferWay) => void;
  onFee: (fee: string) => void;
}) {
  // The total is worked out from the fee, except while it is being typed
  const [total, setTotal] = useState<string | null>(null);
  const problem = feeProblem(fee);
  const value = Number(fee) || 0;
  const priced = way !== '' && way !== 'other' && usualFee !== null;
  return (
    <div className="space-y-1.5">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <Label className={label}>How it was sent</Label>
          <Select value={way || undefined} onValueChange={(v) => v && onWay(v as TransferWay)}>
            <SelectTrigger className="h-9 text-sm" aria-label="How it was sent">
              <SelectValue placeholder="Not set" />
            </SelectTrigger>
            <SelectContent>
              {transferWaysFor(amount).map((w) => (
                <SelectItem key={w} value={w} className="text-xs">{TRANSFER_WAY_LABEL[w]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-fee`} className={label}>Bank fee</Label>
          <Input id={`${idPrefix}-fee`} type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={fee} onChange={(e) => onFee(e.target.value)} className={cn('fin-num h-9 text-right text-sm', problem && 'border-chip-negative-border')} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${idPrefix}-total`} className={label}>Total the bank took</Label>
          <Input
            id={`${idPrefix}-total`}
            type="number"
            inputMode="decimal"
            step="0.01"
            value={total ?? (amount > 0 && !problem ? (Math.round((amount + value) * 100) / 100).toFixed(2) : '')}
            onChange={(e) => {
              setTotal(e.target.value);
              onFee(feeFromTotal(amount, e.target.value));
            }}
            onBlur={() => setTotal(null)}
            disabled={!(amount > 0)}
            className="fin-num h-9 text-right text-sm font-semibold"
          />
        </div>
      </div>
      <p className={cn('text-[11px]', problem ? TONE_CLASSES.negative.fg : value > LARGE_FEE ? TONE_CLASSES.warning.fg : 'text-muted-foreground')}>
        {problem ??
          (value > LARGE_FEE
            ? 'That is a large bank fee. Check it before saving.'
            : priced
              ? 'Compare with the bank message. If it is different, change the fee or the total.'
              : 'Type the fee from the bank message, or leave it empty if there was none.')}
        {!problem && priced && Math.abs(value - usualFee) >= 0.005 && (
          <button type="button" onClick={() => onFee(usualFee ? String(usualFee) : '')} className="ml-1.5 font-medium text-foreground underline underline-offset-2">
            Use the usual {formatMoney(usualFee)}
          </button>
        )}
      </p>
    </div>
  );
}
