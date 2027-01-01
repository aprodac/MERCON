import { isMerconName, MERCON_CR_NUMBER, MERCON_VAT_NUMBER } from '@mercon/shared-types';
import { isMercon } from './companyIdentity';

/**
 * MERCON's own letterhead for its tax invoices, used until artwork and details are saved in
 * Settings: production had none, so invoices printed with a stand-in header, no company VAT number
 * and no QR code. The names and numbers are the ones on MERCON's printed invoices.
 */
export interface LetterheadCompany {
  nameEn: string; nameAr: string | null; vatNumber: string | null; crNumber: string | null;
  logoUrl: string | null; headerUrl: string | null; footerUrl: string | null; stampUrl: string | null;
  /** Colour of the name and footer band when there is no artwork; unset = Mercon's orange. */
  color?: string | null;
  address: string | null; phone: string | null; email: string | null; website: string | null;
}

/** Mercon prints in the orange it always has, whatever its screen colour; others in their brand colour. */
export const letterheadColor = (primaryColor: string | null | undefined): string | null =>
  !isMercon() && primaryColor && /^#[0-9a-f]{6}$/i.test(primaryColor) ? primaryColor : null;

/** Only for MERCON itself: another company on this software never gets MERCON's header or stamp. */
export function withLetterhead(c: LetterheadCompany): LetterheadCompany {
  if (!isMercon() || !isMerconName(c.nameEn)) return c;
  // Another VAT number is another legal entity: the bundled art has this one printed on it
  if (c.vatNumber && c.vatNumber !== MERCON_VAT_NUMBER) return c;
  return {
    ...c,
    // The name a new installation starts with is not the company's name
    nameEn: /^mercon( operations ltd\.?)?$/i.test(c.nameEn.trim()) ? 'Mercon Logistics Services Company' : c.nameEn,
    nameAr: c.nameAr ?? 'شركة ميركون للخدمات اللوجستية',
    vatNumber: c.vatNumber ?? MERCON_VAT_NUMBER,
    crNumber: c.crNumber ?? MERCON_CR_NUMBER,
    headerUrl: c.headerUrl ?? 'bundled:mercon-top.png',
    footerUrl: c.footerUrl ?? 'bundled:mercon-bottom.png',
    stampUrl: c.stampUrl ?? 'bundled:mercon-stamp.png',
  };
}
