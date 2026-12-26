/**
 * Which trucks of a new quotation are saved. With several trucks chosen, one left empty is
 * skipped (TestFlight 25 Dec: "don't make it compulsory"): at least one needs a rate. A driver
 * payout typed without its rate still asks for the rate, so nothing typed is lost.
 */
export interface TruckPrice { truck: string; rate: string; payout: string }

const hasRate = (x: TruckPrice) => parseFloat(x.rate) > 0;
/** Chosen but nothing typed: not saved. */
export const isEmptyPrice = (x: TruckPrice) => !x.rate.trim() && !x.payout.trim();

export function pricesToSave(all: TruckPrice[]): TruckPrice[] {
  return all.filter(hasRate);
}

/** The trucks whose rate has to be filled in before saving. */
export function trucksNeedingRate(all: TruckPrice[]): string[] {
  if (all.every(isEmptyPrice)) return all.slice(0, 1).map((x) => x.truck);
  return all.filter((x) => !hasRate(x) && !isEmptyPrice(x)).map((x) => x.truck);
}

/**
 * A truck type typed by hand, written like the others (TestFlight 26 Dec: "Add truck type"):
 * "15t" → "15 TON", "20 ft" → "20 FEET", "10ton" → the "10 TON" already there. Null when empty.
 */
export function truckTypeName(text: string): string | null {
  const name = text.toUpperCase().replace(/_/g, ' ').replace(/\s*[-–]\s*/g, '-').replace(/\s+/g, ' ').trim()
    .replace(/(\d)\s*(?:TONS?|TONNES?|T)$/, '$1 TON')
    .replace(/(\d)\s*(?:FEET|FOOT|FT)$/, '$1 FEET')
    .slice(0, 40).trim();
  return name || null;
}

