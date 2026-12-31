import { Link } from 'react-router-dom';
import { useFeedbackCount } from './useFeedbackCount';

/** Beside the header's Feedback button (which sends): opens the feedback that needs this person. */
export default function FeedbackCount() {
  const count = useFeedbackCount();
  if (!count) return null;
  const label = `${count} feedback ${count === 1 ? 'needs' : 'need'} you`;
  return (
    <Link
      to="/feedback"
      aria-label={label}
      title={label}
      className="-ml-1 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-[11px] font-bold tabular-nums text-white outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring"
    >
      {count > 99 ? '99+' : count}
    </Link>
  );
}
