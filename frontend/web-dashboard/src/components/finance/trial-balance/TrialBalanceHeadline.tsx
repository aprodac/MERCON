import { AlertTriangle, Check } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { HeadlineTerm } from '@/components/finance/kit/HeadlineTerm';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { GL_TYPES, GL_TYPE_META, naturalAmount, type GlAccountType } from '@/lib/finance/glSummary';
import type { TbTypeTotals } from '@/lib/finance/trialBalance';
import { formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';

/** One side of the check: its total as a bar, split by account type. Both bars share one scale. */
function SideBar({ side, total, scale, totals, active }: { side: 'debit' | 'credit'; total: number; scale: number; totals: TbTypeTotals; active: GlAccountType | null }) {
  const label = side === 'debit' ? 'Debits' : 'Credits';
  const parts = GL_TYPES.map((type) => ({ type, value: totals[type][side] })).filter((p) => p.value > 0);
  const pct = (n: number) => (scale > 0 ? (n / scale) * 100 : 0);
  const short = scale - total;

  return (
    <div className="flex items-center gap-3">
      <span className="w-12 shrink-0 text-xs text-muted-foreground">{label}</span>
      <div
        role="img"
        aria-label={`${label} ${formatMoney(total)}: ${parts.map((p) => `${GL_TYPE_META[p.type].label} ${formatMoney(p.value)}`).join(', ')}`}
        className="flex h-3.5 min-w-0 flex-1 gap-0.5"
      >
        {parts.map((p) => (
          <Tooltip key={p.type}>
            <TooltipTrigger
              render={
                <span
                  className={cn('h-full min-w-[3px] rounded-[3px] transition-opacity', TONE_CLASSES[GL_TYPE_META[p.type].tone].dot, active && active !== p.type && 'opacity-25')}
                  style={{ flexBasis: `${pct(p.value)}%` }}
                />
              }
            />
            <TooltipContent>
              {GL_TYPE_META[p.type].label} · <span className="fin-num">{formatMoney(p.value)}</span> · {((p.value / total) * 100).toFixed(1)}% of {label.toLowerCase()}
            </TooltipContent>
          </Tooltip>
        ))}
        {short > 0.005 && (
          <span className={cn('h-full min-w-2 rounded-[3px] border border-dashed', TONE_CLASSES.negative.border, TONE_CLASSES.negative.bg)} style={{ flexBasis: `${pct(short)}%` }} title={`Short by ${formatMoney(short)}`} />
        )}
      </div>
      <span className="fin-num w-32 shrink-0 text-right text-sm font-semibold text-foreground">{formatMoney(total)}</span>
    </div>
  );
}

/**
 * Trial balance header. The debit and credit bars end level when the books balance, and their
 * colours show which account types make up each side; the tiles below are the legend and filter.
 */
export function TrialBalanceHeadline({
  totals,
  debit,
  credit,
  balanced,
  comparing,
  compareLabel,
  movementOnly,
  active,
  onType,
}: {
  totals: TbTypeTotals;
  debit: number;
  credit: number;
  balanced: boolean;
  comparing: boolean;
  compareLabel?: string;
  /** One period is selected, so figures are that period's movement and not closing balances. */
  movementOnly: boolean;
  active: GlAccountType | null;
  onType: (type: GlAccountType | null) => void;
}) {
  const tone = TONE_CLASSES[balanced ? 'positive' : 'negative'];

  return (
    <Card className="shrink-0 gap-2.5 rounded-xl p-2.5 shadow-xs">
      <div className="flex flex-col gap-3 px-1 pt-0.5 md:flex-row md:items-center md:gap-5">
        <div className="flex shrink-0 items-center gap-2.5 md:w-48">
          <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-full border', tone.bg, tone.border, tone.fg)}>
            {balanced ? <Check className="size-4" /> : <AlertTriangle className="size-4" />}
          </span>
          <div className="min-w-0">
            <p className={cn('text-sm font-semibold', tone.fg)}>{balanced ? 'Balanced' : 'Out of balance'}</p>
            <p className="text-[11px] text-muted-foreground">
              {balanced ? 'Debits equal credits' : <>Out by <span className="fin-num">{formatMoney(Math.abs(debit - credit))}</span></>}
            </p>
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <SideBar side="debit" total={debit} scale={Math.max(debit, credit)} totals={totals} active={active} />
          <SideBar side="credit" total={credit} scale={Math.max(debit, credit)} totals={totals} active={active} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5">
        {GL_TYPES.map((type) => {
          const meta = GL_TYPE_META[type];
          const t = totals[type];
          const selected = active === type;
          return (
            <HeadlineTerm
              key={type}
              label={`${meta.label} · ${t.accounts}`}
              amount={naturalAmount(t.net, type)}
              tone={meta.tone}
              sense={meta.sense}
              compare={comparing ? naturalAmount(t.compareNet ?? 0, type) : null}
              compareLabel={compareLabel}
              note={movementOnly ? 'net movement in the period' : `normally ${meta.normal === 'Dr' ? 'debit' : 'credit'}`}
              title={selected ? 'Show all account types' : `Show only ${meta.label.toLowerCase()}`}
              onClick={() => onType(selected ? null : type)}
              className={cn(selected && 'ring-2 ring-ring ring-offset-1 ring-offset-background', active && !selected && 'opacity-60')}
            />
          );
        })}
      </div>
    </Card>
  );
}
