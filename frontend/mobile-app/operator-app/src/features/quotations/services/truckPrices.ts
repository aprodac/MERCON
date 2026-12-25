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
