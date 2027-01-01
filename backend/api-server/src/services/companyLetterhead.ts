/** The company details every printed document carries, from Settings (MERCON's own artwork until some is uploaded). */
import { prisma } from '../db';
import { settingsDefaults } from '../utils/companyIdentity';
import { letterheadColor, withLetterhead, type LetterheadCompany } from '../utils/merconLetterhead';

export async function loadCompanyLetterhead(): Promise<{ company: LetterheadCompany; currency: string; timezone: string }> {
  const [settings, zatca] = await Promise.all([
    prisma.settings.findFirst(),
    prisma.zatcaConfig.findUnique({ where: { id: 'singleton' }, select: { sellerNameAr: true, vatNumber: true, crNumber: true } }),
  ]);
  return {
    company: withLetterhead({
      color: letterheadColor(settings?.primaryColor),
      nameEn: settings?.companyLegalName ?? settingsDefaults().companyLegalName,
      nameAr: settings?.companyNameAr || zatca?.sellerNameAr || null,
      vatNumber: settings?.vatNumber || zatca?.vatNumber || null,
      crNumber: settings?.crNumber || zatca?.crNumber || null,
      logoUrl: settings?.logoUrl ?? null,
      headerUrl: settings?.invoiceHeaderUrl ?? null,
      footerUrl: settings?.invoiceFooterUrl ?? null,
      stampUrl: settings?.invoiceStampUrl ?? null,
      address: settings?.companyAddress ?? null,
      phone: settings?.companyPhone ?? null,
      email: settings?.companyEmail ?? null,
      website: settings?.companyWebsite ?? null,
    }),
    currency: settings?.baseCurrency || 'SAR',
    timezone: settings?.timezone || 'Asia/Riyadh',
  };
}

/** The bank accounts printed on invoices and credit notes. */
export async function loadPrintedBanks() {
  const banks = await prisma.bankAccount.findMany({ where: { deletedAt: null, isActive: true, is_cash: false }, include: { account: { select: { name: true } } }, orderBy: { createdAt: 'asc' } });
  return banks.map((b) => ({ name: b.bank_name || b.account.name, accountNumber: b.account_number, iban: b.iban }));
}

/** A customer as printed in the "Invoice To" box: free-text billing address, else the national address. */
export function printedCustomer(c: { name: string; billing_address: string | null; building_number: string | null; street_name: string | null; district: string | null; postal_code: string | null; city: string | null; attention: string | null; vat_number: string | null }) {
  return {
    name: c.name,
    address: c.billing_address || [c.building_number && `Building No.: ${c.building_number}`, c.street_name, c.district, c.postal_code, c.city].filter(Boolean).join(', ') || null,
    attention: c.attention,
    vatNumber: c.vat_number,
  };
}

/** Response headers for a PDF made here. */
export function pdfHeaders(res: { setHeader(k: string, v: string): unknown }, name: string) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'document'}.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
}
