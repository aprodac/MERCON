import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import Btn from '@/components/ui/Btn';
import { findPart } from '@/lib/learning/findPart';
import { PAGE_GUIDES, type GuidePart } from '@/lib/learning/guides';
import { endTour, markSeen, openHelp, useHelp } from '@/lib/learning/helpStore';
import { helpPageFor } from '@/lib/learning/learning';

const CARD_WIDTH = 320;
const GAP = 14;
const LOAD_WAIT = 4000;

/** Goes round the open page: lights up one button at a time and says what it does. Nothing can be clicked by accident. */
export default function Walkthrough() {
  const { pathname } = useLocation();
  const { tour } = useHelp();
  const page = helpPageFor(pathname);
  const here = !!tour && page?.id === tour && page.path === pathname;
  const started = useRef<string | null>(null);

  useEffect(() => {
    if (here) { started.current = tour; return; }
    // Left the page, or never got there (no access).
    if (tour && started.current === tour) { started.current = null; endTour(); return; }
    started.current = null;
    if (!tour) return;
    const t = setTimeout(endTour, 8000);
    return () => clearTimeout(t);
  }, [here, tour]);

  return here ? createPortal(<Tour key={tour} pageId={tour} label={page.label} />, document.body) : null;
}

function Tour({ pageId, label }: { pageId: string; label: string }) {
  const guide = PAGE_GUIDES[pageId];
  // Parts the user can see now: some buttons only show with data, or for some people.
  const [parts, setParts] = useState<GuidePart[] | null>(null);
  const [index, setIndex] = useState(-1);
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const [cardHeight, setCardHeight] = useState(180);

  useEffect(() => {
    const all = guide?.parts ?? [];
    const until = Date.now() + LOAD_WAIT;
    const look = () => {
      const found = all.filter((p) => findPart(p.find));
      if (found.length < all.length && Date.now() < until) return;
      setParts(found);
      clearInterval(timer);
    };
    const timer = setInterval(look, 200);
    return () => clearInterval(timer);
  }, [guide]);

  const total = parts?.length ?? 0;
  const done = index >= total;
  const part = parts?.[index];

  // Follows the button while the page scrolls or loads.
  useEffect(() => {
    if (!part) { setBox(null); return; }
    findPart(part.find)?.scrollIntoView({ block: 'center', inline: 'nearest' });
    let last = '';
    const follow = () => {
      const r = findPart(part.find)?.getBoundingClientRect();
      const next = r ? { top: r.top - 6, left: r.left - 6, width: r.width + 12, height: r.height + 12 } : null;
      if (JSON.stringify(next) !== last) { last = JSON.stringify(next); setBox(next); }
    };
    follow();
    const timer = setInterval(follow, 120);
    return () => clearInterval(timer);
  }, [part]);

  const finish = useCallback(() => { markSeen(pageId); endTour(); }, [pageId]);
  const next = useCallback(() => { if (parts) { if (index >= total) finish(); else setIndex(index + 1); } }, [parts, index, total, finish]);
  const back = useCallback(() => setIndex((i) => Math.max(-1, i - 1)), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') endTour();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') back();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [next, back]);

  useEffect(() => {
    card.current?.focus();
    if (card.current) setCardHeight(card.current.offsetHeight);
  }, [index, box, parts]);

  const width = Math.min(CARD_WIDTH, window.innerWidth - 24);
  const clamp = (n: number, max: number) => Math.max(12, Math.min(n, max));
  let place = { left: (window.innerWidth - width) / 2, top: (window.innerHeight - cardHeight) / 2 };
  if (box) {
    const below = box.top + box.height + GAP;
    const above = box.top - GAP - cardHeight;
    const maxTop = window.innerHeight - cardHeight - 12;
    const left = clamp(box.left + box.width / 2 - width / 2, window.innerWidth - width - 12);
    if (below <= maxTop) place = { left, top: below };
    else if (above >= 12) place = { left, top: above };
    // A tall part: beside it, or over its lower end when there is no room.
    else place = { left: box.left + box.width + GAP + width < window.innerWidth ? box.left + box.width + GAP : clamp(box.left - GAP - width, window.innerWidth - width - 12), top: maxTop };
  }

  return (
    <div data-tour className="fixed inset-0 z-[100000]">
      {box ? (
        <div className="pointer-events-none absolute rounded-xl ring-2 ring-brand transition-all duration-200" style={{ ...box, boxShadow: '0 0 0 9999px rgba(15,23,42,.6)' }} />
      ) : (
        <div className="absolute inset-0 bg-slate-900/60" />
      )}
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-label={`Walkthrough: ${label}`}
        tabIndex={-1}
        style={{ ...place, width }}
        className="absolute rounded-2xl border border-black/[0.06] bg-card p-4 shadow-2xl outline-none dark:border-white/10"
      >
        <div className="mb-1.5 flex items-start justify-between gap-2">
          <h2 className="text-base font-bold text-foreground">{index < 0 ? label : done ? 'That’s this page' : part?.find.replace(/[(,]\s*$/, '').trim()}</h2>
          <button type="button" onClick={endTour} aria-label="Stop the walkthrough" className="-mr-1 -mt-1 grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"><X size={16} /></button>
        </div>
        <p aria-live="polite" className="text-sm leading-relaxed text-muted-foreground">
          {index < 0 ? guide?.about : done ? 'Click Help at the top of any page for its steps, videos and word list.' : part?.text}
        </p>
        <div className="mt-4 flex items-center gap-2">
          <span className="flex-1 text-xs text-muted-foreground">{index >= 0 && !done ? `${index + 1} of ${total}` : ''}</span>
          {index >= 0 && !done && <Btn label="Back" variant="ghost" size="sm" onClick={back} />}
          {done && <Btn label="See the steps" variant="outline" size="sm" onClick={() => { finish(); openHelp(); }} />}
          <Btn label={index < 0 ? 'Start' : done ? 'Done' : 'Next'} size="sm" isLoading={!parts} onClick={next} />
        </div>
      </div>
    </div>
  );
}
