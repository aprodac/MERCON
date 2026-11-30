/**
 * Route: /order-new — New job order (module `job-orders`), the phone version of the web's
 * Orders → New order. One customer, then services added as Transport (trips on a quotation's route
 * or between two of the customer's places), Equipment or Manpower (machines / crews by the hour,
 * day or job). Save as a draft, or confirm: the server then creates the trips and work, which are
 * given drivers on the order's page (OrderAssignSheet).
 *
 * Not here yet (still on the web): catalogue types with their custom fields, picking drivers per
 * trip while creating, multi-stop routes.
 *
 * The + button opens this for orders-first companies (lib/experience.ts).
 */
import React, { useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform, Alert, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, ClipboardList, Plus } from 'lucide-react-native';
import { dateInZone, zonedWallTimeToUtcIso } from '@mercon/shared-types';
import { Colors, Spacing } from '@mercon/mobile-shared/theme/tokens';
import { FormHeader } from '../../costs/formUi';
import {
  CompanyAvatar, ErrorText, FieldButton, Label, PickerSheet, Section, Segmented, SkeletonRows, TextField, ValueTile,
  fmtDay, fmtSar, tap, type PickerOption,
} from '../../trips/create/components/ui';
import { WhenSheet, type WhenValue } from '../../trips/create/components/WhenSheet';
import { getQuotationRoute, operatorService } from '../../../lib/operator';
import { ordersApi, type NewOrderLine, type OrderService } from '../ordersApi';
import { SERVICE_LOOK } from '../orderBits';

type Fulfil = 'OwnFleet' | 'ThirdParty';
type Unit = 'Hour' | 'Day' | 'Job';

interface LineDraft {
  key: string;
  service: OrderService;
  // Transport
  routeMode: 'quotation' | 'places';
  quotationId: string | null;
  fromId: string | null;
  toId: string | null;
  driverPay: string;
  interval: string;
  // Equipment / manpower
  resource: string;
  rateUnit: Unit;
  units: string;
  site: string;
  // All
  quantity: string;
  start: WhenValue;
  price: string;
  fulfilment: Fulfil;
  providerId: string | null;
  cost: string;
}

type Picker =
  | { kind: 'customer' }
  | { kind: 'quotation' | 'from' | 'to' | 'provider' | 'resource'; key: string };
type When = { kind: 'needed' } | { kind: 'start'; key: string };

const MAX_TRIPS = 50;
const MAX_HEADCOUNT = 500;
const SERVICE_NAME: Record<OrderService, string> = { Transport: 'Transport', Equipment: 'Equipment', Manpower: 'Manpower' };
const UNIT_WORD: Record<Unit, string> = { Hour: 'hour', Day: 'day', Job: 'job' };

let seq = 0;
const newLine = (service: OrderService, start: WhenValue): LineDraft => ({
  key: `l${++seq}`, service, routeMode: 'quotation', quotationId: null, fromId: null, toId: null, driverPay: '', interval: '24',
  resource: '', rateUnit: service === 'Manpower' ? 'Day' : 'Hour', units: '', site: '',
  quantity: '1', start, price: '', fulfilment: 'OwnFleet', providerId: null, cost: '',
});

const num = (s: string) => { const n = Number(String(s).replace(/,/g, '')); return Number.isFinite(n) ? n : NaN; };
const optNum = (s: string) => (s.trim() === '' ? null : num(s));
const whenText = (w: WhenValue) => (w.date && w.time ? `${fmtDay(w.date)} · ${w.time}` : '');

/** What's missing on a service, in the server's words (createJobOrderBody). */
function lineProblem(l: LineDraft): string | null {
  const q = num(l.quantity);
  if (!Number.isInteger(q) || q < 1) return l.service === 'Transport' ? 'How many trips?' : l.service === 'Equipment' ? 'How many machines?' : 'How many workers?';
  if (l.service !== 'Manpower' && q > MAX_TRIPS) return `At most ${MAX_TRIPS} ${l.service === 'Transport' ? 'trips' : 'machines'} per service`;
  if (q > MAX_HEADCOUNT) return `At most ${MAX_HEADCOUNT} workers per service`;
  if (l.service === 'Transport') {
    if (l.routeMode === 'quotation' && !l.quotationId) return 'Pick a quotation, or choose From and To places';
    if (l.routeMode === 'places' && (!l.fromId || !l.toId)) return 'Pick where it goes from and to';
  } else {
    if (!l.resource.trim()) return l.service === 'Equipment' ? 'Say which equipment' : 'Say which workers';
    if (l.rateUnit !== 'Job' && !(num(l.units) > 0)) return `How many ${l.rateUnit === 'Hour' ? 'hours' : 'days'}?`;
  }
  if (!l.start.date || !l.start.time) return 'When does it start?';
  for (const [v, what] of [[l.price, 'price'], [l.cost, 'partner cost'], [l.driverPay, 'driver pay']] as const) {
    if (v.trim() && !(num(v) >= 0)) return `Check the ${what}`;
  }
  if (l.fulfilment === 'ThirdParty' && !l.providerId) return 'Pick the partner';
  return null;
}

/** Planned price and cost, the server's way (engine.plannedMoney). */
function lineMoney(l: LineDraft): { price: number; cost: number } {
  const q = Math.max(0, num(l.quantity) || 0);
  const price = num(l.price) || 0;
  if (l.service === 'Transport') {
    return { price: price * q, cost: (l.fulfilment === 'OwnFleet' ? num(l.driverPay) || 0 : num(l.cost) || 0) * q };
  }
  const units = (l.rateUnit === 'Job' ? 1 : num(l.units) || 0) * q;
  return { price: price * units, cost: (num(l.cost) || 0) * units };
}

export default function CreateOrderScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ customerId?: string }>();
  const scrollRef = useRef<ScrollView>(null);

  const tzQ = useQuery({ queryKey: ['settings', 'timezone'], queryFn: () => operatorService.deploymentTimezone(), staleTime: Infinity });
  const tz = tzQ.data ?? 'Asia/Riyadh';
  const [openedAt] = useState(() => Date.now());
  const today = dateInZone(openedAt, tz);

  const [customerId, setCustomerId] = useState<string | null>(params.customerId ?? null);
  const [requestedBy, setRequestedBy] = useState('');
  const [reference, setReference] = useState('');
  const [neededBy, setNeededBy] = useState<WhenValue>({ date: '', time: '' });
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [when, setWhen] = useState<When | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState<'draft' | 'confirm' | null>(null);

  const customersQ = useQuery({ queryKey: ['customers', 'lookup'], queryFn: () => operatorService.customersLookup(), staleTime: 5 * 60_000 });
  const quotationsQ = useQuery({ queryKey: ['quotations', 'customer', customerId], queryFn: () => operatorService.getQuotationsForCustomer(customerId!), enabled: !!customerId });
  const locationsQ = useQuery({ queryKey: ['locations', 'customer', customerId], queryFn: () => operatorService.locations(customerId!), enabled: !!customerId });
  const needPartners = lines.some((l) => l.fulfilment === 'ThirdParty');
  const providersQ = useQuery({ queryKey: ['third-party', 'providers'], queryFn: () => operatorService.thirdPartyProviders(), enabled: needPartners, staleTime: 5 * 60_000 });
  const suggestQ = useQuery({ queryKey: ['job-orders', 'suggestions', customerId], queryFn: () => ordersApi.suggestions(customerId ?? undefined), staleTime: 5 * 60_000 });

  const customer = customersQ.data?.find((c) => c.id === customerId) ?? null;
  const quotationById = useMemo(() => new Map((quotationsQ.data ?? []).map((q) => [q.id, q])), [quotationsQ.data]);
  const locationById = useMemo(() => new Map((locationsQ.data ?? []).map((l) => [l.id, l])), [locationsQ.data]);
  const providerById = useMemo(() => new Map((providersQ.data ?? []).map((p) => [p.id, p])), [providersQ.data]);

  const update = (key: string, patch: Partial<LineDraft>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const lineOf = (key: string) => lines.find((l) => l.key === key);

  const addLine = (service: OrderService) => {
    tap();
    // A new service starts when the one before it does.
    const prev = lines[lines.length - 1];
    setLines((ls) => [...ls, newLine(service, prev ? prev.start : { date: today, time: '' })]);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
  };

  const pickCustomer = (id: string) => {
    if (id === customerId) return;
    setCustomerId(id);
    // Quotations and places belong to the customer.
    setLines((ls) => ls.map((l) => ({ ...l, quotationId: null, fromId: null, toId: null })));
  };

  const pickQuotation = (key: string, id: string) => {
    const q = quotationById.get(id);
    const l = lineOf(key);
    if (!q || !l) return;
    update(key, {
      quotationId: id,
      price: l.price.trim() ? l.price : q.rate ? String(q.rate) : '',
      driverPay: l.driverPay.trim() ? l.driverPay : q.driver_payout != null ? String(q.driver_payout) : '',
    });
  };

  const problems = useMemo(() => new Map(lines.map((l) => [l.key, lineProblem(l)])), [lines]);
  const formProblem = !customerId ? 'Pick the customer' : !lines.length ? 'Add at least one service' : [...problems.values()].find(Boolean) ?? null;
  const totals = lines.reduce((t, l) => { const m = lineMoney(l); return { price: t.price + m.price, cost: t.cost + m.cost }; }, { price: 0, cost: 0 });
  const margin = totals.price - totals.cost;

  const submit = async (confirm: boolean) => {
    setShowErrors(true);
    if (formProblem) {
      Alert.alert('Not ready yet', formProblem);
      return;
    }
    const body = {
      customer_id: customerId!,
      requested_by: requestedBy.trim() || null,
      customer_reference: reference.trim() || null,
      needed_by: neededBy.date && neededBy.time ? zonedWallTimeToUtcIso(neededBy.date, neededBy.time, tz) : null,
      notes: notes.trim() || null,
      confirm,
      lines: lines.map((l): NewOrderLine => {
        const common = {
          service: l.service,
          quantity: num(l.quantity),
          unit_price: optNum(l.price),
          fulfilment: l.fulfilment,
          provider_id: l.fulfilment === 'ThirdParty' ? l.providerId : null,
          unit_cost: l.fulfilment === 'ThirdParty' || l.service !== 'Transport' ? optNum(l.cost) : null,
          planned_start: zonedWallTimeToUtcIso(l.start.date, l.start.time, tz),
        };
        if (l.service === 'Transport') {
          return {
            ...common,
            quotation_id: l.routeMode === 'quotation' ? l.quotationId : null,
            origin_location_id: l.routeMode === 'places' ? l.fromId : null,
            destination_location_id: l.routeMode === 'places' ? l.toId : null,
            driver_payout: l.fulfilment === 'OwnFleet' ? optNum(l.driverPay) : null,
            interval_hours: num(l.quantity) > 1 ? Math.max(0, Math.round(num(l.interval) || 0)) : 0,
          };
        }
        return {
          ...common,
          resource_type: l.resource.trim(),
          rate_unit: l.rateUnit,
          planned_units: l.rateUnit === 'Job' ? null : num(l.units),
          site_name: l.site.trim() || null,
        };
      }),
    };
    setSaving(confirm ? 'confirm' : 'draft');
    try {
      const r = await ordersApi.create(body);
      qc.invalidateQueries({ queryKey: ['job-orders'] });
      router.replace({ pathname: '/order-details', params: { id: r.order.ref_id } } as any);
      if (confirm && r.failed.length) {
        Alert.alert(
          `${r.order.ref_id} confirmed — ${r.failed.length} not created`,
          r.failed.slice(0, 5).map((f) => `Service ${f.line_no}, trip ${f.trip_number}: ${f.message}`).join('\n') + '\n\nCreate them from the order’s page (“Create the missing”).',
        );
      }
    } catch (e: any) {
      Alert.alert('Couldn’t save the order', e?.message ?? 'Try again.');
    } finally {
      setSaving(null);
    }
  };

  // ── Picker sheet options ──
  const pickerProps = (): { title: string; options: PickerOption[]; value?: string | null; onSelect: (v: string) => void; onCreate?: (t: string) => void; emptyText?: string } | null => {
    if (!picker) return null;
    if (picker.kind === 'customer') {
      return {
        title: 'Customer', value: customerId, onSelect: pickCustomer,
        options: (customersQ.data ?? []).map((c) => ({ value: c.id, label: c.name, leading: <CompanyAvatar name={c.name} url={c.logo_url} /> })),
      };
    }
    const l = lineOf(picker.key);
    if (!l) return null;
    if (picker.kind === 'quotation') {
      return {
        title: 'Quotation', value: l.quotationId, onSelect: (v) => pickQuotation(l.key, v),
        emptyText: quotationsQ.isLoading ? 'Loading…' : 'This customer has no active quotations — choose places instead',
        options: (quotationsQ.data ?? []).map((q) => {
          const r = getQuotationRoute(q);
          return { value: q.id, label: q.name, sub: [r.origin, r.dest].filter(Boolean).join(' → ') || undefined, badge: q.rate ? { label: `SAR ${fmtSar(q.rate)}` } : undefined };
        }),
      };
    }
    if (picker.kind === 'from' || picker.kind === 'to') {
      return {
        title: picker.kind === 'from' ? 'From' : 'To', value: picker.kind === 'from' ? l.fromId : l.toId,
        onSelect: (v) => update(l.key, picker.kind === 'from' ? { fromId: v } : { toId: v }),
        emptyText: locationsQ.isLoading ? 'Loading…' : 'No places saved for this customer yet (add them on the customer’s page)',
        options: (locationsQ.data ?? []).map((p) => ({ value: p.id, label: p.name, sub: p.city || p.address || undefined })),
      };
    }
    if (picker.kind === 'provider') {
      return {
        title: 'Partner', value: l.providerId, onSelect: (v) => update(l.key, { providerId: v }),
        emptyText: providersQ.isLoading ? 'Loading…' : 'No partners yet (3rd party fleet)',
        options: (providersQ.data ?? []).map((p) => ({ value: p.id, label: p.name, sub: p.contact_person || undefined })),
      };
    }
    const known = (l.service === 'Equipment' ? suggestQ.data?.equipment : suggestQ.data?.manpower) ?? [];
    return {
      title: l.service === 'Equipment' ? 'Which equipment' : 'Which workers', value: l.resource,
      onSelect: (v) => update(l.key, { resource: v }), onCreate: (t) => update(l.key, { resource: t.trim() }),
      emptyText: 'Type what it is, then “Use”',
      options: known.map((k) => ({ value: k, label: k })),
    };
  };
  const pp = pickerProps();

  const whenValue: WhenValue = when?.kind === 'needed' ? { date: neededBy.date || today, time: neededBy.time } : when ? lineOf(when.key)?.start ?? { date: today, time: '' } : { date: today, time: '' };

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <FormHeader title="New job order" sub={customer?.name ?? 'Transport, equipment and manpower in one order'} onBack={() => router.back()} />
      {customersQ.isLoading ? (
        <View style={[s.body, s.scroll]}><SkeletonRows rows={3} height={96} /></View>
      ) : (
        <KeyboardAvoidingView style={s.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView ref={scrollRef} contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
            {customersQ.isError ? <ErrorText>Couldn’t load customers. Go back and try again.</ErrorText> : null}

            <Section icon={Building2} tone="coral" title="Customer">
              <View style={s.stack}>
              <FieldButton
                icon={customer ? <CompanyAvatar name={customer.name} url={customer.logo_url} size={24} /> : undefined}
                value={customer?.name} placeholder="Pick the customer" onPress={() => setPicker({ kind: 'customer' })}
                error={showErrors && !customerId}
              />
              <View style={s.row}>
                <View style={s.half}><Label>Requested by</Label><TextField value={requestedBy} onChangeText={setRequestedBy} placeholder="Name" /></View>
                <View style={s.half}><Label>Their reference</Label><TextField value={reference} onChangeText={setReference} placeholder="PO / ref" /></View>
              </View>
              {!requestedBy && suggestQ.data?.requested_by.length ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.quick}>
                  {suggestQ.data.requested_by.slice(0, 8).map((n) => (
                    <TouchableOpacity key={n} style={s.quickChip} onPress={() => setRequestedBy(n)}><Text style={s.quickText}>{n}</Text></TouchableOpacity>
                  ))}
                </ScrollView>
              ) : null}
              <View style={s.row}>
                <ValueTile style={s.half} caption="Needed by (optional)" value={whenText(neededBy)} placeholder="Any time" onPress={() => setWhen({ kind: 'needed' })} />
                <View style={s.half}><Label>Notes</Label><TextField value={notes} onChangeText={setNotes} placeholder="Optional" /></View>
              </View>
              </View>
            </Section>

            {lines.map((l, i) => {
              const look = SERVICE_LOOK[l.service];
              const err = showErrors ? problems.get(l.key) : null;
              const q = l.quotationId ? quotationById.get(l.quotationId) : undefined;
              const route = q ? getQuotationRoute(q) : null;
              const per = l.service === 'Transport' ? 'trip' : UNIT_WORD[l.rateUnit];
              const m = lineMoney(l);
              return (
                <Section key={l.key} icon={look.Icon} tone={l.service === 'Transport' ? 'coral' : l.service === 'Equipment' ? 'blue' : 'green'}
                  title={`${i + 1} · ${SERVICE_NAME[l.service]}`} highlight={err ? 'warning' : undefined}
                  action={{ label: 'Remove', onPress: () => setLines((ls) => ls.filter((x) => x.key !== l.key)) }}>
                  <View style={s.stack}>
                  {l.service === 'Transport' ? (
                    <>
                      <Segmented value={l.routeMode} onChange={(v) => update(l.key, { routeMode: v })} options={[{ value: 'quotation', label: 'From a quotation' }, { value: 'places', label: 'Pick places' }]} />
                      {l.routeMode === 'quotation' ? (
                        <FieldButton value={q ? `${q.name}${route?.origin ? ` · ${route.origin} → ${route.dest}` : ''}` : null}
                          placeholder={customerId ? 'Pick a quotation' : 'Pick the customer first'}
                          onPress={() => customerId ? setPicker({ kind: 'quotation', key: l.key }) : setPicker({ kind: 'customer' })} />
                      ) : (
                        <View style={s.row}>
                          <FieldButton style={s.half} value={l.fromId ? locationById.get(l.fromId)?.name : null} placeholder="From"
                            onPress={() => customerId ? setPicker({ kind: 'from', key: l.key }) : setPicker({ kind: 'customer' })} />
                          <FieldButton style={s.half} value={l.toId ? locationById.get(l.toId)?.name : null} placeholder="To"
                            onPress={() => customerId ? setPicker({ kind: 'to', key: l.key }) : setPicker({ kind: 'customer' })} />
                        </View>
                      )}
                    </>
                  ) : (
                    <>
                      <FieldButton value={l.resource || null} placeholder={l.service === 'Equipment' ? 'Which equipment (crane 50 t, forklift…)' : 'Which workers (labourers, riggers…)'}
                        onPress={() => setPicker({ kind: 'resource', key: l.key })} />
                      <Segmented value={l.rateUnit} onChange={(v) => update(l.key, { rateUnit: v })} options={[{ value: 'Hour', label: 'By the hour' }, { value: 'Day', label: 'By the day' }, { value: 'Job', label: 'Whole job' }]} />
                    </>
                  )}

                  <View style={s.row}>
                    <View style={s.half}>
                      <Label>{l.service === 'Transport' ? 'Trips' : l.service === 'Equipment' ? 'Machines' : 'Workers'}</Label>
                      <TextField value={l.quantity} onChangeText={(v) => update(l.key, { quantity: v.replace(/[^0-9]/g, '') })} keyboardType="number-pad" />
                    </View>
                    {l.service === 'Transport' ? (
                      num(l.quantity) > 1 ? (
                        <View style={s.half}><Label>Hours between trips</Label><TextField value={l.interval} onChangeText={(v) => update(l.key, { interval: v.replace(/[^0-9]/g, '') })} keyboardType="number-pad" /></View>
                      ) : <View style={s.half} />
                    ) : l.rateUnit !== 'Job' ? (
                      <View style={s.half}><Label>{l.rateUnit === 'Hour' ? 'Hours each' : 'Days each'}</Label><TextField value={l.units} onChangeText={(v) => update(l.key, { units: v.replace(/[^0-9.]/g, '') })} keyboardType="decimal-pad" /></View>
                    ) : <View style={s.half} />}
                  </View>

                  <ValueTile caption={l.service === 'Transport' ? (num(l.quantity) > 1 ? 'First pickup' : 'Pickup') : 'Starts'} value={whenText(l.start)} placeholder="Pick a time"
                    onPress={() => setWhen({ kind: 'start', key: l.key })} error={showErrors && !l.start.time} />
                  {l.service !== 'Transport' ? <TextField value={l.site} onChangeText={(v) => update(l.key, { site: v })} placeholder="Site (optional)" /> : null}

                  <Segmented value={l.fulfilment} onChange={(v) => update(l.key, { fulfilment: v })} options={[{ value: 'OwnFleet', label: l.service === 'Manpower' ? 'Our crew' : 'Our fleet' }, { value: 'ThirdParty', label: 'A partner' }]} />
                  {l.fulfilment === 'ThirdParty' ? (
                    <FieldButton value={l.providerId ? providerById.get(l.providerId)?.name : null} placeholder="Pick the partner" onPress={() => setPicker({ kind: 'provider', key: l.key })} error={showErrors && !l.providerId} />
                  ) : null}

                  <View style={s.row}>
                    <View style={s.half}><Label>{`Price per ${per}`}</Label><TextField value={l.price} onChangeText={(v) => update(l.key, { price: v })} keyboardType="decimal-pad" prefix="SAR" /></View>
                    {l.service === 'Transport' && l.fulfilment === 'OwnFleet' ? (
                      <View style={s.half}><Label>Driver pay per trip</Label><TextField value={l.driverPay} onChangeText={(v) => update(l.key, { driverPay: v })} keyboardType="decimal-pad" prefix="SAR" /></View>
                    ) : (
                      <View style={s.half}><Label>{l.fulfilment === 'ThirdParty' ? `Partner cost per ${per}` : `Our cost per ${per}`}</Label><TextField value={l.cost} onChangeText={(v) => update(l.key, { cost: v })} keyboardType="decimal-pad" prefix="SAR" /></View>
                    )}
                  </View>
                  {m.price > 0 ? <Text style={s.lineMoney}>SAR {fmtSar(m.price)} · cost SAR {fmtSar(m.cost)}</Text> : null}
                  {err ? <ErrorText>{err}</ErrorText> : null}
                  </View>
                </Section>
              );
            })}

            <View style={s.addCard}>
              <View style={s.addHead}>
                <ClipboardList size={16} color={Colors.gray500} />
                <Text style={s.addTitle}>{lines.length ? 'Add another service' : 'Add the services'}</Text>
              </View>
              <View style={s.row}>
                {(['Transport', 'Equipment', 'Manpower'] as OrderService[]).map((sv) => {
                  const L = SERVICE_LOOK[sv];
                  return (
                    <TouchableOpacity key={sv} style={[s.addBtn, { backgroundColor: L.bg }]} onPress={() => addLine(sv)} accessibilityRole="button" accessibilityLabel={`Add ${sv}`}>
                      <Plus size={14} color={L.fg} strokeWidth={2.6} />
                      <Text style={[s.addBtnText, { color: L.fg }]}>{sv}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {showErrors && !lines.length ? <ErrorText>Add at least one service</ErrorText> : null}
            </View>
            <Text style={s.foot}>Confirming creates the trips and work now; give them drivers on the order’s page. Catalogue fields and multi-stop routes are on the web.</Text>
          </ScrollView>

          <View style={s.bar}>
            <View style={s.moneyRow}>
              <Money label="Order value" value={totals.price > 0 ? `SAR ${fmtSar(totals.price)}` : '—'} />
              <Money label="Cost" value={totals.cost > 0 ? `SAR ${fmtSar(totals.cost)}` : '—'} />
              <Money label="Margin" value={totals.price > 0 ? `SAR ${fmtSar(margin)}` : '—'} tone={totals.price > 0 ? (margin < 0 ? Colors.danger : '#27500A') : undefined} />
            </View>
            <View style={s.buttons}>
              <TouchableOpacity style={s.draft} onPress={() => submit(false)} disabled={!!saving} activeOpacity={0.85}>
                {saving === 'draft' ? <ActivityIndicator color={Colors.charcoal} /> : <Text style={s.draftText}>Save draft</Text>}
              </TouchableOpacity>
              <TouchableOpacity style={s.confirm} onPress={() => submit(true)} disabled={!!saving} activeOpacity={0.85}>
                {saving === 'confirm' ? <ActivityIndicator color={Colors.white} /> : <Text style={s.confirmText}>Confirm order</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      )}

      {pp ? (
        <PickerSheet visible title={pp.title} options={pp.options} value={pp.value} emptyText={pp.emptyText}
          onCreate={pp.onCreate} createLabel="Use"
          onSelect={(v) => { pp.onSelect(v); setPicker(null); }} onClose={() => setPicker(null)} />
      ) : null}
      <WhenSheet
        visible={!!when}
        title={when?.kind === 'needed' ? 'Needed by' : 'Starts'}
        mode="datetime"
        value={whenValue}
        today={today}
        tz={tz}
        onDone={(v) => {
          const w = when;
          setWhen(null);
          if (!w || !v.date || !v.time) return;
          if (w.kind === 'needed') setNeededBy(v);
          else update(w.key, { start: { date: v.date, time: v.time } });
        }}
        onClose={() => setWhen(null)}
      />
    </SafeAreaView>
  );
}

function Money({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <View style={{ flexShrink: 1 }}>
      <Text style={s.moneyLabel}>{label}</Text>
      <Text style={[s.moneyValue, tone ? { color: tone } : null]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.white },
  body: { flex: 1, backgroundColor: Colors.coolGray },
  scroll: { padding: Spacing.md, paddingBottom: Spacing['2xl'], gap: Spacing.md },
  stack: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  half: { flex: 1, minWidth: 0 },
  quick: { gap: 6, paddingVertical: 2 },
  quickChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: Colors.gray100 },
  quickText: { fontSize: 12.5, fontWeight: '600', color: Colors.charcoal },
  lineMoney: { fontSize: 12.5, color: Colors.gray500, fontWeight: '600' },
  addCard: { backgroundColor: Colors.white, borderRadius: 18, padding: 14, gap: 10, borderWidth: 1, borderColor: Colors.gray200, borderStyle: 'dashed' },
  addHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  addTitle: { fontSize: 14, fontWeight: '700', color: Colors.charcoal },
  addBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, height: 42, borderRadius: 12 },
  addBtnText: { fontSize: 13, fontWeight: '800' },
  foot: { fontSize: 12, color: Colors.gray500, textAlign: 'center', paddingHorizontal: 12 },
  bar: {
    backgroundColor: Colors.white, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: Spacing.base, paddingTop: 12, paddingBottom: 10,
    shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: -2 }, elevation: 8,
  },
  moneyRow: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  moneyLabel: { fontSize: 11, color: Colors.gray500 },
  moneyValue: { fontSize: 15, fontWeight: '700', color: Colors.charcoal, marginTop: 1 },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 12 },
  draft: { flex: 1, borderRadius: 14, paddingVertical: 15, alignItems: 'center', backgroundColor: Colors.gray100 },
  draftText: { color: Colors.charcoal, fontSize: 16, fontWeight: '700' },
  confirm: { flex: 1.4, borderRadius: 14, paddingVertical: 15, alignItems: 'center', backgroundColor: Colors.primary },
  confirmText: { color: Colors.white, fontSize: 16, fontWeight: '700' },
});
