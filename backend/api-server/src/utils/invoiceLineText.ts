/**
 * An invoice line's text can carry details after the main description:
 * "Wooden crating · whole job — Crates: 12 · Fragile: Yes". The tax invoice PDF prints the details
 * on a second, smaller row; everywhere else (ZATCA, the apps) the whole text is shown.
 */
export const DETAIL_SEP = ' — ';
const MAX_DETAILS = 180;

/** Main text plus details (cut to a readable length); just the main text when there are none. */
export function withDetails(main: string, details: string | null | undefined): string {
  const d = (details ?? '').trim();
  if (!d) return main;
  return `${main}${DETAIL_SEP}${d.length > MAX_DETAILS ? `${d.slice(0, MAX_DETAILS - 1).trimEnd()}…` : d}`;
}

/** Splits a stored line text back into the main description and its details. */
export function splitDetails(text: string): { main: string; details: string | null } {
  const i = text.indexOf(DETAIL_SEP);
  if (i <= 0) return { main: text, details: null };
  return { main: text.slice(0, i), details: text.slice(i + DETAIL_SEP.length).trim() || null };
}
