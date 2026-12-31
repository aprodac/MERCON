import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/** A page or area icon on a light tile of its sidebar colour. */
export default function AreaIcon({ icon: Icon, tone, className }: { icon: LucideIcon; tone: string; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl', tone, className)}>
      <span className="absolute inset-0 bg-current opacity-[0.12]" />
      <Icon size={20} className="relative" />
    </span>
  );
}
