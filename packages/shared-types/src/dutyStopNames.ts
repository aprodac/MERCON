/**
 * A checked customer-app screenshot on a 10 / 12 hours duty becomes a stop named
 * "<place> load N" / "<place> offload N". N used to be fixed when the stop was made
 * (how many of that kind existed then), so after a screenshot was taken off a stop
 * or re-checked the numbers no longer followed the order: "Load 1, Offload 1,
 * Offload 2, Load 3, Offload 2" (Lazin, 14 Nov #9581). The number is now counted
 * from the stop order — the server rewrites the names after every change, and the
 * operator app shows them recounted, so older trips read right too.
 *
 * Counted over the whole duty, not per place: the place is whatever the screenshot was read as, so
 * "Riyadh" and "الرياض" (same city) each had their own load 1, and the list read "Riyadh load 1,
 * offload 1, load 1, Riyadh offload 1, Riyadh load 2, Riyadh load 3, offload 2…" (Lazin 16 Nov,
 * #9778–#9779: "load 1, offload 1, load 2, offload 2, load 3, offload 3 — in that order").
 */

const NUMBERED = /^(.*?)\s+(load|offload)\s+\d+$/i;

export interface NamedStop {
  id: string;
  location_name: string | null;
}

/** "Riyadh load 3" → { place: 'Riyadh', word: 'load' }; null for any other name. */
export function dutyStopName(name: string | null | undefined): { place: string; word: 'load' | 'offload' } | null {
  const m = NUMBERED.exec((name ?? '').trim());
  if (!m) return null;
  return { place: m[1].trim(), word: m[2].toLowerCase() === 'load' ? 'load' : 'offload' };
}

/**
 * The names the numbered stops should have, in the order given (the trip's stop
 * order): the duty's loads counted 1, 2, 3… and its offloads 1, 2, 3…, whatever the
 * place. Only stops whose name changes are returned; stops with any other name are
 * left alone.
 */
export function renumberDutyStops(stops: NamedStop[]): Map<string, string> {
  const seen = new Map<string, number>();
  const out = new Map<string, string>();
  for (const st of stops) {
    const p = dutyStopName(st.location_name);
    if (!p) continue;
    const key = p.word;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    const name = `${p.place} ${p.word} ${n}`;
    if (name !== st.location_name) out.set(st.id, name);
  }
  return out;
}
