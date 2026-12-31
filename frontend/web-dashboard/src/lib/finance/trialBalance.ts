/**
 * Trial balance model: accounts grouped by type, optionally set against another period, with the
 * search, filters and sorting the page offers.
 *
 * Nets are kept debit-positive (Dr − Cr), as in the ledger summary.
 */
import type { AccountingPeriod } from '@mercon/shared-types';
import type { TrialBalanceData, TrialBalanceItem } from '@/services/financeService';
import { GL_TYPES, GL_TYPE_META, isGlType, naturalAmount, type GlAccountType, type GlTypeMeta } from './glSummary';

const EPS = 0.005;

export interface TbFigures {
  debit: number;
  credit: number;
  /** Debit − credit. */
  net: number;
  /** The same net in the comparison period; null when not comparing. */
  compareNet: number | null;
}

export interface TbRow extends TbFigures {
  key: string;
  item: TrialBalanceItem;
  type: GlAccountType;
  /** Size of this net within its type, 0–100. */
  share: number;
  /** The net sits on the other side from the one this account type normally ends on. */
  opposite: boolean;
}

export interface TbGroup extends TbFigures {
  type: GlAccountType;
  meta: GlTypeMeta;
  rows: TbRow[];
}

export type TbSort = 'code' | 'activity' | 'balance';

export interface TbFilters {
  search?: string;
  type?: GlAccountType | null;
  oppositeOnly?: boolean;
  sort?: TbSort;
}

export type TbTypeTotals = Record<GlAccountType, TbFigures & { accounts: number }>;

const zero = (comparing: boolean): TbFigures => ({ debit: 0, credit: 0, net: 0, compareNet: comparing ? 0 : null });

export function sumFigures(rows: TbFigures[], comparing: boolean): TbFigures {
  return rows.reduce((s, r) => {
    s.debit += r.debit;
    s.credit += r.credit;
    s.net += r.net;
    if (s.compareNet !== null) s.compareNet += r.compareNet ?? 0;
    return s;
  }, zero(comparing));
}

/** Every account in the report, plus those that only had postings in the comparison period. */
export function trialBalanceRows(report: TrialBalanceData, prior: TrialBalanceData | null = null): TbRow[] {
  const before = new Map((prior?.items ?? []).map((i) => [i.account_id, i]));
  const current = new Set(report.items.map((i) => i.account_id));
  const onlyBefore = (prior?.items ?? []).filter((i) => !current.has(i.account_id)).map((i) => ({ ...i, debit: 0, credit: 0, balance: 0 }));

  const rows: TbRow[] = [];
  for (const item of [...report.items, ...onlyBefore]) {
    if (!isGlType(item.account_type)) continue;
    const net = item.debit - item.credit;
    const was = before.get(item.account_id);
    rows.push({
      key: item.account_id,
      item,
      type: item.account_type,
      debit: item.debit,
      credit: item.credit,
      net,
      compareNet: prior ? (was ? was.debit - was.credit : 0) : null,
      share: 0,
      opposite: naturalAmount(net, item.account_type) < -EPS,
    });
  }
  for (const type of GL_TYPES) {
    const ofType = rows.filter((r) => r.type === type);
    const size = ofType.reduce((s, r) => s + Math.abs(r.net), 0);
    if (size > EPS) ofType.forEach((r) => (r.share = (Math.abs(r.net) / size) * 100));
  }
  return rows;
}

/** Headline figures per type, over every account (filters don't change them). */
export function trialBalanceTypeTotals(rows: TbRow[], comparing: boolean): TbTypeTotals {
  return Object.fromEntries(
    GL_TYPES.map((type) => {
      const ofType = rows.filter((r) => r.type === type);
      return [type, { ...sumFigures(ofType, comparing), accounts: ofType.length }];
    }),
  ) as TbTypeTotals;
}

const byCode = (a: TbRow, b: TbRow) => a.item.account_code.localeCompare(b.item.account_code, undefined, { numeric: true });
const SORTERS: Record<TbSort, (a: TbRow, b: TbRow) => number> = {
  code: byCode,
  activity: (a, b) => b.debit + b.credit - (a.debit + a.credit) || byCode(a, b),
  balance: (a, b) => Math.abs(b.net) - Math.abs(a.net) || byCode(a, b),
};

/** The rows left after filtering, grouped by type in statement order. */
export function groupTrialBalance(rows: TbRow[], filters: TbFilters, comparing: boolean): TbGroup[] {
  const words = (filters.search ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const visible = rows.filter((r) => {
    if (filters.type && r.type !== filters.type) return false;
    if (filters.oppositeOnly && !r.opposite) return false;
    const hay = `${r.item.account_code} ${r.item.name}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  return GL_TYPES.map((type) => {
    const ofType = visible.filter((r) => r.type === type).sort(SORTERS[filters.sort ?? 'code']);
    return { type, meta: GL_TYPE_META[type], rows: ofType, ...sumFigures(ofType, comparing) };
  }).filter((g) => g.rows.length > 0);
}

/**
 * A period's first and last calendar day. Periods are stored either at UTC midnight or at midnight
 * in the company's time zone (the evening before in UTC), so the start is read from its midday.
 */
export function periodDates(p: Pick<AccountingPeriod, 'start_date' | 'end_date'>): { from: string; to: string } {
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { from: day(new Date(p.start_date).getTime() + 12 * 3_600_000), to: day(new Date(p.end_date).getTime()) };
}

/** Newest first. */
export const sortPeriods = <T extends Pick<AccountingPeriod, 'start_date'>>(periods: T[]): T[] =>
  [...periods].sort((a, b) => new Date(b.start_date).getTime() - new Date(a.start_date).getTime());
