import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Account, Settings } from '@mercon/shared-types';

import { SettingsRow, SettingsSection } from '@/components/settings/SettingsKit';
import { FixLink } from '@/components/finance/kit';
import Btn from '@/components/ui/Btn';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { financeService } from '@/services/financeService';
import { settingsService, type AdvanceAccounts } from '@/services/settingsService';

const NONE = '__none';

const SLOTS: { key: keyof AdvanceAccounts; label: string; type: 'Asset' | 'Liability'; description: string }[] = [
  { key: 'defaultCustomerAdvanceAccountId', label: 'Customer advances', type: 'Liability', description: 'Money customers pay before they are invoiced.' },
  { key: 'defaultProviderAdvanceAccountId', label: 'Provider advances', type: 'Asset', description: 'Money you pay a provider ahead of their bill.' },
  { key: 'defaultEmployeeAdvanceAccountId', label: 'Driver advances', type: 'Asset', description: 'Cash given to drivers for salary or a trip.' },
];

const saved = (s: Settings): AdvanceAccounts => ({
  defaultCustomerAdvanceAccountId: s.defaultCustomerAdvanceAccountId ?? null,
  defaultProviderAdvanceAccountId: s.defaultProviderAdvanceAccountId ?? null,
  defaultEmployeeAdvanceAccountId: s.defaultEmployeeAdvanceAccountId ?? null,
});

/** The ledger account each kind of advance is held in. New Advance links here (#advance-accounts). */
export function AdvanceAccountsSection({ settings, canEdit }: { settings: Settings; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const { hash } = useLocation();
  const anchor = useRef<HTMLDivElement>(null);
  const current = saved(settings);
  const currentKey = JSON.stringify(current);
  const [picks, setPicks] = useState<AdvanceAccounts>(current);
  useEffect(() => setPicks(JSON.parse(currentKey)), [currentKey]);

  const accounts = useQuery({ queryKey: ['accounts', 'all-active'], queryFn: () => financeService.getAccounts({ include_inactive: false }) });
  const banks = useQuery({ queryKey: ['bank-accounts'], queryFn: () => financeService.getBankAccounts() });
  const bankIds = new Set(((banks.data?.data ?? []) as any[]).map((b) => b.accountId));
  const all = ((accounts.data?.data ?? []) as Account[]).filter((a) => a.is_postable && !bankIds.has(a.id));

  useEffect(() => {
    if (hash === '#advance-accounts') anchor.current?.scrollIntoView({ block: 'center' });
  }, [hash]);

  const save = useMutation({
    mutationFn: () => settingsService.updateAdvanceAccounts(picks),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      queryClient.invalidateQueries({ queryKey: ['expenses', 'ledger-setup'] });
      toast.success('Advance accounts saved');
    },
    onError: (err: any) => toast.error(err?.response?.data?.error?.message || 'Failed to save the advance accounts'),
  });

  return (
    <div ref={anchor} id="advance-accounts">
      <SettingsSection
        title="Advance accounts"
        description={canEdit
          ? 'The ledger account each kind of advance is kept in until it is used. An advance can’t be recorded until its account is chosen.'
          : 'The ledger account each kind of advance is kept in until it is used. Only admins can change it.'}
        action={canEdit ? <Btn label="Save" size="sm" disabled={JSON.stringify(picks) === currentKey} isLoading={save.isPending} onClick={() => save.mutate()} /> : undefined}
      >
        {SLOTS.map(({ key, label, type, description }) => {
          const options = all.filter((a) => a.account_type === type);
          const missing = canEdit && accounts.isSuccess && options.length === 0;
          return (
            <SettingsRow
              key={key}
              label={label}
              htmlFor={key}
              description={<>{description} {type} account.{missing && <FixLink to="/finance/chart-of-accounts" label={type === 'Asset' ? 'Add an asset account' : 'Add a liability account'} refresh="accounts" />}</>}
            >
              <Select value={picks[key] || NONE} disabled={!canEdit || !accounts.isSuccess} onValueChange={(v) => v && setPicks((p) => ({ ...p, [key]: v === NONE ? null : v }))}>
                <SelectTrigger id={key} className="h-9 w-full sm:w-[280px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Not set</SelectItem>
                  {options.map((a) => <SelectItem key={a.id} value={a.id}>{a.account_code} {a.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </SettingsRow>
          );
        })}
      </SettingsSection>
    </div>
  );
}
