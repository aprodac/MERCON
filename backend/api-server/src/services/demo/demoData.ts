/**
 * Demo data on a demo server, run from the Linaul Control Center (company → Demo data tab).
 *
 *   load   put a demo pack in (only while the company has no trips, so it never mixes with real work)
 *   clear  remove the company's business data: trips, customers, drivers, trucks, quotations,
 *          locations, finance (invoices, bills, expenses, advances, journals) and driver logins.
 *          Office users, settings, plan, chart of accounts and the audit log stay.
 *   reset  clear, then load
 *
 * Switched off unless this server runs with DEMO_DATA=on — set only on the Linaul demo stack
 * (ci-cd-dev.yml, linaul-demo job). A live company's server answers 403 whatever the Control
 * Center asks, so a mis-click there can never wipe real data.
 */
import { Prisma, Role } from '@prisma/client';
import { prisma } from '../../db';
import { DEMO_MARKER } from './marker';
import { loadTamilNaduDemo, type DemoLoadResult } from './tamilNaduPack';

export const DEMO_PACKS = {
  'tamil-nadu': {
    label: 'Tamil Nadu transporter',
    description: 'Namakkal fleet in ₹: 8 customers, 10 trucks (TN plates), 10 drivers with bata rates, about 490 trips over three months with advance, diesel, toll, bata and the driver’s kanakku, invoices with GST and full books (Profit & Loss, Balance Sheet). Switches the company to India (INR, IST, +91).',
    load: loadTamilNaduDemo,
  },
} as const;
export type DemoPackKey = keyof typeof DEMO_PACKS;
export const isDemoPack = (v: unknown): v is DemoPackKey => typeof v === 'string' && v in DEMO_PACKS;

export class DemoDataError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export const demoDataEnabled = () => process.env.DEMO_DATA === 'on';

// Every table reached from these by foreign keys goes too (checked: never User, Settings,
// Account, the plan or audit_logs). Listed explicitly so the reset reads as what it does.
const BUSINESS_TABLES = [
  'Trip', 'Customer', 'Driver', 'Vehicle', 'Location', 'Quotation',
  'Invoice', 'Bill', 'Expense', 'Advance', 'JournalEntry', 'DriverSettlement', 'PayrollRun', 'Employee',
];

async function present(tables: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const t of tables) {
    const [{ r }] = await prisma.$queryRawUnsafe<{ r: string | null }[]>(`SELECT to_regclass('"${t}"')::text AS r`);
    if (r) out.push(`"${t}"`);
  }
  return out;
}

export async function demoDataStatus() {
  const [trips, demoTrips, customers, drivers, trucks, last] = await Promise.all([
    prisma.trip.count({ where: { deletedAt: null } }),
    prisma.trip.count({ where: { created_by: DEMO_MARKER } }),
    prisma.customer.count({ where: { deletedAt: null } }),
    prisma.driver.count({ where: { deletedAt: null } }),
    prisma.vehicle.count({ where: { deletedAt: null } }),
    prisma.auditLog.findFirst({ where: { action: { in: ['DEMO_DATA_LOADED', 'DEMO_DATA_RESET', 'DEMO_DATA_CLEARED'] } }, orderBy: { createdAt: 'desc' } }),
  ]);
  const meta = (last?.metadata ?? {}) as Record<string, unknown>;
  return {
    enabled: demoDataEnabled(),
    packs: Object.entries(DEMO_PACKS).map(([key, p]) => ({ key, label: p.label, description: p.description })),
    counts: { trips, demo_trips: demoTrips, customers, drivers, trucks },
    last: last ? { action: last.action, at: last.createdAt.toISOString(), pack: (meta.pack as string) ?? null, by: (meta.by as string) ?? null } : null,
  };
}

/** Removes the company's business data (see the header). Returns how many trips went. */
export async function clearBusinessData(): Promise<{ trips: number }> {
  const trips = await prisma.trip.count();
  const tables = await present(BUSINESS_TABLES);
  await prisma.$transaction(async (tx) => {
    // Settings point at the demo pack's accounts; let go of them before those accounts go.
    await tx.settings.updateMany({
      data: {
        defaultEmployeeAdvanceAccountId: null, defaultReceivableAccountId: null, defaultRevenueAccountId: null,
        defaultVatOutputAccountId: null, defaultPayableAccountId: null, defaultRetainedEarningsAccountId: null,
        defaultExpenseAccountId: null, expenseAccountMap: Prisma.DbNull,
        defaultBankChargesAccountId: null, bankTransferPrices: Prisma.DbNull,
      },
    });
    if (tables.length) await tx.$executeRawUnsafe(`TRUNCATE ${tables.join(', ')} CASCADE`);
    await tx.notification.deleteMany({});
    // Driver logins (their Driver rows are gone); office users and Linaul's accounts stay.
    await tx.user.deleteMany({ where: { role: Role.Driver, isSuperAdmin: false } });
    await tx.bankAccount.deleteMany({ where: { account: { created_by: DEMO_MARKER } } });
    await tx.account.deleteMany({ where: { created_by: DEMO_MARKER } });
  });
  return { trips };
}

export async function runDemoData(action: 'load' | 'reset' | 'clear', pack: DemoPackKey | null): Promise<{ cleared?: { trips: number }; loaded?: DemoLoadResult }> {
  if (!demoDataEnabled()) throw new DemoDataError(403, 'DEMO_DATA_OFF', 'Demo data is switched off on this server (it is not a demo server).');
  if (action !== 'clear' && !pack) throw new DemoDataError(400, 'VALIDATION_ERROR', 'Choose a demo pack.');
  if (action === 'load') {
    const trips = await prisma.trip.count();
    if (trips > 0) throw new DemoDataError(409, 'HAS_DATA', `This company already has ${trips} trips. Use Reset to start again from the demo pack.`);
  }
  const out: { cleared?: { trips: number }; loaded?: DemoLoadResult } = {};
  if (action !== 'load') out.cleared = await clearBusinessData();
  if (action !== 'clear') out.loaded = await DEMO_PACKS[pack as DemoPackKey].load();
  return out;
}
