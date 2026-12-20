/**
 * Arrival times (ETA) on the customer tracking pages, switched by ops from the
 * operator app (owner, 20 Dec): one switch for all companies, and per company
 * On / Off / "same as all companies". A link can still override its company
 * (Links → link → What the page shows). Effective: link → company → all companies.
 */
import type { PrismaClient } from '@prisma/client';

export interface EtaCompany {
  id: string;
  name: string;
  logo_url: string | null;
  /** Null = same as all companies. */
  show_eta: boolean | null;
  /** What the company's pages do now. */
  effective: boolean;
  /** Tracking switched off for the company altogether — no pages at all. */
  tracking_enabled: boolean;
}

export interface EtaSettings {
  all_companies: boolean;
  companies: EtaCompany[];
}

const SETTINGS_ID = 'singleton';

export async function getEtaSettings(db: PrismaClient): Promise<EtaSettings> {
  const [s, customers] = await Promise.all([
    db.settings.findFirst({ select: { tracking_show_eta: true } }),
    db.customer.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, logo_url: true, tracking_show_eta: true, tracking_enabled: true },
      orderBy: { name: 'asc' },
      take: 1000,
    }),
  ]);
  const all = s?.tracking_show_eta ?? true;
  return {
    all_companies: all,
    companies: customers.map((c) => ({
      id: c.id,
      name: c.name,
      // Inline (base64) logos are not sent to the list; the app shows initials instead.
      logo_url: c.logo_url && !c.logo_url.startsWith('data:') ? c.logo_url : null,
      show_eta: c.tracking_show_eta,
      effective: c.tracking_show_eta ?? all,
      tracking_enabled: c.tracking_enabled,
    })),
  };
}

export async function setAllCompaniesEta(db: PrismaClient, on: boolean): Promise<void> {
  const existing = await db.settings.findFirst({ select: { id: true } });
  if (existing) await db.settings.update({ where: { id: existing.id }, data: { tracking_show_eta: on } });
  else await db.settings.create({ data: { id: SETTINGS_ID, tracking_show_eta: on } });
}

/** False when there is no such company. */
export async function setCompanyEta(db: PrismaClient, customerId: string, value: boolean | null): Promise<boolean> {
  const r = await db.customer.updateMany({ where: { id: customerId, deletedAt: null }, data: { tracking_show_eta: value } });
  return r.count > 0;
}
