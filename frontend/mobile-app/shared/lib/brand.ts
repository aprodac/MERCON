/**
 * The brand a build shows on screen: name, logos, support address.
 *
 * Which brand is fixed at build time by APP_CLIENT (each app's app.config.ts
 * puts it in `extra.client`). Mercon is the default, so a Mercon build shows
 * exactly what it showed before this file existed.
 *
 * Logos are required statically (Metro can only bundle literal requires), so
 * every client's logos ship in every build. They are small.
 */
import Constants from 'expo-constants';

type BrandKey = 'mercon' | 'linaul';

interface Brand {
  key: BrandKey;
  /** Word mark shown next to the logo, e.g. "MERCON". */
  wordmark: string;
  /** Name used in sentences, e.g. "Mercon". */
  name: string;
  /** Company line, e.g. "MERCON Logistics". */
  company: string;
  /** Driver app's name, e.g. "Mercon Driver". */
  driverApp: string;
  supportEmail: string;
  /** Square-ish mark (no text) for top bars, the drawer and splash overlays. */
  mark: number;
  /** Mark as a WebP, used where the Mercon build always used the WebP file. */
  markWebp: number;
  /** Full logo with the name, for the login screen. */
  logo: number;
}

const BRANDS: Record<BrandKey, Brand> = {
  mercon: {
    key: 'mercon',
    wordmark: 'MERCON',
    name: 'Mercon',
    company: 'MERCON Logistics',
    driverApp: 'Mercon Driver',
    supportEmail: 'support@mercon.sa',
    mark: require('../assets/images/merconclosed.png'),
    markWebp: require('../assets/images/merconclosed-logo.webp'),
    logo: require('../assets/images/mercon-logo.png'),
  },
  linaul: {
    key: 'linaul',
    wordmark: 'Linaul',
    name: 'Linaul',
    company: 'Linaul',
    driverApp: 'Linaul Driver',
    // Same contact address as linaul.com until Linaul has its own support mailbox.
    supportEmail: 'ilanusman03@gmail.com',
    mark: require('../assets/images/linaul/mark.png'),
    markWebp: require('../assets/images/linaul/mark.png'),
    logo: require('../assets/images/linaul/logo.png'),
  },
};

const key = (Constants.expoConfig?.extra?.client as BrandKey | undefined) ?? 'mercon';

export const BRAND: Brand = BRANDS[key] ?? BRANDS.mercon;

/** True for the Mercon build: text is left exactly as written. */
export const IS_MERCON_BRAND = BRAND.key === 'mercon';

/**
 * Puts this build's brand into fixed copy that names Mercon ("About MERCON",
 * "Email MERCON support", the Urdu "مرکون"). A Mercon build gets the text back
 * unchanged. Only for app copy — never pass customer or company data through it.
 */
export function brandText(text: string): string {
  if (IS_MERCON_BRAND) return text;
  return text
    .replace(/MERCON LOGISTICS/g, BRAND.company.toUpperCase())
    .replace(/M(?:ERCON|ercon) Logistics/g, BRAND.company)
    .replace(/MERCON|Mercon/g, BRAND.name)
    .replace(/مرکون/g, BRAND.name);
}
