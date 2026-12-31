import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';

/**
 * "Go and fix it" link beside a failed check. Opens in a new tab so the half-filled form stays,
 * and re-reads the check when the person comes back to this one.
 */
export function FixLink({ to, label, refresh }: { to: string; label: string; refresh: string }) {
  const queryClient = useQueryClient();
  const opened = useRef(false);

  useEffect(() => {
    const onFocus = () => {
      if (opened.current) queryClient.invalidateQueries({ queryKey: [refresh] });
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [queryClient, refresh]);

  return (
    <>{' '}<a
      href={to}
      target="_blank"
      rel="noreferrer"
      onClick={() => { opened.current = true; }}
      className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-brand underline hover:text-brand-hover"
    >
      {label} <ExternalLink className="size-3" aria-label="(opens in a new tab)" />
    </a></>
  );
}

/** For "No open accounting period covers this date". */
export function OpenPeriodLink() {
  return <FixLink to="/finance/periods" label="Open a period" refresh="accounting-periods" />;
}
