/**
 * Add / edit a quotation. `/quotation-edit` with no id creates one
 * (POST /quotations); with `?id=` it edits (PUT /quotations/:id); with
 * `?copyFrom=` it creates a new one pre-filled from that quotation (Duplicate) — the same
 * fields and payload as the web dashboard's Add / Edit Quotation page, one
 * rate line at a time.
 *
 * The route is one ordered list per leg, as on the web: Going, and for a round trip a Return that
 * starts as the way out backwards and can be set stop by stop (leg_index 1). Every stop loads or
 * offloads. Monthly rates carry trucks and trips per truck per month (shared-types quotationPricing).
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, KeyboardAvoidingView, Platform, StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { Building2, CalendarRange, ChevronDown, GripVertical, MapPin, Plus, RotateCcw, Route, Truck, Wallet, X } from 'lucide-react-native';
import { DragReorder } from '@/components/DragReorder';
import { LINE_TYPES, TRUCK_CLASSES, lineTypeLabel, normalizeBillingTypeToken, normalizeLineTypeToken } from '@mercon/shared-types';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { DatePickerModal } from '@mercon/mobile-shared/components/common/DateTimePickerModal';
import { api, getApiErrorMessage } from '@mercon/mobile-shared/lib/api';
import { DeleteRecord } from '@/components/DeleteRecord';
import {
  operatorService, useOperatorCustomers,
  type OperatorLocation, type OperatorQuotationDetail,
} from '../../../lib/operator';
import { Field, FormHeader, SaveBar, Section, SwitchRow, formStyles } from '@/features/users/components/FormKit';
import { PickerSheet, Segmented, niceName, tap } from '@/features/trips/create/components/ui';
import { lineMoney, pricingChecks, routeChecks, TRIP_FREQUENCY_PRESETS, type RouteBuilderStop } from '@mercon/shared-types';

interface StopDraft {
  key: string;
  locationId: string | null;
  name: string;
  stop_type: string;
  leg_index: number;
}

type Billing = 'EXTRA' | 'MONTHLY';
type Basis = 'PER_TRIP' | 'PER_MONTH';
type Errors = Partial<Record<'customer' | 'route' | 'rate' | 'payout' | 'validity' | 'trucks' | 'trips', string>>;

const newStop = (stop_type: string, leg_index = 0): StopDraft => ({
  key: `s${Date.now()}${Math.random().toString(36).slice(2, 6)}`, locationId: null, name: '', stop_type, leg_index,
});

const toDDMMYYYY = (iso?: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};

/** DD/MM/YYYY → YYYY-MM-DD (what the API's `new Date()` reads as that calendar day). */
const toIsoDay = (ddmmyyyy: string): string | undefined => {
  const m = ddmmyyyy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : undefined;
};

const money = (v: string) => v.replace(/[^0-9.]/g, '');

export default function QuotationEditScreen() {
  const router = useRouter();
  const { id, copyFrom, customerId: forCustomer } = useLocalSearchParams<{ id?: string; copyFrom?: string; customerId?: string }>();
  const isNew = !id;
  const sourceId = id || copyFrom;
  const [quotation, setQuotation] = useState<OperatorQuotationDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!sourceId) return;
    let live = true;
    operatorService.quotationById(sourceId)
      .then((q) => { if (live) setQuotation(q); })
      .catch((e) => { if (live) setLoadError(getApiErrorMessage(e)); });
    return () => { live = false; };
  }, [sourceId]);

  const body = () => {
    if (isNew && !copyFrom) return <QuotationForm presetCustomerId={forCustomer} onDone={() => router.back()} />;
    if (loadError) return <Text style={formStyles.errorText}>{loadError}</Text>;
    if (!quotation) return <ActivityIndicator color={Colors.primary} style={{ marginTop: 48 }} />;
    // Duplicate: a new quotation starting from this one's route, truck and price.
    if (isNew) return <QuotationForm key={`copy-${quotation.id}`} template={quotation} onDone={() => router.back()} />;
    return <QuotationForm key={quotation.id} quotation={quotation} onDone={() => router.back()} />;
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: Colors.gray100 }} edges={['top']}>
      <StatusBar barStyle="dark-content" backgroundColor={Colors.white} />
      <FormHeader
        title={copyFrom ? 'Duplicate quotation' : isNew ? 'New quotation' : 'Edit quotation'}
        subtitle={copyFrom ? 'Change the truck, route or price, then save' : isNew ? 'Route, truck and price for one customer' : quotation?.name ?? undefined}
        onBack={() => router.back()}
      />
      {body()}
    </SafeAreaView>
  );
}

function QuotationForm({ quotation, template, presetCustomerId, onDone }: { quotation?: OperatorQuotationDetail; template?: OperatorQuotationDetail; presetCustomerId?: string; onDone: () => void }) {
  /** Where the fields start from: the quotation being edited, or the one being duplicated. */
  const src = quotation ?? template;
  const queryClient = useQueryClient();
  const isNew = !quotation;
  const { customers } = useOperatorCustomers();

  const [customerId, setCustomerId] = useState(src?.customerId ?? presetCustomerId ?? '');
  const [stops, setStops] = useState<StopDraft[]>(() => {
    const existing = [...(src?.stops ?? [])].sort((a, b) => (a.leg_index ?? 0) - (b.leg_index ?? 0) || a.sequence - b.sequence);
    if (existing.filter((s) => (s.leg_index ?? 0) === 0).length >= 2) {
      return existing.map((s) => ({
        key: s.id,
        locationId: s.locationId ?? s.location?.id ?? null,
        name: s.source_label || s.location?.name || '',
        // A stop between saved as "Rest" (older quotations) offloads, as trips read it.
        stop_type: s.stop_type === 'Pickup' ? 'Pickup' : 'Dropoff',
        leg_index: s.leg_index ?? 0,
      }));
    }
    return [newStop('Pickup'), newStop('Dropoff')];
  });
  const [truckClass, setTruckClass] = useState(src?.vehicle_class || src?.source_vehicle_label || '10 TON');
  const [lineType, setLineType] = useState(src?.line_type || 'SINGLE_TRIP');
  const [billing, setBilling] = useState<Billing>(
    src ? (normalizeBillingTypeToken(src.operation_type) === 'Monthly' ? 'MONTHLY' : 'EXTRA') : 'EXTRA',
  );
  const [basis, setBasis] = useState<Basis>(
    src?.pricing_basis === 'PER_MONTH' ? 'PER_MONTH' : src?.pricing_basis === 'PER_TRIP' ? 'PER_TRIP'
      : src && normalizeBillingTypeToken(src.operation_type) === 'Monthly' ? 'PER_MONTH' : 'PER_TRIP',
  );
  const [rate, setRate] = useState(src ? String(Number(src.rate) || '') : '');
  const [payout, setPayout] = useState(src?.driver_payout != null ? String(Number(src.driver_payout)) : '');
  const [validFrom, setValidFrom] = useState(toDDMMYYYY(src?.valid_from));
  const [validTo, setValidTo] = useState(toDDMMYYYY(src?.valid_to));
  const [isActive, setIsActive] = useState(src?.is_active ?? true);
  const [trucks, setTrucks] = useState(src?.trucks_committed != null ? String(src.trucks_committed) : '');
  const [tripsPerTruck, setTripsPerTruck] = useState(src?.trips_per_truck_month != null ? String(src.trips_per_truck_month) : '');
  const [termsOpen, setTermsOpen] = useState(false);

  const [locations, setLocations] = useState<OperatorLocation[]>([]);
  const [picker, setPicker] = useState<{ kind: 'customer' } | { kind: 'stop'; key: string } | { kind: 'line' } | null>(null);
  const [datePicker, setDatePicker] = useState<'from' | 'to' | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  // Places are saved per customer, so the list follows the chosen customer.
  useEffect(() => {
    if (!customerId) return;
    let live = true;
    operatorService.locations(customerId).then((l) => { if (live) setLocations(l); }).catch(() => {});
    return () => { live = false; };
  }, [customerId]);

  const customerName = (customerId === src?.customerId ? src?.customer?.name : undefined) ?? customers.find((c) => c.id === customerId)?.name ?? '';
  // Truck classes and line types saved on the web's taxonomy may not be in the default lists; keep them selectable.
  const truckOptions = useMemo(() => Array.from(new Set<string>([...TRUCK_CLASSES, truckClass].filter(Boolean))), [truckClass]);
  // Older quotations store the trip type as words ("Single Trip"); that spelling is kept unless the operator picks another type.
  const lineOptions = useMemo(() => {
    const token = normalizeLineTypeToken(lineType);
    const known = (LINE_TYPES as readonly string[]).includes(token);
    return [...LINE_TYPES.map((t) => (t === token ? lineType : t)), ...(known || !lineType ? [] : [lineType])];
  }, [lineType]);

  const clear = (k: keyof Errors) => errors[k] && setErrors((prev) => ({ ...prev, [k]: undefined }));
  const setStop = (key: string, patch: Partial<StopDraft>) => {
    setStops((list) => list.map((s) => (s.key === key ? { ...s, ...patch } : s)));
    clear('route');
  };
  const roundTrip = normalizeLineTypeToken(lineType) === 'ROUND_TRIP';
  const going = stops.filter((st) => st.leg_index === 0);
  /** The return set by hand (leg 1); empty: the way out backwards. */
  const returnSet = stops.filter((st) => st.leg_index === 1);
  const legRows = (leg: number) => (leg === 0 ? going : returnSet);
  /** Replace one leg's stops, keeping the other's. */
  const setLeg = (leg: number, rows: StopDraft[]) =>
    setStops((list) => (leg === 0 ? [...rows, ...list.filter((st) => st.leg_index === 1)] : [...list.filter((st) => st.leg_index === 0), ...rows]));
  /** A new stop between `at - 1` and `at` of a leg. */
  const insertStop = (leg: number, at: number) => {
    const rows = legRows(leg);
    setLeg(leg, [...rows.slice(0, at), newStop('Dropoff', leg), ...rows.slice(at)]);
  };
  const removeStop = (key: string) => setStops((list) => list.filter((st) => st.key !== key));
  /**
   * Drag a place along one leg (TestFlight 31 Oct 17:22: "option to edit the route … like
   * dragging and deleting some stop"). The places move; each slot keeps its load / offload
   * type, so a leg still starts with a load and ends with an offload.
   */
  const moveStop = (leg: number, from: number, to: number) => {
    const rows = legRows(leg);
    if (to < 0 || to >= rows.length || from === to) return;
    const places = rows.map((st) => ({ locationId: st.locationId, name: st.name }));
    const [moved] = places.splice(from, 1);
    places.splice(to, 0, moved);
    setLeg(leg, rows.map((st, i) => ({ ...st, ...places[i] })));
  };
  /** Start the return from the way out backwards (far end loads → start offloads), then edit it. */
  const setReturnByHand = () => {
    const first = going[0];
    const last = going[going.length - 1];
    setLeg(1, [
      { ...newStop('Pickup', 1), locationId: last.locationId, name: last.name },
      { ...newStop('Dropoff', 1), locationId: first.locationId, name: first.name },
    ]);
  };
  // The page holds still while a stop is dragged.
  const [dragging, setDragging] = useState(false);

  const changeBilling = (b: Billing) => {
    setBilling(b);
    // A monthly contract is priced per month, an extra trip per trip — still changeable below.
    setBasis(b === 'MONTHLY' ? 'PER_MONTH' : 'PER_TRIP');
  };

  const rateNum = parseFloat(rate);
  const payoutNum = parseFloat(payout);
  const monthly = basis === 'PER_MONTH';
  const terms = { rate: rateNum, driver_payout: payout ? payoutNum : null, pricing_basis: basis, trucks_committed: monthly ? trucks : null, trips_per_truck_month: monthly ? tripsPerTruck : null };
  const m = lineMoney(terms);
  const margin = rateNum > 0 && payoutNum >= 0 && !Number.isNaN(payoutNum) ? m.marginPerTrip : null;
  const warnings = pricingChecks(terms).filter((c) => c.level === 'warn');

  /** The stops as the shared checks read them; a round trip left as default checks its reverse. */
  const checkStops = (): RouteBuilderStop[] => {
    const toStop = (st: StopDraft, i: number, n: number, leg: 0 | 1): RouteBuilderStop => ({
      locationId: st.locationId, name: st.name, kind: i === 0 ? 'Pickup' : i === n - 1 ? 'Dropoff' : st.stop_type === 'Pickup' ? 'Pickup' : 'Dropoff', leg,
    });
    const ret = roundTrip && returnSet.length ? returnSet : [];
    return [...going.map((st, i) => toStop(st, i, going.length, 0)), ...ret.map((st, i) => toStop(st, i, ret.length, 1))];
  };
  const wholeNumber = (v: string) => !v || (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 1000);

  const validate = (): Errors => {
    const e: Errors = {};
    if (!customerId) e.customer = 'Choose a customer';
    const routeError = routeChecks(checkStops(), roundTrip && returnSet.length > 0).find((c) => c.level === 'error');
    if (routeError) e.route = routeError.text;
    if (monthly && !wholeNumber(trucks)) e.trucks = 'A whole number from 1 to 1000';
    if (monthly && !wholeNumber(tripsPerTruck)) e.trips = 'A whole number from 1 to 1000';
    if (!(rateNum > 0)) e.rate = 'Enter the rate';
    if (payout && !(payoutNum >= 0)) e.payout = 'Enter a valid amount';
    const from = toIsoDay(validFrom);
    const to = toIsoDay(validTo);
    if (from && to && to < from) e.validity = 'The end date is before the start date';
    return e;
  };

  const handleSave = async () => {
    if (saving) return;
    const e = validate();
    setErrors(e);
    if (e.trucks || e.trips) setTermsOpen(true);
    if (Object.keys(e).length) return;

    const first = going[0];
    const last = going[going.length - 1];
    // A return set by hand is saved only on a round trip; going stops first, one sequence across both.
    const saved = [...going, ...(roundTrip ? returnSet : [])];
    const payload: Record<string, unknown> = {
      customerId,
      origin_location_id: first.locationId,
      destination_location_id: last.locationId,
      origin_name: first.name.trim(),
      destination_name: last.name.trim(),
      vehicle_class: truckClass,
      source_vehicle_label: truckClass,
      line_type: lineType,
      operation_type: billing,
      billing_type: billing,
      pricing_basis: basis,
      rate: rateNum,
      driver_payout: payout ? payoutNum : null,
      currency: src?.currency || 'SAR',
      valid_from: toIsoDay(validFrom),
      valid_to: toIsoDay(validTo),
      trucks_committed: monthly && trucks ? Number(trucks) : null,
      trips_per_truck_month: monthly && tripsPerTruck ? Number(tripsPerTruck) : null,
      stops: saved.map((st, i) => {
        const leg = saved.filter((x) => x.leg_index === st.leg_index);
        const at = leg.indexOf(st);
        return {
          sequence: i + 1,
          leg_index: st.leg_index,
          locationId: st.locationId,
          location_id: st.locationId,
          source_label: st.name.trim(),
          stop_type: at === 0 ? 'Pickup' : at === leg.length - 1 ? 'Dropoff' : st.stop_type,
        };
      }),
    };

    setSaving(true);
    try {
      if (quotation) await operatorService.updateQuotation(quotation.id, { ...payload, is_active: isActive });
      else await operatorService.createQuotationRaw(payload);
      await queryClient.invalidateQueries({ queryKey: ['quotations'] });
      onDone();
    } catch (err) {
      Alert.alert(isNew ? 'Could not create the quotation' : 'Could not save the quotation', getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const openStop = (key: string) => {
    if (!customerId) {
      setErrors((prev) => ({ ...prev, customer: 'Choose a customer first' }));
      return;
    }
    setPicker({ kind: 'stop', key });
  };

  const stopLabel = (st: StopDraft) => {
    const rows = legRows(st.leg_index);
    const i = rows.indexOf(st);
    const word = st.leg_index === 1 ? 'Return' : 'Going';
    return i === 0 ? `${word} · loads at` : i === rows.length - 1 ? `${word} · offloads at` : `${word} · stop ${i + 1}`;
  };
  const pickedStop = picker?.kind === 'stop' ? stops.find((s) => s.key === picker.key) : undefined;

  /** One leg: numbered stops, Load / Offload, drag to reorder, "Add stop here" between any two. */
  const renderLeg = (leg: 0 | 1) => {
    const rows = legRows(leg);
    const accent = leg === 1 ? Colors.info : Colors.charcoal;
    return (
      <DragReorder
        items={rows}
        keyOf={(st) => st.key}
        gap={0}
        onMove={(from, to) => moveStop(leg, from, to)}
        onDragging={setDragging}
        renderRow={(st, i, handle) => {
          const edge = i === 0 || i === rows.length - 1;
          const kind = i === 0 ? 'Pickup' : i === rows.length - 1 ? 'Dropoff' : st.stop_type === 'Pickup' ? 'Pickup' : 'Dropoff';
          return (
            <View>
              <View style={s.stopRow}>
                <View style={[s.num, { backgroundColor: accent }]}><Text style={s.numText}>{i + 1}</Text></View>
                <TouchableOpacity style={[s.stopBox, handle.active && s.stopBoxDrag, errors.route && !st.name.trim() ? { borderColor: Colors.error } : null]} activeOpacity={0.7} onPress={() => openStop(st.key)}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.stopName} numberOfLines={1}>
                      {st.name ? niceName(st.name) : <Text style={{ color: Colors.gray400, fontWeight: '400' }}>Choose a place</Text>}
                    </Text>
                    {/* Load / Offload: fixed at the ends, a choice in the middle. */}
                    <View style={s.kindRow}>
                      {(['Pickup', 'Dropoff'] as const).map((k) => {
                        const on = kind === k;
                        return (
                          <TouchableOpacity
                            key={k}
                            disabled={edge}
                            onPress={() => { tap(); setStop(st.key, { stop_type: k }); }}
                            style={[s.kind, on && (k === 'Pickup' ? s.kindLoad : s.kindOff), edge && !on && { opacity: 0.35 }]}
                            accessibilityState={{ selected: on }}
                            hitSlop={6}
                          >
                            <Text style={[s.kindText, on && s.kindTextOn]}>{k === 'Pickup' ? 'Load' : 'Offload'}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                  {rows.length > 2 ? (
                    <TouchableOpacity onPress={() => removeStop(st.key)} hitSlop={10} accessibilityLabel={`Remove ${stopLabel(st)}`}>
                      <X size={17} color={Colors.gray500} />
                    </TouchableOpacity>
                  ) : <MapPin size={16} color={Colors.gray400} />}
                </TouchableOpacity>
                {/* Hold and drag to move this place along the leg. */}
                <View
                  {...handle.handlers}
                  style={s.grip}
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel={`Move ${stopLabel(st)}`}
                  accessibilityActions={[{ name: 'increment', label: 'Move down' }, { name: 'decrement', label: 'Move up' }]}
                  onAccessibilityAction={(e) => moveStop(leg, i, e.nativeEvent.actionName === 'increment' ? i + 1 : i - 1)}
                >
                  <GripVertical size={20} color={handle.active ? Colors.charcoal : Colors.gray400} />
                </View>
              </View>
              {i < rows.length - 1 && !handle.active ? (
                <TouchableOpacity style={s.addHere} onPress={() => { tap(); insertStop(leg, i + 1); }} hitSlop={4}>
                  <View style={[s.addHereLine, { backgroundColor: accent }]} />
                  <Plus size={12} color={Colors.gray500} strokeWidth={2.4} />
                  <Text style={s.addHereText}>Add stop here</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        }}
      />
    );
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={formStyles.scroll} keyboardShouldPersistTaps="handled" scrollEnabled={!dragging}>
        <Section title="Customer" Icon={Building2}>
          <Field
            label="Customer"
            required
            value={niceName(customerName)}
            placeholder="Choose a customer"
            error={errors.customer}
            hint={isNew ? undefined : 'A quotation stays with its customer.'}
            onPressBox={isNew ? () => setPicker({ kind: 'customer' }) : undefined}
            editable={false}
            right={isNew ? <ChevronDown size={16} color={Colors.gray400} /> : undefined}
          />
        </Section>

        <Section title="Route" Icon={Route} note="The stops in the order the truck drives; each one loads or offloads.">
          <Text style={s.legTitle}>Going</Text>
          {renderLeg(0)}
          {roundTrip ? (
            <View style={s.returnBox}>
              <View style={s.returnHead}>
                <Text style={[s.legTitle, { color: Colors.info }]}>Return</Text>
                {returnSet.length ? (
                  <TouchableOpacity style={s.resetBtn} onPress={() => { tap(); setLeg(1, []); }} hitSlop={6}>
                    <RotateCcw size={12} color={Colors.gray500} />
                    <Text style={s.resetText}>Same as going, backwards</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              {returnSet.length ? renderLeg(1) : (
                <>
                  <Text style={s.returnDefault}>
                    {going[going.length - 1]?.name ? niceName(going[going.length - 1].name) : 'The end'} → {going[0]?.name ? niceName(going[0].name) : 'the start'}
                    <Text style={s.returnHint}>  · the way out backwards, no stops between</Text>
                  </Text>
                  <TouchableOpacity style={s.addStop} activeOpacity={0.75} onPress={() => { tap(); setReturnByHand(); }}>
                    <Route size={15} color={Colors.charcoal} strokeWidth={2.4} />
                    <Text style={s.addStopText}>Set the return stop by stop</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          ) : null}
          {errors.route ? <Text style={s.error}>{errors.route}</Text> : null}
        </Section>

        <Section title="Truck and trip type" Icon={Truck}>
          <View>
            <Text style={s.label}>Truck class</Text>
            <View style={s.chips}>
              {truckOptions.map((c) => {
                const on = c === truckClass;
                return (
                  <TouchableOpacity key={c} style={[s.chip, on && s.chipOn]} activeOpacity={0.8} onPress={() => { if (!on) tap(); setTruckClass(c); }}>
                    <Text style={[s.chipText, on && s.chipTextOn]}>{c}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          <Field
            label="Trip type"
            value={lineLabel(lineType)}
            onPressBox={() => setPicker({ kind: 'line' })}
            editable={false}
            right={<ChevronDown size={16} color={Colors.gray400} />}
          />
          <View>
            <Text style={s.label}>Billing</Text>
            <Segmented<Billing>
              style={s.segment}
              options={[{ value: 'EXTRA', label: 'Extra trip' }, { value: 'MONTHLY', label: 'Monthly contract' }]}
              value={billing}
              onChange={changeBilling}
            />
          </View>
        </Section>

        <Section title="Price" Icon={Wallet}>
          <View>
            <Text style={s.label}>Rate is</Text>
            <Segmented<Basis>
              style={s.segment}
              options={[{ value: 'PER_TRIP', label: 'Per trip' }, { value: 'PER_MONTH', label: 'Per month' }]}
              value={basis}
              onChange={setBasis}
            />
          </View>
          <View style={formStyles.row}>
            <View style={{ flex: 1 }}>
              <Field
                label={basis === 'PER_MONTH' ? 'Monthly rate' : 'Rate'}
                required
                prefix="SAR"
                value={rate}
                onChangeText={(v) => { setRate(money(v)); clear('rate'); }}
                keyboardType="decimal-pad"
                placeholder="0"
                error={errors.rate}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Field
                label="Driver payout"
                prefix="SAR"
                value={payout}
                onChangeText={(v) => { setPayout(money(v)); clear('payout'); }}
                keyboardType="decimal-pad"
                placeholder="0"
                error={errors.payout}
              />
            </View>
          </View>
          {/* Monthly result in one line, right under the rate (Mercon, 19 Dec: "no separate big section"). */}
          {monthly && rateNum > 0 ? (
            <View style={s.resultLine}>
              <Text style={s.resultText}>
                <Text style={s.resultStrong}>SAR {fmt(m.perTrip)}</Text> a trip · <Text style={s.resultStrong}>SAR {fmt(m.monthTotal ?? 0)}</Text> a month{m.trucks > 1 ? ` (${m.trucks} trucks)` : ''}
              </Text>
              {margin != null ? (
                <Text style={[s.resultSub, margin < 0 && { color: Colors.error }]}>Left after driver: SAR {fmt(margin)} a trip{m.marginMonth != null ? ` · SAR ${fmt(m.marginMonth)} a month` : ''}</Text>
              ) : null}
            </View>
          ) : null}
          {/* Trucks and trips a month: folded under an arrow, open only when needed. */}
          {monthly ? (
            <View>
              <TouchableOpacity
                style={s.termsToggle}
                activeOpacity={0.7}
                onPress={() => { tap(); setTermsOpen((o) => !o); }}
                accessibilityRole="button"
                accessibilityState={{ expanded: termsOpen }}
              >
                <Text style={s.termsToggleText}>
                  Trucks and trips a month <Text style={s.termsToggleSub}>· {m.trucks} truck{m.trucks > 1 ? 's' : ''}, {m.tripsPerTruck} trips each</Text>
                </Text>
                <ChevronDown size={18} color={Colors.gray500} style={termsOpen ? { transform: [{ rotate: '180deg' }] } : undefined} />
              </TouchableOpacity>
              {termsOpen ? (
                <View style={s.monthlyBox}>
              <View style={formStyles.row}>
                <View style={{ flex: 1 }}>
                  <Field
                    label="Trucks"
                    value={trucks}
                    onChangeText={(v) => { setTrucks(v.replace(/[^0-9]/g, '')); clear('trucks'); }}
                    keyboardType="number-pad"
                    placeholder="1"
                    hint="The rate is per truck"
                    error={errors.trucks}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Field
                    label="Trips a month"
                    value={tripsPerTruck}
                    onChangeText={(v) => { setTripsPerTruck(v.replace(/[^0-9]/g, '')); clear('trips'); }}
                    keyboardType="number-pad"
                    placeholder="30"
                    hint="Per truck"
                    error={errors.trips}
                  />
                </View>
              </View>
              <View style={s.chips}>
                {TRIP_FREQUENCY_PRESETS.map((p) => {
                  const on = Number(tripsPerTruck || 30) === p.trips;
                  return (
                    <TouchableOpacity key={p.trips} style={[s.chipSm, on && s.chipOn]} activeOpacity={0.8} onPress={() => { tap(); setTripsPerTruck(String(p.trips)); clear('trips'); }}>
                      <Text style={[s.chipSmText, on && s.chipTextOn]}>{p.label} · {p.trips}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
              ) : null}
            </View>
          ) : null}
          {!monthly && rateNum > 0 ? (
            <View style={s.summary}>
              {margin != null ? <SummaryRow label="Left after driver payout" value={`SAR ${fmt(margin)}`} strong tone={margin < 0 ? Colors.error : undefined} /> : null}
              {margin == null ? <SummaryRow label="Customer pays per trip" value={`SAR ${fmt(rateNum)}`} strong /> : null}
            </View>
          ) : null}
          {warnings.map((w) => <Text key={w.text} style={s.warn}>{w.text}</Text>)}
        </Section>

        <Section title="Validity" Icon={CalendarRange} note="Leave empty for a quotation with no end date.">
          <View style={formStyles.row}>
            <View style={{ flex: 1 }}>
              <Field label="Valid from" value={validFrom} placeholder="Any date" onPressBox={() => setDatePicker('from')} editable={false} />
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Valid to" value={validTo} placeholder="Ongoing" onPressBox={() => setDatePicker('to')} editable={false} error={errors.validity} />
            </View>
          </View>
          {!isNew ? (
            <SwitchRow
              title="Active"
              description="Only active quotations are offered when creating a trip."
              value={isActive}
              onChange={setIsActive}
            />
          ) : null}
        </Section>
        {quotation ? (
          <DeleteRecord
            label="Delete quotation"
            name={quotation.name || 'this quotation'}
            consequence="New trips can no longer use this rate. A quotation that trips already use can't be deleted — switch it off (Active) instead."
            run={() => api.delete(`/quotations/${quotation.id}`)}
            backTo="/quotations"
          />
        ) : null}
      </ScrollView>

      <SaveBar label={isNew ? 'Create quotation' : 'Save changes'} onPress={handleSave} saving={saving} />

      <PickerSheet
        visible={picker?.kind === 'customer'}
        title="Customer"
        options={customers.map((c) => ({ value: c.id, label: niceName(c.name) }))}
        value={customerId}
        onSelect={(value) => {
          if (value !== customerId) {
            // Places belong to a customer: a different customer means choosing the route again.
            setLocations([]);
            setStops((list) => list.map((st) => ({ ...st, locationId: null, name: '' })));
          }
          setCustomerId(value);
          clear('customer');
        }}
        onClose={() => setPicker(null)}
        searchPlaceholder="Search customers"
        emptyText="No customers found"
      />
      <PickerSheet
        visible={picker?.kind === 'stop'}
        title={pickedStop ? stopLabel(pickedStop) : 'Place'}
        options={locations.map((l) => ({ value: l.id, label: niceName(l.name), sub: [l.city, l.address].filter(Boolean).join(' · ') || undefined }))}
        value={pickedStop?.locationId}
        onSelect={(value, option) => { if (picker?.kind === 'stop') setStop(picker.key, { locationId: value, name: option.label }); }}
        onCreate={(text) => { if (picker?.kind === 'stop') setStop(picker.key, { locationId: null, name: text }); }}
        createLabel="Use"
        onClose={() => setPicker(null)}
        searchPlaceholder="Search or type a new place"
        emptyText="No saved places for this customer — type a name to add one"
      />
      <PickerSheet
        visible={picker?.kind === 'line'}
        title="Trip type"
        options={lineOptions.map((l) => ({ value: l, label: lineLabel(l) }))}
        value={lineType}
        onSelect={(value) => setLineType(value)}
        onClose={() => setPicker(null)}
      />
      <DatePickerModal
        visible={datePicker !== null}
        onClose={() => setDatePicker(null)}
        title={datePicker === 'from' ? 'Valid from' : 'Valid until'}
        selectedDate={(datePicker === 'from' ? validFrom : validTo) || toDDMMYYYY(new Date().toISOString())}
        onSelectDate={(d) => {
          if (datePicker === 'from') setValidFrom(d); else setValidTo(d);
          clear('validity');
          setDatePicker(null);
        }}
      />
    </KeyboardAvoidingView>
  );
}

/** "SINGLE_TRIP" and "Single Trip" both read "Single trip". */
const lineLabel = (v: string) => {
  const token = normalizeLineTypeToken(v);
  return (LINE_TYPES as readonly string[]).includes(token) ? lineTypeLabel(token) : v;
};

const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

function SummaryRow({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <View style={s.summaryRow}>
      <Text style={s.summaryLabel}>{label}</Text>
      <Text style={[s.summaryValue, strong && { fontWeight: '800' }, tone ? { color: tone } : null]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '600', color: Colors.gray700, marginBottom: 6 },
  error: { fontSize: 12, color: Colors.error, marginTop: -4 },
  stops: { gap: 8 },
  stopRow: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  num: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  numText: { fontSize: 11, fontWeight: '800', color: Colors.white },
  kindRow: { flexDirection: 'row', gap: 6, marginTop: 6 },
  kind: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, borderWidth: 1, borderColor: Colors.gray200, backgroundColor: Colors.white },
  kindLoad: { backgroundColor: Colors.success, borderColor: Colors.success },
  kindOff: { backgroundColor: Colors.charcoal, borderColor: Colors.charcoal },
  kindText: { fontSize: 11, fontWeight: '700', color: Colors.gray500 },
  kindTextOn: { color: Colors.white },
  addHere: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 11, paddingVertical: 4 },
  addHereLine: { width: 2, height: 18, borderRadius: 1, opacity: 0.3, marginRight: 8 },
  addHereText: { fontSize: 12, fontWeight: '600', color: Colors.gray500 },
  legTitle: { fontSize: 12, fontWeight: '800', color: Colors.charcoal, textTransform: 'uppercase', letterSpacing: 0.5 },
  returnBox: { gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: Colors.gray200, borderStyle: 'dashed' },
  returnHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  resetBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  resetText: { fontSize: 12, fontWeight: '600', color: Colors.gray500 },
  returnDefault: { fontSize: 14, fontWeight: '600', color: Colors.charcoal },
  returnHint: { fontSize: 12, fontWeight: '400', color: Colors.gray500 },
  resultLine: { gap: 2, marginTop: -2 },
  resultText: { fontSize: 13, color: Colors.gray600 },
  resultStrong: { fontWeight: '800', color: Colors.charcoal },
  resultSub: { fontSize: 12, color: Colors.gray500 },
  termsToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: Colors.gray200, backgroundColor: Colors.white },
  termsToggleText: { flex: 1, fontSize: 13, fontWeight: '700', color: Colors.charcoal },
  termsToggleSub: { fontWeight: '500', color: Colors.gray500 },
  monthlyBox: { gap: 8, padding: 12, marginTop: 8, borderRadius: 12, backgroundColor: Colors.gray50, borderWidth: 1, borderColor: Colors.gray200 },
  chipSm: { paddingHorizontal: 10, height: 30, borderRadius: 999, borderWidth: 1, borderColor: Colors.gray200, backgroundColor: Colors.white, justifyContent: 'center' },
  chipSmText: { fontSize: 12, fontWeight: '600', color: Colors.gray700 },
  warn: { fontSize: 12, color: Colors.warning, fontWeight: '600' },
  stopBox: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, borderRadius: 12, borderWidth: 1,
    borderColor: Colors.gray200, backgroundColor: Colors.white, paddingHorizontal: 12, paddingVertical: 8,
  },
  stopCap: { fontSize: 11, fontWeight: '600', color: Colors.gray500 },
  stopName: { fontSize: 15, fontWeight: '600', color: Colors.charcoal, marginTop: 1 },
  grip: { width: 32, alignItems: 'center', justifyContent: 'center' },
  stopBoxDrag: { borderColor: Colors.charcoal },
  addStop: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 42, borderRadius: 12,
    borderWidth: 1, borderColor: Colors.gray200, borderStyle: 'dashed', backgroundColor: Colors.gray50,
  },
  addStopText: { fontSize: 13, fontWeight: '600', color: Colors.charcoal },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, height: 38, borderRadius: 999, borderWidth: 1, borderColor: Colors.gray200, backgroundColor: Colors.white, justifyContent: 'center' },
  chipOn: { backgroundColor: Colors.charcoal, borderColor: Colors.charcoal },
  chipText: { fontSize: 13, fontWeight: '600', color: Colors.gray700 },
  chipTextOn: { color: Colors.white },
  segment: { backgroundColor: Colors.gray100 },
  summary: { backgroundColor: Colors.gray50, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 4 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8 },
  summaryLabel: { fontSize: 13, color: Colors.gray500 },
  summaryValue: { fontSize: 14, fontWeight: '600', color: Colors.charcoal },
});
