import { useState, useCallback } from 'react';
import { estimateTravelTimeByName, calculateArrivalDropoffTime } from '@/services/travelTimeService';
import { isUuid } from '@/lib/utils';
import { addDays } from './useCreateTripForm';
import { stopKindAt, type StopKind } from '@mercon/shared-types';

/** Load / Offload of each stop in between, kept in step with the stops (unset = Offload). */
const padKinds = (kinds: (StopKind | null)[] | undefined, n: number): StopKind[] =>
  Array.from({ length: n }, (_, i) => stopKindAt(kinds, i));

export interface TripSlot {
  id: string;
  origin: string;
  destination: string;
  originLocationId?: string | null;
  destinationLocationId?: string | null;
  rateMatched?: boolean;
  matchedRateCard?: any;
  rateCardId?: string;
  rateCardName?: string;
  rateCardBasePrice?: number;
  rateCardDefaultTripCharge?: number | null;
  pickupTime: string;
  dropoffTime: string;
  date: string;
  dropoffDate: string;
  billingAmount: string;
  tripCharges: string;
  driverPayout?: string;
  driverPayoutModified?: boolean;
  updateQuotationPayout?: boolean;
  saveAsQuotation?: boolean;
  saveAsRateCard?: boolean;
  pricingBasis?: 'Per Trip' | 'Per Month';
  rateReason?: string;
  isOvernight?: boolean;
  /** Arrival was set by hand — the travel-time estimate stops overwriting it. */
  dropoffManual?: boolean;
  /** Minutes after pickup at each intermediate stop, from the travel-time estimate. */
  intermediateArrivalOffsets?: number[];
  intermediateLocations: string[];
  intermediateLocationIds?: (string | null)[];
  intermediateStopFees?: string[];
  /** Load or Offload at each stop in between (WhatsApp 5 Nov #8135); missing = Offload. */
  intermediateStopTypes?: (StopKind | null)[];
  returnOrigin?: string;
  returnDestination?: string;
  returnOriginLocationId?: string | null;
  returnDestinationLocationId?: string | null;
  returnPickupDate?: string;
  returnPickupTime?: string;
  returnDropoffDate?: string;
  returnDropoffTime?: string;
  /** Return arrival set by hand — the travel-time estimate stops overwriting it. */
  returnDropoffManual?: boolean;
  /** Monthly round trip: which day of each run (0 = pickup day) — see TripSlotDraft. */
  dropoffDay?: number;
  returnPickupDay?: number;
  returnDropoffDay?: number;
  returnIsOvernight?: boolean;
  returnIntermediateLocations?: string[];
  returnIntermediateLocationIds?: (string | null)[];
  returnIntermediateStopFees?: string[];
  returnIntermediateStopTypes?: (StopKind | null)[];
  originLat?: number | null;
  originLng?: number | null;
  originName?: string;
  originAddress?: string;
  originPrecision?: 'EXACT' | 'APPROXIMATE' | 'UNKNOWN';
  updateCanonicalOrigin?: boolean;
  destinationLat?: number | null;
  destinationLng?: number | null;
  destinationName?: string;
  destinationAddress?: string;
  destinationPrecision?: 'EXACT' | 'APPROXIMATE' | 'UNKNOWN';
  updateCanonicalDestination?: boolean;
  returnOriginLat?: number | null;
  returnOriginLng?: number | null;
  returnDestinationLat?: number | null;
  returnDestinationLng?: number | null;
  additionalCharges?: string;
  chargeLines?: any[];
}

/** Puts what changed between `before` and `after` onto the current slots; the same array back when nothing did. */
export function applySlotChanges(current: TripSlot[], before: TripSlot[], after: TripSlot[]): TripSlot[] {
  let touched = false;
  const next = current.map((slot) => {
    const was: any = before.find((s) => s.id === slot.id);
    const now: any = after.find((s) => s.id === slot.id);
    if (!was || !now) return slot;
    const changed = Object.keys(now).filter((k) => JSON.stringify(now[k]) !== JSON.stringify(was[k]));
    if (!changed.length) return slot;
    touched = true;
    return { ...slot, ...Object.fromEntries(changed.map((k) => [k, now[k]])) };
  });
  return touched ? next : current;
}

export function useTripSlotsState() {
  const [contractSlots, setContractSlots] = useState<TripSlot[]>([
    {
      id: 'slot-1',
      origin: '',
      destination: '',
      originLocationId: null,
      destinationLocationId: null,
      rateMatched: false,
      pickupTime: '',
      dropoffTime: '',
      date: new Date().toISOString().slice(0, 10),
      dropoffDate: '',
      billingAmount: '',
      tripCharges: '',
      saveAsQuotation: false,
      saveAsRateCard: false,
      isOvernight: false,
      intermediateLocations: [],
      intermediateLocationIds: [],
      intermediateStopFees: [],
      returnOrigin: '',
      returnDestination: '',
      returnPickupTime: '',
      returnDropoffTime: '',
      returnIsOvernight: false,
      returnIntermediateLocations: [],
      returnIntermediateStopFees: [],
      originLat: null,
      originLng: null,
      destinationLat: null,
      destinationLng: null,
      returnOriginLat: null,
      returnOriginLng: null,
      returnDestinationLat: null,
      returnDestinationLng: null,
    },
  ]);

  const handleAddTripSlot = () => {
    setContractSlots((prev) => {
      const defaultPickup = prev[0]?.pickupTime || '';
      const defaultDropoff = prev[0]?.dropoffTime || '';
      return [
        ...prev,
        {
          id: `slot-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          origin: prev[0]?.origin || '',
          destination: prev[0]?.destination || '',
          originLocationId: prev[0]?.originLocationId || null,
          destinationLocationId: prev[0]?.destinationLocationId || null,
          pickupTime: defaultPickup,
          dropoffTime: defaultDropoff,
          date: prev[0]?.date || new Date().toISOString().slice(0, 10),
          dropoffDate: '',
          billingAmount: prev[0]?.billingAmount || '',
          tripCharges: prev[0]?.tripCharges || '',
          rateMatched: prev[0]?.rateMatched || false,
          rateCardId: prev[0]?.rateCardId,
          rateCardName: prev[0]?.rateCardName,
          rateCardBasePrice: prev[0]?.rateCardBasePrice,
          rateCardDefaultTripCharge: prev[0]?.rateCardDefaultTripCharge,
          isOvernight: false,
          intermediateLocations: [...(prev[0]?.intermediateLocations || [])],
          intermediateStopFees: [...(prev[0]?.intermediateStopFees || [])],
          returnOrigin: prev[0]?.returnOrigin || '',
          returnDestination: prev[0]?.returnDestination || '',
          returnIntermediateLocations: [...(prev[0]?.returnIntermediateLocations || [])],
          returnIntermediateStopFees: [...(prev[0]?.returnIntermediateStopFees || [])],
        },
      ];
    });
  };

  const handleRemoveTripSlot = (id: string) => {
    if (contractSlots.length <= 1) return;
    setContractSlots((prev) => prev.filter((s) => s.id !== id));
  };

  const handleUpdateTripSlot = (id: string, updates: Partial<TripSlot>) => {
    setContractSlots((prev) =>
      prev.map((s) => (s.id === id ? { ...s, ...updates } : s))
    );
  };

  const handleAddSlotIntermediate = (slotId: string) => {
    setContractSlots((prev) =>
      prev.map((s) => {
        if (s.id !== slotId) return s;
        const isUserTypedRate = Boolean(s.saveAsQuotation || s.saveAsRateCard || s.driverPayoutModified);
        return {
          ...s,
          intermediateLocations: [...s.intermediateLocations, ''],
          intermediateLocationIds: [...(s.intermediateLocationIds || []), null],
          intermediateStopFees: [...(s.intermediateStopFees || []), ''],
          intermediateStopTypes: [...padKinds(s.intermediateStopTypes, s.intermediateLocations.length), 'Dropoff'],
          rateMatched: false,
          matchedRateCard: null,
          rateCardId: undefined,
          billingAmount: isUserTypedRate ? s.billingAmount : '',
          driverPayout: isUserTypedRate ? s.driverPayout : '',
        };
      })
    );
  };

  const handleRemoveSlotIntermediate = (slotId: string, idx: number) => {
    setContractSlots((prev) =>
      prev.map((s) => {
        if (s.id !== slotId) return s;
        const isUserTypedRate = Boolean(s.saveAsQuotation || s.saveAsRateCard || s.driverPayoutModified);
        return {
          ...s,
          intermediateLocations: s.intermediateLocations.filter((_, i) => i !== idx),
          intermediateLocationIds: (s.intermediateLocationIds || []).filter((_, i) => i !== idx),
          intermediateStopFees: (s.intermediateStopFees || []).filter((_, i) => i !== idx),
          intermediateStopTypes: padKinds(s.intermediateStopTypes, s.intermediateLocations.length).filter((_, i) => i !== idx),
          rateMatched: false,
          matchedRateCard: null,
          rateCardId: undefined,
          billingAmount: isUserTypedRate ? s.billingAmount : '',
          driverPayout: isUserTypedRate ? s.driverPayout : '',
        };
      })
    );
  };

  const handleUpdateSlotIntermediate = (slotId: string, idx: number, val: string, locObj?: any) => {
    setContractSlots((prev) =>
      prev.map((s) => {
        if (s.id !== slotId) return s;
        const newLocs = [...s.intermediateLocations];
        const newIds = [...(s.intermediateLocationIds || [])];
        newLocs[idx] = val;
        newIds[idx] = locObj?.id ?? null;
        const isUserTypedRate = Boolean(s.saveAsQuotation || s.saveAsRateCard || s.driverPayoutModified);
        return {
          ...s,
          intermediateLocations: newLocs,
          intermediateLocationIds: newIds,
          rateMatched: false,
          matchedRateCard: null,
          rateCardId: undefined,
          billingAmount: isUserTypedRate ? s.billingAmount : '',
          driverPayout: isUserTypedRate ? s.driverPayout : '',
        };
      })
    );
  };

  const handleUpdateSlotIntermediateFee = (slotId: string, idx: number, val: string) => {
    setContractSlots((prev) =>
      prev.map((s) => {
        if (s.id !== slotId) return s;
        const newFees = [...(s.intermediateStopFees || [])];
        newFees[idx] = val;
        return {
          ...s,
          intermediateStopFees: newFees,
        };
      })
    );
  };

  const handleAddSlotReturnIntermediate = (slotId: string) => {
    setContractSlots((prev) =>
      prev.map((s) =>
        s.id === slotId
          ? {
              ...s,
              returnIntermediateLocations: [...(s.returnIntermediateLocations || []), ''],
              returnIntermediateStopFees: [...(s.returnIntermediateStopFees || []), ''],
              returnIntermediateStopTypes: [...padKinds(s.returnIntermediateStopTypes, (s.returnIntermediateLocations || []).length), 'Dropoff'],
            }
          : s
      )
    );
  };

  const handleRemoveSlotReturnIntermediate = (slotId: string, idx: number) => {
    setContractSlots((prev) =>
      prev.map((s) =>
        s.id === slotId
          ? {
              ...s,
              returnIntermediateLocations: (s.returnIntermediateLocations || []).filter((_, i) => i !== idx),
              returnIntermediateStopFees: (s.returnIntermediateStopFees || []).filter((_, i) => i !== idx),
              returnIntermediateStopTypes: padKinds(s.returnIntermediateStopTypes, (s.returnIntermediateLocations || []).length).filter((_, i) => i !== idx),
            }
          : s
      )
    );
  };

  const handleUpdateSlotReturnIntermediate = (slotId: string, idx: number, val: string) => {
    setContractSlots((prev) =>
      prev.map((s) => {
        if (s.id !== slotId) return s;
        const newLocs = [...(s.returnIntermediateLocations || [])];
        newLocs[idx] = val;
        return {
          ...s,
          returnIntermediateLocations: newLocs,
        };
      })
    );
  };

  const handleUpdateSlotReturnIntermediateFee = (slotId: string, idx: number, val: string) => {
    setContractSlots((prev) =>
      prev.map((s) => {
        if (s.id !== slotId) return s;
        const newFees = [...(s.returnIntermediateStopFees || [])];
        newFees[idx] = val;
        return {
          ...s,
          returnIntermediateStopFees: newFees,
        };
      })
    );
  };

  /** Move an element of each parallel array from one index to another (padding short arrays first). */
  const moveIn = <V,>(arr: V[] | undefined, n: number, pad: V, from: number, to: number): V[] => {
    const out = [...(arr || [])];
    while (out.length < n) out.push(pad);
    const [x] = out.splice(from, 1);
    out.splice(to, 0, x);
    return out;
  };

  /** Drag a stop in between to another place — its place, id and fee go with it (TestFlight 31 Oct). */
  const handleMoveSlotIntermediate = (slotId: string, from: number, to: number) => {
    setContractSlots((prev) =>
      prev.map((s) => {
        if (s.id !== slotId) return s;
        const n = s.intermediateLocations.length;
        if (from === to || from < 0 || to < 0 || from >= n || to >= n) return s;
        return {
          ...s,
          intermediateLocations: moveIn(s.intermediateLocations, n, '', from, to),
          intermediateLocationIds: moveIn<string | null>(s.intermediateLocationIds, n, null, from, to),
          intermediateStopFees: moveIn(s.intermediateStopFees, n, '', from, to),
          intermediateStopTypes: moveIn<StopKind>(padKinds(s.intermediateStopTypes, n), n, 'Dropoff', from, to),
        };
      })
    );
  };

  /** Same for the return leg's stops in between. */
  const handleMoveSlotReturnIntermediate = (slotId: string, from: number, to: number) => {
    setContractSlots((prev) =>
      prev.map((s) => {
        if (s.id !== slotId) return s;
        const n = (s.returnIntermediateLocations || []).length;
        if (from === to || from < 0 || to < 0 || from >= n || to >= n) return s;
        return {
          ...s,
          returnIntermediateLocations: moveIn(s.returnIntermediateLocations, n, '', from, to),
          returnIntermediateLocationIds: moveIn<string | null>(s.returnIntermediateLocationIds, n, null, from, to),
          returnIntermediateStopFees: moveIn(s.returnIntermediateStopFees, n, '', from, to),
          returnIntermediateStopTypes: moveIn<StopKind>(padKinds(s.returnIntermediateStopTypes, n), n, 'Dropoff', from, to),
        };
      })
    );
  };

  return {
    contractSlots,
    setContractSlots,
    handleMoveSlotIntermediate,
    handleMoveSlotReturnIntermediate,
    handleAddTripSlot,
    handleRemoveTripSlot,
    handleUpdateTripSlot,
    handleAddSlotIntermediate,
    handleRemoveSlotIntermediate,
    handleUpdateSlotIntermediate,
    handleUpdateSlotIntermediateFee,
    handleAddSlotReturnIntermediate,
    handleRemoveSlotReturnIntermediate,
    handleUpdateSlotReturnIntermediate,
    handleUpdateSlotReturnIntermediateFee,
  };
}
