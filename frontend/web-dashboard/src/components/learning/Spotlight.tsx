import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { findPart } from '@/lib/learning/findPart';
import { hideSpot, useHelp } from '@/lib/learning/helpStore';
import { HELP_PAGES } from '@/lib/learning/learning';
import { usePartBox } from '@/lib/learning/usePartBox';

const LOAD_WAIT = 6000;
const SHOWN_FOR = 8000;

/** "Show me" from a video: lights up one button while the video stays open beside it. The page can still be used. */
export default function Spotlight() {
  const { open, spot } = useHelp();
  const { pathname } = useLocation();
  const [found, setFound] = useState<typeof spot>(null);
  const page = spot && HELP_PAGES.find((p) => p.id === spot.page);
  const here = open && !!page && page.path === pathname;

  useEffect(() => {
    setFound(null);
    if (!spot) return;
    const until = Date.now() + LOAD_WAIT;
    const timer = setInterval(() => {
      if (here && findPart(spot.part)) setFound(spot);
      else if (Date.now() < until) return;
      else {
        toast.info(`“${spot.part}” is not on the screen right now.`);
        hideSpot();
      }
      clearInterval(timer);
    }, 150);
    return () => clearInterval(timer);
  }, [spot, here]);

  useEffect(() => {
    if (!found) return;
    const timer = setTimeout(hideSpot, SHOWN_FOR);
    const content = document.querySelector('[data-page-content]');
    content?.addEventListener('pointerdown', hideSpot);
    return () => { clearTimeout(timer); content?.removeEventListener('pointerdown', hideSpot); };
  }, [found]);

  const lit = here && found === spot ? spot : null;
  const box = usePartBox(lit?.part);
  const area = box && document.querySelector('[data-page-content]')?.getBoundingClientRect();
  if (!lit || !box || !area) return null;

  return createPortal(
    <div data-tour className="pointer-events-none fixed z-30 overflow-hidden animate-fade-in" style={{ top: area.top, left: area.left, width: area.width, height: area.height }}>
      <div
        className="absolute rounded-xl ring-[3px] ring-brand transition-all duration-200"
        style={{ top: box.top - area.top, left: box.left - area.left, width: box.width, height: box.height, boxShadow: '0 0 0 9999px rgba(62,60,61,.5)' }}
      />
      <p className="sr-only" role="status">{lit.part} is lit up on the page.</p>
    </div>,
    document.body,
  );
}
