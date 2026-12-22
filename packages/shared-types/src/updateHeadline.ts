/**
 * The first line of a driver update the office sends to the customer on WhatsApp.
 * Said in the customer's words: what happened and where ("Loaded at Riyadh", "Vehicle reached Riyadh"),
 * never the office's own names for things. Lazin (11 Nov, customer group #9164):
 * the customer doesn't need to see "Customer-app screenshots" in the message.
 * Used by the operator app's caption and the server's share message alike.
 */
export type UpdateStage = 'loaded' | 'arrived' | 'stop' | 'delivered' | 'delay' | 'log' | 'other';

export interface UpdateHeadlineInput {
  stage: UpdateStage | string;
  stop?: { name: string; type: string } | null;
  /** A trip-log send not on a stop yet: where the phone was. */
  place?: string | null;
}

const PHRASE: Record<string, string> = {
  loaded: 'Loaded at',
  arrived: 'Arrived at',
  stop: 'Stop at',
  delivered: 'Delivered at',
  delay: 'Delay on the way to',
  other: 'Photos from',
};

/**
 * "Riyadh load 2" → "Riyadh": a duty's stops are numbered for the office
 * (DutyTimeline names each checked screenshot "<city> load|offload <n>").
 */
export function customerPlaceName(name: string): string {
  const clean = name.replace(/\s+(load|offload|loading|offloading|unload)\s*\d*\s*$/i, '').trim();
  return clean || name.trim();
}

export function updateHeadline(u: UpdateHeadlineInput): string {
  const where = u.stop ? customerPlaceName(u.stop.name) : null;
  if (u.stage === 'log') {
    if (!u.stop) return u.place ? `Trip update near ${u.place}` : 'Trip update';
    const type = u.stop.type ?? '';
    // A screenshot shows the truck's arrive/depart times, not the work done there:
    // at the offload stop the truck has only just reached it (owner, 22 Dec:
    // "Offloaded at Riyadh" went out before anything was offloaded).
    if (/pick|load/i.test(type) && !/unload|offload/i.test(type)) return `Vehicle departed from ${where}`;
    if (/drop|deliver|unload|offload/i.test(type)) return `Vehicle reached ${where}`;
    return `Trip update at ${where}`;
  }
  if (where) return `${PHRASE[u.stage] ?? 'Update at'} ${where}`;
  return u.stage === 'delay' ? 'Delay reported' : 'Trip photos';
}

/** "Riyadh load 1 → Riyadh offload 1" → "Riyadh": the route as the customer knows it (same names as the headline). */
export function customerRoute(route: string | null | undefined): string | null {
  if (!route) return null;
  const parts = route.split(/\s*(?:→|->|>>+)\s*/).map((x) => customerPlaceName(x)).filter(Boolean);
  const out = parts.filter((x, i) => x.toLowerCase() !== parts[i - 1]?.toLowerCase());
  return out.join(' → ') || route;
}
