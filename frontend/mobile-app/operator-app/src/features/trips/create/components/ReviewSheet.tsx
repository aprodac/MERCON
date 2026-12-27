/** The last look before creating: who for, where, when, who drives, and the money. */
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { CalendarDays, Clock3, Pencil, TriangleAlert, FileText, Handshake, Receipt, Truck, Users } from 'lucide-react-native';
import { Colors, Spacing, Radius } from '@mercon/mobile-shared/theme/tokens';
import { AppModal } from '@mercon/mobile-shared/components/common/AppModal';
import { addDaysToDateStr, dropoffDayOffset, lineTypeLabel, returnLegDayOffsets, sameDayWarning, stopKindAt, truckClassOfVehicle, type SameDayConflict } from '@mercon/shared-types';
import { DriverAvatar } from '../../../drivers/components/DriverAvatar';
import { UNASSIGNED, type CreateTripForm } from '../useCreateTrip';
import type { OperatorDriverOption } from '../../../../lib/operator';
import { CompanyAvatar, fmtDay, fmtSar, initialsOf, niceName, shortName } from './ui';
import { transitText } from './TransitSheet';
import { WhenSheet } from './WhenSheet';

const fullName = (d?: { first_name?: string; last_name?: string } | null) => (d ? niceName(`${d.first_name || ''} ${d.last_name || ''}`.trim()) : '');

function Avatar({ d, size }: { d?: OperatorDriverOption | null; size: number }) {
  return <DriverAvatar initials={initialsOf(fullName(d))} avatarUrl={d?.avatar_url || d?.photo_url} size={size} />;
}

/** Review step: change one part without going back through every step (TestFlight 12 Nov). */
const EditCtx = React.createContext<((step: 1 | 2 | 3) => void) | null>(null);

function ChangeLink({ step }: { step: 1 | 2 | 3 }) {
  const onEdit = React.useContext(EditCtx);
  if (!onEdit) return null;
  return (
    <TouchableOpacity onPress={() => onEdit(step)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Change">
      <Text style={styles.changeText}>Change</Text>
    </TouchableOpacity>
  );
}

function Block({ icon: Icon, tint, fg, title, children, step }: { icon: any; tint: string; fg: string; title: string; children: React.ReactNode; step?: 1 | 2 | 3 }) {
  return (
    <View style={styles.block}>
      <View style={styles.blockHead}>
        <View style={[styles.blockIcon, { backgroundColor: tint }]}>
          <Icon size={13} color={fg} strokeWidth={2.3} />
        </View>
        <Text style={[styles.blockTitle, step ? { flex: 1 } : null]}>{title}</Text>
        {step ? <ChangeLink step={step} /> : null}
      </View>
      {children}
    </View>
  );
}

export function ReviewSheet({
  form,
  visible,
  onClose,
  onConfirm,
  sameDay,
  checking,
  onEdit,
}: {
  form: CreateTripForm;
  visible: boolean;
  onClose: () => void;
  /** Jump to a step to change it (customer / route / truck size: 1, times: 2, driver: 3). */
  onEdit?: (step: 1 | 2 | 3) => void;
  /** `anyway`: create although the driver already has a trip that day. */
  onConfirm: (pastChoice: 'Completed' | 'Incomplete', anyway?: boolean) => void;
  /** The driver's trips already on those days — shown as a warning in place of "Create". */
  sameDay?: SameDayConflict[] | null;
  checking?: boolean;
}) {
  const [pastChoice, setPastChoice] = useState<'Completed' | 'Incomplete' | null>(null);
  // Change the pickup / drop-off time right here (TestFlight 1 Dec: "time edit option in review").
  const [timePick, setTimePick] = useState<'pickup' | 'dropoff' | null>(null);
  // Only past trips need a choice; for the rest submit() ignores it (a null here left Create doing nothing).
  const needsChoice = form.pastTripCount > 0 && pastChoice === null;
  const asCompleted = form.pastTripCount > 0 && pastChoice === 'Completed';
  const warning = sameDay?.length ? sameDayWarning(sameDay, form.tz) : null;
  const { slot, money } = form;
  const trips = money.trips;
  const multi = form.daysMode && trips > 1;
  const createLabel = asCompleted ? 'Create as completed (driver not notified)' : trips > 1 ? `Create ${trips} trips` : 'Create trip';
  const stopFees = [...(slot.intermediateStopFees || []), ...(slot.returnIntermediateStopFees || [])].reduce((a, f) => a + (Number(f) || 0), 0);

  const outbound = [
    { name: slot.origin, kind: 'start' as const },
    ...slot.intermediateLocations.map((n, i) => ({ name: n, kind: 'stop' as const, load: stopKindAt(slot.intermediateStopTypes, i) === 'Pickup' })),
    { name: slot.destination, kind: 'end' as const },
  ];
  const back = form.isRound
    ? [
        { name: slot.returnOrigin || slot.destination, kind: 'start' as const },
        ...(slot.returnIntermediateLocations || []).map((n, i) => ({ name: n, kind: 'stop' as const, load: stopKindAt(slot.returnIntermediateStopTypes, i) === 'Pickup' })),
        { name: slot.returnDestination || slot.origin, kind: 'end' as const },
      ]
    : [];

  const days = [...form.selectedDates].sort();
  /** "Day 2 · Fri 9 Oct" — a run's day, dated from the first operating day. */
  const runDay = (n: number) => `Day ${n + 1}${days[0] ? ` (${fmtDay(addDaysToDateStr(days[0], n))})` : ''}`;
  // Transit times (TestFlight 29 Oct: "show transit time in review"): pickup → drop-off, return loading → home.
  const clock = (t?: string) => {
    const [h, m] = (t || '').split(':').map(Number);
    return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
  };
  const span = (startDay: number, start?: string, endDay?: number, end?: string) => {
    const a = clock(start);
    const b = clock(end);
    if (a == null || b == null) return null;
    const mins = (endDay ?? 0) * 1440 + b - (startDay * 1440 + a);
    return mins > 0 ? mins : null;
  };
  const dayNo = (d?: string) => (d ? Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000 : 0);
  const ret = returnLegDayOffsets(slot);
  const outTT = form.daysMode
    ? span(0, slot.pickupTime, dropoffDayOffset(slot), slot.dropoffTime)
    : span(dayNo(slot.date), slot.pickupTime, dayNo(slot.dropoffDate || slot.date), slot.dropoffTime);
  const retLoadDate = slot.returnPickupDate || slot.dropoffDate || slot.date;
  const backTT = !form.isRoundTrip
    ? null
    : form.daysMode
      ? span(ret.pickup ?? 0, slot.returnPickupTime, ret.arrival ?? ret.pickup ?? 0, slot.returnDropoffTime)
      : span(dayNo(retLoadDate), slot.returnPickupTime, dayNo(slot.returnDropoffDate || retLoadDate), slot.returnDropoffTime);
  const marginKnown = money.billing > 0 && money.costKnown;
  const tone = !marginKnown ? 'none' : money.marginPct >= 20 ? 'good' : money.marginPct >= 5 ? 'thin' : 'low';

  return (
    <EditCtx.Provider value={onEdit ?? null}>
    <AppModal visible={visible} onClose={onClose} type="bottom-sheet" title="Review trip" maxHeight="94%">
      <ScrollView style={{ maxHeight: 600 }} contentContainerStyle={{ gap: 10, paddingBottom: 4 }} showsVerticalScrollIndicator={false}>
        {/* Customer + route */}
        <View style={styles.hero}>
          <View style={styles.heroTop}>
            <CompanyAvatar name={form.selectedCustomer?.name} url={form.selectedCustomer?.logo_url || form.selectedCustomer?.avatar_url} size={40} />
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={[styles.heroName, { flex: 1 }]} numberOfLines={1}>
                  {niceName(form.selectedCustomer?.name)}
                </Text>
                <ChangeLink step={1} />
              </View>
              <View style={styles.chips}>
                <Text style={styles.chip}>{lineTypeLabel(form.rateCategory)}</Text>
                <Text style={[styles.chip, form.isMonthly ? styles.chipMonthly : styles.chipExtra]}>{form.isMonthly ? 'Monthly' : 'Extra'}</Text>
                <Text style={styles.chip}>{form.vehicleType}</Text>
              </View>
            </View>
          </View>
          <View style={styles.route}>
            <View style={styles.rail} />
            {outbound.map((p, i) => (
              <RouteLine key={`o${i}`} name={p.name} kind={p.kind} load={'load' in p ? p.load : undefined} />
            ))}
            {back.length ? <Text style={styles.returnLabel}>Return</Text> : null}
            {back.map((p, i) => (
              <RouteLine key={`r${i}`} name={p.name} kind={p.kind} load={'load' in p ? p.load : undefined} muted />
            ))}
          </View>
        </View>

        {/* When */}
        <Block icon={CalendarDays} tint="#E6F1FB" fg="#185FA5" title={form.daysMode ? `${trips} days` : 'Schedule'} step={2}>
          {form.daysMode ? (
            <>
              <View style={styles.dayStrip}>
                {days.slice(0, 10).map((d) => {
                  const [dow, num] = fmtDay(d).replace(',', '').split(' ');
                  return (
                    <View key={d} style={styles.dayPill}>
                      <Text style={styles.dayDow}>{dow}</Text>
                      <Text style={styles.dayNum}>{num}</Text>
                    </View>
                  );
                })}
                {days.length > 10 ? (
                  <View style={[styles.dayPill, { backgroundColor: Colors.gray200 }]}>
                    <Text style={styles.dayNum}>+{days.length - 10}</Text>
                  </View>
                ) : null}
              </View>
              {/* The times are tappable: change them here instead of going back (TestFlight 1 Dec). */}
              <View style={styles.timeLine}>
                <Text style={styles.muted}>{form.isRoundTrip ? `Every run: ${runDay(0)}` : 'Every day'}</Text>
                <TimeChip value={slot.pickupTime} label="Change pickup time" onPress={() => setTimePick('pickup')} />
                <Text style={styles.muted}>{form.isRoundTrip ? `→ ${runDay(dropoffDayOffset(slot))}` : '→'}</Text>
                <TimeChip value={slot.dropoffTime} label="Change drop-off time" onPress={() => setTimePick('dropoff')} />
              </View>
              {form.isRoundTrip && slot.returnPickupTime ? (
                <Text style={styles.muted}>
                  {`Way back: loads ${runDay(returnLegDayOffsets(slot).pickup ?? 0)} ${slot.returnPickupTime}`}
                  {slot.returnDropoffTime ? ` → home ${runDay(returnLegDayOffsets(slot).arrival ?? 0)} ${slot.returnDropoffTime}` : ''}
                </Text>
              ) : null}
              {form.runCheck.clashDates.length > 0 ? (
                <Text style={[styles.muted, { color: Colors.danger, fontWeight: '600' }]}>
                  {`Runs overlap on ${form.runCheck.clashDates.map((d) => fmtDay(d)).join(', ')} — same driver or truck still on the previous run.`}
                </Text>
              ) : null}
            </>
          ) : (
            <View style={styles.when}>
              <TouchableOpacity style={styles.whenTile} onPress={() => setTimePick('pickup')} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Change pickup time">
                <Text style={styles.whenCap}>Pickup</Text>
                <Text style={styles.whenDay}>{fmtDay(slot.date)}</Text>
                <View style={styles.whenEdit}><Text style={styles.whenTime}>{slot.pickupTime}</Text><Pencil size={12} color={Colors.primary} strokeWidth={2.4} /></View>
              </TouchableOpacity>
              <View style={styles.whenMid}>
                <View style={styles.whenDash} />
                <Text style={styles.whenLen}>{durationText(slot.date, slot.pickupTime, slot.dropoffDate || slot.date, slot.dropoffTime)}</Text>
                <View style={styles.whenDash} />
              </View>
              <TouchableOpacity style={[styles.whenTile, { alignItems: 'flex-end' }]} onPress={() => setTimePick('dropoff')} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Change drop-off time">
                <Text style={styles.whenCap}>Drop-off</Text>
                <Text style={styles.whenDay}>{fmtDay(slot.dropoffDate || slot.date)}</Text>
                <View style={styles.whenEdit}><Text style={styles.whenTime}>{slot.dropoffTime}</Text><Pencil size={12} color={Colors.primary} strokeWidth={2.4} /></View>
              </TouchableOpacity>
            </View>
          )}
          {!form.daysMode && form.isRoundTrip && slot.returnPickupTime ? (
            <Text style={styles.muted}>
              {`Way back: loads ${fmtDay(slot.returnPickupDate || slot.dropoffDate || slot.date)} ${slot.returnPickupTime}`}
              {slot.returnDropoffTime ? ` → home ${fmtDay(slot.returnDropoffDate || slot.returnPickupDate || slot.date)} ${slot.returnDropoffTime}` : ''}
            </Text>
          ) : null}
          {outTT || backTT ? (
            <View style={styles.ttRow}>
              <Text style={styles.ttCap}>Transit time</Text>
              <Text style={styles.ttValue}>
                {[outTT ? transitText(outTT) : null, backTT ? `back ${transitText(backTT)}` : null].filter(Boolean).join(' · ')}
              </Text>
            </View>
          ) : null}
        </Block>

        {/* Who */}
        <WhoBlock form={form} />

        {/* Money */}
        <Block icon={Receipt} tint="#EAF3DE" fg="#3B6D11" title={multi ? 'Money per trip' : 'Money'}>
          <MoneyRow label={form.isMonthly ? 'Rate (monthly ÷ 30)' : 'Customer rate'} value={money.perTrip} />
          {stopFees > 0 ? <MoneyRow label="Stop fees" value={stopFees} /> : null}
          {form.charges.map((c, i) => (
            <MoneyRow key={i} label={c.charge_type} value={c.amount} />
          ))}
          <MoneyRow label={form.assignmentType === 'third_party' ? 'Partner cost' : 'Driver payout'} value={-(money.cost - money.driverShares)} muted={!money.costKnown} />
          {money.driverShares > 0 ? <MoneyRow label="Driver’s part of the extras" value={-money.driverShares} /> : null}
          <View style={styles.totalRow}>
            <View>
              <Text style={styles.totalLabel}>Margin</Text>
              <Text style={styles.totalValue}>{marginKnown ? `SAR ${fmtSar(money.margin)}` : '—'}</Text>
            </View>
            <View style={[styles.marginPill, styles[`pill_${tone}`]]}>
              <Text style={[styles.marginText, styles[`pillText_${tone}`]]}>
                {marginKnown ? `${Math.round(money.marginPct)}%` : form.assignmentType === 'third_party' ? 'Partner cost not set' : 'Payout not set'}
              </Text>
            </View>
          </View>
          {marginKnown ? (
            <View style={styles.bar}>
              <View style={[styles.barFill, styles[`fill_${tone}`], { width: `${Math.max(3, Math.min(100, Math.round(money.marginPct)))}%` }]} />
            </View>
          ) : null}
          {multi ? (
            <View style={styles.grand}>
              <Text style={styles.grandLabel}>Billed for {trips} trips</Text>
              <Text style={styles.grandValue}>SAR {fmtSar(money.billing * trips)}</Text>
            </View>
          ) : null}
        </Block>

        {form.savesNewQuotation ? (
          <View style={styles.note}>
            <FileText size={15} color="#854F0B" />
            <Text style={styles.noteText}>A new quotation is saved for this route at SAR {fmtSar(Number(slot.billingAmount) || 0)}.</Text>
          </View>
        ) : null}

        {form.pastTripCount > 0 ? (
          <View style={styles.pastWarn}>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <TriangleAlert size={18} color="#B45309" strokeWidth={2.4} />
              <Text style={styles.pastTitle}>
                {form.pastTripCount === 1 && trips === 1 ? "This trip's start time has passed" : `${form.pastTripCount} of these trips have already started`}
              </Text>
            </View>
            {form.pastTripTimes?.start ? (
              <Text style={styles.pastLine}>
                Planned {form.pastTripTimes.start}{form.pastTripTimes.end ? ` → ${form.pastTripTimes.end}` : ''}
              </Text>
            ) : null}
            {form.pastTripTimes?.endInFuture ? (
              <Text style={styles.pastLine}>It is planned to run until {form.pastTripTimes.end} — don't pick “completed” unless it is already done.</Text>
            ) : null}
            <Text style={styles.pastAsk}>Did it happen?</Text>
            {([
              { value: 'Completed', label: "Yes, it's already completed" },
              { value: 'Incomplete', label: 'No, it still has to run (send to driver)' },
            ] as const).map((o) => {
              const on = pastChoice === o.value;
              return (
                <TouchableOpacity key={o.value} style={[styles.pastChoice, on && styles.pastChoiceOn]} onPress={() => setPastChoice(o.value)} activeOpacity={0.85}>
                  <View style={[styles.pastRadio, on && styles.pastRadioOn]} />
                  <Text style={[styles.pastChoiceText, on && { color: '#7C2D12' }]}>{o.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}
      </ScrollView>

      {warning ? (
        <>
          <View style={styles.clash}>
            <View style={styles.clashHead}>
              <TriangleAlert size={17} color={Colors.danger} strokeWidth={2.4} />
              <Text style={styles.clashTitle}>{warning.title}</Text>
            </View>
            {warning.lines.map((line) => (
              <Text key={line} style={styles.clashLine}>{line}</Text>
            ))}
            {warning.more > 0 ? <Text style={styles.clashLine}>+{warning.more} more</Text> : null}
            <Text style={styles.clashNote}>{warning.note}</Text>
          </View>
          <TouchableOpacity style={[styles.primary, styles.anyway, (form.submitting || needsChoice) && { opacity: 0.7 }]} disabled={form.submitting || needsChoice} onPress={() => onConfirm(pastChoice ?? 'Incomplete', true)} activeOpacity={0.85}>
            {form.submitting ? <ActivityIndicator color={Colors.white} /> : <Text style={styles.primaryText}>{asCompleted ? `${createLabel} — anyway` : trips > 1 ? `Create ${trips} trips anyway` : 'Create anyway'}</Text>}
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondary} onPress={onClose} disabled={form.submitting}>
            <Text style={styles.secondaryText}>Cancel</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <TouchableOpacity style={[styles.primary, (form.submitting || checking || needsChoice) && { opacity: 0.5 }]} disabled={form.submitting || checking || needsChoice} onPress={() => onConfirm(pastChoice ?? 'Incomplete')} activeOpacity={0.85}>
            {form.submitting || checking ? <ActivityIndicator color={Colors.white} /> : <Text style={styles.primaryText}>{createLabel}</Text>}
          </TouchableOpacity>
          {needsChoice ? <Text style={styles.chooseHint}>Choose one above</Text> : null}
          <TouchableOpacity style={styles.secondary} onPress={onClose} disabled={form.submitting}>
            <Text style={styles.secondaryText}>Back to edit</Text>
          </TouchableOpacity>
        </>
      )}
      {/* The same time sheets as the Schedule step, opened from the review. */}
      <WhenSheet
        visible={timePick === 'pickup'}
        title="Pickup"
        mode={form.daysMode ? 'time' : 'datetime'}
        value={{ date: slot.date || form.today, time: slot.pickupTime }}
        today={form.today}
        tz={form.tz}
        onDone={(v) => { form.updateSlot({ date: v.date, pickupTime: v.time }); setTimePick(null); }}
        onClose={() => setTimePick(null)}
      />
      <WhenSheet
        visible={timePick === 'dropoff'}
        title="Drop-off"
        mode={form.daysMode ? 'time' : 'datetime'}
        value={{ date: slot.dropoffDate || slot.date || form.today, time: slot.dropoffTime, day: dropoffDayOffset(slot) }}
        from={slot.pickupTime ? { date: slot.date || form.today, time: slot.pickupTime, day: 0 } : undefined}
        days={form.daysMode && form.isRoundTrip}
        today={form.today}
        tz={form.tz}
        onDone={(v) => {
          form.setDropoff(form.daysMode ? { dropoffTime: v.time, dropoffDay: form.isRoundTrip ? v.day : undefined } : { dropoffDate: v.date, dropoffTime: v.time });
          setTimePick(null);
        }}
        onClose={() => setTimePick(null)}
      />
    </AppModal>
    </EditCtx.Provider>
  );
}

function WhoBlock({ form }: { form: CreateTripForm }) {
  if (form.assignmentType === 'third_party') {
    return (
      <Block icon={Handshake} tint="#EEEDFE" fg="#534AB7" title="3PL partner" step={3}>
        <Text style={styles.personName}>{niceName(form.selectedProvider?.name) || 'Partner'}</Text>
        <Text style={styles.muted}>
          {[niceName(form.thirdPartyDriverName), form.thirdPartyDriverPhone, form.thirdPartyVehiclePlate].filter(Boolean).join(' · ') || 'Driver and truck not given'}
        </Text>
        {form.awbNumber ? <Text style={styles.awb}>AWB {form.awbNumber}</Text> : null}
      </Block>
    );
  }

  if (form.daysMode && form.monthlyMode === 'rotation') {
    const people = form.rotationDrivers.map((id) => form.drivers.find((d) => d.id === id)).filter(Boolean) as OperatorDriverOption[];
    return (
      <Block icon={Users} tint="#EEEDFE" fg="#534AB7" title={`Rotating ${people.length} drivers`} step={3}>
        {people.map((d) => {
          const truck = form.vehicles.find((v) => v.id === form.driverTruckId(d.id));
          return (
            <View key={d.id} style={styles.person}>
              <Avatar d={d} size={34} />
              <View style={{ flex: 1 }}>
                <Text style={styles.personName}>{fullName(d)}</Text>
                <Text style={styles.muted}>{truck ? `${truck.plate_number} · ${truckClassOfVehicle(truck)}` : 'No truck'}</Text>
              </View>
            </View>
          );
        })}
        {form.awbNumber ? <Text style={styles.awb}>AWB {form.awbNumber}</Text> : null}
      </Block>
    );
  }

  if (form.driverId === UNASSIGNED) {
    return (
      <Block icon={Clock3} tint="#FAEEDA" fg="#854F0B" title="Driver and truck" step={3}>
        <Text style={[styles.personName, { color: '#854F0B' }]}>Assigned later, before dispatch</Text>
        {form.awbNumber ? <Text style={styles.awb}>AWB {form.awbNumber}</Text> : null}
      </Block>
    );
  }

  const d = form.selectedDriver;
  const truck = form.vehicleId === UNASSIGNED ? null : form.selectedVehicle;
  const changedDays = form.daysMode && form.monthlyMode === 'per_day' ? Object.keys(form.dayOverrides).length : 0;
  return (
    <Block icon={Truck} tint="#EEEDFE" fg="#534AB7" title="Driver and truck" step={3}>
      <View style={styles.person}>
        <Avatar d={d} size={46} />
        <View style={{ flex: 1 }}>
          <Text style={styles.personName} numberOfLines={1}>
            {fullName(d)}
          </Text>
          <Text style={styles.muted}>{d?.phone_primary || 'Driver'}</Text>
        </View>
      </View>
      <View style={styles.truck}>
        <Truck size={15} color={Colors.gray600} />
        <Text style={styles.truckPlate}>{truck ? truck.plate_number : 'Truck assigned later'}</Text>
        {truck ? <Text style={styles.chip}>{truckClassOfVehicle(truck)}</Text> : null}
      </View>
      {form.selectedCoDriver ? (
        <View style={[styles.person, { marginTop: 8 }]}>
          <Avatar d={form.selectedCoDriver} size={28} />
          <Text style={styles.muted}>
            <Text style={{ color: Colors.charcoal, fontWeight: '600' }}>{shortName(fullName(form.selectedCoDriver))}</Text> co-driver · {splitText(form)}
          </Text>
        </View>
      ) : null}
      {changedDays ? <Text style={[styles.muted, { marginTop: 6 }]}>Different driver on {changedDays} day{changedDays > 1 ? 's' : ''}</Text> : null}
      {form.awbNumber ? <Text style={styles.awb}>AWB {form.awbNumber}</Text> : null}
    </Block>
  );
}

/** "payout split 50/50", or the edited amounts. */
function splitText(form: CreateTripForm): string {
  const { driverPayoutOverride: d, coDriverPayoutOverride: c } = form.coDriverSplit;
  if (d === undefined && c === undefined) return 'payout split 50/50';
  const total = Number(form.slot.driverPayout) || 0;
  const driverPay = d ?? total - (c ?? 0);
  const coPay = c ?? total - (d ?? 0);
  return `driver SAR ${fmtSar(driverPay)} · co-driver SAR ${fmtSar(coPay)}`;
}

function RouteLine({ name, kind, muted, load }: { name: string; kind: 'start' | 'stop' | 'end'; muted?: boolean; load?: boolean }) {
  const color = kind === 'start' ? Colors.success : kind === 'end' ? Colors.primary : Colors.gray400;
  return (
    <View style={styles.routeRow}>
      <View style={[styles.routeDot, { backgroundColor: color }, kind === 'stop' && styles.routeDotSmall, muted && { opacity: 0.5 }]} />
      <Text style={[styles.routeName, kind === 'stop' && styles.routeStop, muted && { color: Colors.gray500 }]} numberOfLines={1}>
        {niceName(name)}
        {kind === 'stop' ? <Text style={{ color: load ? '#1D4ED8' : '#B45309', fontWeight: '600' }}>{load ? ' · Load' : ' · Offload'}</Text> : null}
      </Text>
    </View>
  );
}

function MoneyRow({ label, value, muted }: { label: string; value: number; muted?: boolean }) {
  return (
    <View style={styles.moneyRow}>
      <Text style={styles.moneyLabel} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.moneyValue, value < 0 && { color: Colors.gray600 }, muted && { color: Colors.warning }]}>
        {muted ? 'Not set' : `${value < 0 ? '− ' : ''}SAR ${fmtSar(Math.abs(value))}`}
      </Text>
    </View>
  );
}

function durationText(d1: string, t1: string, d2: string, t2: string): string {
  if (!d1 || !t1 || !d2 || !t2) return '';
  const toMin = (d: string, t: string) => {
    const [y, m, day] = d.split('-').map(Number);
    const [h, mi] = t.split(':').map(Number);
    return Date.UTC(y, m - 1, day) / 60000 + h * 60 + mi;
  };
  const mins = toMin(d2, t2) - toMin(d1, t1);
  if (mins <= 0) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h ? `${h} h` : ''}${h && m ? ' ' : ''}${m ? `${m} min` : ''}`;
}

/** A time in the review you can tap to change ("14:00 ✎"). */
function TimeChip({ value, label, onPress }: { value?: string; label: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} hitSlop={6} style={styles.timeChip} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={styles.timeChipText}>{value || '--:--'}</Text>
      <Pencil size={11} color={Colors.primary} strokeWidth={2.4} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  timeLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  timeChip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: 'rgba(224,80,59,0.08)', borderWidth: 1, borderColor: 'rgba(224,80,59,0.25)' },
  timeChipText: { fontSize: 13, fontWeight: '700', color: Colors.charcoal, fontVariant: ['tabular-nums'] },
  whenEdit: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  changeText: { fontSize: 13, fontWeight: '800', color: Colors.primary },
  ttRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.gray200 },
  ttCap: { fontSize: 12, fontWeight: '700', color: Colors.gray500 },
  ttValue: { fontSize: 14, fontWeight: '800', color: Colors.gray900 },
  hero: { borderRadius: 18, padding: Spacing.md, backgroundColor: Colors.gray50, borderWidth: 1, borderColor: Colors.gray100 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroName: { fontSize: 16, fontWeight: '800', color: Colors.charcoal },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 4 },
  chip: { fontSize: 11, fontWeight: '700', color: Colors.gray700, backgroundColor: Colors.white, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  chipMonthly: { backgroundColor: '#E6F1FB', color: '#0C447C' },
  chipExtra: { backgroundColor: '#FAEEDA', color: '#633806' },
  route: { position: 'relative', marginTop: Spacing.md, paddingLeft: 20 },
  rail: { position: 'absolute', left: 5, top: 10, bottom: 10, borderLeftWidth: 1.5, borderColor: Colors.gray300, borderStyle: 'dashed' },
  routeRow: { flexDirection: 'row', alignItems: 'center', minHeight: 26 },
  routeDot: { position: 'absolute', left: -20, width: 11, height: 11, borderRadius: 6, borderWidth: 2, borderColor: Colors.gray50 },
  routeDotSmall: { left: -18, width: 7, height: 7, borderWidth: 0 },
  routeName: { fontSize: 15, fontWeight: '700', color: Colors.charcoal },
  routeStop: { fontSize: 13, fontWeight: '500', color: Colors.gray600 },
  returnLabel: { fontSize: 10, fontWeight: '800', color: Colors.gray400, letterSpacing: 0.5, marginTop: 4, marginBottom: 2 },
  block: { borderRadius: 16, padding: Spacing.md, backgroundColor: Colors.white, borderWidth: 1, borderColor: Colors.gray100 },
  blockHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  blockIcon: { width: 24, height: 24, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  blockTitle: { fontSize: 13, fontWeight: '700', color: Colors.gray600 },
  when: { flexDirection: 'row', alignItems: 'center' },
  whenTile: { flex: 1 },
  whenCap: { fontSize: 11, color: Colors.gray500, fontWeight: '600' },
  whenDay: { fontSize: 13, color: Colors.gray700, marginTop: 2 },
  whenTime: { fontSize: 22, fontWeight: '800', color: Colors.charcoal },
  whenMid: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 },
  whenDash: { flex: 1, borderTopWidth: 1.5, borderColor: Colors.gray300, borderStyle: 'dashed' },
  whenLen: { fontSize: 11, fontWeight: '700', color: Colors.gray500 },
  dayStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  dayPill: { minWidth: 40, alignItems: 'center', paddingVertical: 5, borderRadius: 10, backgroundColor: Colors.primaryLight },
  dayDow: { fontSize: 10, color: Colors.primaryDark, fontWeight: '600' },
  dayNum: { fontSize: 14, color: Colors.primaryDark, fontWeight: '800' },
  muted: { fontSize: 12, color: Colors.gray500, marginTop: 4, flexShrink: 1 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 2 },
  personName: { fontSize: 15, fontWeight: '700', color: Colors.charcoal },
  truck: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, backgroundColor: Colors.gray100 },
  truckPlate: { flex: 1, fontSize: 14, fontWeight: '700', color: Colors.charcoal },
  awb: { marginTop: 8, fontSize: 12, fontWeight: '700', color: Colors.gray600 },
  moneyRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 },
  moneyLabel: { fontSize: 13, color: Colors.gray600, flexShrink: 1 },
  moneyValue: { fontSize: 13, fontWeight: '600', color: Colors.charcoal },
  totalRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: Colors.gray100, borderStyle: 'dashed' },
  totalLabel: { fontSize: 11, color: Colors.gray500, fontWeight: '600' },
  totalValue: { fontSize: 20, fontWeight: '800', color: Colors.charcoal },
  marginPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: Radius.full },
  marginText: { fontSize: 14, fontWeight: '800' },
  pill_none: { backgroundColor: '#FAEEDA' },
  pillText_none: { color: '#854F0B', fontSize: 12 },
  pill_good: { backgroundColor: '#EAF3DE' },
  pillText_good: { color: '#27500A' },
  pill_thin: { backgroundColor: '#FAEEDA' },
  pillText_thin: { color: '#854F0B' },
  pill_low: { backgroundColor: '#FCEBEB' },
  pillText_low: { color: '#A32D2D' },
  bar: { height: 6, borderRadius: 3, backgroundColor: Colors.gray100, marginTop: 10, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
  fill_none: { backgroundColor: Colors.gray300 },
  fill_good: { backgroundColor: '#639922' },
  fill_thin: { backgroundColor: '#EF9F27' },
  fill_low: { backgroundColor: '#E24B4A' },
  grand: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, padding: 10, borderRadius: 12, backgroundColor: Colors.gray50 },
  grandLabel: { fontSize: 13, color: Colors.gray600, fontWeight: '600' },
  grandValue: { fontSize: 15, fontWeight: '800', color: Colors.charcoal },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 14, backgroundColor: '#FFFBF2', borderWidth: 1, borderColor: '#FAC775' },
  noteText: { flex: 1, fontSize: 13, color: '#854F0B', fontWeight: '600' },
  pastWarn: { padding: 14, borderRadius: 14, backgroundColor: '#FFF7ED', borderWidth: 2, borderColor: '#F59E0B', gap: 6 },
  pastTitle: { flex: 1, fontSize: 15, fontWeight: '800', color: '#92400E' },
  pastLine: { fontSize: 13, color: '#92400E', fontWeight: '600' },
  pastAsk: { fontSize: 13, fontWeight: '800', color: '#7C2D12', marginTop: 4 },
  pastChoice: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 12, backgroundColor: Colors.white, borderWidth: 1.5, borderColor: '#FCD34D' },
  pastChoiceOn: { borderColor: '#B45309', backgroundColor: '#FFEDD5' },
  pastRadio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#B45309' },
  pastRadioOn: { backgroundColor: '#B45309' },
  pastChoiceText: { flex: 1, fontSize: 14, fontWeight: '700', color: '#78350F' },
  chooseHint: { textAlign: 'center', fontSize: 12, color: '#B45309', fontWeight: '600', marginTop: 6 },
  primary: { marginTop: Spacing.md, backgroundColor: Colors.primary, borderRadius: 14, paddingVertical: 15, alignItems: 'center' },
  primaryText: { color: Colors.white, fontSize: 16, fontWeight: '700' },
  anyway: { backgroundColor: Colors.danger },
  clash: { marginTop: Spacing.md, padding: 12, borderRadius: 14, backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FCA5A5', gap: 4 },
  clashHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  clashTitle: { flex: 1, fontSize: 14, fontWeight: '800', color: '#991B1B' },
  clashLine: { fontSize: 13, color: '#7F1D1D', fontWeight: '600' },
  clashNote: { fontSize: 12, color: '#991B1B', marginTop: 4 },
  secondary: { paddingVertical: 12, alignItems: 'center' },
  secondaryText: { color: Colors.gray600, fontSize: 14, fontWeight: '600' },
});
