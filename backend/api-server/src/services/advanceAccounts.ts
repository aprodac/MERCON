import type { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { AccountingError } from '../utils/accountingEngine';

/** Which account each kind of advance is held in: customer money is owed back, money paid out is an asset. */
const SLOTS = {
  defaultCustomerAdvanceAccountId: { party: 'Customer', type: 'Liability', label: 'Customer advances' },
  defaultProviderAdvanceAccountId: { party: 'Provider', type: 'Asset', label: 'Provider advances' },
  defaultEmployeeAdvanceAccountId: { party: 'Employee', type: 'Asset', label: 'Driver advances' },
} as const;

export type AdvanceAccounts = { [K in keyof typeof SLOTS]: string | null };
const KEYS = Object.keys(SLOTS) as (keyof typeof SLOTS)[];

/**
 * Settings → Advance accounts. A field left out is kept. Using up an advance posts to the account
 * set at that moment, so an account can't be swapped while advances held in it still have money left.
 */
export async function saveAdvanceAccounts(input: Partial<AdvanceAccounts>, userId?: string | null): Promise<AdvanceAccounts> {
  return prisma.$transaction(async (tx) => {
    const current = await tx.settings.findUniqueOrThrow({ where: { id: 'singleton' } });
    const data: Prisma.SettingsUpdateInput = {};
    for (const key of KEYS) {
      const next = input[key];
      if (next === undefined || next === current[key]) continue;
      const { party, type, label } = SLOTS[key];
      if (next) {
        const a = await tx.account.findUnique({ where: { id: next }, include: { bankAccount: { select: { id: true } } } });
        if (!a || a.account_type !== type || !a.is_postable || !a.isActive || a.deletedAt) {
          throw new AccountingError(`${label} must be an active, postable ${type} account.`, 'VALIDATION_ERROR', 400);
        }
        if (a.bankAccount) throw new AccountingError(`${label} can't be a bank or cash account.`, 'VALIDATION_ERROR', 400);
      }
      if (current[key]) {
        const open = await tx.advance.count({ where: { party_type: party, status: { in: ['Open', 'PartiallyApplied'] }, remaining_amount: { gt: 0 } } });
        if (open > 0) {
          throw new AccountingError(
            `${label}: ${open} ${open === 1 ? 'advance still has' : 'advances still have'} money left in the current account. Use or return ${open === 1 ? 'it' : 'them'} before changing the account.`,
            'ADVANCES_OPEN',
            409,
          );
        }
      }
      data[key] = next;
    }
    const s = Object.keys(data).length ? await tx.settings.update({ where: { id: 'singleton' }, data: { ...data, updated_by: userId } }) : current;
    return Object.fromEntries(KEYS.map((k) => [k, s[k]])) as AdvanceAccounts;
  });
}
