import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Download, Info, Printer, RefreshCw } from 'lucide-react';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import ExportModal, { type ExportColumn } from '@/components/ui/ExportModal';
import { PdfPreviewModal } from '@/components/ui/PdfPreviewModal';
import { companyTablePdf } from '@/lib/companyPdf';
import { trialBalanceTable } from '@/lib/finance/reportTables';
import { ReportViewState } from '@/components/finance/kit/ReportViewState';
import { TONE_CLASSES } from '@/components/finance/kit/tones';
import { AccountLedgerSheet, type LedgerAccount } from '@/components/finance/ledger/AccountLedgerSheet';
import { TrialBalanceHeadline } from '@/components/finance/trial-balance/TrialBalanceHeadline';
import { ALL_PERIODS, NO_COMPARE, TrialBalanceComparePicker, TrialBalancePeriodPicker } from '@/components/finance/trial-balance/TrialBalancePeriodPicker';
import { TrialBalanceTable } from '@/components/finance/trial-balance/TrialBalanceTable';
import { financeService } from '@/services/financeService';
import { settingsService } from '@/services/settingsService';
import { GL_TYPES, GL_TYPE_META, isGlType, type GlAccountType } from '@/lib/finance/glSummary';
import { groupTrialBalance, periodDates, sortPeriods, trialBalanceRows, trialBalanceTypeTotals, type TbRow, type TbSort } from '@/lib/finance/trialBalance';
import type { AccountingPeriod } from '@mercon/shared-types';
import { asOfPresetDate } from '@/components/finance/kit/AsOfControl';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cur } from '@/lib/currency';
import { cn } from '@/lib/utils';

export default function TrialBalancePage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const set = (updates: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        Object.entries(updates).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
        return next;
      },
      { replace: true },
    );

  const periodId = params.get('period_id') || ALL_PERIODS;
  const onePeriod = periodId !== ALL_PERIODS;
  const compareParam = params.get('compare_to');
  const compareId = onePeriod && compareParam && compareParam !== periodId ? compareParam : null;
  const typeParam = params.get('type');
  const type = isGlType(typeParam) ? typeParam : null;
  const sortParam = params.get('sort');
  const sort: TbSort = sortParam === 'activity' || sortParam === 'balance' ? sortParam : 'code';
  // A single period is movement only, where landing on the other side means nothing
  const oppositeOnly = !onePeriod && params.get('opposite') === 'true';

  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Set<GlAccountType>>(new Set());
  const [account, setAccount] = useState<LedgerAccount | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);

  const periodsQuery = useQuery({ queryKey: ['accounting-periods', 'all'], queryFn: () => financeService.getAccountingPeriods() });
  const report = useQuery({
    queryKey: ['finance-reports', 'trial-balance', periodId],
    queryFn: () => financeService.getTrialBalance({ period_id: onePeriod ? periodId : undefined }),
  });
  const prior = useQuery({
    queryKey: ['finance-reports', 'trial-balance', compareId],
    queryFn: () => financeService.getTrialBalance({ period_id: compareId as string }),
    enabled: compareId !== null,
  });
  const { data: company } = useQuery({ queryKey: ['settings', 'public'], queryFn: () => settingsService.getPublic() });

  const periods = useMemo(() => sortPeriods<AccountingPeriod>(periodsQuery.data?.data ?? []), [periodsQuery.data]);
  const period = periods.find((p) => p.id === periodId);
  const periodLabel = onePeriod ? (period?.name ?? report.data?.data?.period_name ?? 'Selected period') : 'All periods';
  const compareLabel = compareId ? (periods.find((p) => p.id === compareId)?.name ?? 'Comparison') : undefined;

  /** The dates behind the figures, for the ledger panel and links. */
  const range = useMemo(() => {
    if (period) return periodDates(period);
    const today = asOfPresetDate('today');
    if (periods.length === 0) return { from: `${today.slice(0, 4)}-01-01`, to: today };
    return { from: periodDates(periods[periods.length - 1]).from, to: periods.reduce((max, p) => (periodDates(p).to > max ? periodDates(p).to : max), today) };
  }, [period, periods]);

  const data = report.data?.data;
  const comparing = compareId !== null && Boolean(prior.data?.data);
  const rows = useMemo(() => (data ? trialBalanceRows(data, comparing ? prior.data!.data : null) : []), [data, comparing, prior.data]);
  const totals = useMemo(() => trialBalanceTypeTotals(rows, comparing), [rows, comparing]);
  const groups = useMemo(() => groupTrialBalance(rows, { search, type, oppositeOnly, sort }, comparing), [rows, search, type, oppositeOnly, sort, comparing]);

  const peek = (row: TbRow) => {
    const meta = GL_TYPE_META[row.type];
    setAccount({ id: row.key, code: row.item.account_code, name: row.item.name, tone: meta.tone, context: meta.label });
  };
  const toggle = (t: GlAccountType) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(t)) next.add(t);
      return next;
    });
  const refresh = () => {
    report.refetch();
    if (compareId) prior.refetch();
  };

  const exportColumns: ExportColumn<TbRow>[] = [
    { id: 'account_code', label: 'Account code', accessor: (r) => r.item.account_code },
    { id: 'name', label: 'Account name', accessor: (r) => r.item.name },
    { id: 'account_type', label: 'Type', accessor: (r) => r.type },
    { id: 'debit', label: `Debit (${cur()})`, accessor: (r) => r.debit },
    { id: 'credit', label: `Credit (${cur()})`, accessor: (r) => r.credit },
    { id: 'balance', label: `${onePeriod ? 'Net movement' : 'Balance'} (${cur()})`, accessor: (r) => r.item.balance },
    ...(comparing
      ? [{ id: 'compare', label: `${compareLabel} (${cur()})`, accessor: (r: TbRow) => (GL_TYPE_META[r.type].normal === 'Dr' ? (r.compareNet ?? 0) : -(r.compareNet ?? 0)) }]
      : []),
  ];

  const printTable = () =>
    trialBalanceTable(rows, {
      currency: cur(),
      compare: comparing ? compareLabel : undefined,
      subtitle: onePeriod ? `${periodLabel} (${formatDate(range.from)} to ${formatDate(range.to)}), postings in this period only` : `All postings to ${formatDate(asOfPresetDate('today'))}`,
    });

  return (
    <DashboardLayout active="finance" title="Trial Balance" fixedViewport>
      <TooltipProvider>
        <div className="mx-auto flex h-full w-full max-w-[1400px] min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 max-md:h-auto max-md:overflow-y-auto print:h-auto print:overflow-visible print:p-0">
          <div className="flex shrink-0 flex-wrap items-center gap-2 print:hidden">
            <TrialBalancePeriodPicker
              periods={periods}
              value={periodId}
              onChange={(id) => set({ period_id: id === ALL_PERIODS ? null : id, compare_to: id === ALL_PERIODS || id === compareId ? null : compareId, opposite: null })}
            />
            {onePeriod && (
              <TrialBalanceComparePicker
                periods={periods.filter((p) => p.id !== periodId)}
                value={compareId ?? NO_COMPARE}
                onChange={(id) => set({ compare_to: id === NO_COMPARE ? null : id })}
              />
            )}
            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Info className="size-3.5 shrink-0" />
              {onePeriod ? 'Postings in this period only, without opening balances' : 'All postings to date'} · amounts in {cur()}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <Button variant="outline" size="icon" className="size-8" aria-label="Refresh" title="Refresh" disabled={report.isFetching} onClick={refresh}>
                <RefreshCw className={cn('size-3.5', report.isFetching && 'animate-spin')} />
              </Button>
              <Button variant="outline" size="icon" className="size-8" aria-label="Print" title="Print or PDF" disabled={rows.length === 0} onClick={() => setPrintOpen(true)}>
                <Printer className="size-3.5" />
              </Button>
              <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={rows.length === 0} onClick={() => setExportOpen(true)}>
                <Download className="size-3.5" /> Export
              </Button>
            </div>
          </div>

          <div className="hidden text-center print:block">
            <p className="text-xs text-muted-foreground">{company?.companyLegalName || company?.appName}</p>
            <h1 className="text-xl font-semibold">Trial balance</h1>
            <p className="text-xs text-muted-foreground">
              {periodLabel}
              {onePeriod && ` (${formatDate(range.from)} – ${formatDate(range.to)})`} · amounts in {cur()}
              {comparing && ` · compared with ${compareLabel}`}
            </p>
          </div>

          {compareId && prior.isError && (
            <p className={cn('shrink-0 text-xs print:hidden', TONE_CLASSES.negative.fg)}>
              The comparison with {compareLabel} could not be loaded.{' '}
              <button type="button" className="font-medium underline" onClick={() => prior.refetch()}>
                Try again
              </button>
            </p>
          )}

          <ReportViewState
            isLoading={report.isLoading || (compareId !== null && prior.isLoading)}
            isError={report.isError}
            onRetry={() => report.refetch()}
            isEmpty={rows.length === 0}
            emptyTitle={onePeriod ? `No postings in ${periodLabel}` : 'No postings yet'}
            emptyDescription="Accounts appear here once journal entries, invoices, bills or payments are posted."
          >
            {data && (
              <>
                {!data.is_balanced && (
                  <div className={cn('flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border px-4 py-3 text-xs print:hidden', TONE_CLASSES.negative.bg, TONE_CLASSES.negative.border, TONE_CLASSES.negative.fg)} role="alert">
                    <AlertTriangle className="size-4 shrink-0" />
                    <p className="min-w-0 flex-1 basis-56">
                      <span className="font-semibold">
                        {data.total_debit > data.total_credit ? 'Debits are higher than credits' : 'Credits are higher than debits'} by {cur()} {formatMoney(Math.abs(data.total_debit - data.total_credit))}.
                      </span>{' '}
                      At least one posted entry does not balance. {onePeriod ? 'Look through the entries in this period.' : 'Step through the periods to find the one that is out.'}
                    </p>
                    <Button variant="outline" size="sm" className="h-7 bg-background text-xs text-foreground" asChild>
                      <Link to={`/finance/journal-entries?date_from=${range.from}&date_to=${range.to}${onePeriod ? `&period_id=${periodId}` : ''}`}>View journal entries</Link>
                    </Button>
                  </div>
                )}
                <div className="shrink-0 print:hidden">
                  <TrialBalanceHeadline
                    totals={totals}
                    debit={data.total_debit}
                    credit={data.total_credit}
                    balanced={data.is_balanced}
                    comparing={comparing}
                    compareLabel={compareLabel}
                    movementOnly={onePeriod}
                    active={type}
                    onType={(t) => set({ type: t })}
                  />
                </div>
                <TrialBalanceTable
                  groups={groups}
                  shown={groups.reduce((n, g) => n + g.rows.length, 0)}
                  total={rows.length}
                  grand={{ debit: data.total_debit, credit: data.total_credit }}
                  balanced={data.is_balanced}
                  comparing={comparing}
                  compareLabel={compareLabel}
                  movementOnly={onePeriod}
                  search={search}
                  onSearch={setSearch}
                  type={type}
                  onType={(t) => set({ type: t })}
                  oppositeOnly={oppositeOnly}
                  oppositeCount={onePeriod ? 0 : rows.filter((r) => r.opposite).length}
                  onOppositeOnly={(v) => set({ opposite: v ? 'true' : null })}
                  sort={sort}
                  onSort={(s) => set({ sort: s === 'code' ? null : s })}
                  collapsed={collapsed}
                  onToggle={toggle}
                  onCollapseAll={(c) => setCollapsed(new Set(c ? GL_TYPES : []))}
                  onPeek={peek}
                  onOpenLedger={(row) => navigate(`/finance/general-ledger?account_id=${row.key}&date_from=${range.from}&date_to=${range.to}`)}
                  selectedId={account?.id ?? null}
                />
              </>
            )}
          </ReportViewState>
        </div>
      </TooltipProvider>

      <AccountLedgerSheet account={account} from={range.from} to={range.to} onClose={() => setAccount(null)} />

      <PdfPreviewModal open={printOpen} onClose={() => setPrintOpen(false)} title="Trial balance" filename={`Trial_Balance_${periodLabel}`} pdfKey={['trial-balance', periodId, comparing ? compareId : null, report.dataUpdatedAt]} load={() => companyTablePdf(printTable())} />
      <ExportModal<TbRow>
        pdfTable={printTable}
        isOpen={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Export trial balance"
        description={`${periodLabel} · all ${rows.length} accounts`}
        fileNamePrefix="trial_balance"
        sheetName="Trial Balance"
        data={rows}
        columns={exportColumns}
      />
    </DashboardLayout>
  );
}
