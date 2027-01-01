import { useCompany } from '@/hooks/useBranding';
import { companyName, companyShort } from '@/lib/company';
import { resolveFileUrl } from '@/lib/documents';
import { cn } from '@/lib/utils';

/**
 * The company's logo: Mercon's own file on Mercon (`mercon`), else the logo saved in Settings, else
 * the company's name on a tile in its colour. `className` sizes the image; `compact` shows initials only.
 */
export default function CompanyLogo({ mercon, className, compact, light }: { mercon: string; className?: string; compact?: boolean; light?: boolean }) {
  const company = useCompany();
  if (company.mercon) return <img src={mercon} alt="MERCON" className={className} />;
  if (company.logoUrl) {
    // On a dark header a logo drawn for white paper needs paper under it
    return <img src={resolveFileUrl(company.logoUrl)} alt={companyName(company)} className={cn(className, 'object-contain', light && 'rounded bg-white p-0.5')} />;
  }
  const name = companyShort(company);
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase();
  return (
    <span className="inline-flex min-w-0 items-center gap-2.5" role="img" aria-label={companyName(company)}>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand text-sm font-extrabold text-white">{initials}</span>
      {!compact && <span className={cn('truncate text-base font-extrabold tracking-tight', light ? 'text-white' : 'text-[#2d2b2c]')}>{name}</span>}
    </span>
  );
}
