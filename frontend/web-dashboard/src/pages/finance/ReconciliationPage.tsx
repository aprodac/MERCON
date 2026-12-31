import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, History, Landmark } from 'lucide-react';
import type { BankAccount, BankReconciliation } from '@mercon/shared-types';

import DashboardLayout from '@/components/layout/DashboardLayout';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FinanceEmptyState } from '@/components/finance/kit/FinanceEmptyState';
import { accountName, BankTile, ReconcileAccountGrid } from '@/components/finance/banking/ReconcileAccountGrid';
import { ReconcileWorkbench } from '@/components/finance/banking/ReconcileWorkbench';
import { StatusChip } from '@/lib/finance/chips';
import { financeService } from '@/services/financeService';
import { formatDate, formatMoney } from '@/lib/finance/format';
import { cn } from '@/lib/utils';

const th = 'h-9 px-3 text-xs font-semibold text-foreground whitespace-nowrap';
const td = 'px-3 py-2 text-xs align-middle';

function PastReconciliations({ rows, loading }: { rows: BankReconciliation[]; loading: boolean }) {
  return (
    <Card className="shrink-0 gap-0 overflow-hidden rounded-xl p-0 shadow-xs">
      <div className="flex items-center gap-2 border-b px-3 py-2.5 text-sm font-semibold text-foreground">
        <History className="size-4 text-muted-foreground" /> Past reconciliations
        {rows.length > 0 && <span className="text-xs font-normal text-muted-foreground">{rows.length}</span>}
      </div>
      {loading ? (
        <div className="space-y-3 p-4">{[0, 1].map((i) => <div key={i} className="h-5 animate-pulse rounded bg-muted" />)}</div>
      ) : rows.length === 0 ? (
        <p className="px-3 py-6 text-center text-xs text-muted-foreground">None yet. Each statement you complete is listed here.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left">
            <thead className="border-b">
              <tr>
                <th className={th}>Account</th><th className={th}>Statement date</th><th className={cn(th, 'text-right')}>Closing balance</th><th className={cn(th, 'text-right')}>Lines matched</th><th className={th}>Status</th><th className={th}>Done on</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border/60 last:border-0">
                  <td className={td}><span className="flex items-center gap-2">{r.bankAccount && <BankTile account={r.bankAccount} className="size-7 text-[10px]" />}<span className="font-medium text-foreground">{accountName(r.bankAccount)}</span></span></td>
                  <td className={cn(td, 'whitespace-nowrap font-medium text-foreground')}>{formatDate(r.statement_date)}</td>
                  <td className={cn(td, 'fin-num text-right font-medium text-foreground')}>{formatMoney(r.statement_closing_balance)}</td>
                  <td className={cn(td, 'text-right tabular-nums text-muted-foreground')}>{r._count?.lines ?? r.lines?.length ?? 0}</td>
                  <td className={td}><StatusChip kind="reconciliation" status={r.status} /></td>
                  <td className={cn(td, 'whitespace-nowrap text-muted-foreground')}>{formatDate(r.reconciled_at ?? r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function ReconciliationPage() {
  const navigate = useNavigate();
  // The bank account pages link here with ?bankAccountId=
  const [params, setParams] = useSearchParams();
  const id = params.get('bankAccountId') ?? '';
  const pick = (next: string) => setParams(next ? { bankAccountId: next } : {});

  const accountsQuery = useQuery({ queryKey: ['bankAccounts'], queryFn: financeService.getBankAccounts });
  const accounts: BankAccount[] = (accountsQuery.data?.data ?? []).filter((a) => a.isActive);
  const account = accounts.find((a) => a.id === id) ?? null;

  const pastQuery = useQuery({ queryKey: ['reconciliations'], queryFn: () => financeService.getReconciliations() });
  const past: BankReconciliation[] = (pastQuery.data?.data ?? []).filter((r) => !account || r.bankAccountId === account.id);

  return (
    <DashboardLayout active="finance" title="Bank Reconciliation">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 p-4">
        {accountsQuery.isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />)}</div>
        ) : accountsQuery.isError ? (
          <Card className="rounded-xl p-6"><FinanceEmptyState icon={Landmark} title="Could not load the accounts" action={{ label: 'Try again', onClick: () => accountsQuery.refetch() }} /></Card>
        ) : accounts.length === 0 ? (
          <Card className="rounded-xl p-6"><FinanceEmptyState icon={Landmark} title="No bank or cash account yet" description="Add one first, then match it to its bank statement here." action={{ label: 'New account', onClick: () => navigate('/finance/bank-accounts/new') }} /></Card>
        ) : account ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="ghost" size="sm" className="h-9 gap-1.5 text-xs text-muted-foreground" onClick={() => pick('')}><ArrowLeft className="size-4" /> All accounts</Button>
              <Select value={account.id} onValueChange={pick}>
                <SelectTrigger aria-label="Account" className="h-11 w-72 max-w-full bg-card text-sm font-medium"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      <span className="flex items-center gap-2"><BankTile account={a} className="size-7 text-[10px]" /> {accountName(a)}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {pastQuery.isLoading ? (
              <div className="h-40 animate-pulse rounded-xl bg-muted" />
            ) : pastQuery.isError ? (
              // Without the last statement the opening balance would be wrong
              <Card className="rounded-xl p-6"><FinanceEmptyState icon={History} title="Could not load the last statement" action={{ label: 'Try again', onClick: () => pastQuery.refetch() }} /></Card>
            ) : (
              <ReconcileWorkbench key={account.id} account={account} past={past} onDone={() => pick('')} />
            )}
          </>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">Choose the account whose bank statement you have.</p>
            <ReconcileAccountGrid accounts={accounts} onPick={pick} />
          </>
        )}
        {!accountsQuery.isLoading && !pastQuery.isError && <PastReconciliations rows={past} loading={pastQuery.isLoading} />}
      </div>
    </DashboardLayout>
  );
}
