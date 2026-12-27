/** Step 1 — customer, their quotations, route and price. */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, StyleSheet, FlatList } from 'react-native';
import { ArrowLeftRight, ArrowRight, Building2, CheckCircle2, Clock, FileText, GripVertical, MapPin, Pencil, Repeat, RotateCcw, Route, Search, X, Receipt, Plus, ChevronDown, Timer, type LucideIcon } from 'lucide-react-native';
import { DragReorder, type DragHandle } from '@/components/DragReorder';
import { Colors, Spacing, Radius } from '@mercon/mobile-shared/theme/tokens';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { TRUCK_CLASSES, lineTypeLabel, filterQuotationsBySearch, normalizeLineTypeToken, pricingFromQuotation, stopKindAt, type StopKind } from '@mercon/shared-types';
import { PriceHistory } from './PriceHistory';
import { RecentTripPicker } from './RecentTripPicker';
import { PinPickerSheet, type PickedPin } from '../../details/components/PinSheet';
import { getQuotationRoute, getQuotationVia, type OperatorQuotation, type OperatorSurchargeRule } from '../../../../lib/operator';
import { quotationBilling, quotationClass, quotationLineType, type CreateTripForm, type LocationPick, type RecentRoute } from '../useCreateTrip';
import { Chip, CompanyAvatar, ErrorText, FieldButton, Label, LinkButton, PickerSheet, Section, SkeletonRows, TextField, fmtSar, niceName, tap, ui } from './ui';
import { transitText } from './TransitSheet';
import { monthlyTripShare } from '@mercon/shared-types';

// Jack trolley and Labour: TestFlight 12 Nov ("how to add extra charges of jack trolley, labour etc.?").
const CHARGE_PRESETS = ['Labour', 'Jack trolley', 'Waiting', 'Loading / unloading', 'Toll', 'Night stay', 'Extra stop'];

type LocationTarget =
  | { kind: 'origin' }
  | { kind: 'destination' }
  | { kind: 'stop'; leg: 0 | 1 }
  | { kind: 'returnOrigin' }
  | { kind: 'returnDestination' };

type Sheet = 'customer' | 'quotes' | 'lineType' | 'class' | 'billing' | 'charge' | null;

/** What the pin sheet is for: a new place typed in the picker, or the exact spot of this trip's pickup / drop-off. */
type PinTarget =
  | { kind: 'new'; name: string; target: LocationTarget }
  | { kind: 'endpoint'; which: 'origin' | 'destination'; name: string; start: { lat: number; lng: number } | null }
  | { kind: 'stop'; leg: 0 | 1; index: number; name: string; start: { lat: number; lng: number } | null };

/** How well a pickup / drop-off is pinned: not at all, roughly (e.g. the city centre), or on the gate. */
export type PinState = 'none' | 'approx' | 'exact';

export function StepJob({ form, showErrors, onSetPayout }: {
  form: CreateTripForm;
  showErrors: boolean;
  /** Opens the driver payout sheet (this trip, or saved on the quotation). */
  onSetPayout?: () => void;
}) {
  const [sheet, setSheet] = useState<Sheet>(null);
  const [locationTarget, setLocationTarget] = useState<LocationTarget | null>(null);
  const [pinTarget, setPinTarget] = useState<PinTarget | null>(null);

  const issues = form.stepIssues(1);
  const err = (field: string) => (showErrors ? issues.find((i) => i.field === field || i.field === `${field}-${form.slot.id}`)?.message : undefined);

  const applied = form.slot.rateMatched ? (form.slot.matchedRateCard as OperatorQuotation | null) : null;
  // Which quotation's price is open for editing; picking another quotation closes it.
  const [editingPriceOf, setEditingPriceOf] = useState<string | null>(null);
  const editingPrice = Boolean(applied && editingPriceOf === applied.id);
  const quoted = applied ? pricingFromQuotation(applied as any) : null;
  const priceEdited = Boolean(
    quoted && (Number(form.slot.billingAmount) !== Number(quoted.billingAmount) || Number(form.slot.driverPayout || 0) !== Number(quoted.driverPayout || 0)),
  );
  // Back to the quotation's own price (Reset, or another quotation): nothing new to save.
  const { setSaveEditedQuotation } = form;
  useEffect(() => { if (!priceEdited) setSaveEditedQuotation(false); }, [priceEdited, setSaveEditedQuotation]);

  // One list for recent routes and quotations (TestFlight 30 Oct: "combine recent routes and quotations").
  // A recent route that used a quotation is shown on that quotation's card; one without a quotation gets
  // its own route card. "Recent" (the last 30 days) is the first filter when there is any.
  const [showAll, setShowAll] = useState(false);
  const [pickedFilter, setPickedFilter] = useState<ListFilter | null>(null);
  const recentOfQuote = useMemo(() => {
    const m = new Map<string, RecentRoute>();
    form.recentRoutes.forEach((r) => {
      if (r.quotationId && (!m.has(r.quotationId) || m.get(r.quotationId)!.count < r.count)) m.set(r.quotationId, r);
    });
    return m;
  }, [form.recentRoutes]);
  const routeOnly = useMemo(
    () => form.recentRoutes.filter((r) => !r.quotationId || !form.quotations.some((q) => q.id === r.quotationId)),
    [form.recentRoutes, form.quotations],
  );
  const recentCount = form.quotations.filter((q) => recentOfQuote.has(q.id)).length + routeOnly.length;
  const listFilter: ListFilter = pickedFilter ?? (recentCount ? 'RECENT' : form.isMonthly ? 'Monthly' : 'ALL');
  const billingFilter: BillingFilter = listFilter === 'RECENT' ? 'ALL' : listFilter;
  const setBillingFilter = (v: ListFilter) => { setPickedFilter(v); setShowAll(false); };
  const filtered = useMemo(
    () => (billingFilter === 'ALL' ? form.quotations : form.quotations.filter((q) => quotationBilling(q) === billingFilter)),
    [form.quotations, billingFilter],
  );
  type ListItem = { kind: 'quote'; q: OperatorQuotation; recent?: RecentRoute } | { kind: 'route'; r: RecentRoute };
  const items = useMemo<ListItem[]>(() => {
    const score = (i: ListItem) => {
      const r = i.kind === 'quote' ? i.recent : i.r;
      return r ? r.count * 1e13 + r.lastUsed : 0;
    };
    const recentItems: ListItem[] = [
      ...filtered.filter((q) => recentOfQuote.has(q.id)).map((q) => ({ kind: 'quote' as const, q, recent: recentOfQuote.get(q.id) })),
      ...routeOnly.filter((r) => billingFilter === 'ALL' || r.billingType === billingFilter).map((r) => ({ kind: 'route' as const, r })),
    ].sort((a, b) => score(b) - score(a));
    if (listFilter === 'RECENT') return recentItems;
    // Fitting the route entered first, then the recent ones, then the rest by use.
    const fitting = form.routeMatches.filter((q) => filtered.includes(q));
    const fitItems: ListItem[] = fitting.map((q) => ({ kind: 'quote', q, recent: recentOfQuote.get(q.id) }));
    const rest = filtered
      .filter((q) => !fitting.includes(q) && !recentOfQuote.has(q.id))
      .map((q): ListItem => ({ kind: 'quote', q }));
    return [...fitItems, ...recentItems.filter((i) => i.kind === 'route' || !fitting.includes(i.q)), ...rest];
  }, [filtered, recentOfQuote, routeOnly, billingFilter, listFilter, form.routeMatches]);
  const preview = showAll && listFilter === 'RECENT' ? items : items.slice(0, 3);

  const placeTo = (t: LocationTarget, loc: LocationPick) => {
    if (t.kind === 'origin' || t.kind === 'destination') form.setEndpoint(t.kind, loc);
    else if (t.kind === 'stop') form.addStop(t.leg, loc);
    else form.setReturnEndpoint(t.kind, loc);
  };
  const pickLocation = (loc: LocationPick) => {
    if (locationTarget) placeTo(locationTarget, loc);
  };

  const hasPin = (lat?: number | null, lng?: number | null) => lat != null && lng != null && !(lat === 0 && lng === 0);
  const savePin = async (pin: PickedPin) => {
    const t = pinTarget;
    if (!t) return;
    if (t.kind === 'new') {
      placeTo(t.target, await form.createPinnedLocation(t.name, pin));
    } else if (t.kind === 'stop') {
      await form.setStopPin(t.leg, t.index, pin);
    } else {
      await form.setEndpointPin(t.which, pin);
    }
    setPinTarget(null);
  };
  // A typed name with no pin: the old behaviour, the place is made from the name alone.
  const skipPin = () => {
    const t = pinTarget;
    if (t?.kind === 'new') placeTo(t.target, { name: t.name, locationId: null });
    setPinTarget(null);
  };
  /** The chip for a stop: how it is pinned now (this trip's own pin first, else its saved place's), and "open the pin sheet". */
  const pinChip = (
    name: string,
    own: { lat?: number | null; lng?: number | null; precision?: string | null; address?: string | null },
    locationId: string | null | undefined,
    open: (start: { lat: number; lng: number } | null) => void,
  ): EndpointPin | undefined => {
    if (!name?.trim()) return undefined;
    const place = locationId ? form.locations.find((l) => l.id === locationId) : undefined;
    const ownPin = hasPin(own.lat, own.lng);
    const lat = ownPin ? own.lat : place?.lat;
    const lng = ownPin ? own.lng : place?.lng;
    const pinned = hasPin(lat, lng);
    const precision = (ownPin ? own.precision : null) || place?.coordinate_precision;
    return {
      state: !pinned ? 'none' : precision === 'EXACT' ? 'exact' : 'approx',
      address: (ownPin ? own.address : null) || undefined,
      open: () => open(pinned ? { lat: Number(lat), lng: Number(lng) } : null),
    };
  };

  /**
   * Any stop can be pinned for this trip — the quotation may only say "Riyadh"
   * while the truck loads at the customer's warehouse there.
   */
  const endpointPin = (which: 'origin' | 'destination'): EndpointPin | undefined => {
    const { slot } = form;
    const name = which === 'origin' ? slot.origin : slot.destination;
    return pinChip(
      name,
      which === 'origin'
        ? { lat: slot.originLat, lng: slot.originLng, precision: slot.originPrecision, address: slot.originAddress }
        : { lat: slot.destinationLat, lng: slot.destinationLng, precision: slot.destinationPrecision, address: slot.destinationAddress },
      which === 'origin' ? slot.originLocationId : slot.destinationLocationId,
      (start) => setPinTarget({ kind: 'endpoint', which, name, start }),
    );
  };

  const stopPin = (leg: 0 | 1, index: number): EndpointPin | undefined => {
    const { slot } = form;
    const name = (leg === 0 ? slot.intermediateLocations : slot.returnIntermediateLocations || [])[index] || '';
    const own = (leg === 0 ? slot.intermediateStopPins : slot.returnIntermediateStopPins)?.[index];
    const locationId = (leg === 0 ? slot.intermediateLocationIds : slot.returnIntermediateLocationIds)?.[index];
    return pinChip(name, own ?? {}, locationId, (start) => setPinTarget({ kind: 'stop', leg, index, name, start }));
  };

  /** The route's saved Given TT for a quotation's way out (TestFlight 30 Oct: "show TT of the route if added"). */
  const ttOf = (q: OperatorQuotation) => {
    const r = getQuotationRoute(q);
    return form.givenTT(r.origin, r.dest, quotationClass(q));
  };
  const applyCard = (q: OperatorQuotation) => {
    tap();
    form.applyQuotation(q, { fillRoute: true });
  };

  const charges = (
    <>
      {form.charges.map((c, i) => (
        <View key={`${c.charge_type}-${i}`} style={styles.chargeRow}>
          <Receipt size={15} color={Colors.gray500} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.chargeName}>{c.charge_type}</Text>
            {form.assignmentType !== 'third_party' ? <Text style={styles.chargeSplit}>Driver {fmtSar(c.driver_share ?? 0)} · Company {fmtSar(c.amount - (c.driver_share ?? 0))}</Text> : null}
          </View>
          <Text style={styles.chargeAmt}>SAR {fmtSar(c.amount)}</Text>
          <TouchableOpacity onPress={() => form.setCharges(form.charges.filter((_, j) => j !== i))} hitSlop={8}>
            <X size={16} color={Colors.gray500} />
          </TouchableOpacity>
        </View>
      ))}
      <LinkButton label="+ Add extra charge (labour, jack trolley…)" onPress={() => setSheet('charge')} />
    </>
  );

  const tripSelects = (
    <View style={styles.chipRow}>
      <SelectChip label={lineTypeLabel(form.rateCategory)} onPress={() => setSheet('lineType')} />
      <SelectChip label={form.vehicleType} onPress={() => setSheet('class')} />
      <SelectChip label={form.isMonthly ? 'Monthly' : 'Extra'} onPress={() => setSheet('billing')} />
    </View>
  );

  const priceSection = applied ? (
    <Section
      icon={Receipt}
      tone="green"
      title="Price"
      highlight="success"
      badge={<Chip label="Quotation" tone="success" />}
      action={{ label: 'Change', onPress: form.clearQuotation }}
    >
      <View style={styles.chipRow}>
        {/* Trip type, truck type and billing can still change for this trip with a quotation picked
            (TestFlight feedback, and 29 Oct for type / billing); the price stays the quotation's. */}
        <SelectChip label={lineTypeLabel(form.rateCategory)} onPress={() => setSheet('lineType')} />
        <SelectChip label={form.vehicleType} onPress={() => setSheet('class')} />
        <SelectChip label={form.isMonthly ? 'Monthly' : 'Extra'} onPress={() => setSheet('billing')} />
      </View>
      {(() => {
        if (!applied) return null;
        const differs = [
          quotationClass(applied) && quotationClass(applied) !== form.vehicleType ? quotationClass(applied) : null,
          quotationLineType(applied) !== form.rateCategory ? lineTypeLabel(quotationLineType(applied)) : null,
          quotationBilling(applied) !== form.billingType ? quotationBilling(applied) : null,
        ].filter(Boolean);
        if (differs.length) {
          return <Text style={styles.note}>{`The quotation is for ${differs.join(' · ')}. Its price is kept for this trip — tap Edit price if it differs.`}</Text>;
        }
        return form.quotationKept ? (
          <Text style={styles.note}>Trip changed for this trip only (stops). The quotation and its price are kept — tap Edit price if it differs.</Text>
        ) : null;
      })()}

      {editingPrice ? (
        <>
          <PriceInputs form={form} err={err} />
          <Text style={styles.note}>Changes apply to this trip only. The quotation keeps its price.</Text>
          <PriceHistory
            quotationId={applied!.id}
            origin={form.slot.origin}
            destination={form.slot.destination}
            vehicleClass={form.vehicleType}
            customerId={form.customerId}
            onUse={(rate, payout) => form.updateSlot({ billingAmount: String(rate), ...(payout != null ? { driverPayout: String(payout) } : {}) })}
          />
          <TouchableOpacity style={styles.doneBtn} onPress={() => setEditingPriceOf(null)} activeOpacity={0.8}>
            <Text style={styles.doneText}>Done</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <View style={styles.priceView}>
            <PriceStat
              label={form.isMonthly ? 'Monthly rate' : 'Customer rate'}
              value={Number(form.slot.billingAmount) > 0 ? `SAR ${fmtSar(Number(form.slot.billingAmount))}` : '—'}
              sub={form.isMonthly && Number(form.slot.billingAmount) > 0 ? `≈ ${fmtSar(form.money.perTrip)} per trip` : undefined}
            />
            <View style={styles.priceDivider} />
            <PriceStat
              label="Driver payout"
              value={Number(form.slot.driverPayout) > 0 ? `SAR ${fmtSar(Number(form.slot.driverPayout))}` : 'Not set'}
              warn={form.payoutMissing}
            />
          </View>
          {/* TestFlight 29 Oct: after the payout was set and removed again there was no way back to set it. */}
          {form.payoutMissing ? (
            <>
              <Text style={styles.warnNote}>No driver payout on this trip yet.</Text>
              {onSetPayout ? (
                <TouchableOpacity style={styles.setPayoutBtn} onPress={() => { tap(); onSetPayout(); }} activeOpacity={0.8}>
                  <Plus size={14} color={Colors.white} strokeWidth={2.6} />
                  <Text style={styles.setPayoutText}>Set driver payout</Text>
                </TouchableOpacity>
              ) : null}
            </>
          ) : null}
          <View style={styles.priceActions}>
            <TouchableOpacity
              style={styles.editBtn}
              onPress={() => {
                tap();
                setEditingPriceOf(applied!.id);
              }}
              activeOpacity={0.75}
            >
              <Pencil size={14} color={Colors.charcoal} />
              <Text style={styles.editText}>Edit price</Text>
            </TouchableOpacity>
            {priceEdited ? (
              <>
                <Chip label={form.saveEditedQuotation ? 'New quotation' : 'Edited for this trip'} tone="accent" />
                <LinkButton label="Reset" onPress={() => form.updateSlot({ billingAmount: quoted!.billingAmount, driverPayout: quoted!.driverPayout })} />
              </>
            ) : null}
          </View>
          {/* An edited price: this trip only, or a new quotation at this price (TestFlight 31 Oct 17:46). */}
          {priceEdited ? (
            <PriceSaveChoice save={form.saveEditedQuotation} onChange={form.setSaveEditedQuotation} saveLabel="Save as new quotation" />
          ) : null}
        </>
      )}
      {charges}
    </Section>
  ) : form.priceState === 'define' && form.customerId ? (
    <Section icon={Receipt} tone="amber" title="Price" highlight="warning" badge={<Chip label={form.saveQuotation ? "New quotation" : "This trip only"} tone="warning" />}>
      <Text style={styles.sectionHint}>
        {form.saveQuotation
          ? 'No quotation covers this route. Set the trip and price; it is saved for this customer when the trip is created.'
          : 'No quotation covers this route. This price is for this trip only — no quotation is saved.'}
      </Text>
      {tripSelects}
      <PriceInputs form={form} err={err} />
      {/* TestFlight 29 Oct / 31 Oct 18:30: "only for this trip" or saved as the customer's quotation — two clear choices, not a tick box. */}
      <PriceSaveChoice save={form.saveQuotation} onChange={form.setSaveQuotation} saveLabel="Save as quotation" />
      {charges}
    </Section>
  ) : (
    <Section icon={Receipt} tone="gray" title="Trip and price">
      {tripSelects}
      <Text style={styles.sectionHint}>{form.customerId ? 'Pick a quotation above, or enter the route to set a price.' : 'Choose the customer first.'}</Text>
      {charges}
    </Section>
  );

  return (
    <View style={{ gap: Spacing.sm }}>
      {!form.customerId ? <RecentTripPicker onPick={form.copyTrip} /> : null}
      <Section icon={Building2} tone="blue" title="Customer">
        <FieldButton
          icon={form.selectedCustomer ? <CompanyAvatar name={form.selectedCustomer.name} url={form.selectedCustomer.logo_url || form.selectedCustomer.avatar_url} size={28} /> : undefined}
          value={niceName(form.selectedCustomer?.name)}
          placeholder="Choose a customer"
          onPress={() => setSheet('customer')}
          error={Boolean(err('customer'))}
          right={form.selectedCustomer ? <Text style={styles.link}>Change</Text> : undefined}
        />
        <ErrorText>{err('customer')}</ErrorText>
      </Section>

      {applied ? (
        priceSection
      ) : form.customerId ? (
        <Section
          icon={FileText}
          tone="violet"
          title="Routes & quotations"
          action={
            listFilter === 'RECENT'
              ? items.length > 3 ? { label: showAll ? 'Show less' : `See all ${items.length}`, onPress: () => setShowAll((v) => !v) } : undefined
              : filtered.length > 3 ? { label: `See all ${filtered.length}`, onPress: () => setSheet('quotes') } : undefined
          }
        >
          {form.quotationsLoading ? (
            <SkeletonRows rows={3} />
          ) : form.quotations.length === 0 && routeOnly.length === 0 ? (
            <Text style={styles.sectionHint}>No quotations or recent trips for this customer yet. Enter the route below.</Text>
          ) : (
            <>
              <BillingFilterChips quotations={form.quotations} recentCount={recentCount} value={listFilter} onChange={setBillingFilter} />
              {listFilter === 'RECENT' ? <Text style={styles.sectionHint}>Routes this customer ran in the last 30 days, most used first.</Text> : null}
              {preview.length === 0 ? (
                <Text style={styles.sectionHint}>No {billingFilter === 'Monthly' ? 'monthly' : 'extra'} quotations for this customer.</Text>
              ) : (
                preview.map((it, i) =>
                  it.kind === 'quote' ? (
                    <QuotationCard key={it.q.id} q={it.q} first={i === 0} fits={form.routeMatches.includes(it.q)} recent={it.recent} used={form.quotationUse.get(it.q.id)} tt={ttOf(it.q)} onPress={() => applyCard(it.q)} />
                  ) : (
                    <RecentRouteCard
                      key={it.r.key}
                      r={it.r}
                      first={i === 0}
                      tt={form.givenTT(it.r.origin.name, it.r.destination.name, it.r.size)}
                      onPress={() => { tap(); form.applyRecentRoute(it.r); }}
                    />
                  ),
                )
              )}
            </>
          )}
        </Section>
      ) : null}

      <Section icon={Route} tone="coral" title="Route" action={{ label: '+ Stop', onPress: () => setLocationTarget({ kind: 'stop', leg: 0 }) }}>
        <RouteTimeline form={form} err={err} onPick={setLocationTarget} onPin={endpointPin} onStopPin={stopPin} />
      </Section>

      {!applied ? priceSection : null}

      {/* Sheets */}
      <PickerSheet
        visible={sheet === 'customer'}
        title="Customer"
        options={form.customers.map((c) => ({
          value: c.id,
          label: niceName(c.name),
          sub: niceName(c.primary_contact_person) || c.contact_phone || undefined,
          leading: <CompanyAvatar name={c.name} url={c.logo_url || c.avatar_url} size={32} />,
        }))}
        value={form.customerId}
        onSelect={(id) => form.setCustomerId(id)}
        onClose={() => setSheet(null)}
        searchPlaceholder="Search customers"
      />
      <QuotationSheet
        ttOf={ttOf}
        visible={sheet === 'quotes'}
        quotations={form.quotations}
        lineTypes={form.lineTypeOptions}
        billing={billingFilter}
        onBillingChange={setBillingFilter}
        onPick={(q) => {
          applyCard(q);
          setSheet(null);
        }}
        onClose={() => setSheet(null)}
      />
      <PickerSheet
        visible={sheet === 'lineType'}
        title="Trip type"
        options={form.lineTypeOptions.map((t) => ({ value: t, label: lineTypeLabel(t) }))}
        value={form.rateCategory}
        onSelect={(v) => form.setRateCategory(v)}
        onClose={() => setSheet(null)}
      />
      <PickerSheet
        visible={sheet === 'class'}
        title="Truck class"
        options={TRUCK_CLASSES.map((c) => ({ value: c, label: c }))}
        value={form.vehicleType}
        onSelect={(v) => form.setVehicleType(v)}
        onClose={() => setSheet(null)}
      />
      <PickerSheet
        visible={sheet === 'billing'}
        title="Billing"
        options={[
          { value: 'Extra', label: 'Extra', sub: 'Billed per trip' },
          { value: 'Monthly', label: 'Monthly contract', sub: 'Monthly rate, billed ÷ 30 per trip' },
        ]}
        value={form.billingType}
        onSelect={(v) => form.setBillingType(v as 'Extra' | 'Monthly')}
        onClose={() => setSheet(null)}
      />
      <PickerSheet
        visible={locationTarget !== null}
        title={
          locationTarget?.kind === 'origin'
            ? 'Pickup'
            : locationTarget?.kind === 'destination'
            ? 'Drop-off'
            : locationTarget?.kind === 'returnOrigin'
            ? 'Return loading point'
            : locationTarget?.kind === 'returnDestination'
            ? 'Final drop-off'
            : 'Add stop'
        }
        options={form.locations.map((l) => ({
          value: l.id,
          label: niceName(l.name),
          sub: [niceName(l.city), l.address].filter(Boolean).join(' · ') || undefined,
          badge: hasPin(l.lat, l.lng) ? undefined : { label: 'No pin', tone: 'warning' as const },
        }))}
        onSelect={(id) => {
          const l = form.locations.find((x) => x.id === id);
          if (l) pickLocation({ name: l.name, locationId: l.id, lat: l.lat ?? null, lng: l.lng ?? null });
        }}
        // A new place gets its pin straight away, so the ETA and the driver's navigation work.
        // (After the list sheet has closed — iOS shows one modal at a time.)
        onCreate={(text) => {
          const target = locationTarget;
          if (target) setTimeout(() => setPinTarget({ kind: 'new', name: text, target }), 300);
        }}
        createLabel="New place"
        onClose={() => setLocationTarget(null)}
        searchPlaceholder="Search this customer's places"
        emptyText={form.customerId ? 'No saved places — type a name to add one' : 'Choose a customer first'}
      />
      <PinPickerSheet
        visible={pinTarget !== null}
        title={pinTarget && pinTarget.kind !== 'new' ? `Exact location · ${niceName(pinTarget.name)}` : `Pin · ${niceName(pinTarget?.name)}`}
        start={pinTarget && pinTarget.kind !== 'new' ? pinTarget.start : null}
        initialQuery={pinTarget?.kind === 'new' ? pinTarget.name : ''}
        saveLabel={pinTarget?.kind === 'new' ? 'Save place' : 'Save pin'}
        onSave={savePin}
        onClose={() => setPinTarget(null)}
        footer={
          pinTarget?.kind === 'new' ? (
            <TouchableOpacity onPress={skipPin} style={{ alignSelf: 'center', paddingVertical: 4 }}>
              <Text style={styles.link}>Use without a pin</Text>
            </TouchableOpacity>
          ) : null
        }
      />
      <ChargeSheet
        visible={sheet === 'charge'}
        standing={form.surchargeRules}
        added={form.charges.map((c) => c.charge_type.toLowerCase())}
        onClose={() => setSheet(null)}
        split={form.assignmentType !== 'third_party'}
        onAdd={(charge_type, amount, driver_share) => form.setCharges([...form.charges, { charge_type, amount, ...(driver_share > 0 ? { driver_share } : {}) }])}
      />
    </View>
  );
}

function PriceStat({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, warn && { color: Colors.warning }]} numberOfLines={1}>
        {value}
      </Text>
      {sub ? <Text style={styles.statSub}>{sub}</Text> : null}
    </View>
  );
}

function PriceInputs({ form, err }: { form: CreateTripForm; err: (f: string) => string | undefined }) {
  const is3PL = form.assignmentType === 'third_party';
  return (
    <View>
      <View style={styles.priceInputs}>
        <View style={{ flex: 1 }}>
          <Label style={styles.priceLabel}>{form.isMonthly ? 'Monthly rate' : 'Customer rate'}</Label>
          <TextField
            prefix="SAR"
            value={form.slot.billingAmount}
            onChangeText={(v) => form.updateSlot({ billingAmount: v.replace(/[^0-9.]/g, '') })}
            keyboardType="decimal-pad"
            placeholder="—"
            error={Boolean(err('billingAmount'))}
            style={styles.onTint}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Label style={styles.priceLabel}>{is3PL ? 'Driver payout (not used for 3PL)' : 'Driver payout'}</Label>
          <TextField
            prefix="SAR"
            value={form.slot.driverPayout ?? ''}
            onChangeText={(v) => form.updateSlot({ driverPayout: v.replace(/[^0-9.]/g, '') })}
            keyboardType="decimal-pad"
            placeholder="—"
            style={[styles.onTint, form.payoutMissing && styles.inputWarn]}
          />
        </View>
      </View>
      {form.payoutMissing && form.slot.rateMatched ? <Text style={styles.warnNote}>This quotation has no driver payout — enter it.</Text> : null}
      {form.isMonthly && Number(form.slot.billingAmount) > 0 ? (
        <Text style={styles.note}>Each trip is billed SAR {fmtSar(form.money.perTrip)} (monthly rate ÷ 30).</Text>
      ) : null}
      <ErrorText>{err('billingAmount')}</ErrorText>
    </View>
  );
}

/** The route as a vertical line of stops; the return leg of a round trip continues underneath. */
function RouteTimeline({
  form,
  err,
  onPick,
  onPin,
  onStopPin,
}: {
  form: CreateTripForm;
  err: (f: string) => string | undefined;
  onPick: (t: LocationTarget) => void;
  /** The pin chip of a pickup / drop-off (undefined until it has a place). */
  onPin: (which: 'origin' | 'destination') => EndpointPin | undefined;
  /** The same for a stop in between (leg 0 = outbound, 1 = return). */
  onStopPin: (leg: 0 | 1, index: number) => EndpointPin | undefined;
}) {
  const { slot } = form;
  const fees = slot.intermediateStopFees || [];
  const returnFees = slot.returnIntermediateStopFees || [];
  const fee = (v: string) => v.replace(/[^0-9.]/g, '');
  const same = (a?: string | null, b?: string | null) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();
  const returnStart = slot.returnOrigin?.trim() || slot.destination;
  const returnEnd = slot.returnDestination?.trim() || slot.origin;
  // Drag the stops in between to reorder them (TestFlight 29 Oct: "drag option to change location"), with 2+ of them.
  const indexed = (names: string[]) => names.map((name, i) => ({ name, i }));

  return (
    <View style={tl.wrap}>
      <View style={tl.rail} />
      <Stop dot="start" value={niceName(slot.origin)} placeholder="Pickup" onPress={() => onPick({ kind: 'origin' })} onPin={onPin('origin')} error={Boolean(err('origin'))} />
      <DragReorder
        items={indexed(slot.intermediateLocations)}
        keyOf={(x) => `o-${x.i}`}
        onMove={(from, to) => form.moveStop(0, from, to)}
        renderRow={({ name }, i, handle) => (
          <Stop dot="stop" value={niceName(name)} kind={stopKindAt(slot.intermediateStopTypes, i)} onKind={(k) => form.setStopKind(0, i, k)} onPin={onStopPin(0, i)} fee={fees[i] ?? ''} onFee={(v) => form.setStopFee(0, i, fee(v))} onRemove={() => form.removeStop(0, i)}
            grip={slot.intermediateLocations.length > 1 ? handle : undefined} />
        )}
      />
      {/* The last stop comes off too when there's a stop before it to end at (TestFlight 19 Dec). */}
      <Stop dot="end" value={niceName(slot.destination)} placeholder="Drop-off" onPress={() => onPick({ kind: 'destination' })} onPin={onPin('destination')} error={Boolean(err('destination'))}
        onRemove={slot.intermediateLocations.length ? () => form.removeLastStop(0) : undefined} />

      {form.isRound ? (
        <>
          <Text style={tl.legLabel}>Return</Text>
          <Stop
            dot="start"
            muted
            value={niceName(returnStart)}
            placeholder="Return loading point"
            tag={same(returnStart, slot.destination) && returnStart ? 'Same as drop-off' : undefined}
            onPress={() => onPick({ kind: 'returnOrigin' })}
            onRemove={same(returnStart, slot.destination) ? undefined : () => form.setReturnEndpoint('returnOrigin', null)}
          />
          <DragReorder
            items={indexed(slot.returnIntermediateLocations || [])}
            keyOf={(x) => `r-${x.i}`}
            onMove={(from, to) => form.moveStop(1, from, to)}
            renderRow={({ name }, i, handle) => (
              <Stop dot="stop" muted value={niceName(name)} kind={stopKindAt(slot.returnIntermediateStopTypes, i)} onKind={(k) => form.setStopKind(1, i, k)} onPin={onStopPin(1, i)} fee={returnFees[i] ?? ''} onFee={(v) => form.setStopFee(1, i, fee(v))} onRemove={() => form.removeStop(1, i)}
                grip={(slot.returnIntermediateLocations || []).length > 1 ? handle : undefined} />
            )}
          />
          <AddRow label="+ Add return stop" onPress={() => onPick({ kind: 'stop', leg: 1 })} />
          <Stop
            dot="end"
            muted
            value={niceName(returnEnd)}
            placeholder="Final drop-off"
            tag={same(returnEnd, slot.origin) && returnEnd ? 'Back to pickup' : undefined}
            onPress={() => onPick({ kind: 'returnDestination' })}
            onRemove={!same(returnEnd, slot.origin) ? () => form.setReturnEndpoint('returnDestination', null)
              : (slot.returnIntermediateLocations || []).length ? () => form.removeLastStop(1) : undefined}
          />
        </>
      ) : null}
      <ErrorText>{err('origin') || err('destination')}</ErrorText>
    </View>
  );
}

function Stop({
  dot,
  value,
  placeholder,
  onPress,
  onRemove,
  tag,
  muted,
  error,
  fee,
  onFee,
  onPin,
  grip,
  kind,
  onKind,
}: {
  dot: 'start' | 'stop' | 'end';
  value: string;
  placeholder?: string;
  onPress?: () => void;
  onRemove?: () => void;
  tag?: string;
  muted?: boolean;
  error?: boolean;
  /** A stop's fee, billed on top of the rate. */
  fee?: string;
  onFee?: (v: string) => void;
  /** The stop's pin chip: "Set pin", "Set exact" or "Exact". */
  onPin?: EndpointPin;
  /** Drag handle: hold and drag to move this stop among the stops in between. */
  grip?: DragHandle;
  /** A stop in between: Load or Offload there; tap to switch (WhatsApp 5 Nov #8135). */
  kind?: StopKind;
  onKind?: (k: StopKind) => void;
}) {
  const color = dot === 'start' ? Colors.success : dot === 'end' ? Colors.primary : Colors.gray400;
  const kindChip = kind && onKind ? (
    <TouchableOpacity
      onPress={() => onKind(kind === 'Pickup' ? 'Dropoff' : 'Pickup')}
      hitSlop={6}
      style={[tl.kind, kind === 'Pickup' ? tl.kindLoad : tl.kindOffload]}
      accessibilityRole="button"
      accessibilityLabel={`${kind === 'Pickup' ? 'Load' : 'Offload'} here. Tap to switch to ${kind === 'Pickup' ? 'Offload' : 'Load'}`}
    >
      <ArrowLeftRight size={11} color={kind === 'Pickup' ? '#1D4ED8' : '#B45309'} strokeWidth={2.4} />
      <Text style={[tl.kindText, { color: kind === 'Pickup' ? '#1D4ED8' : '#B45309' }]}>{kind === 'Pickup' ? 'Load' : 'Offload'}</Text>
    </TouchableOpacity>
  ) : null;
  const feeBox = onFee ? (
    <View style={tl.fee}>
      <Text style={tl.feePrefix}>SAR</Text>
      <TextInput
        value={fee}
        onChangeText={onFee}
        placeholder="Fee"
        placeholderTextColor={Colors.gray400}
        keyboardType="decimal-pad"
        style={tl.feeInput}
      />
    </View>
  ) : null;
  const gripBox = grip ? (
    <View {...grip.handlers} style={tl.grip} accessibilityLabel="Hold and drag to move this stop">
      <GripVertical size={18} color={grip.active ? Colors.gray700 : Colors.gray400} />
    </View>
  ) : null;
  const removeBtn = onRemove ? (
    <TouchableOpacity onPress={onRemove} hitSlop={8} style={tl.remove}>
      <X size={16} color={Colors.gray500} />
    </TouchableOpacity>
  ) : null;
  // A stop in between has more to set (Load / Offload, fee, order): two lines, so the
  // name and Set pin line up with the pickup / drop-off rows (TestFlight 161: "Fix alignment").
  const twoLines = Boolean(kindChip || feeBox);
  return (
    <View style={tl.row}>
      <View style={[tl.dot, { backgroundColor: color }, dot === 'stop' && tl.dotSmall, twoLines && tl.dotTop, muted && { opacity: 0.55 }]} />
      <TouchableOpacity
        activeOpacity={onPress ? 0.75 : 1}
        disabled={!onPress && !onRemove}
        onPress={onPress}
        style={[tl.box, twoLines && tl.boxTwo, muted && tl.boxMuted, error && { borderColor: Colors.danger }]}
      >
        <View style={tl.line}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[tl.text, !value && tl.placeholder, muted && { color: Colors.gray600 }]} numberOfLines={1}>
              {value || placeholder}
            </Text>
            {onPin?.address ? (
              <Text style={tl.address} numberOfLines={1}>
                {onPin.address}
              </Text>
            ) : null}
          </View>
          {tag ? <Text style={tl.tag}>{tag}</Text> : null}
          {onPin ? <PinChip pin={onPin} /> : null}
          {twoLines ? null : gripBox}
          {twoLines ? null : removeBtn}
        </View>
        {twoLines ? (
          <View style={[tl.line, tl.line2]}>
            {kindChip}
            {feeBox}
            <View style={{ flex: 1 }} />
            {gripBox}
            {removeBtn}
          </View>
        ) : null}
      </TouchableOpacity>
    </View>
  );
}

/** What the route shows for a stop's pin, and what tapping it opens. */
interface EndpointPin {
  state: PinState;
  /** The spot's address, when this trip has its own pin (pasted link / search). */
  address?: string;
  open: () => void;
}

function PinChip({ pin }: { pin: EndpointPin }) {
  const exact = pin.state === 'exact';
  // "Exact · change": the exact pin can be changed too (TestFlight 16 Nov: it read like a done badge).
  const label = pin.state === 'none' ? 'Set pin' : exact ? 'Exact · change' : 'Set exact';
  return (
    <TouchableOpacity
      onPress={pin.open}
      hitSlop={6}
      style={[tl.pin, exact && tl.pinExact]}
      accessibilityRole="button"
      accessibilityLabel={exact ? 'Exact location set — change it' : 'Set the exact location'}
    >
      {exact ? <CheckCircle2 size={12} color={Colors.success} /> : <MapPin size={12} color={Colors.warning} />}
      <Text style={[tl.pinText, exact && { color: Colors.success }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function AddRow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <View style={tl.row}>
      <View style={tl.dotHollow} />
      <TouchableOpacity onPress={onPress} hitSlop={6} style={{ paddingVertical: 4, alignSelf: 'flex-start' }}>
        <Text style={styles.link}>{label}</Text>
      </TouchableOpacity>
    </View>
  );
}

function SelectChip({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} style={styles.selectChip} activeOpacity={0.75}>
      <Text style={styles.selectChipText}>{label}</Text>
      <ChevronDown size={14} color={Colors.gray500} />
    </TouchableOpacity>
  );
}

type BillingFilter = 'ALL' | 'Extra' | 'Monthly';
/** The list's filter: recent routes (last 30 days) or quotations by billing. */
type ListFilter = BillingFilter | 'RECENT';

/** Trip type → icon and colour, so a card's shape reads at a glance. */
function typeLook(lineType: string): { Icon: LucideIcon; bg: string; fg: string } {
  if (lineType === 'ROUND_TRIP') return { Icon: Repeat, bg: '#EEEDFE', fg: '#534AB7' };
  if (lineType === '10_HRS' || lineType === '12_HRS') return { Icon: Clock, bg: '#E6F1FB', fg: '#185FA5' };
  return { Icon: ArrowRight, bg: '#FAECE7', fg: '#993C1D' };
}

/** One quotation as a card — also used on the customer details screen. */
export function QuotationCard({ q, fits, first, used, recent, tt, onPress }: {
  q: OperatorQuotation;
  fits?: boolean;
  first?: boolean;
  used?: number;
  /** This quotation's route run in the last 30 days: "6 trips · latest today". */
  recent?: RecentRoute;
  tt?: number | null;
  onPress?: () => void;
}) {
  const route = getQuotationRoute(q);
  const lineType = quotationLineType(q);
  const monthly = quotationBilling(q) === 'Monthly';
  // A type added by hand ("15 TON") is priced as 10 TON here; its own name is shown, so it isn't taken for one.
  const typed = q.vehicle_type || q.vehicle_class || '';
  const cls = typed && quotationClass(q) === '10 TON' && !/\b10|container/i.test(typed) ? typed : quotationClass(q);
  const via = getQuotationVia(q);
  const rate = Number(q.rate) || 0;
  const { Icon, bg, fg } = typeLook(lineType);
  return (
    <TouchableOpacity activeOpacity={0.7} onPress={onPress} disabled={!onPress} style={[styles.quote, first && { marginTop: 0 }, fits && styles.quoteFits]}>
      <View style={[styles.quoteIcon, { backgroundColor: bg }]}>
        <Icon size={16} color={fg} strokeWidth={2.2} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.quoteRoute} numberOfLines={2}>
          {[route.origin, ...via, route.dest].map(niceName).join(' → ')}
        </Text>
        <View style={styles.quoteTags}>
          <View style={[styles.tag, monthly ? styles.tagMonthly : styles.tagExtra]}>
            <Text style={[styles.tagText, monthly ? styles.tagMonthlyText : styles.tagExtraText]}>{monthly ? 'Monthly' : 'Extra'}</Text>
          </View>
          <Text style={styles.quoteMeta} numberOfLines={1}>
            {[lineTypeLabel(lineType), cls, via.length > 0 ? `${via.length} stop${via.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}
          </Text>
        </View>
        {fits ? (
          <View style={styles.fitsRow}>
            <CheckCircle2 size={12} color={Colors.success} />
            <Text style={styles.fitsText}>Fits this route</Text>
          </View>
        ) : null}
        {recent ? (
          <View style={styles.fitsRow}>
            <RotateCcw size={11} color={Colors.gray500} />
            <Text style={styles.usedText}>{recent.count} trip{recent.count > 1 ? 's' : ''} · latest {ago(recent.lastUsed)}</Text>
          </View>
        ) : used && !fits ? (
          <View style={styles.fitsRow}>
            <RotateCcw size={11} color={Colors.gray500} />
            <Text style={styles.usedText}>Used on {used} recent trip{used > 1 ? 's' : ''}</Text>
          </View>
        ) : null}
        <TTLine tt={tt} />
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={styles.quoteRate}>
          {fmtSar(rate)}
          <Text style={styles.quoteRateUnit}>{monthly ? ' /mo' : ' SAR'}</Text>
        </Text>
        {monthly && rate > 0 ? <Text style={styles.quoteSub}>≈ {fmtSar(monthlyTripShare(rate, q as any))} per trip</Text> : null}
        <Text style={[styles.quoteSub, q.driver_payout == null && { color: Colors.warning }]}>
          {q.driver_payout != null ? `Driver ${fmtSar(Number(q.driver_payout))}` : 'No driver payout'}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

/** "Given TT 13 h" under a card, when the route has a saved transit time. */
function TTLine({ tt }: { tt?: number | null }) {
  if (!tt) return null;
  return (
    <View style={styles.fitsRow}>
      <Timer size={11} color={Colors.info} />
      <Text style={styles.ttText}>Given TT {transitText(tt)}</Text>
    </View>
  );
}

const ago = (ms: number) => {
  const days = Math.floor((Date.now() - ms) / 86_400_000);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
};

/** A route this customer ran in the last 30 days, laid out like a quotation card: the latest trip's type, size and money. */
function RecentRouteCard({ r, quote, first, tt, onPress }: { r: RecentRoute; quote?: OperatorQuotation; first?: boolean; tt: number | null; onPress: () => void }) {
  const lineType = normalizeLineTypeToken(r.category) || (r.round ? 'ROUND_TRIP' : 'SINGLE_TRIP');
  const { Icon, bg, fg } = typeLook(lineType);
  const monthly = r.billingType === 'Monthly';
  return (
    <TouchableOpacity activeOpacity={0.7} onPress={onPress} style={[styles.quote, first && { marginTop: 0 }]}>
      <View style={[styles.quoteIcon, { backgroundColor: bg }]}>
        <Icon size={16} color={fg} strokeWidth={2.2} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.quoteRoute} numberOfLines={2}>
          {[r.origin.name, ...r.stops.map((m) => m.name), r.destination.name].map(niceName).join(' → ')}
        </Text>
        <View style={styles.quoteTags}>
          {r.billingType ? (
            <View style={[styles.tag, monthly ? styles.tagMonthly : styles.tagExtra]}>
              <Text style={[styles.tagText, monthly ? styles.tagMonthlyText : styles.tagExtraText]}>{r.billingType}</Text>
            </View>
          ) : null}
          <Text style={styles.quoteMeta} numberOfLines={1}>
            {[lineTypeLabel(lineType), r.size, r.stops.length ? `${r.stops.length} stop${r.stops.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <View style={styles.fitsRow}>
          <RotateCcw size={11} color={Colors.gray500} />
          <Text style={styles.usedText}>{r.count} trip{r.count > 1 ? 's' : ''} · latest {ago(r.lastUsed)}</Text>
        </View>
        <TTLine tt={tt} />
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {r.billing != null ? (
          <Text style={styles.quoteRate}>
            {fmtSar(r.billing)}
            <Text style={styles.quoteRateUnit}> SAR</Text>
          </Text>
        ) : quote && Number(quote.rate) > 0 ? (
          // A monthly trip carries no amount of its own: show its quotation's rate.
          <Text style={styles.quoteRate}>
            {fmtSar(Number(quote.rate))}
            <Text style={styles.quoteRateUnit}>{quotationBilling(quote) === 'Monthly' ? ' /mo' : ' SAR'}</Text>
          </Text>
        ) : (
          <Text style={styles.quoteSub}>No billing</Text>
        )}
        <Text style={[styles.quoteSub, r.payout == null && { color: Colors.warning }]}>
          {r.payout != null ? `Driver ${fmtSar(r.payout)}` : 'No driver payout'}
        </Text>
        <Text style={styles.quoteSub}>last trip</Text>
      </View>
    </TouchableOpacity>
  );
}

/** All / Extra / Monthly with how many quotations each holds. */
function BillingFilterChips({ quotations, recentCount, value, onChange }: {
  quotations: OperatorQuotation[];
  /** With a count, a "Recent" chip comes first. */
  recentCount?: number;
  value: ListFilter;
  onChange: (v: ListFilter) => void;
}) {
  const monthly = quotations.filter((q) => quotationBilling(q) === 'Monthly').length;
  const options: { value: ListFilter; label: string; count: number }[] = [
    ...(recentCount ? [{ value: 'RECENT' as const, label: 'Recent', count: recentCount }] : []),
    { value: 'ALL', label: 'All', count: quotations.length },
    { value: 'Extra', label: 'Extra', count: quotations.length - monthly },
    { value: 'Monthly', label: 'Monthly', count: monthly },
  ];
  return (
    <View style={styles.filterRow}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <TouchableOpacity
            key={o.value}
            onPress={() => {
              tap();
              onChange(o.value);
            }}
            style={[styles.filterChip, on && styles.filterChipOn]}
            activeOpacity={0.75}
          >
            <Text style={[styles.filterText, on && styles.filterTextOn]}>{o.label}</Text>
            <View style={[styles.filterCount, on && styles.filterCountOn]}>
              <Text style={[styles.filterCountText, on && { color: Colors.charcoal }]}>{o.count}</Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function QuotationSheet({
  ttOf,
  visible,
  quotations,
  lineTypes,
  billing,
  onBillingChange,
  onPick,
  onClose,
}: {
  visible: boolean;
  quotations: OperatorQuotation[];
  lineTypes: string[];
  billing: BillingFilter;
  onBillingChange: (v: ListFilter) => void;
  onPick: (q: OperatorQuotation) => void;
  onClose: () => void;
  ttOf: (q: OperatorQuotation) => number | null;
}) {
  const [search, setSearch] = useState('');
  // From / To match the route's two ends separately — one search box couldn't
  // tell "Riyadh → Jeddah" from "Jeddah → Riyadh" (TestFlight feedback).
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [type, setType] = useState('ALL');
  // Truck size (TestFlight 29 Oct: "vehicle ton type filter"): the sizes these quotations hold.
  const [size, setSize] = useState('ALL');
  const sizes = useMemo(
    () => TRUCK_CLASSES.filter((c) => quotations.some((q) => quotationClass(q) === c)),
    [quotations],
  );
  const list = useMemo(() => {
    const byBilling = billing === 'ALL' ? quotations : quotations.filter((q) => quotationBilling(q) === billing);
    const bySize = size === 'ALL' ? byBilling : byBilling.filter((q) => quotationClass(q) === size);
    const byType = type === 'ALL' ? bySize : bySize.filter((q) => quotationLineType(q) === type);
    const has = (place: string, typed: string) => !typed.trim() || place.toLowerCase().includes(typed.trim().toLowerCase());
    const byRoute = from.trim() || to.trim()
      ? byType.filter((q) => {
        const r = getQuotationRoute(q);
        // "To" also finds a place the route passes on the way (Jeddah → At Ta'if → Makkah for "Ta'if").
        return has(r.origin, from) && [r.dest, ...getQuotationVia(q)].some((p) => has(p, to));
      })
      : byType;
    return search.trim() ? (filterQuotationsBySearch(byRoute as any[], search) as OperatorQuotation[]) : byRoute;
  }, [quotations, billing, search, type, size, from, to]);
  return (
    <AppModal visible={visible} onClose={onClose} type="bottom-sheet" title="Quotations" maxHeight="90%">
      <View style={ui.searchBar}>
        <Search size={16} color={Colors.gray500} />
        <TextInput style={ui.searchInput} value={search} onChangeText={setSearch} placeholder="City, route or price" placeholderTextColor={Colors.gray400} />
        {search ? (
          <TouchableOpacity onPress={() => setSearch('')} hitSlop={8}>
            <X size={16} color={Colors.gray500} />
          </TouchableOpacity>
        ) : null}
      </View>
      <View style={styles.fromToRow}>
        {([['From', from, setFrom], ['To', to, setTo]] as const).map(([label, value, set]) => (
          <View key={label} style={[ui.searchBar, styles.fromToField]}>
            <Text style={styles.fromToLabel}>{label}</Text>
            <TextInput style={ui.searchInput} value={value} onChangeText={set} placeholder="Any city" placeholderTextColor={Colors.gray400} autoCorrect={false} />
            {value ? (
              <TouchableOpacity onPress={() => set('')} hitSlop={8} accessibilityLabel={`Clear ${label}`}>
                <X size={14} color={Colors.gray500} />
              </TouchableOpacity>
            ) : null}
          </View>
        ))}
      </View>
      <BillingFilterChips quotations={quotations} value={billing} onChange={onBillingChange} />
      <View style={styles.typeRow}>
        {['ALL', ...lineTypes].map((t) => {
          const on = type === t;
          const look = t === 'ALL' ? null : typeLook(t);
          return (
            <TouchableOpacity key={t} onPress={() => setType(t)} style={[styles.typeChip, on && styles.typeChipOn]}>
              {look ? <look.Icon size={12} color={on ? Colors.primaryDark : look.fg} /> : null}
              <Text style={[styles.typeChipText, on && { color: Colors.primaryDark }]}>{t === 'ALL' ? 'All types' : lineTypeLabel(t)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {sizes.length > 1 ? (
        <View style={styles.typeRow}>
          {['ALL', ...sizes].map((c) => {
            const on = size === c;
            return (
              <TouchableOpacity key={c} onPress={() => setSize(c)} style={[styles.typeChip, on && styles.typeChipOn]}>
                <Text style={[styles.typeChipText, on && { color: Colors.primaryDark }]}>{c === 'ALL' ? 'All sizes' : c}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
      <Text style={styles.resultCount}>
        {list.length} of {quotations.length}
      </Text>
      <FlatList
        data={list}
        keyExtractor={(q) => q.id}
        style={{ maxHeight: 440 }}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item, index }) => <QuotationCard q={item} first={index === 0} tt={ttOf(item)} onPress={() => onPick(item)} />}
        ListEmptyComponent={<Text style={[styles.muted, { textAlign: 'center', paddingVertical: Spacing.lg }]}>No quotation matches these filters.</Text>}
      />
    </AppModal>
  );
}

function ChargeSheet({
  visible,
  standing,
  added,
  split,
  onClose,
  onAdd,
}: {
  visible: boolean;
  /** The customer's standing surcharges at their agreed rate — one tap adds one. */
  standing: OperatorSurchargeRule[];
  /** Charge names already on the trip (lower case). */
  added: string[];
  /** Ask how much of it the driver gets (our own drivers only). */
  split: boolean;
  onClose: () => void;
  onAdd: (type: string, amount: number, driverShare: number) => void;
}) {
  // How much the driver gets, the rest stays with the company (TestFlight 27 Dec: "its not asking
  // how much company owe driver and how much company takes").
  const [share, setShare] = useState('');
  const [type, setType] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const close = () => {
    setType('');
    setAmount('');
    setShare('');
    setError('');
    onClose();
  };
  return (
    <AppModal visible={visible} onClose={close} type="bottom-sheet" title="Add charge">
      {standing.length > 0 ? (
        <>
          <Label style={{ marginTop: 0 }}>Standing surcharges</Label>
          {standing.map((r) => {
            const on = added.includes(r.charge_type.toLowerCase());
            const chosen = !on && type === r.charge_type && Number(amount) === r.rate;
            return (
              <TouchableOpacity
                key={r.id}
                disabled={on}
                onPress={() => {
                  tap();
                  // The split is asked first; a hired truck has none, so it is added at once.
                  if (split) { setType(r.charge_type); setAmount(String(r.rate)); setError(''); return; }
                  onAdd(r.charge_type, r.rate, 0);
                  close();
                }}
                style={[styles.standing, on && { opacity: 0.5 }, chosen && styles.standingOn]}
                activeOpacity={0.75}
              >
                <Text style={styles.chargeName} numberOfLines={1}>
                  {r.charge_type}
                </Text>
                <Text style={styles.chargeAmt}>
                  SAR {fmtSar(r.rate)}
                  {r.unit ? <Text style={styles.quoteRateUnit}> /{r.unit.toLowerCase().replace('per ', '')}</Text> : null}
                </Text>
                {on || chosen ? <CheckCircle2 size={16} color={Colors.success} /> : <Plus size={16} color={Colors.primary} />}
              </TouchableOpacity>
            );
          })}
        </>
      ) : null}
      <Label style={standing.length > 0 ? undefined : { marginTop: 0 }}>{standing.length > 0 ? 'Or another charge' : 'What for'}</Label>
      <View style={styles.typeRow}>
        {CHARGE_PRESETS.map((p) => (
          <TouchableOpacity key={p} onPress={() => setType(p)} style={[styles.typeChip, type === p && styles.typeChipOn]}>
            <Text style={[styles.typeChipText, type === p && { color: Colors.primaryDark }]}>{p}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <TextField value={type} onChangeText={setType} placeholder="Or type a name" style={{ marginTop: Spacing.sm }} />
      <Label>Amount</Label>
      <TextField prefix="SAR" value={amount} onChangeText={(v) => setAmount(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder="0" />
      {split ? (
        <View style={styles.splitRow}>
          <View style={{ flex: 1 }}>
            <Label>Driver gets</Label>
            <TextField prefix="SAR" value={share} onChangeText={(v) => setShare(v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" placeholder="0" />
          </View>
          <View style={{ flex: 1 }}>
            <Label>Company keeps</Label>
            <View style={styles.keeps}><Text style={styles.keepsText}>SAR {fmtSar(Math.max(0, (Number(amount) || 0) - (Number(share) || 0)))}</Text></View>
          </View>
        </View>
      ) : null}
      <ErrorText>{error}</ErrorText>
      <TouchableOpacity
        style={styles.sheetBtn}
        onPress={() => {
          const n = Number(amount);
          const d = split ? Number(share) || 0 : 0;
          if (!type.trim()) return setError('Enter what the charge is for');
          if (!(n > 0)) return setError('Enter an amount above 0');
          if (d > n) return setError('The driver can’t get more than the charge');
          onAdd(type.trim(), n, d);
          close();
        }}
      >
        <Plus size={16} color={Colors.white} />
        <Text style={styles.sheetBtnText}>Add charge</Text>
      </TouchableOpacity>
    </AppModal>
  );
}

const tl = StyleSheet.create({
  grip: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  wrap: { position: 'relative', paddingLeft: 22 },
  rail: { position: 'absolute', left: 6, top: 22, bottom: 22, borderLeftWidth: 1.5, borderColor: Colors.gray300, borderStyle: 'dashed' },
  row: { position: 'relative', justifyContent: 'center', marginTop: 6 },
  dot: { position: 'absolute', left: -21, width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: Colors.white },
  dotSmall: { left: -19, width: 8, height: 8, borderRadius: 4, borderWidth: 0 },
  dotHollow: { position: 'absolute', left: -19, width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, borderColor: Colors.gray300, backgroundColor: Colors.white },
  box: {
    justifyContent: 'center',
    minHeight: 46,
    paddingHorizontal: Spacing.md,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: Colors.gray100,
  },
  boxMuted: { backgroundColor: Colors.white, borderColor: Colors.gray200, borderStyle: 'dashed' },
  text: { fontSize: 14, color: Colors.charcoal, fontWeight: '500' },
  placeholder: { color: Colors.gray400, fontWeight: '400' },
  tag: { fontSize: 11, color: Colors.gray500 },
  legLabel: { fontSize: 11, fontWeight: '700', color: Colors.gray500, marginTop: Spacing.md, marginBottom: 2 },
  pin: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999, backgroundColor: Colors.warningLight },
  pinText: { fontSize: 11, fontWeight: '700', color: Colors.warning },
  pinExact: { backgroundColor: Colors.successLight },
  address: { fontSize: 11, color: Colors.gray500, marginTop: 1 },
  fee: { flexDirection: 'row', alignItems: 'center', gap: 3, width: 82, height: 30, paddingHorizontal: 7, borderRadius: 8, backgroundColor: Colors.white, borderWidth: 1, borderColor: Colors.gray200 },
  kind: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, paddingHorizontal: 9, borderRadius: 8, borderWidth: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  line2: { marginTop: 8 },
  boxTwo: { paddingVertical: 10 },
  dotTop: { top: 21 },
  remove: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  kindLoad: { backgroundColor: '#EFF6FF', borderColor: '#BFDBFE' },
  kindOffload: { backgroundColor: '#FFF7ED', borderColor: '#FED7AA' },
  kindText: { fontSize: 11, fontWeight: '700' },
  feePrefix: { fontSize: 10, color: Colors.gray500, fontWeight: '600' },
  feeInput: { flex: 1, fontSize: 13, color: Colors.charcoal, paddingVertical: 0 },
});

/** "Only this trip" | "Save as quotation": where a typed price goes when the trip is created. */
function PriceSaveChoice({ save, onChange, saveLabel }: { save: boolean; onChange: (save: boolean) => void; saveLabel: string }) {
  const opt = (on: boolean, label: string, value: boolean) => (
    <TouchableOpacity
      style={[styles.choiceOpt, on && styles.choiceOn]}
      onPress={() => { tap(); onChange(value); }}
      activeOpacity={0.8}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
    >
      {on ? <CheckCircle2 size={14} color={Colors.white} /> : null}
      <Text style={[styles.choiceText, on && styles.choiceTextOn]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
  return (
    <View style={styles.choice} accessibilityRole="radiogroup">
      {opt(!save, 'Only this trip', false)}
      {opt(save, saveLabel, true)}
    </View>
  );
}

const styles = StyleSheet.create({
  link: { fontSize: 13, color: Colors.primary, fontWeight: '600' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowStart: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  cardTitle: { fontSize: 13, fontWeight: '700', flexShrink: 1 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: Spacing.sm },
  selectChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.gray300,
    backgroundColor: Colors.white,
  },
  selectChipText: { fontSize: 13, fontWeight: '600', color: Colors.charcoal },
  muted: { fontSize: 12, color: Colors.gray500, marginTop: 6 },
  divider: { textAlign: 'center', fontSize: 12, color: Colors.gray500, marginTop: Spacing.md },
  quote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    marginTop: 8,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: 'transparent',
    backgroundColor: Colors.gray100,
  },
  quoteFits: { borderColor: '#97C459', backgroundColor: '#F4F9EC' },
  quoteIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  quoteRoute: { fontSize: 14, fontWeight: '700', color: Colors.charcoal },
  quoteTags: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  quoteMeta: { fontSize: 12, color: Colors.gray500, flexShrink: 1 },
  quoteRate: { fontSize: 15, fontWeight: '800', color: Colors.charcoal },
  quoteRateUnit: { fontSize: 11, fontWeight: '600', color: Colors.gray500 },
  quoteSub: { fontSize: 11, color: Colors.gray500, marginTop: 1 },
  tag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  tagText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  tagMonthly: { backgroundColor: '#E6F1FB' },
  tagMonthlyText: { color: '#0C447C' },
  tagExtra: { backgroundColor: '#FAEEDA' },
  tagExtraText: { color: '#633806' },
  fitsRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  fitsText: { fontSize: 11, fontWeight: '700', color: Colors.success },
  usedText: { fontSize: 11, fontWeight: '600', color: Colors.gray500 },
  ttText: { fontSize: 11.5, fontWeight: '700', color: Colors.info },
  standingOn: { borderColor: Colors.primary, borderWidth: 1.5 },
  chargeSplit: { fontSize: 12, color: Colors.gray500, marginTop: 1 },
  splitRow: { flexDirection: 'row', gap: 12 },
  keeps: { minHeight: 46, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 12, backgroundColor: Colors.gray100 },
  keepsText: { fontSize: 15, fontWeight: '700', color: Colors.charcoal },
  standing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: Spacing.md,
    marginBottom: 6,
    borderRadius: 12,
    backgroundColor: Colors.gray100,
  },
  filterRow: { flexDirection: 'row', gap: 6, marginBottom: 2 },
  filterChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 12, paddingRight: 6, paddingVertical: 5, borderRadius: Radius.full, backgroundColor: Colors.gray100 },
  filterChipOn: { backgroundColor: Colors.charcoal },
  filterText: { fontSize: 12, fontWeight: '600', color: Colors.gray700 },
  filterTextOn: { color: Colors.white },
  filterCount: { minWidth: 20, paddingHorizontal: 5, paddingVertical: 1, borderRadius: Radius.full, backgroundColor: Colors.white, alignItems: 'center' },
  filterCountOn: { backgroundColor: Colors.white },
  filterCountText: { fontSize: 11, fontWeight: '700', color: Colors.gray600 },
  resultCount: { fontSize: 11, color: Colors.gray500, marginBottom: 4 },
  priceInputs: { flexDirection: 'row', gap: 10 },
  priceLabel: { marginTop: Spacing.sm },
  inputWarn: { borderColor: Colors.warning },
  onTint: { backgroundColor: Colors.white },
  priceView: { flexDirection: 'row', alignItems: 'stretch', marginTop: Spacing.md, padding: Spacing.md, borderRadius: 12, backgroundColor: Colors.white },
  priceDivider: { width: 1, backgroundColor: Colors.gray200, marginHorizontal: Spacing.md },
  statLabel: { fontSize: 11, color: Colors.gray500, fontWeight: '500' },
  statValue: { fontSize: 18, fontWeight: '800', color: Colors.charcoal, marginTop: 2 },
  statSub: { fontSize: 11, color: Colors.gray500, marginTop: 1 },
  priceActions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: Spacing.sm },
  editBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: Colors.white, borderWidth: 1, borderColor: Colors.gray200 },
  editText: { fontSize: 13, fontWeight: '700', color: Colors.charcoal },
  saveQuoteRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  choice: { flexDirection: 'row', gap: 6, marginTop: 10, padding: 3, borderRadius: 12, backgroundColor: Colors.gray100 },
  choiceOpt: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 38, borderRadius: 9, paddingHorizontal: 8 },
  choiceOn: { backgroundColor: Colors.success },
  choiceText: { fontSize: 13, fontWeight: '700', color: Colors.gray700 },
  choiceTextOn: { color: Colors.white },
  saveQuoteBox: { width: 20, height: 20, borderRadius: 6, borderWidth: 2, borderColor: Colors.gray300, alignItems: 'center', justifyContent: 'center' },
  saveQuoteBoxOn: { backgroundColor: Colors.success, borderColor: Colors.success },
  saveQuoteText: { fontSize: 14, fontWeight: '600', color: Colors.gray800 },
  setPayoutBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, alignSelf: 'flex-start', marginTop: 8, paddingHorizontal: 14, paddingVertical: 9, borderRadius: Radius.full, backgroundColor: Colors.warning },
  setPayoutText: { fontSize: 13, fontWeight: '800', color: Colors.white },
  doneBtn: { marginTop: Spacing.md, alignSelf: 'flex-end', paddingHorizontal: 18, paddingVertical: 9, borderRadius: 999, backgroundColor: Colors.charcoal },
  doneText: { fontSize: 13, fontWeight: '700', color: Colors.white },
  sectionHint: { fontSize: 12, color: Colors.gray600, lineHeight: 17, marginTop: 2 },
  warnNote: { fontSize: 12, color: Colors.warning, fontWeight: '600', marginTop: 6 },
  note: { fontSize: 12, color: Colors.gray600, marginTop: Spacing.sm },
  fromToRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  fromToField: { flex: 1, marginTop: 0 },
  fromToLabel: { fontSize: 12, fontWeight: '700', color: Colors.gray600 },
  chargeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: Spacing.md,
    marginTop: Spacing.sm,
    borderRadius: 12,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: Colors.gray200,
  },
  chargeName: { flex: 1, fontSize: 14, color: Colors.charcoal },
  chargeAmt: { fontSize: 14, fontWeight: '600', color: Colors.charcoal },
  typeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: Spacing.sm },
  typeChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.gray300 },
  typeChipOn: { borderColor: Colors.primary, backgroundColor: Colors.primaryLight },
  typeChipText: { fontSize: 13, color: Colors.gray700 },
  sheetBtn: {
    marginTop: Spacing.base,
    marginBottom: Spacing.sm,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    borderRadius: Radius.md,
    paddingVertical: 13,
  },
  sheetBtnText: { color: Colors.white, fontSize: 15, fontWeight: '700' },
});
