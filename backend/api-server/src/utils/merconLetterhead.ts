/**
 * MERCON's own letterhead for its tax invoices, used until artwork and details are saved in
 * Settings: production had none, so invoices printed with a stand-in header, no company VAT number
 * and no QR code. The names and numbers are the ones on MERCON's printed invoices.
 */
export interface LetterheadCompany {
  nameEn: string; nameAr: string | null; vatNumber: string | null; crNumber: string | null;
  logoUrl: string | null; headerUrl: string | null; footerUrl: string | null; stampUrl: string | null;
  address: string | null; phone: string | null; email: string | null; website: string | null;
}

/** Only for MERCON itself: another company on this software never gets MERCON's header or stamp. */
export function withLetterhead(c: LetterheadCompany): LetterheadCompany {
  if (!/\bmercon\b/i.test(c.nameEn)) return c;
  // Another VAT number is another legal entity: the bundled art has this one printed on it
  if (c.vatNumber && c.vatNumber !== '312709215800003') return c;
  return {
    ...c,
    nameAr: c.nameAr ?? 'شركة ميركون للخدمات اللوجستية',
    vatNumber: c.vatNumber ?? '312709215800003',
    crNumber: c.crNumber ?? '1009152862',
    headerUrl: c.headerUrl ?? 'bundled:mercon-top.png',
    footerUrl: c.footerUrl ?? 'bundled:mercon-bottom.png',
    stampUrl: c.stampUrl ?? 'bundled:mercon-stamp.png',
  };
}
