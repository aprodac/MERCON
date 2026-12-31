import { useState } from 'react';
import { cn } from '@/lib/utils';
import { TONE_CLASSES, partyTone } from './tones';

/** The party's logo; without one (or when it can't load), initials on a stable, name-derived tone tint. */
export function PartyAvatar({ name, logo, className }: { name: string; logo?: string | null; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const shape = 'flex size-7 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold';
  if (logo && failed !== logo) {
    return <img src={logo} alt="" onError={() => setFailed(logo)} className={cn(shape, 'bg-white object-contain', className)} />;
  }
  const initials = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
  const tone = TONE_CLASSES[partyTone(name)];
  return (
    <span aria-hidden="true" className={cn(shape, tone.bg, tone.fg, tone.border, className)}>
      {initials}
    </span>
  );
}
