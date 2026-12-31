/**
 * The one top bar every main operator page uses, so the menu, title and bell
 * are always in the same place:
 *
 *   [☰]  MERCON  (Home)   or   [page icon] Page title (every other page)   [page actions] [🔔]
 *
 * ☰ opens the side drawer (owned here, so pages don't each wire their own),
 * the bell opens notifications and shows a red dot only while a notification is
 * unread — To do items alone don't light it (TestFlight: "every message read,
 * then it should not show red"). Pages pass
 * their own icon buttons (search, filter, add…) through `actions`.
 */
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Image } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, Bell, Menu, type LucideIcon } from 'lucide-react-native';
import { useNotifications } from '@/features/notifications/hooks/useNotifications';
import { OperatorSidebarDrawer } from './OperatorSidebarDrawer';
import { PageIconTile } from './pageCues';
import { HelpDot } from '@/features/help/HelpDot';
import { TourPart } from '@/features/help/tourParts';
import { BRAND, brandText } from '@mercon/mobile-shared/lib/brand';

const FG = '#3E3C3D';
const BORDER = '#E9E9EC';

export interface TopBarAction {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  /** Small dot on the icon, e.g. a filter is applied. */
  active?: boolean;
}

interface AppTopBarProps {
  /** Page title. Leave out to show the MERCON brand instead. */
  title?: string;
  actions?: TopBarAction[];
  /** Hide the bell (on the notifications page itself). */
  hideBell?: boolean;
  /** Urgent items on Notifications → To do — said in the bell's label; the dot is for unread notifications only. */
  urgent?: number;
  /** Show a back arrow instead of the menu (pages opened from another page). */
  onBack?: () => void;
  /** A second line under the title (whose page it is: a customer, a truck). */
  subtitle?: string | null;
}

export function AppTopBar({ title, actions = [], hideBell, urgent = 0, onBack, subtitle }: AppTopBarProps) {
  // Three buttons and a bell leave little room for the title on a narrow phone.
  const tight = actions.length >= 3;
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const notifications = useNotifications();
  const unread = notifications.data?.filter((n) => !n.is_read).length ?? 0;

  return (
    <>
      <View style={s.bar}>
        {onBack ? <IconBtn icon={ArrowLeft} label="Back" onPress={onBack} /> : <IconBtn part="menu" icon={Menu} tight={tight} label="Open menu" onPress={() => setMenuOpen(true)} />}

        {title ? (
          <View style={s.titleRow}>
            {tight ? null : <PageIconTile title={title} />}
            <View style={{ flexShrink: 1, minWidth: 0 }}>
              <Text style={[s.title, tight && { fontSize: 17 }]} numberOfLines={1}>{title}</Text>
              {subtitle ? <Text style={s.subtitle} numberOfLines={1}>{subtitle}</Text> : null}
            </View>
            <HelpDot style={{ marginLeft: -4 }} />
          </View>
        ) : (
          <View style={s.brand}>
            <Image source={BRAND.mark} style={s.mark} resizeMode="contain" accessibilityLabel={brandText("MERCON")} />
            <Text style={s.word}>{BRAND.wordmark}</Text>
            <HelpDot />
          </View>
        )}

        {actions.map((a) => <IconBtn key={a.label} part={`action:${a.label}`} icon={a.icon} label={a.label} onPress={a.onPress} dot={a.active} tight={tight} />)}
        {hideBell ? null : (
          <IconBtn
            part="bell"
            tight={tight}
            icon={Bell}
            label={['Notifications', urgent ? `${urgent} urgent` : '', unread ? `${unread} unread` : ''].filter(Boolean).join(', ')}
            onPress={() => router.push('/notifications')}
            dot={unread > 0}
            dotColor="#F04438"
          />
        )}
      </View>
      <OperatorSidebarDrawer visible={menuOpen} onClose={() => setMenuOpen(false)} side="left" />
    </>
  );
}

function IconBtn({ part, tight, icon: Icon, label, onPress, dot, dotColor = FG }: { /** Smaller, on a crowded bar. */ tight?: boolean; /** Its name for walkthroughs. */ part?: string; icon: LucideIcon; label: string; onPress: () => void; dot?: boolean; dotColor?: string }) {
  const button = (
    <TouchableOpacity style={[s.btn, tight && { width: 34, marginHorizontal: -1 }]} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} activeOpacity={0.7} hitSlop={4}>
      <Icon size={19} color={FG} strokeWidth={2} />
      {dot ? <View style={[s.dot, { backgroundColor: dotColor }]} /> : null}
    </TouchableOpacity>
  );
  return part ? <TourPart name={part}>{button}</TourPart> : button;
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 56, paddingHorizontal: 16 },
  btn: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: BORDER },
  titleRow: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 9, marginLeft: 4 },
  title: { flexShrink: 1, fontSize: 20, fontWeight: '700', color: FG, letterSpacing: -0.3 },
  subtitle: { fontSize: 12.5, fontWeight: '600', color: '#6B6B76', marginTop: -1 },
  brand: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 4 },
  mark: { width: 36, height: 24 },
  word: { fontSize: 15, fontWeight: '700', color: FG, letterSpacing: 1.5 },
  dot: { position: 'absolute', top: 8, right: 9, width: 9, height: 9, borderRadius: 5, borderWidth: 2, borderColor: '#FFFFFF' },
});
