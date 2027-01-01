import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { settingsService } from '@/services/settingsService';
import { resolveFileUrl } from '@/lib/documents';
import { setAppCurrency } from '@/lib/currency';
import { getCompany, type Company } from '@/lib/company';

/**
 * This deployment's branding (appName/logoUrl/primaryColor), fetched once and
 * shared via react-query's cache across every caller — safe to call from
 * multiple components (LoginPage, Sidebar, BrandLogo) without duplicate
 * requests. Unauthenticated endpoint, so it works pre-login too.
 */
export function useBranding() {
  return useQuery({
    queryKey: ['settings', 'public'],
    queryFn: settingsService.getPublic,
    staleTime: 5 * 60 * 1000,
  });
}

/** Whose dashboard this is (lib/company), drawn again once the public settings arrive. */
export function useCompany(): Company {
  useBranding();
  return getCompany();
}

/** Pages written in Mercon's fixed orange follow another company's colour through these (vite.config: companyAccent). */
function applyAccent({ mercon, color }: Company) {
  const root = document.documentElement.style;
  if (mercon) { root.removeProperty('--company-accent'); root.removeProperty('--company-accent-dark'); root.removeProperty('--company-accent-light'); return; }
  root.setProperty('--company-accent', color);
  root.setProperty('--company-accent-dark', `color-mix(in srgb, ${color} 85%, black)`);
  root.setProperty('--company-accent-light', `color-mix(in srgb, ${color} 75%, white)`);
}

/** The browser-tab icon: Mercon's own file, the company's logo, or its first letter in its colour. */
function applyIcon({ mercon, logoUrl, color, appName, legalName }: Company) {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link || mercon) return;
  const letter = ([...(legalName || appName || '•')][0] ?? '•').toUpperCase().replace(/[<&>]/g, '•');
  link.type = '';
  link.href = logoUrl ? resolveFileUrl(logoUrl) : `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${color}"/><text x="16" y="23" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="20" fill="#fff">${letter}</text></svg>`)}`;
}

/**
 * Applies the fetched branding to the page: writes --color-brand (every
 * bg-brand/text-brand/... Tailwind utility reads this at paint time, so one
 * write reskins the whole app) and sets document.title. Mount once near the
 * app root — LoginPage and the authenticated shell both render underneath it.
 */
export function useApplyBranding() {
  const { data } = useBranding();

  useEffect(() => {
    // Before the answer too: the company kept from the last visit
    applyAccent(getCompany());
    applyIcon(getCompany());
    const cached = getCompany();
    const primaryColor = data?.primaryColor ?? (cached.mercon ? null : cached.color);
    if (primaryColor) {
      document.documentElement.style.setProperty('--color-brand', primaryColor);
      document.documentElement.style.setProperty(
        '--color-brand-hover',
        `color-mix(in srgb, ${primaryColor} 80%, black)`,
      );
      document.documentElement.style.setProperty(
        '--color-brand-light',
        `color-mix(in srgb, ${primaryColor} 10%, white)`,
      );
    }
    if (!data) return;
    if (data.appName) document.title = data.appName;
    // Money labels read the currency when they draw: if it changed (first visit, or the Control
    // Center switched the region), reload once so every screen shows it.
    if (setAppCurrency(data.baseCurrency)) window.location.reload();
  }, [data]);
}

/** This deployment's country (Settings.defaultCountryCode), e.g. 'SA' or 'IN'. */
export function useDeploymentCountry(): string {
  const { data } = useBranding();
  return (data?.defaultCountryCode || 'SA').toUpperCase();
}

/**
 * Driver bata & kanakku (trip advance / bata / balance) was built for an Indian
 * (Tamil Nadu) company on Linaul. It is not part of the Saudi deployments
 * (Mercon): shown only where the deployment's country is India.
 */
export function useKanakkuEnabled(): boolean {
  return useDeploymentCountry() === 'IN';
}
