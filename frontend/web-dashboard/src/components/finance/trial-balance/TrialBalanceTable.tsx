import { Fragment, useEffect, useRef, type KeyboardEvent } from 'react';
import { ArrowLeftRight, BookOpenText, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Search, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ScrollTableCard } from '@/components/finance/kit/ScrollTableCard';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { GL_TYPE_META, naturalAmount, type GlAccountType } from '@/lib/finance/glSummary';
import { changePct, senseTone } from '@/lib/finance/statementModel';
import { sumFigures, type TbFigures, type TbGroup, type TbRow, type TbSort } from '@/lib/finance/trialBalance';
import { formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';

const SORT_LABEL: Record<TbSort, string> = { code: 'Account code', activity: 'Most activity', balance: 'Largest balance' };

const th = 'px-3 py-2 text-xs font-semibold text-foreground whitespace-nowrap';
const td = 'px-3 py-1.5 text-xs align-middle';
const num = 'fin-num text-right whitespace-nowrap';
// On a phone the figures scroll sideways under a pinned account column
const pin = 'max-md:sticky max-md:left-0 max-md:z-10 max-md:max-w-44';
const Dash = () => <span className="text-muted-foreground/60">—</span>;

function Amount({ value, strong }: { value: number; strong?: boolean }) {
  if (Math.abs(value) < 0.005) return <Dash />;
  return <span className={cn('text-foreground', strong && 'font-semibold')}>{formatMoney(value)}</span>;
}

/** A net with the side it sits on. */
function Net({ net, strong, warn }: { net: number; strong?: boolean; warn?: boolean }) {
  if (Math.abs(net) < 0.005) return <Dash />;
  return (
    <span className={cn('text-foreground', strong ? 'font-semibold' : 'font-medium')}>
      {formatMoney(Math.abs(net))}
      <span className={cn('ml-1 rounded px-1 py-px text-[10px] font-normal', warn ? cn(TONE_CLASSES.warning.bg, TONE_CLASSES.warning.fg) : 'bg-muted text-muted-foreground')}>{net > 0 ? 'Dr' : 'Cr'}</span>
    </span>
  );
}

/** Movement against the comparison period, read in the direction the account type normally runs. */
function Change({ f, type }: { f: TbFigures; type: GlAccountType }) {
  const now = naturalAmount(f.net, type);
  const was = naturalAmount(f.compareNet ?? 0, type);
  const delta = now - was;
  if (Math.abs(delta) < 0.005) return <Dash />;
  const pct = changePct(now, was);
  const tone = senseTone(GL_TYPE_META[type].sense, delta);
  return (
    <span className={cn('font-medium', tone && TONE_CLASSES[tone].fg)}>
      {delta > 0 ? '▲' : '▼'} {formatMoney(Math.abs(delta))}
      {pct !== null && <span className="ml-1 text-[10px] font-normal text-muted-foreground max-lg:hidden">{Math.abs(pct) >= 1000 ? '>999' : Math.abs(pct).toFixed(1)}%</span>}
    </span>
  );
}

export function TrialBalanceTable({
  groups,
  shown,
  total,
  grand,
  balanced,
  comparing,
  compareLabel,
  movementOnly,
  search,
  onSearch,
  type,
  onType,
  oppositeOnly,
  oppositeCount,
  onOppositeOnly,
  sort,
  onSort,
  collapsed,
  onToggle,
  onCollapseAll,
  onPeek,
  onOpenLedger,
  selectedId,
}: {
  groups: TbGroup[];
  shown: number;
  total: number;
  /** The report's own totals, used while nothing is filtered. */
  grand: { debit: number; credit: number };
  balanced: boolean;
  comparing: boolean;
  compareLabel?: string;
  movementOnly: boolean;
  search: string;
  onSearch: (v: string) => void;
  type: GlAccountType | null;
  onType: (t: GlAccountType | null) => void;
  oppositeOnly: boolean;
  oppositeCount: number;
  onOppositeOnly: (v: boolean) => void;
  sort: TbSort;
  onSort: (s: TbSort) => void;
  collapsed: Set<GlAccountType>;
  onToggle: (type: GlAccountType) => void;
  onCollapseAll: (collapse: boolean) => void;
  onPeek: (row: TbRow) => void;
  onOpenLedger: (row: TbRow) => void;
  selectedId: string | null;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  // "/" jumps to the search box, as on the ledger summary
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const filtered = Boolean(search.trim() || type || oppositeOnly);
  const allCollapsed = groups.length > 0 && groups.every((g) => collapsed.has(g.type));
  const sum = sumFigures(groups, comparing);
  const netLabel = movementOnly ? 'Net movement' : 'Balance';
  const cols = comparing ? 7 : 6;

  const accountRow = (row: TbRow) => {
    const meta = GL_TYPE_META[row.type];
    const flagged = !movementOnly && row.opposite;
    const onKeyDown = (e: KeyboardEvent<HTMLTableRowElement>) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      onPeek(row);
    };
    return (
      <tr
        key={row.key}
        tabIndex={0}
        onClick={() => onPeek(row)}
        onKeyDown={onKeyDown}
        aria-label={`${row.item.account_code} ${row.item.name}: open entries`}
        className={cn(
          'group h-9 cursor-pointer outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/60 [&>td]:border-b [&>td]:border-border/60',
          selectedId === row.key && 'bg-muted/60',
        )}
      >
        <td className={cn(td, pin, 'pl-9 max-md:bg-card max-md:pl-3')}>
          <div className="flex min-w-0 items-center gap-2">
            <span className="fin-num w-12 shrink-0 text-muted-foreground max-md:w-8">{row.item.account_code}</span>
            <span className="truncate text-foreground" title={row.item.name}>
              {row.item.name}
            </span>
            {flagged && (
              <Chip
                tone="warning"
                size="sm"
                className="shrink-0 max-sm:hidden"
                title={`${meta.label} normally end in ${meta.normal === 'Dr' ? 'debit' : 'credit'}. Expected for contra accounts such as accumulated depreciation; otherwise worth checking.`}
              >
                {row.net > 0 ? 'Debit' : 'Credit'} balance
              </Chip>
            )}
          </div>
        </td>
        <td className={cn(td, num)}>
          <Amount value={row.debit} />
        </td>
        <td className={cn(td, num)}>
          <Amount value={row.credit} />
        </td>
        <td className={cn(td, num)}>
          <Net net={row.net} warn={flagged} />
        </td>
        {comparing ? (
          <>
            <td className={cn(td, num, 'max-md:hidden')}>
              <Net net={row.compareNet ?? 0} />
            </td>
            <td className={cn(td, num)}>
              <Change f={row} type={row.type} />
            </td>
          </>
        ) : (
          <td className={cn(td, 'max-md:hidden')}>
            {row.share > 0 && (
              <div className="flex items-center gap-2">
                <span className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                  <span className={cn('block h-full rounded-full', TONE_CLASSES[meta.tone].dot)} style={{ width: `${Math.max(row.share, 1)}%` }} />
                </span>
                <span className="fin-num w-10 shrink-0 text-right text-[11px] text-muted-foreground">{row.share < 0.1 ? '<0.1' : row.share.toFixed(1)}%</span>
              </div>
            )}
          </td>
        )}
        <td className={cn(td, 'w-10 py-0 pr-2 text-right print:hidden')}>
          <Button
            variant="ghost"
            size="icon"
            className="size-6 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 max-md:opacity-100"
            aria-label={`Open the ${row.item.name} ledger`}
            title="Open full ledger"
            onClick={(e) => {
              e.stopPropagation();
              onOpenLedger(row);
            }}
          >
            <BookOpenText className="size-3.5" />
          </Button>
        </td>
      </tr>
    );
  };

  const clearFilters = () => {
    onSearch('');
    if (type) onType(null);
    if (oppositeOnly) onOppositeOnly(false);
  };

  const toolbar = (
    <div className="flex w-full flex-wrap items-center justify-between gap-2 print:hidden">
      <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
        <div className="relative w-56 max-sm:w-full">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchRef}
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && onSearch('')}
            placeholder="Search code or name"
            aria-label="Find account"
            className="h-8 pl-8 pr-8 text-xs"
          />
          {search ? (
            <button
              type="button"
              onClick={() => onSearch('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3.5" />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border bg-muted px-1 text-[10px] text-muted-foreground">/</kbd>
          )}
        </div>
        {type && (
          <Chip tone={GL_TYPE_META[type].tone} size="sm" className="gap-1.5 pr-1">
            {GL_TYPE_META[type].label}
            <button type="button" aria-label="Show all account types" onClick={() => onType(null)} className="rounded outline-none hover:opacity-70 focus-visible:ring-2 focus-visible:ring-ring">
              <X className="size-3" />
            </button>
          </Chip>
        )}
        {(oppositeCount > 0 || oppositeOnly) && (
          <Button
            variant="outline"
            size="sm"
            aria-pressed={oppositeOnly}
            title="Accounts whose balance sits on the other side from normal"
            onClick={() => onOppositeOnly(!oppositeOnly)}
            className={cn('h-8 gap-1.5 text-xs', oppositeOnly && 'border-foreground/30 bg-muted')}
          >
            <ArrowLeftRight className="size-3.5" /> Opposite side
            <span className={cn('rounded-full px-1.5 text-[10px] font-semibold tabular-nums', TONE_CLASSES.warning.bg, TONE_CLASSES.warning.fg)}>{oppositeCount}</span>
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={sort} onValueChange={(v) => onSort(v as TbSort)}>
          <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Sort accounts">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(SORT_LABEL) as TbSort[]).map((s) => (
              <SelectItem key={s} value={s} className="text-xs">
                {SORT_LABEL[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={groups.length === 0} onClick={() => onCollapseAll(!allCollapsed)}>
          {allCollapsed ? <ChevronsUpDown className="size-3.5" /> : <ChevronsDownUp className="size-3.5" />}
          {allCollapsed ? 'Expand all' : 'Collapse all'}
        </Button>
      </div>
    </div>
  );

  return (
    <ScrollTableCard toolbar={toolbar} className="max-md:min-h-[420px] print:overflow-visible" containerClassName="print:overflow-visible">
      {/* border-separate: with collapsed borders, scrolled rows show through the sticky rows in Chrome */}
      <table className="w-full min-w-[640px] border-separate border-spacing-0 text-left">
        <thead className="sticky top-0 z-20 bg-background shadow-xs">
          <tr>
            <th className={cn(th, pin, 'bg-background')}>Account</th>
            <th className={cn(th, 'w-36 text-right')}>Debit</th>
            <th className={cn(th, 'w-36 text-right')}>Credit</th>
            <th className={cn(th, 'w-40 text-right')} title={movementOnly ? 'Debits less credits posted in this period' : 'Debits less credits'}>
              {netLabel}
            </th>
            {comparing ? (
              <>
                <th className={cn(th, 'w-40 text-right max-md:hidden')}>{compareLabel}</th>
                <th className={cn(th, 'w-44 text-right')}>Change</th>
              </>
            ) : (
              <th className={cn(th, 'w-48 max-md:hidden')} title="Size of the balance within its account type">
                Share of type
              </th>
            )}
            <th className="w-10 print:hidden" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {groups.length === 0 && (
            <tr>
              <td colSpan={cols} className="px-3 py-12 text-center text-xs text-muted-foreground">
                <p className="font-medium text-foreground">No accounts match</p>
                <p className="mt-1">Try another search, or clear the filters.</p>
                <Button variant="outline" size="sm" className="mt-3 h-7 text-xs" onClick={clearFilters}>
                  Clear filters
                </Button>
              </td>
            </tr>
          )}
          {groups.map((g) => {
            const isCollapsed = collapsed.has(g.type);
            return (
              <Fragment key={g.type}>
                <tr className="h-9 cursor-pointer [&>td]:border-b [&>td]:border-border/60 [&>td]:bg-muted/50 hover:[&>td]:bg-muted" onClick={() => onToggle(g.type)}>
                  <td className={cn(td, pin, 'py-2 max-md:!bg-muted')}>
                    <button
                      type="button"
                      aria-expanded={!isCollapsed}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggle(g.type);
                      }}
                      className="flex items-center gap-2 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {isCollapsed ? <ChevronRight className="size-3.5 text-muted-foreground" /> : <ChevronDown className="size-3.5 text-muted-foreground" />}
                      <span className={cn('size-2 shrink-0 rounded-full', TONE_CLASSES[g.meta.tone].dot)} aria-hidden />
                      <span className="text-[13px] font-semibold text-foreground">{g.meta.label}</span>
                      <span className="text-[11px] text-muted-foreground max-sm:hidden">
                        {g.rows.length} {g.rows.length === 1 ? 'account' : 'accounts'} · normally {g.meta.normal}
                      </span>
                    </button>
                  </td>
                  <td className={cn(td, num)}>
                    <Amount value={g.debit} strong />
                  </td>
                  <td className={cn(td, num)}>
                    <Amount value={g.credit} strong />
                  </td>
                  <td className={cn(td, num)}>
                    <Net net={g.net} strong />
                  </td>
                  {comparing ? (
                    <>
                      <td className={cn(td, num, 'max-md:hidden')}>
                        <Net net={g.compareNet ?? 0} />
                      </td>
                      <td className={cn(td, num)}>
                        <Change f={g} type={g.type} />
                      </td>
                    </>
                  ) : (
                    <td className="max-md:hidden" />
                  )}
                  <td className="print:hidden" />
                </tr>
                {!isCollapsed && g.rows.map(accountRow)}
              </Fragment>
            );
          })}
        </tbody>
        {groups.length > 0 && (
          <tfoot className="sticky bottom-0 z-10 bg-background shadow-[0_-1px_0_var(--border)]">
            <tr className="[&>td]:bg-background">
              <td className={cn(td, pin, 'py-2.5')}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-foreground">{filtered ? 'Total of shown accounts' : 'Grand total'}</span>
                  {filtered ? (
                    <span className="text-[11px] text-muted-foreground">
                      {shown} of {total} accounts
                    </span>
                  ) : (
                    <Chip tone={balanced ? 'positive' : 'negative'} size="sm">
                      {balanced ? 'Balanced' : `Out by ${formatMoney(Math.abs(grand.debit - grand.credit))}`}
                    </Chip>
                  )}
                </div>
              </td>
              <td className={cn(td, num)}>
                <Amount value={filtered ? sum.debit : grand.debit} strong />
              </td>
              <td className={cn(td, num)}>
                <Amount value={filtered ? sum.credit : grand.credit} strong />
              </td>
              <td className={cn(td, num)}>
                <Net net={filtered ? sum.net : grand.debit - grand.credit} strong />
              </td>
              <td className={cn(td, num, 'max-md:hidden')}>{comparing && <Net net={sum.compareNet ?? 0} />}</td>
              {comparing && <td />}
              <td className="print:hidden" />
            </tr>
          </tfoot>
        )}
      </table>
    </ScrollTableCard>
  );
}
