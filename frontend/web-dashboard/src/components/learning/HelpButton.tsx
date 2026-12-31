import { CircleHelp } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { toggleHelp } from '@/lib/learning/helpStore';
import { helpPageFor, videosFor } from '@/lib/learning/learning';
import { useLearningVideos } from '@/lib/learning/useLearningVideos';
import { cn } from '@/lib/utils';

/** Opens the Help panel. A dot says this page has a video the user hasn't watched. */
export default function HelpButton({ className }: { className?: string }) {
  const { pathname } = useLocation();
  const { videos, enabled } = useLearningVideos();
  if (!enabled) return null;
  const isNew = videosFor(helpPageFor(pathname), videos).own.some((v) => !v.watched);
  const label = isNew ? 'Help for this page: a video you have not watched' : 'Help for this page';
  return (
    <button
      type="button"
      onClick={toggleHelp}
      aria-label={label}
      title={label}
      className={cn(
        'relative inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-[13px] font-bold text-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
    >
      <CircleHelp size={16} />
      <span className="hidden xl:inline">Help</span>
      {isNew && <span className="absolute right-1 top-1 size-2 rounded-full bg-brand" />}
    </button>
  );
}
