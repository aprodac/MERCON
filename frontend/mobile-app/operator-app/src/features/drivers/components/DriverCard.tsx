/**
 * One driver in the list — a compact row read at a glance (UI/UX plan rule 6):
 *   (photo + status dot)  Full name                                   (call / trip)
 *                         [Available] [🚚 DRA-6484] [📱 App · 3m] [Licence 5d]
 * The app and document tags are one word each; the totals are in the Drivers summary on top
 * (rule 5: one warning, not fourteen). Tap the row to open the driver; the round button beside
 * it calls (or, on a trip, opens the trip).
 */
import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { FileWarning, Navigation, Phone, Smartphone, Truck } from 'lucide-react-native';
import { Tag, tone as uiTone, type Tone } from '@/ui';
import { SelectBox } from '@/components/Selection';
import { Colors } from '@mercon/mobile-shared/theme/tokens';
import { DriverAvatar } from './DriverAvatar';
import { EXPIRY_SOON_DAYS } from '../services/driverDetailsService';
import { driverFullName, driverInitials } from '../services/driversService';
import { niceName } from '../../trips/create/components/ui';
import type { DriverListItem, DriverStatus } from '../types';
import { timeAgo, type FleetPhoneRow } from '../phone/driverPhone';

const INK = '#3E3C3D';
const MUTED = '#6B6B76';
const RED = '#B42318';
const AMBER = '#B54708';


const STATUS: Record<DriverStatus, { label: string; fg: string; dot: string }> = {
  Available: { label: 'Available', fg: '#146C3C', dot: '#1F9D55' },
  OnTrip: { label: 'On trip', fg: '#2449A8', dot: '#2F5FD0' },
  OffDuty: { label: 'Offline', fg: MUTED, dot: '#9898A4' },
  Inactive: { label: 'Inactive', fg: MUTED, dot: '#9898A4' },
};

function expiryText(days: number | null): { text: string; color: string } | null {
  if (days === null) return null;
  if (days < 0) return { text: `Expired ${Math.abs(days)}d ago`, color: RED };
  if (days === 0) return { text: 'Expires today', color: RED };
  if (days <= EXPIRY_SOON_DAYS) return { text: `${days} days left`, color: AMBER };
  return { text: `${days} days left`, color: INK };
}

interface DriverCardProps {
  driver: DriverListItem;
  onCall?: (driver: DriverListItem) => void;
  onTrack?: (driver: DriverListItem) => void;
  onView?: (driver: DriverListItem) => void;
  className?: string;
  /** The driver app's phone, from GET /drivers/phone-status (undefined while loading). */
  phone?: FleetPhoneRow | null;
  /** Selecting several: true / false shows the tick box (and hides call / trip); undefined = not selecting. */
  selected?: boolean;
  onLongPress?: (driver: DriverListItem) => void;
}

/** The driver app on their phone as one short tag (the Drivers summary on top says the totals). */
function phoneTag(p: FleetPhoneRow): { text: string; tone: Tone } | null {
  // Nothing at all when the app isn't installed: the summary on top already counts them (one warning, not fourteen).
  if (!p.lastSeenAt) return null;
  if (p.level === 'green') return { text: `App · ${timeAgo(p.lastSeenAt)}`, tone: 'green' };
  return { text: 'Check app', tone: 'amber' };
}

const STATUS_TONE: Record<DriverStatus, Tone> = { Available: 'green', OnTrip: 'blue', OffDuty: 'gray', Inactive: 'gray' };

export function DriverCard({ driver, onCall, onTrack, onView, phone, selected, onLongPress }: DriverCardProps) {
  const selecting = selected !== undefined;
  // Names arrive in ALL CAPS; normal case is shorter and easier to read.
  const name = niceName(driverFullName(driver));
  const onTrip = driver.status === 'OnTrip' && !!driver.activeTrip;
  const plate = driver.activeTrip?.vehiclePlate ?? driver.assignedVehicle?.plateNumber ?? null;

  // Documents: only when something is due — an expired or expiring licence outranks the rest.
  const licence = expiryText(driver.licenseDaysLeft);
  const doc = expiryText(driver.docDaysLeft);
  const docs =
    licence && licence.color !== INK ? { text: `Licence ${licence.text.replace(' days left', 'd')}`, tone: (licence.color === RED ? 'red' : 'amber') as Tone }
    : doc && doc.color !== INK ? { text: `Docs ${doc.text.replace(' days left', 'd')}`, tone: (doc.color === RED ? 'red' : 'amber') as Tone }
    : null;
  const st = STATUS[driver.status];
  const tone = STATUS_TONE[driver.status];
  const app = phone ? phoneTag(phone) : null;

  return (
    // The row opens the driver; the round button beside it calls or opens the trip — beside, not
    // inside (a button in a button can fire the wrong one).
    <View style={[s.card, selected && s.cardPicked]}>
      <TouchableOpacity activeOpacity={onView ? 0.8 : 1} onPress={onView ? () => onView(driver) : undefined} onLongPress={onLongPress ? () => onLongPress(driver) : undefined} delayLongPress={350} style={s.main}
        accessibilityRole={selecting ? 'checkbox' : 'button'} accessibilityState={selecting ? { checked: selected } : undefined}
        accessibilityLabel={[`${selecting ? 'Select' : 'Open'} ${name}`, st.label, plate, app?.text, docs?.text].filter(Boolean).join(', ')}>
        {selecting ? <SelectBox on={!!selected} /> : null}
        {/* Photo with the status dot on its corner: the face first, the state at a glance. */}
        <View>
          <DriverAvatar initials={driverInitials(driver)} avatarUrl={driver.avatarUrl} size={46} />
          <View style={[s.statusDot, { backgroundColor: uiTone[tone].dot }]} />
        </View>
        <View style={s.text}>
          <Text style={s.name} numberOfLines={1}>{name}</Text>
          <View style={s.tags}>
            {/* Available is the normal case: the green dot on the photo says it; other states get a tag. */}
            {driver.status !== 'Available' ? <Tag text={st.label} tone={tone} /> : null}
            {plate ? <Tag icon={Truck} text={plate} mono /> : null}
            {app ? <Tag icon={Smartphone} text={app.text} tone={app.tone} /> : null}
            {docs ? <Tag icon={FileWarning} text={docs.text} tone={docs.tone} /> : null}
          </View>
        </View>
      </TouchableOpacity>
      {selecting ? null : onTrip ? (
        <TouchableOpacity style={s.quick} onPress={onTrack ? () => onTrack(driver) : undefined} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Open trip for ${name}`}>
          <Navigation size={18} color={uiTone.blue.fg} strokeWidth={2.2} />
        </TouchableOpacity>
      ) : driver.phone ? (
        <TouchableOpacity style={[s.quick, s.call]} onPress={onCall ? () => onCall(driver) : undefined} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Call ${name}`}>
          <Phone size={17} color="#15803D" strokeWidth={2.2} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FFFFFF', borderRadius: 16, borderWidth: 1, borderColor: '#E9E9EC', paddingVertical: 11, paddingLeft: 12, paddingRight: 12 },
  cardPicked: { borderColor: Colors.primary, borderWidth: 1.5, backgroundColor: Colors.primaryLight },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  statusDot: { position: 'absolute', right: -1, bottom: -1, width: 14, height: 14, borderRadius: 7, borderWidth: 2.5, borderColor: '#FFFFFF' },
  text: { flex: 1, minWidth: 0, gap: 6 },
  name: { fontSize: 15.5, fontWeight: '700', color: INK, letterSpacing: -0.2 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  quick: { width: 40, height: 40, borderRadius: 13, backgroundColor: uiTone.blue.bg, alignItems: 'center', justifyContent: 'center' },
  call: { backgroundColor: '#ECFDF3' },
});
