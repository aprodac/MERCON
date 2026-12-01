/**
 * Route: /quote-edit (?id= to edit) — make or change a service quote on the phone (Multi-service
 * round 2, phase 3), the same fields as the web: customer, attention of, subject, valid until, VAT,
 * then one card per service; tapping a card opens its sheet — catalogue type (fills the customer's
 * agreed rate, as New job order) and its questions, or for transport the lane quotation / from → to,
 * then how many, per hour / day / job, price and our cost. Totals with cost and margin at the
 * bottom (never printed). Save keeps it a draft; send it from the quote's page.
 */
import React, { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, BadgeCheck, CalendarDays, FileText, Layers, MapPin, Trash2, Truck, User, X } from 'lucide-react-native';
import { agreedRateText, quoteLineAmount, quoteQtyText, quoteTotals, type AgreedPrice, type QuoteRateUnit, type QuoteService, type ServiceQuote, type ServiceQuotePayload } from '@mercon/shared-types';
import { DatePickerModal } from '@mercon/mobile-shared/components/common/DateTimePickerModal';
import { BottomBar, Button, Card, SectionLabel, Tag, color, tone } from '@/ui';
import { operatorService, getQuotationRoute } from '@/lib/operator';
import { PickerSheet, SkeletonRows, fmtSar, tap } from '../../trips/create/components/ui';
import { ServiceDot } from '../orderBits';
import { ordersApi, type CatalogueType } from '../ordersApi';
import { BRAND, Choice, CustomerCard, Field, Note, Pick, ServiceAdder, accentOf } from '../create/orderFormUi';
import { SpecFields, specProblem, type SpecValues } from '../create/SpecFields';
import { QUOTES_KEY, quotesApi } from './quotesApi';

interface LineDraft {
  key: string; service: QuoteService; typeId: string | null; specs: SpecValues; rateId: string | null;
  routeMode: 'quotation' | 'places'; quotationId: string | null; fromId: string | null; toId: string | null; vehicle: string;
  description: string; quantity: string; unit: QuoteRateUnit; units: string; price: string; cost: string; fulfilment: 'OwnFleet' | 'ThirdParty'; site: string; notes: string;
}
let seq = 0;
const blank = (service: QuoteService): LineDraft => ({
  key: `l${++seq}`, service, typeId: null, specs: {}, rateId: null, routeMode: 'quotation', quotationId: null, fromId: null, toId: null, vehicle: '',
  description: '', quantity: service === 'Manpower' ? '5' : '1', unit: service === 'Transport' ? 'Trip' : service === 'Manpower' ? 'Day' : 'Hour',
  units: service === 'Transport' ? '' : service === 'Manpower' ? '1' : '8', price: '', cost: '', fulfilment: 'OwnFleet', site: '', notes: '',
});
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(/,/g, '')));
const plusDays = (d: number) => { const x = new Date(Date.now() + d * 86_400_000); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const dayText = (d: string) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null);

interface Initial { customerId: string | null; contact: string; subject: string; validUntil: string; vat: '15' | '0'; notes: string; terms: string; lines: LineDraft[]; sent: boolean; ref: string | null }
const fromQuote = (q: ServiceQuote): Initial => ({
  customerId: q.customer.id, contact: q.contact_name ?? '', subject: q.subject ?? '', validUntil: q.valid_until ?? '', vat: q.tax_rate === 0 ? '0' : '15',
  notes: q.notes ?? '', terms: q.terms ?? '', sent: q.status === 'Sent', ref: q.ref_id,
  lines: q.lines.map((l) => ({
    ...blank(l.service), typeId: l.service_type_id, specs: l.spec_values ?? {}, rateId: l.service_rate_id, routeMode: l.quotation_id || !l.origin_location_id ? 'quotation' : 'places',
    quotationId: l.quotation_id, fromId: l.origin_location_id, toId: l.destination_location_id, vehicle: l.vehicle_type ?? '', description: l.description,
    quantity: String(l.quantity), unit: l.rate_unit, units: l.planned_units != null ? String(l.planned_units) : '', price: String(l.unit_price), cost: l.unit_cost != null ? String(l.unit_cost) : '',
    fulfilment: l.fulfilment, site: l.site_name ?? '', notes: l.notes ?? '',
  })),
});

/** Loads the quote when editing, then opens the form with it (a new quote opens empty). */
export default function QuoteEditScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const existing = useQuery({ queryKey: [...QUOTES_KEY, 'one', id], queryFn: () => quotesApi.get(String(id)), enabled: !!id });
  if (!id) return <QuoteForm id={null} initial={{ customerId: null, contact: '', subject: '', validUntil: plusDays(14), vat: '15', notes: '', terms: '', lines: [], sent: false, ref: null }} />;
  if (existing.data) return <QuoteForm key={existing.data.id} id={existing.data.id} initial={fromQuote(existing.data)} />;
  return (
    <SafeAreaView style={s.safe}>
      <View style={{ padding: 16 }}>{existing.isError ? <Note tone="bad" text={(existing.error as Error).message} /> : <SkeletonRows rows={5} height={64} />}</View>
    </SafeAreaView>
  );
}

function QuoteForm({ id, initial }: { id: string | null; initial: Initial }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [customerId, setCustomerId] = useState<string | null>(initial.customerId);
  const [contact, setContact] = useState(initial.contact);
  const [subject, setSubject] = useState(initial.subject);
  const [validUntil, setValidUntil] = useState(initial.validUntil);
  const [vat, setVat] = useState<'15' | '0'>(initial.vat);
  const [notes, setNotes] = useState(initial.notes);
  const [terms, setTerms] = useState(initial.terms);
  const [lines, setLines] = useState<LineDraft[]>(initial.lines);
  const [editing, setEditing] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'customer' | 'date' | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const customers = useQuery({ queryKey: ['customers', 'lookup'], queryFn: () => operatorService.customersLookup(), staleTime: 5 * 60_000 });
  const catalogue = useQuery({ queryKey: ['job-orders', 'catalogue', customerId], queryFn: () => ordersApi.catalogue(customerId), staleTime: 5 * 60_000 });
  const lanes = useQuery({ queryKey: ['quotations', 'customer', customerId], queryFn: () => operatorService.getQuotationsForCustomer(customerId!), enabled: !!customerId });
  const places = useQuery({ queryKey: ['locations', 'customer', customerId], queryFn: () => operatorService.locations(customerId!), enabled: !!customerId });
  const typeById = useMemo(() => new Map((catalogue.data ?? []).flatMap((sv) => sv.types.map((t) => [t.id, { t, sv }] as const))), [catalogue.data]);
  const customer = (customers.data ?? []).find((c) => c.id === customerId) ?? null;

  const shape = (l: LineDraft) => ({ quantity: Math.max(0, Math.trunc(num(l.quantity) ?? 0)), rate_unit: l.unit, planned_units: l.unit === 'Trip' || l.unit === 'Job' ? null : num(l.units), unit_price: num(l.price) ?? 0, unit_cost: num(l.cost) });
  const totals = quoteTotals(lines.map(shape), Number(vat));
  const agreedOf = (l: LineDraft): AgreedPrice | null => (l.service !== 'Transport' && l.typeId ? typeById.get(l.typeId)?.t.agreed ?? null : null);
  const usesAgreed = (l: LineDraft) => { const a = agreedOf(l); return !!a && num(l.price) === a.unit_price && l.unit === a.rate_unit; };
  const lineProblem = (l: LineDraft): string | null => {
    if (l.description.trim().length < 2) return 'Say what it is';
    if (!(num(l.quantity) && num(l.quantity)! >= 1)) return 'How many';
    if ((l.unit === 'Hour' || l.unit === 'Day') && !(num(l.units) && num(l.units)! > 0)) return `How many ${l.unit === 'Hour' ? 'hours' : 'days'}`;
    if (num(l.price) == null) return 'The price';
    if (l.service === 'Transport' && (l.routeMode === 'quotation' ? !l.quotationId : !(l.fromId && l.toId))) return 'The route';
    const fields = l.typeId ? typeById.get(l.typeId)?.t.fields ?? [] : [];
    const sp = specProblem(fields, l.specs);
    return sp ? sp.text : null;
  };
  const firstBad = lines.findIndex((l) => lineProblem(l));
  const problem = !customerId ? 'Pick the customer' : !lines.length ? 'Add a service' : firstBad >= 0 ? `Service ${firstBad + 1}: ${lineProblem(lines[firstBad])!.toLowerCase()}` : null;

  const save = async () => {
    if (problem) { setError(problem); return; }
    const body: ServiceQuotePayload = {
      customer_id: customerId!, valid_until: validUntil || null, subject: subject.trim() || null, contact_name: contact.trim() || null, notes: notes.trim() || null, terms: terms.trim() || null, tax_rate: Number(vat),
      lines: lines.map((l) => ({
        service: l.service, service_type_id: l.service === 'Transport' ? null : l.typeId, spec_values: l.typeId ? l.specs : null, service_rate_id: usesAgreed(l) ? agreedOf(l)!.id : null,
        quotation_id: l.service === 'Transport' && l.routeMode === 'quotation' ? l.quotationId : null,
        origin_location_id: l.service === 'Transport' && l.routeMode === 'places' ? l.fromId : null, destination_location_id: l.service === 'Transport' && l.routeMode === 'places' ? l.toId : null,
        vehicle_type: l.service === 'Transport' ? l.vehicle.trim() || null : null, description: l.description.trim(), ...shape(l), fulfilment: l.fulfilment,
        site_name: l.service === 'Transport' ? null : l.site.trim() || null, planned_start: null, notes: l.notes.trim() || null,
      })),
    };
    setSaving(true); setError(null);
    try {
      const q = await quotesApi.save(id ?? null, body);
      qc.invalidateQueries({ queryKey: QUOTES_KEY });
      router.replace({ pathname: '/quote-details', params: { id: q.id } } as any);
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace('/quotes' as any));
  const current = lines.find((l) => l.key === editing) ?? null;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.header}>
        <Pressable onPress={back} hitSlop={10} style={s.round} accessibilityRole="button" accessibilityLabel="Back"><ArrowLeft size={20} color={color.ink} /></Pressable>
        <View style={{ flex: 1 }}><Text style={s.title}>{id ? `Edit ${initial.ref ?? 'quote'}` : 'New quote'}</Text><Text style={s.sub}>Transport, equipment and manpower in one PDF</Text></View>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          {initial.sent ? <Note text="Saving puts it back to draft; send it again after." /> : null}
          <CustomerCard name={customer?.name} open={sheet === 'customer'} onPress={() => !id && setSheet('customer')} />
          <Card style={{ gap: 8 }}>
            <Field accent={BRAND} caption="Attention of" value={contact} onChangeText={setContact} placeholder="Their person" />
            <Field accent={BRAND} caption="Subject" value={subject} onChangeText={setSubject} placeholder="Plant shutdown, Jubail" />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pick style={{ flex: 1 }} accent={BRAND} icon={CalendarDays} caption="Valid until" value={dayText(validUntil)} placeholder="No end" open={sheet === 'date'} onPress={() => setSheet('date')} />
              <View style={{ flex: 1 }}><Choice accent={BRAND} value={vat} onChange={setVat} options={[{ value: '15', label: 'VAT 15%' }, { value: '0', label: '0%' }]} /></View>
            </View>
          </Card>

          <SectionLabel title="Services" count={lines.length} />
          {lines.map((l, i) => {
            const bad = lineProblem(l);
            const a = agreedOf(l);
            return (
              <Card key={l.key} onPress={() => setEditing(l.key)} accessibilityLabel={`Service ${i + 1}, ${l.description || l.service}`} style={[s.lineCard, bad ? { borderColor: tone.amber.dot } : null]}>
                <ServiceDot service={l.service} size={30} />
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Text style={s.lineName} numberOfLines={1}>{l.description || `${l.service} — tap to fill`}</Text>
                  <Text style={s.lineSub} numberOfLines={1}>{[quoteQtyText({ service: l.service, ...shape(l) }), l.price ? `SAR ${l.price}` : null, l.site || null].filter(Boolean).join(' · ')}</Text>
                  {bad ? <Tag tone="amber" icon={AlertTriangle} text={bad} /> : a && usesAgreed(l) ? <Tag tone="green" icon={BadgeCheck} text="Agreed rate" /> : null}
                </View>
                <Text style={s.amount}>{fmtSar(quoteLineAmount(shape(l)))}</Text>
              </Card>
            );
          })}
          <ServiceAdder compact={lines.length > 0} error={!!customerId && !lines.length} onAdd={(sv) => { tap(); const l = blank(sv); setLines((ls) => [...ls, l]); setEditing(l.key); }} />

          <Card style={{ gap: 8 }}>
            <Field accent={BRAND} caption="Notes (printed)" value={notes} onChangeText={setNotes} placeholder="What the prices include" />
            <Field accent={BRAND} caption="Terms (printed)" value={terms} onChangeText={setTerms} placeholder="Payment, minimum hours…" />
          </Card>

          <Card style={{ gap: 6 }}>
            <Row k="Subtotal" v={`SAR ${fmtSar(totals.subtotal)}`} />
            <Row k={`VAT ${vat}%`} v={`SAR ${fmtSar(totals.tax_amount)}`} />
            <Row k="Total" v={`SAR ${fmtSar(totals.total_amount)}`} strong />
            <Row k="Our cost · margin (not printed)" v={`SAR ${fmtSar(totals.cost)} · ${totals.margin_pct ?? '—'}%`} muted />
          </Card>
        </ScrollView>
        <BottomBar note={error ?? problem} noteTone={error ? 'red' : 'amber'}>
          <Button label={id ? 'Save quote' : 'Save as draft'} icon={FileText} loading={saving} onPress={() => { tap(); void save(); }} style={{ flex: 1 }} />
        </BottomBar>
      </KeyboardAvoidingView>

      {sheet === 'customer' ? (
        <PickerSheet visible title="Customer" value={customerId} options={(customers.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
          onSelect={(v) => { setCustomerId(v); setLines((ls) => ls.map((l) => ({ ...l, quotationId: null, fromId: null, toId: null }))); setSheet(null); }} onClose={() => setSheet(null)} />
      ) : null}
      <DatePickerModal visible={sheet === 'date'} title="Valid until"
        selectedDate={(() => { const [y, m, d] = (validUntil || plusDays(14)).split('-'); return `${d}/${m}/${y}`; })()}
        onSelectDate={(v) => { const [d, m, y] = v.split('/'); setValidUntil(`${y}-${m}-${d}`); setSheet(null); }} onClose={() => setSheet(null)} />
      {current ? (
        <LineSheet line={current} types={(catalogue.data ?? []).filter((sv) => sv.kind === current.service).flatMap((sv) => sv.types.map((t) => ({ t, sv: sv.name })))}
          typeOf={(tid) => typeById.get(tid)?.t ?? null} lanes={lanes.data ?? []} places={places.data ?? []} hasCustomer={!!customerId}
          onChange={(p) => setLines((ls) => ls.map((x) => (x.key === current.key ? { ...x, ...p } : x)))}
          onRemove={() => { setLines((ls) => ls.filter((x) => x.key !== current.key)); setEditing(null); }}
          onClose={() => setEditing(null)} problem={lineProblem(current)} />
      ) : null}
    </SafeAreaView>
  );
}

/** One service of the quote, full screen. */
function LineSheet({ line: l, types, typeOf, lanes, places, hasCustomer, onChange, onRemove, onClose, problem }: {
  line: LineDraft; types: { t: CatalogueType; sv: string }[]; typeOf: (id: string) => CatalogueType | null;
  lanes: { id: string; name: string; rate: number; vehicle_class?: string | null }[]; places: { id: string; name: string }[]; hasCustomer: boolean;
  onChange: (p: Partial<LineDraft>) => void; onRemove: () => void; onClose: () => void; problem: string | null;
}) {
  const A = accentOf(l.service);
  const [pick, setPick] = useState<'type' | 'lane' | 'from' | 'to' | null>(null);
  const t = l.typeId ? typeOf(l.typeId) : null;
  const a = t?.agreed ?? null;
  const uses = !!a && num(l.price) === a.unit_price && l.unit === a.rate_unit;
  const agreedPatch = (x: AgreedPrice): Partial<LineDraft> => ({ rateId: x.id, unit: x.rate_unit, price: String(x.unit_price), ...(x.unit_cost != null ? { cost: String(x.unit_cost) } : {}) });
  const pickType = (tid: string | null) => {
    if (!tid) { onChange({ typeId: null, specs: {}, rateId: null }); return; }
    const nt = typeOf(tid); if (!nt) return;
    const old = l.typeId ? typeOf(l.typeId)?.name : undefined;
    onChange({
      typeId: tid, specs: {}, description: !l.description.trim() || l.description === old ? nt.name : l.description,
      ...(nt.rate_unit && nt.rate_unit !== 'Trip' ? { unit: nt.rate_unit } : {}), ...(nt.planned_units != null ? { units: String(nt.planned_units) } : {}),
      ...(nt.unit_price != null ? { price: String(nt.unit_price) } : {}), ...(nt.unit_cost != null ? { cost: String(nt.unit_cost) } : {}),
      ...(nt.agreed ? agreedPatch(nt.agreed) : { rateId: null }),
    });
  };
  const per = l.unit === 'Trip' ? 'trip' : l.unit === 'Hour' ? 'hour' : l.unit === 'Day' ? 'day' : 'job';
  const lane = lanes.find((x) => x.id === l.quotationId);
  const laneText = (x: (typeof lanes)[number]) => { const r = getQuotationRoute(x as any); return `${r.origin} › ${r.dest}`; };

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
        <View style={s.header}>
          <Pressable onPress={onClose} hitSlop={10} style={s.round} accessibilityRole="button" accessibilityLabel="Done"><X size={20} color={color.ink} /></Pressable>
          <View style={{ flex: 1 }}><Text style={s.title}>{l.service}</Text></View>
          <Pressable onPress={onRemove} hitSlop={10} style={s.round} accessibilityRole="button" accessibilityLabel="Remove service"><Trash2 size={18} color={color.muted} /></Pressable>
        </View>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
            <Card style={{ gap: 8 }}>
              {l.service !== 'Transport' ? <Pick accent={A} icon={Layers} caption="From the catalogue" value={t?.name ?? null} placeholder="Pick a type (optional)" open={pick === 'type'} onPress={() => setPick('type')} /> : null}
              <Field accent={A} caption="Service as printed" value={l.description} onChangeText={(v) => onChange({ description: v })} placeholder={l.service === 'Transport' ? 'Equipment transport' : l.service === 'Equipment' ? 'Crane 50 TON' : 'Riggers'} />
              {t?.fields.length ? <SpecFields fields={t.fields} values={l.specs} onChange={(k, v) => onChange({ specs: { ...l.specs, [k]: v } })} accent={A} missing={new Set()} /> : null}
              {l.service === 'Transport' ? (
                <>
                  <Choice accent={A} value={l.routeMode} onChange={(v) => onChange({ routeMode: v })} options={[{ value: 'quotation', label: 'Quotation' }, { value: 'places', label: 'From → To' }]} />
                  {l.routeMode === 'quotation'
                    ? <Pick accent={A} icon={Truck} caption="Lane quotation" value={lane ? `${lane.name} · ${laneText(lane)}` : null} placeholder={hasCustomer ? 'Pick a quotation' : 'Pick the customer first'} open={pick === 'lane'} onPress={() => hasCustomer && setPick('lane')} />
                    : (
                      <>
                        <Pick accent={A} icon={MapPin} caption="Loads at" value={places.find((p) => p.id === l.fromId)?.name ?? null} placeholder="Pick a place" open={pick === 'from'} onPress={() => hasCustomer && setPick('from')} />
                        <Pick accent={A} icon={MapPin} caption="Delivers to" value={places.find((p) => p.id === l.toId)?.name ?? null} placeholder="Pick a place" open={pick === 'to'} onPress={() => hasCustomer && setPick('to')} />
                        <Field accent={A} caption="Truck type" value={l.vehicle} onChangeText={(v) => onChange({ vehicle: v })} placeholder="Low-bed" />
                      </>
                    )}
                </>
              ) : <Field accent={A} caption="Site" value={l.site} onChangeText={(v) => onChange({ site: v })} placeholder="Jubail plant" />}
            </Card>
            <Card style={{ gap: 8 }}>
              {l.service !== 'Transport' ? <Choice accent={A} value={l.unit} onChange={(v) => onChange({ unit: v })} options={(['Hour', 'Day', 'Job'] as const).map((u) => ({ value: u, label: `Per ${u.toLowerCase()}` }))} /> : null}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Field style={{ flex: 1 }} accent={A} caption={l.service === 'Transport' ? 'Trips' : l.service === 'Equipment' ? 'Machines' : 'People'} value={l.quantity} onChangeText={(v) => onChange({ quantity: v })} keyboardType="number-pad" />
                {l.unit === 'Hour' || l.unit === 'Day' ? <Field style={{ flex: 1 }} accent={A} caption={`${l.unit === 'Hour' ? 'Hours' : 'Days'} each`} value={l.units} onChangeText={(v) => onChange({ units: v })} keyboardType="decimal-pad" /> : null}
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Field style={{ flex: 1 }} accent={A} caption={`Price / ${per}`} prefix="SAR" value={l.price} onChangeText={(v) => onChange({ price: v })} keyboardType="decimal-pad" />
                <Field style={{ flex: 1 }} accent={A} caption={`Our cost / ${per}`} prefix="SAR" value={l.cost} onChangeText={(v) => onChange({ cost: v })} keyboardType="decimal-pad" />
              </View>
              {a ? (uses ? <Tag tone="green" icon={BadgeCheck} text={`Agreed rate · ${agreedRateText(a)}`} />
                : <Pressable onPress={() => { tap(); onChange(agreedPatch(a)); }} accessibilityRole="button"><Tag tone="amber" icon={AlertTriangle} text={`Agreed ${agreedRateText(a)} · use it`} /></Pressable>) : null}
              <Choice accent={A} value={l.fulfilment} onChange={(v) => onChange({ fulfilment: v })} options={[{ value: 'OwnFleet', label: 'Our own', icon: User }, { value: 'ThirdParty', label: 'Partner' }]} />
              <Field accent={A} caption="Note (printed under it)" value={l.notes} onChangeText={(v) => onChange({ notes: v })} />
            </Card>
          </ScrollView>
          <BottomBar note={problem} noteTone="amber">
            <Button label={`Done · SAR ${fmtSar(quoteLineAmount({ quantity: Math.trunc(num(l.quantity) ?? 0), rate_unit: l.unit, planned_units: num(l.units), unit_price: num(l.price) ?? 0 }))}`} onPress={() => { tap(); onClose(); }} style={{ flex: 1 }} />
          </BottomBar>
        </KeyboardAvoidingView>
        {pick === 'type' ? (
          <PickerSheet visible title="Catalogue type" value={l.typeId} options={[{ value: '', label: 'No catalogue type' }, ...types.map(({ t: x, sv }) => ({ value: x.id, label: x.name, sub: [sv, x.agreed ? `agreed ${agreedRateText(x.agreed)}` : x.unit_price != null ? `SAR ${fmtSar(x.unit_price)}` : null].filter(Boolean).join(' · ') }))]}
            onSelect={(v) => { pickType(v || null); setPick(null); }} onClose={() => setPick(null)} />
        ) : null}
        {pick === 'lane' ? (
          <PickerSheet visible title="Lane quotation" value={l.quotationId} emptyText="No active quotations for this customer"
            options={lanes.map((x) => ({ value: x.id, label: x.name, sub: `${laneText(x)} · SAR ${fmtSar(Number(x.rate))}` }))}
            onSelect={(v) => { const x = lanes.find((q) => q.id === v); onChange({ quotationId: v, ...(x ? { price: String(Number(x.rate)), vehicle: x.vehicle_class ?? l.vehicle, description: l.description.trim() ? l.description : `Transport · ${laneText(x)}` } : {}) }); setPick(null); }}
            onClose={() => setPick(null)} />
        ) : null}
        {pick === 'from' || pick === 'to' ? (
          <PickerSheet visible title={pick === 'from' ? 'Loads at' : 'Delivers to'} value={pick === 'from' ? l.fromId : l.toId} emptyText="No places for this customer"
            options={places.map((p) => ({ value: p.id, label: p.name }))}
            onSelect={(v) => { onChange(pick === 'from' ? { fromId: v } : { toId: v }); setPick(null); }} onClose={() => setPick(null)} />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

function Row({ k, v, strong, muted }: { k: string; v: string; strong?: boolean; muted?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
      <Text style={[s.rowK, strong && { color: color.ink, fontWeight: '800' }, muted && { fontSize: 12 }]}>{k}</Text>
      <Text style={[s.rowV, strong && { fontSize: 17, fontWeight: '900' }, muted && { fontSize: 12, color: color.muted }]}>{v}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.page },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#fff' },
  round: { width: 36, height: 36, borderRadius: 12, backgroundColor: color.fill, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 19, fontWeight: '800', color: color.ink },
  sub: { fontSize: 12.5, fontWeight: '600', color: color.muted },
  body: { padding: 16, gap: 12, paddingBottom: 40 },
  lineCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  lineName: { fontSize: 15, fontWeight: '800', color: color.ink },
  lineSub: { fontSize: 12.5, color: color.muted },
  amount: { fontSize: 14, fontWeight: '800', color: color.ink, fontVariant: ['tabular-nums'] },
  rowK: { fontSize: 13.5, color: color.muted, fontWeight: '600', flexShrink: 1 },
  rowV: { fontSize: 14, color: color.ink, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
