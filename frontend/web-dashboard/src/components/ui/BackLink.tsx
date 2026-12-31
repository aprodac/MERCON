import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

/** "← Orders": the way back to the parent list. The page title itself is in the app header. */
export default function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="inline-flex w-fit shrink-0 items-center gap-1 text-xs font-semibold text-slate-500 hover:text-brand">
      <ArrowLeft className="h-3.5 w-3.5" /> {label}
    </Link>
  );
}
