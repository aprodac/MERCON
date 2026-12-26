/**
 * Why a driver or truck can't go on this trip right now, for the trip page's picker. It used to list
 * only the free ones, so a driver on a trip looked like he didn't exist (TestFlight 23 Dec: "Usman
 * habib not coming?"). Now everyone is listed and says what they are doing.
 *
 * `running`: the trip itself is on the road, so the server takes only a free driver / truck. For a trip
 * still to start, one who is on another trip now can be picked: they may be back by then.
 */
export function assignState(status: string | null | undefined, running: boolean): { label: string; disabled: boolean } | null {
  switch (status) {
    case 'OnTrip': return { label: 'On a trip now', disabled: running };
    case 'OffDuty': return { label: 'Off duty', disabled: true };
    case 'Maintenance': return { label: 'In maintenance', disabled: true };
    case 'Inactive': return { label: 'Inactive', disabled: true };
    default: return null;
  }
}

export const isRunning = (status: string | null | undefined) => ['Loading', 'InTransit', 'Delayed'].includes(status ?? '');

type PeopleItem = { uploaded_by?: { kind: 'driver' | 'office' | 'partner'; name: string | null } | null; time_checked_by?: string | null };

/** "Uploaded by the driver" / "Uploaded by Risalder" for a photo set; null when nobody is known. */
export function uploadedByText(items: PeopleItem[]): string | null {
  const names = [...new Set(items.map((m) => m.uploaded_by).filter((x) => !!x).map((x) => (x!.kind === 'driver' ? 'the driver' : x!.kind === 'partner' ? 'the partner\'s driver' : x!.name || 'the office')))];
  return names.length ? `Uploaded by ${names.join(' and ')}` : null;
}

/** Who confirmed the set's time: one name, or several. */
export function checkedByText(items: PeopleItem[]): string | null {
  const names = [...new Set(items.map((m) => m.time_checked_by).filter((x): x is string => !!x))];
  return names.length ? names.join(' and ') : null;
}

/**
 * A stop saved as reached before the truck left the one before it. Its time is wrong, so no time on
 * the road can be shown (TestFlight 23 Dec, TRP-0603: Ad Duwadimi 22:06, Riyadh left 22:07).
 * `samePlace`: offloaded, then loading at the same place. The truck never left, so the offload's
 * Left (saved in the background, not shown) doesn't count, only its Arrived (26 Dec, TRP-0702).
 */
export function arrivedTooEarly(prev: { actual_arrival?: string | null; actual_departure?: string | null } | undefined, st: { actual_arrival?: string | null }, samePlace = false): string | null {
  const before = samePlace ? prev?.actual_arrival : prev?.actual_departure ?? prev?.actual_arrival;
  if (!before || !st.actual_arrival) return null;
  // To the minute, as the times are shown.
  return Math.floor(Date.parse(st.actual_arrival) / 60_000) < Math.floor(Date.parse(before) / 60_000) ? before : null;
}
