/**
 * Extra-charges check — same backend as the web dashboard's assistant:
 *   GET  /trips/unsettled            → finished trips nobody has answered yet (+ customer habits)
 *   POST /trips/:id/charge-review    → add sub-charges (billed to the customer); [] = none
 *   GET  /surcharge-rules            → the customer's saved charge rates
 * One operator's answer clears a trip for everyone; "later" is per phone.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@mercon/mobile-shared/lib/api';
import { safeSecureStore } from '@mercon/mobile-shared/lib/secure-store';
import { splitLegs } from '../trips/tripLegs';
import { normalizeAssistantConfig, type AssistantConfig, type ChargeRuleLike, type ChargeReviewTripLike, type CustomerChargeHabit } from '@mercon/shared-types';

export interface ChargeReviewTrip extends ChargeReviewTripLike {
  id: string;
  ref_id: string | null;
  customerId: string | null;
  quotationId: string | null;
  billing_amount: number | string | null;
  is_third_party: boolean;
  customer: { id: string; name: string } | null;
  driver: { first_name: string; last_name: string | null; avatar_url: string | null } | null;
  vehicle: { plate_number: string } | null;
  subcontract: { driverName: string | null; vehiclePlate: string | null; provider: { name: string } | null } | null;
  stops: (ChargeReviewTripLike['stops'][number] & { stop_sequence: number; leg_index?: number | null })[];
  charges: { id: string; charge_type: string; amount: number | string }[];
  rate_category?: string | null;
}

export interface NewSubCharge {
  surchargeRuleId: string | null;
  charge_type: string;
  unit: string | null;
  rate: number;
  quantity: number;
  /** The driver's part of the charge, added to his trip pay; the rest stays with the company. */
  driver_share?: number;
}

interface Queue { trips: ChargeReviewTrip[]; count: number; habits: Record<string, CustomerChargeHabit[]> }

const QUEUE_KEY = ['charge-review-queue'] as const;
const SNOOZE_KEY = 'mercon_charge_review_snoozed_v1';

export const tripRef = (t: ChargeReviewTrip) => t.ref_id || `Trip ${t.id.slice(0, 8)}`;
export const routeLabel = (t: ChargeReviewTrip) => {
  const name = (s?: ChargeReviewTrip['stops'][number]) => s?.location?.name || s?.location_name || '';
  // A round trip reads as its way out ("Riyadh → Jeddah · round trip"), not first → last stop.
  const legs = splitLegs(t.stops, t.rate_category);
  const stops = legs.round ? legs.outbound : t.stops;
  const from = name(stops.find((s) => s.stop_type === 'Pickup') || stops[0]);
  const to = name([...stops].reverse().find((s) => s.stop_type === 'Dropoff') || stops[stops.length - 1]);
  const route = from && to ? `${from} → ${to}` : from || to || 'Route not set';
  return legs.round ? `${route} · round trip` : route;
};
export const driverLabel = (t: ChargeReviewTrip) =>
  t.is_third_party
    ? t.subcontract?.driverName || t.subcontract?.provider?.name || '3PL'
    : t.driver ? `${t.driver.first_name} ${t.driver.last_name || ''}`.trim() : 'No driver';

export const reviewErrorMessage = (err: any) =>
  err?.response?.data?.error?.message || 'Could not save. Check your connection and try again.';

export function useChargeReviewQueue(enabled = true) {
  const qc = useQueryClient();
  const [snoozed, setSnoozed] = useState<Record<string, number>>({});

  useEffect(() => {
    safeSecureStore.getItemAsync(SNOOZE_KEY).then((raw) => {
      try {
        const now = Date.now();
        const map: Record<string, number> = JSON.parse(raw || '{}');
        setSnoozed(Object.fromEntries(Object.entries(map).filter(([, until]) => until > now)));
      } catch { /* corrupt value — start fresh */ }
    });
  }, []);

  // Put-off trips are left out on the server, so the page and the count are both the trips still to
  // answer (TestFlight 15 Nov: the button said 53 and opened on "That's everything").
  const snoozedIds = useMemo(() => Object.entries(snoozed).filter(([, until]) => until > Date.now()).map(([id]) => id).sort(), [snoozed]);
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: [...QUEUE_KEY, snoozedIds.join(',')],
    queryFn: async (): Promise<Queue> => {
      const { data: res } = await api.get('/trips/unsettled', snoozedIds.length ? { params: { exclude: snoozedIds.join(',') } } : undefined);
      return { trips: res.data ?? [], count: res.count ?? (res.data ?? []).length, habits: res.habits ?? {} };
    },
    refetchInterval: 60_000,
    staleTime: 30_000,
    enabled,
  });

  const now = Date.now();
  const trips = useMemo(() => (data?.trips ?? []).filter((t) => !(snoozed[t.id] > now)), [data, snoozed]); // eslint-disable-line react-hooks/exhaustive-deps
  const hidden = Math.max(0, (data?.count ?? 0) - (data?.trips.length ?? 0));
  // The page is used up (answered or put off) but the server has more: fetch them now, not at the
  // next 60 s refresh — the button said 15 and opened on "That's everything" (TestFlight 30 Nov).
  const pageUsedUp = !!data && trips.length === 0 && hidden > 0;
  useEffect(() => {
    if (pageUsedUp && !isFetching) refetch();
  }, [pageUsedUp, isFetching, refetch]);

  const drop = useCallback((tripId: string) => {
    qc.setQueriesData<Queue>({ queryKey: QUEUE_KEY }, (old) => (old ? { ...old, trips: old.trips.filter((t) => t.id !== tripId), count: Math.max(0, old.count - 1) } : old));
  }, [qc]);

  const mutation = useMutation({
    mutationFn: ({ tripId, charges }: { tripId: string; charges: NewSubCharge[] }) => api.post(`/trips/${tripId}/charge-review`, { charges }),
    onSuccess: (_r, { tripId }) => drop(tripId),
    onError: (err: any, { tripId }) => { if (err?.response?.data?.error?.code === 'ALREADY_REVIEWED') drop(tripId); },
  });

  const snooze = useCallback((tripId: string, minutes: number) => {
    setSnoozed((prev) => {
      const next = { ...prev, [tripId]: Date.now() + minutes * 60_000 };
      safeSecureStore.setItemAsync(SNOOZE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  return {
    trips,
    habits: data?.habits ?? {},
    total: trips.length + hidden,
    // Still loading while the next page of waiting trips comes in.
    isLoading: isLoading || pageUsedUp,
    isError,
    refetch,
    submit: (tripId: string, charges: NewSubCharge[]) => mutation.mutateAsync({ tripId, charges }),
    isSubmitting: mutation.isPending,
    snooze,
  };
}

export function useCustomerChargeRules(customerId?: string | null, quotationId?: string | null, enabled = true) {
  return useQuery({
    queryKey: ['surcharge-rules', 'assistant', customerId, quotationId],
    queryFn: async (): Promise<ChargeRuleLike[]> => {
      const { data } = await api.get('/surcharge-rules', {
        params: { customerId, ...(quotationId ? { quotationId, rateCardId: quotationId } : {}), active_only: 'true' },
      });
      return data.data ?? [];
    },
    enabled: enabled && Boolean(customerId),
    staleTime: 60_000,
  });
}

/** The customer's logo. The queue leaves logos out (it polls), so it's fetched once per customer. */
export function useCustomerLogo(customerId?: string | null, enabled = true) {
  const { data } = useQuery({
    queryKey: ['customer-logo', customerId],
    queryFn: async (): Promise<string | null> => {
      const { data: res } = await api.get(`/customers/${customerId}`);
      return res.data?.logo_url ?? null;
    },
    enabled: enabled && Boolean(customerId),
    staleTime: 10 * 60_000,
  });
  return data ?? null;
}

/** The team's assistant settings (set by an Admin in the web dashboard's Settings → Assistant). */
export function useAssistantConfig(): AssistantConfig {
  const { data } = useQuery({
    queryKey: ['assistant-config'],
    queryFn: async () => {
      const { data: res } = await api.get('/settings');
      return res.data?.assistantConfig ?? null;
    },
    staleTime: 5 * 60_000,
  });
  return normalizeAssistantConfig(data);
}
