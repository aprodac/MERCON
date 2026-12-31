import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export function OverviewCard({ title, note, link, action, className, children }: {
  title: string; note?: ReactNode; link?: { to: string; label: string }; action?: ReactNode; className?: string; children: ReactNode;
}) {
  return (
    <Card className={cn('min-w-0 gap-0 rounded-xl p-0 shadow-xs', className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3.5 pb-2">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {note && <span className="text-[11px] text-muted-foreground">{note}</span>}
        <span className="flex-1" />
        {action}
        {link && (
          <Link to={link.to} className="inline-flex items-center gap-1 rounded text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            {link.label}<ArrowRight className="size-3" />
          </Link>
        )}
      </div>
      <div className="flex flex-1 flex-col px-4 pb-4">{children}</div>
    </Card>
  );
}
