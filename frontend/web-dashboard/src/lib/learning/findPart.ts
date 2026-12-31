const SELECTOR = 'button, a, input, textarea, [role=tab], [role=combobox], th, h1, h2, h3, p, span, label';
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

/** The thing on the page people know by this name: an exact name first, then one that starts with it, then one containing it. */
export function findPart(name: string, root: ParentNode = document.querySelector('[data-page-content]') ?? document.body): HTMLElement | null {
  const want = clean(name);
  let best: { el: HTMLElement; rank: number } | null = null;
  for (const el of root.querySelectorAll<HTMLElement>(SELECTOR)) {
    if (el.closest('[data-tour]')) continue;
    const plain = el.matches('p, span, label');
    const names = [el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.textContent, el.title].map(clean);
    // A button or box wins over plain text with the same name.
    const rank = (names.includes(want) ? 0 : names.some((n) => n.startsWith(want)) ? 2 : names.some((n) => n.includes(want)) ? 4 : 9) + (plain ? 1 : 0);
    if (rank >= 9 || (best && rank >= best.rank)) continue;
    const box = el.getBoundingClientRect();
    if (box.width > 0 && box.height > 0) best = { el, rank };
  }
  return best?.el ?? null;
}
