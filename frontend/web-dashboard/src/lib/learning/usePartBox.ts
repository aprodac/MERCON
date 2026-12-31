import { useEffect, useState } from 'react';
import { findPart } from './findPart';

export interface PartBox { top: number; left: number; width: number; height: number }

/** Where a button is now: scrolls to it, then follows it while the page scrolls or loads. */
export function usePartBox(name: string | undefined): PartBox | null {
  const [box, setBox] = useState<PartBox | null>(null);
  useEffect(() => {
    if (!name) { setBox(null); return; }
    findPart(name)?.scrollIntoView({ block: 'center', inline: 'nearest' });
    let last = '';
    const follow = () => {
      const r = findPart(name)?.getBoundingClientRect();
      const next = r ? { top: r.top - 6, left: r.left - 6, width: r.width + 12, height: r.height + 12 } : null;
      if (JSON.stringify(next) !== last) { last = JSON.stringify(next); setBox(next); }
    };
    follow();
    const timer = setInterval(follow, 120);
    return () => clearInterval(timer);
  }, [name]);
  return box;
}
